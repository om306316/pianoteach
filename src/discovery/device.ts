import { fetch as request } from 'expo/fetch';
import { Directory, File, Paths } from 'expo-file-system';
import type { CachedRecord, Downloads, MidiCache } from './downloads';
import { createDownloads } from './downloads';
import { createHttp, type Fetcher, type HttpClient } from './http';
import { createOrchestrator } from './orchestrator';
import { providers } from './providers';
import { createFavourites, type TextStore } from './store';

// expo/fetch streams on Android (OkHttp) and returns raw 3xx responses for redirect:'manual'.
const fetcher: Fetcher = (url, init) => request(url, init) as unknown as ReturnType<Fetcher>;

function directory(root: Directory | string) {
  const folder = new Directory(root, 'discovery');
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  return folder;
}

// Downloaded MIDI waiting for review lives in the cache directory and is removed after import or expiry.
const cache: MidiCache = {
  async write(sha256, bytes) {
    const file = new File(directory(Paths.cache), `${sha256}.mid`);
    try {
      await file.write(bytes);
    } catch (cause) {
      if (file.exists) file.delete();
      throw cause;
    }
  },
  async read(sha256) {
    const file = new File(directory(Paths.cache), `${sha256}.mid`);
    return file.exists ? await file.bytes() : undefined;
  },
  async remove(sha256) {
    const file = new File(directory(Paths.cache), `${sha256}.mid`);
    if (file.exists) file.delete();
  },
  async sweep(keep) {
    for (const entry of directory(Paths.cache).list()) {
      if (entry instanceof File && /\.mid$/.test(entry.name) && !keep.has(entry.name.slice(0, -4))) entry.delete();
    }
  },
};

function json(root: Directory | string, name: string): TextStore {
  return {
    async read() {
      const file = new File(directory(root), name);
      return file.exists ? await file.text() : undefined;
    },
    async write(text) {
      await new File(directory(root), name).write(text);
    },
  };
}

const downloadRecords = json(Paths.cache, 'downloads.json');
// Host spacing and cooldowns belong to the app session, so remounting Discover never resets a site's rate limit.
let shared: HttpClient | undefined;
const mounted = new Set<Downloads>();

// One engine per mounted Discover screen: its own search cache and downloads over the shared HTTP client.
export function createDeviceEngine() {
  const http = shared ??= createHttp(fetcher);
  const downloads = createDownloads({
    http, providers, cache,
    records: {
      async load() {
        const raw = await downloadRecords.read();
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((r): r is CachedRecord => typeof r?.resultId === 'string'
          && typeof r.providerId === 'string' && /^[0-9a-f]{64}$/.test(r.sha256) && typeof r.fileName === 'string'
          && typeof r.finalUrl === 'string' && typeof r.retrievedAt === 'number') : [];
      },
      save: records => downloadRecords.write(JSON.stringify(records)),
    },
  });
  return {
    search: createOrchestrator({ http, providers }),
    downloads,
    // While mounted, erasing local data also clears this screen's downloads. Unmounting cancels them.
    attach() {
      mounted.add(downloads);
      return () => {
        downloads.cancelAll();
        mounted.delete(downloads);
      };
    },
  };
}

// Favourites are small and kept in document storage so they survive cache clearing.
export const favourites = createFavourites(json(Paths.document, 'favourites.json'));

// Erase local data: every Discover download, cached file, record and favourite on this device.
export async function eraseDiscovery() {
  await Promise.all([...mounted].map(downloads => downloads.clear()));
  for (const root of [Paths.cache, Paths.document]) {
    const folder = new Directory(root, 'discovery');
    if (folder.exists) for (const entry of folder.list()) entry.delete();
  }
  favourites.forget();
}
