/// <reference types="jest" />
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react-native';
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import * as Reanimated from 'react-native-reanimated';
import { useSharedValue } from 'react-native-reanimated';
import { parsePackets, pcmHops, replayPort } from '../../tests/midi/replay';
import { sameTickMidi, smf } from '../../tests/music-fixtures';
import { key, referenceScore } from '../../tests/reference-score';
import { noteTrack, rollCommands } from '../../tests/skia';
import type { InputEvent, LessonEvent, LessonSnapshot, Song } from '../contracts';
import { noteStyles, presets, selectLook } from '../contracts/visualizer';
import { DesignProvider, theme } from '../design';
import { chord, note } from '../dev/packets';
import { createLesson } from '../engine';
import { validationSong } from '../engine/validation';
import { parseMusicFile } from '../music';
import { PracticeTransport } from '../practice/transport';
import { loadBundledArrangement } from '../repertoire/arrangements';
import * as effects from './effects/draw';
import { Impacts } from './Impacts';
import { Keyboard } from './Keyboard';
import { Tiles } from './Tiles';
import { PracticeStage, ScoreView } from './index';
import { fitRange, fullPiano, hitKey, labelFrame, pianoCamera, pianoGeometry, projectedKey, windowFor } from './piano';
import { projectImpacts, type Burst, type ConcertScene } from './scene';
import { makeTimeline } from './timeline';
import { usePlayhead } from './usePlayhead';
import type { KeyboardZoom } from './viewport';

// Jest Expo resolves the native initializer even for Reanimated's JS-only test renderer.
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({
  __esModule: true, ...jest.requireActual('react-native-reanimated/mock'),
}));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('../../tests/skia'));
jest.mock('./effects/draw', () => ({ __esModule: true, ...jest.requireActual('./effects/draw'), compileMask: () => null }));

const current: LessonEvent = {
  id: 'chord', startBeat: 0, measure: 1, notes: [
    { id: 'c', midiNote: 60, startBeat: 0, durationBeats: 2, measure: 1 },
    { id: 'e', midiNote: 64, startBeat: 0, durationBeats: 2, measure: 1 },
  ],
};
const song: Song = {
  id: 's', title: 'Third', sourceType: 'manual', metadata: {}, tempo: 90,
  timeSignature: { numerator: 4, denominator: 4 },
  tracks: [{ id: 't', name: 'Piano', hand: 'right', notes: current.notes }],
};
const hits = { correct: 0, attempts: 0 };
const snapshot: LessonSnapshot = {
  phase: 'WAITING_FOR_INPUT', index: 0, current, beat: 0, measure: 1, tempo: 90, progress: 0,
  matched: [], held: [], wrong: [], elapsedMs: 0, iteration: 0,
  clockMs: 500, moving: false, boundaryBeat: 0, revision: 0,
  metrics: {
    correct: 0, wrong: 0, missed: 0, extras: 0, wrongOctaves: 0, earlyReleases: 0, accuracy: 0,
    left: hits, right: hits, chords: hits, timing: hits, notes: {}, mistakes: [],
  },
};
const common = { song, events: [current], snapshot, range: [60, 64] as const };

function roll(runway: ReturnType<typeof screen.getByTestId>) {
  return rollCommands(noteTrack(runway));
}

function visibleBodies(runway: ReturnType<typeof screen.getByTestId>) {
  const track = noteTrack(runway);
  const shift = track.props.transform.get()[0].translateY;
  const [strike] = runway.queryAll(n => n.type === 'SkRect' && n.props.height === 2);
  // The page keeps a released voice until its trailing light clears the clip.
  return rollCommands(track).bodies.filter(b => b.y + shift < strike.props.y - 1e-6 && b.y + b.height + shift > 0);
}

afterEach(() => jest.restoreAllMocks());

test('Learn and Concert keep the rail and chord labels without joining simultaneous pitches', async () => {
  const stage = (mode: 'learn' | 'concert', motion: 'full' | 'reduced' = 'full') => (
    <DesignProvider motion={motion}>
      <PracticeStage {...common} view="tiles" visualizer={{ ...selectLook('plasma'), mode }} />
    </DesignProvider>
  );
  const ui = await render(stage('learn'));
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 700, height: 600 });
  const runway = () => ui.getByTestId('tile-runway');
  for (const mode of ['learn', 'concert'] as const) {
    await ui.rerender(stage(mode));
    const rects = runway().queryAll(n => n.type === 'SkRect').map(n => n.props);
    const [base] = rects.filter(p => p.width === 700 && p.y === 0);
    expect(base).toBeDefined();
    expect(rects.filter(p => p.height === base.height)).toEqual([base]);
    expect(rects.filter(p => p.width === 700 && p.y !== 0).every(p => p.y >= base.height - 21)).toBe(true);
    expect(rects.some(p => p.width === 700 && p.y === base.height - 2 && p.height === 2)).toBe(true);
    const { byPitch } = pianoGeometry(common.range, 700, 200);
    const c = byPitch.get(60)!, e = byPitch.get(64)!;
    expect(rects.filter(p => p.x === c.center && p.x + p.width === e.center)).toEqual([]);
    expect(runway().queryAll(n => n.type === 'SkPoints' && n.props.transform?.get).length).toBeGreaterThan(0);
    expect(roll(runway()).labels.map(n => n.text).join('')).toBe('C4E4');
    expect(ui.getByLabelText(/Measure 1. Play Right C4 E4/)).toBeTruthy();
  }
  await ui.rerender(stage('concert', 'reduced'));
  expect(runway().queryAll(n => n.type === 'SkPoints')).toHaveLength(0);
});

test('Learn, previews and every Concert look share the straight roll even with scenery depth enabled', async () => {
  const stage = (preset?: typeof presets[number]) => (
    <PracticeStage {...common} view="tiles" embeddedPreview={!preset}
      visualizer={preset && { ...selectLook(preset), perspective: true }} />
  );
  const ui = await render(stage());
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 700, height: 600 });
  const matrix = () => ui.getByTestId('tile-runway').queryAll(n => n.type === 'SkGroup' && n.props.matrix)[0].props.matrix;
  const flat = matrix();
  expect(flat).toEqual(pianoCamera({ width: 700, height: 200 }).roll);
  for (const preset of presets) {
    await ui.rerender(stage(preset));
    expect(matrix()).toEqual(flat);
  }
});

test('Concert mounts every chord body beyond the effect budget and resamples the same queue after a missed frame', async () => {
  const draw = displayFrames();
  const notes = Array.from({ length: 64 }, (_, i) => 32 + i);
  const chord = [...notes.flatMap(n => [0, 0x90, n, 90]), ...notes.flatMap((n, i) => [i ? 0 : 96, 0x80, n, 0])];
  const piece = parseMusicFile({ id: 'dense', name: 'dense.mid', bytes: smf([...chord, ...chord, ...chord, 0, 0xff, 47, 0]) });
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'demo', countInBeats: 0 }, host.port);
  run.play({ source: 'touch', sound: 'app', metronome: false });
  const stage = () => (
    <PracticeStage song={piece} events={run.lesson.events} snapshot={run.displaySnapshot()} transport={run}
      view="tiles" labels="off" keyboardZoom="full" visualizer={selectLook('classic')} />
  );
  const ui = await render(stage());
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1080, height: 608 });
  const bodies = () => visibleBodies(ui.getByTestId('tile-runway'));
  draw(0);
  expect(bodies()).toHaveLength(192);
  host.at(1050);
  await act(() => run.pulse());
  await ui.rerender(stage());
  draw(1050);
  expect(bodies()).toHaveLength(64);
  expect(run.snapshot().pressed).toHaveLength(64);
  expect(host.scores).toHaveLength(1);
  await act(() => run.pause());
});

test('same-tick press/release markers stay visible alongside a re-strike without a fictitious hold', async () => {
  const piece = parseMusicFile({ id: 'taps', name: 'taps.mid', bytes: sameTickMidi });
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'demo', countInBeats: 0 }, host.port);
  run.play({ source: 'touch', sound: 'app', metronome: false });
  const ui = await render(
    <PracticeStage song={piece} events={run.lesson.events} snapshot={run.displaySnapshot()} transport={run}
      view="tiles" labels="off" visualizer={selectLook('classic')} />,
  );
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1080, height: 608 });
  const { points, bodies } = roll(ui.getByTestId('tile-runway'));
  expect(points).toHaveLength(5);
  expect(new Set(points.map(p => `${p.cx}:${p.cy}`))).toHaveProperty('size', 5);
  expect(points.every(p => p.r > 0)).toBe(true);
  expect(bodies).toHaveLength(1);
  for (const [ms, pressed, held] of [[250, [], [64]], [500, [64], [64]], [750, [], [64]], [1000, [], []]] as const) {
    host.at(ms);
    await act(() => run.pulse());
    expect(run.snapshot().pressed).toEqual(pressed);
    expect(run.snapshot().held).toEqual(held);
  }
});

const withJvm = process.env.KEYFLOW_JVM_READY === '1' ? test : test.skip;
const sources = process.env.KEYFLOW_STEINWAY === '1' ? ['fixtures', 'steinway'] as const : ['fixtures'] as const;
withJvm.each(sources)('PCM %s through Kotlin and the microphone bridge drive only the correct Wait tiles', async source => {
  liveMappers();
  const host = replayPort('microphone');
  const piece = validationSong();
  const run = new PracticeTransport(piece, { mode: 'wait', countInBeats: 0 }, host.port);
  const received: InputEvent[] = [];
  // Keep observing the native release after the lesson detaches on its final attack.
  const off = host.port.onInput(event => received.push(event));
  run.play({ source: 'microphone', sound: 'silent', metronome: false });
  const stage = () => (
    <DesignProvider motion="low">
      <PracticeStage song={piece} events={run.lesson.events} snapshot={run.snapshot()} view="tiles" range={[48, 72]} />
    </DesignProvider>
  );
  const ui = await render(stage());
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1200, height: 600 });
  const targets = ['C4', 'D4', 'E4', 'G4'];
  const attacks = ['D4', 'C4', 'C4', 'D4', 'E4', 'G4'];
  function locked(index: number) {
    expect(run.snapshot()).toMatchObject({ index, beat: index, moving: false });
    const runway = ui.getByTestId('tile-runway');
    const [strike] = runway.queryAll(n => n.type === 'SkRect' && n.props.height === 2);
    const tiles = visibleBodies(runway);
    expect(tiles).toHaveLength(targets.length - index);
    const { x, y, width, height } = tiles[0];
    expect(x + width / 2).toBeCloseTo([600, 680, 760, 920][index]);
    expect(y + height + noteTrack(runway).props.transform.get()[0].translateY).toBeCloseTo(strike.props.y);
  }

  let correct = 0;
  let onset = 0;
  const hops = pcmHops(source);
  for (const [endMs, batch] of hops) {
    host.at(endMs);
    run.pulse();
    expect(run.snapshot().index).toBe(correct);
    if (!batch.length) continue;
    expect(endMs).toBeGreaterThan(source === 'fixtures' ? 1680 : 480);
    expect(batch).toHaveLength(1);
    const edge = received.length;
    const pitch = attacks[Math.floor(edge / 2)];
    const down = edge % 2 === 0;
    if (down) {
      await ui.rerender(stage());
      locked(correct);
      expect(ui.getByText(`Play R ${targets[correct]}`)).toBeVisible();
    }
    host.send(batch);
    await ui.rerender(stage());
    const note = received[edge];
    expect(note).toMatchObject({ source: 'microphone', noteName: pitch, eventType: down ? 'note_on' : 'note_off' });
    expect(note.timestampMs).toBeLessThan(endMs);
    if (down) {
      onset = note.timestampMs;
      expect(run.microphoneReading).toEqual({ pitch: batch[0].midiNote, confidence: batch[0].confidence });
      if (pitch === targets[correct]) correct++;
      else {
        locked(correct);
        expect(ui.getByText(`Played ${pitch} · try R ${targets[correct]}`)).toBeVisible();
      }
    } else {
      expect(batch[0].durationMs).toBeCloseTo(note.timestampMs - onset);
    }
    const held = down && correct < 4 ? [batch[0].midiNote] : [];
    expect(ui.getByTestId('piano-keys').queryAll(n => n.type === 'SkCircle')).toHaveLength(held.length);
    expect(run.snapshot()).toMatchObject({ held, index: correct, progress: correct / 4, metrics: { correct } });
  }
  expect(received).toHaveLength(12);
  expect(run.snapshot()).toMatchObject({ phase: 'COMPLETED', metrics: { correct: 4, wrong: 2, missed: 0, extras: 0 } });
  expect(ui.queryByTestId('tile-runway')).toBeNull();
  off();
  expect(host.listeners()).toBe(0);
});

test('Wait aligns actual tile drawing, labels and active lights across octaves, hands and black keys', async () => {
  liveMappers();
  // 15 white keys, wide enough for sharp labels at the preset's 2x text scale.
  const lanes = [
    [48, 'C3', 40], [60, 'C4', 600], [61, 'C#4', 640], [62, 'D4', 680],
    [64, 'E4', 760], [66, 'F#4', 880], [67, 'G4', 920], [72, 'C5', 1160],
  ] as const;
  const piece: Song = {
    ...song, tempo: 100, tracks: [{
      id: 'piano', name: 'Piano', notes: lanes.map(([midiNote, id]) => ({
        id, midiNote, hand: midiNote < 60 ? 'left' : 'right', measure: 1,
        startBeat: midiNote === 72 ? 1 : 0, durationBeats: midiNote === 61 ? 0.5 : 1,
      })),
    }],
  };
  const lesson = createLesson(piece, { mode: 'wait', countInBeats: 0 });
  const stage = (frame: LessonSnapshot) => (
    <DesignProvider motion="low">
      <PracticeStage song={piece} events={lesson.events} snapshot={frame} view="tiles" labels="all" range={[48, 72]} />
    </DesignProvider>
  );
  const ui = await render(stage(lesson.start(0)));
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1200, height: 600 });
  await ui.rerender(stage(lesson.tick(10_000)));
  const runway = () => ui.getByTestId('tile-runway');
  const piano = () => ui.getByTestId('piano-keys');
  const lights = () => piano().queryAll(n => n.type === 'SkCircle').map(n => n.props.cx);
  const [strike] = runway().queryAll(n => n.type === 'SkRect' && n.props.height === 2);
  const tiles = () => visibleBodies(runway());
  const blocks = tiles();
  expect(blocks).toHaveLength(lanes.length);
  for (const [i, [pitch, label, center]] of lanes.entries()) {
    const { x, y, width, height, color } = blocks[i];
    const text = ui.getByText(label, { includeHiddenElements: true });
    const isSharp = label.includes('#');
    expect(text).toHaveStyle({ left: center - (isSharp ? 24 : 40), width: isSharp ? 48 : 80 });
    expect(x + width / 2).toBeCloseTo(center);
    expect(y + height).toBeCloseTo(strike.props.y - (pitch === 72 ? 50 : 0));
    expect(height).toBeCloseTo(pitch === 61 ? 25 : 50);
    expect(color).toBe(pitch === 48 ? theme.colors.violet : theme.colors.cyan);
  }
  expect(lights()).toEqual([]);
  await ui.rerender(stage(lesson.input(key(61, 10_010))));
  expect(lights()).toEqual([640]);
  expect(piano().queryAll(n => n.type === 'SkCircle')[0].props.style).toBe('stroke');
  await ui.rerender(stage(lesson.input(key(61, 10_020, 'note_off'))));
  expect(lights()).toEqual([]);
  for (const [pitch] of lanes.slice(0, -1)) lesson.input(key(pitch, 10_030));
  await ui.rerender(stage(lesson.tick(20_000)));
  expect(lights().sort((a, b) => a - b)).toEqual(lanes.slice(0, -1).map(lane => lane[2]));
  expect(ui.getByText('Play R C5')).toBeTruthy();
  expect(tiles()).toHaveLength(1);
  const { y, height } = tiles()[0];
  expect(y + height + noteTrack(runway()).props.transform.get()[0].translateY).toBeCloseTo(strike.props.y);
  await ui.rerender(stage(lesson.input(key(72, 20_010))));
  expect(lights()).toEqual([]);
  expect(ui.queryByTestId('tile-runway')).toBeNull();
});

test('the approved Aria MIDI draws two equal D4 voices and labels inside one key lane, with a single Wait grade', async () => {
  liveMappers();
  const piece = loadBundledArrangement('bach-aria-bwv-515--score');
  const host = replayPort();
  const run = new PracticeTransport(piece, { startIndex: 1, countInBeats: 0 }, host.port);
  run.play({ source: 'touch', sound: 'silent', metronome: false });
  const stage = () => (
    <DesignProvider motion="low">
      <PracticeStage song={piece} events={run.lesson.events} snapshot={run.snapshot()} transport={run}
        view="tiles" range={[60, 67]} />
    </DesignProvider>
  );
  const ui = await render(stage());
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 500, height: 600 });
  const runway = ui.getByTestId('tile-runway');
  const track = noteTrack(runway);
  const shift = track.props.transform.get()[0].translateY;
  const ink = rollCommands(track);
  const blocks = ink.bodies.filter(n => Math.abs(n.y + n.height + shift - 398) < 0.001);
  expect(blocks).toHaveLength(2);
  const [first, second] = blocks;
  expect(first.y).toBe(second.y);
  expect(first.height).toBeCloseTo(571.428 * 400 / 4800);
  expect(second.height).toBe(first.height);
  expect([first.color, second.color]).toEqual([theme.colors.cyan, theme.colors.violet]);
  const d4 = pianoGeometry([60, 67], 500, 200).byPitch.get(62)!;
  expect(first.x).toBeCloseTo(d4.center - d4.tileWidth / 2);
  expect(first.x + first.width).toBeLessThan(second.x);
  expect(second.x + second.width).toBeCloseTo(d4.center + d4.tileWidth / 2);
  const labels = ink.labels.filter(n => n.text === 'D4' && n.translateY > first.y && n.translateY < first.y + first.height);
  expect(labels).toHaveLength(2);
  for (const block of blocks) {
    const label = labels.find(n => n.translateX > block.x && n.translateX < block.x + block.width)!;
    expect(label.translateX).toBeCloseTo(block.x + block.width / 2);
  }
  await act(() => run.touch(62, true));
  expect(run.snapshot()).toMatchObject({ index: 2, metrics: { correct: 1, chords: { attempts: 0 } } });
  await act(() => run.pause());
});

test('all four views keep the real keyboard and a usable target cue', async () => {
  const ui = await render(<PracticeStage {...common} view="tiles" />);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 320, height: 404 });
  for (const view of ['tiles', 'score', 'both', 'keyboard'] as const) {
    await ui.rerender(<PracticeStage {...common} view={view} />);
    expect(ui.getByTestId('piano-keys')).toBeTruthy();
    expect(ui.getByText('Play R C4 E4')).toBeTruthy();
    expect(!!ui.queryByTestId('score-page')).toBe(view === 'score' || view === 'both');
    expect(!!ui.queryByTestId('tile-runway')).toBe(view === 'tiles' || view === 'both');
  }
});

function liveMappers() {
  // Native derived values keep their identity when their mapper changes. The Jest
  // mock normally snapshots the result, hiding updates to the outgoing recording.
  return jest.spyOn(Reanimated, 'useDerivedValue').mockImplementation(function useLiveValue<T>(compute: () => T) {
    const mapper = useRef(compute);
    useLayoutEffect(() => { mapper.current = compute; });
    const value = useSharedValue<T>(compute);
    return useMemo(() => ({ ...value, get: () => mapper.current() }), [value]);
  });
}

function displayFrames() {
  liveMappers();
  let frame: Parameters<typeof Reanimated.useFrameCallback>[0];
  jest.spyOn(Reanimated, 'useFrameCallback').mockImplementation(step => {
    frame = step;
    return { isActive: true, callbackId: 1, setActive: jest.fn() };
  });
  let last = 0;
  return (ms: number) => {
    frame({ timestamp: 5000 + ms, timeSinceFirstFrame: ms, timeSincePreviousFrame: ms - last });
    last = ms;
  };
}

test('a Demo clock sample keeps both Canvas recordings live until a musical cue changes', async () => {
  const host = replayPort();
  const run = new PracticeTransport(song, { mode: 'demo', countInBeats: 0 }, host.port);
  const draw = displayFrames();
  const look = selectLook('stardust');
  function Stage() {
    const frame = useSyncExternalStore(run.subscribe, run.snapshot);
    return <PracticeStage song={song} events={run.lesson.events} snapshot={frame} transport={run}
      range={[60, 67]} visualizer={look} view="tiles" />;
  }
  const ui = await render(<Stage />);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 500, height: 600 });
  const children = (panel: string) => ui.getByTestId(panel).queryAll(n => n.type === 'SkCanvas')[0].props.children;
  await act(() => run.play({ source: 'touch', sound: 'silent', metronome: false }));
  draw(0);
  const roll = children('tile-runway'), keys = children('piano-keys');
  const shift = noteTrack(ui.getByTestId('tile-runway')).props.transform;
  const before = shift.get()[0].translateY;
  host.at(90);
  await act(() => run.pulse());
  draw(90);
  expect(shift.get()[0].translateY).toBeGreaterThan(before);
  expect(children('tile-runway') === roll).toBe(true);
  expect(children('piano-keys') === keys).toBe(true);
  await act(() => run.pause());
});

test('an imported Demo crosses the top in the outgoing recording while JS misses the count-in handoff', async () => {
  const piece = loadBundledArrangement('beethoven-moonlight-sonata-op-27-2--score');
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'demo', countInBeats: 2 }, host.port);
  const timeline = makeTimeline(piece, run.lesson.events);
  const note = timeline.notes.find(n => n.startMs === 6000 && n.midiNote === 56)!;
  const draw = displayFrames();
  const look = selectLook('stardust', 'high');
  function Stage() {
    const frame = useSyncExternalStore(run.subscribe, run.displaySnapshot);
    return <PracticeStage song={piece} events={run.lesson.events} snapshot={frame} transport={run}
      view="tiles" visualizer={look} />;
  }
  const ui = await render(<Stage />);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1080, height: 608 });
  await act(() => run.play({ source: 'touch', sound: 'app', metronome: false }));
  const pulse = async (ms: number) => {
    host.at(ms);
    await act(() => run.pulse());
    draw(ms);
  };
  await pulse(16);
  await pulse(1983);
  const track = () => noteTrack(ui.getByTestId('tile-runway'));
  const shift = track().props.transform;
  const speed = 406 / 4800;
  const bodies = () => rollCommands(track()).bodies.filter(n =>
    Math.abs(n.y + n.height - (404 - note.startMs * speed)) < 1e-5);
  const [body] = bodies();
  expect(body).toBeDefined();
  expect(body.height).toBeCloseTo(note.durationMs * speed);
  const leading = () => body.y + body.height + shift.get()[0].translateY;
  expect(leading()).toBeLessThan(0);
  for (const at of [3217, 3233, 3333, 4099, 4250]) {
    draw(at);
    expect(leading()).toBeCloseTo(404 - (note.startMs - (at - 2000)) * speed);
    if (at === 3217) expect(leading()).toBeLessThan(0);
    if (at === 3233) expect(leading()).toBeGreaterThan(0);
  }
  const before = leading();
  await pulse(4250);
  expect(bodies()).toHaveLength(1);
  expect(bodies()[0]).toEqual(body);
  expect(track().props.transform).toBe(shift);
  expect(leading()).toBeCloseTo(before);
  expect(host.scores).toHaveLength(1);
  expect(run.decisionsSince(0)).toEqual([]);
  await act(() => run.pause());
});

test('a mounted Demo keeps admitting upcoming pitches when publication stops for longer than a runway', async () => {
  const piece = referenceScore();
  piece.tempo = 60;
  piece.totalMeasures = 10;
  piece.tracks[0].notes = [0, 10.3, 10.591667, 10.591667, 11.25, 22, 32].map((startBeat, i) => ({
    id: `stale-${i}`, startBeat, midiNote: [43, 31, 43, 44, 46, 47, 48][i], durationBeats: 0.511458,
    measure: Math.floor(startBeat / 4) + 1,
  }));
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'demo', countInBeats: 0 }, host.port);
  const draw = displayFrames();
  const look = selectLook('stardust', 'high');
  function Stage() {
    const frame = useSyncExternalStore(run.subscribe, run.displaySnapshot);
    return <PracticeStage song={piece} events={run.lesson.events} snapshot={frame} transport={run}
      view="tiles" range={[29, 83]} keyboardSize="large" visualizer={look} />;
  }
  const ui = await render(<Stage />);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1385, height: 711 });
  await act(() => run.play({ source: 'touch', sound: 'app', metronome: false }));
  const pulse = async (ms: number) => {
    host.at(ms);
    await act(() => run.pulse());
    draw(ms);
  };
  await pulse(1);
  await pulse(2999);
  const runway = ui.getByTestId('tile-runway');
  const outgoing = noteTrack(runway);
  const shift = outgoing.props.transform;
  const field = StyleSheet.flatten(runway.props.style);
  const speed = field.height / 4800;
  const line = field.height - 2;
  const key = pianoGeometry([29, 83], field.width, 711 - field.height).byPitch.get(43)!;
  const bottom = line - 10591.667 * speed;
  const height = 511.458 * speed;
  const g2 = () => rollCommands(outgoing).bodies.find(n =>
    Math.abs(n.x + n.width / 2 - key.center) < 1e-6 && Math.abs(n.y + n.height - bottom) < 1e-5);
  // The old 2 s recording omitted this voice. The same mounted picture
  // must bring it in while the transport and React are both silent.
  expect(g2()).toBeUndefined();
  const leading = () => {
    const body = g2()!;
    expect(body.height).toBeCloseTo(height);
    return body.y + body.height + shift.get()[0].translateY;
  };
  const light = () => {
    const halo = rollCommands(outgoing).lights.find(l =>
      Math.abs(l.translateX - key.center) < 1e-6 && Math.abs(l.translateY - (bottom - height / 2)) < 1e-5)!;
    return halo.translateY + halo.scaleY + shift.get()[0].translateY;
  };
  const first = -(bottom + 0.09 * height + 0.72 * key.tileWidth) / speed;
  draw(first - 1);
  expect(light()).toBeLessThan(0);
  draw(first + 1);
  expect(light()).toBeCloseTo(speed);
  expect(leading()).toBeLessThan(0);
  draw(5816);
  expect(leading()).toBeGreaterThan(0);
  expect(leading()).toBeLessThan(2);
  draw(10040);
  expect(leading()).toBeCloseTo(line - 551.667 * speed);
  const lever = ui.getByTestId('piano-keys').queryAll(n => n.type === 'SkRoundedRect' && n.props.height?.get &&
    Math.abs(n.props.x + n.props.width / 2 - key.center) < 0.001)[0].props.height;
  const rest = lever.get();
  draw(10660);
  expect(leading()).toBeCloseTo(line + 68.333 * speed);
  expect(lever.get()).toBeGreaterThan(rest);
  await pulse(10660);
  expect(noteTrack(runway).props.transform).toBe(shift);
  expect(leading()).toBeCloseTo(line + 68.333 * speed);
  draw(11220);
  expect(lever.get()).toBeCloseTo(rest);
  expect(host.scores).toHaveLength(1);
  expect(run.decisionsSince(0)).toEqual([]);
  await act(() => run.pause());
});

test('the automatic camera prepares a distant leap before its light enters, even across a silent transport', async () => {
  const piece = referenceScore();
  piece.tempo = 60;
  piece.totalMeasures = 7;
  piece.tracks[0].notes = [[0, 36, 10], [8.25, 96, 1], [22, 42, 1]].map(([startBeat, midiNote, durationBeats], i) => ({
    id: `leap-${i}`, startBeat, midiNote, durationBeats, measure: Math.floor(startBeat / 4) + 1,
  }));
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'demo', countInBeats: 0 }, host.port);
  const draw = displayFrames();
  const look = selectLook('stardust', 'high');
  function Stage() {
    const frame = useSyncExternalStore(run.subscribe, run.displaySnapshot);
    return <PracticeStage song={piece} events={run.lesson.events} snapshot={frame} transport={run}
      view="tiles" keyboardZoom="focused" visualizer={look} />;
  }
  const ui = await render(<Stage />);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 600 });
  await act(() => run.play({ source: 'touch', sound: 'app', metronome: false }));
  host.at(1);
  await act(() => run.pulse());
  draw(1);
  const runway = ui.getByTestId('tile-runway');
  const outgoing = noteTrack(runway);
  const body = (onset: number) => {
    const tile = rollCommands(outgoing).bodies.find(b => Math.abs(b.y + b.height - (398 - onset / 12)) < 1e-4);
    expect(tile).toBeDefined();
    return tile!;
  };
  const shift = () => outgoing.props.transform.get()[0].translateY;
  const front = (onset: number) => {
    const tile = body(onset);
    return tile.y + tile.height + shift();
  };
  const checkEntry = (onset: number) => {
    const tile = body(onset);
    const halo = () => rollCommands(outgoing).lights.find(l =>
      Math.abs(l.translateY - (tile.y + tile.height / 2)) < 1e-5 && Math.abs(l.scaleX - 1.24 * tile.width) < 1e-5)!;
    const entry = onset - (398 + 0.09 * tile.height + 0.72 * tile.width) * 12;
    draw(entry - 1);
    expect(halo().translateY + halo().scaleY + shift()).toBeLessThan(0);
    draw(entry + 1);
    expect(halo().translateY + halo().scaleY + shift()).toBeCloseTo(1 / 12);
    expect(front(onset)).toBeLessThan(0);
    draw(onset - 398 * 12 + 1);
    expect(front(onset)).toBeCloseTo(1 / 12);
  };
  draw(1000);
  checkEntry(8250);
  draw(8250);
  expect(front(8250)).toBeCloseTo(398);
  expect(front(0)).toBeGreaterThan(398);
  draw(15000);
  checkEntry(22000);
  expect(host.scores).toHaveLength(1);
  expect(run.decisionsSince(0)).toEqual([]);
  await act(() => run.pause());
});

function pedalLeap() {
  const piece = referenceScore();
  piece.totalMeasures = 7;
  piece.tracks[0].notes = [36, 96, 96].map((midiNote, i) => ({
    midiNote, id: `step-${i}`, startBeat: 12 * i, measure: 3 * i + 1, durationBeats: 0.25,
  }));
  piece.tracks[0].pedals = [{ startBeat: 0.1, down: true }, { startBeat: 3.25, down: false }];
  return piece;
}

test('a Demo finger can span the last camera turn, pause and recover before the next top entry', async () => {
  const piece = pedalLeap();
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'demo', countInBeats: 0 }, host.port);
  const draw = displayFrames();
  const look = selectLook('stardust', 'high');
  const options = { source: 'touch', sound: 'app', metronome: false } as const;
  function Stage() {
    const frame = useSyncExternalStore(run.subscribe, run.displaySnapshot);
    return <PracticeStage song={piece} events={run.lesson.events} snapshot={frame} transport={run}
      view="tiles" visualizer={look} onZoom={jest.fn()} onKey={run.touch} />;
  }
  const ui = await render(<Stage />);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 600 });
  await act(() => run.play(options));
  const pulse = async (ms: number) => {
    host.at(ms);
    await act(() => run.pulse());
    draw(ms);
  };
  await pulse(0);
  const keys = ui.getByTestId('piano-keys');
  const runway = ui.getByTestId('tile-runway');
  const matrix = (panel: typeof keys) => panel.queryAll(n => n.type === 'SkGroup' && n.props.matrix?.get)[0].props.matrix;
  const pan = matrix(keys);
  expect(matrix(runway)).toBe(pan);
  const start = pan.get();
  await pulse(3000);
  expect(run.snapshot().held).toEqual([36]);
  expect(pan.get()).toEqual(start);
  const finger = { nativeEvent: { identifier: 1, locationX: 650, locationY: 150 } };
  await fireEvent(keys, 'touchStart', finger);
  await pulse(9000);
  await fireEvent(keys, 'touchMove', finger);
  expect(pan.get()).toEqual(start);
  expect(host.touches).toHaveLength(1);
  expect(ui.getByLabelText(/Higher notes\. Next right hand C7/)).toBeVisible();
  await fireEvent(keys, 'touchEnd', finger);
  expect(host.touches.map(t => [t.pitch, t.velocity])).toEqual([[host.touches[0].pitch, 90], [host.touches[0].pitch, 0]]);
  expect(ui.getByText('Follow paused')).toBeVisible();
  expect(roll(runway).bodies).toHaveLength(0);
  await act(() => run.pause());
  host.at(11000);
  draw(11000);
  expect(pan.get()).toEqual(start);
  await act(() => run.play(options));
  draw(11000);
  await pulse(14100);
  expect(pan.get()).toEqual(start);
  expect(roll(runway).bodies).toHaveLength(0);
  draw(14900);
  const halfway = pan.get();
  expect(halfway[2]).toBeLessThan(start[2]);
  await pulse(16000);
  const end = pan.get();
  expect(end[2]).toBeLessThan(halfway[2]);
  expect(ui.queryByText('Follow paused')).toBeNull();
  const track = noteTrack(runway);
  const bottom = () => {
    const [body] = rollCommands(track).bodies;
    return body.y + body.height + track.props.transform.get()[0].translateY;
  };
  draw(21223);
  expect(bottom()).toBeLessThan(0);
  draw(21225);
  expect(bottom()).toBeCloseTo(1 / 12);
  await pulse(22000);
  await act(() => run.pause());
  await act(() => run.seekMeasure(1));
  expect(matrix(keys).get()).toEqual(start);
  expect(run.decisionsSince(0)).toHaveLength(0);
});

test('pedal-only input pins the practice camera and manual reset can override the wait for a gap', async () => {
  liveMappers();
  const piece = pedalLeap();
  const { events } = createLesson(piece, {});
  const renderAt = (beat: number, held: number[]) => (
    <PracticeStage view="tiles" song={piece} events={events} onZoom={jest.fn()}
      snapshot={{ ...snapshot, beat, boundaryBeat: beat, tempo: 60, current: events[1], held, pressed: [] }} />
  );
  const ui = await render(renderAt(2, [36]));
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 600 });
  const runway = ui.getByTestId('tile-runway');
  await ui.rerender(renderAt(9, [36]));
  expect(roll(runway).bodies).toHaveLength(0);
  await ui.rerender(renderAt(9, []));
  expect(ui.getByText('Follow paused')).toBeVisible();
  const press = (name: string) => fireEvent.press(ui.getByRole('button', { name }));
  await press('Keyboard zoom');
  await press('Reset to song range');
  await press('Close keyboard zoom');
  expect(ui.queryByText('Follow paused')).toBeNull();
  expect(roll(runway).labels.map(n => n.text).join('')).toBe('C7');
});

test('a section count-in prepares the destination tempo, including across pause and resume', async () => {
  const piece = referenceScore();
  piece.tempo = 30;
  piece.tempoChanges = [{ startBeat: 16, tempo: 240 }];
  piece.totalMeasures = 7;
  piece.tracks[0].notes = [0, 16, 17, 26].map((startBeat, i) => ({
    id: `section-${i}`, midiNote: 60 + i, durationBeats: 1, startBeat, measure: Math.floor(startBeat / 4) + 1,
  }));
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'demo', fromMeasure: 5, countInBeats: 8 }, host.port);
  const draw = displayFrames();
  const options = { source: 'touch', sound: 'silent', metronome: false } as const;
  function Stage() {
    const frame = useSyncExternalStore(run.subscribe, run.displaySnapshot);
    return <PracticeStage song={piece} events={run.lesson.events} snapshot={frame} transport={run} view="tiles" />;
  }
  const ui = await render(<Stage />);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 600 });
  await act(() => run.play(options));
  draw(0);
  const initial = noteTrack(ui.getByTestId('tile-runway'));
  const shift = initial.props.transform;
  const tiles = rollCommands(initial).bodies;
  expect(tiles).toHaveLength(3);
  const bottom = () => tiles[0].y + tiles[0].height + shift.get()[0].translateY;
  expect(bottom()).toBeCloseTo(398 - 2000 / 12);
  host.at(500);
  await act(() => run.pause());
  draw(3500);
  expect(bottom()).toBeCloseTo(398 - 1500 / 12);
  host.at(3500);
  await act(() => run.play(options));
  draw(3500);
  expect(bottom()).toBeCloseTo(398 - 1500 / 12);
  draw(5000);
  expect(bottom()).toBeCloseTo(398);
  await act(() => run.pause());
});

test('Concert keeps the imported score, key travel and roll time live while a finger stops a zoom halfway', async () => {
  const draw = displayFrames();
  const piece = parseMusicFile({ id: 'zoom', name: 'zoom.mid', bytes: smf([
    0, 0x90, 60, 85, 0, 61, 100, 0x83, 0, 60, 0, 0, 61, 0, 96, 0xff, 47, 0,
  ]) });
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'demo', countInBeats: 0 }, host.port);
  const look = selectLook('classic');
  const width = 1280;
  const start = pianoGeometry(fitRange(piece.tracks[0].notes, width, false), width, 200);
  const full = pianoGeometry(fullPiano, width, 200);
  const camera = pianoCamera(full);
  const immediate = Reanimated.withTiming;
  let interrupt = true;
  jest.spyOn(Reanimated, 'withTiming').mockImplementation((value, config, finish) => {
    if (interrupt && typeof value === 'object' && 'first' in value) {
      interrupt = false;
      expect(value).toEqual(full.frame);
      return { first: (start.frame.first + full.frame.first) / 2, count: (start.frame.count + full.frame.count) / 2 };
    }
    return immediate(value, config, finish);
  });
  function Stage() {
    const frame = useSyncExternalStore(run.subscribe, run.displaySnapshot);
    const [zoom, setZoom] = useState<KeyboardZoom>('fit');
    return <PracticeStage song={piece} events={run.lesson.events} snapshot={frame} view="tiles" visualizer={look}
      transport={run} keyboardZoom={zoom} onZoom={setZoom} onKey={run.touch} />;
  }
  const ui = await render(<Stage />);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width, height: 600 });
  const press = (name: string) => fireEvent.press(ui.getByRole('button', { name }));
  const keys = () => ui.getByTestId('piano-keys');
  const roll = () => ui.getByTestId('tile-runway');
  const edge = (center: number) => keys().queryAll(n => n.type === 'SkRoundedRect' && n.props.height?.get &&
    Math.abs(n.props.x + n.props.width / 2 - center) < 0.001)[0].props.height.get();
  const rest = edge(start.byPitch.get(60)!.center);
  await act(() => run.play({ source: 'touch', sound: 'app', metronome: false }));
  draw(0);
  host.at(400);
  await act(() => run.pulse());
  draw(400);
  const before = edge(start.byPitch.get(60)!.center);
  expect(before).toBeGreaterThan(rest);
  const shift = noteTrack(roll()).props.transform;
  const height = rollCommands(noteTrack(roll())).bodies[0].height;
  await press('Keyboard zoom');
  await press('Full Keyboard');
  const motion = (panel: ReturnType<typeof keys>) => panel.queryAll(n => n.type === 'SkGroup' && n.props.matrix?.get)[0].props.matrix;
  const pan = motion(keys());
  expect(motion(roll())).toBe(pan);
  const mid = pan.get();
  for (const panel of [roll(), keys()]) {
    const matrices = panel.queryAll(n => n.type === 'SkGroup' && Array.isArray(n.props.matrix)).map(n => n.props.matrix);
    expect(matrices).toContainEqual(full.toColumns);
  }
  const bodies = rollCommands(noteTrack(roll())).bodies;
  expect(bodies).toHaveLength(2);
  for (const [i, pitch] of [60, 61].entries()) {
    const key = full.byPitch.get(pitch)!;
    expect(bodies[i].x + bodies[i].width / 2).toBeCloseTo(key.center);
    expect(bodies[i].height).toBe(height);
  }
  expect(edge(full.byPitch.get(60)!.center)).toBeCloseTo(before);
  const cap = projectedKey(full.byPitch.get(61)!, full.toColumns, mid);
  const point = labelFrame(cap, 42, 0, camera);
  const finger = { nativeEvent: { identifier: 1, locationX: point.left + point.width / 2, locationY: point.top } };
  await fireEvent(keys(), 'touchStart', finger);
  await press('Pan higher');
  await fireEvent(keys(), 'touchMove', finger);
  expect(motion(keys()).get()).toEqual(mid);
  expect(host.touches.map(n => [n.pitch, n.velocity])).toEqual([[61, 90]]);
  host.at(700);
  await act(() => run.pulse());
  draw(700);
  expect(noteTrack(roll()).props.transform).toBe(shift);
  expect(shift.get()[0].translateY).toBeCloseTo(height * 700 / 2000);
  await fireEvent(keys(), 'touchEnd', finger);
  expect(host.touches.map(n => [n.pitch, n.velocity])).toEqual([[61, 90], [61, 0]]);
  await press('Reset to song range');
  expect(edge(start.byPitch.get(60)!.center)).toBeCloseTo(before);
  expect(host.scores).toHaveLength(1);
  expect(run.snapshot()).toMatchObject({ elapsedMs: 700, pressed: [60, 61], metrics: { correct: 0, wrong: 0 } });
  await act(() => run.pause());
});

test('the first pan frame preloads the next sharp without painting half a tile or cap over its edge cue', async () => {
  liveMappers();
  const immediate = Reanimated.withTiming;
  jest.spyOn(Reanimated, 'withTiming').mockImplementation((value, config, finish) =>
    typeof value === 'object' && 'first' in value ? windowFor(59, 81) : immediate(value, config, finish));
  const notes = [81, 82].map((midiNote, i) => ({
    id: `edge-${i}`, midiNote, startBeat: 24, durationBeats: 1, measure: 7,
  }));
  const piece = { ...song, tracks: [{ ...song.tracks[0], notes }] };
  const { events } = createLesson(piece, {});
  const state = { ...snapshot, beat: 24, boundaryBeat: 24, current: events[0] };
  const ui = await render(
    <PracticeStage song={piece} events={events} snapshot={state} view="tiles" range={[59, 81]} onZoom={jest.fn()} />,
  );
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 800, height: 1040 });
  const track = () => noteTrack(ui.getByTestId('tile-runway'));
  const first = rollCommands(track()).bodies[0];
  const label = () => {
    const row = rollCommands(track()).labels.find(n => n.text === 'A5')!;
    return [row.translateX, row.translateY, row.scaleX, row.scaleY];
  };
  const before = label();
  await fireEvent.press(ui.getByRole('button', { name: 'Keyboard zoom' }));
  await fireEvent.press(ui.getByRole('button', { name: 'Pan higher' }));
  const { bodies, labels } = rollCommands(track());
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({ x: first.x, y: first.y, width: first.width, height: first.height, mask: 'M0 0Z' });
  expect(labels.map(n => n.text).join('')).toBe('A5');
  expect(label()).toEqual(before);
  const center = first.x + first.width / 2 + first.width / (2 * 0.94);
  const [cap] = ui.getByTestId('piano-keys').queryAll(n => n.type === 'SkGroup' && n.props.clip?.get &&
    n.queryAll(child => child.type === 'SkRoundedRect' && child.props.height?.get &&
      Math.abs(child.props.x + child.props.width / 2 - center) < 1e-5).length > 0);
  expect(cap.props.clip.get().width).toBe(0);
  expect(ui.getByLabelText(/Higher notes\. Now right hand A sharp 5/)).toBeVisible();
});

test('off-screen held and next notes keep their hand, direction and real pitch through manual zoom', async () => {
  const notes = ([0, 127, 10, 110] as const).map((midiNote, i) => ({
    id: `voice-${i}`, midiNote, startBeat: i < 2 ? 0 : 1, durationBeats: 2, measure: 1,
    hand: i % 2 ? 'right' as const : 'left' as const,
  }));
  const piece = { ...song, tracks: [{ ...song.tracks[0], notes }] };
  const { events } = createLesson(piece, {});
  const state = { ...snapshot, current: events[0], held: [0, 127], pressed: [127] };
  const ui = await render(
    <PracticeStage song={piece} events={events} snapshot={state} view="tiles" keyboardZoom="full" onZoom={jest.fn()} />,
  );
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 800, height: 1040 });
  expect(ui.getByLabelText(/Lower notes\. Held left hand C-1\. Next left hand A sharp -1/)).toBeVisible();
  expect(ui.getByLabelText(/Higher notes\. Held right hand G9\. Next right hand D8/)).toBeVisible();
  const press = (name: string) => fireEvent.press(ui.getByRole('button', { name }));
  await press('Keyboard zoom');
  await press('Zoom out');
  await press('Zoom out');
  expect(ui.getByLabelText(/Keyboard C-1–G9$/)).toBeVisible();
  expect(ui.queryByTestId('lower-notes')).toBeNull();
  expect(ui.queryByTestId('higher-notes')).toBeNull();
  expect(roll(ui.getByTestId('tile-runway')).bodies).toHaveLength(4);
  await press('Full Keyboard');
  expect(ui.getByTestId('lower-notes')).toBeVisible();
  expect(ui.getByTestId('higher-notes')).toBeVisible();
});

test('a cropped embedded MIDI preview still announces both edges outside the runway', async () => {
  const piece = referenceScore();
  piece.tempo = 60;
  piece.tracks[0].hand = 'both';
  piece.tracks[0].notes = [38, 60, 46, 72].map((midiNote, i) => ({
    id: `edge-${i}`, startBeat: i < 2 ? 0 : 1, durationBeats: 1, measure: 1, midiNote,
    hand: midiNote < 60 ? 'left' : 'right',
  }));
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'demo', countInBeats: 0 }, host.port);
  run.play({ source: 'touch', sound: 'app', metronome: false });
  host.at(300);
  run.pulse();
  const ui = await render(<PracticeStage song={piece} events={run.lesson.events} transport={run}
    snapshot={run.displaySnapshot()} view="tiles" embeddedPreview range={[48, 71]} />);
  const field = ui.getByTestId('practice-stage');
  await fireEvent.layout(field, { width: 720, height: 288 });
  const strip = ui.getByTestId('edge-cues');
  expect(within(strip).getByLabelText(/Lower notes\. Held left hand D2\. Next left hand A sharp 2/)).toBeVisible();
  expect(within(strip).getByLabelText(/Higher notes\. Next right hand C5/)).toBeVisible();
  expect(within(field).queryByTestId('edge-cues')).toBeNull();
  expect(strip).not.toHaveStyle({ position: 'absolute' });
  expect(roll(ui.getByTestId('tile-runway')).labels.map(n => n.text)).toContain('C4');
  await act(() => run.pause());
});

test('changing the edge cue cannot uncover a descending note partway down the runway', async () => {
  liveMappers();
  const notes = [[33, 0, 1], [45, 1, 1], [103, 1, 1], [50, 5.25, 0.25]].map(([midiNote, startBeat, durationBeats]) => ({
    id: `cue-${midiNote}`, midiNote, startBeat, durationBeats, measure: startBeat < 4 ? 1 : 2,
  }));
  const piece = { ...song, tempo: 60, tracks: [{ ...song.tracks[0], notes }] };
  const { events } = createLesson(piece, {});
  const stage = (beat: number, held: number[]) => (
    <PracticeStage song={piece} events={events} view="tiles" range={[48, 98]} onZoom={jest.fn()}
      snapshot={{ ...snapshot, tempo: 60, beat, boundaryBeat: beat, held, current: null }} />
  );
  const ui = await render(stage(0.984, [33]));
  const field = ui.getByTestId('practice-stage');
  await fireEvent.layout(field, { width: 1280, height: 600 });
  const track = () => noteTrack(ui.getByTestId('tile-runway'));
  const body = () => rollCommands(track()).bodies[0];
  const d3 = body();
  const bottom = () => d3.y + d3.height + track().props.transform.get()[0].translateY;
  const before = bottom();
  expect(before).toBeGreaterThan(d3.height);
  expect(before).toBeLessThan(48);
  expect(ui.getByLabelText(/Lower notes\. Held right hand A1\. Next right hand A2/)).toBeVisible();
  expect(within(field).queryByTestId('lower-notes')).toBeNull();
  expect(within(field).queryByTestId('higher-notes')).toBeNull();
  await ui.rerender(stage(1, [45]));
  expect(ui.getByLabelText(/Lower notes\. Held right hand A2/)).toBeVisible();
  expect(body()).toEqual(d3);
  expect(bottom() - before).toBeCloseTo(16 * 400 / 4800);
  await fireEvent.layout(field, { width: 360, height: 640 });
  await fireEvent.press(ui.getByRole('button', { name: 'Keyboard zoom' }));
  expect(ui.getByTestId('lower-notes')).toBeVisible();
  expect(ui.getByTestId('higher-notes')).toBeVisible();
  expect(within(field).queryByTestId('lower-notes')).toBeNull();
  expect(within(field).queryByTestId('higher-notes')).toBeNull();
});

test('imported Demo: a short C, one-second E and four-second G keep their own bodies, levers and release times', async () => {
  const piece = parseMusicFile({ id: 'levers', name: 'levers.mid', bytes: smf([
    0, 0x90, 60, 80, 0, 64, 90, 0, 67, 100,
    48, 60, 0, 48, 60, 95, 48, 60, 0, 48, 64, 0,
    0x84, 64, 67, 0, 96, 0xff, 0x2f, 0,
  ]) });
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'demo', countInBeats: 1 }, host.port);
  const playback = { source: 'touch', sound: 'app', metronome: false } as const;
  const play = jest.spyOn(host.port, 'startScore');
  const draw = displayFrames();
  const look = selectLook('stardust');
  function Stage() {
    const frame = useSyncExternalStore(run.subscribe, run.displaySnapshot);
    return <PracticeStage song={piece} events={run.lesson.events} snapshot={frame} transport={run}
      range={[60, 67]} visualizer={look} view="tiles" />;
  }
  const ui = await render(<Stage />);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 500, height: 600 });
  const runway = () => ui.getByTestId('tile-runway');
  const edge = (x: number) => ui.getByTestId('piano-keys').queryAll(n => n.type === 'SkRoundedRect' &&
    Math.abs(n.props.x + n.props.width / 2 - x) < 0.001 && n.props.height?.get)[0].props.height.get();
  const levers = () => [edge(50), edge(250), edge(450)];
  const rest = levers();
  const advance = async (ms: number) => {
    host.at(ms);
    await act(() => run.pulse());
    draw(ms);
  };
  expect(play).not.toHaveBeenCalled();
  await act(() => run.play(playback));
  draw(0);
  await advance(490);
  expect(levers()).toEqual(rest);
  const initial = noteTrack(runway());
  const [c, e, g, repeat] = rollCommands(initial).bodies;
  expect([c, e, g, repeat].map(b => b.height)).toEqual([250, 1000, 4000, 250].map(ms => ms * (400 / 4800)));
  const body = (elapsed: number) => {
    const track = noteTrack(runway());
    expect(track.props.transform).toBe(initial.props.transform);
    const current = rollCommands(track).bodies.find(n => n.x === g.x)!;
    expect(current.opacity ?? 1).toBe(1);
    expect(current.color).toBe(g.color);
    const top = current.y + track.props.transform.get()[0].translateY;
    expect(top).toBeCloseTo(398 - (4000 - elapsed) * 400 / 4800);
    expect(Math.min(398, top + current.height)).toBeCloseTo(398);
  };
  await advance(500);
  body(0);
  expect(play.mock.calls).toHaveLength(1);
  expect(play.mock.calls[0][0].notes.map(n => [n.midiNote, n.velocity, n.startMs, n.endMs])).toEqual([
    [60, 80, 0, 250], [64, 90, 0, 1000], [67, 100, 0, 4000], [60, 95, 500, 750],
  ]);
  draw(560);
  const pressed = levers();
  pressed.forEach((y, i) => expect(y).toBeGreaterThan(rest[i]));
  expect(edge(150)).toBe(rest[0]);
  await advance(749);
  body(249);
  expect(levers()).toEqual(pressed);
  draw(875);
  expect(levers()).toEqual([rest[0], pressed[1], pressed[2]]);
  await advance(1000);
  draw(1070);
  expect(edge(50)).toBeGreaterThan(pressed[0]);
  await advance(1500);
  body(1000);
  draw(1650);
  expect(levers()).toEqual([rest[0], rest[1], pressed[2]]);
  await advance(2500);
  body(2000);
  await act(() => run.pause());
  draw(7500);
  body(2000);
  expect(edge(450)).toBe(pressed[2]);
  host.at(7500);
  await act(() => run.play(playback));
  draw(7500);
  body(2000);
  expect(play.mock.calls[1][0].positionMs).toBe(2000);
  await advance(8500);
  body(3000);
  await advance(9499);
  body(3999);
  expect(edge(450)).toBe(pressed[2]);
  await advance(9500);
  expect(visibleBodies(runway())).toHaveLength(0);
  const trailing = roll(runway()).lights.find(l => l.translateX === 450)!;
  expect(trailing.translateY + noteTrack(runway()).props.transform.get()[0].translateY).toBeCloseTo(398);
  expect(trailing.scaleY).toBeGreaterThan(0);
  draw(9650);
  expect(levers()).toEqual(rest);
  expect(run.decisionsSince(0)).toEqual([]);
  expect(run.snapshot().metrics).toMatchObject({ correct: 0, missed: 0, wrong: 0 });
  await act(() => run.pause());
});

test.each([
  { mode: 'demo', firstFrame: true }, { mode: 'demo', firstFrame: false },
  { mode: 'continuous', firstFrame: true }, { mode: 'continuous', firstFrame: false },
] as const)('$mode keeps the four-second C under 40 quick Ds across a stall (initial contact drawn: $firstFrame)',
async ({ mode, firstFrame }) => {
  const piece = parseMusicFile({ id: 'dense', name: 'dense.mid', bytes: smf(
    [0, 0x90, 60, 96, 0x8b, 32, 60, 0, 0, 0xff, 0x2f, 0],
    [...Array.from({ length: 40 }, (_, i) => [i ? 3 : 6, 0x91, 62, 92, 3, 62, 0]).flat(), 0, 0xff, 0x2f, 0],
    [0, 0xff, 0x51, 3, 7, 0xa1, 32, 96, 0xff, 0x51, 3, 3, 0xd0, 0x90, 0, 0xff, 0x2f, 0],
  ) });
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode, countInBeats: 0 }, host.port);
  const draw = displayFrames();
  const contact = jest.spyOn(effects, 'drawContact');
  const settings = selectLook('stardust');
  const edges = makeTimeline(piece).notes.flatMap(n => [
    { ...key(n.midiNote, n.startMs), source: 'midi' as const },
    { ...key(n.midiNote, n.startMs + n.durationMs, 'note_off'), source: 'midi' as const },
  ]).sort((a, b) => a.timestampMs - b.timestampMs);
  function Stage() {
    const frame = useSyncExternalStore(run.subscribe, run.displaySnapshot);
    return <PracticeStage song={piece} events={run.lesson.events} snapshot={frame} transport={run}
      range={[60, 67]} visualizer={settings} view="tiles" />;
  }
  const ui = await render(<Stage />);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 500, height: 600 });
  const lever = () => ui.getByTestId('piano-keys').queryAll(n => n.type === 'SkRoundedRect' &&
    Math.abs(n.props.x + n.props.width / 2 - 50) < 0.001 && n.props.height?.get)[0].props.height.get();
  const rest = lever();
  await act(() => run.play({ source: 'midi', sound: 'silent', metronome: false }));
  let previous = -1;
  const advance = async (ms: number) => {
    await act(() => {
      if (mode === 'continuous') host.send(edges.filter(e => e.timestampMs > previous && e.timestampMs <= ms));
      host.at(ms);
      run.pulse();
    });
    previous = ms;
    draw(ms);
  };
  // The tempo doubles at 500 ms. The stall can span the very first draw.
  for (const [ms, groups] of [[100, 4], [730, 24], [900, 24], [3200, 1]]) {
    if (!firstFrame && ms === 100) continue;
    await advance(ms);
    expect(run.snapshot().tempo).toBe(ms < 500 ? 120 : 240);
    expect(lever()).toBeGreaterThan(rest);
    const runway = ui.getByTestId('tile-runway');
    const track = noteTrack(runway);
    const body = rollCommands(track).bodies.find(n => n.height > 300)!;
    const top = body.y + track.props.transform.get()[0].translateY;
    const rail = runway.queryAll(n => n.type === 'SkRect' && n.props.height === 2)[0].props.y;
    expect(body.x + body.width / 2).toBeCloseTo(50);
    expect(top).toBeCloseTo(rail - (4000 - ms) * 400 / 4800);
    expect(Math.min(top + body.height, rail)).toBeCloseTo(rail);
    const strips: number[] = [];
    runway.queryAll(n => n.type === 'SkPicture').at(-1)!.props.picture.get().record({
      drawRect(rect: { x: number; width: number; y: number; height: number }) {
        if (rect.x <= 50 && rect.x + rect.width >= 50 && rect.height > 0) strips.push(rect.y + rect.height);
      },
    });
    const plan = contact.mock.calls.at(-1)?.[1];
    expect(plan?.chords).toHaveLength(groups);
    expect(strips).toContain(rail);
  }
  expect(run.snapshot().metrics.correct).toBe(mode === 'demo' ? 0 : 41);
  await act(() => run.pause());
});

test('an older Skia recording still puts G4 at the correct height while the next beat commits', async () => {
  const derived = liveMappers();
  let tick: Parameters<typeof Reanimated.useFrameCallback>[0];
  const driver = jest.spyOn(Reanimated, 'useFrameCallback').mockImplementation(step => {
    tick = step;
    return { isActive: true, callbackId: 1, setActive: jest.fn() };
  });
  const piece = validationSong();
  try {
    for (const mode of ['wait', 'continuous'] as const) {
      const lesson = createLesson(piece, { mode, countInBeats: 2 });
      const stage = (frame: LessonSnapshot) => (
        <PracticeStage song={piece} events={lesson.events} snapshot={frame} view="tiles" range={[36, 96]} />
      );
      const ui = await render(stage(lesson.start(0)));
      await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 548 });
      const record = () => {
        const runway = ui.getByTestId('tile-runway');
        const { y, height } = roll(runway).bodies.at(-1)!;
        const transform = noteTrack(runway).props.transform;
        return () => 196 + y + height / 2 + (transform?.get()[0].translateY ?? 0);
      };
      const advance = async (ms: number) => {
        await ui.rerender(stage(lesson.tick(ms)));
        tick({ timestamp: ms, timeSinceFirstFrame: ms, timeSincePreviousFrame: 16 });
      };
      // Same G4 lane as 838ba7f: count-in, after C4, after D4. Continuous
      // crosses those same integer beats without ever stopping the playhead.
      for (const [i, lead] of [370, 390, 257].entries()) {
        const arrival = 1200 + i * 600;
        await advance(arrival - lead);
        const outgoing = record();
        const before = outgoing();
        await advance(arrival);
        const incoming = record()();
        expect(incoming).toBeCloseTo(556 - (3.5 - i) * 362 / 7);
        expect(outgoing()).toBeGreaterThanOrEqual(before);
        expect(outgoing()).toBeCloseTo(incoming);
        if (mode === 'wait' && i < 2) lesson.input(key([60, 62][i], arrival));
      }
      await ui.unmount();
    }
  } finally {
    driver.mockRestore();
    derived.mockRestore();
  }
});

test('Low effects keeps synchronized sub-beat travel without publishing React frames; Reduced opts out', async () => {
  const host = replayPort();
  const piece = validationSong();
  const run = new PracticeTransport(piece, { countInBeats: 2 }, host.port);
  const timeline = makeTimeline(piece, run.lesson.events);
  const geometry = pianoGeometry([36, 96], 1280, 180);
  const control = { isActive: false, callbackId: 1, setActive: jest.fn() };
  let frame: Parameters<typeof Reanimated.useFrameCallback>[0];
  const driver = jest.spyOn(Reanimated, 'useFrameCallback').mockImplementation(step => { frame = step; return control; });
  try {
    run.play({ source: 'touch', sound: 'silent', metronome: false });
    const { result, rerender } = await renderHook((motion: 'low' | 'reduced') => {
      const sample = useSyncExternalStore(run.subscribe, run.displaySnapshot);
      return usePlayhead(sample, motion, timeline, geometry, 400, undefined, run);
    }, { initialProps: 'low' as const });
    expect(control.setActive).toHaveBeenLastCalledWith(true);
    const draw = (ms: number) => frame({ timestamp: ms, timeSinceFirstFrame: ms, timeSincePreviousFrame: 16 });
    draw(0);
    draw(450);
    expect(result.current.playhead.get()).toBeCloseTo(-1.25);
    draw(1700);
    expect(result.current.playhead.get()).toBe(0);
    await rerender('reduced');
    expect(control.setActive).toHaveBeenLastCalledWith(false);
    expect(result.current.playhead.get()).toBe(-2);
  } finally {
    driver.mockRestore();
  }
});

test('a running ten-second jump resets the score cursor, roll, impacts and held-key travel before another frame', async () => {
  const host = replayPort();
  const piece = referenceScore();
  const run = new PracticeTransport(piece, { mode: 'continuous', countInBeats: 0, tempo: 27 }, host.port);
  const timeline = makeTimeline(piece, run.lesson.events);
  const geometry = pianoGeometry([36, 96], 1080, 180);
  const settings = selectLook('crystal');
  const { result } = await renderHook(() => {
    const sample = useSyncExternalStore(run.subscribe, run.displaySnapshot);
    return usePlayhead(sample, 'full', timeline, geometry, 400, settings, run);
  });
  await act(() => run.play({ source: 'midi', sound: 'app', metronome: false }));
  await act(() => host.send([{ ...key(60, 0), source: 'midi' }]));
  expect(result.current.scene?.held).toEqual([60]);
  expect(result.current.scene?.admitted.size).toBe(1);
  await act(() => run.seekBy(10));
  expect(result.current.windowPosition).toBeCloseTo(4.5);
  expect(result.current.playhead.get()).toBeCloseTo(4.5);
  expect(result.current.positionMs.get()).toBeCloseTo(4500);
  expect(result.current.travel?.tracks.get()).toEqual({});
  expect(result.current.scene?.held).toEqual([]);
  expect(result.current.scene?.admitted.size).toBe(0);
  expect(result.current.scene?.bursts.get()).toEqual([]);
  await act(() => run.pause());
  await act(() => run.seekBy(-10));
  expect(result.current.playhead.get()).toBe(0);
  expect(result.current.positionMs.get()).toBe(0);
});

test('the outgoing picture receives accepted taps before React commits and freezes across pause without replay', async () => {
  const host = replayPort();
  const piece = validationSong();
  const run = new PracticeTransport(piece, { countInBeats: 0 }, host.port);
  const timeline = makeTimeline(piece, run.lesson.events);
  const geometry = pianoGeometry([36, 96], 1280, 180);
  const settings = { ...selectLook('crystal'), effect: 'stardust', tileInk: 'rose' } as const;
  const playback = { source: 'midi', sound: 'silent', metronome: false } as const;
  const tap = (pitch: number, at: number) => host.send([
    { ...key(pitch, at), source: 'midi' },
    { ...key(pitch, at + 1, 'note_off'), source: 'midi' },
  ]);
  const control = { isActive: false, callbackId: 1, setActive: jest.fn() };
  let frame: Parameters<typeof Reanimated.useFrameCallback>[0];
  const driver = jest.spyOn(Reanimated, 'useFrameCallback').mockImplementation(step => {
    frame = step;
    return control;
  });
  try {
    let renders = 0;
    const { result, rerender, unmount } = await renderHook((height: number) => {
      renders++;
      const sample = useSyncExternalStore(run.subscribe, run.snapshot);
      return usePlayhead(sample, 'full', timeline, geometry, height, settings, run);
    }, { initialProps: 400 });
    const draw = (ms: number, elapsed = 16) =>
      frame({ timestamp: 12345 + ms, timeSinceFirstFrame: ms, timeSincePreviousFrame: elapsed });
    const bursts = () => result.current.scene!.bursts.get();
    const surface = (height: number) => <Impacts width={geometry.width} height={height} scene={result.current.scene!} />;
    const roll = await render(surface(400));
    expect(control.setActive).toHaveBeenLastCalledWith(false);
    await act(() => run.play(playback));
    expect(control.setActive).toHaveBeenLastCalledWith(true);
    await act(() => tap(62, 10));
    draw(11);
    expect(result.current.playhead.get()).toBe(0);
    expect(bursts()).toHaveLength(0);
    expect(result.current.scene!.sceneMs.get()).toBe(11);
    draw(75, 64);
    expect(result.current.scene!.sceneMs.get()).toBe(75);
    expect(result.current.playhead.get()).toBe(0);
    await act(() => tap(60, 100));
    // The native cue may have advanced while the previous Skia tree is still mounted.
    draw(101, 26);
    expect(bursts().map(b => b.tiles[0].pitch)).toEqual([60]);
    expect(result.current.positionMs.get()).toBeCloseTo(1);
    const first = bursts()[0];
    await roll.rerender(surface(400));
    const rendered = renders;
    for (let i = 1; i <= 20; i++) draw(101 + i * 16);
    expect(renders).toBe(rendered);
    expect(result.current.positionMs.get()).toBeCloseTo(321);
    expect(bursts()).toHaveLength(1);
    expect(bursts()[0]).toBe(first);
    expect(result.current.scene?.effect).toBe('stardust');
    expect(bursts()[0].tiles[0]).toMatchObject({ cut: true, rgb: [1, 147 / 255, 174 / 255] });
    await rerender(310);
    await roll.rerender(surface(310));
    draw(800, 379);
    expect(result.current.positionMs.get()).toBeCloseTo(600);
    expect(bursts()).toHaveLength(0);
    await act(() => tap(62, 900));
    await roll.rerender(surface(310));
    draw(901, 101);
    expect(bursts()[0].tiles.map(tile => tile.pitch)).toEqual([62]);
    const now = () => result.current.scene!.sceneMs.get();
    draw(1050, 149);
    const frozen = now(), strike = bursts()[0];
    const position = () => result.current.positionMs.get();
    expect(position()).toBeCloseTo(750);
    host.at(1050);
    await act(() => run.pause());
    expect(control.setActive).toHaveBeenLastCalledWith(false);
    draw(5200, 4150);
    expect(now()).toBe(frozen);
    expect(position()).toBeCloseTo(750);
    host.at(6200);
    await act(() => run.play(playback));
    await roll.rerender(surface(310));
    draw(6200, 0);
    expect(bursts()[0]).toBe(strike);
    expect(position()).toBeCloseTo(750);
    draw(6400, 200);
    expect(position()).toBeCloseTo(950);
    expect(now() - frozen).toBe(200);
    host.at(6800);
    await act(() => run.pulse());
    expect(run.snapshot().moving).toBe(false);
    draw(6850, 450);
    expect(position()).toBeCloseTo(1200);
    expect(bursts()[0].tiles[0].releasedAtMs).toBeCloseTo(frozen + 450);
    await act(() => tap(64, 6900));
    draw(6901, 51);
    expect(bursts().map(b => b.tiles[0].pitch)).toEqual([62, 64]);
    draw(7490, 589);
    expect(position()).toBeCloseTo(1790);
    draw(7680, 190);
    expect(bursts().map(b => b.tiles[0].pitch)).toEqual([64]);
    host.at(7680);
    await act(() => run.pause());
    await act(() => run.seekMeasure(1));
    expect(position()).toBe(0);
    expect(result.current.scene!.admitted.size).toBe(0);
    expect(result.current.scene!.attacks.size).toBe(0);
    expect(bursts()).toHaveLength(0);
    expect(run.snapshot().metrics).toMatchObject({ correct: 3, wrong: 1 });
    await act(() => run.play(playback));
    draw(7680, 0);
    await act(() => tap(60, 7700));
    draw(7701, 21);
    expect(bursts().map(b => b.tiles[0].pitch)).toEqual([60]);
    expect(position()).toBeCloseTo(1);
    draw(9701, 2000);
    expect(bursts()).toHaveLength(0);
    await unmount();
    expect(control.setActive).toHaveBeenLastCalledWith(false);
  } finally {
    await act(() => run.pause());
    driver.mockRestore();
  }
});

withJvm('Fake MIDI A–G: short, quarter, half, whole and chord cross the mounted rail in score time, gated and pausable', async () => {
  const piece = referenceScore();
  piece.tempo = 120;
  piece.totalMeasures = 3;
  piece.tracks[0].notes = [
    [0, 60, 0.5], [1, 62, 1], [2, 64, 2], [4, 67, 4],
    [8, 60, 0.5], [8, 64, 1], [8, 67, 2],
  ].map(([startBeat, midiNote, durationBeats]) => ({
    id: `${startBeat}-${midiNote}`, measure: 1 + Math.floor(startBeat / 4), startBeat, midiNote, durationBeats,
  }));
  const [wrong, c, liftC, d, liftD, e, liftE, g, pedal, lift, triad] = parsePackets([
    { at: 100, packet: [...note(61, true, 0, 84), ...note(61, false, 0, 0)] },
    { at: 500, packet: note(60, true, 0, 80) }, { at: 750, packet: note(60, false, 0, 0) },
    { at: 1000, packet: note(62, true, 0, 90) }, { at: 1500, packet: note(62, false, 0, 0) },
    { at: 1500, packet: note(64, true, 0, 92) }, { at: 2000, packet: note(64, false, 0, 0) },
    { at: 4500, packet: note(67, true, 0, 98) },
    { at: 6500, packet: [0xb0, 64, 127, ...note(67, false, 0, 0)] }, { at: 6550, packet: [0xb0, 64, 0] },
    { at: 6600, packet: chord(true, 0, 110) },
  ]);
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'wait', countInBeats: 0 }, host.port);
  const playback = { source: 'midi', sound: 'silent', metronome: false } as const;
  const look = selectLook('stardust');
  function Stage() {
    const frame = useSyncExternalStore(run.subscribe, run.displaySnapshot);
    return <PracticeStage song={piece} events={run.lesson.events} snapshot={frame} transport={run}
      feedback={run.feedback} finishing={run.finished()} range={[60, 67]} visualizer={look} view="tiles" />;
  }
  const derived = liveMappers();
  let tick: Parameters<typeof Reanimated.useFrameCallback>[0];
  const driver = jest.spyOn(Reanimated, 'useFrameCallback').mockImplementation(step => {
    tick = step;
    return { isActive: true, callbackId: 1, setActive: jest.fn() };
  });
  let last = 0;
  function draw(at: number, elapsed = at - last) {
    tick({ timestamp: 90_000 + at, timeSinceFirstFrame: at, timeSincePreviousFrame: elapsed });
    last = at;
  }
  try {
    run.play(playback);
    const ui = await render(<Stage />);
    await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 500, height: 600 });
    const send = (batch: typeof c) => act(() => host.send(batch));
    const keys = () => ui.getByTestId('piano-keys').queryAll(n => n.type === 'SkCircle').map(n => n.props.cx);
    const chordEdges = () => [50, 250, 450].map(x => ui.getByTestId('piano-keys').queryAll(n =>
      n.type === 'SkRoundedRect' && Math.abs(n.props.x + n.props.width / 2 - x) < 0.001 &&
      n.props.height?.get)[0].props.height.get());
    const atRest = chordEdges();
    const sample = (label: string, center: number, duration: number) => {
      const runway = ui.getByTestId('tile-runway');
      const track = noteTrack(runway);
      const clip = runway.queryAll(n => n.type === 'SkGroup' && n.props.clip?.height === 398)[0].props.clip;
      const { bodies, labels } = rollCommands(track);
      const shift = track.props.transform.get()[0].translateY;
      const body = bodies.find(tile => tile.y + shift < 398 && tile.y + tile.height + shift >= 398 - 0.001 &&
        Math.abs(tile.x + tile.width / 2 - center) < 0.001)!;
      expect(body).toBeDefined();
      expect(labels.some(row => row.text === label && Math.abs(row.translateX - center) < 0.001 &&
        row.translateY >= body.y && row.translateY <= body.y + body.height)).toBe(true);
      expect(body.clip).toBeUndefined();
      expect(body.opacity).toBe(1);
      expect(body.x + body.width / 2).toBeCloseTo(center);
      expect(body.height).toBeCloseTo(duration * 400 / 4800);
      return (fraction: number) => {
        const top = body.y + track.props.transform.get()[0].translateY;
        const bottom = Math.min(clip.y + clip.height, top + body.height);
        const visible = Math.max(0, bottom - top);
        expect(bottom).toBeCloseTo(398);
        expect(visible).toBeCloseTo(body.height * (1 - fraction));
      };
    };
    draw(0);
    await send(wrong);
    draw(499);
    expect(run.snapshot().index).toBe(0);
    sample('C4', 50, 250)(0);
    for (const [batch, release, at, duration, pitch, center] of [
      [c, liftC, 500, 250, 'C4', 50], [d, liftD, 1000, 500, 'D4', 150],
      [e, liftE, 1500, 1000, 'E4', 250], [g, pedal, 4500, 2000, 'G4', 450],
    ] as const) {
      await send(batch);
      draw(at);
      const check = sample(pitch, center, duration);
      check(0);
      draw(at + duration / 4);
      check(0.25);
      draw(at + duration / 2);
      check(0.5);
      expect(keys()).toEqual([center]);
      if (pitch === 'E4') {
        await send(release);
        await act(() => run.pause());
        draw(3900);
        sample(pitch, center, duration)(0.5);
        host.at(4000);
        await act(() => run.play(playback));
        draw(4000, 0);
        sample(pitch, center, duration)(0.5);
      }
      const end = at + duration + (pitch === 'E4' ? 2000 : 0);
      draw(end - duration / 4);
      check(0.75);
      draw(end);
      check(1);
      if (pitch !== 'E4') await send(release);
      expect(keys()).toEqual([]);
    }
    expect(run.snapshot().held).toEqual([67]);
    await send(lift);
    draw(6600);
    const beforeChord = chordEdges();
    expect(beforeChord[2]).toBeGreaterThan(atRest[2]); // G is 100 ms into its 112 ms return.
    await send(triad);
    draw(6600);
    expect(run.snapshot().metrics).toMatchObject({ correct: 7, wrong: 1, chords: { correct: 1 } });
    expect(host.listeners()).toBe(0);
    expect(run.snapshot().pressed).toEqual([]);
    for (const pitch of [60, 64, 67]) {
      const last = run.keyTracks[pitch].at(-1)!;
      expect(last.endMs).toBeUndefined();
      expect(last.retireMs).toBeGreaterThan(last.startMs);
    }
    const lanes = [sample('C4', 50, 250), sample('E4', 250, 500), sample('G4', 450, 1000)];
    for (const elapsed of [0, 125, 250, 375, 500, 750, 1000, 1125]) {
      draw(6600 + elapsed);
      lanes.forEach((check, i) => check(Math.min(1, elapsed / [250, 500, 1000][i])));
      chordEdges().forEach((edge, i) => {
        if (elapsed === 0) expect(edge).toBe(beforeChord[i]);
        else if (elapsed <= [250, 500, 1000][i]) expect(edge).toBeGreaterThan(atRest[i]);
        else expect(edge).toBe(atRest[i]);
      });
    }
    await ui.unmount();
  } finally {
    run.pause();
    driver.mockRestore();
    derived.mockRestore();
  }
});

test('plain-edged tiles carry the full pitches of both hands, short chords and upcoming notes even with key labels off', async () => {
  const pitches = [48, 60, 61, 62, 66];
  const piece: Song = {
    ...song, tracks: [{
      id: 'keys', name: 'Piano', notes: pitches.map((midiNote, i) => ({
        id: String(i), midiNote, hand: i === 0 ? 'left' : 'right', measure: 1,
        startBeat: i === 4 ? 1 : 0, durationBeats: [2, 1, 0.5, 0.25, 1][i],
      })),
    }],
  };
  const lesson = createLesson(piece, { mode: 'wait', countInBeats: 0 });
  const frame = lesson.start(0);
  const stage = (motion: 'full' | 'reduced') => (
    <DesignProvider motion={motion}>
      <PracticeStage song={piece} events={lesson.events} snapshot={frame} view="tiles" labels="off" />
    </DesignProvider>
  );
  const ui = await render(stage('full'));
  for (const [width, height, motion] of [[1280, 548, 'full'], [408, 620, 'reduced']] as const) {
    await ui.rerender(stage(motion));
    await fireEvent.layout(ui.getByTestId('practice-stage'), { width, height });
    const runway = ui.getByTestId('tile-runway');
    const { bodies: tiles, labels, gutters } = roll(runway);
    expect(tiles).toHaveLength(pitches.length);
    const shoulders = tiles.filter(n => n.mask);
    expect(shoulders.map(n => labels.filter(row => row.mask === n.mask && Math.abs(row.translateX - n.x - n.width / 2) < 0.001)
      .map(row => row.text).join(''))).toEqual(['C4', 'D4']);
    expect(gutters).toEqual(shoulders.map(n => n.mask));
    for (const [i, expected] of ['C3', 'C4', 'C#4', 'D4', 'F#4'].entries()) {
      const tile = tiles[i];
      const rows = labels.filter(n => Math.abs(n.translateX - (tile.x + tile.width / 2)) < 0.001);
      expect(rows.map(n => n.text).join('')).toBe(expected);
      let bottom = tile.y;
      for (const props of rows) {
        const bounds = props.font.measureText(props.text);
        const { translateX, translateY, scaleX, scaleY } = props;
        expect(props.x + bounds.x + bounds.width / 2).toBeCloseTo(0);
        expect(scaleX * bounds.width).toBeLessThan(tile.width);
        const sharp = tiles[2];
        const half = scaleX * bounds.width / 2;
        if (expected === 'C4') expect(translateX + half).toBeLessThan(sharp.x);
        if (expected === 'D4') expect(translateX - half).toBeGreaterThan(sharp.x + sharp.width);
        const top = translateY + scaleY * (props.y + bounds.y);
        expect(top).toBeGreaterThan(bottom);
        bottom = top + scaleY * bounds.height;
        expect(bottom).toBeLessThan(tile.y + tile.height);
      }
    }
    expect(ui.getByLabelText(/Play Left C3 · Right C4 C sharp 4 D4/)).toBeVisible();
  }
});

test('Concert preserves unclamped materials, labels and the later repeat when a chord is accepted', async () => {
  const piece: Song = {
    ...song, tracks: [{ id: 'keys', name: 'Piano', notes: [
      { ...current.notes[0], durationBeats: 32, hand: 'left' },
      { ...current.notes[1], midiNote: 61, durationBeats: 0.5, hand: 'right' },
      { ...current.notes[0], id: 'repeat', startBeat: 1, durationBeats: 0.25, hand: 'right' },
    ] }],
  };
  const host = replayPort();
  const run = new PracticeTransport(piece, { mode: 'wait', countInBeats: 0 }, host.port);
  run.play({ source: 'midi', sound: 'silent', metronome: false });
  const stage = (style: typeof noteStyles[number], preset: 'classic' | 'stardust' = 'classic') => (
    <PracticeStage song={piece} events={run.lesson.events} snapshot={run.snapshot()} feedback={run.feedback}
      transport={run} view="tiles" range={[36, 96]} labels="off"
      visualizer={{ ...selectLook(preset), style, left: 'ember', right: 'cyan', trail: 80 }} />
  );
  const ui = await render(stage('classic'));
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 600 });
  const runway = () => ui.getByTestId('tile-runway');
  const bodies = () => roll(runway()).bodies;
  const labels = () => roll(runway()).labels.map(n => n.text).join('');
  const links = () => runway().queryAll(n => n.type === 'SkRect' &&
    Math.abs(n.props.x - 14.5 * 1280 / 36) < 0.001 && Math.abs(n.props.width - 0.5 * 1280 / 36) < 0.001);
  const finishes = new Set<string>();
  const px = 400 / 4800 * 60_000 / piece.tempo;
  for (const style of noteStyles) {
    await ui.rerender(stage(style));
    const [bass, sharp, repeat] = bodies();
    expect(bass.color).toBe(theme.colors.ember);
    expect(sharp.color).toBe(theme.colors.cyan);
    expect(bass.y).toBeCloseTo(398 - 32 * px);
    expect(bass.height).toBeCloseTo(32 * px);
    expect(sharp.y).toBeCloseTo(398 - 0.5 * px);
    expect(sharp.height).toBeCloseTo(0.5 * px);
    expect(repeat.y).toBeCloseTo(398 - 1.25 * px);
    expect(repeat.height).toBeCloseTo(0.25 * px);
    expect(sharp.x + sharp.width / 2).toBeCloseTo(15 * 1280 / 36);
    expect(labels()).toBe('C4C#4C4');
    expect(links()).toHaveLength(0);
    expect(runway().queryAll(n => n.type === 'SkPath' && n.props.color === theme.colors.bg && n.props.style !== 'stroke')).toHaveLength(0);
    finishes.add(sharp.gradient?.join() ?? 'solid');
  }
  expect(finishes.size).toBe(noteStyles.length);
  expect(runway().queryAll(n => n.type === 'SkPicture')).toHaveLength(3);
  await ui.rerender(stage('stardust', 'stardust'));
  const initial = bodies().map(({ x, y, width, height }) => ({ x, y, width, height }));
  expect(runway().queryAll(n => n.type === 'SkPath' && n.props.color === '#FFFFFF' &&
    n.props.strokeCap === 'round')).toHaveLength(0);
  await act(() => host.send([
    { ...key(60, 10), source: 'midi' }, { ...key(61, 20), source: 'midi' },
    { ...key(60, 30, 'note_off'), source: 'midi' }, { ...key(61, 40, 'note_off'), source: 'midi' },
  ]));
  await ui.rerender(stage('stardust', 'stardust'));
  expect(run.feedback?.accepted).toBe(run.lesson.events[0]);
  const [plane] = runway().queryAll(n => n.type === 'SkGroup' && n.props.matrix);
  const layers = plane.queryAll(n => n.type === 'SkPicture' || (n.type === 'SkGroup' && n.props.clip?.height === 398));
  expect(layers.map(n => n.type)).toEqual(['SkPicture', 'SkGroup', 'SkPicture', 'SkPicture', 'SkPicture', 'SkPicture']);
  expect(labels()).toBe('C4C#4C4');
  expect(bodies().map(({ x, y, width, height }) => ({ x, y, width, height }))).toEqual(initial);
  expect(plane.queryAll(n => n.type === 'SkGroup' && n.props.clip?.height === 398)).toHaveLength(1);
  expect(runway().queryAll(n => n.type === 'SkPath' && n.props.color === theme.colors.primarySoft)).toHaveLength(0);
  run.pause();
});

test('mixed-version refresh: KeyFaces and the rail mount the empty impact projection before the first layout', async () => {
  const geometry = pianoGeometry([60, 64], 300, 180);
  const timeline = makeTimeline(song);
  const settings = selectLook('stardust');
  const { result } = await renderHook(() => ({
    playhead: useSharedValue(0), positionMs: useSharedValue(0), sceneMs: useSharedValue(0),
    hold: useSharedValue(0), impact: useSharedValue(0), bursts: useSharedValue<readonly Burst[]>([]),
  }));
  const { playhead, ...clock } = result.current;
  const { attacks, admitted } = projectImpacts([], timeline, geometry, 0, settings);
  const scene: ConcertScene = { ...clock, settings, effect: 'stardust', moving: false, attacks, admitted, held: [] };
  const ui = await render(
    <View>
      <Tiles geometry={geometry} timeline={timeline} height={200} current={null}
        playhead={playhead} positionMs={scene.positionMs} waiting={false} matched={[]} scene={scene} />
      <Keyboard geometry={geometry} targets={[]} waiting={false} labels="all" active={[]} matched={[]} wrong={[]} scene={scene} />
    </View>,
  );
  expect(ui.getByTestId('piano-keys').queryAll(n => n.type === 'SkCircle')).toHaveLength(0);
  expect(ui.getByText('C4', { includeHiddenElements: true })).toBeTruthy();
});

test('Concert rail and keys share velocity, let bursts expire and sustain only physical holds', async () => {
  const geometry = pianoGeometry([60, 64], 300, 180);
  const timeline = makeTimeline(song);
  const { result } = await renderHook(() => ({
    playhead: useSharedValue(0), positionMs: useSharedValue(0), sceneMs: useSharedValue(100),
    hold: useSharedValue(0.55), impact: useSharedValue(0),
    bursts: useSharedValue<readonly Burst[]>([{ seq: 2, atMs: 100, tiles: [] }]),
  }));
  const { playhead, ...clock } = result.current;
  const scene: ConcertScene = {
    ...clock, settings: { ...selectLook('stardust'), background: 'minimal' }, effect: 'none', moving: true,
    admitted: new Map([['c', 2], ['e', 2]]), held: [], attacks: new Map([
      [60, { seq: 2, velocity: 1 }], [62, { seq: 1, velocity: 90 }], [64, { seq: 2, velocity: 127 }],
    ]),
  };
  const stage = (look: ConcertScene, wrong = false) => {
    const strike = wrong ? { error: { pitch: 64 }, fade: clock.hold } : undefined;
    return (
      <View>
        <View testID="runway">
          <Tiles geometry={geometry} timeline={timeline} height={200} current={null}
            playhead={playhead} positionMs={look.positionMs} waiting={false} matched={[]} scene={look} strike={strike} />
        </View>
        <Keyboard geometry={geometry} targets={[]} waiting={false} labels="all" active={[]} matched={[]}
          scene={look} strike={strike} wrong={wrong ? [64] : []} />
      </View>
    );
  };
  const ui = await render(stage(scene));
  const keys = () => ui.getByTestId('piano-keys');
  const lights = (id: string) => ui.getByTestId(id).queryAll(n => n.type === 'SkGroup' &&
    typeof n.props.opacity?.get === 'function' && n.queryAll(child => child.type === 'SkGradient').length > 0)
    .map(n => n.props.opacity.get());
  const beams = () => ui.getByTestId('runway').queryAll(n => n.type === 'SkGroup' && n.props.origin?.y === 198);
  const edge = (center: number) => keys().queryAll(n => n.type === 'SkRoundedRect' &&
    n.props.x + n.props.width / 2 === center && typeof n.props.height?.get === 'function')[0].props.height.get();
  const rest = edge(50);
  const flash = lights('piano-keys');
  expect(flash[0]).toBeGreaterThan(0);
  expect(flash[1]).toBe(0);
  expect(flash[2]).toBeGreaterThan(flash[0]);
  expect(lights('runway')).toEqual(flash);
  clock.sceneMs.set(1100);
  const holding = { ...scene, held: [60, 64] };
  await ui.rerender(stage(holding));
  expect(edge(50)).toBeGreaterThan(rest);
  expect(edge(250)).toBeGreaterThan(edge(50));
  expect(lights('runway')[2]).toBeGreaterThan(0);
  expect(lights('runway')[2]).toBeLessThan(flash[2]);
  expect(beams()).toHaveLength(2);
  expect(keys().queryAll(n => n.type === 'SkCircle').map(n => n.props.style)).toEqual(['stroke', 'stroke']);
  await ui.rerender(stage({ ...holding, settings: { ...scene.settings, lighting: false } }));
  expect(lights('piano-keys')).toHaveLength(0);
  expect(lights('runway')).toHaveLength(0);
  expect(keys().queryAll(n => n.type === 'SkCircle')).toHaveLength(2);
  expect(ui.getByText('C4', { includeHiddenElements: true })).toBeTruthy();
  await ui.rerender(stage(scene));
  expect(beams()).toHaveLength(0);
  expect(edge(50)).toBe(rest);
  expect(lights('piano-keys').some(n => n > 0)).toBe(false);
  clock.sceneMs.set(100);
  await ui.rerender(stage({ ...scene, settings: { ...scene.settings, quality: 'low' } }, true));
  expect(lights('piano-keys')).toEqual([flash[0], 0]);
  expect(lights('runway')).toEqual([flash[0], 0]);
  expect(keys().queryAll(n => n.type === 'SkPath' && n.props.color === theme.colors.coral)).toHaveLength(1);
  expect(ui.getByTestId('runway').queryAll(n => n.type === 'SkRadialGradient')).toHaveLength(0);
});

test('narrow black keys fit a readable pitch and octave without encroaching on a neighboring key', async () => {
  const original = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
  const note = { ...current.notes[0], midiNote: 61 };
  const event = { ...current, notes: [note] };
  const piece = { ...song, tracks: [{ ...song.tracks[0], notes: [note] }] };
  try {
    await act(() => Dimensions.set({ window: { width: 1280, height: 800, scale: 1, fontScale: 1 } }));
    const ui = await render(
      <PracticeStage song={piece} events={[event]} snapshot={{ ...snapshot, current: event }}
        view="both" labels="octaves" range={[36, 96]} />,
    );
    await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 548 });
    expect(ui.getByLabelText(/Play Right C sharp 4/)).toBeVisible();
    const label = ui.getByText(/^C#\s*4$/, { includeHiddenElements: true });
    const { fontSize, left, width, top, lineHeight } = StyleSheet.flatten(label.props.style);
    expect(fontSize).toBeGreaterThanOrEqual(12);
    const piano = pianoGeometry([36, 96], 1280, 186);
    const camera = pianoCamera(piano);
    for (const dx of [-0.44, 0, 0.44]) {
      expect(hitKey(piano, left + width * (0.5 + dx), top + lineHeight, camera)).toBe(61);
    }
    expect(width).toBeLessThanOrEqual(0.6 * (1280 / 36));
    expect(top).toBeGreaterThan(0);
    expect(top + lineHeight * label.props.numberOfLines).toBeLessThan(186 * 0.62);
  } finally {
    await act(() => Dimensions.set(original));
  }
});

test('the projected C4 and C sharp move independently of pedal sound, grading and the fixed touch map', async () => {
  const draw = displayFrames();
  const host = replayPort();
  const run = new PracticeTransport(song, { mode: 'wait', countInBeats: 0, strictHold: true }, host.port);
  run.play({ source: 'midi', sound: 'silent', metronome: false });
  const send = jest.fn();
  const look = selectLook('cinematic');
  const stage = () => (
    <PracticeStage {...common} view="tiles" onKey={send} visualizer={look} snapshot={run.displaySnapshot()}
      transport={run} feedback={run.feedback} events={run.lesson.events} />
  );
  const ui = await render(stage());
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 300, height: 400 });
  const keys = () => ui.getByTestId('piano-keys');
  const edge = (center: number) => keys().queryAll(n => n.type === 'SkRoundedRect' &&
    Math.abs(n.props.x + n.props.width / 2 - center) < 0.001 && n.props.height?.get)[0].props.height.get();
  const natural = edge(50), sharp = edge(100);
  const finger = { nativeEvent: { changedTouches: [{ identifier: 0, locationX: 102, locationY: 28 }] } };
  await fireEvent(keys(), 'touchStart', finger);
  expect(edge(100)).toBeGreaterThan(sharp);
  await fireEvent(keys(), 'touchEnd', finger);
  expect(edge(100)).toEqual(sharp);
  expect(send.mock.calls).toEqual([[61, true], [61, false]]);
  draw(0);
  host.send([{ ...key(60, 1), source: 'midi' }, { ...key(61, 2), source: 'midi' }]);
  // The mounted Skia recording must move even while the next React render is blocked.
  draw(2);
  expect(edge(100)).toEqual(sharp);
  draw(18);
  expect(edge(50)).toBeGreaterThan(natural);
  const midway = edge(100);
  expect(midway).toBeGreaterThan(sharp);
  draw(60);
  expect(edge(100)).toBeGreaterThan(midway);
  await ui.rerender(stage());
  const pressed = edge(50);
  expect(pressed).toBeGreaterThan(natural);
  expect(edge(100)).toBeGreaterThan(sharp);
  expect(run.feedback?.error).toMatchObject({ pitch: 61 });
  host.send([{ ...key(61, 65, 'note_off'), source: 'midi' }]);
  draw(95);
  expect(edge(100)).toBeGreaterThan(sharp);
  expect(edge(100)).toBeLessThan(midway);
  expect(edge(50)).toEqual(pressed);
  draw(185);
  await ui.rerender(stage());
  expect(edge(100)).toEqual(sharp);
  expect(edge(50)).toEqual(pressed);
  host.send([
    { eventType: 'pedal', source: 'midi', timestampMs: 190, channel: 2, down: true },
    { ...key(60, 192), source: 'midi', velocity: 0 },
  ]);
  draw(310);
  await ui.rerender(stage());
  expect(run.snapshot()).toMatchObject({ pressed: [], held: [60] });
  expect(edge(50)).toEqual(natural);
  expect(keys().queryAll(n => n.type === 'SkCircle')).toHaveLength(0);
  run.pause();
});

test('a short external-piano phrase gets wider keys and retains its lanes through tablet resizes', async () => {
  const notes = [60, 61, 64].map(midiNote => ({ ...current.notes[0], midiNote, id: String(midiNote) }));
  const event = { ...current, notes };
  const piece = { ...song, tracks: [{ ...song.tracks[0], notes }] };
  const ui = await render(
    <DesignProvider motion="low">
      <PracticeStage song={piece} events={[event]} snapshot={{ ...snapshot, current: event }} view="tiles" />
    </DesignProvider>,
  );
  for (const [width, height] of [[1280, 600], [800, 1040], [960, 384], [420, 544], [2560, 1380], [1280, 600]]) {
    await fireEvent.layout(ui.getByTestId('practice-stage'), { width, height });
    const runway = ui.getByTestId('tile-runway');
    const piano = ui.getByTestId('piano-keys');
    const faces = piano.queryAll(n => n.type === 'SkRoundedRect');
    const { bodies: tiles } = roll(runway);
    const center = (rect: { x: number; width: number }) => rect.x + rect.width / 2;
    const centers = faces.map(n => n.props.x + n.props.width / 2);
    expect(tiles).toHaveLength(3);
    for (const tile of tiles) {
      expect(centers.some(key => Math.abs(key - center(tile)) < 0.001)).toBe(true);
    }
    expect(faces.length).toBeLessThan(61);
    const spacing = (center(tiles[2]) - center(tiles[0])) / 2;
    expect(spacing).toBeGreaterThan(width / 36);
    expect(spacing).toBeGreaterThanOrEqual(52);
    expect(center(tiles[1]) - center(tiles[0])).toBeCloseTo(spacing / 2);
    expect(tiles[0].width).toBeCloseTo(spacing * 0.94);
    expect(tiles[1].width).toBeCloseTo(spacing * 0.6 * 0.94);
    expect(tiles[2].width).toBeCloseTo(tiles[0].width);
    expect(Math.abs(center(tiles[0]) + spacing - width / 2)).toBeLessThanOrEqual(spacing / 2 + 0.001);
    const panel = ui.getByTestId('keyboard-panel');
    const [base] = piano.queryAll(n => n.type === 'SkRect');
    const top = height - base.props.height;
    expect(panel).toHaveStyle({ left: 0, top, width, height: base.props.height });
    expect(runway).toHaveStyle({ left: 0, top: 0, width, height: top });
  }
});

test('multi-touch survives a new snapshot and callback; rotation releases owned pitches', async () => {
  const send = jest.fn();
  const stage = (state: LessonSnapshot) => (
    <DesignProvider theme="contrast" motion="low">
      <PracticeStage
        {...common} view="both" snapshot={state} range={[60, 64]}
        onKey={(note, down) => send(note, down)}
      />
    </DesignProvider>
  );
  const ui = await render(stage(snapshot));
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 300, height: 300 });
  const touch = (identifier: number, locationX: number) => ({ identifier, locationX, locationY: 10 });
  await fireEvent(ui.getByTestId('piano-keys'), 'touchStart', {
    nativeEvent: { changedTouches: [touch(0, 50), touch(1, 100)] },
  });
  await ui.rerender(stage({ ...snapshot, phase: 'PARTIAL_CHORD', matched: [60], held: [60], clockMs: 550 }));
  expect(ui.getByText('1 of 2 · add R E4')).toBeTruthy();
  expect(send.mock.calls).toEqual([[60, true], [61, true]]);
  await fireEvent(ui.getByTestId('piano-keys'), 'touchMove', {
    nativeEvent: { changedTouches: [touch(1, 150)] },
  });
  expect(send.mock.calls.slice(2)).toEqual([[61, false], [62, true]]);
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 650, height: 210 });
  expect(send.mock.calls.slice(4)).toEqual([[60, false], [62, false]]);
  await ui.unmount();
  expect(send).toHaveBeenCalledTimes(6);
});

test('sizing respects an explicit octave window, keeps MIDI hold proof, and releases the previous touch map', async () => {
  const send = jest.fn();
  const state = { ...snapshot, matched: [60, 64], pressed: [60, 64], held: [60, 64], holdProgress: 0.6 };
  const stage = (keyboardSize: 'small' | 'medium' | 'large') => (
    <PracticeStage {...common} range={[48, 72]} view="both" snapshot={state} keyboardSize={keyboardSize} onKey={send} />
  );
  const ui = await render(stage('medium'));
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 900, height: 480 });
  const panel = () => StyleSheet.flatten(ui.getByTestId('keyboard-panel').props.style);
  const medium = panel();
  await fireEvent(ui.getByTestId('piano-keys'), 'touchStart', {
    nativeEvent: { changedTouches: [{ identifier: 0, locationX: 480, locationY: 42 }] },
  });
  expect(send.mock.calls).toEqual([[61, true]]);
  for (const size of ['small', 'large'] as const) {
    await ui.rerender(stage(size));
    const { width, left, height } = panel();
    expect(height > medium.height).toBe(size === 'large');
    expect(ui.getByTestId('tile-runway')).toHaveStyle({ width, left });
    expect(ui.getByLabelText(/Hold Right C4 E4\. Keyboard C3–C5/)).toBeVisible();
    expect(ui.getByTestId('hold-progress')).toHaveStyle({ width: '60%' });
    expect(ui.getByTestId('piano-keys').queryAll(n => n.type === 'SkCircle')).toHaveLength(2);
  }
  expect(send.mock.calls).toEqual([[61, true], [61, false]]);
});

test('wrong notes do not replace the target, and hold progress follows the snapshot', async () => {
  const ui = await render(
    <PracticeStage {...common} view="tiles" snapshot={{ ...snapshot, phase: 'WRONG_INPUT', wrong: [65] }} />,
  );
  expect(ui.getByText('Played F4 · try R C4 E4')).toBeTruthy();
  await ui.rerender(
    <PracticeStage
      {...common} view="tiles"
      snapshot={{ ...snapshot, matched: [60, 64], held: [60, 64], holdProgress: 0.45 }}
    />,
  );
  expect(ui.getByText('Hold R C4 E4')).toBeTruthy();
  expect(ui.getByTestId('hold-progress')).toHaveStyle({ width: '45%' });
});

test('batched releases keep the error flash, but only a proven chord lights the strike line', async () => {
  const host = replayPort();
  const piece = referenceScore();
  const run = new PracticeTransport(piece, { startIndex: 4, strictHold: true, countInBeats: 0 }, host.port);
  run.play({ source: 'midi', sound: 'silent', metronome: false });
  const stage = (motion: 'full' | 'reduced' = 'full') => (
    <DesignProvider motion={motion}>
      <PracticeStage song={piece} events={run.lesson.events} snapshot={run.snapshot()} feedback={run.feedback}
        view="tiles" range={[60, 71]} />
    </DesignProvider>
  );
  const ui = await render(stage());
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 700, height: 600 });
  const keys = () => ui.getByTestId('piano-keys');
  const runway = () => ui.getByTestId('tile-runway');
  const lights = () => runway().queryAll(n => n.type === 'SkPath' && n.props.color === theme.colors.primarySoft);
  const edge = (center: number) => keys().queryAll(n => n.type === 'SkRoundedRect' &&
    n.props.x + n.props.width / 2 === center && typeof n.props.height?.get === 'function')[0].props.height.get();
  const tiles = () => roll(runway()).bodies;
  const gate = tiles()[0];
  const rest = edge(50);
  expect(tiles().every(t => t.opacity === 1)).toBe(true);
  host.send([
    { ...key(62, 1), source: 'midi' }, { ...key(62, 2, 'note_off'), source: 'midi' },
  ]);
  await ui.rerender(stage());
  expect(keys().queryAll(n => n.type === 'SkCircle')).toHaveLength(0);
  expect(keys().queryAll(n => n.type === 'SkPath' && n.props.color === theme.colors.coral)).toHaveLength(1);
  expect(tiles()[0]).toMatchObject({ x: gate.x, y: gate.y, height: gate.height, width: gate.width });
  host.send([{ ...key(60, 20), source: 'midi', velocity: 1 }]);
  await ui.rerender(stage());
  expect(ui.getByText('1 of 3 · add R E4 G4')).toBeVisible();
  const soft = edge(50);
  expect(soft).toBeGreaterThan(rest);
  host.send([{ ...key(64, 40), source: 'midi', velocity: 127 }]);
  await ui.rerender(stage());
  expect(edge(250)).toBeGreaterThan(soft);
  expect(edge(250)).toBeLessThan(200);
  expect(lights()).toHaveLength(0);
  host.send([{ ...key(67, 60), source: 'midi' }]);
  host.at(1060);
  run.pulse();
  await ui.rerender(stage());
  expect(ui.getByTestId('hold-progress')).toHaveStyle({ width: '100%' });
  expect(lights()).toHaveLength(0);
  host.at(1124);
  run.pulse();
  await ui.rerender(stage());
  expect(lights()).toHaveLength(3);
  expect(ui.queryByTestId('hold-progress')).toBeNull();
  await ui.rerender(stage('reduced'));
  expect(lights()).toHaveLength(0);
  expect(keys().queryAll(n => n.type === 'SkCircle')).toHaveLength(3);
  run.pause();
});

test('normal labels include upcoming targets and octave anchors, while minimal keeps only the cue', async () => {
  const stage = (labels: 'off' | 'octaves' | 'all') => (
    <PracticeStage {...common} view="tiles" labels={labels} range={[48, 67]} />
  );
  const ui = await render(stage('octaves'));
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1000, height: 600 });
  const label = (name: string) => ui.queryByText(name, { includeHiddenElements: true });
  expect(label('C3')).toBeTruthy();
  expect(label('E4')).toBeTruthy();
  expect(label('D4')).toBeNull();
  await ui.rerender(stage('all'));
  expect(label('D4')).toBeTruthy();
  await ui.rerender(stage('off'));
  expect(label('C3')).toBeNull();
  expect(label('E4')).toBeNull();
  expect(ui.getByText('Play R C4 E4')).toBeVisible();
});

test('resumed count-in uses the section boundary and hold ticks never pulse touch input', async () => {
  const send = jest.fn();
  const stage = (state: Partial<LessonSnapshot>) => (
    <PracticeStage
      {...common} view="tiles" snapshot={{ ...snapshot, beat: 16, boundaryBeat: 16, ...state }}
      onKey={(pitch, down) => send(pitch, down)}
    />
  );
  const ui = await render(stage({ phase: 'COUNTDOWN', beat: 14.2, moving: true }));
  expect(ui.getByText('Count in 2 · R C4 E4')).toBeTruthy();
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 300, height: 300 });
  await ui.rerender(stage({}));
  await fireEvent(ui.getByTestId('piano-keys'), 'touchStart', {
    nativeEvent: { changedTouches: [
      { identifier: 1, locationX: 50, locationY: 20 },
      { identifier: 2, locationX: 250, locationY: 20 },
    ] },
  });
  for (const holdProgress of [0, 0.25, 0.75, 1]) {
    await ui.rerender(stage({ matched: [60, 64], held: [60, 64], holdProgress }));
  }
  expect(ui.getByText('Hold R C4 E4')).toBeTruthy();
  expect(send.mock.calls).toEqual([[60, true], [64, true]]);
  await ui.rerender(stage({ current: null, phase: 'COMPLETED', holdProgress: 1 }));
  expect(ui.getByText('Complete')).toBeTruthy();
  expect(ui.queryByTestId('hold-progress')).toBeNull();
  expect(ui.queryByTestId('tile-runway')).toBeNull();
  expect(send.mock.calls.slice(2)).toEqual([[60, false], [64, false]]);
});

test('score review exposes distinct IDs in one chord for accessible correction', async () => {
  const select = jest.fn();
  const ui = await render(<ScoreView song={song} selectedNoteId="c" onSelectNote={select} />);
  await fireEvent.layout(ui.getByTestId('score-preview'), { width: 360, height: 180 });
  await fireEvent(ui.getByRole('adjustable'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(select).toHaveBeenCalledWith('e');
  await ui.rerender(<ScoreView song={song} selectedNoteId="e" onSelectNote={select} />);
  expect(ui.getByLabelText('Measure 1, E4')).toBeTruthy();
});

test('a score estimated from MIDI says so, visibly and to assistive technology', async () => {
  const label = 'Estimated from MIDI';
  const ui = await render(<ScoreView song={{ ...song, sourceType: 'midi' }} selectedNoteId="e" />);
  const shown = () => JSON.stringify(ui.toJSON()).split(label).length - 1;
  await fireEvent.layout(ui.getByTestId('score-preview'), { width: 360, height: 180 });
  expect(ui.getByLabelText(`${label}. Measure 1, E4`)).toBeTruthy();
  expect(shown()).toBe(2);
  // Too short for the footer label, the score still marks the estimate in its corner.
  await fireEvent.layout(ui.getByTestId('score-preview'), { width: 360, height: 60 });
  expect(ui.getByLabelText(`${label}. Measure 1, E4`)).toBeTruthy();
  expect(JSON.stringify(ui.toJSON())).toContain('"Estimated"');
  await ui.rerender(<ScoreView song={song} selectedNoteId="e" />);
  expect(shown()).toBe(0);
  expect(JSON.stringify(ui.toJSON())).not.toContain('"Estimated"');
});
