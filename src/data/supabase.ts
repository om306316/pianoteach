import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { projectSchema } from './backup';
import type { CloudTransport } from './sync';

interface AuthStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

async function checked<T extends { error: unknown }>(message: string, operation: () => PromiseLike<T>) {
  try {
    const response = await operation();
    if (!response.error) return response;
  } catch {
    // Do not surface raw auth responses, headers or SecureStore exceptions.
  }
  throw new Error(message);
}

const syncFailure = 'Cloud transfer failed. Check your connection, sign-in and server setup. Retry Sync to finish any partial transfer.';
const signInRequired = 'Could not verify your cloud account. Check the connection or sign in again.';

export function createSupabaseTransport(
  url: string, key: string, storage: AuthStorage, fetchImpl?: typeof fetch,
): CloudTransport {
  const result = projectSchema.safeParse(url.toLowerCase().replace(/\/+$/, ''));
  if (!result.success || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error('Cloud settings require an HTTPS Supabase project URL and a publishable key.');
  }
  const project = new URL(result.data).origin;
  const storageKey = `keyflow.auth.${new URL(project).host.replace(':', '_')}`;
  const connect = () => createClient(project, key, {
    auth: {
      storage, storageKey, persistSession: true, detectSessionInUrl: false,
      autoRefreshToken: false, debug: false,
    },
    db: { timeout: 20_000, retry: false },
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  });
  let client: ReturnType<typeof connect> | undefined;
  const api = () => client ??= connect();

  async function forgetSignIn() {
    client = undefined;
    try {
      await storage.removeItem(storageKey);
    } catch {
      throw new Error('Failed to remove the saved sign-in. Unlock the device and retry.');
    }
  }

  return {
    forgetSignIn,
    async email() {
      // Display only. Authorization always comes from getUser(), never this
      // cache; even an expired account must not make Settings start a refresh.
      try {
        const cached = await storage.getItem(storageKey);
        if (cached === null) return null;
        const account = z.object({ user: z.object({ email: z.string().min(1) }) }).parse(JSON.parse(cached));
        return account.user.email;
      } catch {
        throw new Error('Could not read the saved sign-in. Unlock the device or sign out and retry.');
      }
    },
    async signIn(email, password) {
      const message = 'Sign-in failed. Check the connection, confirmed email, password and device storage.';
      const { data } = await checked(message, () =>
        api().auth.signInWithPassword({ email: email.trim(), password }));
      if (!data.session) throw new Error(message);
    },
    async signUp(email, password) {
      await checked('Could not register. Check the connection, email and password requirements.', () =>
        api().auth.signUp({ email: email.trim(), password }));
      // When confirmation is required, email() remains null until sign-in.
    },
    async signOut() {
      let revoked = false;
      try {
        revoked = !(await api().auth.signOut({ scope: 'local' })).error;
      } catch {
        // Local credential removal must not depend on a working network.
      }
      await forgetSignIn();
      if (!revoked) throw new Error('Signed out on this device. Server revocation could not be confirmed.');
    },
    async authenticatedOwner() {
      const { data } = await checked(signInRequired, () => api().auth.getUser());
      if (!data.user) throw new Error(signInRequired);
      return { project, userId: data.user.id };
    },
    async push(rows) {
      await checked(syncFailure, () =>
        api().from('practice_progress').upsert(rows, { onConflict: 'user_id,run_key' }));
    },
    async page(userId, after, limit) {
      const { data } = await checked(syncFailure, () => {
        const query = api().from('practice_progress').select('*')
          .eq('user_id', userId).order('run_key', { ascending: true }).limit(limit);
        return after ? query.gt('run_key', after) : query;
      });
      if (!Array.isArray(data)) throw new Error(syncFailure);
      return data;
    },
    async clear(userId) {
      const failure = 'Could not confirm cloud deletion. Check the connection and retry.';
      await checked(failure, () => api().from('practice_progress').delete().eq('user_id', userId));
      const { data } = await checked(failure, () =>
        api().from('practice_progress').select('run_key').eq('user_id', userId).limit(1));
      if (!Array.isArray(data) || data.length) throw new Error(failure);
    },
  };
}
