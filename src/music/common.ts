import type { Hand, ImportFile, Song } from '../contracts/music';

export type Source = Pick<ImportFile, 'id' | 'name'>;
export type Measure = NonNullable<Song['measures']>[number];
export type Meter = Song['timeSignature'];
export type MeterChange = NonNullable<Song['timeSignatureChanges']>[number];
export type TempoChange = NonNullable<Song['tempoChanges']>[number];
export type KeyChange = NonNullable<Song['keyChanges']>[number];

export const MAX_BYTES = 8 * 1024 * 1024;
export const MAX_NOTES = 100_000;
export const MAX_MEASURES = 100_000;
export const COMMON_TIME = { numerator: 4, denominator: 4 };

export function check(valid: unknown, message: string): asserts valid {
  if (!valid) throw new Error(message);
}

export function fileTitle(file: Source): string {
  return file.name.replace(/\.[^.]+$/, '').trim().slice(0, 512) || 'Untitled';
}

export function metadata(
  file: Source, warnings: Set<string>, review = false,
): Song['metadata'] {
  return {
    sourceFileName: file.name,
    recognition: review ? 'review' : 'parsed',
    warnings: Array.from(warnings).slice(0, 200),
  };
}

export function explicitHand(label: string): Hand | undefined {
  const left = /\b(?:left|l\.?\s*h)\b/i.test(label);
  const right = /\b(?:right|r\.?\s*h)\b/i.test(label);
  return left === right ? undefined : left ? 'left' : 'right';
}

const major = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const minor = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#'];

export function keyName(fifths: number, mode = 'major'): string {
  check(Number.isInteger(fifths) && Math.abs(fifths) <= 7, 'Unsupported key signature.');
  if (mode === 'major') return `${major[fifths + 7]} major`;
  if (mode === 'minor') return `${minor[fifths + 7]} minor`;
  return `${fifths} fifths (${mode})`;
}

export function byBeat(a: { startBeat: number }, b: { startBeat: number }): number {
  return a.startBeat - b.startBeat;
}

export function measureLength(meter: Meter): number {
  return 4 * meter.numerator / meter.denominator;
}

// File performances have no printed barlines. A new meter starts a new bar.
export function performanceMeasures(end: number, meters: MeterChange[] = []): Measure[] {
  const bars: Measure[] = [];
  let length = measureLength(COMMON_TIME);
  let i = 0;
  for (let startBeat = 0; startBeat < end;) {
    check(bars.length < MAX_MEASURES, 'The performance has too many measures. Import a shorter section.');
    while (i < meters.length && meters[i].startBeat <= startBeat) length = measureLength(meters[i++]);
    const next = Math.min(startBeat + length, meters[i]?.startBeat ?? Infinity);
    check(next > startBeat, 'Invalid measure length.');
    bars.push({ measure: bars.length + 1, startBeat, durationBeats: next - startBeat });
    startBeat = next;
  }
  return bars;
}
