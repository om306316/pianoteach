/// <reference types="jest" />
import { fireEvent, render } from '@testing-library/react-native';
import { key } from '../../tests/reference-score';
import type { LessonEvent, LessonSnapshot, Song } from '../contracts';
import { DesignProvider, theme } from '../design';
import { createLesson } from '../engine';
import { PracticeStage, ScoreView } from './index';

// Jest Expo resolves the native initializer even for Reanimated's JS-only test renderer.
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({
  __esModule: true, ...jest.requireActual('react-native-reanimated/mock'),
}));
jest.mock('@shopify/react-native-skia', () => ({
  Canvas: 'SkCanvas', Group: 'SkGroup', Rect: 'SkRect', RoundedRect: 'SkRoundedRect',
  Circle: 'SkCircle', Path: 'SkPath', LinearGradient: 'SkGradient',
}));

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

test('Wait aligns actual tile drawing, labels and active lights across octaves, hands and black keys', async () => {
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
  const tiles = () => runway().queryAll(n => n.type === 'SkRoundedRect');
  const [strike] = runway().queryAll(n => n.type === 'SkRect' && n.props.height === 2);
  const blocks = tiles();
  expect(blocks).toHaveLength(lanes.length);
  for (const [i, [pitch, label, center]] of lanes.entries()) {
    const { x, y, width, height, color } = blocks[i].props;
    const text = ui.getByText(label, { includeHiddenElements: true });
    const isSharp = label.includes('#');
    expect(text).toHaveStyle({ left: center - (isSharp ? 24 : 40), width: isSharp ? 48 : 80 });
    expect(x + width / 2).toBeCloseTo(center);
    expect(y + height).toBeCloseTo(strike.props.y - (pitch === 72 ? 50 : 0));
    expect(height).toBeCloseTo(pitch === 61 ? 25 : 50);
    expect(color).toBe(pitch === 48 ? theme.colors.violet : theme.colors.teal);
  }
  expect(lights()).toEqual([]);
  await ui.rerender(stage(lesson.input(key(61, 10_010))));
  expect(lights()).toEqual([640]);
  await ui.rerender(stage(lesson.input(key(61, 10_020, 'note_off'))));
  expect(lights()).toEqual([]);
  for (const [pitch] of lanes.slice(0, -1)) lesson.input(key(pitch, 10_030));
  await ui.rerender(stage(lesson.tick(20_000)));
  expect(lights().sort((a, b) => a - b)).toEqual(lanes.slice(0, -1).map(lane => lane[2]));
  expect(ui.getByText('Play R C5')).toBeTruthy();
  expect(tiles()).toHaveLength(1);
  const { y, height } = tiles()[0].props;
  expect(y + height).toBeCloseTo(strike.props.y);
  await ui.rerender(stage(lesson.input(key(72, 20_010))));
  expect(lights()).toEqual([]);
  expect(ui.queryByTestId('tile-runway')).toBeNull();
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

test('a small external-piano phrase fits all 61 keys and retains its lanes through tablet resizes', async () => {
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
    const tiles = runway.queryAll(n => n.type === 'SkRoundedRect');
    const center = (rect: (typeof faces)[number]): number => rect.props.x + rect.props.width / 2;
    const centers = faces.map(center);
    expect(tiles).toHaveLength(3);
    for (const tile of tiles) {
      expect(centers.some(key => Math.abs(key - center(tile)) < 0.001)).toBe(true);
    }
    if (width === 420) {
      expect(faces.length).toBeLessThan(61);
    } else {
      expect(ui.getByLabelText(/Keyboard C2–C7/)).toBeVisible();
      expect(faces).toHaveLength(61);
      // From C2, C4 and E4 are white keys 15 and 17. C#4 straddles keys 15 and 16.
      for (const [i, column] of [14.5, 15, 16.5].entries()) {
        expect(center(tiles[i])).toBeCloseTo(width * column / 36);
      }
    }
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
