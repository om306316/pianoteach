/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layeredMidi } from '../../tests/music-fixtures';
import type { Song } from '../contracts';
import { compile } from '../engine/timeline';
import { validationSong } from '../engine/validation';
import { analyzeMidi, parseMusicFile, projectMidi } from '../music';
import { fitRange, hitKey, pianoCamera, pianoGeometry, stageLayout, TouchNotes } from './piano';
import { projectFrame } from './playhead';
import { layoutScore, nearestNote, notationPosition, scoreWindow } from './scoreLayout';
import { makeScoreTimeline, makeTimeline } from './timeline';

test('estimated staves use selected MIDI voices without changing key lengths, source ticks or the practice clock', () => {
  const song = parseMusicFile({ id: 'voices', name: 'voices.mid', bytes: layeredMidi });
  const file = projectMidi(song);
  const full = compile(song, {});
  const sheet = makeScoreTimeline(song, full.events);
  assert.ok(sheet.notes.every(n => n.voice && n.staff && n.spelling));
  assert.ok(sheet.rests.length);
  const left = makeScoreTimeline(song, compile(song, { hand: 'left' }).events);
  assert.deepEqual(left.notes.map(n => [n.spelling, n.hand, n.durationBeats]), [['G4', 'left', 1]]);
  assert.ok(left.rests.every(r => r.voice === left.notes[0].voice));
  const firstBar = compile(song, { hand: 'melody', toMeasure: 1 });
  const melody = makeScoreTimeline(song, firstBar.events);
  assert.deepEqual(melody.notes.map(n => [n.spelling, n.durationBeats]), [['G4', 2], ['G4', 1], ['A4', 2]]);
  assert.equal(firstBar.endMs, 2500);
  assert.equal(analyzeMidi(song).metrics.durationMs, 4500);
  assert.equal(compile(song, {}).endMs, 6500);
  assert.equal(makeTimeline(song, full.events).rests.length, 0);
  assert.deepEqual(projectMidi(song), file);
});

test('all 61 keys hit their painted centers and leave an inset on both sides of their own tile', () => {
  const piano = pianoGeometry([36, 96], 709, 145);
  assert.equal(piano.whites.length, 36);
  assert.equal(piano.blacks.length, 25);
  for (const key of piano.byPitch.values()) {
    assert.equal(hitKey(piano, key.center, key.height / 2), key.pitch);
    assert.ok(key.center - key.tileWidth / 2 > key.x && key.center + key.tileWidth / 2 < key.x + key.width);
    if (key.black) {
      assert.equal(hitKey(piano, key.x, 1), key.pitch);
      assert.equal(hitKey(piano, key.center - 1, key.height), key.pitch - 1);
      assert.equal(hitKey(piano, key.center + 1, key.height), key.pitch + 1);
    }
  }
  for (const pitch of [41, 48, 60, 65, 96]) {
    const seam = piano.byPitch.get(pitch)!.x;
    assert.equal(hitKey(piano, seam - 0.01, 1), pitch - 1);
    assert.equal(hitKey(piano, seam, 1), pitch);
  }
  assert.equal(hitKey(piano, -0.1, 1), null);
  assert.equal(hitKey(piano, 709, 100), null);
  assert.equal(hitKey(piano, 0, 145), null);
});

test('fit includes both sides of black endpoints, all filtered targets and extreme pitches', () => {
  const small = pianoGeometry([61, 66], 180, 120);
  assert.deepEqual([small.low, small.high], [60, 67]);
  for (const pitches of [[61, 66], [36, 96], [0, 127], [1, 126], [100], [96], [36]]) {
    const range = fitRange(pitches.map(midiNote => ({ midiNote })), 320, true);
    const geometry = pianoGeometry(range, 320, 108);
    assert.equal(range[0], geometry.low);
    assert.equal(range[1], geometry.high);
    for (const n of pitches) assert.ok(geometry.byPitch.has(n));
  }
});

test('tiles keep both edges above their key and a constant time scale without flattening the bed', () => {
  function point(m: readonly number[], x: number, y: number) {
    const w = m[6] * x + m[7] * y + m[8];
    return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w };
  }
  for (const [width, height, field] of [[1280, 200, 400], [800, 256, 784], [411, 176, 331], [660, 84, 114]]) {
    const piano = pianoGeometry([36, 96], width, height);
    const line = field - 2;
    const camera = pianoCamera(piano);
    for (const key of piano.byPitch.values()) {
      const hinge = point(camera.keys, key.center, 0);
      const widthAtRail = point(camera.keys, key.x + key.width, 0).x - point(camera.keys, key.x, 0).x;
      for (const y of [0, line / 2, line]) {
        const left = point(camera.roll, key.center - key.tileWidth / 2, y);
        const right = point(camera.roll, key.center + key.tileWidth / 2, y);
        assert.ok(Math.abs(left.x - (hinge.x - 0.47 * widthAtRail)) < 1e-6);
        assert.ok(Math.abs(right.x - (hinge.x + 0.47 * widthAtRail)) < 1e-6);
        assert.equal(left.y, y);
        assert.equal(right.y, y);
      }
      for (const f of [0.12, 0.5, 0.9]) {
        const cap = point(camera.keys, key.center, key.height * f);
        assert.equal(hitKey(piano, cap.x, cap.y, camera), key.pitch);
      }
    }
    assert.ok(point(camera.keys, 0, height).x < point(camera.keys, 0, 0).x);
    assert.equal(hitKey(piano, camera.front / 2, height / 2, camera), null);
  }
});

test('rotating Both moves the score, not the lane centers relative to the keys', () => {
  for (const [w, h] of [[320, 490], [710, 212]]) {
    const { score, tiles, keyboard } = stageLayout('both', w, h);
    assert.ok(tiles && score);
    assert.equal(tiles.left, keyboard.left);
    assert.equal(tiles.width, keyboard.width);
    assert.equal(tiles.top + tiles.height, keyboard.top);
    assert.equal(keyboard.top + keyboard.height, h);
    if (w < h) assert.equal(score.height, tiles.top);
    else assert.ok(score.width < tiles.left);
  }
});

test('piano sizes change key width and height together while keeping the selected music playable', () => {
  const phrase = [60, 61, 66].map(midiNote => ({ midiNote }));
  for (const [width, height] of [[360, 560], [728, 205], [1280, 548], [1600, 940]]) {
    for (const view of ['tiles', 'score', 'both', 'keyboard'] as const) {
      for (const touch of [true, false]) {
        let prior = { height: 0, whiteWidth: 0 };
        for (const size of ['small', 'medium', 'large'] as const) {
          const { keyboard, tiles, score, availableWidth } = stageLayout(view, width, height, size);
          const range = fitRange(phrase, availableWidth, touch, size);
          const piano = pianoGeometry(range, keyboard.width, keyboard.height);
          assert.ok(piano.height > prior.height && piano.whiteWidth > prior.whiteWidth);
          assert.ok(keyboard.left >= 0 && keyboard.left + keyboard.width <= width);
          assert.ok(Math.abs(keyboard.top + keyboard.height - height) < 0.001);
          if (tiles) {
            assert.equal(tiles.left, keyboard.left);
            assert.equal(tiles.width, keyboard.width);
            assert.equal(tiles.top + tiles.height, keyboard.top);
            assert.ok(tiles.height > 0);
          }
          if (score) assert.ok(score.height > 0 && (score.height <= keyboard.top || score.width < keyboard.left));
          const camera = pianoCamera(piano);
          for (const { midiNote } of phrase) {
            const key = piano.byPitch.get(midiNote)!;
            const m = camera.keys;
            const y = key.height * 0.72, d = 1 + m[7] * y;
            assert.equal(hitKey(piano, (m[0] * key.center + m[1] * y + m[2]) / d, m[4] * y / d, camera), midiNote);
          }
          prior = piano;
        }
      }
    }
  }
  assert.deepEqual(fitRange([{ midiNote: 1 }, { midiNote: 126 }], 320, true, 'large'), [0, 127]);
});

test('tablet notation fills the stand for a short phrase but keeps longer holds and rests in view', () => {
  const song = validationSong();
  const timeline = makeTimeline(song);
  const { start, span } = scoreWindow(timeline, 0, 1280);
  const page = layoutScore(timeline, start, span, 1280, 167);
  assert.ok(page.heads[3].x > page.width * 0.7);
  assert.ok(page.unit > layoutScore(timeline, start, span, 390, 167).unit);
  for (const head of page.heads) {
    assert.ok(head.y + 2 * page.unit <= page.height);
    assert.equal(nearestNote(page, head.x, head.y), head.note.id);
  }
  song.tracks[0].notes[0].durationBeats = 6;
  assert.ok(scoreWindow(makeTimeline(song), 0, 1280).span >= 6);
  song.tracks[0].notes[0].durationBeats = 1;
  song.tracks[0].rests = [{ measure: 2, startBeat: 4, durationBeats: 2 }];
  assert.ok(scoreWindow(makeTimeline(song), 0, 1280).span >= 6);
});

test('adjacent chord heads fit and stay selectable one MIDI tick before a page turn', () => {
  const song = validationSong();
  const beat = 96 - 1 / 96;
  const notes = [53, 55].map(midiNote => ({
    id: String(midiNote), midiNote, startBeat: beat, durationBeats: 0.25, measure: 24,
  }));
  const timeline = makeTimeline({ ...song, tracks: [{ id: 'keys', name: 'Keys', notes }] });
  for (const [width, height] of [[220, 146], [390, 240], [760, 240], [1280, 456]]) {
    const { start, span } = scoreWindow(timeline, beat, width);
    const page = layoutScore(timeline, start, span, width, height, true);
    const [first, second] = page.heads;
    assert.equal(first.x, page.inset + (beat - start) * page.step);
    assert.ok(second.x > first.x + 2 * page.unit);
    assert.ok(second.x + (1.18 + 0.36 / 2) * page.unit <= width, `clipped at ${width}`);
    for (const head of page.heads) assert.equal(nearestNote(page, head.x, head.y), head.note.id);
  }
});

test('a pitch belongs to all contacts until the last one leaves; swaps are atomic', () => {
  const notes = new TouchNotes();
  const sent: string[] = [];
  const send = (pitch: number, down: boolean) => sent.push(`${pitch}${down ? '+' : '-'}`);
  notes.change('start', [{ id: 1, pitch: 60 }, { id: 2, pitch: 60 }, { id: 3, pitch: 61 }], send);
  notes.change('end', [{ id: 1, pitch: null }], send);
  notes.change('move', [{ id: 2, pitch: 61 }, { id: 3, pitch: 60 }], send);
  assert.deepEqual(sent, ['60+', '61+']);
  notes.change('move', [{ id: 2, pitch: 67 }], send);
  notes.change('move', [{ id: 2, pitch: null }], send);
  notes.change('move', [{ id: 2, pitch: 65 }], send);
  notes.change('cancel', [], send);
  notes.change('move', [{ id: 2, pitch: 62 }], send);
  assert.deepEqual(sent.slice(0, 6), ['60+', '61+', '61-', '67+', '67-', '65+']);
  assert.deepEqual(sent.slice(6).sort(), ['60-', '65-']);
  assert.equal(notes.pressed.size, 0);
});

test('only moving transport advances from the native clock; boundaries and revisions win', () => {
  const sample = { clockMs: 74000, moving: true, tempo: 120, beat: -0.1, revision: 2, boundaryBeat: 0 };
  const first = projectFrame(sample, 500, null);
  assert.equal(first.beat, -0.1);
  assert.equal(projectFrame(sample, 525, first).beat, -0.05);
  const late = projectFrame({ ...sample, clockMs: 74040, beat: -0.02 }, 555, first);
  assert.equal(late.beat, 0);
  assert.equal(projectFrame({ ...sample, moving: false }, 560, late).beat, -0.1);
  const seek = { ...sample, beat: 7, boundaryBeat: 8, revision: 3 };
  assert.equal(projectFrame(seek, 580, late).beat, 7);
  const jumping = projectFrame(seek, 1000, projectFrame(seek, 580, late));
  assert.equal(jumping.beat, 7.84);
  assert.equal(projectFrame(seek, 3000, jumping).beat, 8);
});

test('a delayed sample cannot undo a projected beat crossing, but a new pass can rewind', () => {
  const sample = { clockMs: 900, moving: true, tempo: 60, beat: 0.9, revision: 3, boundaryBeat: 4 };
  const crossing = projectFrame(sample, 1100, projectFrame(sample, 1000, null));
  assert.equal(crossing.beat, 1);
  // The next audio sample arrived more than 100 ms behind its predicted display time.
  const delayed = { ...sample, clockMs: 930, beat: 0.93 };
  const anchored = projectFrame(delayed, 1190, crossing);
  assert.equal(anchored.beat, 1.09);
  assert.equal(projectFrame(delayed, 1290, anchored).beat, 1.19);
  const gate = { ...delayed, boundaryBeat: 1 };
  assert.equal(projectFrame(gate, 1290, anchored).beat, 1);
  const paused = projectFrame({ ...sample, moving: false, beat: 0.8, revision: 4 }, 1300, anchored);
  assert.equal(paused.beat, 0.8);
  assert.equal(projectFrame({ ...sample, beat: 0.8, revision: 5 }, 5000, paused).beat, 0.8);
  for (const beat of [-2, 0, 0.25]) {
    assert.equal(projectFrame({ ...sample, beat, clockMs: 1200, revision: 4 }, 1500, anchored).beat, beat);
  }
});

test('the same elapsed musical time projects identically at 60/90/120 Hz and after a JS stall', () => {
  const sample = { clockMs: 300, moving: true, tempo: 72, beat: 3, revision: 1, boundaryBeat: 4 };
  for (const rate of [60, 90, 120, 2]) {
    let frame = projectFrame(sample, 1000, null);
    for (let i = 1; i <= rate / 2; i++) frame = projectFrame(sample, 1000 + i * 1000 / rate, frame);
    assert.equal(frame.beat, 3.6);
    frame = projectFrame(sample, 2000, frame);
    assert.equal(frame.beat, 4, 'never cross the tempo boundary on the previous BPM');
    const change = { ...sample, clockMs: 1300, tempo: 144, beat: 4.4, boundaryBeat: 8 };
    assert.ok(Math.abs(projectFrame(change, 2350, frame).beat - 5.24) < 1e-9);
  }
});

test('filtered score and tiles share chord onset, track hand, note IDs and release lengths', () => {
  const song: Song = {
    id: 's', title: 'Scale', sourceType: 'musicxml', metadata: {}, tempo: 92,
    timeSignature: { numerator: 3, denominator: 4 },
    tracks: [
      { id: 'r', name: 'Upper', hand: 'right', notes: [
        { id: 'c', startBeat: 0, midiNote: 60, durationBeats: 4, measure: 1 },
        { id: 'db', startBeat: 0.01, midiNote: 61, spelling: 'Db4', durationBeats: 0.5, measure: 1 },
        { id: 'later', startBeat: 6, midiNote: 70, durationBeats: 1, measure: 3 },
      ] },
      { id: 'l', name: 'Lower', hand: 'left', notes: [
        { id: 'bass', startBeat: 0, midiNote: 57, durationBeats: 3, measure: 1 },
      ] },
    ],
  };
  const all = makeTimeline(song);
  assert.equal(notationPosition(all.byId.get('bass')!).row, 0);
  assert.deepEqual(scoreWindow(all, 6, 330), { span: 4, start: 4 });
  const filtered = makeTimeline(song, [{ id: 'a', startBeat: 0, measure: 1, notes: song.tracks[0].notes.slice(0, 2) }]);
  assert.deepEqual(filtered.sounding(1, 3).map(n => n.id), ['c']);
  assert.equal(filtered.sounding(4, 8).length, 0);
  const page = layoutScore(filtered, 0, 4, 330, 136);
  const [c, db] = page.heads;
  assert.equal(page.heads.length, 2);
  assert.equal(c.note.hand, 'right');
  assert.equal(c.ledgers.length, 1);
  assert.equal(db.note.startBeat, 0);
  assert.equal(db.alteration, '♭');
  assert.equal(db.row, c.row - 1);
  assert.notEqual(db.x, c.x);
  assert.equal(nearestNote(page, db.x, db.y), 'db');
  assert.equal(nearestNote(page, 3, 3), undefined);
});
