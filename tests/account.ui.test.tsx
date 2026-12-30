/// <reference types="jest" />
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Alert, AppState, Linking, Platform } from 'react-native';
import { redirectSystemPath } from '../app/+native-intent';
import Progress from '../app/(tabs)/progress';
import Settings from '../app/(tabs)/settings';
import { createCloud, openRepository } from '../src/data';
import { googleCallback } from '../src/data/google';
import { openTestRepository } from '../src/data/testing';
import { curriculum } from '../src/engine';
import { useProgressSync } from '../src/runtime/progressSync';
import { studio } from '../src/runtime/studio';

jest.mock('../app/(tabs)/settings', () => {
  const mode = jest.replaceProperty(globalThis as typeof globalThis & { __DEV__: boolean }, '__DEV__', false);
  try { return jest.requireActual('../app/(tabs)/settings'); } finally { mode.restore(); }
});
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('./skia'));
jest.mock('../modules/keyflow-audio', () => ({ audioAvailable: false, audio: {} }));
jest.mock('expo-sqlite', () => ({}));
jest.mock('../src/data', () => ({ ...jest.requireActual('../src/data'), openRepository: jest.fn() }));
jest.mock('expo-crypto', () => {
  const { randomUUID, webcrypto } = jest.requireActual<typeof import('node:crypto')>('node:crypto');
  return {
    randomUUID, getRandomValues: webcrypto.getRandomValues.bind(webcrypto), CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digest: webcrypto.subtle.digest.bind(webcrypto.subtle),
  };
});
const mockSecure = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (name: string) => mockSecure.get(name) ?? null,
  setItemAsync: async (name: string, value: string) => { mockSecure.set(name, value); },
  deleteItemAsync: async (name: string) => { mockSecure.delete(name); },
}));
const mockOpenTab = jest.fn().mockResolvedValue({ type: 'opened' });
jest.mock('expo', () => {
  const expo = jest.requireActual<typeof import('expo')>('expo');
  return {
    ...expo,
    requireNativeModule: (name: string) => name === 'ExpoWebBrowser'
      ? { openBrowserAsync: mockOpenTab } : expo.requireNativeModule(name),
  };
});

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const google = 'Sign in with Google';

test('Profile requires trust, handles browser cancel and retry, restores the account and never opts into sync', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const events = new EventEmitter();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
    events.on(event, listener);
    return { remove: () => { events.off(event, listener); } };
  });
  jest.spyOn(Linking, 'addEventListener').mockImplementation((event, listener) => {
    events.on(event, listener);
    return { remove: () => { events.off(event, listener); } };
  });
  // renderRouter normally disables incoming links. Send the same event to Router and the browser.
  const linking = jest.requireMock<typeof import('expo-linking')>('expo-linking');
  jest.spyOn(linking, 'addEventListener').mockImplementation(Linking.addEventListener);
  const redirect = jest.fn(redirectSystemPath);
  async function returnFromBrowser(url?: string) {
    const count = mockOpenTab.mock.calls.length;
    await press(google);
    await waitFor(() => expect(mockOpenTab).toHaveBeenCalledTimes(count + 1));
    expect(screen.getByRole('button', { name: google })).toBeDisabled();
    await act(async () => {
      events.emit('change', 'background');
      if (url) events.emit('url', { url });
      events.emit('change', 'active');
    });
  }
  const db = new DatabaseSync(':memory:');
  const client = new QueryClient();
  const repo = await openTestRepository(db, curriculum.map(song => song.id));
  jest.mocked(openRepository).mockResolvedValue(repo);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const user = { email: 'pianist@example.invalid', id: randomUUID() };
  const project = 'https://abcdefghijklmnopqrst.supabase.co';
  const http = jest.spyOn(globalThis, 'fetch').mockImplementation(async input => {
    const path = new URL(String(input)).pathname;
    if (path === '/auth/v1/logout') return new Response(null, { status: 204 });
    if (path !== '/auth/v1/token') throw new Error('Unexpected request');
    return new Response(JSON.stringify({
      user, token_type: 'bearer', expires_in: 3600, access_token: randomUUID(), refresh_token: randomUUID(),
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const env = process.env;
  process.env = { ...env, EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '' };
  try {
    await studio.boot();
    expect(await studio.cloud()).toBeNull();
    const ui = await renderRouter({
      '+native-intent': { redirectSystemPath: redirect },
      _layout: () => <QueryClientProvider client={client}><Stack screenOptions={{ animation: 'none' }} /></QueryClientProvider>,
      progress: Progress, settings: Settings,
    }, { initialUrl: '/progress' });
    await press(google);
    expect(screen.getByText(/No account service is configured/)).toBeVisible();
    await press('Keep practicing offline');
    await press(google);
    await fireEvent.changeText(screen.getByLabelText('Supabase project URL'), project);
    await fireEvent.changeText(screen.getByLabelText('Publishable key'), 'sb_secret_refused');
    await press('Review project');
    expect(screen.getByText(/Use your hosted HTTPS/)).toBeVisible();
    expect(alert).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Publishable key'), `sb_publishable_${randomUUID()}`);
    await press('Review project');
    expect(alert).toHaveBeenCalledWith('Trust this project?', expect.stringContaining(project), expect.any(Array));
    expect(mockSecure.size).toBe(0);
    await act(async () => { await alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); });
    expect(screen.getByText(/Project saved/)).toBeVisible();
    expect(mockOpenTab).not.toHaveBeenCalled();
    expect(http).not.toHaveBeenCalled();
    const url = `${googleCallback}?code=${randomUUID()}`;
    await returnFromBrowser();
    expect(await screen.findByText(/Sign-in cancelled/)).toBeVisible();
    await returnFromBrowser(`${googleCallback}?error=denied&error_description=private`);
    expect(await screen.findByText(/Google sign-in failed/)).toBeVisible();
    expect(screen.queryByText(/private/)).toBeNull();
    expect(http).not.toHaveBeenCalled();
    await returnFromBrowser(url);
    expect(await screen.findByText(`Saved sign-in · ${user.email}`)).toBeVisible();
    expect(mockOpenTab).toHaveBeenCalledWith(expect.stringContaining(`${project}/auth/v1/authorize?`),
      expect.objectContaining({ createTask: false }));
    expect(screen.getByText('Signed in. No progress sent.')).toBeVisible();
    expect(redirect).toHaveBeenCalledWith({ path: url, initial: false });
    await act(async () => { events.emit('url', { url }); });
    expect(ui.getPathnameWithParams()).toBe('/progress');
    expect(await (await createCloud(repo))?.email()).toBe(user.email);
    await press('Settings');
    await press('Check cloud account');
    expect(screen.getByRole('button', { name: 'Sync progress' })).toBeEnabled();
    expect(useProgressSync.getState().status).toBe('off');
    expect(http).toHaveBeenCalledTimes(1);
    await press('Progress');
    await press('Sign out');
    expect(await screen.findByText(/Signed out\. Local progress/)).toBeVisible();
    expect(await (await createCloud(repo))?.email()).toBeNull();
    expect(screen.getByRole('button', { name: google })).toBeEnabled();
    await press('Settings');
    await press('Check cloud account');
    expect(screen.getByLabelText('Password')).toBeVisible();
    await press('Progress');
    await press('Remove project');
    await act(async () => { await alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); });
    expect(mockSecure.size).toBe(0);
    expect(await createCloud(repo)).toBeNull();
    expect(http.mock.calls.map(([input]) => new URL(String(input)).pathname)).toEqual(['/auth/v1/token', '/auth/v1/logout']);
    expect(db.prepare('SELECT * FROM cloud_binding').all()).toHaveLength(0);
  } finally {
    await cleanup();
    events.removeAllListeners();
    process.env = env;
    client.clear();
    db.close();
    jest.restoreAllMocks();
    jest.useRealTimers();
  }
});
