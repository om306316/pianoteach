import { Directory, File, Paths } from 'expo-file-system';
import type { Song } from '@/contracts';
import {
  arrangementSong, bundledScore, createScoreStore, findArrangement, isBundled, type Availability, type ScoreCache,
} from '@/repertoire';

// Downloaded arrangements live in app-private document storage so they survive offline and cache pressure.
function folder() {
  const directory = new Directory(Paths.document, 'repertoire');
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  return directory;
}

const cache: ScoreCache = {
  async read(key) {
    const file = new File(folder(), key);
    return file.exists ? await file.bytes() : null;
  },
  async write(key, bytes) {
    const file = new File(folder(), key);
    try {
      await file.write(bytes);
    } catch (cause) {
      if (file.exists) file.delete();
      throw cause;
    }
  },
  async remove(key) {
    const file = new File(folder(), key);
    if (file.exists) file.delete();
  },
  async keys() {
    return folder().list().filter(entry => entry instanceof File).map(entry => entry.name);
  },
};

export const contentServer = process.env.EXPO_PUBLIC_KEYFLOW_CONTENT_URL?.trim() || undefined;

export const scoreStore = createScoreStore({
  bundled: bundledScore,
  isBundled,
  cache,
  baseUrl: contentServer,
  fetch: contentServer ? url => fetch(url) : undefined,
});

export async function loadArrangement(arrangementId: string, allowDownload = false): Promise<Song> {
  const found = findArrangement(arrangementId);
  if (!found) throw new Error('This arrangement is not in the KeyFlow catalogue.');
  const bytes = await scoreStore.load(found.arrangement, { allowDownload });
  return arrangementSong(found.song, found.arrangement, bytes);
}

export function arrangementAvailability(arrangementId: string): Promise<Availability> {
  const found = findArrangement(arrangementId);
  return found ? scoreStore.availability(found.arrangement) : Promise.resolve('unavailable');
}
