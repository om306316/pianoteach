export type BindValue = string | number | Uint8Array | null;

export interface SqlDatabase {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...values: BindValue[]): Promise<{ changes: number }>;
  getFirstAsync<T>(sql: string, ...values: BindValue[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...values: BindValue[]): Promise<T[]>;
}

export function serialQueue() {
  let tail = Promise.resolve();
  return <T>(action: () => Promise<T>): Promise<T> => {
    const result = tail.then(action);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}

// Expo's withExclusiveTransactionAsync opens a second connection without our
// foreign_keys setting. Serialize operations on one dedicated handle instead.
export async function transaction<T>(db: SqlDatabase, task: () => Promise<T>, write = true) {
  await db.execAsync(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
  try {
    const result = await task();
    await db.execAsync('COMMIT');
    return result;
  } catch (error) {
    // SQLite may already have rolled back an interrupted transaction.
    await db.execAsync('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

export const migrations = [
  `CREATE TABLE preferences (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    value TEXT NOT NULL CHECK (json_valid(value))
  );
  CREATE TABLE songs (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('bundled', 'local')),
    song_json TEXT,
    corrections TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(corrections)),
    saved_at INTEGER NOT NULL DEFAULT 0 CHECK (saved_at >= 0),
    CHECK ((kind = 'bundled' AND song_json IS NULL) OR
           (kind = 'local' AND song_json IS NOT NULL AND json_valid(song_json)))
  );
  CREATE TABLE favorites (
    song_id TEXT PRIMARY KEY NOT NULL REFERENCES songs(id) ON DELETE CASCADE
  );
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY NOT NULL,
    song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    run_key TEXT NOT NULL UNIQUE,
    updated_at INTEGER NOT NULL CHECK (updated_at >= 0),
    elapsed_ms REAL NOT NULL CHECK (elapsed_ms >= 0),
    event_index INTEGER NOT NULL CHECK (event_index >= 0),
    measure INTEGER NOT NULL CHECK (measure > 0),
    progress REAL NOT NULL CHECK (progress BETWEEN 0 AND 1),
    completed INTEGER NOT NULL CHECK (completed IN (0, 1))
  );
  CREATE INDEX sessions_by_song ON sessions(song_id, updated_at DESC, id DESC);
  CREATE INDEX sessions_by_time ON sessions(updated_at DESC, id DESC);
  CREATE TABLE skills (
    session_id TEXT PRIMARY KEY NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    metrics TEXT NOT NULL CHECK (json_valid(metrics))
  );`,

  `ALTER TABLE sessions ADD COLUMN selection TEXT CHECK (selection IS NULL OR json_valid(selection));
  ALTER TABLE sessions ADD COLUMN full_song INTEGER CHECK (full_song IN (0, 1));
  CREATE VIEW progress AS
    SELECT s.* FROM sessions s WHERE s.id = (
      SELECT id FROM sessions WHERE song_id = s.song_id ORDER BY updated_at DESC, id DESC LIMIT 1
    );
  CREATE TABLE cloud_binding (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    project TEXT NOT NULL,
    user_id TEXT NOT NULL
  );`,

  `CREATE TABLE midi_sources (
    song_id TEXT PRIMARY KEY NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    sha256 TEXT NOT NULL UNIQUE CHECK (length(sha256) = 64),
    original BLOB NOT NULL CHECK (typeof(original) = 'blob' AND length(original) BETWEEN 14 AND 8388608)
  );`,

  `CREATE TABLE recent_searches (
    query TEXT PRIMARY KEY NOT NULL COLLATE NOCASE CHECK (length(query) BETWEEN 1 AND 150)
  );`,
] as const;

export async function initialize(db: SqlDatabase, bundled: ReadonlySet<string>) {
  await db.execAsync('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  await transaction(db, async () => {
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    if (!row || row.user_version < 0 || row.user_version > migrations.length) {
      throw new Error('Unsupported KeyFlow database version. Update the app before reopening it.');
    }
    for (let i = row.user_version; i < migrations.length; i++) {
      await db.execAsync(migrations[i]);
      await db.execAsync(`PRAGMA user_version = ${i + 1}`);
    }

    const songs = await db.getAllAsync<{ id: string; kind: string }>('SELECT id, kind FROM songs');
    const existing = new Map(songs.map(song => [song.id, song.kind]));
    for (const id of bundled) {
      if (existing.get(id) === 'local') {
        throw new Error('A saved song conflicts with a bundled lesson. No changes were made.');
      }
      if (!existing.has(id)) {
        await db.runAsync("INSERT INTO songs(id, kind) VALUES (?, 'bundled')", id);
      }
    }
  });
}
