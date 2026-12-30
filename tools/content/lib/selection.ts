// QA: what a practice selection must contain, stated from the song's own notes and assigned hands,
// never from compile(). Each selected source note is a voice (id, pitch, exact onset, its own written
// duration cut at the section end, and its hand where one is assigned). Voices on one key at one onset
// form one physical target, held for the longest voice. Melody keeps the top key at each onset and cuts
// every voice of it at the next onset. The lesson timeline, the falling-tile roll and the score are
// compared with this one to one by id, so an omission balanced by a duplicate is still reported.
import { selectedVoices, type LessonEvent, type Song, type SongNote, type SongTrack } from '../../../src/contracts';
import { measureGrid } from '../../../src/engine/timeline';
import { estimateMidiNotation } from '../../../src/music/midiNotation';

export type Selection = 'both' | 'right' | 'left' | 'melody';
type Hand = 'left' | 'right';

export interface ExpectedVoice {
  id: string;
  midiNote: number;
  startBeat: number;
  durationBeats: number;
  velocity?: number;
  hand?: Hand;
}

export interface ExpectedTarget {
  key: string;
  startBeat: number;
  midiNote: number;
  // The longest voice's duration: one key press graded for one hold.
  durationBeats: number;
  velocity?: number;
  voices: ExpectedVoice[];
}

export interface ExpectedSelection {
  selection: Selection;
  // An unassigned MIDI note must stay unassigned everywhere it is practised or drawn.
  strictHands: boolean;
  endBeat: number;
  targets: ExpectedTarget[];
  voices: Map<string, ExpectedVoice>;
  byKey: Map<string, ExpectedTarget>;
}

const EPS = 1e-9;
export const targetKey = (startBeat: number, midiNote: number) => `${startBeat}|${midiNote}`;
const describe = (n: { id: string; midiNote: number; startBeat: number }) => `${n.id} MIDI ${n.midiNote} beat ${n.startBeat}`;

// The hand the score or the catalogue states. Never a guess from pitch.
export function assignedHand(note: SongNote, track: SongTrack): Hand | undefined {
  return note.hand ?? (track.hand === 'both' ? undefined : track.hand);
}

// A dropped MIDI directory must not hide a guessed hand. Conversely, adding a derived
// performance to a printed score does not change how that score's hands are selected.
export function assignedHandsPolicy(song: Song): boolean {
  return song.sourceType === 'midi' || song.metadata.handPolicy === 'assigned';
}

export function expectedSelection(song: Song, selection: Selection, range: { from?: number; to?: number } = {}): ExpectedSelection {
  const grid = measureGrid(song);
  const strictHands = assignedHandsPolicy(song);
  const from = range.from ?? 1;
  const to = range.to ?? grid.length - 1;
  const endBeat = grid[to];
  const groups = new Map<string, ExpectedVoice[]>();
  for (const track of song.tracks) {
    for (const n of track.notes) {
      if (n.measure < from || n.measure > to) continue;
      const hand = assignedHand(n, track) ?? (strictHands ? undefined : n.midiNote < 60 ? 'left' : 'right');
      if ((selection === 'right' || selection === 'left') && hand !== selection) continue;
      const voice: ExpectedVoice = {
        id: n.id, midiNote: n.midiNote, startBeat: n.startBeat,
        durationBeats: Math.min(n.durationBeats, endBeat - n.startBeat), velocity: n.velocity, hand,
      };
      const key = targetKey(n.startBeat, n.midiNote);
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(voice);
    }
  }
  let keys = [...groups.keys()];
  if (selection === 'melody') {
    const top = new Map<number, number>();
    for (const list of groups.values()) top.set(list[0].startBeat, Math.max(top.get(list[0].startBeat) ?? -1, list[0].midiNote));
    const onsets = [...top.keys()].sort((a, b) => a - b);
    keys = onsets.map(b => targetKey(b, top.get(b)!));
    onsets.forEach((beat, i) => {
      if (i + 1 === onsets.length) return;
      const gap = onsets[i + 1] - beat;
      for (const voice of groups.get(targetKey(beat, top.get(beat)!))!) voice.durationBeats = Math.min(voice.durationBeats, gap);
    });
  }
  const targets = keys.map((key): ExpectedTarget => {
    const voices = groups.get(key)!;
    const longest = voices.reduce((best, v) => v.durationBeats > best.durationBeats ||
      (v.durationBeats === best.durationBeats && v.id < best.id) ? v : best);
    return { key, startBeat: longest.startBeat, midiNote: longest.midiNote, durationBeats: longest.durationBeats, velocity: longest.velocity, voices };
  }).sort((a, b) => a.startBeat - b.startBeat || a.midiNote - b.midiNote);
  return {
    selection, endBeat, targets, strictHands,
    voices: new Map(targets.flatMap(t => t.voices.map(v => [v.id, v] as const))),
    byKey: new Map(targets.map(t => [t.key, t])),
  };
}

// A selection can change the clef of an entire passage. Estimate the reference
// clefs from independently selected source voices, not from the lesson or roll.
export function selectionNotation(song: Song, expected: ExpectedSelection): Song {
  if (song.sourceType !== 'midi' || !song.metadata.midi) return song;
  const tracks = song.tracks.map(track => ({
    ...track,
    notes: track.notes.flatMap(note => {
      const voice = expected.voices.get(note.id);
      return voice ? [{ ...note, hand: voice.hand, durationBeats: voice.durationBeats }] : [];
    }),
  })).filter(track => track.notes.length);
  return estimateMidiNotation({ ...song, tracks }).song;
}

// A drawn or practised hand against the source: the assigned hand where there is one; otherwise, under
// the MIDI hand policy, no hand at all.
function handProblem(expected: ExpectedSelection, source: ExpectedVoice, hand: string | undefined) {
  if (source.hand) return hand !== source.hand ? `${hand ?? 'none'}, assigned ${source.hand}` : undefined;
  return expected.strictHands && hand !== undefined ? `${hand}, the source assigns no hand` : undefined;
}

// Groups findings by kind with a count and the first few examples, so one defect reads as one line.
function tally() {
  const found = new Map<string, { count: number; examples: string[] }>();
  return {
    add(kind: string, example: string) {
      const entry = found.get(kind) ?? found.set(kind, { count: 0, examples: [] }).get(kind)!;
      entry.count++;
      if (entry.examples.length < 3) entry.examples.push(example);
    },
    lines: () => [...found].map(([kind, { count, examples }]) => `${count} ${kind} (${examples.join('; ')}${count > examples.length ? '; …' : ''})`),
  };
}

function multiset<T>(found: ReturnType<typeof tally>, noun: string, counts: Map<string, number>, wanted: Iterable<[string, T]>, label: (key: string, item?: T) => string) {
  const expected = new Map(wanted);
  for (const [key, item] of expected) {
    const n = counts.get(key) ?? 0;
    if (!n) found.add(`${noun} omitted`, label(key, item));
    else if (n > 1) found.add(`${noun} duplicated`, `${label(key, item)} ×${n}`);
  }
  for (const [key, n] of counts) if (!expected.has(key)) found.add(`${noun} not in the selection`, `${label(key)}${n > 1 ? ` ×${n}` : ''}`);
}

// The lesson's events against the expected selection: every physical target exactly once at its onset,
// held for its longest voice, and every selected voice exactly once with its own pitch, onset, duration
// and assigned hand.
export function timelineProblems(expected: ExpectedSelection, events: readonly LessonEvent[]): string[] {
  const found = tally();
  const targets = new Map<string, number>();
  const voices = new Map<string, number>();
  let previous = -Infinity;
  for (const event of events) {
    if (!(event.startBeat > previous)) found.add('events not in strictly increasing onset order', `beat ${event.startBeat} after ${previous}`);
    previous = event.startBeat;
    for (const target of event.notes) {
      const key = targetKey(event.startBeat, target.midiNote);
      targets.set(key, (targets.get(key) ?? 0) + 1);
      if (target.startBeat !== event.startBeat) found.add('targets off their event onset', describe(target));
      const list = selectedVoices(target);
      if (!list.some(v => v.id === target.id)) found.add('targets that are not one of their own voices', describe(target));
      const want = expected.byKey.get(key);
      if (want) {
        if (Math.abs(target.durationBeats - want.durationBeats) > EPS) {
          found.add('targets not held for their longest voice', `${describe(target)} holds ${target.durationBeats}, longest ${want.durationBeats}`);
        }
        const self = expected.voices.get(target.id);
        if (self && Math.abs(self.durationBeats - want.durationBeats) > EPS) found.add('targets graded as a shorter voice', describe(target));
      }
      for (const voice of list) {
        voices.set(voice.id, (voices.get(voice.id) ?? 0) + 1);
        const source = expected.voices.get(voice.id);
        if (!source) continue;
        if (voice.midiNote !== source.midiNote || voice.startBeat !== source.startBeat || voice.midiNote !== target.midiNote || voice.startBeat !== event.startBeat) {
          found.add('voices off their source pitch or onset', `${describe(voice)} under ${key}, source MIDI ${source.midiNote} beat ${source.startBeat}`);
        }
        if (Math.abs(voice.durationBeats - source.durationBeats) > EPS) {
          found.add('voices not at their own duration', `${describe(voice)} ${voice.durationBeats}, expected ${source.durationBeats}`);
        }
        const hand = handProblem(expected, source, voice.hand);
        if (hand) found.add('voices off their assigned hand', `${describe(voice)} ${hand}`);
      }
    }
  }
  multiset(found, 'targets', targets, expected.byKey, key => key);
  multiset(found, 'voices', voices, expected.voices, (id, v) => v ? describe(v) : id);
  return found.lines();
}

// The falling-tile roll or the score's notes against the expected voices: one drawn note per voice,
// at its own onset and duration, inked with its assigned hand.
export function rollProblems(expected: ExpectedSelection, notes: readonly Pick<SongNote, 'id' | 'midiNote' | 'startBeat' | 'durationBeats' | 'hand'>[]): string[] {
  const found = tally();
  const counts = new Map<string, number>();
  for (const note of notes) {
    counts.set(note.id, (counts.get(note.id) ?? 0) + 1);
    const source = expected.voices.get(note.id);
    if (!source) continue;
    if (note.midiNote !== source.midiNote || note.startBeat !== source.startBeat) found.add('drawn notes off their source pitch or onset', describe(note));
    if (Math.abs(note.durationBeats - source.durationBeats) > EPS) found.add('drawn notes not at their own duration', `${describe(note)} ${note.durationBeats}, expected ${source.durationBeats}`);
    const hand = handProblem(expected, source, note.hand);
    if (hand) found.add('drawn notes off their assigned hand', `${describe(note)} ${hand}`);
  }
  multiset(found, 'drawn voices', counts, expected.voices, (id, v) => v ? describe(v) : id);
  return found.lines();
}

type Stave = 'treble' | 'bass';
export interface DrawnStave { id: string; startBeat: number; staff?: number; stave: Stave; hand?: string }

// The staff each drawn note sits on, against its own source track's notation: the clef in force on the
// note's staff at its onset (the last change at or before it). G is treble and F is bass, so a written or
// estimated clef change moves the note with it. Where no G or F clef governs, a two-hand MIDI file without
// notation falls back to its marked hand (left on bass, right on treble); otherwise nothing is asserted.
export function staveProblems(song: Song, notes: readonly DrawnStave[], options: { handRule: boolean }) {
  const found = tally();
  const clefs = new Map<string, Map<number, { startBeat: number; sign: string }[]>>();
  const owner = new Map<string, { track: SongTrack; note: SongNote }>();
  for (const track of song.tracks) {
    const staves = new Map<number, { startBeat: number; sign: string }[]>();
    for (const clef of track.clefs ?? []) (staves.get(clef.staff ?? 1) ?? staves.set(clef.staff ?? 1, []).get(clef.staff ?? 1)!).push(clef);
    for (const list of staves.values()) list.sort((a, b) => a.startBeat - b.startBeat);
    clefs.set(track.id, staves);
    for (const note of track.notes) owner.set(note.id, { track, note });
  }
  let byClef = 0;
  let byHand = 0;
  for (const note of notes) {
    const source = owner.get(note.id);
    if (!source) {
      found.add('drawn notes without a source track', note.id);
      continue;
    }
    const { track } = source;
    const staff = source.note.staff ?? 1;
    if ((note.staff ?? 1) !== staff) found.add('notes drawn on the wrong staff', `${note.id} staff ${note.staff ?? 1}, expected ${staff}`);
    const list = clefs.get(track.id)!.get(staff) ?? [];
    let sign: string | undefined;
    for (const clef of list) {
      if (clef.startBeat > note.startBeat + EPS) break;
      sign = clef.sign;
    }
    const hand = assignedHand(source.note, track);
    const where = `${note.id} ${track.id} staff ${staff} beat ${note.startBeat}`;
    if (sign === 'G' || sign === 'F') {
      byClef++;
      const want: Stave = sign === 'G' ? 'treble' : 'bass';
      if (note.stave !== want) found.add('notes drawn off the clef in force on their staff', `${where}: ${sign} clef, drawn ${note.stave}`);
    } else if (options.handRule && hand) {
      byHand++;
      const want: Stave = hand === 'left' ? 'bass' : 'treble';
      if (note.stave !== want) found.add('notes without a clef drawn on the other hand\'s staff', `${where}: ${hand} hand, drawn ${note.stave}`);
    }
  }
  return { problems: found.lines(), byClef, byHand };
}

export interface Tile { id: string; midiNote: number; x: number; y: number; width: number; height: number }

// Each tile stays inside its key's lane, and two tiles of one key that are on screen together
// (overlapping in time, so overlapping vertically) never cover each other.
export function laneProblems(tiles: readonly Tile[], lanes: ReadonlyMap<number, { left: number; right: number }>, epsilon = 1e-6): string[] {
  const found = tally();
  const byPitch = new Map<number, Tile[]>();
  for (const tile of tiles) (byPitch.get(tile.midiNote) ?? byPitch.set(tile.midiNote, []).get(tile.midiNote)!).push(tile);
  for (const [pitch, list] of byPitch) {
    const lane = lanes.get(pitch);
    if (!lane) {
      for (const tile of list) found.add('tiles without a key lane', `${tile.id} MIDI ${pitch}`);
      continue;
    }
    for (const tile of list) {
      if (!(tile.width > 0) || tile.x < lane.left - epsilon || tile.x + tile.width > lane.right + epsilon) {
        found.add('tiles outside their key lane', `${tile.id} MIDI ${pitch} x ${tile.x.toFixed(3)}+${tile.width.toFixed(3)} in ${lane.left.toFixed(3)}..${lane.right.toFixed(3)}`);
      }
    }
    let active: Tile[] = [];
    for (const tile of [...list].sort((a, b) => a.y - b.y)) {
      active = active.filter(a => a.y + a.height > tile.y + epsilon);
      for (const other of active) {
        if (other.x < tile.x + tile.width - epsilon && tile.x < other.x + other.width - epsilon) {
          found.add('pairs of same-key tiles drawn over each other', `${other.id}/${tile.id} MIDI ${pitch}`);
        }
      }
      active.push(tile);
    }
  }
  return found.lines();
}
