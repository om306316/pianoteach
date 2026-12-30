import { CryptoDigestAlgorithm, digest, getRandomValues, randomUUID } from 'expo-crypto';
import { openDatabaseAsync } from 'expo-sqlite';
import type { CloudPort, Repository } from '../contracts';
import { loadProject, removeProject, type CloudProject } from './cloudProject';
import { installPkceCrypto } from './google';
import { LocalRepository } from './repository';
import { createCloudPort } from './sync';

export { MAX_BACKUP_BYTES } from './backup';

export async function openRepository(bundledIds: readonly string[] = []): Promise<Repository> {
  const db = await openDatabaseAsync('keyflow.db', { useNewConnection: true });
  try {
    return await LocalRepository.open(db, bundledIds, randomUUID);
  } catch (error) {
    await db.closeAsync().catch(() => undefined);
    throw error;
  }
}

export interface ConfiguredCloud extends CloudPort {
  readonly project: string;
  readonly deviceSetup: boolean;
}

export async function createCloud(repo: Repository, setup?: CloudProject): Promise<ConfiguredCloud | null> {
  if (!(repo instanceof LocalRepository)) throw new Error('Sync requires a KeyFlow SQLite repository.');
  const secure = await import('expo-secure-store');
  const storage = {
    getItem: secure.getItemAsync,
    setItem: secure.setItemAsync,
    removeItem: secure.deleteItemAsync,
  };
  const config = await loadProject(storage, setup);
  if (!config) return null;
  const { url, key, deviceSetup } = config;
  const port = createCloudPort(repo, async () => {
    const { setupURLPolyfill } = await import('react-native-url-polyfill');
    setupURLPolyfill();
    installPkceCrypto(getRandomValues, data => digest(CryptoDigestAlgorithm.SHA256, data));
    const { createSupabaseTransport } = await import('./supabase');
    return createSupabaseTransport(url, key, storage);
  });
  return {
    ...port, project: url, deviceSetup,
    async forgetSignIn() {
      await port.forgetSignIn();
      if (deviceSetup) await removeProject(storage);
    },
  };
}
