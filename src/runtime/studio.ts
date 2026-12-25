import { Directory, File } from 'expo-file-system';
import { create } from 'zustand';
import {
  preferencesSchema, sessionSchema, songSchema,
  type CloudPort, type Library, type PracticeSession, type Preferences, type Repository, type Song,
} from '@/contracts';
import { createCloud, openRepository } from '@/data';
import { curriculum, recommend } from '@/engine';
import { displayError } from './errors';
import { pickDocument } from './documents';

interface StudioState extends Library {
  ready: boolean;
  recommended: Song | null;
  error: string | null;
}

export const useStudio = create<StudioState>(() => ({
  preferences: preferencesSchema.parse({}),
  songs: [], sessions: [], favorites: [],
  ready: false, recommended: null, error: null,
}));

let repo: Repository | undefined;
let cloud: CloudPort | null = null;
let pending = Promise.resolve();

// Serialize read-modify-writes (especially rapid setting changes and checkpoints).
function transaction(work: (db: Repository) => Promise<void>): Promise<void> {
  const task = pending.then(async () => {
    repo ??= await openRepository(curriculum.map(song => song.id));
    await work(repo);
  });
  // Return each failure to its caller without poisoning the next transaction.
  pending = task.then(() => undefined, () => undefined);
  return task;
}

async function load(db: Repository) {
  const library = await db.load();
  useStudio.setState({
    ...library, songs: [...curriculum, ...library.songs],
    recommended: recommend(library.preferences, library.sessions),
    ready: true, error: null,
  });
}

async function boot() {
  useStudio.setState({ error: null });
  try {
    await transaction(load);
  } catch (cause) {
    const error = displayError(cause, 'Could not open the local library. Your data has not been reset.');
    useStudio.setState({ ready: false, error: error.message });
  }
}

export const studio = {
  boot,
  reload: () => transaction(load),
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
  saveSong: (song: Song, corrections?: string[]) => transaction(async db => {
    const validated = songSchema.parse(song);
    await db.saveSong(validated, corrections);
    const others = useStudio.getState().songs.filter(item => item.id !== validated.id);
    useStudio.setState({ songs: [...others, validated] });
  }),
  deleteSong: (id: string) => transaction(async db => {
    await db.deleteSong(id);
    await load(db);
  }),
  saveSession: (session: PracticeSession) => transaction(async db => {
    const checkpoint = sessionSchema.parse(session);
    const { sessions, preferences } = useStudio.getState();
    const previous = sessions.find(s => s.id === checkpoint.id);
    if (previous && previous.updatedAt >= checkpoint.updatedAt) return;
    await db.saveSession(checkpoint);
    const next = [checkpoint, ...sessions.filter(s => s.id !== checkpoint.id)];
    useStudio.setState({ sessions: next, recommended: recommend(preferences, next) });
  }),
  cloud() {
    if (repo && !cloud) cloud = createCloud(repo);
    return cloud;
  },
  clear: () => transaction(async db => {
    const sync = studio.cloud();
    if (sync && await sync.email()) await sync.signOut();
    await db.clear();
    await load(db);
  }),
  async backup() {
    // Use Android's selected directory, not a globally readable scratch file.
    const directory = await Directory.pickDirectoryAsync();
    await transaction(async db => {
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
        await db.restore(json);
        await load(db);
      });
    } finally {
      await document.close();
    }
  },
};
