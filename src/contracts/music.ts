import { z } from 'zod';

const id = z.string().min(1).max(180);
const text = z.string().trim().min(1).max(512);
const beat = z.number().min(0).max(10_000_000);
const noteDuration = z.number().nonnegative().max(1_000_000);
const duration = noteDuration.positive();
const pitch = z.int().min(0).max(127);
const channel = z.int().min(0).max(15);
const measure = z.int().min(1).max(1_000_000);
// SMF set-tempo is an unsigned 24-bit count of microseconds per quarter.
export const MAX_MIDI_BPM = 60_000_000;
export const MAX_MANUAL_BPM = 1000;
const tempo = z.number().positive().max(MAX_MIDI_BPM);
const confidence = z.number().min(0).max(1);
const hand = z.enum(['left', 'right']);
export type Hand = z.infer<typeof hand>;
export const difficultySchema = z.enum(['beginner', 'intermediate', 'advanced']);
export type Difficulty = z.infer<typeof difficultySchema>;
export const midiCategorySchema = z.enum([
  'anime', 'bollywood', 'classical', 'pop', 'cinematic', 'games', 'contemporary', 'instrumental',
  'practice', 'ragtime', 'rock', 'christmas', 'hymns', 'folk', 'children', 'latin',
]);
export type MidiCategory = z.infer<typeof midiCategorySchema>;
const signature = z.object({
  numerator: z.int().min(1).max(128),
  denominator: z.int().min(1).max(128).refine(n => (n & (n - 1)) === 0),
});
const tick = z.int().nonnegative();
const midiEvent = z.object({ trackId: id, tick });
const midiChannelEvent = midiEvent.extend({ channel });

// File evidence stays in ticks even when the practice tempo or reviewed notes change.
const midiSourceSchema = z.object({
  format: z.literal([0, 1]),
  ticksPerQuarterNote: z.int().min(1).max(0x7fff),
  trackCount: z.int().min(1).max(256),
  durationTicks: tick,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  tracks: z.array(z.object({
    id, name: text.optional(), instrument: text.optional(), endTick: tick,
    channels: z.array(channel).max(16),
  })).min(1).max(256),
  tempos: z.array(midiEvent.extend({ microsecondsPerQuarter: z.int().positive().max(0xffffff) })).max(10_000),
  timeSignatures: z.array(midiEvent.extend({
    ...signature.shape, clocksPerClick: z.int().min(0).max(255), thirtySecondsPerQuarter: z.int().min(0).max(255),
  })).max(10_000),
  keySignatures: z.array(midiEvent.extend({
    fifths: z.int().min(-7).max(7), mode: z.enum(['major', 'minor']),
  })).max(10_000),
  programChanges: z.array(midiChannelEvent.extend({ program: pitch })).max(250_000),
  controlChanges: z.array(midiChannelEvent.extend({ controller: pitch, value: pitch })).max(250_000),
  pitchBends: z.array(midiChannelEvent.extend({ value: z.int().min(-8192).max(8191) })).max(250_000),
  markers: z.array(midiEvent.extend({ kind: z.enum(['marker', 'cue']), text: z.string() })).max(250_000),
}).superRefine((source, ctx) => {
  const ends = new Map(source.tracks.map(t => [t.id, t.endTick]));
  if (source.trackCount !== source.tracks.length || ends.size !== source.trackCount ||
    (source.format === 0 && source.trackCount !== 1) || Math.max(...ends.values()) !== source.durationTicks) {
    ctx.addIssue({ code: 'custom', message: 'Invalid MIDI track directory or duration' });
  }
  for (const events of [source.tempos, source.timeSignatures, source.keySignatures, source.programChanges,
    source.controlChanges, source.pitchBends, source.markers]) {
    if (events.some(e => e.tick > (ends.get(e.trackId) ?? -1))) {
      ctx.addIssue({ code: 'custom', message: 'MIDI event outside its source track' });
    }
  }
});
export type MidiSource = z.infer<typeof midiSourceSchema>;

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
  durationBeats: noteDuration,
  velocity: pitch.optional(),
  channel: channel.optional(),
  startTick: tick.optional(),
  endTick: tick.optional(),
  sourceMidiNote: pitch.optional(),
  program: pitch.optional(),
  programExplicit: z.boolean().optional(),
  releaseVelocity: pitch.optional(),
  releaseOrder: z.int().nonnegative().optional(),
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
}).refine(n => !n.region || !n.sourcePage || n.region.page === n.sourcePage, 'Page mismatch')
  .refine(n => n.startTick === undefined ? n.endTick === undefined :
    n.endTick !== undefined && n.endTick >= n.startTick, 'Invalid MIDI source interval')
  .refine(n => n.durationBeats > 0 || (n.startTick !== undefined && n.startTick === n.endTick &&
    n.releaseOrder !== undefined), 'Only a recorded same-tick MIDI pair can have zero key time');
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
  pedals: z.array(z.object({
    startBeat: beat, down: z.boolean(), channel: channel.optional(), order: z.int().nonnegative().optional(),
  })).max(100_000).optional(),
});
export type SongTrack = z.infer<typeof trackSchema>;

const permission = z.enum(['yes', 'no', 'unknown']);
// Stays with a user's own import on this device and in their own backups. Never synced or published.
export const provenanceSchema = z.object({
  origin: z.literal('user_import'),
  catalogueSongId: id.optional(),
  arrangementTitle: text.optional(),
  level: z.int().min(1).max(6).optional(),
  handMode: z.enum(['right_hand', 'left_hand', 'both_hands']).optional(),
  originalWork: text.optional(),
  composer: text.optional(),
  arranger: text.optional(),
  sourceUrl: z.string().trim().max(2048).optional(),
  repository: text.optional(),
  format: z.enum(['midi', 'musicxml', 'pdf', 'audio']),
  license: text.optional(),
  attribution: text.optional(),
  rights: z.enum(['own_arrangement', 'purchased_or_licensed', 'permission', 'public_domain', 'unknown']),
  commercialUse: permission,
  redistribution: permission,
  modification: permission,
  personalUseAttested: z.boolean(),
  verification: z.enum(['user_attested', 'unverified']),
  // Independent of personal attestation: evidence for the original bytes, not the learner's edits.
  discovery: z.object({
    sourceUrl: z.string().max(2048), publisher: text, title: text, license: text,
    verification: z.enum(['reviewed_hash', 'source_statement']),
    // In-app downloads also record where and when the exact bytes came from.
    provider: text.optional(),
    fileName: text.optional(),
    downloadUrl: z.string().max(2048).optional(),
    retrievedAt: z.int().nonnegative().optional(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    access: z.enum(['documented_api', 'public_direct_url', 'permitted_web_integration']).optional(),
    restrictions: z.array(text).max(8).optional(),
  }).optional(),
  recordedAt: z.int().nonnegative(),
});
export type Provenance = z.infer<typeof provenanceSchema>;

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
    midi: midiSourceSchema.optional(),
    // Derived drills may retain the source's hand policy without copying its entire MIDI directory.
    handPolicy: z.literal('assigned').optional(),
    difficulty: difficultySchema.optional(),
    difficultyReview: z.object({ estimate: difficultySchema, source: z.enum(['auto', 'learner']) }).optional(),
    sourceFileName: text.optional(),
    attribution: text.optional(),
    license: text.optional(),
    recognition: z.enum(['parsed', 'review', 'reviewed']).optional(),
    warnings: z.array(text).max(200).optional(),
    objective: text.optional(),
    explanation: z.string().max(4096).optional(),
    skills: z.array(text).max(64).optional(),
    provenance: provenanceSchema.optional(),
    // Library categories a learner chose for their own saved piece. Local only.
    libraryShelves: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
    // One primary category, independent of the optional, overlapping Home shelves.
    primaryCategory: midiCategorySchema.optional(),
    categorySuggested: z.boolean().optional(),
    privateMatch: id.optional(),
  }),
}).superRefine((song, ctx) => {
  if (song.sourceType !== 'midi' && (song.tempo > MAX_MANUAL_BPM ||
    song.tempoChanges?.some(c => c.tempo > MAX_MANUAL_BPM))) {
    ctx.addIssue({ code: 'custom', message: 'Non-MIDI tempos cannot exceed 1,000 BPM' });
  }
  const ids = new Set<string>();
  const tracks = new Set<string>();
  const ends = song.metadata.midi && new Map(song.metadata.midi.tracks.map(t => [t.id, t.endTick]));
  for (const track of song.tracks) {
    if (tracks.has(track.id)) ctx.addIssue({ code: 'custom', message: 'Duplicate track ID' });
    tracks.add(track.id);
    for (const n of track.notes) {
      if (ids.has(n.id)) ctx.addIssue({ code: 'custom', message: 'Duplicate note ID' });
      ids.add(n.id);
      if (song.totalMeasures && n.measure > song.totalMeasures) {
        ctx.addIssue({ code: 'custom', message: 'Note outside score' });
      }
      if (ends && n.endTick !== undefined && (n.endTick > (ends.get(track.id) ?? -1) ||
        n.sourceMidiNote === undefined || n.program === undefined || n.channel === undefined || !n.velocity)) {
        ctx.addIssue({ code: 'custom', message: 'Incomplete MIDI source note or release outside its track' });
      }
    }
  }
  if (!ids.size || ids.size > 100_000) ctx.addIssue({ code: 'custom', message: 'Expected 1 to 100,000 notes' });
});
export type Song = z.infer<typeof songSchema>;

// A private library card is not a score. Only the parser can turn its original MIDI into a lesson.
export const privateMidiSchema = z.object({
  id, title: text, composer: text.optional(), sourceType: z.literal('midi'), tempo,
  sha256: midiSourceSchema.shape.sha256, durationMs: z.number().nonnegative(),
  range: text, defaultTempo: z.boolean(), hands: z.array(hand).max(2), unassigned: z.boolean(),
  trackHands: z.record(id, hand).optional(),
  metadata: songSchema.shape.metadata.omit({ midi: true }).extend({ recognition: z.literal('reviewed') }),
}).refine(s => s.id === `import:private:${s.sha256}`, 'Mismatched private MIDI identity');
export type PrivateMidi = z.infer<typeof privateMidiSchema>;
export type LibraryPiece = Song | PrivateMidi;

const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function noteName(midiNote: number): string {
  'worklet';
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
