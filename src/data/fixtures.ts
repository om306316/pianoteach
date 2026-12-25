import { DatabaseSync } from 'node:sqlite';
import type { TestContext } from 'node:test';
import type { PracticeSession, Song } from '../contracts';

export function database(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  return db;
}

export function song(): Song {
  return {
    id: 'my-score', title: "A learner's étude", sourceType: 'pdf', tempo: 90, totalMeasures: 2,
    timeSignature: { numerator: 4, denominator: 4 },
    metadata: { sourceFileName: 'private.pdf', recognition: 'reviewed', warnings: ['Check the first note'] },
    tracks: [{ id: 'upper', name: 'Piano', notes: [
      { id: 'n1', measure: 1, startBeat: 0, durationBeats: 1, midiNote: 61, sourcePage: 2 },
      { id: 'n2', measure: 2, startBeat: 4, durationBeats: 1, midiNote: 62 },
    ] }],
  };
}

export function checkpoint(patch: Partial<PracticeSession> = {}): PracticeSession {
  return {
    id: 'private-run-id', songId: 'lesson', updatedAt: 100, elapsedMs: 511.5,
    index: 1, measure: 2, progress: 0.5, completed: false, fullSong: true,
    selection: { mode: 'continuous', tempo: 75, hand: 'both', trackIds: ['upper'], strictHold: true },
    metrics: {
      correct: 1, wrong: 1, extras: 0, wrongOctaves: 0, earlyReleases: 0, accuracy: 50, missed: 0,
      left: { correct: 0, attempts: 0 }, right: { correct: 1, attempts: 2 },
      chords: { correct: 0, attempts: 0 }, timing: { correct: 1, attempts: 1 },
      notes: { '60': { correct: 1, attempts: 2 } },
      mistakes: [{ kind: 'pitch', measure: 1, expected: [60], actual: 61, targetId: 'private-target' }],
      observations: {
        velocityCount: 1, velocitySum: 88, velocityMin: 88, velocityMax: 88, timingSumMs: -11,
        timingAbsoluteMs: 11, holdCount: 1, holdMs: 480, shortfallMs: 0,
      },
    },
    ...patch,
  };
}
