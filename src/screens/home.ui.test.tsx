/// <reference types="jest" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Dimensions } from 'react-native';
import Home from '../../app/(tabs)/home';
import { key, referenceScore } from '../../tests/reference-score';
import { preferencesSchema, type PracticeSession } from '../contracts';
import { createLesson, curriculum } from '../engine';
import { checkpoint } from '../practice/session';
import { studio } from '../runtime';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useFocusEffect(effect: () => () => void) {
    jest.requireActual('react').useEffect(effect, [effect]);
  },
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('../runtime', () => ({
  useStudio: (select: (state: typeof mockLibrary) => unknown) => select(mockLibrary),
  useDevice: (select: (state: { status: object }) => unknown) => select({ status: {} }),
  studio: { preferences: jest.fn() },
}));

const piece = referenceScore();
const recommended = curriculum[0];
const mockLibrary = {
  songs: [recommended, piece], sessions: [] as PracticeSession[], favorites: [], recommended,
  preferences: preferencesSchema.parse({ source: 'midi', dailyMinutes: 15 }),
};
const window = Dimensions.get('window');
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

afterEach(async () => {
  mockLibrary.sessions = [];
  jest.clearAllMocks();
  await act(() => Dimensions.set({ window }));
});

test('first phrase keeps the daily target and input recovery without showing empty results', async () => {
  await act(() => Dimensions.set({ window: { ...window, width: 320, height: 568, fontScale: 1.6 } }));
  await render(<Home />);
  expect(screen.getByText('15 min')).toBeVisible();
  expect(screen.getByText('Streak')).toBeVisible();
  for (const section of ['Cinematic Soundtracks', 'Bollywood Piano', 'Recently Added']) {
    expect(screen.getByText(section)).toBeVisible();
  }
  await press('See all Bollywood Piano');
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/collection', params: { id: 'bollywood' } });
  await press('See all Recently Added');
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/collection', params: { id: 'recently-added' } });
  expect(screen.queryByText('0 days')).toBeNull();
  expect(screen.queryByRole('progressbar')).toBeNull();
  await press('Use Touch');
  expect(studio.preferences).toHaveBeenCalledWith({ source: 'touch' });
  await press('Start first lesson');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/practice', params: { id: recommended.id, mode: 'wait' } });
});

test('a saved piece owns Continue while the named recommendation owns quick practice and listening', async () => {
  const options = { mode: 'wait', countInBeats: 0, tempo: 120 } as const;
  const lesson = createLesson(piece, options);
  lesson.start(0);
  lesson.input(key(60, 100));
  const saved = checkpoint(piece, { id: 'saved', options }, lesson.pause(60_000), Date.now())!;
  mockLibrary.sessions = [saved];
  await act(() => Dimensions.set({ window: { ...window, width: 1280, height: 800, fontScale: 1 } }));
  await render(<Home />);
  expect(screen.getByText('Measures 1–2 · 4 sec at tempo')).toBeVisible();
  expect(screen.getByText('1 min / 15 min')).toBeVisible();
  expect(screen.getByText('1 day')).toBeVisible();
  expect(screen.getByRole('progressbar', { name: 'Phrase progress' }).props.accessibilityValue.now)
    .toBe(Math.round(saved.progress * 100));
  expect(screen.getByText(recommended.title)).toBeVisible();
  await press('Continue');
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/practice', params: { id: piece.id, resume: '1' } });
  await press('Wait for Me');
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/practice', params: { id: recommended.id, mode: 'wait' } });
  await press('Hear demo');
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/practice', params: { id: recommended.id, mode: 'demo' } });
});
