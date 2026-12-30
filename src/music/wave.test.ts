/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseMusicFile } from './index';

const root = join(__dirname, '../../tests/fixtures');
const wav = (name: string) => readFileSync(join(root, 'audio', name));
const recording = (bytes: Uint8Array) => parseMusicFile({ name: 'recording.WAV', id: 'take', bytes });

test('real PCM bytes recover the scheduled mono notes, silences and holds within two analysis hops', () => {
  const truth = readFileSync(join(root, 'expected/audio.txt'), 'utf8').split(/\r?\n/);
  for (const name of ['phrase.wav', 'repeated-C4.wav', 'D4.wav', 'E4.wav', 'C4-long.wav', 'noisy-A4.wav']) {
    const rows = truth.find(row => row.startsWith(name))!.split(/\s+/).slice(4);
    const song = recording(wav(name));
    assert.equal(song.sourceType, 'audio');
    assert.equal(song.tempo, 60);
    assert.equal(song.metadata.recognition, 'review');
    const notes = song.tracks[0].notes;
    assert.equal(notes.length, rows.length, name);
    rows.forEach((row, i) => {
      const [pitch, onset, duration] = row.split(':').map(Number);
      const n = notes[i];
      assert.equal(n.midiNote, pitch, name);
      assert.ok(Math.abs(n.startBeat * 1000 - onset) <= 40, name);
      assert.ok(Math.abs(n.durationBeats * 1000 - duration) <= 40, name);
      assert.ok(n.confidence !== undefined && n.confidence > 0 && n.confidence <= 1, name);
    });
  }
});

test('stereo downmix reads a right-only melody after a padded ancillary chunk', () => {
  const mono = wav('A4.wav');
  const stereo = Buffer.alloc(54 + 2 * (mono.length - 44));
  mono.copy(stereo, 0, 0, 36);
  stereo.writeUInt32LE(stereo.length - 8, 4);
  stereo.writeUInt16LE(2, 22);
  stereo.writeUInt32LE(64000, 28);
  stereo.writeUInt16LE(4, 32);
  stereo.write('JUNK', 36);
  stereo.writeUInt32LE(1, 40);
  stereo.write('data', 46);
  stereo.writeUInt32LE(stereo.length - 54, 50);
  for (let p = 44, q = 56; p < mono.length; p += 2, q += 4) stereo.writeInt16LE(mono.readInt16LE(p), q);
  assert.deepEqual(recording(stereo).tracks[0].notes.map(n => n.midiNote), [69]);
});

test('silence, noise, invalid sample formats, truncated and overlong recordings are rejected', () => {
  for (const name of ['silence.wav', 'noise.wav']) assert.throws(() => recording(wav(name)), /No stable melody/);
  const data = wav('A4.wav');
  assert.throws(() => recording(data.subarray(0, -1)), /incomplete/);
  for (const [offset, value] of [[20, 3], [22, 4], [24, 4000], [28, 123], [34, 8], [40, 65535]]) {
    const bad = Buffer.from(data);
    bad.writeUInt16LE(value, offset);
    assert.throws(() => recording(bad), /WAV/);
  }
  const long = Buffer.alloc(44 + 31 * 16000 * 2);
  data.copy(long, 0, 0, 44);
  long.writeUInt32LE(long.length - 8, 4);
  long.writeUInt32LE(long.length - 44, 40);
  assert.throws(() => recording(long), /30 seconds/);
});
