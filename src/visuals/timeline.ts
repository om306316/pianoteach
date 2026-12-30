import type { LessonEvent, Song, SongNote, SongTrack } from '../contracts';
import { selectedVoices } from '../contracts/lesson';
import { lessonScore, tempoMap } from '../engine/timeline';
import type { MidiInspection } from '../music/midiAnalysis';
import { estimateMidiNotation } from '../music/midiNotation';

export type Staff = 'treble' | 'bass';
export type DisplayNote = SongNote & {
  stave: Staff;
  startMs: number;
  durationMs: number;
  lane?: { index: number; count: number };
};
type Rest = NonNullable<SongTrack['rests']>[number] & { stave: Staff };
type Clef = NonNullable<SongTrack['clefs']>[number];
type Timed = { startBeat: number };
type Measure = Timed & { measure: number; label?: string };

// Printed labels (including pickup "0") can differ from the one-based practice index.
export function measureLabel({ measures }: { measures?: readonly Measure[] }, measure: number) {
  const indexed = measures?.[measure - 1];
  const bar = indexed?.measure === measure ? indexed : measures?.find(m => m.measure === measure);
  return bar?.label ?? String(measure);
}

function lowerBound<T>(items: readonly T[], value: number, at: (item: T) => number) {
  let left = 0;
  let right = items.length;
  while (left < right) {
    const mid = (left + right) >>> 1;
    if (at(items[mid]) < value) left = mid + 1;
    else right = mid;
  }
  return left;
}

const order = (a: Timed, b: Timed) => a.startBeat - b.startBeat;
const onset = (item: Timed) => item.startBeat;

export function between<T extends Timed>(items: readonly T[], start: number, end: number) {
  return items.slice(lowerBound(items, start, onset), lowerBound(items, end, onset));
}

function staffFor(track: SongTrack) {
  const clefs = new Map<number, Clef[]>();
  for (const clef of [...track.clefs ?? []].sort(order)) {
    const staff = clef.staff ?? 1;
    if (!clefs.has(staff)) clefs.set(staff, []);
    clefs.get(staff)!.push(clef);
  }
  return (item: Timed & { staff?: number; hand?: string; midiNote?: number }): Staff => {
    const markings = clefs.get(item.staff ?? 1);
    if (markings) {
      const index = lowerBound(markings, item.startBeat, onset);
      const sign = markings[markings[index]?.startBeat === item.startBeat ? index : index - 1]?.sign;
      if (sign === 'G') return 'treble';
      if (sign === 'F') return 'bass';
    }
    if (item.staff === 2) return 'bass';
    const hand = item.hand ?? track.hand;
    if (hand === 'left') return 'bass';
    if (hand === 'right') return 'treble';
    return (item.midiNote ?? 60) < 60 ? 'bass' : 'treble';
  };
}

const release = (n: DisplayNote) => n.startBeat + n.durationBeats;

// Partition only overlapping intervals of the same pitch. Reuse released
// slots so a long run of legato repeats doesn't get progressively narrower.
function splitLanes(notes: DisplayNote[]) {
  const parts = new Map<number, { end: number; group: DisplayNote[] }>();
  function layout(group: DisplayNote[]) {
    if (group.length < 2) return;
    const ends = group.slice().sort((a, b) => release(a) - release(b));
    const free: number[] = [];
    let count = 0, next = 0;
    for (const note of group) {
      while (ends[next]?.lane && ends[next].startBeat < note.startBeat && release(ends[next]) <= note.startBeat + 1e-9) {
        free.push(ends[next++].lane!.index);
      }
      note.lane = { index: free.pop() ?? count++, count: 0 };
    }
    for (const note of group) note.lane!.count = count;
  }
  for (const note of notes) {
    const part = parts.get(note.midiNote) ?? { end: 0, group: [] };
    if (part.end <= note.startBeat + 1e-9 && part.group.at(-1)?.startBeat !== note.startBeat) {
      layout(part.group);
      part.group.length = 0;
    }
    part.group.push(note);
    part.end = Math.max(part.end, release(note));
    parts.set(note.midiNote, part);
  }
  for (const { group } of parts.values()) layout(group);
}

// Index once per song/filter change. A prefix of release beats keeps long, already
// sounding notes in the runway without scanning the song on every transport tick.
export function makeTimeline(song: Song, events?: readonly LessonEvent[]) {
  const time = tempoMap(song);
  const sources = new Map<string, SongTrack>();
  const staves = new Map<SongTrack, ReturnType<typeof staffFor>>();
  const visible = new Set<SongTrack>();
  const notes: DisplayNote[] = [];
  let longestMs = 0;
  const rests: Rest[] = [];
  const byId = new Map<string, DisplayNote>();
  const starts = new Map<number, number>();
  const include = (note: SongNote, startBeat: number, track?: SongTrack) => {
    if (track) visible.add(track);
    const hand = note.hand ?? (track?.hand === 'both' ? undefined : track?.hand);
    const stave = track ? staves.get(track)!(note) : note.midiNote < 60 ? 'bass' : 'treble';
    const startMs = time.millisecondsAt(startBeat);
    const durationMs = time.millisecondsAt(startBeat + note.durationBeats) - startMs;
    longestMs = Math.max(longestMs, durationMs);
    const item = { ...note, hand, startBeat, stave, startMs, durationMs };
    notes.push(item);
    byId.set(note.id, item);
    starts.set(note.measure, Math.min(starts.get(note.measure) ?? Infinity, startBeat));
  };
  for (const track of song.tracks) {
    staves.set(track, staffFor(track));
    for (const note of track.notes) {
      if (events) sources.set(note.id, track);
      else include(note, note.startBeat, track);
    }
  }
  if (events) {
    for (const event of events) {
      for (const target of event.notes) {
        for (const note of selectedVoices(target)) include(note, event.startBeat, sources.get(note.id));
      }
    }
  }
  for (const track of visible) {
    for (const rest of track.rests ?? []) {
      rests.push({ ...rest, stave: staves.get(track)!(rest) });
      starts.set(rest.measure, Math.min(starts.get(rest.measure) ?? Infinity, rest.startBeat));
    }
  }
  const measures: Measure[] = (song.measures?.length
    ? [...song.measures] : [...starts].map(([measure, startBeat]) => ({ measure, startBeat }))).sort(order);
  notes.sort((a, b) => order(a, b) || a.midiNote - b.midiNote);
  splitLanes(notes);
  rests.sort(order);
  let endBeat = 0;
  function extend(item: Timed & { durationBeats: number }) {
    endBeat = Math.max(endBeat, item.startBeat + item.durationBeats);
    return endBeat;
  }
  const through = notes.map(extend);
  rests.forEach(extend);
  song.measures?.forEach(extend);
  const signatures = [...song.timeSignatureChanges ?? []].sort(order);
  return {
    notes, byId, measures, rests, endBeat, time, longestMs,
    sounding(start: number, end: number) {
      const first = lowerBound(through, start, n => n);
      return notes.slice(first, lowerBound(notes, end, onset))
        .filter(note => note.startBeat === start || release(note) > start);
    },
    signatureAt(beat: number) {
      const i = lowerBound(signatures, beat, onset);
      return signatures[signatures[i]?.startBeat === beat ? i : i - 1] ?? song.timeSignature;
    },
    noteAt(beat: number) {
      return notes[Math.min(notes.length - 1, lowerBound(notes, beat, onset))];
    },
  };
}

export type Timeline = ReturnType<typeof makeTimeline>;

// Derive notation from the current voices only. Never feed these rests back into the lesson or the roll.
export function makeScoreTimeline(song: Song, events?: readonly LessonEvent[], inspection?: MidiInspection) {
  if (song.sourceType !== 'midi' || !song.metadata.midi) {
    return { ...makeTimeline(song, events), notationWarnings: [] };
  }
  // A review can reuse its own analysis. Lesson events define a different set of voices.
  const score = events ? estimateMidiNotation(lessonScore(song, events)) : estimateMidiNotation(song, inspection);
  return { ...makeTimeline(score.song), notationWarnings: score.notationWarnings };
}
