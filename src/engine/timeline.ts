import type { Hand, LessonEvent, LessonOptions, Song, SongNote, SongTrack } from '../contracts';

// Adding a fractional beat duration to Android uptime and subtracting it again
// can lose nanoseconds. This is arithmetic precision, not a musical tolerance.
export const clockEpsilonMs = 0.00001;

export function upperBound<T>(items: ArrayLike<T>, value: number, key: (item: T) => number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (key(items[mid]) <= value) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function resolveHand(note: SongNote, track: SongTrack): Hand {
  if (note.hand) return note.hand;
  if (track.hand && track.hand !== 'both') return track.hand;
  return note.midiNote < 60 ? 'left' : 'right';
}

// Demo sounds until pedal-up. The written durations used for grading stay intact.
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

export function tempoMap(song: Pick<Song, 'tempo' | 'tempoChanges'>, override?: number) {
  const changes = new Map<number, number>([[0, song.tempo]]);
  for (const c of song.tempoChanges ?? []) changes.set(c.startBeat, c.tempo);
  const scale = override === undefined ? 1 : override / changes.get(0)!;
  const segments: { beat: number; ms: number; bpm: number; msPerBeat: number }[] = [];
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
    millisecondsAt(beat: number) {
      const s = segments[atBeat(beat)];
      return s.ms + (beat - s.beat) * s.msPerBeat;
    },
    beatAt(ms: number) {
      const s = segments[Math.max(0, upperBound(segments, ms + clockEpsilonMs, p => p.ms) - 1)];
      if (Math.abs(ms - s.ms) <= clockEpsilonMs) return s.beat;
      return s.beat + (ms - s.ms) / s.msPerBeat;
    },
    bpmAt: (beat: number) => segments[atBeat(beat)].bpm,
    nextChange: (beat: number) => segments[atBeat(beat) + 1]?.beat ?? Infinity,
  };
}

// Entry m - 1 is the start of measure m; the final entry is the score end.
export function measureGrid(song: Song): Float64Array {
  let count = song.totalMeasures ?? 1;
  let lastSound = 0;
  for (const track of song.tracks) {
    for (const spans of [track.notes, track.rests ?? []]) {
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
  starts[count] = song.totalMeasures || bars.has(count) ? Math.max(beat, lastSound) : lastSound;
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
      const resolved = resolveHand(n, track);
      if (hand === 'both' || hand === 'melody' || hand === resolved) {
        notes.push(Object.freeze({ ...n, hand: resolved, durationBeats: Math.min(n.durationBeats, endBeat - n.startBeat) }));
      }
    }
  }
  if (!notes.length) throw new RangeError('No notes in this selection. Choose another hand, track or measure.');
  notes.sort((a, b) => a.startBeat - b.startBeat || a.midiNote - b.midiNote ||
    b.durationBeats - a.durationBeats || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const events: LessonEvent[] = [];
  for (const note of notes) {
    const prev = events[events.length - 1];
    if (!prev || prev.startBeat !== note.startBeat) {
      events.push({ id: note.id, startBeat: note.startBeat, measure: note.measure, notes: [note] });
    } else if (prev.notes[prev.notes.length - 1].midiNote !== note.midiNote) {
      // Longer unisons sort first. Do not turn nearby arpeggio onsets into a chord.
      if (hand === 'melody') prev.notes[0] = note;
      else prev.notes.push(note);
    }
  }
  for (const [i, event] of events.entries()) {
    if (hand === 'melody' && i + 1 < events.length) {
      const gap = events[i + 1].startBeat - event.startBeat;
      if (event.notes[0].durationBeats > gap) {
        event.notes[0] = Object.freeze({ ...event.notes[0], durationBeats: gap });
      }
    }
    event.id = event.notes[0].id;
    Object.freeze(event.notes);
    Object.freeze(event);
  }
  return Object.freeze(events);
}

export function requiresPolyphony(events: readonly LessonEvent[], options: LessonOptions, index = 0) {
  // A loop returns to earlier chords even if the current pass is past them.
  for (let i = options.loop ? 0 : index; i < events.length; i++) {
    const event = events[i];
    if (event.notes.length > 1 || (options.mode === 'continuous' && options.strictHold && i + 1 < events.length &&
      event.notes[0].durationBeats > events[i + 1].startBeat - event.startBeat + 1e-9)) return true;
  }
  return false;
}

export function compile(song: Song, options: LessonOptions) {
  const bars = measureGrid(song);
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
  if (!(endMs > startMs) || !Number.isFinite(endMs) ||
      events[0].startBeat < startBeat || events[events.length - 1].startBeat >= endBeat) {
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
