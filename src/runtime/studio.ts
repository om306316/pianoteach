import { Directory, File } from 'expo-file-system';
import { create } from 'zustand';
import { exerciseIndex } from '@/academy/attempts';
import {
  preferencesSchema, sessionSchema, songSchema,
  type Library, type PracticeSession, type Preferences, type Repository, type Song,
} from '@/contracts';
import { createCloud, openRepository, type ConfiguredCloud } from '@/data';
import type { CloudProject } from '@/data/cloudProject';
import { curriculum, recommend } from '@/engine';
import { eraseDiscovery } from '@/discovery/device';
import { privateCard, privateIndex, privateOriginal, withPackCategory } from '@/import/privateMidi';
import { catalogueRecordIds, findArrangement, isBundled, loadBundledArrangement } from '@/repertoire';
import { diagnostic, displayError } from './errors';
import { pickDocument } from './documents';
import { progressSync } from './progressSync';
import { arrangementAvailability, loadArrangement, scoreStore } from './repertoire';

interface StudioState extends Library {
  ready: boolean;
  recommended: Song | null;
  error: string | null;
  scoreRevision: number;
  importingPrivate?: boolean;
  privateError?: string;
}

export const useStudio = create<StudioState>(() => ({
  preferences: preferencesSchema.parse({}),
  songs: [], sessions: [], favorites: [],
  ready: false, recommended: null, error: null, scoreRevision: 0,
}));

let repo: Repository | undefined;
let cloud: Promise<ConfiguredCloud | null> | undefined;
let pending = Promise.resolve();

// Only register the permanent IDs. The actual scores are opened on demand.
const bundledIds = [...curriculum.map(song => song.id), ...catalogueRecordIds(), ...exerciseIndex.keys()];
const bundled = new Set(bundledIds);

// Serialize read-modify-writes (especially rapid setting changes and checkpoints).
function transaction(work: (db: Repository) => Promise<void>): Promise<void> {
  const task = pending.then(async () => {
    repo ??= await openRepository(bundledIds);
    await work(repo);
  });
  // Return each failure to its caller without poisoning the next transaction.
  pending = task.then(() => undefined, () => undefined);
  return task;
}

// Parse only the starter-collection arrangements this learner has practised; the rest load on demand.
function practisedArrangements(sessions: readonly PracticeSession[], keep: readonly Song[]) {
  const songs = new Map(keep.map(song => [song.id, song]));
  const later: string[] = [];
  for (const id of new Set(sessions.map(session => session.songId))) {
    const found = findArrangement(id);
    if (songs.has(id) || !found) continue;
    // Remote-delivered scores go through the verified cache like any download, never the bundle.
    if (found.arrangement.delivery === 'remote' || !isBundled(id)) {
      later.push(id);
      continue;
    }
    try {
      // Checks size and SHA-256 against the licensing record before parsing.
      songs.set(id, loadBundledArrangement(id));
    } catch (cause) {
      diagnostic('Bundled arrangement', cause);
    }
  }
  return { songs: [...songs.values()], later };
}

async function load(db: Repository) {
  const library = await db.load();
  // Show the new categories immediately, including while the background metadata upgrade is running.
  if (library.privateMidi?.some(item => !item.metadata.primaryCategory)) {
    const byId = new Map(privateIndex().map(item => [item.id, item]));
    library.privateMidi = library.privateMidi.map(item => withPackCategory(item, byId.get(item.id)));
  }
  const opened = erasing ? [] : useStudio.getState().songs.filter(song => findArrangement(song.id));
  const { songs: arrangements, later } = practisedArrangements(library.sessions, opened);
  useStudio.setState({
    ...library, privateMidi: library.privateMidi, recentSearches: library.recentSearches,
    songs: [...curriculum, ...library.songs, ...arrangements],
    recommended: recommend(library.preferences, library.sessions),
    ready: true, error: null,
  });
  // Downloaded arrangements come from the offline cache only; boot never waits for the network.
  for (const id of later) {
    void arrangementAvailability(id).then(state => {
      if (state === 'cached' && !erasing && useStudio.getState().sessions.some(session => session.songId === id)) {
        return openArrangement(id);
      }
      return undefined;
    }).catch(cause => diagnostic('Cached arrangement', cause));
  }
}

const opening = new Map<string, Promise<Song>>();
let erasing = false;
let generation = 0;

function openArrangement(id: string, { download = false } = {}): Promise<Song> {
  if (erasing) return Promise.reject(new Error('Please wait until local data has been erased.'));
  const existing = useStudio.getState().songs.find(song => song.id === id);
  if (existing && !download) return Promise.resolve(existing);
  let task = opening.get(id);
  if (!task) {
    const personal = useStudio.getState().privateMidi?.some(item => item.id === id);
    const loadScore = personal && repo?.openPrivateMidi ? repo.openPrivateMidi(id) : loadArrangement(id, download);
    task = loadScore.then(song => {
      // Private scores live only as long as the screen that requested them.
      if (personal) return song;
      useStudio.setState(state => ({
        songs: [...state.songs.filter(item => item.id !== id), song],
        scoreRevision: state.scoreRevision + (download ? 1 : 0),
      }));
      return song;
    }).finally(() => opening.delete(id));
    opening.set(id, task);
  }
  return task;
}

async function preload(db: Repository, token: number) {
  const current = () => token === generation;
  useStudio.setState({ importingPrivate: true, privateError: undefined });
  try {
    if (!db.installPrivateMidi) throw new Error('Private MIDI storage unavailable.');
    const changed = await db.installPrivateMidi(privateIndex(), privateOriginal, current);
    // Don't replace active practice sessions and scores as the background import finishes.
    if (changed && current()) await transaction(async store => {
      const { privateMidi } = await store.load();
      if (current()) useStudio.setState({ privateMidi });
    });
  } catch (cause) {
    diagnostic('Private MIDI import', cause);
    if (current()) useStudio.setState({ privateError: 'Could not finish importing your MIDI. Restart KeyFlow to retry.' });
  } finally {
    if (current()) useStudio.setState({ importingPrivate: false });
  }
}

async function boot() {
  useStudio.setState({ error: null });
  try {
    await transaction(load);
    const token = ++generation;
    if (privateIndex().length) setTimeout(() => {
      if (token === generation && repo) void preload(repo, token);
    }, 0);
  } catch (cause) {
    const error = displayError(cause, 'Could not open the local library. Your data has not been reset.');
    useStudio.setState({ ready: false, error: error.message });
  }
}

export const studio = {
  boot,
  reload: () => transaction(load),
  openArrangement,
  updateSearches: (term: string | null) => transaction(async db => {
    const recentSearches = await db.updateSearches(term);
    useStudio.setState({ recentSearches });
  }),
  preferences: (patch: Partial<Preferences>) => transaction(async db => {
    const { preferences, sessions } = useStudio.getState();
    const next = preferencesSchema.parse({ ...preferences, ...patch });
    await db.savePreferences(next);
    useStudio.setState({ preferences: next, recommended: recommend(next, sessions) });
  }),
  favorite: (id: string, enabled: boolean) => transaction(async db => {
    await db.favorite(id, enabled);
    const remaining = useStudio.getState().favorites.filter(item => item !== id);
    useStudio.setState({ favorites: enabled ? [id, ...remaining] : remaining });
  }),
  saveSong: (song: Song, corrections?: string[], originalMidi?: Uint8Array) => transaction(async db => {
    const validated = songSchema.parse(song);
    await db.saveSong(validated, corrections, originalMidi);
    const { songs, privateMidi } = useStudio.getState();
    if (privateMidi?.some(item => item.id === validated.id)) {
      useStudio.setState({ privateMidi: privateMidi.map(item => item.id === validated.id ? privateCard(validated) : item) });
    } else {
      useStudio.setState({ songs: [...songs.filter(item => item.id !== validated.id), validated] });
    }
  }),
  deleteSong: (id: string) => transaction(async db => {
    await db.deleteSong(id);
    await load(db);
  }),
  saveSession: (session: PracticeSession, liveExercise = false) => transaction(async db => {
    const checkpoint = sessionSchema.parse(session);
    const { sessions, preferences } = useStudio.getState();
    const previous = sessions.find(s => s.id === checkpoint.id);
    if (previous && previous.updatedAt >= checkpoint.updatedAt) return;
    await db.saveSession(checkpoint);
    const academy = exerciseIndex.has(checkpoint.songId);
    // Commit each proof, but don't rebuild the background shelves and path on every note.
    // Pause, blur and completion publish the final snapshot to the app.
    if (liveExercise && academy) return;
    const next = [checkpoint, ...sessions.filter(s => s.id !== checkpoint.id)];
    useStudio.setState(academy ? { sessions: next } : { sessions: next, recommended: recommend(preferences, next) });
    if (academy || (checkpoint.fullSong !== false && bundled.has(checkpoint.songId))) progressSync.saved();
  }),
  async cloud() {
    if (!repo) return null;
    try {
      return await (cloud ??= createCloud(repo));
    } catch (error) {
      cloud = undefined;
      throw error;
    }
  },
  configureCloud: (project: CloudProject) => transaction(async db => {
    if (await studio.cloud()) throw new Error('A cloud project is already configured.');
    const configured = await createCloud(db, project);
    if (!configured) throw new Error('Could not set up the cloud project. Try again.');
    cloud = Promise.resolve(configured);
  }),
  removeCloud: () => transaction(async () => {
    const current = await studio.cloud();
    if (!current?.deviceSetup) throw new Error('No removable cloud project is configured.');
    if (await current.email()) throw new Error('Sign out before removing your cloud project.');
    progressSync.stop();
    await current.forgetSignIn();
    cloud = undefined;
  }),
  clear: () => transaction(async db => {
    generation++;
    useStudio.setState({ importingPrivate: false, privateError: undefined });
    progressSync.stop();
    await (await studio.cloud())?.forgetSignIn();
    cloud = undefined;
    erasing = true;
    try {
      // A download already in flight must not repopulate the cache after erasure.
      await Promise.allSettled(opening.values());
      await scoreStore.clear();
      await eraseDiscovery();
      await db.clear();
      await load(db);
    } finally {
      erasing = false;
      useStudio.setState(state => ({
        songs: state.songs.filter(song => !findArrangement(song.id)),
        scoreRevision: state.scoreRevision + 1,
      }));
    }
  }),
  async backup() {
    // Use Android's selected directory, not a globally readable scratch file.
    const directory = await Directory.pickDirectoryAsync();
    await transaction(async db => {
      if (useStudio.getState().importingPrivate) throw new Error('Finish importing your MIDI before creating a backup.');
      const json = await db.backup();
      const file = directory.createFile(`keyflow-${Date.now()}.json`, 'application/json');
      try {
        await file.write(json);
      } catch (cause) {
        if (file.exists) file.delete();
        throw displayError(cause, 'The backup could not be written. Choose a writable folder with free space.');
      }
    });
  },
  async restore() {
    const document = await pickDocument('backup');
    if (!document) throw new Error('Restore cancelled. No data changed.');
    try {
      const json = await new File(document.uri).text();
      await transaction(async db => {
        progressSync.stop();
        generation++;
        useStudio.setState({ importingPrivate: false, privateError: undefined });
        await db.restore(json);
        await load(db);
      });
    } finally {
      await document.close();
    }
  },
};
