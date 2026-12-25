import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Owner } from './backup';
import { checkpoint, database, song } from './fixtures';
import { createCloudPort, type CloudTransport, type ProgressRow } from './sync';
import { openTestRepository } from './testing';

function account(): Owner {
  return { project: 'https://example.invalid', userId: randomUUID() };
}

class FakeCloud implements CloudTransport {
  current: Owner | null = account();
  rows = new Map<string, ProgressRow>();
  failAfterCommit = false;

  async email() { return this.current ? 'learner@example.invalid' : null; }
  async signIn() { this.current = account(); }
  async signUp() { this.current = account(); }
  async signOut() { this.current = null; }
  async forgetSignIn() { this.current = null; }

  async authenticatedOwner() {
    if (!this.current) throw new Error('Sign in first');
    return this.current;
  }

  async push(rows: ProgressRow[]) {
    for (const row of rows) {
      assert.equal(row.user_id, this.current?.userId);
      const stored = this.rows.get(row.run_key);
      if (!stored || stored.updated_at < row.updated_at) this.rows.set(row.run_key, row);
    }
    if (this.failAfterCommit) {
      this.failAfterCommit = false;
      throw new Error('Connection lost after upload');
    }
  }

  async page(userId: string, after: string | null, limit: number): Promise<unknown[]> {
    return [...this.rows.values()]
      .filter(row => row.user_id === userId && (!after || row.run_key > after))
      .sort((a, b) => a.run_key.localeCompare(b.run_key)).slice(0, Math.min(limit, 1));
  }

  async clear(userId: string) {
    for (const row of this.rows.values()) {
      if (row.user_id === userId) this.rows.delete(row.run_key);
    }
  }
}

test('sync is explicit, projects only full curriculum summaries and handles a smaller server page limit', async t => {
  const remote = new FakeCloud();
  const repo = await openTestRepository(database(t), ['lesson']);
  let connects = 0;
  const cloud = createCloudPort(repo, async () => { connects++; return remote; });
  await repo.saveSong(song(), ['private correction']);
  await repo.favorite(song().id, true);
  await repo.saveSession(checkpoint({ id: 'import', songId: song().id }));
  await repo.saveSession(checkpoint({ id: 'partial', fullSong: false }));
  await repo.saveSession(checkpoint({ id: 'old', fullSong: undefined, updatedAt: 95 }));
  await repo.saveSession(checkpoint());
  const before = await repo.load();
  assert.equal(connects, 0);
  await cloud.sync();
  assert.equal(connects, 1);
  assert.deepEqual(await repo.load(), before);
  const sent = [...remote.rows.values()];
  assert.equal(sent.length, 2);
  assert.ok(sent.every(row => row.lesson_id === 'lesson' && row.accuracy === 50));
  assert.doesNotMatch(JSON.stringify(sent), /private|upper|notes|mistakes|selection|observations|my-score|partial|import/);

  const second = await openTestRepository(database(t), ['lesson']);
  const secondCloud = createCloudPort(second, async () => remote);
  await secondCloud.sync();
  const downloaded = await second.load();
  assert.equal(downloaded.sessions.length, 2);
  const [latest] = downloaded.sessions;
  assert.deepEqual(latest.metrics.notes, {});
  assert.deepEqual(latest.metrics.mistakes, []);
  assert.equal(latest.metrics.observations, undefined);
  assert.equal(latest.selection, undefined);
  assert.equal(latest.metrics.right.attempts, 2);
  assert.deepEqual(downloaded.songs, []);
  await secondCloud.sync();
  assert.equal(remote.rows.size, 2);
});

test('retired lesson history survives a library upgrade and portable restore without joining the sync allowlist', async t => {
  const db = database(t);
  const previous = await openTestRepository(db, ['lesson']);
  await previous.saveSong(song());
  await previous.favorite('lesson', true);
  await previous.saveSession(checkpoint());
  const remote = new FakeCloud();
  await createCloudPort(previous, async () => remote).sync();
  const expected = await previous.load();
  const reopened = database(t);
  reopened.deserialize(db.serialize());
  const next = await openTestRepository(reopened, ['current']);
  const backup = await next.backup();

  const target = await openTestRepository(database(t), ['current']);
  await target.restore(backup);
  assert.deepEqual(await target.load(), expected);
  assert.equal(await target.backup(), backup);
  const uploaded: string[] = [];
  const push = remote.push.bind(remote);
  remote.push = async rows => {
    uploaded.push(...rows.map(row => row.lesson_id));
    await push(rows);
  };
  const cloud = createCloudPort(target, async () => remote);
  await target.saveSession(checkpoint({ id: 'fresh', songId: 'current' }));
  await cloud.sync();
  assert.deepEqual(uploaded, ['current']);
  assert.equal((await target.load()).sessions.length, 2);
  const historical = [...remote.rows.values()].find(row => row.lesson_id === 'lesson')!;
  const unknown = randomUUID();
  remote.rows.set(unknown, { ...historical, run_key: unknown });
  await assert.rejects(cloud.sync(), /unknown lesson/);
  assert.equal((await target.load()).sessions.length, 2);
  await target.clear();
  await assert.rejects(target.favorite('lesson', true));
  await target.favorite('current', true);
});

test('retry after a lost response is idempotent; server ties and newer summaries retain rich local details', async t => {
  const remote = new FakeCloud();
  const repo = await openTestRepository(database(t), ['lesson']);
  const cloud = createCloudPort(repo, async () => remote);
  const original = checkpoint();
  await repo.saveSession(original);
  remote.failAfterCommit = true;
  await assert.rejects(cloud.sync(), /Connection lost/);
  await cloud.sync();
  assert.equal(remote.rows.size, 1);
  const [row] = remote.rows.values();
  remote.rows.set(row.run_key, { ...row, progress: 0.6 });
  await cloud.sync();
  assert.deepEqual((await repo.load()).sessions, [{ ...original, progress: 0.6 }]);
  remote.rows.set(row.run_key, { ...row, progress: 1, completed: true, correct: 5, updated_at: 120 });
  await cloud.sync();
  assert.deepEqual((await repo.load()).sessions, [{
    ...original, progress: 1, completed: true, updatedAt: 120, metrics: { ...original.metrics, correct: 5 },
  }]);
  await cloud.clear();
  assert.equal(remote.rows.size, 0);
  assert.equal((await repo.load()).sessions.length, 1);
  await cloud.sync();
  assert.equal(remote.rows.size, 1);
});

test('in-flight sync does not block a checkpoint or allow sign-out to change owners mid-transfer', async t => {
  const repo = await openTestRepository(database(t), ['lesson']);
  const remote = new FakeCloud();
  const cloud = createCloudPort(repo, async () => remote);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const page = remote.page.bind(remote);
  remote.page = async (...args) => {
    started.resolve();
    await release.promise;
    return page(...args);
  };
  await repo.saveSession(checkpoint());
  const sync = cloud.sync();
  await started.promise;
  const signOut = cloud.signOut();
  const newer = checkpoint({ updatedAt: 130, progress: 0.75 });
  await repo.saveSession(newer);
  assert.ok(remote.current);
  release.resolve();
  await Promise.all([sync, signOut]);
  assert.equal(await cloud.email(), null);
  assert.deepEqual((await repo.load()).sessions, [newer]);
  await assert.rejects(cloud.sync(), /Sign in/);
});

test('owner binding survives backup and forbids cross-account sync, deletion or restore until local reset', async t => {
  const repo = await openTestRepository(database(t), ['lesson']);
  const remote = new FakeCloud();
  const cloud = createCloudPort(repo, async () => remote);
  await repo.saveSession(checkpoint());
  await cloud.sync();
  const first = await repo.backup();
  const owner = await remote.authenticatedOwner();
  remote.current = { ...owner, project: 'https://different.invalid' };
  await assert.rejects(cloud.sync(), /different cloud/);
  await cloud.signOut();
  await cloud.signIn('other@example.invalid', randomUUID());
  await assert.rejects(cloud.sync(), /different cloud/);
  await assert.rejects(cloud.clear(), /different cloud/);
  assert.equal(await repo.backup(), first);
  await repo.clear();
  await cloud.sync();
  assert.deepEqual((await repo.load()).sessions, []);
  await assert.rejects(repo.restore(first), /different cloud/);
  await cloud.clear();
  assert.equal(remote.rows.size, 1);
  await repo.clear();
  await repo.restore(first);
  await assert.rejects(cloud.sync(), /different cloud/);
  assert.equal(await repo.backup(), first);
});

test('malformed, foreign, out-of-order and unknown lesson rows never partially apply a page', async t => {
  const repo = await openTestRepository(database(t), ['lesson']);
  const remote = new FakeCloud();
  const cloud = createCloudPort(repo, async () => remote);
  await repo.saveSession(checkpoint());
  await cloud.sync();
  const before = await repo.backup();
  const [row] = remote.rows.values();
  remote.page = async () => [];
  await assert.rejects(cloud.sync(), /not visible/);
  remote.page = async () => [{ ...row, updated_at: 10 }];
  await assert.rejects(cloud.sync(), /latest checkpoint/);
  const first = { ...row, run_key: '10000000-0000-4000-8000-000000000001' };
  const last = { ...row, run_key: '20000000-0000-4000-8000-000000000002' };
  for (const invalid of [
    { ...last, progress: 2 }, { ...last, user_id: randomUUID() }, first, { ...last, lesson_id: 'private' },
    { ...last, left_correct: 2, left_attempts: 1 }, { ...last, completed: true },
    { ...last, event_index: Number.MAX_SAFE_INTEGER }, { ...last, updated_at: Number.MAX_SAFE_INTEGER },
  ]) {
    remote.page = async () => [first, invalid];
    await assert.rejects(cloud.sync(), /cloud/i);
    assert.equal(await repo.backup(), before);
  }
});
