import { z } from 'zod';
import { sourceSchema } from './input';
import { metricsSchema } from './lesson';
import { difficultySchema, MAX_MIDI_BPM, type PrivateMidi, type Song } from './music';
import { defaultVisualizer, visualizerSchema } from './visualizer';

export const preferencesSchema = z.object({
  onboarded: z.boolean().default(false),
  experience: difficultySchema.default('beginner'),
  ownsKeyboard: z.boolean().default(false),
  source: sourceSchema.default('touch'),
  style: z.enum(['tiles', 'score', 'both', 'keyboard']).default('tiles'),
  keyboardSize: z.enum(['small', 'medium', 'large']).default('medium'),
  keyboardZoom: z.enum(['fit', 'focused', 'balanced', 'full']).default('fit'),
  goal: z.string().max(256).default('Learn songs'),
  genres: z.array(z.string().max(128)).max(20).default([]),
  dailyMinutes: z.int().min(1).max(240).default(10),
  assessment: z.array(z.string().max(64)).max(32).default([]),
  theme: z.enum(['midnight', 'contrast']).default('midnight'),
  motion: z.enum(['full', 'reduced', 'low']).default('full'),
  visualizer: visualizerSchema.prefault(defaultVisualizer),
  metronome: z.boolean().default(false),
  sound: z.enum(['app', 'external', 'silent']).default('app'),
  sustain: z.boolean().default(false),
  haptics: z.boolean().default(true),
  strictHold: z.boolean().default(false),
  tolerateOctave: z.boolean().default(false),
  penalizeExtras: z.boolean().default(true),
  latencyMs: z.number().min(-500).max(500).default(0),
});
export type Preferences = z.infer<typeof preferencesSchema>;

export const selectionSchema = z.object({
  mode: z.enum(['wait', 'continuous']).optional(),
  tempo: z.number().positive().max(MAX_MIDI_BPM).optional(),
  hand: z.enum(['left', 'right', 'both', 'melody']).optional(),
  trackIds: z.array(z.string().min(1).max(180)).max(256).optional(),
  fromMeasure: z.int().positive().optional(),
  toMeasure: z.int().positive().optional(),
  loop: z.boolean().optional(),
  countInBeats: z.int().min(0).max(8).optional(),
  strictHold: z.boolean().optional(),
  assessRelease: z.boolean().optional(),
  tolerateOctave: z.boolean().optional(),
  penalizeExtras: z.boolean().optional(),
  startIndex: z.int().nonnegative().optional(),
});
export type Selection = z.infer<typeof selectionSchema>;

export const sessionSchema = z.object({
  id: z.string().min(1).max(180),
  songId: z.string().min(1).max(180),
  updatedAt: z.int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
  index: z.int().nonnegative(),
  measure: z.int().positive(),
  progress: z.number().min(0).max(1),
  completed: z.boolean(),
  selection: selectionSchema.optional(),
  fullSong: z.boolean().optional(),
  metrics: metricsSchema,
});
export type PracticeSession = z.infer<typeof sessionSchema>;
export interface Library {
  preferences: Preferences;
  songs: Song[];
  privateMidi?: PrivateMidi[];
  recentSearches?: string[];
  favorites: string[];
  sessions: PracticeSession[];
}

export class DuplicateMidiError extends Error {
  constructor() {
    super('This MIDI file is already in My Library. Open the saved piece there. No duplicate was saved.');
  }
}

export interface Repository {
  load(): Promise<Library>;
  installPrivateMidi?(entries: readonly PrivateMidi[], original: (hash: string) => Uint8Array, current: () => boolean): Promise<number>;
  openPrivateMidi?(id: string): Promise<Song>;
  savePreferences(preferences: Preferences): Promise<void>;
  updateSearches(term: string | null): Promise<string[]>;
  saveSong(song: Song, corrections?: string[], originalMidi?: Uint8Array): Promise<void>;
  deleteSong(id: string): Promise<void>;
  favorite(songId: string, enabled: boolean): Promise<void>;
  saveSession(session: PracticeSession): Promise<void>;
  clear(): Promise<void>;
  backup(): Promise<string>;
  restore(json: string): Promise<void>;
}
export interface CloudPort {
  email(): Promise<string | null>;
  signIn(email: string, password: string): Promise<void>;
  signInWithGoogle(): Promise<'signed-in' | 'cancelled'>;
  signUp(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  forgetSignIn(): Promise<void>;
  sync(): Promise<void>;
  clear(): Promise<void>;
}
