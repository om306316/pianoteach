// QA: plays bundled repertoire through KeyFlow's own practice pipeline. The parser, evaluator
// (createLesson), PracticeTransport, TypeScript audio bridge (createAudioPort), falling-tile geometry
// and sheet-music layout are the app's code; this file only plays the notes and records what the app
// did. The native side is a synthetic in-process stand-in: no Kotlin MIDI driver, device or speaker.
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createAudioPort, SCORE_STRIDE, type NativeAudio } from '../../../modules/keyflow-audio/src/bridge';
import {
  noteName, preferencesSchema, songSchema, type Lesson, type LessonEvent, type LessonOptions, type LessonSnapshot, type Song,
} from '../../../src/contracts';
import { createLesson } from '../../../src/engine';
import { measureGrid, requiresPolyphony, resolveHand, tempoMap } from '../../../src/engine/timeline';
import { parseMusicFile } from '../../../src/music';
import { ESTIMATED_NOTATION } from '../../../src/music/midiNotation';
import { checkpoint, lessonOptions, newRun, type Run } from '../../../src/practice/session';
import { PracticeTransport } from '../../../src/practice/transport';
import { fitRange, pianoGeometry } from '../../../src/visuals/piano';
import { runwayScale, tileBounds } from '../../../src/visuals/scene';
import { layoutScore, scoreWindow } from '../../../src/visuals/scoreLayout';
import { makeScoreTimeline, makeTimeline, type DisplayNote, type Timeline } from '../../../src/visuals/timeline';
import { assignedHandsPolicy, expectedSelection, laneProblems, rollProblems, selectionNotation, staveProblems, timelineProblems, type ExpectedSelection } from './selection';

// The velocity the practice transport plays for a note without one (src/practice/transport.ts), and the
// one src/music/scoreMidi.ts writes for such a note in a derived performance (DEFAULT_VELOCITY).
export const PRACTICE_DEFAULT_VELOCITY = 80;

export type HandOption = 'both' | 'right' | 'left' | 'melody';

export interface QaArrangement {
  id: string;
  songId: string;
  title: string;
  level: number;
  kind: string;
  rightsStatus: string;
  handMode: 'right_hand' | 'left_hand' | 'both_hands';
  handsStatus: 'explicit' | 'inferred' | 'unknown';
  tempo: number;
  sourceFormat: string;
  scoreFile: { path: string; mediaType: string; bytes: number; sha256: string };
  trackHands: Record<string, 'left' | 'right'>;
  metrics: { noteCount: number; rightNoteCount: number; leftNoteCount: number };
}

// The music a reviewed transcription must contain, as recorded in its lock beside the reviewed file
// (content/sources/ndl-transcriptions.json). Melody bars are "pitch:quarter-beats" tokens; "r" is a rest.
export interface TranscriptionExpectation {
  noteEvents: number;
  bars: number;
  totalQuarterBeats: number;
  keySignature: string;
  pickupBeats: number;
  range: { min: number; max: number };
  hand: 'left' | 'right';
  melody: string[];
  sourceTempo: number | null;
}

export function transcriptionExpectations(dir = process.cwd()): Record<string, TranscriptionExpectation> {
  const path = join(dir, 'content/sources/ndl-transcriptions.json');
  if (!existsSync(path)) return {};
  const items: any[] = JSON.parse(readFileSync(path, 'utf8')).items ?? [];
  return Object.fromEntries(items.filter(i => i.expected).map(i => [i.arrangementId, { ...i.expected, sourceTempo: i.sourceTempo ?? null }]));
}

// Bar by bar, what the practised song contains, with rests read from the gaps between notes.
export function melodyBars(song: Song): string[] {
  const grid = measureGrid(song);
  const notes = song.tracks.flatMap(t => t.notes).sort((a, b) => a.startBeat - b.startBeat || a.midiNote - b.midiNote);
  const round = (x: number) => Math.round(x * 1000) / 1000;
  return Array.from(grid.slice(0, -1), (start, i) => {
    const end = grid[i + 1];
    const tokens: string[] = [];
    let cursor = start;
    for (const n of notes.filter(x => x.startBeat >= start - 1e-6 && x.startBeat < end - 1e-6)) {
      if (n.startBeat - cursor > 1e-6) tokens.push(`r:${round(n.startBeat - cursor)}`);
      tokens.push(`${noteName(n.midiNote)}:${round(n.durationBeats)}`);
      cursor = Math.max(cursor, n.startBeat + n.durationBeats);
    }
    if (end - cursor > 1e-6) tokens.push(`r:${round(end - cursor)}`);
    return tokens.join(' ');
  });
}

export function transcriptionProblems(song: Song, expected: TranscriptionExpectation): string[] {
  const problems: string[] = [];
  const notes = song.tracks.flatMap(t => t.notes.map(n => ({ n, hand: resolveHand(n, t) })));
  const bars = melodyBars(song);
  const grid = measureGrid(song);
  if (notes.length !== expected.noteEvents) problems.push(`${notes.length} notes, the review lists ${expected.noteEvents}`);
  if (bars.length !== expected.bars || Math.abs(grid[grid.length - 1] - expected.totalQuarterBeats) > 1e-6) problems.push(`${bars.length} bars of ${grid[grid.length - 1]} beats, the review lists ${expected.bars} bars of ${expected.totalQuarterBeats}`);
  if ((song.pickupBeats ?? 0) !== expected.pickupBeats) problems.push(`pickup ${song.pickupBeats ?? 0}, the review lists ${expected.pickupBeats}`);
  if (song.keySignature !== expected.keySignature) problems.push(`key "${song.keySignature}", the print has "${expected.keySignature}" (no key may be inferred)`);
  const pitches = notes.map(x => x.n.midiNote);
  if (Math.min(...pitches) !== expected.range.min || Math.max(...pitches) !== expected.range.max) problems.push(`range ${Math.min(...pitches)}-${Math.max(...pitches)}, the review lists ${expected.range.min}-${expected.range.max}`);
  if (!notes.every(x => x.hand === expected.hand)) problems.push(`not every note is practised with the ${expected.hand} hand`);
  expected.melody.forEach((bar, i) => { if (bars[i] !== bar) problems.push(`bar ${i + 1} is "${bars[i] ?? ''}", the review has "${bar}"`); });
  if (expected.sourceTempo === null) {
    // The print has no tempo: the file must not gain one, so the app's own fallback applies and says so.
    if ((song.tempoChanges ?? []).some(t => t.tempo !== song.tempo) || !(song.metadata?.warnings ?? []).some(w => /No opening tempo/.test(w))) problems.push('a tempo mark appears that the print does not have');
  }
  return problems;
}

// For each pitch and onset, the longest written duration among the notes that sound it.
export function longestVoices(notes: readonly { startBeat: number; midiNote: number; durationBeats: number }[]): Map<string, number> {
  const longest = new Map<string, number>();
  for (const n of notes) {
    const key = `${n.startBeat}|${n.midiNote}`;
    longest.set(key, Math.max(longest.get(key) ?? 0, n.durationBeats));
  }
  return longest;
}

export interface QaSong {
  id: string;
  title: string;
  category: string;
  copyright: { status: string };
  arrangements: QaArrangement[];
}

// The app's loader when the library integration provides one; otherwise a test-only stand-in that
// applies the catalogue's trackHands exactly as the shared contract describes.
export interface Loader {
  name: string;
  // True for the QA stand-in: such a run is evidence about the content, not about the shipped loader.
  provisional: boolean;
  song(entry: QaSong, arrangement: QaArrangement, bytes: Uint8Array): Song;
  hands(arrangement: QaArrangement): readonly HandOption[];
}

export const fallbackLoader: Loader = {
  name: 'QA stand-in (tools/content/lib/practice.ts)',
  provisional: true,
  song(entry, arrangement, bytes) {
    const song = parseMusicFile({ id: arrangement.id, name: basename(arrangement.scoreFile.path), bytes });
    if (arrangement.handsStatus !== 'unknown') {
      for (const track of song.tracks) {
        const hand = arrangement.trackHands[track.id];
        if (hand) track.hand = hand;
      }
    }
    return songSchema.parse({ ...song, title: `${entry.title} — ${arrangement.title}` });
  },
  hands: a => a.handsStatus === 'unknown' || a.handMode !== 'both_hands' ? ['both'] : ['both', 'right', 'left', 'melody'],
};

// Only a missing module selects the stand-in. A module that fails to load or lacks the contract is an
// error, never a silent fallback.
export async function resolveLoader(): Promise<Loader> {
  const path = '../../../src/repertoire/arrangements';
  let app: Record<string, unknown>;
  try {
    app = await import(path);
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    const missing = (code === 'MODULE_NOT_FOUND' || code === 'ERR_MODULE_NOT_FOUND') && /repertoire[\\/]arrangements/.test(message ?? '');
    if (!missing) throw error;
    return fallbackLoader;
  }
  if (typeof app.arrangementSong !== 'function' || typeof app.handOptions !== 'function') {
    throw new Error('src/repertoire/arrangements.ts must export arrangementSong(entry, arrangement, bytes) and handOptions(arrangement)');
  }
  return { name: 'src/repertoire/arrangements.ts', provisional: false, song: app.arrangementSong as Loader['song'], hands: app.handOptions as Loader['hands'] };
}

// A synthetic native module that records what KeyFlow asks the speaker to do. Synthetic MIDI packets
// enter through the production TypeScript bridge (createAudioPort) in the shape the Kotlin MIDI parser
// emits; real native playback and real MIDI hardware are not exercised.
export function recordingPort() {
  const signals = new EventEmitter();
  let clock = 0;
  let pending: ReturnType<NativeAudio['readInput']> = [];
  const plays: { at: number; pitch: number; velocity: number; durationMs: number }[] = [];
  const clicks: { at: number; accent: boolean }[] = [];
  const stops: number[] = [];
  let silences = 0;
  let scoreOrigin = 0;
  const unsupported = async (): Promise<never> => { throw new Error('No Android device in QA'); };
  const native: NativeAudio = {
    nowMs: () => clock,
    status: async () => ({ microphone: false, simulation: 'fake' }),
    readInput() {
      const batch = pending;
      pending = [];
      return batch;
    },
    addListener(name, listener) {
      signals.on(name, listener);
      return { remove: () => { signals.off(name, listener); } };
    },
    devices: async () => [], connect: unsupported, disconnect: unsupported,
    pairedBluetoothDevices: unsupported, connectBluetooth: unsupported,
    startMicrophone: unsupported, stopMicrophone: unsupported,
    startScore(data, _start, _end, positionMs, _loop, beats, metronome) {
      scoreOrigin = clock;
      if (metronome) for (let i = 0; i < beats.length; i += 4) {
        for (let j = 0; j < beats[i + 2]; j++) {
          clicks.push({ at: clock + beats[i] + j * beats[i + 1] - positionMs, accent: j === 0 && beats[i + 3] === 1 });
        }
      }
      for (let i = 0; i < data.length; i += SCORE_STRIDE) {
        plays.push({ at: clock + data[i + 2] - positionMs, pitch: data[i], velocity: data[i + 1],
          durationMs: data[i + 3] - data[i + 2] });
      }
      return 1;
    },
    scoreElapsedMs() { return clock - scoreOrigin; },
    setScoreClick() {},
    scoreTouch() { throw new Error('A Demo should not invent touch input.'); },
    sustain() { throw new Error('The user pedal was not enabled for this run.'); },
    play(pitch, velocity, durationMs) { plays.push({ at: clock, pitch, velocity, durationMs }); },
    playBacking() { throw new Error('Accompaniment was not enabled for this run.'); },
    stopBacking() { throw new Error('Accompaniment was not enabled for this run.'); },
    click(accent) { clicks.push({ at: clock, accent }); },
    stop(pitch) { stops.push(pitch); },
    silence() { silences++; },
  };
  return {
    port: createAudioPort(native), plays, clicks, stops,
    silences: () => silences,
    at(ms: number) { clock = ms; },
    midi(at: number, pitch: number, down: boolean, velocity: number) {
      clock = at;
      pending = [{ source: 'midi', channel: 0, eventType: down ? 'note_on' : 'note_off', midiNote: pitch, velocity: down ? velocity : 0, timestampMs: at, confidence: 1 }];
      signals.emit('onInputReady');
    },
  };
}

interface Action { at: number; pitch: number; down: boolean; velocity: number }

// One key press: the expected physical targets from selection.ts, or a lesson's own events.
export interface Strike { startBeat: number; midiNote: number; durationBeats: number; velocity?: number }

// A pianist who strikes every required note on time and lifts each key when its note ends.
// A key that is still down is lifted before it is struck again, as on a real piano. Given the
// independently selected targets, an omitted or extra lesson target surfaces as an extra or missed key.
export function performance(lesson: Lesson, passes: { origin: number; events?: readonly LessonEvent[]; targets?: readonly Strike[] }[]): Action[] {
  const edges: { at: number; down: boolean; pitch: number; velocity: number; owner: number }[] = [];
  let owner = 0;
  for (const { origin, events = lesson.events, targets } of passes) {
    const strikes = targets ?? events.flatMap(e => e.notes.map(n => ({ startBeat: e.startBeat, midiNote: n.midiNote, durationBeats: n.durationBeats, velocity: n.velocity })));
    for (const note of strikes) {
      owner++;
      const velocity = Math.max(1, Math.min(127, note.velocity ?? 80));
      edges.push({ at: origin + lesson.millisecondsAt(note.startBeat), down: true, pitch: note.midiNote, velocity, owner });
      edges.push({ at: origin + lesson.millisecondsAt(note.startBeat + note.durationBeats), down: false, pitch: note.midiNote, velocity, owner });
    }
  }
  edges.sort((a, b) => a.at - b.at || Number(a.down) - Number(b.down) || a.owner - b.owner);
  const held = new Map<number, number>();
  const actions: Action[] = [];
  for (const edge of edges) {
    if (!edge.down) {
      if (held.get(edge.pitch) !== edge.owner) continue;
      held.delete(edge.pitch);
      actions.push({ at: edge.at, pitch: edge.pitch, down: false, velocity: 0 });
      continue;
    }
    if (held.has(edge.pitch)) actions.push({ at: edge.at, pitch: edge.pitch, down: false, velocity: 0 });
    held.set(edge.pitch, edge.owner);
    actions.push({ at: edge.at, pitch: edge.pitch, down: true, velocity: edge.velocity });
  }
  return actions;
}

// Input IDs are unique per process: the evaluator ignores a repeated ID as a duplicate delivery.
let inputSeq = 0;

function play(lesson: Lesson, actions: readonly Action[]): LessonSnapshot {
  let last = lesson.snapshot();
  for (const a of actions) {
    last = lesson.input({
      id: `qa:${++inputSeq}`, source: 'midi', channel: 0, eventType: a.down ? 'note_on' : 'note_off',
      midiNote: a.pitch, noteName: noteName(a.pitch), velocity: a.down ? a.velocity : 0, timestampMs: a.at, confidence: 1,
    });
  }
  return last;
}

const targets = (events: readonly LessonEvent[]) => events.reduce((sum, e) => sum + e.notes.length, 0);

export interface RunRecord {
  selection: HandOption;
  mode: 'wait' | 'continuous' | 'demo';
  // Every input is synthetic and in-process: no device, Kotlin MIDI driver or speaker is involved.
  input: 'synthetic MIDI (evaluator)' | 'synthetic MIDI port (transport)' | 'synthetic touch (transport)' | 'none';
  tempoPercent: number;
  section: string;
  targets: number;
  correct: number;
  accuracy: number;
  phase: string;
}

export interface PracticeResult {
  id: string;
  songId: string;
  loader: string;
  hands: HandOption[];
  noteCount: number;
  // A MIDI performance derived from this printed score (score sourceType kept, MIDI evidence attached),
  // and how many of its notes without a written velocity play at the practice default.
  derivedScore: boolean;
  velocityDefaults: number;
  // Same pitch at the same onset (e.g. two voices on one key): one Wait target, one key press.
  unisons: number;
  bothTargets: number;
  // Per offered selection, the one-to-one comparison's scope: physical targets, selected voices,
  // targets with more than one voice, and tiles drawn in a split key lane.
  selections: { selection: HandOption; targets: number; voices: number; unisonTargets: number; laneSplitTiles: number }[];
  range: [number, number] | null;
  runs: RunRecord[];
  renderer: 'score time' | 'legacy beats' | null;
  tiles: {
    selection: HandOption; notes: number; distinctDurations: number; distinctHeights: number;
    shortest: { duration: number; height: number }; longest: { duration: number; height: number };
  }[];
  // Across all offered selections. The label is null only if no page could be laid out.
  sheet: { pages: number; heads: number; staves: string[]; estimated: boolean | null; byClef: number; byHand: number };
  playback: { plays: number; notes: number; clicks: number; sustained: number };
  microphone: { selection: HandOption; monophonic: boolean }[];
  failures: string[];
}

function checkSheet(song: Song, want: ExpectedSelection, sheet: Timeline, result: PracticeResult) {
  const problem = (message: string) => result.failures.push(`${want.selection} sheet: ${message}`);
  const estimated = song.sourceType === 'midi';
  const drawn: DisplayNote[] = [];
  const staves = new Set<string>();
  const lastStart = sheet.notes.at(-1)?.startBeat ?? 0;
  let previous = -1;
  let badHeads = 0;
  let badValues = 0;
  let mislabelled = 0;
  for (let beat = 0; beat <= lastStart;) {
    const page = scoreWindow(sheet, beat, 760);
    if (page.start <= previous) {
      problem(`score window did not advance past beat ${previous}`);
      break;
    }
    previous = page.start;
    const layout = layoutScore(sheet, page.start, page.span, 760, 240, estimated);
    result.sheet.pages++;
    result.sheet.estimated = layout.estimated;
    if (layout.estimated !== estimated) mislabelled++;
    for (const s of layout.systems) staves.add(s.stave);
    for (const head of layout.heads) {
      drawn.push(head.note);
      if (!Number.isFinite(head.x) || !Number.isFinite(head.y) || head.x < 0 || head.x > 760 || head.y < 0 || head.y > 240) badHeads++;
      if (!Number.isFinite(head.length) || head.length <= 0) badValues++;
    }
    beat = page.start + page.span;
  }
  if (badHeads) problem(`${badHeads} note heads outside the page`);
  if (badValues) problem(`${badValues} note heads have no drawable value`);
  if (mislabelled) problem(`${mislabelled} pages do not have the required estimated=${estimated} label`);
  for (const issue of rollProblems(want, sheet.notes)) problem(`timeline: ${issue}`);
  for (const issue of rollProblems(want, drawn)) problem(`pages: ${issue}`);

  const hands = new Set([...want.voices.values()].map(v => v.hand));
  const twoHandMidi = estimated && hands.has('left') && hands.has('right');
  const placed = staveProblems(selectionNotation(song, want), drawn, { handRule: twoHandMidi });
  for (const issue of placed.problems) problem(issue);
  if (estimated && song.metadata.midi && placed.byClef !== drawn.length) {
    problem(`${drawn.length - placed.byClef} estimated notes without a G or F clef in force`);
  }
  if (twoHandMidi && !placed.byClef && !(staves.has('treble') && staves.has('bass'))) {
    problem(`a two-hand MIDI score shows only ${[...staves].join('/')}`);
  }
  result.sheet.heads += drawn.length;
  result.sheet.byClef += placed.byClef;
  result.sheet.byHand += placed.byHand;
  result.sheet.staves = [...new Set([...result.sheet.staves, ...staves])].sort();
}

const t0 = 10_000;

export function practiceArrangement(entry: QaSong, arrangement: QaArrangement, bytes: Uint8Array, loader: Loader, expected?: TranscriptionExpectation): PracticeResult {
  const failures: string[] = [];
  const fail = (ok: unknown, message: string) => { if (!ok) failures.push(message); return !!ok; };
  const result: PracticeResult = {
    id: arrangement.id, songId: entry.id, loader: loader.name, hands: [], noteCount: 0, derivedScore: false, velocityDefaults: 0, unisons: 0, bothTargets: 0, selections: [], range: null, runs: [], renderer: null, tiles: [],
    sheet: { pages: 0, heads: 0, staves: [], estimated: null, byClef: 0, byHand: 0 }, playback: { plays: 0, notes: 0, clicks: 0, sustained: 0 }, microphone: [], failures,
  };

  let song: Song;
  try {
    song = songSchema.parse(loader.song(entry, arrangement, bytes));
  } catch (error) {
    fail(false, `load: ${(error as Error).message}`);
    return result;
  }
  const notes = song.tracks.flatMap(t => t.notes.map(n => ({ n, track: t, hand: resolveHand(n, t, song), explicit: n.hand ?? (t.hand === 'both' ? undefined : t.hand) })));
  // MIDI never guesses a hand; legacy printed scores keep the engine's pitch fallback.
  const strictHands = assignedHandsPolicy(song);
  result.noteCount = notes.length;
  const pitches = notes.map(x => x.n.midiNote);
  result.range = pitches.length ? [Math.min(...pitches), Math.max(...pitches)] : null;
  fail(notes.length === arrangement.metrics.noteCount, `load: ${notes.length} notes, catalogue says ${arrangement.metrics.noteCount}`);
  fail(song.id === arrangement.id, `load: song id ${song.id} is not the arrangement id`);
  // The loader may assign hands, bars and titles, and may play a printed score through a MIDI performance
  // derived from it, but never change a note's id, track, pitch, timing or written velocity: compare with a
  // plain parse of the file. The one allowed difference: a genuinely derived performance of a printed score
  // (the score's own sourceType kept, the derived file's MIDI evidence attached) plays a note that has no
  // written velocity at the practice default, as the transport already does.
  const file = parseMusicFile({ id: arrangement.id, name: basename(arrangement.scoreFile.path), bytes });
  const midi = song.metadata.midi;
  const derived = arrangement.sourceFormat !== 'midi' && file.sourceType !== 'midi' && !file.metadata.midi &&
    song.sourceType === file.sourceType && !!midi;
  result.derivedScore = derived;
  fail(song.sourceType === file.sourceType && file.sourceType === arrangement.sourceFormat, 'load: the source format changed');
  // Check the loader before the practice view re-estimates a selection. The view
  // must not be able to repair a missing performance or missing catalogue notation.
  if (!loader.provisional) {
    if (file.sourceType === 'midi') {
      fail(midi && midi.sha256 === file.metadata.midi?.sha256 && midi.ticksPerQuarterNote === file.metadata.midi.ticksPerQuarterNote,
        'load: missing or different original MIDI evidence');
      const notated = song.tracks.every(track =>
        !track.notes.length || (track.clefs?.length && track.notes.every(n => n.voice && n.staff && n.spelling)));
      fail(song.metadata.warnings?.[0] === ESTIMATED_NOTATION && notated, 'load: missing estimated MIDI notation');
    } else {
      fail(derived, 'load: the printed score has no derived MIDI performance');
    }
  }
  const raw = new Map(file.tracks.flatMap(t => t.notes.map(n => [n.id, { n, track: t.id }] as const)));
  let altered = 0;
  let moved = 0;
  let revoiced = 0;
  let wrongTicks = 0;
  for (const { n, track } of notes) {
    const r = raw.get(n.id);
    if (!r) {
      altered++;
      continue;
    }
    if (r.track !== track.id) moved++;
    if (r.n.midiNote !== n.midiNote || r.n.startBeat !== n.startBeat || r.n.durationBeats !== n.durationBeats) altered++;
    if (midi) {
      const start = r.n.startTick ?? Math.round(r.n.startBeat * midi.ticksPerQuarterNote);
      const end = r.n.endTick ?? Math.round((r.n.startBeat + r.n.durationBeats) * midi.ticksPerQuarterNote);
      if (n.startTick !== start || n.endTick !== end || n.sourceMidiNote !== r.n.midiNote) wrongTicks++;
    }
    if (derived && r.n.velocity === undefined) {
      if (n.velocity === PRACTICE_DEFAULT_VELOCITY) result.velocityDefaults++;
      else revoiced++;
    } else if (r.n.velocity !== n.velocity) revoiced++;
  }
  fail(altered === 0 && raw.size === notes.length, `load: ${altered} notes differ in pitch, onset, duration or id from the file`);
  fail(wrongTicks === 0, `load: ${wrongTicks} notes lack matching MIDI attack and release evidence`);
  fail(moved === 0, `load: ${moved} notes are not in their own track of the file`);
  fail(revoiced === 0, `load: ${revoiced} notes do not keep the file's velocity (only a derived performance of a printed score may play an absent written velocity at ${PRACTICE_DEFAULT_VELOCITY})`);
  fail(Math.abs(song.tempo - arrangement.tempo) < 0.01, `load: tempo ${song.tempo}, catalogue says ${arrangement.tempo}`);
  if (expected) for (const p of transcriptionProblems(song, expected)) fail(false, `transcription: ${p}`);

  // Hands: the catalogue's assignment reaches the practice engine; unknown hands are never guessed.
  const hands = [...loader.hands(arrangement)];
  result.hands = hands;
  fail(hands[0] === 'both' || hands.includes('both'), 'hands: combined practice is always offered');
  if (arrangement.handsStatus === 'unknown') {
    fail(hands.length === 1 && hands[0] === 'both', `hands: unknown hands offer ${hands.join('/')}, expected combined practice only`);
    fail(notes.every(x => !x.explicit), 'hands: unknown-hand notes were assigned a hand');
    if (strictHands) {
      const guessed = notes.filter(x => x.hand !== undefined).length;
      fail(guessed === 0, `hands: ${guessed} notes of an unknown-hand MIDI performance resolve to a hand (MIDI never guesses one)`);
    }
  } else {
    fail(notes.every(x => x.explicit), 'hands: a note has no assigned hand (would fall back to the middle-C heuristic)');
    const right = notes.filter(x => x.hand === 'right').length;
    const left = notes.filter(x => x.hand === 'left').length;
    fail(right === arrangement.metrics.rightNoteCount && left === arrangement.metrics.leftNoteCount,
      `hands: right/left ${right}/${left}, catalogue says ${arrangement.metrics.rightNoteCount}/${arrangement.metrics.leftNoteCount}`);
    const crossed = song.tracks.filter(t => arrangement.trackHands[t.id] && t.notes.some(n => resolveHand(n, t, song) !== arrangement.trackHands[t.id]));
    fail(crossed.length === 0, `hands: tracks ${crossed.map(t => t.id).join(', ')} are not practised with the hand the catalogue assigns`);
    if (right && left) {
      const mean = (hand: string) => notes.filter(x => x.hand === hand).reduce((s, x) => s + x.n.midiNote, 0) / notes.filter(x => x.hand === hand).length;
      fail(mean('right') > mean('left'), `hands: the right hand averages ${mean('right').toFixed(1)}, below the left hand's ${mean('left').toFixed(1)}`);
    }
    if (arrangement.handMode === 'both_hands') fail(hands.includes('right') && hands.includes('left'), 'hands: two-hand arrangement lacks Right or Left practice');
    else fail(!hands.includes(arrangement.handMode === 'right_hand' ? 'left' : 'right'), 'hands: single-hand arrangement offers the absent hand');
  }

  const bars = measureGrid(song);
  const scoreEnd = bars[bars.length - 1];
  const options = (selection: HandOption, extra: LessonOptions = {}): LessonOptions => ({ mode: 'wait', hand: selection, countInBeats: 0, ...extra });
  const record = (selection: HandOption, mode: RunRecord['mode'], input: RunRecord['input'], tempoPercent: number, section: string, events: readonly LessonEvent[], end: LessonSnapshot) => {
    result.runs.push({ selection, mode, input, tempoPercent, section, targets: targets(events), correct: end.metrics.correct, accuracy: end.metrics.accuracy, phase: end.phase });
  };
  // Perfect against the independently selected targets, not the lesson's own count.
  const perfect = (label: string, want: ExpectedSelection, end: LessonSnapshot, phases = ['COMPLETED'], passes = 1) => {
    const m = end.metrics;
    const required = passes * want.targets.length;
    fail(phases.includes(end.phase) && m.correct === required && m.wrong === 0 && m.missed === 0 && m.extras === 0 && m.accuracy === 100,
      `${label}: ${end.phase}, ${m.correct}/${required} correct, ${m.wrong} wrong, ${m.missed} missed, ${m.extras} extra, ${m.accuracy}%`);
  };

  for (const selection of hands) {
    let lesson: Lesson;
    try {
      lesson = createLesson(song, options(selection));
    } catch (error) {
      fail(false, `${selection}: lesson does not build: ${(error as Error).message}`);
      continue;
    }
    const events = lesson.events;
    // What this selection must contain, from the song's notes and assigned hands only.
    const want = expectedSelection(song, selection);

    // The selection contains exactly the notes it promises.
    const chosen = notes.filter(x => selection === 'both' || selection === 'melody' || x.hand === selection);
    const unique = new Set(chosen.map(x => `${x.n.startBeat}|${x.n.midiNote}`)).size;
    const onsets = new Set(chosen.map(x => x.n.startBeat)).size;
    fail(targets(events) === (selection === 'melody' ? onsets : unique), `${selection}: ${targets(events)} targets, expected ${selection === 'melody' ? onsets : unique}`);
    if (selection === 'both') {
      result.unisons = chosen.length - unique;
      result.bothTargets = targets(events);
    }
    if (selection === 'right' || selection === 'left') {
      fail(events.every(e => e.notes.every(n => n.hand === selection)), `${selection}: the other hand's notes are required`);
    }
    if (selection === 'melody') {
      const top = new Map<number, number>();
      for (const x of chosen) top.set(x.n.startBeat, Math.max(top.get(x.n.startBeat) ?? 0, x.n.midiNote));
      fail(events.every(e => e.notes.length === 1 && e.notes[0].midiNote === top.get(e.startBeat)), 'melody: an event is not the single top note of its onset');
    }
    // One to one with the source: every physical target once, held for its longest voice; every selected
    // voice once with its own id, pitch, exact onset, duration (cut only at the score end, or at the next
    // onset for Melody) and assigned hand. Equal totals cannot hide an omission paired with a duplicate.
    for (const problem of timelineProblems(want, events)) fail(false, `${selection} timeline: ${problem}`);

    // Microphone hears one note at a time: Melody and single-line selections must be monophonic.
    const monophonic = !requiresPolyphony(events, { mode: 'wait' });
    result.microphone.push({ selection, monophonic });
    if (selection === 'melody') fail(monophonic, 'melody: not monophonic, the microphone cannot follow it');

    // Wait for Me, perfect performance with a MIDI keyboard, straight into the evaluator.
    lesson.start(t0);
    const end = play(lesson, performance(lesson, [{ origin: t0, targets: want.targets }]));
    perfect(`${selection} wait`, want, end);
    record(selection, 'wait', 'synthetic MIDI (evaluator)', 100, 'full', events, end);

    // Falling tiles for this selection: every note gets a lane and its height is its duration.
    const timeline = makeTimeline(song, events);
    const width = 1080;
    const height = 600;
    const geometry = pianoGeometry(fitRange(timeline.notes, width, false), width, 180);
    const scale = runwayScale(height);
    const scoreTime = Number.isFinite(scale.pixelsPerMs) && scale.pixelsPerMs > 0;
    result.renderer = scoreTime ? 'score time' : 'legacy beats';
    fail(scoreTime, `${selection} tiles: the runway has no valid score-time scale`);
    const clock = tempoMap(song);
    let lanes = 0;
    let wrongTime = 0;
    let wrongHeight = 0;
    let wrongInk = 0;
    const sizes: { duration: number; height: number }[] = [];
    for (const note of timeline.notes) {
      const key = geometry.byPitch.get(note.midiNote);
      if (!key) continue;
      lanes++;
      const startMs = clock.millisecondsAt(note.startBeat);
      const durationMs = clock.millisecondsAt(note.startBeat + note.durationBeats) - startMs;
      if (!(Math.abs(note.startMs - startMs) <= 1e-6 && Math.abs(note.durationMs - durationMs) <= 1e-6)) wrongTime++;
      const bounds = tileBounds(note, key, height, note.startMs);
      if (!(Math.abs(bounds.height - durationMs * scale.pixelsPerMs) <= 1e-6 && Math.abs(bounds.y + bounds.height - scale.line) <= 1e-6)) wrongHeight++;
      sizes.push({ duration: durationMs, height: bounds.height });
      if ((selection === 'right' || selection === 'left') && note.hand !== selection) wrongInk++;
    }
    fail(lanes === timeline.notes.length, `${selection} tiles: ${timeline.notes.length - lanes} notes have no key lane`);
    fail(wrongTime === 0, `${selection} tiles: ${wrongTime} notes are not timed by the song's tempo map`);
    fail(wrongHeight === 0, `${selection} tiles: ${wrongHeight} tiles are not proportional to their duration`);
    fail(wrongInk === 0, `${selection} tiles: ${wrongInk} tiles carry the other hand's colour`);
    sizes.sort((a, b) => a.duration - b.duration || a.height - b.height);
    fail(sizes.every((s, i) => !i || s.height >= sizes[i - 1].height - 1e-6), `${selection} tiles: a longer note draws a shorter tile`);
    const distinctDurations = new Set(sizes.map(s => Math.round(s.duration * 1e6))).size;
    const distinctHeights = new Set(sizes.map(s => Math.round(s.height * 1e3))).size;
    if (distinctDurations > 1) fail(distinctHeights > 1, `${selection} tiles: notes of different lengths draw identical tiles`);
    // The roll draws every selected voice exactly once at its own onset, duration and hand, and voices of
    // one key that are on screen together share the key's lane side by side instead of covering each other.
    for (const problem of rollProblems(want, timeline.notes)) fail(false, `${selection} tiles: ${problem}`);
    const rects = timeline.notes.flatMap(note => {
      const key = geometry.byPitch.get(note.midiNote);
      return key ? [{ id: note.id, midiNote: note.midiNote, ...tileBounds(note, key, height, 0) }] : [];
    });
    const keyLanes = new Map([...geometry.byPitch].map(([pitch, key]) => [pitch, { left: key.center - key.tileWidth / 2, right: key.center + key.tileWidth / 2 }]));
    for (const problem of laneProblems(rects, keyLanes)) fail(false, `${selection} tiles: ${problem}`);
    result.selections.push({
      selection, targets: want.targets.length, voices: want.voices.size,
      unisonTargets: want.targets.filter(t => t.voices.length > 1).length, laneSplitTiles: timeline.notes.filter(n => (n.lane?.count ?? 1) > 1).length,
    });
    const round = (s: { duration: number; height: number }) => ({ duration: Math.round(s.duration * 1e3) / 1e3, height: Math.round(s.height * 1e3) / 1e3 });
    result.tiles.push({ selection, notes: timeline.notes.length, distinctDurations, distinctHeights, shortest: round(sizes[0]), longest: round(sizes[sizes.length - 1]) });

    const sheet = song.sourceType === 'midi' && song.metadata.midi ? makeScoreTimeline(song, events) : timeline;
    checkSheet(song, want, sheet, result);

    if (selection !== 'both') continue;

    // Wait for Me never advances by the clock alone, and a wrong key does not unlock the gate.
    const stall = createLesson(song, options('both'));
    stall.start(t0);
    const waiting = stall.tick(t0 + stall.millisecondsAt(events[0].startBeat) + 600_000);
    fail(waiting.phase === 'WAITING_FOR_INPUT' && waiting.index === 0 && !waiting.moving && waiting.beat === events[0].startBeat,
      `wait gate: ${waiting.phase} at index ${waiting.index}, beat ${waiting.beat}`);
    const pitches = new Set(events[0].notes.map(n => n.midiNote));
    const wrongPitch = [1, -1, 2, -2, 3].map(d => events[0].notes[0].midiNote + d).find(p => !pitches.has(p) && p >= 21 && p <= 108)!;
    const at = waiting.clockMs + 10;
    const mistaken = play(stall, [{ at, pitch: wrongPitch, down: true, velocity: 80 }, { at: at + 50, pitch: wrongPitch, down: false, velocity: 0 }]);
    fail(mistaken.index === 0 && mistaken.metrics.wrong + mistaken.metrics.extras === 1, `wait gate: a wrong key moved the lesson (${mistaken.index})`);
    const unlocked = play(stall, events[0].notes.map(n => ({ at: at + 100, pitch: n.midiNote, down: true, velocity: 80 })));
    fail(events.length === 1 ? unlocked.phase === 'COMPLETED' : unlocked.index === 1, 'wait gate: the correct notes did not unlock the next event');

    // Continuous play at the written tempo and at 75%, and the tempo map at 50% / 125%.
    for (const percent of [100, 75]) {
      const tempo = percent === 100 ? undefined : song.tempo * percent / 100;
      const running = createLesson(song, options('both', { mode: 'continuous', tempo }));
      running.start(t0);
      play(running, performance(running, [{ origin: t0, targets: want.targets }]));
      const done = running.tick(t0 + running.millisecondsAt(scoreEnd) + 5_000);
      perfect(`continuous ${percent}%`, want, done);
      record('both', 'continuous', 'synthetic MIDI (evaluator)', percent, 'full', running.events, done);
    }
    for (const percent of [50, 125]) {
      const scaled = createLesson(song, options('both', { tempo: song.tempo * percent / 100 }));
      const drift = events.reduce((worst, e) => Math.max(worst,
        Math.abs(scaled.millisecondsAt(e.startBeat) - lesson.millisecondsAt(e.startBeat) * 100 / percent)), 0);
      fail(drift < 1e-6 * Math.max(1, lesson.millisecondsAt(scoreEnd)), `tempo ${percent}%: onsets drift ${drift} ms from the scaled tempo map`);
    }

    // Measure loop: two perfect passes over a section from the middle of the piece.
    const from = events[Math.floor(events.length / 2)].measure;
    const to = Math.min(from + 1, bars.length - 1);
    try {
      const loop = createLesson(song, options('both', { fromMeasure: from, toMeasure: to, loop: true }));
      const section = expectedSelection(song, 'both', { from, to });
      for (const problem of timelineProblems(section, loop.events)) fail(false, `loop m${from}-${to} timeline: ${problem}`);
      const entryMs = loop.millisecondsAt(bars[from - 1]);
      const first = t0 - entryMs;
      const lastOnset = loop.millisecondsAt(section.targets[section.targets.length - 1].startBeat);
      // Wait for Me restarts the section from the final accepted attack.
      const second = first + lastOnset - entryMs;
      loop.start(t0);
      const looped = play(loop, performance(loop, [{ origin: first, targets: section.targets }, { origin: second, targets: section.targets }]));
      fail(looped.iteration === 3 && looped.index === 0, `loop m${from}-${to}: iteration ${looped.iteration}, index ${looped.index} after two passes`);
      perfect(`loop m${from}-${to}`, section, looped, ['WAITING_FOR_INPUT', 'APPROACHING'], 2);
      record('both', 'wait', 'synthetic MIDI (evaluator)', 100, `loop m${from}-${to} ×2`, loop.events, looped);
    } catch (error) {
      fail(false, `loop m${from}-${to}: ${(error as Error).message}`);
    }

    // Demo: the transport sounds every note through the audio port at its onset, for its length.
    const demoAudio = recordingPort();
    demoAudio.at(t0);
    const demo = new PracticeTransport(song, { mode: 'demo', hand: 'both', countInBeats: 2 }, demoAudio.port);
    demo.play({ source: 'midi', sound: 'app', metronome: true });
    const demoOrigin = t0 + 2 * 60_000 / demo.snapshot().tempo;
    // One attack per voice, even when the evaluator asks for a single physical key.
    const onsetTimes = [...new Set(want.targets.map(t => t.startBeat))];
    const due = [...want.voices.values()].sort((a, b) => a.startBeat - b.startBeat || a.midiNote - b.midiNote ||
      b.durationBeats - a.durationBeats || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const b of onsetTimes) {
      demoAudio.at(demoOrigin + demo.lesson.millisecondsAt(b));
      demo.pulse();
    }
    demoAudio.at(demoOrigin + demo.lesson.millisecondsAt(scoreEnd) + 1_000);
    demo.pulse();
    let misplaced = 0;
    let short = 0;
    let sustained = 0;
    for (const [i, p] of demoAudio.plays.entries()) {
      const n = due[i];
      if (!n || p.pitch !== n.midiNote || p.velocity !== (n.velocity ?? PRACTICE_DEFAULT_VELOCITY) ||
        Math.abs(p.at - demoOrigin - demo.lesson.millisecondsAt(n.startBeat)) > 1e-3) {
        misplaced++;
        continue;
      }
      const written = demo.lesson.millisecondsAt(n.startBeat + n.durationBeats) - demo.lesson.millisecondsAt(n.startBeat);
      if (p.durationMs + 1e-3 < written) short++;
      if (p.durationMs > written + 1e-3) sustained++;
    }
    fail(demo.finished(), `demo: ${demo.phase()} after the last note`);
    fail(demoAudio.plays.length === due.length, `demo: ${demoAudio.plays.length} notes scheduled, ${due.length} voices selected`);
    fail(misplaced === 0, `demo: ${misplaced} notes scheduled with the wrong time, velocity or pitch`);
    fail(short === 0, `demo: ${short} notes sounded shorter than written`);
    fail(demoAudio.clicks.length > 0, 'demo: no metronome');
    fail(demo.snapshot().metrics.correct === 0, 'demo: listening was recorded as practice');
    result.playback = { plays: demoAudio.plays.length, notes: due.length, clicks: demoAudio.clicks.length, sustained };
    record('both', 'demo', 'none', 100, 'full', events, demo.snapshot());

    // The full app path: practice route settings, two-beat count-in, MIDI packets through the native
    // bridge into PracticeTransport, then the progress checkpoint that marks the song complete.
    const preferences = preferencesSchema.parse({ source: 'midi', metronome: false });
    const run: Run = newRun(`qa-${arrangement.id}`, { mode: 'wait', hand: 'both' }, preferences);
    const midiAudio = recordingPort();
    midiAudio.at(t0);
    const live = new PracticeTransport(song, lessonOptions(run, 0), midiAudio.port);
    live.play({ source: 'midi', sound: 'app', metronome: false });
    fail(live.snapshot().phase === 'COUNTDOWN', `transport: ${live.snapshot().phase} instead of a count-in`);
    const liveOrigin = t0 + run.options.countInBeats * 60_000 / live.snapshot().tempo;
    for (const a of performance(live.lesson, [{ origin: liveOrigin, targets: want.targets }])) midiAudio.midi(a.at, a.pitch, a.down, a.velocity);
    const finished = live.snapshot();
    perfect('transport midi wait', want, finished);
    record('both', 'wait', 'synthetic MIDI port (transport)', 100, 'full', live.lesson.events, finished);
    fail(midiAudio.plays.length > 0, 'transport: the app did not sound the played keys');
    const saved = checkpoint(song, run, finished, 1_800_000_000_000);
    fail(saved?.completed === true && saved.fullSong === true && saved.metrics.accuracy === 100, 'progress: the completed run is not saved as a full-song completion');

    // Microphone input is refused for chords rather than graded wrongly.
    const chords = new PracticeTransport(song, { mode: 'wait', hand: 'both' }, recordingPort().port);
    if (chords.polyphonic) {
      let refused = false;
      try { chords.play({ source: 'microphone', sound: 'silent', metronome: false }); } catch (error) { refused = /one note/.test((error as Error).message); }
      fail(refused, 'microphone: a chordal selection was accepted for single-note listening');
    }
  }

  // Touch keyboard: one hand on its own (or the only line) through the on-screen keys.
  const solo = hands.includes('right') ? 'right' : hands[0];
  try {
    const touchAudio = recordingPort();
    touchAudio.at(t0);
    const touch = new PracticeTransport(song, { mode: 'wait', hand: solo, countInBeats: 2 }, touchAudio.port);
    touch.play({ source: 'touch', sound: 'app', metronome: false });
    const origin = t0 + 2 * 60_000 / touch.snapshot().tempo;
    const soloWant = expectedSelection(song, solo);
    for (const a of performance(touch.lesson, [{ origin, targets: soloWant.targets }])) {
      touchAudio.at(a.at);
      touch.touch(a.pitch, a.down);
    }
    perfect(`transport touch ${solo}`, soloWant, touch.snapshot());
    record(solo, 'wait', 'synthetic touch (transport)', 100, 'full', touch.lesson.events, touch.snapshot());
  } catch (error) {
    fail(false, `touch ${solo}: ${(error as Error).message}`);
  }
  return result;
}
