/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import grandStaff from '../../tests/fixtures/expected/grand-staff.json';
import midi from '../../tests/fixtures/expected/midi.json';
import { createLesson } from '../engine';
import { parseMusicFile, parseOmrPages } from './index';

const fixture = (...path: string[]) => readFileSync(join(__dirname, '../../tests/fixtures', ...path));
const parse = (name: string, bytes: Uint8Array) => parseMusicFile({ id: 'picked', name, bytes });
const pdf = { id: 'printed', name: 'scan.pdf' };

for (const name of ['validation.mid', 'two-hands.mid'] as const) {
  test(`${name}: binary attacks, key releases, velocities, conductor maps and measures`, () => {
    const song = parse(name, fixture('midi', name));
    const truth = midi[name];
    assert.equal(song.title, truth.title);
    assert.equal(song.tempo, 100);
    assert.deepEqual(song.timeSignature, { numerator: 4, denominator: 4 });
    assert.deepEqual(song.tempoChanges?.map(t => [t.startBeat, t.tempo]), truth.tempos);
    assert.deepEqual(song.timeSignatureChanges?.map(t => [t.startBeat, t.numerator, t.denominator]), truth.meters);
    assert.deepEqual(song.tracks.flatMap((track, i) => track.notes.map(n =>
      [i + 1, n.measure, n.startBeat, n.durationBeats, n.midiNote, n.channel, n.velocity])), truth.notes);
    if (name === 'two-hands.mid') {
      assert.deepEqual(song.tracks.map(t => t.hand), ['right', 'left']);
      assert.deepEqual(song.tracks[0].programChanges?.map(p => [p.startBeat, p.program]), [[0, 0], [5, 1]]);
      assert.deepEqual(song.tracks[1].pedals?.map(p => [p.startBeat, p.down]), [[0, true], [4, false]]);
      assert.deepEqual(song.keyChanges?.map(k => k.keySignature), ['C major', 'D minor']);
      assert.deepEqual(song.measures?.map(m => m.durationBeats), [4, 3]);
    }
  });
}

function smf(events: number[]) {
  return Uint8Array.of(77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
    77, 84, 114, 107, 0, 0, 0, events.length, ...events);
}

test('overlapping identical MIDI notes pair FIFO within each channel; no fabricated releases', () => {
  const song = parse('take.MIDI', smf([
    0, 0x90, 30, 70, 24, 30, 80, 0, 0x91, 30, 90,
    24, 30, 0, 48, 0x80, 30, 0, 48, 30, 0,
    0, 0x80, 71, 0, 0, 0x90, 65, 64, 0, 0xff, 0x2f, 0,
  ]));
  assert.equal(song.tempo, 120);
  assert.equal(song.tracks[0].hand, undefined);
  assert.deepEqual(song.tracks[0].notes.map(n => [n.midiNote, n.channel, n.velocity, n.startBeat, n.durationBeats]),
    [[30, 0, 70, 0, 1], [30, 1, 90, 0.25, 0.25], [30, 0, 80, 0.25, 1.25]]);
  assert.match(song.metadata.warnings!.join(' '), /without a matching press.*without a matching release/);
});

test('invalid MIDI chunks, unsupported timing and incomplete attacks do not become a sample song', () => {
  const valid = fixture('midi', 'validation.mid');
  for (const [offset, value, message] of [[9, 2, /format/], [12, 128, /SMPTE/]] as const) {
    const bytes = Uint8Array.from(valid);
    bytes[offset] = value;
    assert.throws(() => parse('validation.mid', bytes), message);
  }
  assert.throws(() => parse('validation.mid', valid.subarray(0, -1)), /Truncated/);
  assert.throws(() => parse('bad.mid', smf([0, 50, 80])), /running status/);
  assert.throws(() => parse('bad.mid', smf([128, 128, 128, 128, 0])), /variable-length/);
  assert.throws(() => parse('bad.mid', smf([0, 0x90, 60, 75])), /end marker/);
  assert.throws(() => parse('bad.mid', smf([0, 0x90, 60, 75, 24, 0xff, 0x2f, 0])), /No playable/);
  assert.throws(() => parse('bad.mid', smf([0, 0xff, 0x2f, 1, 0])), /end-of-track/);
});

for (const name of ['grand-staff.musicxml', 'grand-staff.mxl']) {
  test(`${name}: both staves, written accidentals, ties, chords, dots, rests and tempo units`, () => {
    const song = parse(name, fixture('musicxml', name));
    assert.equal(song.title, 'Glass & Rain');
    assert.equal(song.composer, 'KeyFlow');
    assert.equal(song.keySignature, 'G major');
    assert.equal(song.totalMeasures, 2);
    assert.deepEqual(song.tempoChanges?.map(t => [t.startBeat, t.tempo]), grandStaff.tempos);
    const [piano] = song.tracks;
    assert.deepEqual([piano.hand, piano.instrument, piano.channel, piano.program], ['both', 'Grand piano', 0, 0]);
    assert.deepEqual(piano.notes.map(n =>
      [n.measure, n.staff, n.voice, n.hand, n.startBeat, n.durationBeats, n.midiNote, n.spelling]), grandStaff.notes);
    assert.deepEqual(piano.rests?.map(r => [r.measure, r.staff, r.startBeat, r.durationBeats]), grandStaff.rests);
    assert.deepEqual(piano.clefs?.map(c => [c.staff, c.sign, c.line]), [[1, 'G', 2], [2, 'F', 4]]);
    assert.deepEqual(piano.pedals?.map(p => [p.startBeat, p.down]), [[0, true], [4, false]]);
    assert.deepEqual(piano.notes.map(n => n.accidental).filter(Boolean), ['sharp', 'natural', 'flat']);
    assert.equal(piano.notes[3].tied, true);
    const first = piano.notes[0];
    assert.deepEqual([first.dots, first.dynamics, first.velocity, first.articulation, first.fingering],
      [1, 'mf', 72, 'accent', 2]);
  });
}

const note = (step: string, duration: number, extra = '') =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration>${extra}</note>`;
const partwise = (...bars: string[]) => strToU8(`<score-partwise><part id="P">${
  bars.map((bar, i) => `<measure number="${i + 1}">${bar}</measure>`).join('')
}</part></score-partwise>`);

test('timewise part-local divisions, transposition, tuplet notation, offsets and pickup alignment', () => {
  const bytes = strToU8(`<score-timewise>
    <measure number="0" implicit="yes">
      <part id="a"><attributes><divisions>3</divisions><transpose><chromatic>-2</chromatic></transpose></attributes>
        ${note('E', 1, '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>')}
        <forward><duration>2</duration></forward></part>
      <part id="b"><attributes><divisions>4</divisions></attributes>${note('G', 4)}</part>
    </measure>
    <measure number="1">
      <part id="a"><direction><offset>3</offset><sound tempo="72"/></direction>${note('A', 12)}</part>
      <part id="b">${note('C', 16)}</part>
    </measure></score-timewise>`);
  const song = parse('pickup.xml', bytes);
  assert.equal(song.pickupBeats, 1);
  assert.deepEqual(song.measures?.map(m => [m.label, m.startBeat]), [['0', 0], ['1', 1]]);
  assert.deepEqual(song.tempoChanges, [{ startBeat: 2, tempo: 72 }]);
  assert.deepEqual(song.tracks[0].notes[0].tuplet, { actual: 3, normal: 2 });
  assert.deepEqual(song.tracks.flatMap(t => t.notes.map(n => [n.midiNote, n.startBeat, n.durationBeats])),
    [[62, 0, 1 / 3], [67, 1, 4], [67, 0, 1], [60, 1, 4]]);
});

test('triplets and another voice reach a single practice chord without merging a later attack', () => {
  const song = parse('duet.xml', partwise(`
    <attributes><divisions>3</divisions></attributes>
    ${note('D', 1, '<voice>1</voice>').repeat(6)}
    <direction><sound tempo="96"/></direction>${note('E', 6, '<voice>1</voice>')}
    <backup><duration>12</duration></backup>
    ${note('F', 6, '<voice>2</voice>')}
    <attributes><divisions>480</divisions></attributes>
    ${note('G', 1, '<voice>2</voice>')}${note('A', 959, '<voice>2</voice>')}`));
  assert.deepEqual(song.tempoChanges, [{ startBeat: 2, tempo: 96 }]);
  const lesson = createLesson(song);
  assert.deepEqual(lesson.events.slice(6).map(e => [e.startBeat, e.notes.map(n => n.midiNote)]),
    [[2, [64, 67]], [961 / 480, [69]]]);
});

test('numbered endings expand once with restored tempo and new measure ordinals', () => {
  const song = parse('repeat.xml', partwise(
    `<barline location="left"><repeat direction="forward"/></barline><sound tempo="90"/>${note('C', 4)}`,
    `<barline location="left"><ending type="start" number="1"/></barline><sound tempo="70"/>${note('D', 4)}
      <barline location="right"><ending type="stop" number="1"/><repeat direction="backward"/></barline>`,
    `<barline location="left"><ending type="start" number="2"/></barline>${note('E', 4)}
      <barline location="right"><ending type="stop" number="2"/></barline>`,
  ));
  assert.deepEqual(song.measures?.map(m => m.label), ['1', '2', '1', '3']);
  assert.deepEqual(song.tracks[0].notes.map(n => [n.midiNote, n.measure, n.startBeat]),
    [[60, 1, 0], [62, 2, 4], [60, 3, 8], [64, 4, 12]]);
  assert.deepEqual(song.tempoChanges?.map(t => [t.startBeat, t.tempo]), [[0, 90], [4, 70], [8, 90]]);
});

test('stored MXL reads only the declared score, validates CRC and rejects absent or invalid containers', () => {
  const container = strToU8('<container><rootfiles><rootfile full-path="actual.xml"/></rootfiles></container>');
  const score = partwise(note('B', 4));
  const contents = { 'ignored.xml': partwise(note('C', 4)), 'META-INF/container.xml': container, 'actual.xml': score };
  const archive = zipSync(contents, { level: 0 });
  assert.equal(parse('music.mxl', archive).tracks[0].notes[0].midiNote, 71);
  const offset = Buffer.from(archive).indexOf(score);
  assert.ok(offset > 0);
  archive[offset] ^= 1;
  assert.throws(() => parse('music.mxl', archive), /Damaged/);
  assert.throws(() => parse('music.mxl', zipSync({ 'actual.xml': score })), /missing/);
  assert.throws(() => parse('music.mxl', zipSync({ ...contents, '../other.xml': score })), /archive/);
  assert.throws(() => parse('music.mxl', zipSync({ ...contents, 'META-INF/container.xml': strToU8('<container/>') })), /root score/);
});

test('bad syntax, incomplete parts, invalid note data and non-score files fail closed', () => {
  for (const bytes of [
    strToU8('<opus/>'), strToU8('<score-partwise></wrong>'),
    strToU8('<!DOCTYPE score-partwise [<!ENTITY test "text">]><score-partwise/>'),
    strToU8('<score-timewise><measure><part id="a"/></measure><measure><part id="b"/></measure></score-timewise>'),
    partwise('<note><rest/><duration>4</duration></note>'), partwise(note('Z', 4)), partwise(note('D', -2)),
    partwise(`<backup><duration>1</duration></backup>${note('D', 4)}`),
    partwise(`<note><chord/><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note>`),
  ]) assert.throws(() => parse('corrupt.xml', bytes), Error);
  assert.throws(() => parse('blank.mid', new Uint8Array()), /empty/);
  assert.throws(() => parse('large.xml', new Uint8Array(8 * 1024 * 1024 + 1)), /8 MiB/);
  assert.throws(() => parse('song.mp3', strToU8('audio')), /PCM WAV/);
  assert.throws(() => parse('scan.pdf', fixture('pdf', 'clean.pdf')), /Select PDF pages/);
});

test('OMR keeps page provenance and review state across XML and MXL, without synthetic confidence', () => {
  const pages = ['grand-staff.musicxml', 'grand-staff.mxl'].map((name, i) =>
    ({ page: i + 2, bytes: fixture('musicxml', name) }));
  const song = parseOmrPages(pdf, pages);
  assert.equal(song.metadata.recognition, 'review');
  assert.equal(song.sourceType, 'pdf');
  assert.equal(song.totalMeasures, 4);
  const notes = song.tracks[0].notes;
  assert.ok(notes.every(n => n.sourcePage === (n.measure <= 2 ? 2 : 3) && !n.region && n.confidence === undefined));
  assert.equal(notes[8].startBeat, 8);
  const desktop = strToU8(fixture('musicxml', 'grand-staff.musicxml').toString()
    .replace('</identification>', '<encoding><software>Audiveris 5.11.0</software></encoding></identification>'));
  const exported = parse('book.musicxml', desktop);
  assert.equal(exported.metadata.recognition, 'review');
  assert.equal(exported.tracks[0].notes[0].sourcePage, undefined);
});

test('only a PDF pairing interprets valid, bounded notehead scores and page-relative locations', () => {
  const mark = (value: string) => `<other-notation type="single">keyflow-head-v1 ${value}</other-notation>`;
  const bytes = (marks: string) => partwise(note('C', 1, `<notations>${marks}</notations>`), note('A', 4));
  const read = (marks: string) => parseOmrPages(pdf, [{ page: 4, bytes: bytes(marks) }]).tracks[0].notes;
  const valid = mark('0.716 0.18 0.37 0.02 0.04');
  const [first, second] = read(valid);
  assert.deepEqual(first.region, { page: 4, x: 0.18, y: 0.37, width: 0.02, height: 0.04 });
  assert.equal(first.confidence, 0.716);
  assert.equal(second.region, undefined);
  assert.equal(parse('standalone.xml', bytes(valid)).tracks[0].notes[0].confidence, undefined);
  for (const bad of [valid + valid, mark('0.5'), mark('1.2 0 0 1 1'), mark('0.5 0.9 0 0.2 1'), mark('0.5 NaN 0 1 1')]) {
    assert.throws(() => read(bad), /notehead|invalid events/);
  }
});

test('review identifies off-meter bars before padding, not pickups, and never shortens the music', () => {
  const meter = '<attributes><time><beats>3</beats><beat-type>8</beat-type></time></attributes>';
  const bytes = partwise(meter + note('C', 0.5), note('D', 1), note('E', 1.625), note('G', 1.5));
  const song = parseOmrPages(pdf, [{ page: 2, bytes }]);
  assert.deepEqual(song.measures?.map(m => m.meterMismatch), [
    undefined, { importedBeats: 1, expectedBeats: 1.5 }, { importedBeats: 1.625, expectedBeats: 1.5 }, undefined,
  ]);
  assert.deepEqual(song.measures?.map(m => m.durationBeats), [0.5, 1.5, 1.625, 1.5]);
  assert.deepEqual(song.tracks[0].notes.map(n => n.startBeat), [0, 0.5, 2, 3.625]);
});

test('ties join adjacent recognized pages but never span skipped pages', () => {
  const first = { page: 1, bytes: partwise(note('G', 4, '<tie type="start"/>')) };
  const last = { page: 2, bytes: partwise(note('G', 2, '<tie type="stop"/>')) };
  const joined = parseOmrPages(pdf, [first, last]);
  assert.deepEqual(joined.tracks[0].notes.map(n => [n.sourcePage, n.durationBeats]), [[1, 6]]);
  const skipped = parseOmrPages(pdf, [first, { ...last, page: 3 }]);
  assert.deepEqual(skipped.tracks[0].notes.map(n => [n.sourcePage, n.durationBeats]), [[1, 4], [3, 2]]);
  assert.match(skipped.metadata.warnings!.join(' '), /skipped pages/i);
});

test('page validation rejects invalid selections, raw PDF, inconsistent parts and empty results atomically', () => {
  const first = { page: 2, bytes: partwise(note('G', 4)) };
  assert.throws(() => parseOmrPages(pdf, []), /one to eight/);
  assert.throws(() => parseOmrPages(pdf, Array(9).fill(first)), /one to eight/);
  for (const page of [0, 1, 2, 2.5]) {
    assert.throws(() => parseOmrPages(pdf, [first, { ...first, page }]), /ascending/);
  }
  const add = (bytes: Uint8Array) => parseOmrPages(pdf, [first, { page: 3, bytes }]);
  assert.throws(() => add(fixture('pdf', 'low-res.pdf')), /Page 3/);
  assert.throws(() => add(fixture('musicxml', 'grand-staff.mxl')), /different parts/);
  assert.throws(() => add(partwise('<note><rest measure="yes"/></note>')), /page 3/);
});
