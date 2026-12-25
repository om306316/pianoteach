import { strFromU8 } from 'fflate';
import type { ImportFile, Song, SongNote, SongTrack } from '../contracts/music';
import {
  byBeat, check, COMMON_TIME, explicitHand, fileTitle, keyName, MAX_NOTES, metadata,
  performanceMeasures, type KeyChange, type MeterChange, type TempoChange,
} from './common';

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

function label(data: Uint8Array): string {
  const bytes = data.subarray(0, 512);
  const utf8 = strFromU8(bytes);
  return (utf8.includes('\uFFFD') ? strFromU8(bytes, true) : utf8).replace(/\0/g, '').trim();
}

interface Changes {
  tempos: TempoChange[];
  meters: MeterChange[];
  keys: KeyChange[];
}

function metaEvent(reader: Reader, track: SongTrack, startBeat: number, changes: Changes): boolean {
  const type = reader.value();
  const data = reader.take(reader.variable());
  switch (type) {
    case 0x03: track.name = label(data) || track.name; break;
    case 0x04: track.instrument = label(data) || undefined; break;
    case 0x2f:
      check(data.length === 0 && reader.done, 'Invalid MIDI end-of-track marker.');
      return true;
    case 0x51: {
      check(data.length === 3, 'Invalid MIDI tempo.');
      const tempo = 60_000_000 / new Reader(data).uint(3);
      check(tempo <= 1000, 'MIDI tempo is outside the supported range.');
      changes.tempos.push({ startBeat, tempo });
      break;
    }
    case 0x58:
      check(data.length === 4 && data[0] > 0 && data[0] <= 128 && data[1] <= 7,
        'Invalid MIDI time signature.');
      changes.meters.push({ startBeat, numerator: data[0], denominator: 2 ** data[1] });
      break;
    case 0x59:
      check(data.length === 2 && data[1] <= 1, 'Invalid MIDI key signature.');
      changes.keys.push({
        startBeat,
        keySignature: keyName(data[0] > 127 ? data[0] - 256 : data[0], data[1] ? 'minor' : 'major'),
      });
      break;
  }
  return false;
}

function timeline<T extends { startBeat: number }>(events: T[]): T[] {
  const sorted = events.sort(byBeat);
  return sorted.filter((e, i) => e.startBeat !== sorted[i + 1]?.startBeat);
}

export function readMidi(file: ImportFile): Song {
  const source = new Reader(file.bytes);
  const header = source.chunk('MThd');
  const format = header.uint(2);
  const count = header.uint(2);
  const ppq = header.uint(2);
  check(format <= 1, 'Export a synchronized MIDI file (format 0 or 1).');
  check(count > 0 && count <= 256 && (format !== 0 || count === 1), 'Invalid MIDI track count.');
  check(ppq > 0 && ppq < 0x8000, 'Export MIDI using PPQ timing instead of SMPTE.');

  const changes: Changes = { tempos: [], meters: [], keys: [] };
  const warnings = new Set<string>();
  const tracks: SongTrack[] = [];
  let title = fileTitle(file);
  let events = 0;
  let attacks = 0;
  let end = 0;
  for (let i = 0; i < count; i++) {
    const reader = source.chunk('MTrk');
    const track: SongTrack = { id: `t${i + 1}`, name: '', notes: [] };
    const channels = new Set<number>();
    const pedal = new Map<number, boolean>();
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
        ended = metaEvent(reader, track, beat, changes);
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
      const type = status >> 4;
      const a = first < 128 ? first : reader.value();
      const b = type === 12 || type === 13 ? 0 : reader.value();
      const key = channel * 128 + a;
      if (type === 9 && b > 0) {
        check(++attacks <= MAX_NOTES, 'Too many MIDI notes. Export a shorter section.');
        channels.add(channel);
        const queue = held.get(key) ?? { notes: [], next: 0 };
        queue.notes.push({
          id: `n${attacks}`, midiNote: a, channel, velocity: b,
          startBeat: beat, durationBeats: 0, measure: 1,
        });
        held.set(key, queue);
      } else if (type === 8 || type === 9) {
        const queue = held.get(key);
        if (!queue) {
          warnings.add('Ignored MIDI releases without a matching press.');
          continue;
        }
        const note = queue.notes[queue.next++];
        if (queue.next === queue.notes.length) held.delete(key);
        note.durationBeats = beat - note.startBeat;
        if (note.durationBeats > 0) track.notes.push(note);
        else warnings.add('Ignored zero-length MIDI notes.');
      } else if (type === 11 && a === 64 && pedal.get(channel) !== (b >= 64)) {
        pedal.set(channel, b >= 64);
        (track.pedals ??= []).push({ channel, startBeat: beat, down: b >= 64 });
      } else if (type === 12) {
        (track.programChanges ??= []).push({ channel, startBeat: beat, program: a });
      } else if (type === 14 && (a !== 0 || b !== 64)) {
        warnings.add('Pitch bends are not reproduced on the piano.');
      }
    }
    check(ended, 'MIDI track is missing its end marker.');
    end = Math.max(end, tick / ppq);
    if (held.size) warnings.add('Omitted MIDI notes without a matching release.');
    if (i === 0 && track.name) title = track.name;
    if (!track.notes.length && !track.programChanges && !track.pedals) continue;
    track.name ||= track.instrument || `Track ${i + 1}`;
    track.hand = explicitHand(track.name);
    if (channels.size === 1) {
      track.channel = track.notes[0]?.channel;
      track.program = track.programChanges?.find(p => p.channel === track.channel)?.program;
    }
    if (channels.has(9)) warnings.add('MIDI channel 10 may contain percussion rather than piano notes.');
    tracks.push(track);
  }
  check(source.done, 'Unexpected trailing data in the MIDI file.');

  const tempoChanges = timeline(changes.tempos);
  const timeSignatureChanges = timeline(changes.meters);
  const keyChanges = timeline(changes.keys);
  const measures = performanceMeasures(end, timeSignatureChanges);
  for (const track of tracks) {
    let index = 0;
    for (const note of track.notes.sort(byBeat)) {
      while (index + 1 < measures.length && measures[index + 1].startBeat <= note.startBeat) index++;
      note.measure = index + 1;
    }
  }
  const initial = timeSignatureChanges[0]?.startBeat === 0 ? timeSignatureChanges[0] : COMMON_TIME;
  return {
    id: file.id, title, sourceType: 'midi', tracks, measures, totalMeasures: measures.length,
    tempo: tempoChanges[0]?.startBeat === 0 ? tempoChanges[0].tempo : 120,
    timeSignature: { numerator: initial.numerator, denominator: initial.denominator },
    keySignature: keyChanges[0]?.startBeat === 0 ? keyChanges[0].keySignature : undefined,
    tempoChanges, timeSignatureChanges, keyChanges, metadata: metadata(file, warnings),
  };
}
