import { z } from 'zod';
import { exerciseIndex, matchesExercise } from '../academy/attempts';
import { preferencesSchema, privateMidiSchema, sessionSchema, songSchema, type PracticeSession } from '../contracts';
import { compile } from '../engine/timeline';

export const MAX_BACKUP_BYTES = 16 * 1024 * 1024;
export const correctionsSchema = z.array(z.string().max(2048)).max(10_000);
export const runKeySchema = z.uuidv4().toLowerCase();
export const projectSchema = z.string().max(256).regex(/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?$/);
export const ownerSchema = z.strictObject({
  project: projectSchema,
  userId: z.uuid().toLowerCase(),
});
export type Owner = z.infer<typeof ownerSchema>;

// A lone UTF-16 surrogate is replaced during SQLite's UTF-8 conversion. Never
// let one key address another row or disagree with its JSON representation.
export const recordIdSchema = sessionSchema.shape.songId.refine(
  id => !/[\uD800-\uDFFF]/u.test(id), 'Invalid library identifier.',
);
export const storedSongSchema = songSchema.safeExtend({ id: recordIdSchema });
export const storedSessionSchema = sessionSchema.extend({
  id: recordIdSchema, songId: recordIdSchema,
  updatedAt: sessionSchema.shape.updatedAt.max(8_640_000_000_000_000),
  index: sessionSchema.shape.index.max(100_000),
  measure: songSchema.shape.totalMeasures.unwrap(),
}).refine(s => (!s.completed || s.progress === 1) && (s.index === 0) === (s.progress === 0),
  'Inconsistent checkpoint progress.')
  .refine(({ metrics: m }) => [m.left, m.right, m.chords, m.timing, ...Object.values(m.notes)]
    .every(hits => hits.correct <= hits.attempts), 'A skill cannot have more successes than attempts.');

export const savedSongSchema = z.strictObject({
  song: storedSongSchema.strict(),
  corrections: correctionsSchema,
  savedAt: z.int().nonnegative(),
});
export const savedSessionSchema = z.strictObject({
  session: storedSessionSchema.strict(),
  runKey: runKeySchema,
});
export type SavedSession = z.infer<typeof savedSessionSchema>;

const backupSchema = z.strictObject({
  format: z.literal('keyflow'),
  version: z.literal(1),
  preferences: preferencesSchema.strict(),
  songs: z.array(savedSongSchema),
  privateMidi: z.array(privateMidiSchema).optional(),
  favorites: z.array(recordIdSchema),
  retiredLessons: z.array(recordIdSchema).optional(),
  sessions: z.array(savedSessionSchema),
  owner: ownerSchema.nullable(),
});
export type Backup = z.infer<typeof backupSchema>;

export function checkBackupSize(bytes: number) {
  if (bytes > MAX_BACKUP_BYTES) {
    throw new Error('KeyFlow backups are limited to 16 MiB. No data was replaced.');
  }
}

function checkTextSize(json: string) {
  checkBackupSize(json.length);
  checkBackupSize(new TextEncoder().encode(json).byteLength);
}

function checkReferences(data: Backup, bundled: ReadonlySet<string>) {
  const retired = new Set(data.retiredLessons);
  if (retired.size !== (data.retiredLessons?.length ?? 0)) throw new Error('Duplicate retired lesson in backup.');
  const songs = new Set([...bundled, ...retired]);
  for (const item of data.privateMidi ?? []) {
    if (songs.has(item.id)) throw new Error('Duplicate private MIDI in backup.');
    songs.add(item.id);
  }
  for (const { song } of data.songs) {
    if (songs.has(song.id) || song.id.startsWith('import:private:')) throw new Error('Duplicate or reserved song ID in backup.');
    songs.add(song.id);
  }
  if (new Set(data.favorites).size !== data.favorites.length ||
      data.favorites.some(id => !songs.has(id))) {
    throw new Error('Duplicate or missing favorite song in backup.');
  }
  for (const id of data.favorites) retired.delete(id);
  const sessions = new Set<string>();
  const keys = new Set<string>();
  const latest = new Map<string, PracticeSession>();
  for (const { session, runKey } of data.sessions) {
    if (!songs.has(session.songId) || sessions.has(session.id) || keys.has(runKey)) {
      throw new Error('Duplicate run or missing lesson in backup.');
    }
    if (bundled.has(session.songId) && exerciseIndex.has(session.songId) && !matchesExercise(session)) {
      throw new Error('The saved Academy attempt does not match its exercise. No data was replaced.');
    }
    sessions.add(session.id);
    keys.add(runKey);
    retired.delete(session.songId);
    const previous = latest.get(session.songId);
    if (!previous || session.updatedAt > previous.updatedAt ||
        (session.updatedAt === previous.updatedAt && session.id > previous.id)) {
      latest.set(session.songId, session);
    }
  }
  if (retired.size) throw new Error('Unreferenced retired lesson in backup.');

  // Only the latest run can be resumed. Use the player's actual filtering and
  // event grouping once per local score, not once per historical attempt.
  for (const { song } of data.songs) {
    const run = latest.get(song.id);
    if (!run || run.completed) continue;
    try {
      compile(song, { ...run.selection, startIndex: run.index });
    } catch {
      throw new Error('The saved practice position in this backup cannot be resumed.');
    }
  }
}

export function encodeBackup(data: Backup, bundled: ReadonlySet<string>): string {
  checkReferences(data, bundled);
  const json = JSON.stringify(data);
  checkTextSize(json);
  return json;
}

export function decodeBackup(json: string, bundled: ReadonlySet<string>): Backup {
  checkTextSize(json);
  let data: Backup;
  try {
    data = backupSchema.parse(JSON.parse(json));
  } catch {
    throw new Error('Invalid or unsupported KeyFlow backup. Select a valid version 1 backup.');
  }
  checkReferences(data, bundled);
  return data;
}
