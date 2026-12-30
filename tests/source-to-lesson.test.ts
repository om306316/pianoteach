import assert from 'node:assert/strict';
import { test } from 'node:test';
import { songSchema, type Lesson } from '../src/contracts';
import { createLesson } from '../src/engine';
import { parseMusicFile, parseOmrPages } from '../src/music';
import { midi, mxl, page, pdf, xml } from './music-fixtures';
import { attacks, key } from './reference-score';

for (const [name, bytes, sourceType] of [
  ['study.mid', midi, 'midi'], ['study.musicxml', xml, 'musicxml'], ['study.mxl', mxl, 'musicxml'],
] as const) {
  test(`${name} produces the annotated attacks and playable durations, not a sample`, () => {
    const song = songSchema.parse(parseMusicFile({ id: 'picked', name, bytes }));
    assert.equal(song.id, 'picked');
    assert.equal(song.sourceType, sourceType);
    assert.equal(song.tempo, 60);
    const lesson: Lesson = createLesson(song, { mode: 'wait', countInBeats: 0 });
    assert.equal(lesson.events.length, attacks.length);
    lesson.start(1000);
    for (const [index, { startBeat, measure, durationBeats, pitches }] of attacks.entries()) {
      const at = 1000 + startBeat * 1000;
      const gate = lesson.tick(at);
      assert.equal(gate.index, index);
      assert.equal(gate.current?.startBeat, startBeat);
      assert.equal(gate.measure, measure);
      assert.deepEqual(gate.current?.notes.map(n => [n.midiNote, n.durationBeats]),
        pitches.map(pitch => [pitch, durationBeats]));
      for (const pitch of pitches) lesson.input(key(pitch, at));
      for (const pitch of pitches) lesson.input(key(pitch, at + 100, 'note_off'));
    }
    const end = lesson.snapshot();
    assert.equal(end.phase, 'COMPLETED');
    assert.equal(end.metrics.correct, 8);
    assert.equal(end.metrics.accuracy, 100);
  });
}

test('synthetic recognized XML preserves page 5, F#4 and a rest through review into practice', () => {
  const draft = songSchema.parse(parseOmrPages(pdf, [page]));
  assert.equal(draft.sourceType, 'pdf');
  assert.equal(draft.metadata.recognition, 'review');
  const notes = draft.tracks.flatMap(track => track.notes);
  assert.deepEqual(notes.map(n => [n.midiNote, n.startBeat, n.durationBeats, n.sourcePage]),
    [[66, 0, 1, 5], [69, 2, 2, 5]]);
  assert.ok(notes.every(n => n.confidence === undefined && n.region === undefined));

  // Simulate accepting the verified transcription, not running OMR or testing the review UI.
  const reviewed = songSchema.parse({ ...draft, metadata: { ...draft.metadata, recognition: 'reviewed' } });
  const lesson: Lesson = createLesson(reviewed, { mode: 'wait', countInBeats: 0 });
  lesson.start(1000);
  assert.equal(lesson.input(key(65, 1000)).index, 0, 'F natural is not F sharp');
  lesson.input(key(65, 1050, 'note_off'));
  const next = lesson.input(key(66, 1100));
  assert.equal(next.current?.startBeat, 2);
  lesson.input(key(66, 1200, 'note_off'));
  assert.ok(lesson.tick(3099).beat < 2);
  assert.equal(lesson.input(key(69, 3100)).phase, 'COMPLETED');
});

test('bad files and a failed second recognition page never produce a partial or fallback lesson', () => {
  const invalid = new TextEncoder().encode('<score-partwise/>');
  assert.throws(() => parseMusicFile({ id: 'bad', name: 'short.mid', bytes: midi.slice(0, 30) }), Error);
  assert.throws(() => parseMusicFile({ id: 'bad', name: 'empty.xml', bytes: invalid }), Error);
  assert.throws(() => parseOmrPages(pdf, [page, { page: 6, bytes: invalid }]), Error);
});
