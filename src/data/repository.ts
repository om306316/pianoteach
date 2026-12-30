import { exerciseIndex, matchesExercise } from '../academy/attempts';
import { ACADEMY_PREFIX } from '../academy/content';
import {
  DuplicateMidiError, preferencesSchema, privateMidiSchema,
  type Library, type PracticeSession, type Preferences, type PrivateMidi, type Repository, type Song,
} from '../contracts';
import { openPrivateMidi, privateCard, privateIndex, privateOriginal, withPackCategory } from '../import/privateMidi';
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
      const privateMidi: PrivateMidi[] = [];
      const savedSongs: Backup['songs'] = [];
      for (const row of songs) {
        const song = JSON.parse(row.song_json);
        if (song.id !== row.id) throw new Error('Mismatched song ID');
        if (song.sha256) privateMidi.push(privateMidiSchema.parse(song));
        else savedSongs.push(savedSongSchema.parse({ song, corrections: JSON.parse(row.corrections), savedAt: row.saved_at }));
      }
      privateMidi.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
      return {
        preferences: preferencesSchema.parse(prefs ? JSON.parse(prefs.value) : {}),
        songs: savedSongs,
        ...(privateMidi.length ? { privateMidi } : {}),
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
      const recentSearches = await this.readSearches();
      return {
        preferences: data.preferences, favorites: data.favorites,
        songs: data.songs.map(saved => saved.song),
        ...(recentSearches.length && { recentSearches }),
        ...(data.privateMidi && { privateMidi: data.privateMidi }),
        sessions: data.sessions.map(saved => saved.session),
      };
    }, false);
  }

  // Query text belongs to this device, not to a score backup or cloud progress.
  private async readSearches() {
    const rows = await this.db.getAllAsync<{ query: string }>('SELECT query FROM recent_searches ORDER BY rowid DESC');
    return rows.map(row => row.query);
  }

  updateSearches(term: string | null) {
    return this.atomic(async () => {
      if (term === null) await this.db.execAsync('DELETE FROM recent_searches');
      else {
        await this.db.runAsync('INSERT OR REPLACE INTO recent_searches(query) VALUES (?)', term.trim());
        await this.db.execAsync(`DELETE FROM recent_searches WHERE rowid NOT IN
          (SELECT rowid FROM recent_searches ORDER BY rowid DESC LIMIT 6)`);
      }
      return this.readSearches();
    });
  }

  private async putPreferences(preferences: Preferences) {
    await this.db.runAsync(`INSERT INTO preferences(singleton, value) VALUES (1, ?)
      ON CONFLICT(singleton) DO UPDATE SET value = excluded.value`, JSON.stringify(preferences));
  }

  async savePreferences(preferences: Preferences) {
    const valid = preferencesSchema.parse(preferences);
    return this.atomic(() => this.putPreferences(valid));
  }

  private async putSong(song: Song | PrivateMidi, savedAt: number, corrections?: string[]) {
    const result = await this.db.runAsync(
      `INSERT INTO songs(id, kind, song_json, saved_at, corrections) VALUES (?, 'local', ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET song_json = excluded.song_json, saved_at = excluded.saved_at,
         corrections = CASE WHEN ? THEN excluded.corrections ELSE songs.corrections END
       WHERE songs.kind = 'local'`,
      song.id, JSON.stringify(song), savedAt, JSON.stringify(corrections ?? []), Number(corrections !== undefined),
    );
    if (!result.changes) throw new Error('A bundled lesson cannot be overwritten.');
  }

  async installPrivateMidi(entries: readonly PrivateMidi[], original: (hash: string) => Uint8Array, current: () => boolean) {
    if (!entries.length || !current()) return 0;
    const { seen, missing } = await this.atomic(async () => {
      // The ledger outlives individual deletes. A later build must not resurrect a removed file.
      await this.db.execAsync('CREATE TABLE IF NOT EXISTS private_install (sha256 TEXT PRIMARY KEY NOT NULL)');
      const seen = await this.db.getAllAsync<{ sha256: string }>('SELECT sha256 FROM private_install');
      // The ledger covers original files, not metadata upgrades. Never recreate a deleted row.
      const missing = await this.db.getAllAsync<{ id: string }>(
        `SELECT id FROM songs WHERE kind = 'local' AND id GLOB 'import:private:*'
          AND json_extract(song_json, '$.metadata.primaryCategory') IS NULL`,
      );
      return { seen: new Set(seen.map(row => row.sha256)), missing: new Set(missing.map(row => row.id)) };
    });
    if (seen.has('disabled')) return 0;
    const upgrades = entries.filter(entry => entry.metadata.primaryCategory && missing.has(entry.id));
    let changed = 0;
    for (let i = 0; i < upgrades.length && current(); i += 32) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      await this.atomic(async () => {
        if (!current()) return;
        const batch = new Map(upgrades.slice(i, i + 32).map(entry => [entry.id, entry]));
        const rows = await this.db.getAllAsync<Pick<SongRow, 'id' | 'song_json'>>(
          `SELECT id, song_json FROM songs WHERE kind = 'local' AND id IN (${[...batch].map(() => '?').join(',')})`,
          ...batch.keys(),
        );
        for (const row of rows) {
          const saved = privateMidiSchema.parse(JSON.parse(row.song_json));
          const upgraded = withPackCategory(saved, batch.get(row.id));
          if (saved === upgraded) continue;
          await this.db.runAsync('UPDATE songs SET song_json = ? WHERE id = ?', JSON.stringify(upgraded), row.id);
          changed++;
        }
      });
    }
    const pending = entries.filter(entry => !seen.has(entry.sha256));
    for (let i = 0; i < pending.length && current(); i += 8) {
      // Give input, rendering and ordinary saves a turn between short, restartable batches.
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      await this.atomic(async () => {
        if (!current()) return;
        const batch = pending.slice(i, i + 8);
        const existing = await this.db.getAllAsync<{ hash: string; restored: string | null }>(
          `SELECT sha256 AS hash, NULL AS restored FROM midi_sources WHERE sha256 IN (${batch.map(() => '?').join(',')}) UNION ALL
           SELECT json_extract(song_json, '$.metadata.midi.sha256') AS hash, id AS restored FROM songs
           WHERE kind = 'local' AND id NOT GLOB 'drill:*' AND id NOT IN (SELECT song_id FROM midi_sources)
             AND json_extract(song_json, '$.sourceType') = 'midi'`,
          ...batch.map(item => item.sha256),
        );
        const owned = new Map(existing.map(row => [row.hash, row.restored]));
        for (const value of batch) {
          const item = privateMidiSchema.parse(value);
          const marker = await this.db.runAsync('INSERT OR IGNORE INTO private_install VALUES (?)', item.sha256);
          const restored = owned.get(item.sha256);
          if (!marker.changes || restored === null) continue;
          const bytes = original(item.sha256);
          if (sha256Hex(bytes) !== item.sha256) throw new Error('Private MIDI pack failed its integrity check.');
          if (!restored) {
            const now = Date.now();
            if (item.metadata.provenance) item.metadata.provenance.recordedAt = now;
            await this.db.runAsync("INSERT INTO songs(id, kind, song_json, saved_at) VALUES (?, 'local', ?, ?)", item.id, JSON.stringify(item), now);
            changed++;
          }
          // Reattach a missing original from a manual backup without replacing edits or progress.
          await this.db.runAsync('INSERT INTO midi_sources(song_id, sha256, original) VALUES (?, ?, ?)', restored ?? item.id, item.sha256, bytes);
        }
      });
    }
    return changed;
  }

  openPrivateMidi(id: string) {
    return this.atomic(async () => {
      const row = await this.db.getFirstAsync<{ song_json: string; original: Uint8Array }>(
        `SELECT song_json, original FROM songs JOIN midi_sources ON song_id = id WHERE id = ? AND kind = 'local'`, id,
      );
      if (!row) throw new Error('This private MIDI file is no longer on the device.');
      const item = privateMidiSchema.parse(JSON.parse(row.song_json));
      if (item.id !== id) throw new Error('Mismatched private MIDI identity.');
      return openPrivateMidi(item, row.original);
    }, false);
  }

  async saveSong(song: Song, corrections?: string[], originalMidi?: Uint8Array) {
    const valid = storedSongSchema.parse(song);
    const edits = correctionsSchema.optional().parse(corrections);
    if (!originalMidi) return this.atomic(async () => {
      const retained = await this.db.getFirstAsync<{ sha256: string }>('SELECT sha256 FROM midi_sources WHERE song_id = ?', valid.id);
      if (retained && (valid.sourceType !== 'midi' || retained.sha256 !== valid.metadata.midi?.sha256)) {
        throw new Error('This edit does not match the saved MIDI source.');
      }
      if (valid.id.startsWith('import:private:') && !retained) throw new Error('The original private MIDI is no longer on this device.');
      await this.putSong(valid.id.startsWith('import:private:') ? privateCard(valid) : valid, Date.now(), edits);
    });
    if (valid.id.startsWith('import:private:')) throw new Error('A private pack ID cannot be used for a new import.');
    if (valid.sourceType !== 'midi' || originalMidi.length < 14 || originalMidi.length > MAX_BYTES) {
      throw new Error('Invalid original MIDI file.');
    }
    const source = new Uint8Array(originalMidi);
    const hash = sha256Hex(source);
    if (hash !== valid.metadata.midi?.sha256) throw new Error('This draft does not match the original MIDI file.');
    return this.atomic(async () => {
      // Restored originals have no BLOB. Drills retain MIDI timing evidence but never own the file.
      if (await this.db.getFirstAsync('SELECT 1 FROM midi_sources WHERE sha256 = ?', hash) || await this.db.getFirstAsync(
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
      DELETE FROM recent_searches;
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
    return this.accountOperation(() => this.atomic(async () => {
      await this.wipe();
      if (privateIndex().length || await this.db.getFirstAsync("SELECT 1 FROM sqlite_master WHERE type='table' AND name='private_install'")) {
        await this.db.execAsync(`CREATE TABLE IF NOT EXISTS private_install (sha256 TEXT PRIMARY KEY NOT NULL);
          DELETE FROM private_install; INSERT INTO private_install VALUES ('disabled')`);
      }
    }));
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
      // Backups contain local card settings, never raw MIDI. Require a matching private build or device copy.
      const originals = new Map<string, Uint8Array>();
      const pack = new Map(privateIndex().map(item => [item.sha256, item]));
      for (const item of data.privateMidi ?? []) {
        const row = await this.db.getFirstAsync<{ original: Uint8Array; link: string | null }>(
          `SELECT original, json_extract(song_json, '$.metadata.privateMatch') AS link
           FROM midi_sources JOIN songs ON song_id = id WHERE sha256 = ?`, item.sha256);
        const bytes = row?.original ?? privateOriginal(item.sha256);
        if (sha256Hex(bytes) !== item.sha256) throw new Error('Private MIDI source mismatch. No data was replaced.');
        if (item.metadata.privateMatch && item.metadata.privateMatch !== (pack.get(item.sha256)?.metadata.privateMatch ?? row?.link)) {
          throw new Error('Private MIDI catalogue match not found. No data was replaced.');
        }
        originals.set(item.sha256, bytes);
      }
      await this.wipe(data.retiredLessons);
      const owner = paired ?? data.owner;
      if (owner) await this.pair(owner);
      await this.putPreferences(data.preferences);
      for (const saved of data.songs) await this.putSong(saved.song, saved.savedAt, saved.corrections);
      for (const item of data.privateMidi ?? []) {
        await this.putSong(withPackCategory(item, pack.get(item.sha256)), item.metadata.provenance?.recordedAt ?? 0);
        await this.db.runAsync('INSERT INTO midi_sources(song_id, sha256, original) VALUES (?, ?, ?)', item.id, item.sha256, originals.get(item.sha256)!);
      }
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
