import { strFromU8 } from 'fflate';
import { frequencyToMidi, type ImportFile, type Song, type SongNote } from '../contracts/music';
import { check, COMMON_TIME, fileTitle, metadata, performanceMeasures } from './common';

const RATE = 8000;
const WINDOW = 480;
const HOP = 160;
const MAX_LAG = 136;

function readPcm(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => strFromU8(bytes.subarray(at, at + 4), true);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  check(bytes.length >= 12 && tag(0) === 'RIFF' && tag(8) === 'WAVE' && u32(4) + 8 === bytes.length,
    'Invalid or incomplete RIFF WAV recording.');
  let channels = 0;
  let rate = 0;
  let start = 0;
  let size = 0;
  let chunks = 0;
  for (let p = 12; p < bytes.length;) {
    check(++chunks <= 1024 && p + 8 <= bytes.length, 'Invalid WAV chunk header.');
    const type = tag(p);
    const length = u32(p + 4);
    p += 8;
    check(p + length + length % 2 <= bytes.length, 'Truncated WAV audio.');
    if (type === 'fmt ') {
      check(!channels && length >= 16, 'Invalid WAV format chunk.');
      channels = u16(p + 2);
      rate = u32(p + 4);
      check(u16(p) === 1 && u16(p + 14) === 16 && (channels === 1 || channels === 2)
        && rate >= RATE && rate <= 48_000, 'Use 16-bit PCM WAV, mono or stereo, 8–48 kHz.');
      check(u16(p + 12) === 2 * channels && u32(p + 8) === rate * 2 * channels,
        'Invalid WAV sample or byte rate.');
    } else if (type === 'data') {
      check(!start, 'Export a WAV file with a single audio stream.');
      start = p;
      size = length;
    }
    p += length + length % 2;
  }
  check(channels && size && size % (channels * 2) === 0, 'WAV samples are missing or incomplete.');
  const frames = size / (channels * 2);
  check(frames <= rate * 30, 'Use a WAV melody no longer than 30 seconds.');

  const samples = new Float32Array(Math.floor(frames * RATE / rate));
  let cursor = start;
  for (let i = 0; i < samples.length; i++) {
    const next = start + Math.floor((i + 1) * rate / RATE) * channels * 2;
    const count = (next - cursor) / 2;
    let sum = 0;
    for (; cursor < next; cursor += 2) sum += view.getInt16(cursor, true);
    samples[i] = sum / (32768 * count);
  }
  return samples;
}

// YIN-style cumulative mean normalized difference. Confidence is periodicity,
// not the probability that the closest piano key is correct.
function framePitch(samples: Float32Array, start: number, diff: Float64Array) {
  let energy = 0;
  for (let i = start; i < start + WINDOW; i++) energy += samples[i] ** 2;
  if (energy < WINDOW * 0.0001) return;
  let total = 0;
  diff[0] = 1;
  for (let lag = 1; lag <= MAX_LAG; lag++) {
    let sum = 0;
    for (let i = start; i < start + WINDOW - MAX_LAG; i++) {
      const d = samples[i] - samples[i + lag];
      sum += d * d;
    }
    total += sum;
    diff[lag] = total ? lag * sum / total : 1;
    const k = lag - 1;
    if (k < 4 || diff[k] > 0.18 || diff[k] > diff[k - 1] || diff[k] >= diff[lag]) continue;
    const offset = (diff[k - 1] - diff[lag]) / (2 * (diff[k - 1] + diff[lag] - 2 * diff[k]));
    const hz = RATE / (k + offset);
    const midiNote = frequencyToMidi(hz);
    if (midiNote < 36 || midiNote > 96) return;
    return { midiNote, confidence: 1 - diff[k] };
  }
  return undefined;
}

export function readWave(file: ImportFile): Song {
  const samples = readPcm(file.bytes);
  const notes: SongNote[] = [];
  const diff = new Float64Array(MAX_LAG + 1);
  const seconds = samples.length / RATE;
  let pitch = 0;
  let startBeat = 0;
  let confidence = 0;
  let count = 0;
  function finish(end: number) {
    if (count >= 3) {
      notes.push({
        id: `n${notes.length + 1}`, midiNote: pitch, startBeat, durationBeats: end - startBeat,
        measure: Math.floor(startBeat / 4) + 1, confidence: confidence / count,
      });
    }
    count = confidence = 0;
  }
  for (let i = 0; i + WINDOW <= samples.length; i += HOP) {
    const found = framePitch(samples, i, diff);
    if (pitch !== (found?.midiNote ?? 0)) {
      const boundary = i ? (i + (WINDOW - HOP) / 2) / RATE : 0;
      finish(boundary);
      startBeat = boundary;
      pitch = found?.midiNote ?? 0;
    }
    if (found) {
      count++;
      confidence += found.confidence;
    }
  }
  finish(seconds);
  check(notes.length, 'No stable melody found. Try a clear recording of one note at a time.');
  const measures = performanceMeasures(seconds);
  return {
    id: file.id, title: fileTitle(file), sourceType: 'audio',
    tracks: [{ id: 't1', name: 'Melody', notes }], measures, totalMeasures: measures.length,
    tempo: 60, timeSignature: COMMON_TIME,
    metadata: metadata(file, new Set([
      'Single melody only. Check pitches, timing and repeated notes. Chords and noise can produce wrong notes.',
      'Confidence measures periodicity. The 60 BPM, 4/4 grid preserves seconds; it is not detected meter or tempo.',
    ]), true),
  };
}
