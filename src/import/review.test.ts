import assert from 'node:assert/strict';
import { test } from 'node:test';
import { page, pdf, xml } from '../../tests/music-fixtures';
import { createLesson } from '../engine';
import { parseMusicFile, parseOmrPages } from '../music';
import { correctNote, editHistory, editScore, finalizeScore } from './review';

test('PDF corrections replace the lesson target, keep page provenance and require explicit review', () => {
  const song = parseOmrPages(pdf, [page]);
  const track = song.tracks[0];
  const before = track.notes[0];
  const after = correctNote(song, before, { ...before, midiNote: 54, hand: 'left', durationBeats: 0.5 });
  const edit = { track: track.id, before, after };
  const draft = editScore(song, edit);
  assert.throws(() => finalizeScore(draft, song.title, 75, false), /Review/);
  const reviewed = finalizeScore(draft, '  Evening  ', 75, true);
  assert.equal(reviewed.metadata.recognition, 'reviewed');
  assert.equal(reviewed.title, 'Evening');
  assert.equal(reviewed.tempo, 75);
  const lesson = createLesson(reviewed);
  assert.equal(lesson.millisecondsAt(1), 800);
  assert.deepEqual(lesson.events.map(e => e.notes.map(n => [n.midiNote, n.sourcePage])), [[[54, 5]], [[69, 5]]]);
  assert.equal(lesson.events[0].notes[0].hand, 'left');
  assert.equal(lesson.events[0].notes[0].spelling, undefined);
  assert.equal(JSON.parse(editHistory([edit])[0]).before.midiNote, 66);
  assert.deepEqual(editScore(draft, { track: track.id, before: after, after: before }), song);
  assert.equal(before.midiNote, 66);
});

test('inserting a note across a bar line updates the chord and undo restores the original score', () => {
  const song = parseMusicFile({ id: 'study', name: 'study.xml', bytes: xml });
  const { id, notes } = song.tracks[0];
  const added = correctNote(song, notes[0], { ...notes[0], startBeat: 4, midiNote: 48 }, 'new');
  assert.equal(added.measure, 2);
  const draft = editScore(song, { track: id, after: added });
  const lesson = createLesson(finalizeScore(draft, 'Study', song.tempo, false));
  assert.deepEqual(lesson.events[4].notes.map(n => n.midiNote), [48, 60, 64, 67]);
  assert.deepEqual(editScore(draft, { track: id, before: added }), song);
  assert.throws(() => correctNote(song, notes[0], { ...notes[0], startBeat: 7.5 }), /within the score/);
  assert.throws(() => correctNote(song, notes[0], { ...notes[0], durationBeats: 0 }), /positive duration/);
  assert.throws(() => correctNote(song, notes[0], { ...notes[0], midiNote: 128 }), /MIDI/);
});

test('a destructive edit can never leave a persisted lesson without notes', () => {
  const song = parseOmrPages(pdf, [page]);
  const { id, notes } = song.tracks[0];
  const remaining = editScore(song, { track: id, before: notes[0] });
  assert.throws(() => editScore(remaining, { track: id, before: notes[1] }), /one playable note/);
  assert.throws(() => finalizeScore(remaining, ' ', 60, true), /title/);
});
