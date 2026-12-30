import { z } from 'zod';
import { exerciseIndex } from '../academy/attempts';
import { academyExercise, exerciseOptions } from '../academy/content';
import { metricsSchema, sessionSchema, type CloudPort } from '../contracts';
import { ownerSchema, runKeySchema, savedSessionSchema, type Owner, type SavedSession } from './backup';
import type { LocalRepository } from './repository';

const pageSize = 200;
const invalidProgress = 'Invalid cloud progress. Check the server migration and retry.';
const count = z.int().nonnegative();
const rowSchema = z.strictObject({
  user_id: ownerSchema.shape.userId,
  run_key: runKeySchema,
  lesson_id: sessionSchema.shape.songId,
  updated_at: sessionSchema.shape.updatedAt,
  elapsed_ms: sessionSchema.shape.elapsedMs,
  event_index: sessionSchema.shape.index,
  measure: sessionSchema.shape.measure,
  progress: sessionSchema.shape.progress,
  completed: z.boolean(),
  accuracy: metricsSchema.shape.accuracy,
  correct: count, wrong: count, missed: count, extras: count, wrong_octaves: count, early_releases: count,
  left_correct: count, left_attempts: count, right_correct: count, right_attempts: count,
  chords_correct: count, chords_attempts: count, timing_correct: count, timing_attempts: count,
});
const progressFields = rowSchema.keyof().options;
export type ProgressRow = z.infer<typeof rowSchema>;

export interface CloudTransport extends Pick<CloudPort, 'email' | 'signIn' | 'signInWithGoogle' | 'signUp' | 'signOut' | 'forgetSignIn'> {
  authenticatedOwner(): Promise<Owner>;
  push(rows: ProgressRow[]): Promise<void>;
  page(userId: string, after: string | null, limit: number): Promise<unknown[]>;
  clear(userId: string): Promise<void>;
}

// Allowlist each field. New contract fields are local unless reviewed here.
function project(userId: string, { runKey, session: s }: SavedSession): ProgressRow {
  const m = s.metrics;
  return {
    user_id: userId, run_key: runKey, lesson_id: s.songId, updated_at: s.updatedAt,
    elapsed_ms: s.elapsedMs, event_index: s.index, measure: s.measure, progress: s.progress,
    completed: s.completed, accuracy: m.accuracy, correct: m.correct, wrong: m.wrong,
    missed: m.missed, extras: m.extras, wrong_octaves: m.wrongOctaves, early_releases: m.earlyReleases,
    left_correct: m.left.correct, left_attempts: m.left.attempts,
    right_correct: m.right.correct, right_attempts: m.right.attempts,
    chords_correct: m.chords.correct, chords_attempts: m.chords.attempts,
    timing_correct: m.timing.correct, timing_attempts: m.timing.attempts,
  };
}

function summary(row: ProgressRow): SavedSession {
  // The immutable exercise ID prescribes the selection. No device settings travel with the summary.
  const exercise = exerciseIndex.has(row.lesson_id) ? academyExercise(row.lesson_id) : undefined;
  return {
    runKey: row.run_key,
    session: {
      id: `cloud:${row.run_key}`, songId: row.lesson_id, updatedAt: row.updated_at,
      elapsedMs: row.elapsed_ms, index: row.event_index, measure: row.measure,
      progress: row.progress, completed: row.completed,
      ...(exercise && { fullSong: false, selection: { ...exerciseOptions(exercise), startIndex: 0 } }),
      metrics: {
        accuracy: row.accuracy, correct: row.correct, wrong: row.wrong, missed: row.missed,
        extras: row.extras, wrongOctaves: row.wrong_octaves, earlyReleases: row.early_releases,
        left: { correct: row.left_correct, attempts: row.left_attempts },
        right: { correct: row.right_correct, attempts: row.right_attempts },
        chords: { correct: row.chords_correct, attempts: row.chords_attempts },
        timing: { correct: row.timing_correct, attempts: row.timing_attempts },
        mistakes: [], notes: {},
      },
    },
  };
}

async function sync(repo: LocalRepository, remote: CloudTransport) {
  const owner = ownerSchema.parse(await remote.authenticatedOwner());
  const { active, retired } = await repo.prepareSync(owner);
  const local = active.map(saved => project(owner.userId, saved));
  const pending = new Map(local.map(row => [row.run_key, row]));
  for (let i = 0; i < local.length; i += pageSize) {
    await remote.push(local.slice(i, i + pageSize));
  }

  // PostgREST's configured row limit may be smaller than our page size.
  // Use an immutable keyset cursor and continue until an empty page.
  let after: string | null = null;
  for (;;) {
    const result = rowSchema.array().max(pageSize).safeParse(await remote.page(owner.userId, after, pageSize));
    if (!result.success) throw new Error(invalidProgress);
    if (!result.data.length) break;
    const changes: SavedSession[] = [];
    for (const row of result.data) {
      if (row.user_id !== owner.userId || (after && row.run_key <= after)) {
        throw new Error('Cloud progress did not match this account or page. Sync stopped.');
      }
      after = row.run_key;
      // Ignore only an exact historical pair already on this device. Never
      // import an unknown lesson or let an archived ID authorize an upload.
      if (retired.get(row.run_key) === row.lesson_id) continue;
      const sent = pending.get(row.run_key);
      if (sent && row.updated_at < sent.updated_at) {
        throw new Error('The server did not save the latest checkpoint. Retry Sync.');
      }
      pending.delete(row.run_key);
      if (!sent || progressFields.some(key => row[key] !== sent[key])) {
        const saved = savedSessionSchema.safeParse(summary(row));
        if (!saved.success) throw new Error(invalidProgress);
        changes.push(saved.data);
      }
    }
    if (changes.length) await repo.mergeSync(owner, changes);
  }
  if (pending.size) throw new Error('Some uploads were not visible. Check your cloud access and retry Sync.');
}

export function createCloudPort(repo: LocalRepository, connect: () => Promise<CloudTransport>): CloudPort {
  let transport: CloudTransport | undefined;
  function run<T>(action: (remote: CloudTransport) => Promise<T>) {
    return repo.accountOperation(async () => {
      transport ??= await connect();
      return action(transport);
    });
  }
  return {
    email: () => run(remote => remote.email()),
    signIn: (email, password) => run(remote => remote.signIn(email, password)),
    signInWithGoogle: () => run(remote => remote.signInWithGoogle()),
    signUp: (email, password) => run(remote => remote.signUp(email, password)),
    signOut: () => run(remote => remote.signOut()),
    forgetSignIn: () => run(remote => remote.forgetSignIn()),
    sync: () => run(remote => sync(repo, remote)),
    clear: () => run(async remote => {
      const owner = ownerSchema.parse(await remote.authenticatedOwner());
      await repo.checkOwner(owner);
      await remote.clear(owner.userId);
    }),
  };
}
