/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';

import { noteName, preferencesSchema, type PianoNoteEvent } from '../contracts';
import { recommend } from '../engine';
import { evaluate, type Trial } from './assessment';
import { appendLevel, delaySummary, emptyTrace, estimateOffset, levelHistorySize, observe } from './inputModel';

function note(pitch: number, timestampMs: number, down = true, channel = 0): PianoNoteEvent {
  return {
    id: String(timestampMs), midiNote: pitch, timestampMs, source: 'midi', noteName: noteName(pitch),
    eventType: down ? 'note_on' : 'note_off', velocity: down ? 94 : 0, channel, confidence: 1,
  };
}

test('rhythm requires four separate, evenly spaced attacks; repeats while held never advance', () => {
  let trial: Trial = { step: 0, held: [] };
  for (const t of [10, 760, 1510]) {
    trial = evaluate('rhythm', trial, note(60, t));
    trial = evaluate('rhythm', trial, note(60, t + 20));
    trial = evaluate('rhythm', trial, note(60, t + 100, false));
  }
  assert.equal(trial.step, 3);
  assert.equal(evaluate('rhythm', trial, note(60, 2260)).outcome, 'pass');
  assert.equal(evaluate('rhythm', trial, note(60, 2600)).outcome, 'retry');
});

test('chord check requires three held members, ignores release credit and rejects microphone', () => {
  const empty = { step: 0, held: [] };
  const partial = evaluate('chords', evaluate('chords', empty, note(67, 0)), note(60, 20));
  assert.equal(evaluate('chords', partial, note(64, 80)).outcome, 'pass');
  const released = evaluate('chords', partial, note(67, 40, false));
  assert.equal(evaluate('chords', released, note(64, 90)).outcome, undefined);
  assert.equal(evaluate('chords', partial, { ...note(64, 90), source: 'microphone' }).outcome, 'retry');
});

test('playing the note check in order changes beginner placement without producing a practice run', () => {
  const prefs = preferencesSchema.parse({});
  const first = recommend(prefs, []);
  const trial = evaluate('notes', evaluate('notes', { held: [], step: 0 }, note(60, 0)), note(64, 400));
  const next = recommend({ ...prefs, assessment: trial.outcome === 'pass' ? ['notes'] : [] }, []);
  assert.notEqual(next.id, first.id);
});

test('diagnostics distinguish channels, sustain pedal, physical releases and bounded event delivery ages', () => {
  const trace = emptyTrace();
  observe(trace, note(60, 2), 9);
  observe(trace, note(60, 3, true, 1), 6);
  observe(trace, note(64, 5), 14);
  observe(trace, { id: 'p', source: 'midi', eventType: 'pedal', channel: 0, down: true, timestampMs: 6 }, 8);
  observe(trace, note(60, 8, false), 10);
  assert.equal(trace.peak, 2);
  assert.deepEqual([...trace.keys.values()], [60, 64]);
  assert.equal(trace.pedals.has(0), true);
  assert.deepEqual(delaySummary(trace.ages), { median: 7, p95: 9 });
  for (let i = 0; i < 70; i++) observe(trace, note(61, i + 100), i + 110);
  assert.equal(trace.ages.length, 64);
  assert.deepEqual(delaySummary(trace.ages), { median: 10, p95: 10 });
});

test('the last detected pitch survives pedal events and zero-velocity releases without claiming a held note', () => {
  const trace = emptyTrace();
  const attack = note(61, 1);
  observe(trace, attack);
  observe(trace, { ...note(61, 2), velocity: 0 });
  observe(trace, { id: 'p', source: 'midi', eventType: 'pedal', channel: 0, down: true, timestampMs: 3 });
  assert.equal(trace.lastNote, attack);
  assert.equal(trace.keys.size, 0);
  assert.equal(trace.ages.length, 0);
});

test('level history follows recent microphone levels, never the old peak or missing frames', () => {
  const sample = { state: 'signal', sampleRate: 16000, peakDb: -3, attacks: 1 } as const;
  let levels = appendLevel([], { ...sample, levelDb: -48 });
  levels = appendLevel(levels, { ...sample, levelDb: -96 });
  assert.deepEqual(levels, [0.5, 0]);
  for (let i = 0; i < levelHistorySize; i++) levels = appendLevel(levels, { ...sample, levelDb: -24 });
  assert.equal(levels.length, levelHistorySize);
  assert.ok(levels.every(value => value === 0.75));
  assert.deepEqual(appendLevel(levels, sample), []);
  assert.deepEqual(appendLevel(levels, { ...sample, state: 'stalled', levelDb: -12 }), []);
  assert.deepEqual(appendLevel(levels, { ...sample, state: 'waiting' }), []);
});

test('calibration uses actual pulse times and ignores count-in, missed and duplicate taps', () => {
  const pulses = [0, 800, 1610, 2410, 3210, 4010, 4810, 5610];
  assert.equal(estimateOffset(pulses, [5, 805, 1640, 2430, 3250, 4020, 4815, 4817]), 25);
  assert.equal(estimateOffset(pulses, [5, 805, 1640, 2430, 3250, 4815, 4817]), null);
  assert.equal(estimateOffset(pulses, [1590, 2390, 3190, 3990]), -20);
});
