import { sha256Hex } from './bytes';
import type { CatalogueArrangement } from './catalogue';

export type Availability = 'bundled' | 'cached' | 'download' | 'unavailable' | 'corrupt';

export interface ScoreCache {
  read(key: string): Promise<Uint8Array | null>;
  write(key: string, bytes: Uint8Array): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface ScoreStoreOptions {
  bundled: (arrangementId: string) => Uint8Array | undefined;
  isBundled: (arrangementId: string) => boolean;
  cache: ScoreCache;
  // HTTPS origin and path of authorized remote storage, for example a Supabase public bucket.
  baseUrl?: string;
  fetch?: (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;
}

// One cache entry per exact file version: a corrected file gets a new hash and a new entry.
export function cacheKey(arrangement: CatalogueArrangement) {
  const extension = arrangement.scoreFile.path.match(/\.([a-z]+)$/i)?.[1].toLowerCase() ?? 'bin';
  return `${arrangement.scoreFile.sha256}.${extension}`;
}

export function remoteUrl(baseUrl: string | undefined, arrangement: CatalogueArrangement) {
  const base = baseUrl?.trim().replace(/\/+$/, '');
  if (!base || !/^https:\/\/[^/\s]+/i.test(base)) return undefined;
  return `${base}/${arrangement.scoreFile.path.split('/').map(encodeURIComponent).join('/')}`;
}

// The bytes must be exactly the file the licensing record describes: same size and SHA-256.
export function matchesRecord(arrangement: Pick<CatalogueArrangement, 'scoreFile'>, bytes: Uint8Array) {
  return bytes.byteLength === arrangement.scoreFile.bytes && sha256Hex(bytes) === arrangement.scoreFile.sha256;
}

function storageError(action: string, cause: unknown) {
  const reason = cause instanceof Error && cause.message ? ` (${cause.message})` : '';
  return new Error(`Could not ${action} on this device${reason}.`, { cause });
}

// availability() resolves only to states it has checked: 'cached' means the saved bytes were read and matched the
// record in this run. Storage failures reject instead of looking like a missing file.
export function createScoreStore(options: ScoreStoreOptions) {
  let cached: Promise<Set<string>> | undefined;
  const index = () => cached ??= options.cache.keys().then(keys => new Set(keys), cause => {
    cached = undefined;
    throw storageError('list the downloaded arrangements', cause);
  });
  const damaged = new Set<string>();
  const checkedBundle = new Set<string>();

  async function remove(key: string) {
    try {
      await options.cache.remove(key);
    } catch (cause) {
      throw storageError('remove a downloaded arrangement', cause);
    }
  }

  async function readCached(arrangement: CatalogueArrangement): Promise<Uint8Array | null> {
    const key = cacheKey(arrangement);
    let saved: Uint8Array | null;
    try {
      saved = await options.cache.read(key);
    } catch (cause) {
      throw storageError('read the saved copy of this arrangement', cause);
    }
    if (saved) {
      if (matchesRecord(arrangement, saved)) return saved;
      damaged.add(key);
      await remove(key);
    }
    (await index()).delete(key);
    return null;
  }

  async function availability(arrangement: CatalogueArrangement): Promise<Availability> {
    const key = cacheKey(arrangement);
    const bundled = arrangement.delivery !== 'remote' && options.isBundled(arrangement.id);
    if (bundled) {
      const record = `${arrangement.id}:${key}:${arrangement.scoreFile.bytes}`;
      if (checkedBundle.has(record)) return 'bundled';
      const local = options.bundled(arrangement.id);
      if (local && matchesRecord(arrangement, local)) {
        checkedBundle.add(record);
        return 'bundled';
      }
      if (local) damaged.add(key);
    }
    if ((await index()).has(key) && await readCached(arrangement)) return 'cached';
    if (options.fetch && remoteUrl(options.baseUrl, arrangement)) return 'download';
    return damaged.has(key) ? 'corrupt' : 'unavailable';
  }

  async function load(arrangement: CatalogueArrangement, { allowDownload = true } = {}): Promise<Uint8Array> {
    const key = cacheKey(arrangement);
    const local = arrangement.delivery === 'remote' ? undefined : options.bundled(arrangement.id);
    if (local) {
      if (matchesRecord(arrangement, local)) return local;
      damaged.add(key);
    }
    const saved = await readCached(arrangement);
    if (saved) return saved;
    const url = remoteUrl(options.baseUrl, arrangement);
    if (!url || !options.fetch) {
      throw new Error(damaged.has(key)
        ? 'This arrangement does not match its licensing record, so KeyFlow will not play it.'
        : 'This arrangement is not downloaded yet, and KeyFlow has no content server configured.');
    }
    if (!allowDownload) throw new Error('Open the song and choose Download before playing this arrangement.');
    let response;
    try {
      response = await options.fetch(url);
    } catch {
      throw new Error('Could not download this arrangement. Check your connection and try again.');
    }
    if (!response.ok) throw new Error(`The content server could not provide this arrangement (HTTP ${response.status}).`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    // Never cache or play a file that differs from the one the licensing record describes.
    if (!matchesRecord(arrangement, bytes)) throw new Error('The downloaded arrangement failed its integrity check and was discarded.');
    try {
      await options.cache.write(key, bytes);
    } catch (cause) {
      throw storageError('save this arrangement for offline use', cause);
    }
    (await index()).add(key);
    damaged.delete(key);
    return bytes;
  }

  async function clear() {
    // Erase must include files left over from previous releases and retry a partial failure on the next attempt.
    cached = undefined;
    const keys = await index();
    for (const key of keys) {
      await remove(key);
      keys.delete(key);
    }
    damaged.clear();
  }

  return { availability, load, clear };
}
export type ScoreStore = ReturnType<typeof createScoreStore>;
