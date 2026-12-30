import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { projectSchema } from './backup';
import type { AuthStorage } from './cloudProject';
import { googleCallback, requestGoogleCode, requirePkce, type AuthBrowser } from './google';
import type { CloudTransport } from './sync';

async function openBrowser(url: string, redirect: string) {
  const { openAuthSessionAsync } = await import('expo-web-browser');
  const result = await openAuthSessionAsync(url, redirect, { createTask: false });
  if (result.type === 'success') return result.url;
  if (result.type === 'cancel' || result.type === 'dismiss') return null;
  throw new Error('Browser unavailable.');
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
const savedAccount = z.object({ user: z.object({ email: z.string().min(1) }) });

export function createSupabaseTransport(
  url: string, key: string, storage: AuthStorage, fetchImpl?: typeof fetch,
  browser: AuthBrowser = openBrowser,
): CloudTransport {
  const result = projectSchema.safeParse(url.toLowerCase().replace(/\/+$/, ''));
  if (!result.success || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error('Cloud settings require an HTTPS Supabase project URL and a publishable key.');
  }
  const project = new URL(result.data).origin;
  const storageKey = `keyflow.auth.${new URL(project).host.replace(':', '_')}`;
  // Persist only the Supabase session. PKCE verifier slots are valid only
  // while this app is waiting for the browser, never across restarts.
  const transient = new Map<string, string>();
  const authStorage: AuthStorage = {
    async getItem(name) {
      return name === storageKey ? storage.getItem(name) : transient.get(name) ?? null;
    },
    async setItem(name, value) {
      if (name !== storageKey) {
        transient.set(name, value);
        return;
      }
      const session: unknown = JSON.parse(value, (field, item: unknown) =>
        field === 'provider_token' || field === 'provider_refresh_token' ? undefined : item);
      savedAccount.parse(session);
      await storage.setItem(name, JSON.stringify(session));
    },
    async removeItem(name) {
      if (name === storageKey) await storage.removeItem(name);
      else transient.delete(name);
    },
  };
  const connect = () => createClient(project, key, {
    auth: {
      storage: authStorage, storageKey, persistSession: true, detectSessionInUrl: false, flowType: 'pkce',
      autoRefreshToken: false, debug: false,
    },
    db: { timeout: 20_000, retry: false },
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  });
  let client: ReturnType<typeof connect> | undefined;
  const api = () => client ??= connect();

  async function forgetSignIn() {
    client = undefined;
    transient.clear();
    try {
      await storage.removeItem(storageKey);
    } catch {
      throw new Error('Failed to remove the saved sign-in. Unlock the device and retry.');
    }
  }

  async function email() {
    // Display only. Authorization always comes from getUser(), never this
    // cache; even an expired account must not make Profile start a refresh.
    try {
      const cached = await storage.getItem(storageKey);
      return cached === null ? null : savedAccount.parse(JSON.parse(cached)).user.email;
    } catch {
      throw new Error('Could not read the saved sign-in. Unlock the device or sign out and retry.');
    }
  }

  return {
    forgetSignIn,
    email,
    async signIn(email, password) {
      const message = 'Sign-in failed. Check the connection, confirmed email, password and device storage.';
      const { data } = await checked(message, () =>
        api().auth.signInWithPassword({ email: email.trim(), password }));
      if (!data.session) throw new Error(message);
    },
    async signInWithGoogle() {
      if (await email()) throw new Error('Sign out of the saved account before signing in again.');
      requirePkce();
      const failure = 'Could not complete Google sign-in. Check your connection and project settings, then try again.';
      try {
        const { data } = await checked(failure, () => api().auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: googleCallback, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
        }));
        const { url, flowId } = data;
        if (!url || !flowId) throw new Error(failure);
        const code = await requestGoogleCode(project, url, browser);
        if (!code) return 'cancelled';
        const result = await checked(failure, () => api().auth.exchangeCodeForSession(code, { flowId }));
        if (!result.data.session?.user.email) throw new Error(failure);
        return 'signed-in';
      } finally {
        transient.clear();
      }
    },
    async signUp(email, password) {
      requirePkce();
      try {
        await checked('Could not register. Check the connection, email and password requirements.', () =>
          api().auth.signUp({ email: email.trim(), password }));
      } finally {
        // Confirmation is followed by explicit password sign-in, not an email deep link.
        transient.clear();
      }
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
