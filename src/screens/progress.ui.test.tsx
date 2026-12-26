/// <reference types="jest" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import Progress from '../../app/(tabs)/progress';
import { key, referenceScore } from '../../tests/reference-score';
import type { PracticeSession } from '../contracts';
import { AppText, DesignProvider } from '../design';
import { createLesson } from '../engine';
import { Results } from '../practice/Results';
import { checkpoint, type PlayOptions } from '../practice/session';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-router', () => ({
  useFocusEffect(effect: () => () => void) {
    jest.requireActual('react').useEffect(() => effect(), [effect]);
  },
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('../runtime', () => ({
  useStudio: (select: (state: typeof mockLibrary) => unknown) => select(mockLibrary),
}));

const song = referenceScore();
const mockLibrary = { songs: [song], sessions: [] as PracticeSession[], recommended: null, preferences: { source: 'touch' } };
const options: PlayOptions = { mode: 'continuous', countInBeats: 0, hand: 'right', trackIds: ['keys'], tempo: 60 };
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const window = Dimensions.get('window');

afterEach(async () => {
  mockLibrary.sessions = [];
  await act(() => Dimensions.set({ window }));
});

test('results distinguish misses, unmeasured attacks and an excluded part without hiding save errors', async () => {
  await act(() => Dimensions.set({ window: { ...window, width: 1280, height: 800, fontScale: 1 } }));
  const run = { id: 'missed', options };
  const lesson = createLesson(song, run.options);
  lesson.start(0);
  const snapshot = lesson.tick(8100);
  const restart = jest.fn();
  const progress = jest.fn();
  await render(
    <DesignProvider motion="reduced">
      <Results song={song} run={run} snapshot={snapshot} diagnostic={false} busy={false}
        onBack={jest.fn()} onRestart={restart} onProgress={progress}>
        <AppText>Progress not saved.</AppText>
      </Results>
    </DesignProvider>,
  );
  expect(screen.getByRole('progressbar', { name: '0% accuracy' }).props.accessibilityValue.now).toBe(0);
  expect(screen.getByText('0 correct · 0 wrong · 8 missed · 0 extra')).toBeVisible();
  expect(screen.getByText('Not measured')).toBeVisible();
  expect(screen.getByText('Not applicable')).toBeVisible();
  await act(() => Dimensions.set({ window: { ...window, width: 320, height: 568, fontScale: 2 } }));
  expect(screen.getByText('0% accuracy')).toBeVisible();
  expect(screen.getByRole('progressbar', { name: '0% accuracy' }).props.accessibilityValue.now).toBe(0);
  expect(screen.getByText('Progress not saved.')).toBeVisible();
  await press('Play again');
  expect(restart).toHaveBeenLastCalledWith(options);
  await press('Repeat measure 1');
  expect(restart).toHaveBeenLastCalledWith({ ...options, mode: 'wait', fromMeasure: 1, toMeasure: 1 });
  await press('View progress');
  expect(progress).toHaveBeenCalledTimes(1);
});

test('a completed demo offers the same selection in Wait without a score or history action', async () => {
  const run = { id: 'listen', options: { ...options, mode: 'demo' as const } };
  const lesson = createLesson(song, run.options);
  lesson.start(0);
  const restart = jest.fn();
  await render(<Results song={song} run={run} snapshot={lesson.tick(8100)} diagnostic={false} busy={false}
    onBack={jest.fn()} onRestart={restart} onProgress={jest.fn()} />);
  expect(screen.getByText('Demo complete')).toBeVisible();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.queryByRole('button', { name: 'View progress' })).toBeNull();
  await press('Practice this part');
  expect(restart).toHaveBeenCalledWith({ ...options, mode: 'wait' });
});

test('a late Wait attack earns note credit but the retry shows the observed timing separately', async () => {
  const run = { id: 'late', options: { mode: 'wait' as const, countInBeats: 0, toMeasure: 1 } };
  const lesson = createLesson(song, run.options);
  lesson.start(0);
  [60, 62, 64, 67].forEach((pitch, i) => lesson.input(key(pitch, (i + 1) * 1000)));
  await render(
    <DesignProvider motion="low">
      <Results song={song} run={run} snapshot={lesson.snapshot()} diagnostic={false} busy={false}
        onBack={jest.fn()} onRestart={jest.fn()} onProgress={jest.fn()} />
    </DesignProvider>,
  );
  expect(screen.getByRole('progressbar', { name: '100% accuracy' }).props.accessibilityValue.now).toBe(100);
  expect(screen.getByText('On the beat · 3 of 4 attacks')).toBeVisible();
  expect(screen.getByRole('progressbar', { name: 'Timing' }).props.accessibilityValue.now).toBe(75);
  expect(screen.getByRole('button', { name: 'Repeat measure 1' })).toBeEnabled();
});

test('switching periods compares like windows and a measured zero remains selectable', async () => {
  function saved(daysAgo: number, play: boolean) {
    const date = new Date();
    date.setDate(date.getDate() - daysAgo);
    const run = { id: String(daysAgo), options: { ...options, toMeasure: 1 } };
    const lesson = createLesson(song, run.options);
    lesson.start(0);
    if (play) [60, 62, 64, 67].forEach((pitch, i) => lesson.input(key(pitch, i * 1000)));
    return checkpoint(song, run, lesson.tick(4100), date.getTime())!;
  }
  mockLibrary.sessions = [saved(0, true), saved(8, false), saved(31, true)];
  await act(() => Dimensions.set({ window: { ...window, width: 1280, height: 800, fontScale: 1 } }));
  await render(<Progress />);
  await press('Month');
  expect(screen.getByRole('button', { name: 'Month', selected: true })).toBeEnabled();
  expect(screen.getByText('Last 30 days')).toBeVisible();
  expect(screen.getByText(/^5-day high:/)).toBeVisible();
  await press('Week');
  expect(screen.getByRole('button', { name: 'Week', selected: true })).toBeEnabled();
  expect(screen.getByText('Last 7 days')).toBeVisible();
  expect(screen.getByText(/^Daily high:/)).toBeVisible();
  await press('Accuracy');
  expect(screen.getByText('Daily note accuracy · 0–100%')).toBeVisible();
  expect(screen.getByText('100 points higher vs previous 7 days')).toBeVisible();
  await press('Month');
  expect(screen.getByText('5-day note accuracy · 0–100%')).toBeVisible();
  expect(screen.getByText('50 points lower vs previous 30 days')).toBeVisible();
  await press(/4 sec · 4 attempts · 0%/);
  expect(screen.getByText(/4 sec · 4 attempts · 0%/)).toBeVisible();
  expect(screen.getByText('Songs completed · 0')).toBeVisible();
  expect(screen.getByText('Songs learned · 0')).toBeVisible();
});
