import { strToU8 } from 'fflate';
import { songSchema, type Song, type SongNote, type SongTrack } from '../contracts/music';
import { check, keyName } from './common';
import { readMidi } from './midi';

// A Standard MIDI File derived on the device from a notated score. It backs playback; the
// MusicXML, MXL or reviewed arrangement stays the notation, credit and verification record.
export const DERIVED_MIDI_NOTICE =
  'KeyFlow performance derived on this device from the notated score. Not publisher MIDI; not for separate distribution.';

// The practice transport plays notes without a written velocity at 80.
export const DEFAULT_VELOCITY = 80;
const RELEASE_VELOCITY = 64;
const MAX_TICKS_PER_QUARTER = 0x7fff;
const PREFERRED_TICKS_PER_QUARTER = 480;
const MAX_EVENTS = 250_000;
const PERCUSSION = 9;
// Fields that the derived file decides. Everything else on a note is written notation and is kept.
const PERFORMANCE = new Set([
  'startBeat', 'durationBeats', 'midiNote', 'velocity', 'channel', 'startTick', 'endTick',
  'sourceMidiNote', 'program', 'programExplicit', 'releaseVelocity', 'releaseOrder',
]);
const READER_FIELDS = new Set(['sourceFileName', 'recognition', 'warnings']);

export interface ScorePerformanceReport {
  derived: true;
  notice: string;
  source: {
    id: string; title: string; sourceType: Song['sourceType'];
    sourceFileName?: string; attribution?: string; license?: string;
  };
  ticksPerQuarterNote: number;
  durationTicks: number;
  notes: number;
  tracks: { id: string; sourceId: string; channel: number; spareChannels: number[] }[];
  // Unmarked notes keep the transport's default of 80, now written into the file.
  defaultedVelocities: number;
  // Velocity 0 cannot start a MIDI note; such notes are written at 1.
  raisedVelocities: number;
  // SMF tempos are whole microseconds per quarter. The returned song keeps the exact source BPM.
  roundedTempos: { startBeat: number; bpm: number; microsecondsPerQuarter: number }[];
  // Modes other than major and minor have no SMF key signature. The song keeps the source text.
  keysOnlyInSong: { startBeat: number; keySignature: string }[];
  readerWarnings: string[];
}

export interface ScorePerformance {
  bytes: Uint8Array;
  song: Song;
  report: ScorePerformanceReport;
}

interface Written {
  note: SongNote;
  start: number;
  end: number;
  channel: number;
  velocity: number;
}

interface Event {
  tick: number;
  rank: number;
  seq: number;
  data: number[];
}

// Event order at one tick: names and text, tempo, meter, key, bar markers, program changes,
// releases, pedal changes, then attacks. Releases before pedal changes keep a pedal pressed at
// a note's release from catching it, as in the score timeline.
const RANK = { text: 0, tempo: 1, meter: 2, key: 3, marker: 4, program: 5, off: 6, pedal: 7, on: 8 };

function variable(n: number): number[] {
  check(Number.isInteger(n) && n >= 0 && n <= 0x0fffffff, 'The score is too long for MIDI timing.');
  const bytes = [n & 0x7f];
  for (let rest = Math.floor(n / 128); rest > 0; rest = Math.floor(rest / 128)) bytes.unshift((rest & 0x7f) | 0x80);
  return bytes;
}

function meta(type: number, data: ArrayLike<number>): number[] {
  return [0xff, type, ...variable(data.length), ...Array.from(data)];
}

function text(type: number, value: string): number[] {
  return meta(type, strToU8(value.slice(0, 512)));
}

function chunk(events: Event[], end: number): number[] {
  const body: number[] = [];
  let at = 0;
  for (const e of events.sort((a, b) => a.tick - b.tick || a.rank - b.rank || a.seq - b.seq)) {
    body.push(...variable(e.tick - at), ...e.data);
    at = e.tick;
  }
  body.push(...variable(end - at), 0xff, 0x2f, 0);
  const n = body.length;
  return [0x4d, 0x54, 0x72, 0x6b, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, ...body];
}

// How far a beat may sit from its exact tick: a few hundred units in the last place of its own
// magnitude, for rounding in parsing and repeats, but never as much as 2^-32 beat. Distinct
// positions p/q with q ≤ 32767 lie at least 1/32767² ≈ 9.3e-10 beat apart, so this can never
// merge two ticks at any position, however late in the score. A relative tolerance could
// (1e-9 × beat admits a 1/16384 offset beyond beat 61 035).
const MAX_DRIFT = 2 ** -32;
function tickTolerance(beat: number): number {
  return Math.min(MAX_DRIFT, 256 * Number.EPSILON * Math.max(1, Math.abs(beat)));
}

// Smallest denominator q ≤ 32767 with beat = p/q, from continued fractions. Within the tolerance
// p/q is closer than 1/(2q²), so it is always a convergent.
function denominator(x: number): number | undefined {
  const tolerance = tickTolerance(x);
  let [p0, q0, p1, q1] = [0, 1, 1, 0];
  let y = x;
  for (let i = 0; i < 64; i++) {
    const a = Math.floor(y);
    const p = a * p1 + p0;
    const q = a * q1 + q0;
    if (q > MAX_TICKS_PER_QUARTER) return undefined;
    if (Math.abs(x - p / q) <= tolerance) return q;
    [p0, q0, p1, q1] = [p1, q1, p, q];
    const fraction = y - a;
    if (!(fraction > 0)) return undefined;
    y = 1 / fraction;
  }
  return undefined;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

// The least common resolution of every position, raised to a multiple of 480 ticks when that fits.
export function exactResolution(beats: Iterable<number>): number {
  let lcm = 1;
  for (const beat of beats) {
    const q = denominator(beat);
    check(q !== undefined, `Beat ${beat} has no exact MIDI tick position. Correct its rhythm before deriving MIDI.`);
    lcm = lcm / gcd(lcm, q) * q;
    check(lcm <= MAX_TICKS_PER_QUARTER, 'The score combines rhythms too finely for exact MIDI ticks.');
  }
  const preferred = lcm * Math.ceil(PREFERRED_TICKS_PER_QUARTER / lcm);
  return preferred <= MAX_TICKS_PER_QUARTER ? preferred : lcm;
}

function keyEvent(keySignature: string): { fifths: number; minor: boolean } | undefined {
  for (let fifths = -7; fifths <= 7; fifths++) {
    if (keyName(fifths, 'major') === keySignature) return { fifths, minor: false };
    if (keyName(fifths, 'minor') === keySignature) return { fifths, minor: true };
  }
  return undefined;
}

// Catalogue IDs already name the SMF track directory (t1, t2, …); keep them in place.
function directoryOrder(tracks: SongTrack[]): number[] {
  const numbers = tracks.map(t => Number(/^t([1-9]\d*)$/.exec(t.id)?.[1]));
  const exact = numbers.every(n => n >= 1 && n <= tracks.length) && new Set(numbers).size === tracks.length;
  return exact ? numbers.map(n => n - 1) : tracks.map((_, i) => i);
}

function without<T extends object>(value: T, keys: Set<string>): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.has(key))) as Partial<T>;
}

function positions(song: Song): number[] {
  const beats: number[] = [];
  for (const track of song.tracks) {
    for (const n of track.notes) beats.push(n.startBeat, n.startBeat + n.durationBeats);
    for (const r of track.rests ?? []) beats.push(r.startBeat, r.startBeat + r.durationBeats);
    for (const e of [...track.pedals ?? [], ...track.programChanges ?? [], ...track.clefs ?? []]) beats.push(e.startBeat);
  }
  for (const e of [...song.tempoChanges ?? [], ...song.timeSignatureChanges ?? [], ...song.keyChanges ?? []]) {
    beats.push(e.startBeat);
  }
  for (const m of song.measures ?? []) beats.push(m.startBeat, m.startBeat + m.durationBeats);
  if (song.pickupBeats) beats.push(song.pickupBeats);
  return beats;
}

/**
 * Writes a Standard MIDI File for a notated (non-MIDI) song, reads it back through the
 * production MIDI reader, and returns that canonical performance with the score's written
 * notation, note IDs, bar labels, pickup, repeats, rests and clefs restored by exact
 * event matching. Throws rather than dropping, merging or retiming anything.
 */
export function performanceFromScore(input: Song): ScorePerformance {
  const parsed = songSchema.safeParse(input);
  check(parsed.success, 'The score is not a valid KeyFlow song.');
  const song = parsed.data;
  check(song.sourceType !== 'midi', 'This song already plays from its own MIDI file.');

  const beats = positions(song);
  const ppq = exactResolution(beats);
  const tick = (beat: number) => {
    const t = Math.round(beat * ppq);
    check(Math.abs(t / ppq - beat) <= tickTolerance(beat), `Beat ${beat} has no exact MIDI tick position.`);
    return t;
  };
  const end = beats.reduce((last, b) => Math.max(last, tick(b)), 0);
  const order = directoryOrder(song.tracks);
  const directory = song.tracks.map(() => [] as Event[]);
  const add = (index: number, tickAt: number, rank: number, data: number[]) =>
    directory[index].push({ tick: tickAt, rank, seq: directory[index].length, data });

  // Written channels stay. Unmarked parts get their own channel (never 10) so programs and
  // pedals stay with their part in any MIDI player.
  const used = new Set<number>();
  for (const track of song.tracks) {
    for (const e of [track, ...track.notes, ...track.pedals ?? [], ...track.programChanges ?? []]) {
      if (e.channel !== undefined) used.add(e.channel);
    }
  }
  const free = Array.from({ length: 16 }, (_, c) => c).filter(c => c !== PERCUSSION && !used.has(c));

  const conductor = order.indexOf(0);
  song.tracks.forEach((track, i) => {
    add(i, 0, RANK.text, text(0x03, track.name));
    if (track.instrument) add(i, 0, RANK.text, text(0x04, track.instrument));
  });
  add(conductor, 0, RANK.text, text(0x01, `${DERIVED_MIDI_NOTICE} Title: ${song.title}.${
    song.metadata.sourceFileName ? ` Source file: ${song.metadata.sourceFileName}.` : ''}`));
  const terms = [song.metadata.attribution, song.metadata.license].filter(Boolean).join(' · ');
  if (terms) add(conductor, 0, RANK.text, text(0x02, `Source credit and terms: ${terms}`));

  const roundedTempos: ScorePerformanceReport['roundedTempos'] = [];
  const tempos = [...song.tempoChanges ?? []];
  if (!tempos.some(t => t.startBeat === 0) && song.tempo !== 120) tempos.unshift({ startBeat: 0, tempo: song.tempo });
  for (const { startBeat, tempo } of tempos) {
    const us = Math.round(60_000_000 / tempo);
    check(us >= 60_000 && us <= 0xffffff, 'A tempo is outside the range a MIDI file can store.');
    if (60_000_000 / us !== tempo) roundedTempos.push({ startBeat, bpm: tempo, microsecondsPerQuarter: us });
    add(conductor, tick(startBeat), RANK.tempo, meta(0x51, [us >> 16, (us >> 8) & 255, us & 255]));
  }
  const meters = [...song.timeSignatureChanges ?? []];
  const opening = song.timeSignature;
  if (!meters.some(m => m.startBeat === 0) && (opening.numerator !== 4 || opening.denominator !== 4)) {
    meters.unshift({ startBeat: 0, ...opening });
  }
  for (const m of meters) {
    add(conductor, tick(m.startBeat), RANK.meter,
      meta(0x58, [m.numerator, Math.log2(m.denominator), Math.max(1, Math.round(96 / m.denominator)), 8]));
  }
  const keysOnlyInSong: ScorePerformanceReport['keysOnlyInSong'] = [];
  const keys = [...song.keyChanges ?? []];
  if (!keys.some(k => k.startBeat === 0) && song.keySignature) keys.unshift({ startBeat: 0, keySignature: song.keySignature });
  const fileKeys = keys.filter(k => {
    const key = keyEvent(k.keySignature);
    if (!key) keysOnlyInSong.push(k);
    else add(conductor, tick(k.startBeat), RANK.key, meta(0x59, [key.fifths & 255, key.minor ? 1 : 0]));
    return !!key;
  });
  // Printed bar labels as markers keep pickups, repeats and labels traceable in the file itself.
  for (const m of song.measures ?? []) {
    add(conductor, tick(m.startBeat), RANK.marker, meta(0x06, strToU8((m.label ?? String(m.measure)).slice(0, 64))));
  }

  const writtenNotes: Written[][] = [];
  const writtenPedals: { tick: number; down: boolean; channel: number }[][] = [];
  const reportTracks: ScorePerformanceReport['tracks'] = [];
  let defaultedVelocities = 0;
  let raisedVelocities = 0;
  song.tracks.forEach((track, i) => {
    const marked = [...track.notes, ...track.pedals ?? []].some(e => e.channel !== undefined);
    const base = track.channel ?? (marked ? 0 : free.shift() ?? 0);
    const channelOf = (c: number | undefined) => c ?? base;

    // Readers pair releases of one key first-in, first-out. A note held across a shorter
    // repeat of its own key therefore moves to a spare channel instead of being re-paired.
    const lanes = new Map<string, { end: number; channel: number }[]>();
    const spares = new Map<number, number[]>();
    const notes: Written[] = [];
    const sorted = track.notes.map((note, k) => ({ note, k, start: tick(note.startBeat), end: tick(note.startBeat + note.durationBeats) }))
      .sort((a, b) => a.start - b.start || a.end - b.end || a.k - b.k);
    for (const { note, start, end: stop } of sorted) {
      check(stop > start, 'A note is shorter than one MIDI tick.');
      const written = channelOf(note.channel);
      const key = `${written}:${note.midiNote}`;
      let list = lanes.get(key);
      if (!list) {
        list = [{ end: 0, channel: written }];
        lanes.set(key, list);
      }
      // A lane keeps FIFO pairing while its releases stay in attack order.
      let lane = list.findIndex(l => l.end <= stop);
      if (lane < 0) {
        const extra = spares.get(written) ?? [];
        const taken = new Set(list.map(l => l.channel));
        let channel = extra.find(c => !taken.has(c));
        if (channel === undefined) {
          channel = free.shift();
          check(channel !== undefined, 'Too many overlapping repeated notes to keep apart in one MIDI file.');
          spares.set(written, [...extra, channel]);
        }
        list.push({ end: stop, channel });
        lane = list.length - 1;
      }
      list[lane].end = stop;
      let velocity = note.velocity ?? DEFAULT_VELOCITY;
      if (note.velocity === undefined) defaultedVelocities++;
      if (velocity === 0) {
        velocity = 1;
        raisedVelocities++;
      }
      const channel = list[lane].channel;
      add(i, start, RANK.on, [0x90 | channel, note.midiNote, velocity]);
      add(i, stop, RANK.off, [0x80 | channel, note.midiNote, RELEASE_VELOCITY]);
      notes.push({ note, start, end: stop, channel, velocity });
    }

    // Spare channels repeat the part's programs and pedal so their notes sound and sustain alike.
    const family = (c: number) => [c, ...spares.get(c) ?? []];
    const programs = [
      ...track.program === undefined ? [] : [{ startBeat: 0, channel: base, program: track.program }],
      ...track.programChanges ?? [],
    ];
    for (const p of programs) for (const c of family(p.channel)) add(i, tick(p.startBeat), RANK.program, [0xc0 | c, p.program]);
    const pedals: { tick: number; down: boolean; channel: number }[] = [];
    for (const p of track.pedals ?? []) {
      for (const c of family(channelOf(p.channel))) {
        add(i, tick(p.startBeat), RANK.pedal, [0xb0 | c, 64, p.down ? 127 : 0]);
        pedals.push({ tick: tick(p.startBeat), down: p.down, channel: c });
      }
    }
    writtenNotes.push(notes);
    writtenPedals.push(pedals.map((p, k) => ({ p, k })).sort((a, b) => a.p.tick - b.p.tick || a.k - b.k).map(x => x.p));
    reportTracks.push({ id: `t${order[i] + 1}`, sourceId: track.id, channel: base, spareChannels: [...spares.values()].flat() });
  });

  const events = directory.reduce((n, d) => n + d.length + 1, 0);
  check(events <= MAX_EVENTS, 'Too many events for one MIDI file. Practise a shorter section.');
  const chunks = order.map((_, position) => chunk(directory[order.indexOf(position)], end));
  const count = chunks.length;
  const bytes = Uint8Array.from([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, count === 1 ? 0 : 1, count >> 8, count & 255, ppq >> 8, ppq & 255,
    ...chunks.flat(),
  ]);

  // The canonical performance is what the production reader makes of those bytes.
  const name = `${(song.metadata.sourceFileName ?? song.id).replace(/\.[^.]+$/, '')}.keyflow.mid`;
  const performance = readMidi({ id: song.id, name, bytes });
  const beat = (t: number) => t / ppq;
  const snap = <T extends { startBeat: number }>(e: T): T => ({ ...e, startBeat: beat(tick(e.startBeat)) });
  const span = <T extends { startBeat: number; durationBeats: number }>(e: T): T =>
    ({ ...e, startBeat: beat(tick(e.startBeat)), durationBeats: beat(tick(e.startBeat + e.durationBeats) - tick(e.startBeat)) });

  const tracks = song.tracks.map((track, i): SongTrack => {
    const id = `t${order[i] + 1}`;
    const read = performance.tracks.find(t => t.id === id);
    // Identical events match in written order: one queue per event, read through an index, so
    // thousands of unisons on one key stay linear.
    const pending = new Map<string, { queue: Written[]; next: number }>();
    const keyOf = (start: number, stop: number, midiNote: number, channel?: number, velocity?: number) =>
      `${start}:${stop}:${midiNote}:${channel}:${velocity}`;
    for (const w of writtenNotes[i]) {
      const key = keyOf(w.start, w.end, w.note.midiNote, w.channel, w.velocity);
      const entry = pending.get(key);
      if (entry) entry.queue.push(w);
      else pending.set(key, { queue: [w], next: 0 });
    }
    const merged = new Map<string, SongNote>();
    for (const n of read?.notes ?? []) {
      const start = Math.round(n.startBeat * ppq);
      const entry = pending.get(keyOf(start, Math.round((n.startBeat + n.durationBeats) * ppq), n.midiNote, n.channel, n.velocity));
      const match = entry?.queue[entry.next++];
      check(match, `The derived MIDI changed a note in ${track.name} at beat ${n.startBeat}.`);
      merged.set(match.note.id, { ...n, ...without(match.note, PERFORMANCE) } as SongNote);
    }
    check(merged.size === track.notes.length,
      `The derived MIDI lost ${track.notes.length - merged.size} note(s) in ${track.name}.`);

    const pedals = read?.pedals ?? [];
    const expected = writtenPedals[i];
    check(pedals.length === expected.length && pedals.every((p, k) =>
      Math.round(p.startBeat * ppq) === expected[k].tick && p.down === expected[k].down && p.channel === expected[k].channel),
    `The derived MIDI changed the sustain pedal in ${track.name}.`);

    const result: SongTrack = { ...track, id, notes: track.notes.map(n => merged.get(n.id)!) };
    if (pedals.length) result.pedals = pedals;
    else delete result.pedals;
    if (track.programChanges) result.programChanges = track.programChanges.map(snap);
    if (track.rests) result.rests = track.rests.map(span);
    if (track.clefs) result.clefs = track.clefs.map(snap);
    return result;
  });

  // The file's tempo, meter and key must agree with the score before the score's exact values are kept.
  const readTempos = performance.tempoChanges ?? [];
  check(readTempos.length === tempos.length && readTempos.every((t, k) =>
    Math.round(t.startBeat * ppq) === tick(tempos[k].startBeat) &&
    Math.abs(t.tempo - tempos[k].tempo) <= tempos[k].tempo ** 2 / 60_000_000),
  'The derived MIDI changed the tempo map.');
  const readMeters = performance.timeSignatureChanges ?? [];
  check(readMeters.length === meters.length && readMeters.every((m, k) =>
    Math.round(m.startBeat * ppq) === tick(meters[k].startBeat) &&
    m.numerator === meters[k].numerator && m.denominator === meters[k].denominator),
  'The derived MIDI changed the meter.');
  const readKeys = performance.keyChanges ?? [];
  check(readKeys.length === fileKeys.length && readKeys.every((k, n) =>
    Math.round(k.startBeat * ppq) === tick(fileKeys[n].startBeat) && k.keySignature === fileKeys[n].keySignature),
  'The derived MIDI changed the key signature.');

  const derived: Song = {
    ...song,
    tracks,
    measures: song.measures?.map(span),
    tempoChanges: song.tempoChanges?.map(snap),
    timeSignatureChanges: song.timeSignatureChanges?.map(snap),
    keyChanges: song.keyChanges?.map(snap),
    pickupBeats: song.pickupBeats === undefined ? undefined : beat(tick(song.pickupBeats)),
    metadata: { ...song.metadata, ...without(performance.metadata, READER_FIELDS) },
  };
  if (derived.pickupBeats === undefined) delete derived.pickupBeats;
  const valid = songSchema.safeParse(derived);
  check(valid.success, `The derived performance is not a valid KeyFlow song (${valid.error?.issues[0]?.message}).`);

  return {
    bytes,
    song: valid.data,
    report: {
      derived: true,
      notice: DERIVED_MIDI_NOTICE,
      source: {
        id: song.id, title: song.title, sourceType: song.sourceType, sourceFileName: song.metadata.sourceFileName,
        attribution: song.metadata.attribution, license: song.metadata.license,
      },
      ticksPerQuarterNote: ppq,
      durationTicks: end,
      notes: tracks.reduce((n, t) => n + t.notes.length, 0),
      tracks: reportTracks,
      defaultedVelocities,
      raisedVelocities,
      roundedTempos,
      keysOnlyInSong,
      readerWarnings: performance.metadata.warnings ?? [],
    },
  };
}
