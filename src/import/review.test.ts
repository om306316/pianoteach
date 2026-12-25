import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import piano from '../../tests/fixtures/expected/grand-staff.json';
import midi from '../../tests/fixtures/expected/midi.json';
import { page1 } from '../../tests/fixtures/expected/pdf.json';
import { page, pdf, printDraft, xml } from '../../tests/music-fixtures';
import { key } from '../../tests/reference-score';
import { createLesson } from '../engine';
import { parseMusicFile, parseOmrPages } from '../music';
import { correctNote, editHistory, editScore, finalizeScore, inverseEdit, measureEdit } from './review';

test('the offline Android page export matches the printed notes and timing after the opening correction', () => {
  const song = parseOmrPages({ id: 'clean', name: 'clean.pdf' }, [{ page: 1, bytes: printDraft }]);
  const track = song.tracks[0];
  const before = track.notes[0];
  assert.equal(before.midiNote, 66);
  const after = correctNote(song, before, { ...before, midiNote: 67, hand: 'right' });
  const draft = editScore(song, { track: track.id, before, after });
  const lesson = createLesson(finalizeScore(draft, song.title, song.tempo, true));
  assert.deepEqual(lesson.events.flatMap(event => event.notes.map(n => [
    n.measure, n.sourcePage, n.startBeat, n.durationBeats, n.midiNote,
  ])), page1.notes.map(([bar, , beat, length, pitch]) => [bar, 1, (bar - 1) * 4 + beat, length, pitch]));
});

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

function overfull(extra = '') {
  const bytes = Buffer.from(`<score-partwise><part id="P">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>3</duration></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration></note>${extra}
    </measure>
    <measure number="2">
      <attributes><key><fifths>1</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time>
        <clef><sign>F</sign><line>4</line></clef></attributes>
      <direction><sound tempo="75" damper-pedal="yes">
        <midi-instrument id="P-I"><midi-channel>1</midi-channel><midi-program>2</midi-program></midi-instrument>
      </sound></direction>
      <note><rest/><duration>1</duration></note>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>3</duration></note>
    </measure>
  </part><part id="Q">
    <measure number="1"><note><pitch><step>A</step><octave>2</octave></pitch><duration>3</duration></note></measure>
    <measure number="2"><note><pitch><step>B</step><octave>2</octave></pitch><duration>2</duration></note></measure>
  </part></score-partwise>`);
  return parseOmrPages(pdf, [{ page: 4, bytes }]);
}

test('fitting an overfull measure is explicit, reversible and moves the entire later score into practice', () => {
  const song = overfull();
  const fit = measureEdit(song, 1);
  assert.throws(() => editScore(song, fit), /barline/);
  assert.throws(() => measureEdit(song, 2), /longer/);
  const before = song.tracks[0].notes[1];
  const noteEdit = { track: 't1', before, after: correctNote(song, before, { ...before, durationBeats: 1.5 }) };
  const changed = editScore(song, noteEdit);
  assert.equal(changed.measures![1].startBeat, 3.5);
  const fitted = editScore(changed, fit);
  assert.deepEqual(fitted.measures?.map(m => [m.startBeat, m.durationBeats, m.meterMismatch]),
    [[0, 3, undefined], [3, 2, undefined]]);
  const [top, bass] = fitted.tracks;
  assert.deepEqual(top.notes.map(n => [n.startBeat, n.durationBeats, n.sourcePage]),
    [[0, 1.5, 4], [1.5, 1.5, 4], [3.5, 1.5, 4]]);
  assert.equal(bass.notes[1].startBeat, 3);
  for (const changes of [fitted.tempoChanges, fitted.timeSignatureChanges, fitted.keyChanges,
    top.rests, top.clefs, top.pedals, top.programChanges]) {
    assert.equal(changes?.at(-1)?.startBeat, 3);
  }
  assert.equal(JSON.parse(editHistory([fit])[0]).timing.importedBeats, 3.5);
  assert.throws(() => editScore(fitted, fit), /changed/);
  const lesson = createLesson(finalizeScore(fitted, 'Repaired', 120, true),
    { fromMeasure: 2, toMeasure: 2, countInBeats: 0 });
  assert.equal(lesson.start(0).current?.startBeat, 3);
  lesson.input(key(47, 0));
  lesson.input(key(47, 100, 'note_off'));
  assert.equal(lesson.tick(399).phase, 'APPROACHING');
  assert.equal(lesson.tick(400).phase, 'WAITING_FOR_INPUT');
  assert.equal(lesson.input(key(55, 400)).phase, 'COMPLETED');
  assert.deepEqual(editScore(editScore(fitted, inverseEdit(fit)), inverseEdit(noteEdit)), song);
});

test('fitting a bar cannot discard a later rest or pedal instruction in the excess time', () => {
  for (const extra of [
    '<note><rest/><duration>1</duration></note>',
    '<direction><offset>-0.5</offset><sound damper-pedal="yes"/></direction>',
  ]) {
    const song = overfull(extra);
    const before = song.tracks[0].notes[1];
    const edited = editScore(song, { track: 't1', before, after: correctNote(song, before, { ...before, durationBeats: 1 }) });
    assert.throws(() => editScore(edited, measureEdit(edited, 1)), /rests or markings/);
  }
});

const fixtures = join(__dirname, '../../tests/fixtures');
const exercise = midi['two-hands.mid'].notes.map(row => [row[2], row[4]]);
const grandStaff = piano.notes.map(row => [Number(row[4]), Number(row[6])]);
const phrase = readFileSync(join(fixtures, 'expected/audio.txt'), 'utf8').split(/\r?\n/)
  .find(line => line.startsWith('phrase.wav'))!.split(/\s+/).slice(4).map(tuple => {
    const [pitch, onset] = tuple.split(':').map(Number);
    return [onset / 1000, pitch];
  });

for (const [file, expected] of [
  ['midi/two-hands.mid', exercise], ['musicxml/grand-staff.musicxml', grandStaff],
  ['musicxml/grand-staff.mxl', grandStaff], ['audio/phrase.wav', phrase],
] as const) {
  test(`${file}: independent attacks complete the imported and finalized Wait lesson`, () => {
    const draft = parseMusicFile({ id: 'piece', name: file, bytes: readFileSync(join(fixtures, file)) });
    if (draft.sourceType === 'audio') assert.throws(() => finalizeScore(draft, draft.title, draft.tempo, false), /Review/);
    const song = finalizeScore(draft, draft.title, draft.tempo, true);
    const lesson = createLesson(song, { mode: 'wait', countInBeats: 0 });
    lesson.start(0);
    for (const beat of [...new Set(expected.map(row => row[0]))].sort((a, b) => a - b)) {
      const at = lesson.millisecondsAt(beat);
      const pitches = expected.filter(row => row[0] === beat).map(row => row[1]).sort((a, b) => a - b);
      assert.deepEqual(lesson.tick(at).current?.notes.map(n => n.midiNote), pitches);
      for (const pitch of pitches) lesson.input(key(pitch, at));
      for (const pitch of pitches) lesson.input(key(pitch, at + 50, 'note_off'));
    }
    const { phase, metrics } = lesson.snapshot();
    assert.equal(phase, 'COMPLETED');
    assert.equal(metrics.correct, expected.length);
    assert.equal(metrics.accuracy, 100);
  });
}
