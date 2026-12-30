import { strFromU8 } from 'fflate';
import { noteName, type ImportFile, type MidiSource, type Song, type SongNote, type SongTrack } from '../contracts/music';
import { tempoMap } from '../engine/timeline';
import { sha256Hex } from '../repertoire/bytes';
import {
  byBeat, check, COMMON_TIME, explicitHand, fileTitle, keyName, MAX_NOTES, metadata,
  performanceMeasures,
} from './common';

function sourceTempos(source: MidiSource) {
  return source.tempos.map(e => ({
    startBeat: e.tick / source.ticksPerQuarterNote, tempo: 60_000_000 / e.microsecondsPerQuarter,
  }));
}

// For source inspection, not playback. Edited beats, pitches and practice speed
// never change the original projection; notes added during review have no ticks.
export function projectMidi(song: Song) {
  const source = song.metadata.midi;
  check(source, 'Original MIDI timing is unavailable. Re-import the MIDI file to inspect its ticks.');
  const map = tempoMap({ tempo: 120, tempoChanges: sourceTempos(source) });
  const at = (tick: number) => map.millisecondsAt(tick / source.ticksPerQuarterNote);
  const notes = [];
  for (const track of song.tracks) {
    for (const note of track.notes) {
      const { id, startTick, endTick, sourceMidiNote: midiNote, velocity, channel, program } = note;
      if (startTick === undefined) continue;
      check(endTick !== undefined && midiNote !== undefined && velocity !== undefined &&
        channel !== undefined && program !== undefined, 'Incomplete MIDI source note.');
      const startMs = at(startTick);
      const endMs = at(endTick);
      notes.push({
        id, trackId: track.id, startTick, endTick, midiNote, noteName: noteName(midiNote),
        channel, program, velocity, startMs, endMs, durationMs: endMs - startMs,
      });
    }
  }
  return { durationMs: at(source.durationTicks), notes };
}

class Reader {
  private offset = 0;
  constructor(private readonly data: Uint8Array) {}

  get done() { return this.offset === this.data.length; }

  take(length: number): Uint8Array {
    const start = this.offset;
    this.offset += length;
    check(this.offset <= this.data.length, 'Truncated MIDI chunk or event.');
    return this.data.subarray(start, this.offset);
  }

  byte(): number {
    check(!this.done, 'Truncated MIDI event.');
    return this.data[this.offset++];
  }

  value(): number {
    const value = this.byte();
    check(value < 128, 'Invalid MIDI channel data.');
    return value;
  }

  uint(length: number): number {
    let n = 0;
    for (let i = 0; i < length; i++) n = n * 256 + this.byte();
    return n;
  }

  variable(): number {
    let n = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.byte();
      n = 128 * n + (b & 127);
      if (b < 128) return n;
    }
    throw new Error('Invalid MIDI variable-length number.');
  }

  chunk(tag: string): Reader {
    check(strFromU8(this.take(4), true) === tag, `Missing MIDI ${tag} chunk.`);
    return new Reader(this.take(this.uint(4)));
  }
}

function decoded(bytes: Uint8Array): string {
  const utf8 = strFromU8(bytes);
  return utf8.includes('\uFFFD') ? strFromU8(bytes, true) : utf8;
}

function label(data: Uint8Array): string {
  return decoded(data.subarray(0, 512)).replace(/\0/g, '').trim();
}

function metaEvent(reader: Reader, track: SongTrack, tick: number, source: MidiSource): boolean {
  const type = reader.value();
  const data = reader.take(reader.variable());
  const trackId = track.id;
  switch (type) {
    case 0x00: check(data.length === 2, 'Invalid MIDI sequence number.'); break;
    case 0x03: track.name = label(data) || track.name; break;
    case 0x04: track.instrument = label(data) || undefined; break;
    case 0x06:
    case 0x07:
      source.markers.push({ trackId, tick, kind: type === 6 ? 'marker' : 'cue', text: decoded(data) });
      break;
    case 0x20: check(data.length === 1 && data[0] < 16, 'Invalid MIDI channel prefix.'); break;
    case 0x21: check(data.length === 1, 'Invalid MIDI port.'); break;
    case 0x2f:
      check(data.length === 0 && reader.done, 'Invalid MIDI end-of-track marker.');
      return true;
    case 0x51: {
      check(data.length === 3, 'Invalid MIDI tempo.');
      const microsecondsPerQuarter = new Reader(data).uint(3);
      check(microsecondsPerQuarter > 0, 'MIDI tempo must be a positive number of microseconds per quarter.');
      source.tempos.push({ trackId, tick, microsecondsPerQuarter });
      break;
    }
    case 0x54: check(data.length === 5, 'Invalid MIDI SMPTE offset.'); break;
    case 0x58:
      check(data.length === 4 && data[0] > 0 && data[0] <= 128 && data[1] <= 7,
        'Invalid MIDI time signature.');
      source.timeSignatures.push({
        trackId, tick, numerator: data[0], denominator: 2 ** data[1],
        clocksPerClick: data[2], thirtySecondsPerQuarter: data[3],
      });
      break;
    case 0x59:
      check(data.length === 2 && data[1] <= 1, 'Invalid MIDI key signature.');
      source.keySignatures.push({
        trackId, tick, fifths: data[0] > 127 ? data[0] - 256 : data[0], mode: data[1] ? 'minor' : 'major',
      });
      break;
  }
  return false;
}

function timeline<T extends { startBeat: number }>(events: T[]): T[] {
  return events.filter((e, i) => e.startBeat !== events[i + 1]?.startBeat);
}

type ProgramEvent = MidiSource['programChanges'][number] | { tick: number; channel: number; note: SongNote };
const byTick = (a: { tick: number }, b: { tick: number }) => a.tick - b.tick;

// Channel state spans simultaneous tracks. Stable sorting preserves file order
// at a shared tick, including a program change between consecutive attacks.
function resolvePrograms(events: ProgramEvent[]) {
  const programs = new Map<number, number>();
  for (const e of events.sort(byTick)) {
    if ('note' in e) {
      e.note.program = programs.get(e.channel) ?? 0;
      e.note.programExplicit = programs.has(e.channel);
    } else {
      programs.set(e.channel, e.program);
    }
  }
}

export function readMidi(file: ImportFile): Song {
  const source = new Reader(file.bytes);
  const header = source.chunk('MThd');
  const format = header.uint(2);
  const count = header.uint(2);
  const ppq = header.uint(2);
  check(header.done, 'Invalid MIDI header length.');
  check(format === 0 || format === 1, 'Export a synchronized MIDI file (format 0 or 1).');
  check(count > 0 && count <= 256 && (format !== 0 || count === 1), 'Invalid MIDI track count.');
  check(ppq > 0 && ppq < 0x8000, 'Export MIDI using PPQ timing instead of SMPTE.');

  const midi: MidiSource = {
    format, ticksPerQuarterNote: ppq, trackCount: count, durationTicks: 0, sha256: sha256Hex(file.bytes),
    tracks: [], tempos: [], timeSignatures: [], keySignatures: [], markers: [],
    programChanges: [], controlChanges: [], pitchBends: [],
  };
  const programs: ProgramEvent[] = [];
  const warnings = new Set<string>();
  const tracks: SongTrack[] = [];
  let title = fileTitle(file);
  let events = 0;
  let attacks = 0;
  for (let i = 0; i < count; i++) {
    const reader = source.chunk('MTrk');
    const track: SongTrack = { id: `t${i + 1}`, name: '', notes: [] };
    const channels = new Set<number>();
    const noteChannels = new Set<number>();
    // Repeated presses of the same pitch can overlap. Do not pair across channels.
    const held = new Map<number, { notes: SongNote[]; next: number }>();
    let tick = 0;
    let status = 0;
    let ended = false;
    while (!reader.done) {
      check(++events <= 250_000, 'Too many MIDI events. Export a shorter section.');
      tick += reader.variable();
      const beat = tick / ppq;
      check(beat <= 10_000_000, 'The MIDI timeline is too long.');
      const first = reader.byte();
      if (first === 0xff) {
        status = 0;
        ended = metaEvent(reader, track, tick, midi);
        continue;
      }
      if (first === 0xf0 || first === 0xf7) {
        status = 0;
        reader.take(reader.variable());
        continue;
      }
      if (first >= 128) status = first;
      check(status >= 0x80 && status < 0xf0, 'Invalid MIDI running status or system message.');
      const channel = status & 15;
      channels.add(channel);
      const type = status >> 4;
      const a = first < 128 ? first : reader.value();
      const b = type === 12 || type === 13 ? 0 : reader.value();
      const key = channel * 128 + a;
      if (type === 9 && b > 0) {
        check(++attacks <= MAX_NOTES, 'Too many MIDI notes. Export a shorter section.');
        noteChannels.add(channel);
        const queue = held.get(key) ?? { notes: [], next: 0 };
        const note: SongNote = {
          id: `n${attacks}`, midiNote: a, sourceMidiNote: a, channel, velocity: b, startTick: tick,
          startBeat: beat, durationBeats: 0, measure: 1,
        };
        queue.notes.push(note);
        programs.push({ tick, channel, note });
        held.set(key, queue);
      } else if (type === 8 || type === 9) {
        const queue = held.get(key);
        if (!queue) {
          warnings.add('Ignored MIDI releases without a matching press.');
          continue;
        }
        const note = queue.notes[queue.next++];
        if (queue.next === queue.notes.length) held.delete(key);
        note.endTick = tick;
        note.releaseVelocity = b;
        note.releaseOrder = events;
        note.durationBeats = beat - note.startBeat;
        // A key lifted on its attack tick can still ring until CC64 goes up.
        track.notes.push(note);
      } else if (type === 11) {
        midi.controlChanges.push({ trackId: track.id, tick, channel, controller: a, value: b });
        if (a === 64) (track.pedals ??= []).push({ channel, startBeat: beat, down: b >= 64, order: events });
      } else if (type === 12) {
        const change = { trackId: track.id, tick, channel, program: a };
        midi.programChanges.push(change);
        programs.push(change);
        (track.programChanges ??= []).push({ channel, startBeat: beat, program: a });
      } else if (type === 14) {
        const value = (b << 7) + a - 8192;
        midi.pitchBends.push({ trackId: track.id, tick, channel, value });
        if (value) warnings.add('Pitch bends are not reproduced on the piano.');
      }
    }
    check(ended, 'MIDI track is missing its end marker.');
    midi.durationTicks = Math.max(midi.durationTicks, tick);
    midi.tracks.push({
      id: track.id, name: track.name || undefined, instrument: track.instrument,
      channels: [...channels].sort((a, b) => a - b), endTick: tick,
    });
    if (held.size) warnings.add('Omitted MIDI notes without a matching release.');
    if (i === 0 && track.name) title = track.name;
    if (!track.notes.length && !track.programChanges && !track.pedals) continue;
    track.name ||= track.instrument || `Track ${i + 1}`;
    track.hand = explicitHand(`${track.name} ${track.instrument ?? ''}`);
    if (noteChannels.size === 1) track.channel = track.notes[0]?.channel;
    if (noteChannels.has(9)) warnings.add('MIDI channel 10 may contain percussion rather than piano notes.');
    tracks.push(track);
  }
  check(source.done, 'Unexpected trailing data in the MIDI file.');

  resolvePrograms(programs);
  for (const events of [midi.tempos, midi.timeSignatures, midi.keySignatures, midi.markers,
    midi.programChanges, midi.controlChanges, midi.pitchBends]) events.sort(byTick);
  const tempoChanges = timeline(sourceTempos(midi));
  const timeSignatureChanges = timeline(midi.timeSignatures.map(({ tick, numerator, denominator }) =>
    ({ startBeat: tick / ppq, numerator, denominator })));
  const keyChanges = timeline(midi.keySignatures.map(({ tick, fifths, mode }) =>
    ({ startBeat: tick / ppq, keySignature: keyName(fifths, mode) })));
  // Even a file consisting solely of tick-zero edges has a display bar.
  // The playback boundary still comes from the unpadded end-of-track tick.
  const measures = performanceMeasures(Math.max(1, midi.durationTicks) / ppq, timeSignatureChanges);
  for (const track of tracks) {
    let index = 0;
    for (const note of track.notes.sort(byBeat)) {
      while (index + 1 < measures.length && measures[index + 1].startBeat <= note.startBeat) index++;
      note.measure = index + 1;
    }
    if (track.channel !== undefined && track.notes[0]?.programExplicit) track.program = track.notes[0].program;
  }
  const initial = timeSignatureChanges[0]?.startBeat === 0 ? timeSignatureChanges[0] : COMMON_TIME;
  return {
    id: file.id, title, sourceType: 'midi', tracks, measures, totalMeasures: measures.length,
    tempo: tempoChanges[0]?.startBeat === 0 ? tempoChanges[0].tempo : 120,
    timeSignature: { numerator: initial.numerator, denominator: initial.denominator },
    keySignature: keyChanges[0]?.startBeat === 0 ? keyChanges[0].keySignature : undefined,
    tempoChanges, timeSignatureChanges, keyChanges, metadata: { ...metadata(file, warnings), midi },
  };
}
