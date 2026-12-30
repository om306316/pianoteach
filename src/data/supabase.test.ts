import assert from 'node:assert/strict';
import { createHash, randomFillSync, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { redirectSystemPath } from '../../app/+native-intent';
import { hostedProject, loadProject, removeProject } from './cloudProject';
import { checkpoint, database } from './fixtures';
import { googleCallback, installPkceCrypto, requestGoogleCode } from './google';
import { createSupabaseTransport } from './supabase';
import { createCloudPort } from './sync';
import { openTestRepository } from './testing';

function store() {
  const values = new Map<string, string>();
  return {
    values,
    async getItem(key: string) { return values.get(key) ?? null; },
    async setItem(key: string, value: string) { values.set(key, value); },
    async removeItem(key: string) { values.delete(key); },
  };
}

test('Supabase SDK uses injected secure storage and explicit, owner-scoped REST requests', async t => {
  const storage = store();
  const user = { id: randomUUID(), email: 'learner@example.invalid' };
  const password = randomUUID();
  const calls: { url: URL; method: string }[] = [];
  let rows: unknown[] = [];
  let ignoreDelete = true;
  let fail = false;
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? 'GET';
    calls.push({ url, method });
    if (url.pathname === '/auth/v1/signup') return Response.json(user);
    if (url.pathname === '/auth/v1/token') return Response.json({
      user, token_type: 'bearer', expires_in: 3600, access_token: randomUUID(), refresh_token: randomUUID(),
    });
    if (url.pathname === '/auth/v1/user') return Response.json(user);
    if (fail) return Response.json({ message: 'private server detail' }, { status: 400 });
    if (method === 'POST') rows = JSON.parse(String(init?.body));
    if (method === 'DELETE' && !ignoreDelete) rows = [];
    if (method === 'GET') return Response.json(url.searchParams.has('run_key') ? [] : rows);
    return new Response(null, { status: 204 });
  };
  const repo = await openTestRepository(database(t), ['lesson']);
  const cloud = createCloudPort(repo, async () =>
    createSupabaseTransport('https://example.invalid/', 'sb_publishable_test', storage, fakeFetch));
  await repo.saveSession(checkpoint());
  assert.equal(await cloud.email(), null);
  assert.equal(calls.length, 0);
  await cloud.signUp(user.email, password);
  assert.equal(await cloud.email(), null);
  await cloud.signIn(user.email, password);
  assert.equal(await cloud.email(), user.email);
  assert.ok(![...storage.values.values()].some(value => value.includes(password)));
  assert.ok(calls.every(call => call.url.pathname.startsWith('/auth/')));
  const beforeReset = calls.length;
  await cloud.forgetSignIn();
  assert.equal(await cloud.email(), null);
  assert.equal(storage.values.size, 0);
  assert.equal(calls.length, beforeReset);
  await cloud.signIn(user.email, password);
  await cloud.sync();
  await assert.rejects(cloud.clear(), /confirm cloud deletion/);
  ignoreDelete = false;
  await cloud.clear();
  const rest = calls.filter(call => call.url.pathname === '/rest/v1/practice_progress');
  assert.equal(rest[0].method, 'POST');
  assert.ok(rest.some(call => call.method === 'DELETE'));
  assert.equal(rest[0].url.searchParams.get('on_conflict'), 'user_id,run_key');
  for (const call of rest.slice(1)) {
    assert.equal(call.url.searchParams.get('user_id'), `eq.${user.id}`);
  }
  fail = true;
  await assert.rejects(cloud.sync(), error =>
    error instanceof Error && /Retry Sync/.test(error.message) && !error.message.includes('private'));
  await assert.rejects(cloud.signOut(), /revocation/);
  assert.equal(await cloud.email(), null);
  assert.equal(storage.values.size, 0);
  assert.equal((await repo.load()).sessions.length, 1);
});

test('requires a public HTTPS configuration and never falls back on inaccessible storage', async () => {
  const storage = store();
  assert.throws(() => createSupabaseTransport('http://example.invalid', 'sb_publishable_test', storage), /HTTPS/);
  assert.throws(() => createSupabaseTransport('https://example.invalid', 'not-public', storage), /publishable/);
  storage.getItem = async () => { throw new Error('private storage detail'); };
  const transport = createSupabaseTransport('https://example.invalid', 'sb_publishable_test', storage);
  await assert.rejects(transport.email(), error =>
    error instanceof Error && /saved sign-in/.test(error.message) && !error.message.includes('private'));
  storage.removeItem = async () => { throw new Error('private storage detail'); };
  await assert.rejects(transport.forgetSignIn(), error =>
    error instanceof Error && /remove the saved sign-in/.test(error.message) && !error.message.includes('private'));
});

test('Google uses native S256, a single SDK code exchange and a restorable Supabase-only session without sync', async t => {
  const storage = store();
  const repo = await openTestRepository(database(t), ['lesson']);
  await repo.saveSession(checkpoint());
  const before = await repo.backup();
  const user = { id: randomUUID(), email: 'learner@example.invalid' };
  const code = randomUUID();
  const providerToken = randomUUID();
  const refresh = randomUUID();
  const calls: URL[] = [];
  let verifier = '';
  let challenge = '';
  let browserOpens = 0;
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 });
    const fields = JSON.parse(String(init?.body));
    verifier = fields.code_verifier;
    assert.equal(fields.auth_code, code);
    return Response.json({
      user, token_type: 'bearer', expires_in: 3600, access_token: randomUUID(), refresh_token: refresh,
      provider_token: providerToken, provider_refresh_token: providerToken,
    });
  };
  const project = 'https://test.invalid';
  const connect = async () => createSupabaseTransport(project, 'sb_publishable_test', storage, fakeFetch, async (input, redirect) => {
    browserOpens++;
    const url = new URL(input);
    assert.equal(url.origin, project);
    assert.equal(url.pathname, '/auth/v1/authorize');
    assert.equal(url.searchParams.get('provider'), 'google');
    assert.equal(url.searchParams.get('redirect_to'), redirect);
    assert.equal(redirect, googleCallback);
    assert.equal(url.searchParams.get('code_challenge_method'), 's256');
    challenge = url.searchParams.get('code_challenge')!;
    assert.equal(storage.values.size, 0);
    return `${redirect}?code=${code}`;
  });
  const cloud = createCloudPort(repo, connect);
  const web = globalThis.crypto;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
  t.after(() => { Object.defineProperty(globalThis, 'crypto', original); });
  Reflect.deleteProperty(globalThis, 'crypto');
  await assert.rejects(cloud.signInWithGoogle(), /Secure sign-in/);
  assert.equal(browserOpens, 0);
  let randomBytes = 0;
  installPkceCrypto(values => {
    randomBytes += values.byteLength;
    randomFillSync(values);
    return values;
  }, bytes => web.subtle.digest('SHA-256', bytes));
  assert.equal(await cloud.signInWithGoogle(), 'signed-in');
  assert.ok(randomBytes >= 32);
  assert.equal(browserOpens, 1);
  assert.match(verifier, /^[\w.~-]{43,128}$/);
  assert.equal(createHash('sha256').update(verifier).digest('base64url'), challenge);
  assert.deepEqual(calls.map(url => url.href), [`${project}/auth/v1/token?grant_type=pkce`]);
  assert.equal(storage.values.size, 1);
  const [session] = storage.values.values();
  assert.ok(session.includes(refresh));
  for (const secret of [providerToken, verifier, code]) assert.ok(!session.includes(secret));
  const reopened = createCloudPort(repo, connect);
  assert.equal(await reopened.email(), user.email);
  await assert.rejects(reopened.signInWithGoogle(), /Sign out/);
  assert.equal(browserOpens, 1);
  assert.equal(calls.length, 1);
  await reopened.signOut();
  assert.equal(await cloud.email(), null);
  assert.equal(storage.values.size, 0);
  assert.equal(calls[1].pathname, '/auth/v1/logout');
  assert.equal(calls[1].searchParams.get('scope'), 'local');
  assert.equal(calls.length, 2);
  assert.equal(await repo.backup(), before);
});

test('cancel, invalid callbacks and provider failures never leak a response, leave a session or reuse a challenge', async () => {
  const storage = store();
  const project = 'https://test.invalid';
  const challenges = new Set<string>();
  let reply: string | null | Error = null;
  let exchanges = 0;
  const cloud = createSupabaseTransport(project, 'sb_publishable_test', storage, async () => {
    exchanges++;
    return Response.json({ message: 'private expired code' }, { status: 400 });
  }, async input => {
    challenges.add(new URL(input).searchParams.get('code_challenge')!);
    if (reply instanceof Error) throw reply;
    return reply;
  });
  assert.equal(await cloud.signInWithGoogle(), 'cancelled');
  const invalid = [
    new Error('private browser detail'), 'https://example.invalid/?code=private',
    `${googleCallback}/other?code=private`, `${googleCallback}?code=private&code=second`,
    `${googleCallback}?code=private#access_token=token`, `${googleCallback}#access_token=private`,
    `${googleCallback}?error=access_denied&error_description=private`, `${googleCallback}?code=`,
  ];
  for (reply of invalid) {
    await assert.rejects(cloud.signInWithGoogle(), error =>
      error instanceof Error && /Google sign-in/.test(error.message) && !error.message.includes('private'));
    assert.equal(storage.values.size, 0);
  }
  assert.equal(exchanges, 0);
  reply = `${googleCallback}?code=expired`;
  await assert.rejects(cloud.signInWithGoogle(), error =>
    error instanceof Error && /try again/.test(error.message) && !error.message.includes('private'));
  assert.equal(exchanges, 1);
  assert.equal(challenges.size, invalid.length + 2);
  assert.equal(await cloud.email(), null);
  assert.equal(storage.values.size, 0);
  await assert.rejects(requestGoogleCode(project, `${project}/auth/v1/authorize?provider=google&code_challenge_method=plain`,
    async () => assert.fail('An insecure request must not reach the browser')), /Google sign-in/);
});

test('Router drops both live and stale browser responses but preserves unrelated links', () => {
  for (const path of [`${googleCallback}?code=private`, `${googleCallback}#access_token=private`]) {
    assert.equal(redirectSystemPath({ path, initial: false }), '');
    assert.equal(redirectSystemPath({ path, initial: true }), '/');
  }
  const path = 'keyflow://discover';
  assert.equal(redirectSystemPath({ path, initial: false }), path);
});

test('device setup stores and revalidates only a hosted Supabase origin and public key, never overriding build defaults', async t => {
  const env = process.env;
  process.env = { ...env, EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '' };
  t.after(() => { process.env = env; });
  const storage = store();
  const url = 'https://abcdefghijklmnopqrst.supabase.co';
  const key = `sb_publishable_${randomUUID()}`;
  assert.equal(await loadProject(storage), null);
  for (const invalid of [url.replace('https:', 'http:'), `${url}:443`, `${url}.invalid`, `${url}/auth/v1`,
    `${url}#private`, `${url}?query`, url.replace('://', '://me@'), 'https://127.0.0.1', 'https://api.supabase.co']) {
    await assert.rejects(loadProject(storage, { url: invalid, key }), /hosted HTTPS/);
  }
  for (const invalid of ['sb_secret_private', 'service_role', 'eyJhbGc.token.private', 'sb_publishable_']) {
    assert.throws(() => hostedProject({ url, key: invalid }), /publishable/);
  }
  assert.equal(storage.values.size, 0);
  await loadProject(storage, { url: ` ${url}/ `, key });
  assert.deepEqual(await loadProject(storage), { url, key, deviceSetup: true });
  await assert.rejects(loadProject(storage, { url, key }), /Remove/);
  const [name] = storage.values.keys();
  storage.values.set(name, JSON.stringify({ url: 'https://other.invalid', key }));
  await assert.rejects(loadProject(storage), /invalid/);
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://configured.invalid';
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = key;
  assert.deepEqual(await loadProject(storage), { url: 'https://configured.invalid', key, deviceSetup: false });
  await assert.rejects(loadProject(storage, { url, key }), /already/);
  await removeProject(storage);
  assert.equal(storage.values.size, 0);
});
