import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frequencyToMidi, noteName, songSchema } from '../src/contracts';
import { referenceScore } from './reference-score';

test('reference frequencies, MIDI pitches and displayed octaves agree', () => {
  for (const [hz, pitch, label] of [
    [8.176, 0, 'C-1'], [261.626, 60, 'C4'], [277.183, 61, 'C#4'],
    [293.665, 62, 'D4'], [329.628, 64, 'E4'], [391.995, 67, 'G4'],
    [440, 69, 'A4'], [12543.854, 127, 'G9'],
  ] as const) {
    assert.equal(frequencyToMidi(hz), pitch);
    assert.equal(noteName(pitch), label);
  }
  for (const hz of [0, -440, NaN, Infinity]) assert.throws(() => frequencyToMidi(hz), RangeError);
  for (const pitch of [-1, 60.5, 128]) assert.throws(() => noteName(pitch), RangeError);
});

test('a score cannot introduce an ambiguous target or point outside its music or source page', () => {
  const song = referenceScore();
  const [track] = song.tracks;
  const [first] = track.notes;
  const region = { page: 3, x: 0.2, y: 0.4, width: 0.3, height: 0.1 };
  const pageNote = { ...first, sourcePage: 3, region };
  const valid = songSchema.parse({ ...song, tracks: [{ ...track, notes: [pageNote] }] });
  assert.equal(valid.tracks[0].notes[0].sourcePage, 3);
  for (const bad of [
    { measure: 0 }, { measure: 3 }, { startBeat: -1 }, { durationBeats: 0 },
    { midiNote: 128 }, { sourcePage: 0 }, { sourcePage: 4 }, { region: { ...region, x: 0.9 } },
  ]) {
    const candidate = { ...song, tracks: [{ ...track, notes: [{ ...pageNote, ...bad }] }] };
    assert.equal(songSchema.safeParse(candidate).success, false, JSON.stringify(bad));
  }
  const duplicate = { ...track, id: 'second', notes: [{ ...first, midiNote: 48 }] };
  assert.equal(songSchema.safeParse({ ...song, tracks: [track, duplicate] }).success, false);
  assert.equal(songSchema.safeParse({ ...song, tracks: [{ ...track, notes: [] }] }).success, false);
});
