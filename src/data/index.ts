import { randomUUID } from 'expo-crypto';
import { openDatabaseAsync } from 'expo-sqlite';
import type { CloudPort, Repository } from '../contracts';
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

export function createCloud(repo: Repository): CloudPort | null {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) return null;
  if (!(repo instanceof LocalRepository)) throw new Error('Sync requires a KeyFlow SQLite repository.');
  return createCloudPort(repo, async () => {
    const { setupURLPolyfill } = await import('react-native-url-polyfill');
    setupURLPolyfill();
    const secure = await import('expo-secure-store');
    const { createSupabaseTransport } = await import('./supabase');
    return createSupabaseTransport(url, key, {
      getItem: secure.getItemAsync,
      setItem: secure.setItemAsync,
      removeItem: secure.deleteItemAsync,
    });
  });
}
