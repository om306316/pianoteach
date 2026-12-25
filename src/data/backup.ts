import { z } from 'zod';
import { preferencesSchema, sessionSchema, songSchema } from '../contracts';

export const MAX_BACKUP_BYTES = 16 * 1024 * 1024;
export const correctionsSchema = z.array(z.string().max(2048)).max(10_000);
export const runKeySchema = z.uuidv4().toLowerCase();
export const projectSchema = z.string().max(256).regex(/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?$/);
export const ownerSchema = z.strictObject({
  project: projectSchema,
  userId: z.uuid().toLowerCase(),
});
export type Owner = z.infer<typeof ownerSchema>;

export const savedSongSchema = z.strictObject({
  song: songSchema.strict(),
  corrections: correctionsSchema,
  savedAt: z.int().nonnegative(),
});
export const savedSessionSchema = z.strictObject({
  session: sessionSchema.strict(),
  runKey: runKeySchema,
});
export type SavedSession = z.infer<typeof savedSessionSchema>;

const backupSchema = z.strictObject({
  format: z.literal('keyflow'),
  version: z.literal(1),
  preferences: preferencesSchema.strict(),
  songs: z.array(savedSongSchema),
  favorites: z.array(sessionSchema.shape.songId),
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
  const songs = new Set(bundled);
  for (const { song } of data.songs) {
    if (songs.has(song.id)) throw new Error('Duplicate or reserved song ID in backup.');
    songs.add(song.id);
  }
  if (new Set(data.favorites).size !== data.favorites.length ||
      data.favorites.some(id => !songs.has(id))) {
    throw new Error('Duplicate or missing favorite song in backup.');
  }
  const sessions = new Set<string>();
  const keys = new Set<string>();
  for (const { session, runKey } of data.sessions) {
    if (!songs.has(session.songId) || sessions.has(session.id) || keys.has(runKey)) {
      throw new Error('Duplicate run or missing lesson in backup.');
    }
    sessions.add(session.id);
    keys.add(runKey);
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
