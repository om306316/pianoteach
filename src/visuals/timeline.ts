import type { LessonEvent, Song, SongNote, SongTrack } from '../contracts';
import { tempoMap } from '../engine/timeline';

export type Staff = 'treble' | 'bass';
export type DisplayNote = SongNote & { stave: Staff; startMs: number; durationMs: number };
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

// Index once per song/filter change. A prefix of release beats keeps long, already
// sounding notes in the runway without scanning the song on every transport tick.
export function makeTimeline(song: Song, events?: readonly LessonEvent[]) {
  const time = tempoMap(song);
  const sources = new Map<string, SongTrack>();
  const staves = new Map<SongTrack, ReturnType<typeof staffFor>>();
  const visible = new Set<SongTrack>();
  const notes: DisplayNote[] = [];
  const rests: Rest[] = [];
  const byId = new Map<string, DisplayNote>();
  const starts = new Map<number, number>();
  const include = (note: SongNote, startBeat: number, track?: SongTrack) => {
    if (track) visible.add(track);
    const hand = note.hand ?? (track?.hand === 'both' ? undefined : track?.hand);
    const stave = track ? staves.get(track)!(note) : note.midiNote < 60 ? 'bass' : 'treble';
    const startMs = time.millisecondsAt(startBeat);
    const durationMs = time.millisecondsAt(startBeat + note.durationBeats) - startMs;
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
      for (const note of event.notes) include(note, event.startBeat, sources.get(note.id));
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
    notes, byId, measures, rests, endBeat, time,
    sounding(start: number, end: number) {
      const first = lowerBound(through, start, n => n);
      return notes.slice(first, lowerBound(notes, end, onset))
        .filter(note => note.startBeat + note.durationBeats > start);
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
