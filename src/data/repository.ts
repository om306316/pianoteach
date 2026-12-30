import { exerciseIndex, matchesExercise } from '../academy/attempts';
import { ACADEMY_PREFIX } from '../academy/content';
import { DuplicateMidiError, preferencesSchema, type Library, type PracticeSession, type Preferences, type Repository, type Song } from '../contracts';
import { MAX_BYTES } from '../music/common';
import { sha256Hex } from '../repertoire/bytes';
import {
  checkBackupSize, correctionsSchema, decodeBackup, encodeBackup, ownerSchema, recordIdSchema, runKeySchema,
  savedSessionSchema, savedSongSchema, storedSessionSchema, storedSongSchema, type Backup, type Owner, type SavedSession,
} from './backup';
import { initialize, serialQueue, transaction, type SqlDatabase } from './sqlite';

interface SongRow {
  id: string;
  song_json: string;
  corrections: string;
  saved_at: number;
}

interface SessionRow {
  id: string;
  song_id: string;
  run_key: string;
  updated_at: number;
  elapsed_ms: number;
  event_index: number;
  measure: number;
  progress: number;
  completed: number;
  selection: string | null;
  full_song: number | null;
  metrics: string;
}

const sessionsSql = `SELECT s.*, k.metrics FROM sessions s LEFT JOIN skills k ON k.session_id = s.id`;

function readSession(row: SessionRow): SavedSession {
  return savedSessionSchema.parse({
    runKey: row.run_key,
    session: {
      id: row.id, songId: row.song_id, updatedAt: row.updated_at, elapsedMs: row.elapsed_ms,
      index: row.event_index, measure: row.measure, progress: row.progress, completed: row.completed === 1,
      ...(row.selection === null ? {} : { selection: JSON.parse(row.selection) }),
      ...(row.full_song === null ? {} : { fullSong: row.full_song === 1 }),
      metrics: JSON.parse(row.metrics),
    },
  });
}

function requireSameOwner(current: Owner | null, requested: Owner) {
  if (current && (current.userId !== requested.userId || current.project !== requested.project)) {
    throw new Error('This library belongs to a different cloud account. Use that account or back up and reset local data first.');
  }
}

function eligibleSummary(session: PracticeSession) {
  return exerciseIndex.has(session.songId) ? matchesExercise(session) : session.fullSong !== false;
}

export class LocalRepository implements Repository {
  private readonly enqueue = serialQueue();
  // Only pairing, auth and destructive resets wait for sync. Practice can
  // still save checkpoints while a cloud request is in flight.
  readonly accountOperation = serialQueue();

  private constructor(
    private readonly db: SqlDatabase,
    private readonly bundled: ReadonlySet<string>,
    private readonly randomUUID: () => string,
  ) {}

  static async open(db: SqlDatabase, bundledIds: readonly string[], randomUUID: () => string) {
    const bundled = new Set(recordIdSchema.array().parse(bundledIds));
    await initialize(db, bundled);
    return new LocalRepository(db, bundled, randomUUID);
  }

  private atomic<T>(action: () => Promise<T>, write = true) {
    return this.enqueue(() => transaction(this.db, action, write));
  }

  private async snapshot() {
    const prefs = await this.db.getFirstAsync<{ value: string }>('SELECT value FROM preferences');
    const songs = await this.db.getAllAsync<SongRow>(
      "SELECT * FROM songs WHERE kind = 'local' ORDER BY saved_at DESC, id",
    );
    const favorites = await this.db.getAllAsync<{ song_id: string }>('SELECT song_id FROM favorites ORDER BY song_id');
    const sessions = await this.db.getAllAsync<SessionRow>(`${sessionsSql} ORDER BY s.updated_at DESC, s.id DESC`);
    try {
      return {
        preferences: preferencesSchema.parse(prefs ? JSON.parse(prefs.value) : {}),
        songs: songs.map(row => {
          const saved = savedSongSchema.parse({
            song: JSON.parse(row.song_json), corrections: JSON.parse(row.corrections), savedAt: row.saved_at,
          });
          if (saved.song.id !== row.id) throw new Error('Mismatched song ID');
          return saved;
        }),
        favorites: favorites.map(row => recordIdSchema.parse(row.song_id)),
        sessions: sessions.map(readSession),
      };
    } catch {
      throw new Error('Saved library data is invalid. Restore a KeyFlow backup or reset local data.');
    }
  }

  load(): Promise<Library> {
    return this.atomic(async () => {
      const data = await this.snapshot();
      return {
        preferences: data.preferences, favorites: data.favorites,
        songs: data.songs.map(saved => saved.song),
        sessions: data.sessions.map(saved => saved.session),
      };
    }, false);
  }

  private async putPreferences(preferences: Preferences) {
    await this.db.runAsync(`INSERT INTO preferences(singleton, value) VALUES (1, ?)
      ON CONFLICT(singleton) DO UPDATE SET value = excluded.value`, JSON.stringify(preferences));
  }

  async savePreferences(preferences: Preferences) {
    const valid = preferencesSchema.parse(preferences);
    return this.atomic(() => this.putPreferences(valid));
  }

  private async putSong(song: Song, savedAt: number, corrections?: string[]) {
    const result = await this.db.runAsync(
      `INSERT INTO songs(id, kind, song_json, saved_at, corrections) VALUES (?, 'local', ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET song_json = excluded.song_json, saved_at = excluded.saved_at,
         corrections = CASE WHEN ? THEN excluded.corrections ELSE songs.corrections END
       WHERE songs.kind = 'local'`,
      song.id, JSON.stringify(song), savedAt, JSON.stringify(corrections ?? []), Number(corrections !== undefined),
    );
    if (!result.changes) throw new Error('A bundled lesson cannot be overwritten.');
  }

  async saveSong(song: Song, corrections?: string[], originalMidi?: Uint8Array) {
    const valid = storedSongSchema.parse(song);
    const edits = correctionsSchema.optional().parse(corrections);
    if (!originalMidi) return this.atomic(async () => {
      const retained = await this.db.getFirstAsync<{ sha256: string }>('SELECT sha256 FROM midi_sources WHERE song_id = ?', valid.id);
      if (retained && (valid.sourceType !== 'midi' || retained.sha256 !== valid.metadata.midi?.sha256)) {
        throw new Error('This edit does not match the saved MIDI source.');
      }
      await this.putSong(valid, Date.now(), edits);
    });
    if (valid.sourceType !== 'midi' || originalMidi.length < 14 || originalMidi.length > MAX_BYTES) {
      throw new Error('Invalid original MIDI file.');
    }
    const source = new Uint8Array(originalMidi);
    const hash = sha256Hex(source);
    if (hash !== valid.metadata.midi?.sha256) throw new Error('This draft does not match the original MIDI file.');
    return this.atomic(async () => {
      // Restored originals have no BLOB. Drills retain MIDI timing evidence but never own the file.
      if (await this.db.getFirstAsync(
        `SELECT 1 FROM songs WHERE kind = 'local' AND id NOT GLOB 'drill:*' AND json_extract(song_json, '$.sourceType') = 'midi'
         AND json_extract(song_json, '$.metadata.midi.sha256') = ? LIMIT 1`, hash,
      )) throw new DuplicateMidiError();
      if (await this.db.getFirstAsync('SELECT 1 FROM songs WHERE id = ?', valid.id)) {
        throw new Error('A new import cannot replace an existing song.');
      }
      await this.putSong(valid, Date.now(), edits);
      await this.db.runAsync('INSERT INTO midi_sources(song_id, sha256, original) VALUES (?, ?, ?)', valid.id, hash, source);
    });
  }

  async deleteSong(id: string) {
    recordIdSchema.parse(id);
    if (this.bundled.has(id)) throw new Error('A bundled lesson cannot be deleted.');
    return this.atomic(async () => {
      await this.db.runAsync("DELETE FROM songs WHERE id = ? AND kind = 'local'", id);
    });
  }

  private async putFavorite(id: string) {
    await this.db.runAsync('INSERT INTO favorites(song_id) VALUES (?) ON CONFLICT DO NOTHING', id);
  }

  async favorite(songId: string, enabled: boolean) {
    recordIdSchema.parse(songId);
    return this.atomic(async () => {
      if (enabled) await this.putFavorite(songId);
      else await this.db.runAsync('DELETE FROM favorites WHERE song_id = ?', songId);
    });
  }

  private async putSession({ session: s, runKey }: SavedSession) {
    const result = await this.db.runAsync(
      `INSERT INTO sessions(id, song_id, run_key, updated_at, elapsed_ms, event_index, measure,
        progress, completed, selection, full_song) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, elapsed_ms = excluded.elapsed_ms,
         event_index = excluded.event_index, measure = excluded.measure, progress = excluded.progress,
         completed = excluded.completed, selection = excluded.selection, full_song = excluded.full_song
       WHERE sessions.song_id = excluded.song_id AND sessions.run_key = excluded.run_key`,
      s.id, s.songId, runKey, s.updatedAt, s.elapsedMs, s.index, s.measure, s.progress, Number(s.completed),
      s.selection ? JSON.stringify(s.selection) : null, s.fullSong === undefined ? null : Number(s.fullSong),
    );
    if (!result.changes) throw new Error('A practice ID cannot be reused for a different run.');
    await this.db.runAsync(
      `INSERT INTO skills(session_id, metrics) VALUES (?, ?)
       ON CONFLICT(session_id) DO UPDATE SET metrics = excluded.metrics`,
      s.id, JSON.stringify(s.metrics),
    );
  }

  async saveSession(value: PracticeSession) {
    const session = storedSessionSchema.parse(value);
    if (this.bundled.has(session.songId) && exerciseIndex.has(session.songId) && !matchesExercise(session)) {
      throw new Error('The checkpoint does not match the prescribed Academy exercise.');
    }
    return this.atomic(async () => {
      const row = await this.db.getFirstAsync<Pick<SessionRow, 'song_id' | 'run_key' | 'updated_at'>>(
        'SELECT song_id, run_key, updated_at FROM sessions WHERE id = ?', session.id,
      );
      if (row && row.song_id !== session.songId) throw new Error('A practice ID cannot change songs.');
      if (row && row.updated_at >= session.updatedAt) return;
      await this.putSession({ session, runKey: row?.run_key ?? runKeySchema.parse(this.randomUUID()) });
    });
  }

  private async wipe(retired: readonly string[] = []) {
    await this.db.execAsync(`DELETE FROM preferences;
      DELETE FROM favorites;
      DELETE FROM skills;
      DELETE FROM sessions;
      DELETE FROM songs;
      DELETE FROM cloud_binding;`);
    for (const id of new Set([...this.bundled, ...retired])) {
      await this.db.runAsync("INSERT INTO songs(id, kind) VALUES (?, 'bundled')", id);
    }
  }

  clear() {
    return this.accountOperation(() => this.atomic(() => this.wipe()));
  }

  backup() {
    return this.atomic(async () => {
      // Reject obviously oversized libraries before materializing their scores.
      const sizes = await this.db.getFirstAsync<{ bytes: number }>(`SELECT
        (SELECT total(length(CAST(song_json AS BLOB)) + length(CAST(corrections AS BLOB))) FROM songs)
        + (SELECT total(length(CAST(metrics AS BLOB))) FROM skills)
        + (SELECT total(length(CAST(selection AS BLOB))) FROM sessions) AS bytes`);
      checkBackupSize(sizes?.bytes ?? 0);
      const referenced = await this.db.getAllAsync<{ id: string }>(`SELECT id FROM songs
        WHERE kind = 'bundled' AND (EXISTS (SELECT 1 FROM favorites WHERE song_id = songs.id)
          OR EXISTS (SELECT 1 FROM sessions WHERE song_id = songs.id)) ORDER BY id`);
      const retiredLessons = referenced.map(row => row.id).filter(id => !this.bundled.has(id));
      const data: Backup = {
        format: 'keyflow', version: 1, ...await this.snapshot(), owner: await this.owner(),
        ...(retiredLessons.length ? { retiredLessons } : {}),
      };
      return encodeBackup(data, this.bundled);
    }, false);
  }

  async restore(json: string) {
    const data = decodeBackup(json, this.bundled);
    return this.accountOperation(() => this.atomic(async () => {
      const paired = await this.owner();
      if (data.owner) requireSameOwner(paired, data.owner);
      await this.wipe(data.retiredLessons);
      const owner = paired ?? data.owner;
      if (owner) await this.pair(owner);
      await this.putPreferences(data.preferences);
      for (const saved of data.songs) await this.putSong(saved.song, saved.savedAt, saved.corrections);
      for (const id of data.favorites) await this.putFavorite(id);
      for (const saved of data.sessions) await this.putSession(saved);
    }));
  }

  private async owner(): Promise<Owner | null> {
    const row = await this.db.getFirstAsync<Owner>('SELECT project, user_id AS userId FROM cloud_binding');
    return row ? ownerSchema.parse(row) : null;
  }

  private async pair(owner: Owner) {
    await this.db.runAsync(
      'INSERT INTO cloud_binding(singleton, project, user_id) VALUES (1, ?, ?)', owner.project, owner.userId,
    );
  }

  checkOwner(owner: Owner) {
    return this.atomic(async () => requireSameOwner(await this.owner(), owner), false);
  }

  prepareSync(owner: Owner) {
    return this.atomic(async () => {
      const paired = await this.owner();
      requireSameOwner(paired, owner);
      if (!paired) await this.pair(owner);
      const rows = await this.db.getAllAsync<SessionRow>(`${sessionsSql}
        JOIN songs l ON l.id = s.song_id
        WHERE l.kind = 'bundled' AND (s.full_song IS NOT 0 OR s.song_id GLOB ?) ORDER BY s.run_key`, `${ACADEMY_PREFIX}*`);
      const active: SavedSession[] = [];
      const retired = new Map<string, string>();
      for (const row of rows) {
        if (!this.bundled.has(row.song_id)) retired.set(row.run_key, row.song_id);
        else {
          const saved = readSession(row);
          if (eligibleSummary(saved.session)) active.push(saved);
        }
      }
      return { active, retired };
    });
  }

  mergeSync(owner: Owner, summaries: SavedSession[]) {
    return this.atomic(async () => {
      const paired = await this.owner();
      if (!paired) throw new Error('Local data was reset. Retry sync.');
      requireSameOwner(paired, owner);
      for (const { runKey, session } of summaries) {
        if (!this.bundled.has(session.songId) || !eligibleSummary(session)) {
          throw new Error('Cloud progress references an unknown lesson. Update KeyFlow and retry.');
        }
        const row = await this.db.getFirstAsync<SessionRow>(`${sessionsSql} WHERE s.run_key = ?`, runKey);
        if (!row) {
          await this.putSession({ runKey, session: { ...session, fullSong: session.fullSong ?? true } });
          continue;
        }
        const local = readSession(row).session;
        if (local.songId !== session.songId || !eligibleSummary(local)) {
          throw new Error('Cloud progress conflicts with a local practice run.');
        }
        if (local.updatedAt > session.updatedAt) continue;
        // A newer summary can update counters but has no authority over
        // device-only selection, note history, observations or mistakes.
        const metrics = {
          ...local.metrics, ...session.metrics, notes: local.metrics.notes, mistakes: local.metrics.mistakes,
        };
        await this.putSession({ runKey, session: { ...local, ...session, id: local.id, metrics } });
      }
    });
  }
}
