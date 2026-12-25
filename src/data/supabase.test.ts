import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { checkpoint, database } from './fixtures';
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
