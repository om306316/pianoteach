import assert from 'node:assert/strict';
import { test } from 'node:test';
import { songSchema, type Song } from '../src/contracts/music';
import { createLesson } from '../src/engine';
import { measureGrid, sustainedReleases } from '../src/engine/timeline';
import { analyzeMidi, parseMusicFile, projectMidi } from '../src/music';
import { ESTIMATED_NOTATION, withMidiNotation } from '../src/music/midiNotation';
import { catalogue, type CatalogueArrangement } from '../src/repertoire/catalogue';
import { alignPickup, bundledScore, fileName, loadBundledArrangement } from '../src/repertoire/arrangements';
import { makeTimeline } from '../src/visuals/timeline';

const arrangements = catalogue.songs.flatMap(song => song.arrangements);
const printed = arrangements.filter(a => a.sourceFormat !== 'midi');
const performed = arrangements.filter(a => a.sourceFormat === 'midi');
const notesOf = (song: Song) => song.tracks.flatMap(t => t.notes);
const ticks = (beat: number, ppq: number) => Math.round(beat * ppq);
const lesson = (song: Song, ppq: number) => JSON.stringify(createLesson(song, { mode: 'wait', hand: 'both' }).events
  .map(e => [ticks(e.startBeat, ppq), e.notes.map(n => [n.id, n.midiNote, ticks(n.durationBeats, ppq), n.staff, n.hand])]));
const WRITTEN = ['staff', 'voice', 'hand', 'measure', 'spelling', 'accidental', 'dots', 'tuplet', 'tied', 'fingering', 'grace'] as const;

function original(arrangement: CatalogueArrangement) {
  const file = parseMusicFile({ id: arrangement.id, name: fileName(arrangement), bytes: bundledScore(arrangement.id)! });
  for (const track of file.tracks) {
    if (arrangement.handsStatus !== 'unknown') track.hand = arrangement.trackHands[track.id] ?? track.hand;
  }
  return alignPickup(file, arrangement.pickupBeats);
}

test('every catalogue score derives a MIDI performance that re-reads to the same practice, note for note', () => {
  assert.ok(printed.length > 0);
  for (const arrangement of printed) {
    const source = original(arrangement);
    const song = loadBundledArrangement(arrangement.id);
    assert.equal(source.metadata.midi, undefined);
    assert.equal(song.sourceType, 'musicxml');
    assert.equal(song.metadata.sourceFileName, fileName(arrangement));
    assert.equal(song.metadata.attribution, arrangement.attribution.slice(0, 512) || undefined);
    assert.ok(song.metadata.midi, arrangement.id);
    assert.notEqual(song.metadata.midi.sha256, arrangement.scoreFile.sha256);
    const ppq = song.metadata.midi.ticksPerQuarterNote;
    const directory = song.metadata.midi!.tracks.map(t => t.id);
    assert.deepEqual(song.tracks.map(t => t.id), source.tracks.map(t => t.id), arrangement.id);
    source.tracks.forEach((track, i) => {
      assert.ok(directory.includes(track.id), arrangement.id);
      assert.equal(song.tracks[i].hand, track.hand);
      assert.deepEqual(song.tracks[i].rests, track.rests);
      assert.deepEqual(song.tracks[i].clefs, track.clefs);
      const derived = new Map(song.tracks[i].notes.map(n => [n.id, n]));
      assert.equal(derived.size, track.notes.length, arrangement.id);
      for (const note of track.notes) {
        const copy = derived.get(note.id)!;
        assert.equal(copy.startTick, ticks(note.startBeat, ppq), `${arrangement.id} ${note.id}`);
        assert.equal(copy.endTick! - copy.startTick!, ticks(note.durationBeats, ppq), `${arrangement.id} ${note.id}`);
        assert.equal(copy.midiNote, note.midiNote);
        assert.equal(copy.velocity, note.velocity ?? 80);
        // The printed editions use either an explicit channel or one unmarked channel per part.
        assert.equal(copy.channel, note.channel ?? track.channel ?? i, `${arrangement.id} ${note.id}`);
        for (const field of WRITTEN) assert.deepEqual(copy[field], note[field], `${arrangement.id} ${note.id} ${field}`);
      }
    });
    assert.equal(lesson(song, ppq), lesson(source, ppq), arrangement.id);
    const end = 1e6;
    assert.deepEqual([...sustainedReleases(song, end)].sort(), [...sustainedReleases(source, end)].sort(), arrangement.id);
    assert.equal(projectMidi(song).notes.length, notesOf(source).length);
    for (const field of ['measures', 'pickupBeats', 'tempo', 'tempoChanges', 'timeSignature', 'timeSignatureChanges',
      'keySignature', 'keyChanges'] as const) assert.deepEqual(song[field], source[field], `${arrangement.id} ${field}`);
  }
});

test('every catalogue MIDI performance gets estimated notation without changing what plays or is scored', () => {
  assert.ok(performed.length > 0);
  const playback = (song: Song) => JSON.stringify(song.tracks.map(t => [t.id, t.hand, t.notes.map(n => [
    n.id, n.midiNote, n.startBeat, n.durationBeats, n.velocity, n.channel, n.hand, n.measure, n.startTick, n.endTick,
  ])]));
  // What the evaluator waits for and scores; staff and voice are notation only. A hand the
  // engine refuses to select must be refused alike.
  const practice = (song: Song) => JSON.stringify((['both', 'left', 'right'] as const).map(hand => {
    try {
      return createLesson(song, { mode: 'wait', hand }).events
        .map(e => [e.startBeat, e.notes.map(n => [n.id, n.midiNote, n.durationBeats, n.hand])]);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return String(error);
    }
  }));
  for (const arrangement of performed) {
    const source = original(arrangement);
    const song = loadBundledArrangement(arrangement.id);
    assert.equal(song.sourceType, 'midi');
    assert.equal(song.metadata.midi?.sha256, arrangement.scoreFile.sha256);
    assert.equal(song.metadata.warnings?.[0], ESTIMATED_NOTATION);
    assert.ok(songSchema.safeParse(song).success, arrangement.id);
    assert.equal(playback(song), playback(source), arrangement.id);
    assert.equal(practice(song), practice(source), arrangement.id);
    assert.deepEqual(measureGrid(song), measureGrid(source), arrangement.id);
    assert.deepEqual(analyzeMidi(song), analyzeMidi(source), arrangement.id);
    assert.deepEqual(projectMidi(song), projectMidi(source), arrangement.id);
    assert.deepEqual(song.metadata.midi, source.metadata.midi);
    assert.ok(notesOf(song).every(n => n.staff && n.voice && n.spelling), arrangement.id);
    assert.ok(song.tracks.every(t => t.notes.length === 0 || t.clefs?.length), arrangement.id);
    assert.deepEqual(withMidiNotation(song), song, arrangement.id);
  }
});

test('the full catalogue paints each source voice but grades one strike per simultaneous pitch', t => {
  let notes = 0, tiles = 0, strikes = 0;
  for (const arrangement of arrangements) {
    const raw = notesOf(original(arrangement));
    const song = loadBundledArrangement(arrangement.id);
    const { events } = createLesson(song, { mode: 'wait' });
    const rendered = makeTimeline(song, events).notes;
    const targets = events.reduce((count, e) => count + e.notes.length, 0);
    assert.deepEqual(rendered.map(n => n.id).sort(), raw.map(n => n.id).sort(), arrangement.id);
    assert.equal(targets, new Set(raw.map(n => `${n.startBeat}:${n.midiNote}`)).size, arrangement.id);
    notes += raw.length;
    tiles += rendered.length;
    strikes += targets;
  }
  t.diagnostic(`${performed.length} publisher MIDI and ${printed.length} printed scores: ${notes} notes, ${tiles} tiles, ${strikes} strikes`);
});
