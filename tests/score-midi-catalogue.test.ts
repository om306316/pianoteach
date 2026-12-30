import assert from 'node:assert/strict';
import { test } from 'node:test';
import { songSchema, type Song } from '../src/contracts/music';
import { createLesson } from '../src/engine';
import { sustainedReleases } from '../src/engine/timeline';
import { projectMidi } from '../src/music/midi';
import { estimateMidiNotation } from '../src/music/midiNotation';
import { performanceFromScore } from '../src/music/scoreMidi';
import { catalogue } from '../src/repertoire/catalogue';
import { loadBundledArrangement } from '../src/repertoire/arrangements';

const arrangements = catalogue.songs.flatMap(song => song.arrangements);
const printed = arrangements.filter(a => a.sourceFormat !== 'midi');
const performed = arrangements.filter(a => a.sourceFormat === 'midi');
const notesOf = (song: Song) => song.tracks.flatMap(t => t.notes);
const ticks = (beat: number, ppq: number) => Math.round(beat * ppq);
const lesson = (song: Song, ppq: number) => JSON.stringify(createLesson(song, { mode: 'wait', hand: 'both' }).events
  .map(e => [ticks(e.startBeat, ppq), e.notes.map(n => [n.id, n.midiNote, ticks(n.durationBeats, ppq), n.staff, n.hand])]));
const WRITTEN = ['staff', 'voice', 'hand', 'measure', 'spelling', 'accidental', 'dots', 'tuplet', 'tied', 'fingering', 'grace'] as const;

test('every catalogue score derives a MIDI performance that re-reads to the same practice, note for note', () => {
  assert.ok(printed.length > 0);
  for (const arrangement of printed) {
    const source = loadBundledArrangement(arrangement.id);
    const { song, report } = performanceFromScore(source);
    const ppq = report.ticksPerQuarterNote;
    const directory = song.metadata.midi!.tracks.map(t => t.id);
    assert.deepEqual(song.tracks.map(t => t.id), source.tracks.map(t => t.id), arrangement.id);
    source.tracks.forEach((track, i) => {
      assert.ok(directory.includes(track.id), arrangement.id);
      const lanes = report.tracks[i];
      const derived = new Map(song.tracks[i].notes.map(n => [n.id, n]));
      assert.equal(derived.size, track.notes.length, arrangement.id);
      for (const note of track.notes) {
        const copy = derived.get(note.id)!;
        assert.equal(copy.startTick, ticks(note.startBeat, ppq), `${arrangement.id} ${note.id}`);
        assert.equal(copy.endTick! - copy.startTick!, ticks(note.durationBeats, ppq), `${arrangement.id} ${note.id}`);
        assert.equal(copy.midiNote, note.midiNote);
        assert.equal(copy.velocity, note.velocity ?? 80);
        const written = note.channel ?? track.channel ?? lanes.channel;
        assert.ok(copy.channel === written || lanes.spareChannels.includes(copy.channel!), `${arrangement.id} ${note.id}`);
        for (const field of WRITTEN) assert.deepEqual(copy[field], note[field], `${arrangement.id} ${note.id} ${field}`);
      }
    });
    assert.equal(lesson(song, ppq), lesson(source, ppq), arrangement.id);
    const end = 1e6;
    assert.deepEqual([...sustainedReleases(song, end)].sort(), [...sustainedReleases(source, end)].sort(), arrangement.id);
    assert.equal(projectMidi(song).notes.length, notesOf(source).length);
    assert.deepEqual(song.measures, source.measures, arrangement.id);
    assert.deepEqual(song.tempoChanges, source.tempoChanges, arrangement.id);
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
      return String(error);
    }
  }));
  for (const arrangement of performed) {
    const source = loadBundledArrangement(arrangement.id);
    const { song } = estimateMidiNotation(source);
    assert.ok(songSchema.safeParse(song).success, arrangement.id);
    assert.equal(playback(song), playback(source), arrangement.id);
    assert.equal(practice(song), practice(source), arrangement.id);
    assert.deepEqual(song.metadata.midi, source.metadata.midi);
    assert.ok(notesOf(song).every(n => n.staff && n.voice && n.spelling), arrangement.id);
    assert.ok(song.tracks.every(t => t.notes.length === 0 || t.clefs?.length), arrangement.id);
    assert.deepEqual(estimateMidiNotation(song).song, song, arrangement.id);
  }
});
