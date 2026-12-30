import assert from 'node:assert/strict';
import { test } from 'node:test';
import { midi } from '../../tests/music-fixtures';
import type { Song } from '../contracts/music';
import { createLesson } from '../engine';
import { sustainedReleases } from '../engine/timeline';
import { sha256Hex } from '../repertoire/bytes';
import { parseMusicFile } from '.';
import { projectMidi, readMidi } from './midi';
import { DEFAULT_VELOCITY, DERIVED_MIDI_NOTICE, performanceFromScore } from './scoreMidi';

const n = (step: string, octave: number, duration: number, extra = '', alter = 0) =>
  `<note><pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>` +
  `<duration>${duration}</duration>${extra}</note>`;
const rest = (duration: number, extra = '') => `<note><rest/><duration>${duration}</duration>${extra}</note>`;
const at = (voice: number, staff: number) => `<voice>${voice}</voice><staff>${staff}</staff>`;
const pedal = (type: string) => `<direction><direction-type><pedal type="${type}"/></direction-type><staff>2</staff></direction>`;
const tempo = (bpm: number) => `<direction><direction-type><words>Tempo</words></direction-type><sound tempo="${bpm}"/></direction>`;
const triplet = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
const score = (parts: string, program = '') => parseMusicFile({
  id: 'score', name: 'score.musicxml', bytes: new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
    <score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name>${program}</score-part></part-list>
    <part id="P1">${parts}</part></score-partwise>`),
});

// Pickup, repeat, triplets, a tie, a same-start unison in two voices, exact and inexact MIDI
// tempos, a pedal change exactly at a release, meter and key changes, a program and dynamics.
const printed = score(`
  <measure number="0" implicit="yes">
    <attributes><divisions>6</divisions><key><fifths>1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time>
      <staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
    ${tempo(75)}<direction><direction-type><dynamics><mf/></dynamics></direction-type><sound dynamics="80"/></direction>
    ${n('D', 4, 6, at(1, 1))}<backup><duration>6</duration></backup>${rest(6, at(5, 2))}
  </measure>
  <measure number="1">
    <barline location="left"><repeat direction="forward"/></barline>${pedal('start')}
    ${n('A', 4, 2, at(1, 1) + triplet)}${n('B', 4, 2, at(1, 1) + triplet)}${n('C', 5, 2, at(1, 1) + triplet)}
    ${n('G', 4, 12, at(1, 1) + '<tie type="start"/>')}<backup><duration>18</duration></backup>
    ${rest(6, at(2, 1))}${n('G', 4, 6, at(2, 1))}${rest(6, at(2, 1))}<backup><duration>18</duration></backup>
    ${n('G', 2, 18, at(5, 2))}
  </measure>
  <measure number="2">
    ${tempo(90.5)}${pedal('change')}
    ${n('G', 4, 6, at(1, 1) + '<tie type="stop"/>')}${n('F', 4, 6, at(1, 1), 1)}${n('E', 4, 6, at(1, 1))}
    <backup><duration>18</duration></backup>${n('D', 3, 18, at(5, 2))}
    <barline location="right"><repeat direction="backward"/></barline>
  </measure>
  <measure number="3">
    <attributes><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time></attributes>${pedal('stop')}
    ${n('C', 5, 12, at(1, 1))}<backup><duration>12</duration></backup>${n('C', 3, 12, at(5, 2))}
  </measure>`,
'<midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>5</midi-program></midi-instrument>');

const notesOf = (song: Song) => song.tracks.flatMap(t => t.notes);
// The re-read performance is tick-exact (tick / PPQ), so triplet beats can differ from the
// score's accumulated floats in the last bit. Compare them as ticks.
const ticks = (beat: number) => Math.round(beat * 480);
// Hands are compared where the score writes them. For unmarked parts the engine's hand
// fallback is a practice policy (see docs/MIDI_NOTATION.md), not part of the performance.
const events = (song: Song, hands = true) => JSON.stringify(createLesson(song, { mode: 'wait', hand: 'both' }).events
  .map(e => [ticks(e.startBeat), e.notes.map(x => [x.id, x.midiNote, ticks(x.durationBeats), x.staff, hands && x.hand])]));
const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

test('a printed score becomes a traceable MIDI file whose re-read performance keeps every written detail', () => {
  const unison = notesOf(printed).filter(x => x.midiNote === 67 && x.startBeat === 2);
  assert.deepEqual(unison.map(x => [x.voice, x.durationBeats]), [['1', 3], ['2', 1]]);
  assert.equal(printed.pickupBeats, 1);

  const { bytes, song, report } = performanceFromScore(printed);
  assert.equal(text(bytes.subarray(0, 4)), 'MThd');
  assert.ok(text(bytes).includes(DERIVED_MIDI_NOTICE));
  assert.equal(song.sourceType, 'musicxml');
  assert.equal(song.metadata.midi!.sha256, sha256Hex(bytes));
  assert.equal(song.metadata.midi!.ticksPerQuarterNote, 480);
  assert.equal(report.ticksPerQuarterNote, 480);

  // Exactly the source notes, by ID, with their written notation and staff.
  const kept = ['id', 'midiNote', 'velocity', 'channel', 'staff', 'voice', 'hand', 'measure',
    'spelling', 'tied', 'tuplet', 'dots', 'dynamics'] as const;
  const pick = (s: Song) => notesOf(s).map(x => [ticks(x.startBeat), ticks(x.durationBeats), ...kept.map(k => x[k])]);
  assert.deepEqual(pick(song), pick(printed));
  assert.ok(notesOf(song).every(x => x.startTick === ticks(x.startBeat) && x.program === 4));
  assert.ok(notesOf(song).every((x, i) => Math.abs(x.startBeat - notesOf(printed)[i].startBeat) < 1e-12));
  assert.equal(events(song), events(printed));

  // Bars, labels, repeats, pickup, meters, keys and the exact source tempo survive; only 90.5 BPM
  // needed a rounded MIDI tempo.
  for (const field of ['measures', 'pickupBeats', 'timeSignature', 'timeSignatureChanges', 'keySignature', 'keyChanges',
    'tempo', 'tempoChanges', 'title'] as const) {
    assert.deepEqual(song[field], printed[field], field);
  }
  assert.deepEqual(report.roundedTempos.map(t => t.bpm), [90.5, 90.5]);
  assert.deepEqual(song.metadata.midi!.markers.map(m => m.text), ['0', '1', '2', '1', '2', '3']);

  // The pedal change at G2's release does not catch it, before and after the round trip.
  const releases = (s: Song) => [...sustainedReleases(s, 15)].sort();
  assert.deepEqual(releases(song), releases(printed));
  assert.ok(!sustainedReleases(song, 15).has(notesOf(song).find(x => x.midiNote === 43)!.id));

  // The bytes are an ordinary MIDI file on their own, and the projection names real tracks.
  const reread = readMidi({ id: 'again', name: 'again.mid', bytes });
  assert.equal(notesOf(reread).length, notesOf(printed).length);
  const directory = song.metadata.midi!.tracks.map(t => t.id);
  assert.ok(projectMidi(song).notes.every(x => directory.includes(x.trackId) && song.tracks.some(t => t.id === x.trackId)));
});

test('only a note nested inside a longer note of the same key needs a spare channel', () => {
  const nested = score(`
    <measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      ${pedal('start')}${n('C', 4, 8, '<voice>1</voice>')}<backup><duration>8</duration></backup>
      ${rest(2, '<voice>2</voice>')}${n('C', 4, 2, '<voice>2</voice>')}${rest(4, '<voice>2</voice>')}</measure>
    <measure number="2">${n('C', 4, 4, '<voice>1</voice>')}${n('E', 4, 4, '<voice>1</voice>')}${pedal('stop')}</measure>`);
  const { song, report } = performanceFromScore(nested);
  const [track] = report.tracks;
  assert.equal(track.spareChannels.length, 1);
  const channels = notesOf(song).map(x => [x.startBeat, x.durationBeats, x.channel]);
  assert.deepEqual(channels, [[0, 4, track.channel], [1, 1, track.spareChannels[0]], [4, 2, track.channel], [6, 2, track.channel]]);
  // The spare channel carries the part's pedal so the nested note sustains alike.
  const pedals = song.tracks[0].pedals!;
  assert.deepEqual(pedals.filter(p => p.channel === track.spareChannels[0]).map(p => p.down),
    pedals.filter(p => p.channel === track.channel).map(p => p.down));
  assert.equal(events(song, false), events(nested, false));
  assert.deepEqual(notesOf(song).map(x => x.hand), notesOf(nested).map(x => x.hand));
});

test('unmarked velocities are written at the practice default and reported', () => {
  const plain = score(`<measure number="1"><attributes><divisions>1</divisions></attributes>
    ${n('C', 4, 2)}${n('D', 4, 2)}</measure>`);
  const { song, report } = performanceFromScore(plain);
  assert.equal(report.defaultedVelocities, 2);
  assert.ok(notesOf(song).every(x => x.velocity === DEFAULT_VELOCITY));
  assert.equal(events(song, false), events(plain, false));
});

test('MIDI sources and rhythms without exact ticks are refused rather than approximated', () => {
  assert.throws(() => performanceFromScore(readMidi({ id: 'm', name: 'm.mid', bytes: midi })), /already plays from its own MIDI/);
  const odd = structuredClone(printed);
  odd.tracks[0].notes[0].durationBeats = 0.123456789;
  assert.throws(() => performanceFromScore(odd), /no exact MIDI tick/);
});

test('a fine position long after the first bar keeps its exact tick or is refused, never rounded away', () => {
  const withLate = (beat: number) => {
    const song = score(`<measure number="1"><attributes><divisions>1</divisions></attributes>${n('C', 4, 4)}</measure>`);
    song.tracks[0].notes.push({ ...song.tracks[0].notes[0], id: 'late', startBeat: beat, durationBeats: 1 });
    return song;
  };
  const exact = performanceFromScore(withLate(8000 + 2 ** -14));
  assert.equal(exact.report.ticksPerQuarterNote, 16384);
  const late = exact.song.tracks[0].notes.find(x => x.id === 'late')!;
  assert.equal(late.startBeat, 8000 + 2 ** -14);
  assert.equal(late.startTick, 8000 * 16384 + 1);
  // At beat 100 000 a tolerance relative to the beat (1e-9 × beat) took this as beat 100 000 at
  // 480 ticks and lost the offset. Its exact tick does not fit a MIDI file, so it is refused.
  assert.throws(() => performanceFromScore(withLate(100_000 + 2 ** -14)), /too long for MIDI timing/);
});

test('tens of thousands of identical unisons match back to their own IDs in written order, in linear time', () => {
  const song = score(`<measure number="1"><attributes><divisions>1</divisions></attributes>${n('C', 4, 2)}${n('D', 4, 2)}</measure>`);
  const [c, d] = song.tracks[0].notes;
  song.tracks[0].notes = Array.from({ length: 60_000 }, (_, i) => ({ ...(i < 30_000 ? c : d), id: `u${i}` }));
  const started = Date.now();
  const derived = performanceFromScore(song).song.tracks[0].notes;
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 5000, `unison round trip took ${elapsed} ms`);
  assert.deepEqual(derived.map(x => [x.id, x.midiNote, x.sourceMidiNote, x.startBeat, x.durationBeats]),
    song.tracks[0].notes.map(x => [x.id, x.midiNote, x.midiNote, x.startBeat, x.durationBeats]));
});
