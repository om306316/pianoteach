import type { Hand, LessonEvent, LessonOptions, Song, SongNote, SongTrack } from '../contracts';
import { selectedVoices } from '../contracts/lesson';
import { MAX_MANUAL_BPM } from '../contracts/music';

// Adding a fractional beat duration to Android uptime and subtracting it again
// can lose nanoseconds. This is arithmetic precision, not a musical tolerance.
export const clockEpsilonMs = 0.00001;

export function upperBound<T>(items: ArrayLike<T>, value: number, key: (item: T) => number): number {
  'worklet';
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (key(items[mid]) <= value) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function assignedHandsOnly(song: Song) {
  return (song.sourceType === 'midi' && !!song.metadata.midi) || song.metadata.handPolicy === 'assigned';
}

// A practice split must come from the file or a reviewed assignment, never the legacy pitch fallback.
export function statedHandMode(song: Song, { trackIds, fromMeasure = 1, toMeasure = Infinity }: LessonOptions = {}) {
  const ids = trackIds && new Set(trackIds);
  let left = false;
  let right = false;
  for (const track of song.tracks) {
    if (ids && !ids.has(track.id)) continue;
    for (const note of track.notes) {
      if (note.measure < fromMeasure || note.measure > toMeasure) continue;
      const hand = note.hand ?? track.hand;
      if (hand === 'left') left = true;
      else if (hand === 'right') right = true;
      else return undefined;
    }
  }
  return left && right ? 'both_hands' : left ? 'left_hand' : right ? 'right_hand' : undefined;
}

export function otherHand(song: Song, options: LessonOptions): Hand | undefined {
  if (options.mode === 'demo' || (options.hand !== 'left' && options.hand !== 'right')) return;
  if (statedHandMode(song, options) !== 'both_hands') return;
  return options.hand === 'left' ? 'right' : 'left';
}

// Reuse the evaluator's exact selection, including clipped melody notes and every unison voice.
export function lessonScore(song: Song, events: readonly LessonEvent[]): Song {
  const selected = new Map<string, SongNote>();
  for (const event of events) {
    for (const target of event.notes) for (const note of selectedVoices(target)) selected.set(note.id, note);
  }
  const tracks = song.tracks.map(track => ({
    ...track, notes: track.notes.flatMap(n => selected.get(n.id) ?? []),
  })).filter(track => track.notes.length);
  return { ...song, tracks };
}

// Legacy scores and their checkpoints predate MIDI source evidence.
export function resolveHand(note: SongNote, track: SongTrack): Hand;
export function resolveHand(note: SongNote, track: SongTrack, song: Song): Hand | undefined;
export function resolveHand(note: SongNote, track: SongTrack, song?: Song): Hand | undefined {
  if (note.hand) return note.hand;
  if (track.hand && track.hand !== 'both') return track.hand;
  if (song && assignedHandsOnly(song)) return undefined;
  return note.midiNote < 60 ? 'left' : 'right';
}

// Playback sounds until pedal-up. The written durations used for grading stay intact.
export function sustainedReleases(song: Song, sectionEnd: number) {
  type Pedal = NonNullable<SongTrack['pedals']>[number];
  const pedals = new Map<string, Pedal[]>();
  const releases = new Map<string, number>();
  const part = (track: SongTrack, channel?: number) =>
    `${song.sourceType === 'midi' ? '' : track.id}:${channel ?? track.channel ?? 0}`;
  for (const track of song.tracks) {
    for (const edge of track.pedals ?? []) {
      const key = part(track, edge.channel);
      if (!pedals.has(key)) pedals.set(key, []);
      pedals.get(key)!.push(edge);
    }
  }
  if (!pedals.size) return releases;
  for (const [key, edges] of pedals) {
    edges.sort((a, b) => a.startBeat - b.startBeat || (a.order ?? 0) - (b.order ?? 0));
    pedals.set(key, edges.filter((e, i) => !i || e.down !== edges[i - 1].down));
  }
  const midi = song.metadata.midi;
  for (const track of song.tracks) {
    for (const note of track.notes) {
      const edges = pedals.get(part(track, note.channel));
      const release = note.startBeat + note.durationBeats;
      if (!edges || release >= sectionEnd) continue;
      // At one tick a pedal-down before key-up catches the note; one after it
      // does not. A moved release no longer has a recorded sub-tick order.
      const order = midi && note.endTick !== undefined && Math.abs(note.endTick / midi.ticksPerQuarterNote - release) < 1e-9
        ? note.releaseOrder : undefined;
      const next = upperBound(edges, 0, p => {
        const delta = p.startBeat - release;
        return order !== undefined && p.order !== undefined && Math.abs(delta) < 1e-9 ? p.order - order : delta;
      });
      const previous = edges[next - 1];
      if (previous?.down && (previous.startBeat < release || order !== undefined)) {
        const pedalUp = edges[next]?.startBeat ?? (midi ? midi.durationTicks / midi.ticksPerQuarterNote : sectionEnd);
        if (pedalUp > release) releases.set(note.id, Math.min(sectionEnd, pedalUp));
      }
    }
  }
  return releases;
}

interface TempoSegment { beat: number; ms: number; bpm: number; msPerBeat: number }

// The display thread can cross a tempo boundary between two transport samples.
export function beatAtMs(segments: readonly TempoSegment[], ms: number) {
  'worklet';
  let low = 0, high = segments.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (segments[mid].ms <= ms) low = mid;
    else high = mid;
  }
  const s = segments[low];
  // Snap clock noise, never a whole tick even at 32,767 PPQ and 1 us/quarter.
  const tolerance = Math.min(clockEpsilonMs, s.msPerBeat / 65536);
  if (Math.abs(ms - s.ms) <= tolerance) return s.beat;
  if (high < segments.length && segments[high].ms - ms <= tolerance) return segments[high].beat;
  return s.beat + (ms - s.ms) / s.msPerBeat;
}

export function tempoMap(song: Pick<Song, 'tempo' | 'tempoChanges'>, override?: number) {
  const changes = new Map<number, number>([[0, song.tempo]]);
  for (const c of song.tempoChanges ?? []) changes.set(c.startBeat, c.tempo);
  const opening = changes.get(0)!;
  if (override !== undefined && override > Math.max(MAX_MANUAL_BPM, opening)) {
    throw new RangeError('Choose a practice tempo up to 1,000 BPM or the original opening tempo, whichever is faster.');
  }
  const scale = override === undefined ? 1 : override / opening;
  const segments: TempoSegment[] = [];
  for (const [beat, base] of [...changes].sort(([a], [b]) => a - b)) {
    const bpm = base * scale;
    const prev = segments[segments.length - 1];
    if (prev?.bpm === bpm) continue;
    const ms = prev ? prev.ms + (beat - prev.beat) * prev.msPerBeat : 0;
    const msPerBeat = 60_000 / bpm;
    if (!(msPerBeat > 0) || !Number.isFinite(msPerBeat + ms)) {
      throw new RangeError('Choose a valid positive tempo.');
    }
    segments.push({ beat, ms, bpm, msPerBeat });
  }

  const atBeat = (beat: number) => Math.max(0, upperBound(segments, beat, s => s.beat) - 1);
  return {
    segments,
    millisecondsAt(beat: number) {
      const s = segments[atBeat(beat)];
      return s.ms + (beat - s.beat) * s.msPerBeat;
    },
    beatAt: (ms: number) => beatAtMs(segments, ms),
    bpmAt: (beat: number) => segments[atBeat(beat)].bpm,
    nextChange: (beat: number) => segments[atBeat(beat) + 1]?.beat ?? Infinity,
  };
}

// Entry m - 1 is the start of measure m; the final entry is the score end.
export function measureGrid(song: Song, mode?: LessonOptions['mode']): Float64Array {
  let count = song.totalMeasures ?? 1;
  let lastSound = 0;
  for (const track of song.tracks) {
    // MIDI rests are display estimates, never additional practice time.
    const rests = song.sourceType === 'midi' && song.metadata.midi ? [] : track.rests ?? [];
    for (const spans of [track.notes, rests]) {
      for (const n of spans) {
        count = Math.max(count, n.measure);
        lastSound = Math.max(lastSound, n.startBeat + n.durationBeats);
      }
    }
  }
  const bars = new Map((song.measures ?? []).map(b => [b.measure, b]));
  for (const m of bars.keys()) count = Math.max(count, m);
  const meters = [...(song.timeSignatureChanges ?? [])].sort((a, b) => a.startBeat - b.startBeat);
  const starts = new Float64Array(count + 1);
  let meter = song.timeSignature;
  let next = 0;
  let beat = 0;
  for (let m = 1; m <= count; m++) {
    const bar = bars.get(m);
    beat = bar?.startBeat ?? beat;
    starts[m - 1] = beat;
    while (next < meters.length && meters[next].startBeat <= beat) meter = meters[next++];
    const length = m === 1 && song.pickupBeats ? song.pickupBeats : 4 * meter.numerator / meter.denominator;
    beat = bar ? beat + bar.durationBeats : Math.min(beat + length, meters[next]?.startBeat ?? Infinity);
  }
  const midi = mode === 'demo' && song.sourceType === 'midi' && song.metadata.midi;
  // Printed bars can pad the last measure. Demo loops at the file's EOT,
  // preserving real trailing rests and any longer notes added during review.
  starts[count] = midi ? Math.max(midi.durationTicks / midi.ticksPerQuarterNote, lastSound)
    : song.totalMeasures || bars.has(count) ? Math.max(beat, lastSound) : lastSound;
  return starts;
}

function selectEvents(song: Song, options: LessonOptions, from: number, to: number, endBeat: number): readonly LessonEvent[] {
  const ids = options.trackIds && new Set(options.trackIds);
  const hand = options.hand ?? 'both';
  const notes: SongNote[] = [];
  for (const track of song.tracks) {
    if (ids && !ids.has(track.id)) continue;
    for (const n of track.notes) {
      if (n.measure < from || n.measure > to) continue;
      const resolved = resolveHand(n, track, song);
      if (hand === 'both' || hand === 'melody' || hand === resolved) {
        notes.push(Object.freeze({ ...n, hand: resolved, durationBeats: Math.min(n.durationBeats, endBeat - n.startBeat) }));
      }
    }
  }
  if (!notes.length) throw new RangeError('No notes in this selection. Choose another hand, track or measure.');
  notes.sort((a, b) => a.startBeat - b.startBeat || a.midiNote - b.midiNote ||
    b.durationBeats - a.durationBeats || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const events: LessonEvent[] = [];
  for (let i = 0; i < notes.length;) {
    const first = i;
    const { startBeat, midiNote } = notes[i++];
    while (notes[i]?.startBeat === startBeat && notes[i].midiNote === midiNote) i++;
    if (hand === 'melody' && i < notes.length) {
      const gap = notes[i].startBeat - startBeat;
      if (!gap) continue; // A higher pitch shares this onset.
      for (let j = first; j < i; j++) {
        if (notes[j].durationBeats > gap) notes[j] = Object.freeze({ ...notes[j], durationBeats: gap });
      }
    }
    // The first voice is the longest. Grading sees a single target, while the
    // roll and Demo retain every selected voice, including equal-length ones.
    const note = i === first + 1 ? notes[first]
      : Object.freeze({ ...notes[first], voices: Object.freeze(notes.slice(first, i)) });
    const prev = events[events.length - 1];
    if (!prev || prev.startBeat !== startBeat) events.push({ id: note.id, startBeat, measure: note.measure, notes: [note] });
    else prev.notes.push(note);
  }
  for (const event of events) {
    Object.freeze(event.notes);
    Object.freeze(event);
  }
  return Object.freeze(events);
}

export function backingEvents(song: Song, options: LessonOptions, bars: Float64Array) {
  const hand = otherHand(song, options);
  if (!hand) return;
  const to = options.toMeasure ?? bars.length - 1;
  return selectEvents(song, { ...options, hand }, options.fromMeasure ?? 1, to, bars[to]);
}

export function requiresPolyphony(events: readonly LessonEvent[], options: LessonOptions, index = 0) {
  // A loop returns to earlier chords even if the current pass is past them.
  for (let i = options.loop ? 0 : index; i < events.length; i++) {
    const event = events[i];
    if (event.notes.length > 1 || (options.mode === 'continuous' && (options.strictHold || options.assessRelease) && i + 1 < events.length &&
      event.notes[0].durationBeats > events[i + 1].startBeat - event.startBeat + 1e-9)) return true;
  }
  return false;
}

export function compile(song: Song, options: LessonOptions) {
  const bars = measureGrid(song, options.mode);
  const from = options.fromMeasure ?? 1;
  const to = options.toMeasure ?? bars.length - 1;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to >= bars.length || from > to) {
    throw new RangeError('Choose an ordered measure range within the score.');
  }
  const events = selectEvents(song, options, from, to, bars[to]);
  const requested = options.startIndex ?? 0;
  if (!Number.isInteger(requested) || requested < 0 || requested > events.length) {
    throw new RangeError('The saved position is outside this selection.');
  }
  // A saved loop in its final rest has already graded the last onset.
  const startIndex = options.loop && requested === events.length ? 0 : requested;
  const map = tempoMap(song, options.tempo);
  const startBeat = bars[from - 1];
  const endBeat = bars[to];
  const startMs = map.millisecondsAt(startBeat);
  const endMs = map.millisecondsAt(endBeat);
  const last = events[events.length - 1];
  if (options.mode === 'demo' && song.metadata.midi?.durationTicks === 0 && endMs === startMs) {
    throw new RangeError('This MIDI ends at tick zero. There is no time to play.');
  }
  if (!(endMs > startMs) || !Number.isFinite(endMs) ||
      events[0].startBeat < startBeat || last.startBeat > endBeat ||
      (last.startBeat === endBeat && last.notes.some(n => n.startTick === undefined || n.startTick !== n.endTick))) {
    throw new RangeError('The note positions and measure boundaries do not agree.');
  }
  const level = options.difficulty ?? song.metadata.difficulty ?? 'beginner';
  const factor = { beginner: 0.24, intermediate: 0.16, advanced: 0.10 }[level];
  const onsets = events.map(event => map.millisecondsAt(event.startBeat));
  const windows = events.map((event, i) => {
    const at = onsets[i];
    const tolerance = Math.max(40, Math.min(220, factor * 60_000 / map.bpmAt(event.startBeat)));
    return {
      at,
      tolerance,
      early: Math.max(at - tolerance, i ? (onsets[i - 1] + at) / 2 : -Infinity),
      late: Math.min(at + tolerance, i + 1 < onsets.length ? (at + onsets[i + 1]) / 2 : Infinity),
    };
  });
  return {
    events, map, windows, bars, startIndex, startBeat, endBeat, startMs, endMs,
    measureAt: (beat: number) => Math.max(from, Math.min(to, upperBound(bars, beat, b => b))),
  };
}
