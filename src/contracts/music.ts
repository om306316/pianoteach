import { z } from 'zod';

const id = z.string().min(1).max(180);
const text = z.string().trim().min(1).max(512);
const beat = z.number().min(0).max(10_000_000);
const duration = z.number().positive().max(1_000_000);
const pitch = z.int().min(0).max(127);
const channel = z.int().min(0).max(15);
const measure = z.int().min(1).max(1_000_000);
const tempo = z.number().positive().max(1000);
const confidence = z.number().min(0).max(1);
const hand = z.enum(['left', 'right']);
export type Hand = z.infer<typeof hand>;
export const difficultySchema = z.enum(['beginner', 'intermediate', 'advanced']);
export type Difficulty = z.infer<typeof difficultySchema>;
const signature = z.object({
  numerator: z.int().min(1).max(128),
  denominator: z.int().min(1).max(128).refine(n => (n & (n - 1)) === 0),
});
const staff = z.int().min(1).max(128);
const position = z.object({
  startBeat: beat,
  measure,
  staff: staff.optional(),
  voice: z.string().max(64).optional(),
});
const region = z.object({
  page: z.int().positive(),
  x: confidence, y: confidence, width: confidence.positive(), height: confidence.positive(),
}).refine(r => r.x + r.width <= 1.001 && r.y + r.height <= 1.001, 'Invalid page region');

export const noteSchema = position.extend({
  id,
  midiNote: pitch,
  durationBeats: duration,
  velocity: pitch.optional(),
  channel: channel.optional(),
  hand: hand.optional(),
  fingering: z.int().min(1).max(5).optional(),
  confidence: confidence.optional(),
  region: region.optional(),
  sourcePage: z.int().positive().optional(),
  tied: z.boolean().optional(),
  restBefore: beat.optional(),
  dots: z.int().min(0).max(8).optional(),
  tuplet: z.object({ actual: z.int().positive(), normal: z.int().positive() }).optional(),
  grace: z.boolean().optional(),
  accidental: text.optional(),
  spelling: text.optional(),
  articulation: text.optional(),
  dynamics: text.optional(),
}).refine(n => !n.region || !n.sourcePage || n.region.page === n.sourcePage, 'Page mismatch');
export type SongNote = z.infer<typeof noteSchema>;

const trackSchema = z.object({
  id, name: text, hand: z.enum(['left', 'right', 'both']).optional(),
  instrument: text.optional(),
  program: pitch.optional(),
  programChanges: z.array(z.object({ startBeat: beat, channel, program: pitch })).max(10000).optional(),
  channel: channel.optional(),
  notes: z.array(noteSchema).max(100_000),
  rests: z.array(position.extend({ durationBeats: duration })).max(100_000).optional(),
  clefs: z.array(position.extend({ sign: text, line: z.int().optional() })).max(10000).optional(),
  pedals: z.array(z.object({ startBeat: beat, down: z.boolean(), channel: channel.optional() })).max(100_000).optional(),
});
export type SongTrack = z.infer<typeof trackSchema>;

// Beats are quarter notes from zero, measures and PDF pages are one-based.
export const songSchema = z.object({
  id, title: text, composer: text.optional(), tempo,
  timeSignature: signature,
  keySignature: text.optional(),
  totalMeasures: measure.optional(),
  sourceType: z.enum(['midi', 'musicxml', 'pdf', 'audio', 'manual']),
  tracks: z.array(trackSchema).min(1).max(256),
  tempoChanges: z.array(z.object({ startBeat: beat, tempo })).max(10000).optional(),
  timeSignatureChanges: z.array(signature.extend({ startBeat: beat })).max(10000).optional(),
  keyChanges: z.array(z.object({ startBeat: beat, keySignature: text })).max(10000).optional(),
  measures: z.array(z.object({
    measure, startBeat: beat, durationBeats: duration, label: text.optional(),
    repeatStart: z.boolean().optional(), repeatEnd: z.int().positive().optional(),
    meterMismatch: z.object({ importedBeats: duration, expectedBeats: duration }).optional(),
  })).max(100_000).optional(),
  pickupBeats: duration.optional(),
  metadata: z.object({
    difficulty: difficultySchema.optional(),
    sourceFileName: text.optional(),
    attribution: text.optional(),
    license: text.optional(),
    recognition: z.enum(['parsed', 'review', 'reviewed']).optional(),
    warnings: z.array(text).max(200).optional(),
    objective: text.optional(),
    explanation: z.string().max(4096).optional(),
    skills: z.array(text).max(64).optional(),
  }),
}).superRefine((song, ctx) => {
  const ids = new Set<string>();
  const tracks = new Set<string>();
  for (const track of song.tracks) {
    if (tracks.has(track.id)) ctx.addIssue({ code: 'custom', message: 'Duplicate track ID' });
    tracks.add(track.id);
    for (const n of track.notes) {
      if (ids.has(n.id)) ctx.addIssue({ code: 'custom', message: 'Duplicate note ID' });
      ids.add(n.id);
      if (song.totalMeasures && n.measure > song.totalMeasures) {
        ctx.addIssue({ code: 'custom', message: 'Note outside score' });
      }
    }
  }
  if (!ids.size || ids.size > 100_000) ctx.addIssue({ code: 'custom', message: 'Expected 1 to 100,000 notes' });
});
export type Song = z.infer<typeof songSchema>;

const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function noteName(midiNote: number): string {
  if (!Number.isInteger(midiNote) || midiNote < 0 || midiNote > 127) throw new RangeError('Invalid MIDI pitch');
  return `${names[midiNote % 12]}${Math.floor(midiNote / 12) - 1}`;
}

export function frequencyToMidi(hz: number): number {
  if (!Number.isFinite(hz) || hz <= 0) throw new RangeError('Invalid frequency');
  return Math.round(69 + 12 * Math.log2(hz / 440));
}

export interface ImportFile {
  id: string;
  name: string;
  bytes: Uint8Array;
}

export interface PdfPage {
  page: number;
  uri: string;
  width: number;
  height: number;
}
