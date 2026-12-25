/// <reference types="jest" />
import { fireEvent, screen } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, testRouter } from 'expo-router/testing-library';
import { Alert, PermissionsAndroid } from 'react-native';

import StudentTabs from '../../app/(tabs)/_layout';
import Home from '../../app/(tabs)/home';
import Learn from '../../app/(tabs)/learn';
import Library from '../../app/(tabs)/library';
import Progress from '../../app/(tabs)/progress';
import Settings from '../../app/(tabs)/settings';
import Devices from '../../app/devices';
import ImportCenter from '../../app/import';
import Launch from '../../app/index';
import Onboarding from '../../app/onboarding';
import Practice from '../../app/practice';
import Details from '../../app/song';
import { audio } from '../../modules/keyflow-audio';
import { key, referenceScore } from '../../tests/reference-score';
import { preferencesSchema, type Library as SavedLibrary, type Repository } from '../contracts';
import { openRepository } from '../data';
import { createLesson, curriculum } from '../engine';
import { checkpoint } from '../practice/session';
import { studio, useDevice, useStudio } from '../runtime';

// Exercise the student version of Settings, without loading the debug-only native laboratory.
jest.mock('../../app/(tabs)/settings', () => {
  const mode = jest.replaceProperty(globalThis as typeof globalThis & { __DEV__: boolean }, '__DEV__', false);
  try {
    return jest.requireActual('../../app/(tabs)/settings');
  } finally {
    mode.restore();
  }
});
// The icon package's ESM entry isn't loadable by Jest Expo. Keep the real labelled controls.
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'test-run' }));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({
  __esModule: true, ...jest.requireActual('react-native-reanimated/mock'),
}));
jest.mock('@shopify/react-native-skia', () => ({
  Canvas: 'SkCanvas', Group: 'SkGroup', Rect: 'SkRect', RoundedRect: 'SkRoundedRect',
  Circle: 'SkCircle', Path: 'SkPath', LinearGradient: 'SkGradient',
}));
jest.mock('../../modules/keyflow-audio', () => ({
  audioAvailable: true,
  audio: {
    nowMs: () => 1000, status: jest.fn(), devices: jest.fn(), connect: jest.fn(), disconnect: jest.fn(),
    onInput: jest.fn(), play: jest.fn(), stop: jest.fn(), silence: jest.fn(),
    startMicrophone: jest.fn(), stopMicrophone: jest.fn(),
  },
}));
jest.mock('../data', () => ({ openRepository: jest.fn(), createCloud: () => null }));

const repository: jest.Mocked<Repository> = {
  load: jest.fn(), savePreferences: jest.fn(), saveSong: jest.fn(), deleteSong: jest.fn(),
  favorite: jest.fn(), saveSession: jest.fn(), clear: jest.fn(), backup: jest.fn(), restore: jest.fn(),
};

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false, animation: 'none' }} />,
  index: Launch, onboarding: Onboarding, song: Details, devices: Devices,
  '(tabs)/_layout': StudentTabs, '(tabs)/home': Home, '(tabs)/learn': Learn,
  '(tabs)/library': Library, '(tabs)/progress': Progress, '(tabs)/settings': Settings,
  practice: Practice, import: ImportCenter,
};

function library(overrides: Partial<SavedLibrary> = {}): SavedLibrary {
  return {
    songs: [], sessions: [], favorites: [], preferences: preferencesSchema.parse({ onboarded: true, haptics: false }),
    ...overrides,
  };
}

async function launch(overrides: Partial<SavedLibrary> = {}, initialUrl = '/') {
  jest.mocked(openRepository).mockResolvedValue(repository);
  repository.load.mockResolvedValue(library(overrides));
  await studio.boot();
  return renderRouter(routes, { initialUrl });
}

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const tab = (name: string) => fireEvent.press(screen.getByRole('tab', { name }));

beforeEach(() => {
  jest.clearAllMocks();
  useDevice.setState({ status: { microphone: false }, devices: [], available: true });
  jest.mocked(audio.status).mockResolvedValue({ microphone: false });
  jest.mocked(audio.devices).mockResolvedValue([]);
  jest.mocked(audio.stopMicrophone).mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('first launch persists demonstrated notes, opens the suggested phrase and returns to Home', async () => {
  const ui = await launch({ preferences: preferencesSchema.parse({ haptics: false }) });
  expect(ui.getPathname()).toBe('/onboarding');
  await press('Continue');
  await press('Read music');
  await press('Jazz');
  await press('Continue');
  await press('15 min');
  await press('Score');
  await press('Continue');
  await press('Touch');
  await press('Continue');
  await press('Start quick check');
  await fireEvent(ui.getByRole('button', { name: 'C4' }), 'pressIn');
  await fireEvent(ui.getByRole('button', { name: 'C4' }), 'pressOut');
  await fireEvent(ui.getByRole('button', { name: 'E4' }), 'pressIn');
  expect(ui.getByText('You got it.')).toBeTruthy();
  await press('Continue');
  await press('Finish check');
  await press('Play first phrase');
  expect(repository.savePreferences).toHaveBeenCalledWith(expect.objectContaining({
    onboarded: true, goal: 'Read music', genres: ['Jazz'], dailyMinutes: 15, style: 'score', assessment: ['notes'],
  }));
  expect(audio.startMicrophone).not.toHaveBeenCalled();
  const recommendation = useStudio.getState().recommended!;
  expect(recommendation.id).not.toBe(curriculum[0].id);
  expect(ui.getPathname()).toBe('/practice');
  expect(ui.getSearchParams()).toMatchObject({ id: recommendation.id, mode: 'wait' });
  await testRouter.back('/home');
  expect(ui.getByRole('button', { name: 'Start first lesson' })).toBeEnabled();
});

test('learner tabs, the path and import buttons navigate to real routes', async () => {
  const ui = await launch();
  expect(ui.getPathname()).toBe('/home');
  await press('Import your music');
  expect(ui.getPathname()).toBe('/import');
  expect(ui.getByText('Import your own song')).toBeTruthy();
  await press('Back');
  expect(ui.getPathname()).toBe('/home');
  await tab('Learn');
  expect(ui.getPathname()).toBe('/learn');
  expect(ui.getByRole('button', { name: /^Lesson 2: .*Locked/ })).toBeDisabled();
  await press('Start lesson');
  expect(ui.getPathname()).toBe('/practice');
  expect(ui.getSearchParams()).toMatchObject({ id: curriculum[0].id, mode: 'wait' });
  await testRouter.back('/learn');
  await tab('Library');
  await press('Import');
  expect(ui.getPathname()).toBe('/import');
  expect(ui.getByRole('button', { name: /^(Import MIDI|MIDI file)$/ })).toBeEnabled();
  await press('Back');
  expect(ui.getPathname()).toBe('/library');
});

test('repeated navigation from Home through Library and back leaves no practice route or input listener', async () => {
  const song = referenceScore();
  const ui = await launch({ songs: [song] });
  for (let visit = 0; visit < 10; visit++) {
    await tab('Library');
    await fireEvent.changeText(ui.getByLabelText('Search'), song.title);
    await fireEvent.press(ui.getByText(song.title));
    await press('Start practice');
    expect(ui.getPathname()).toBe('/practice');
    expect(ui.getSearchParams()).toMatchObject({ id: song.id });
    await testRouter.back(`/song?id=${song.id}`);
    await testRouter.back('/library');
    await tab('Home');
    expect(ui.getPathname()).toBe('/home');
  }
  expect(audio.onInput).not.toHaveBeenCalled();
  expect(repository.saveSession).not.toHaveBeenCalled();
}, 60_000);

test('Library search filters existing songs, saves a favorite and starts the selected piece', async () => {
  const song = referenceScore();
  const ui = await launch({ songs: [song] });
  await tab('Library');
  const search = ui.getByLabelText('Search');
  await fireEvent.changeText(search, 'no such title');
  expect(ui.getByText('No matching music')).toBeTruthy();
  await fireEvent.changeText(search, ' TWO BARS ');
  expect(ui.getByText(/1 piece · Saved/)).toBeTruthy();
  await press('Favorite Two bars');
  expect(repository.favorite).toHaveBeenCalledWith(song.id, true);
  await press('Favorites');
  await fireEvent.press(ui.getByText(song.title));
  expect(ui.getPathname()).toBe('/song');
  expect(ui.getByRole('button', { name: 'Remove Two bars from favorites' })).toBeEnabled();
  await press('Right');
  await press('Start practice');
  expect(ui.getPathname()).toBe('/practice');
  expect(ui.getSearchParams()).toMatchObject({ id: song.id, hand: 'right', mode: 'wait' });
  expect(ui.getByRole('button', { name: 'Play' })).toBeEnabled();
  expect(ui.getByLabelText(/Measure 1\. Play Right C4\./)).toBeTruthy();
});

test('a paused lesson shows actual time, attempts and accuracy in Progress and can resume', async () => {
  const song = referenceScore();
  const options = { mode: 'wait', countInBeats: 0 } as const;
  const lesson = createLesson(song, options);
  lesson.start(0);
  lesson.input(key(62, 100));
  lesson.input(key(62, 150, 'note_off'));
  lesson.input(key(60, 200));
  lesson.input(key(60, 250, 'note_off'));
  const session = checkpoint(song, { id: 'saved', options }, lesson.pause(2000), Date.now())!;
  const ui = await launch({ songs: [song], sessions: [session] });
  expect(ui.getByText('Pick up where you left off')).toBeTruthy();
  await tab('Progress');
  expect(ui.getByText(/2 sec practiced · 2 attempts/)).toBeTruthy();
  await press('Accuracy');
  expect(ui.getByText(/2 sec · 2 attempts · 50%/)).toBeTruthy();
  expect(ui.getByText('Focus practice')).toBeTruthy();
  await tab('Home');
  await press('Continue');
  expect(ui.getPathname()).toBe('/practice');
  expect(ui.getSearchParams()).toMatchObject({ id: song.id, resume: '1' });
  expect(ui.getByRole('button', { name: 'Resume' })).toBeEnabled();
  expect(ui.getByLabelText(/Measure 1\..*Right D4\./)).toBeTruthy();
});

test('microphone access requires a deliberate action and denial leaves Touch available', async () => {
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
  const request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
  const ui = await launch();
  await tab('Settings');
  expect(ui.queryByRole('button', { name: 'Developer tools' })).toBeNull();
  await press('Input · Touch');
  await press('Microphone');
  expect(request).not.toHaveBeenCalled();
  await press('Test microphone');
  expect(request).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, expect.any(Object));
  expect(ui.getByText(/Microphone access was not granted/)).toBeTruthy();
  expect(audio.startMicrophone).not.toHaveBeenCalled();
  await press('Touch');
  expect(ui.getByRole('button', { name: 'C4' })).toBeEnabled();
  expect(repository.savePreferences).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'touch' }));
});

test('opening the destructive local erase confirmation does not erase any data', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await launch();
  await tab('Settings');
  await press('Erase local data');
  expect(alert).toHaveBeenCalledWith('Erase local data?', expect.stringContaining('cannot be undone'), [
    expect.objectContaining({ style: 'cancel' }),
    expect.objectContaining({ style: 'destructive', onPress: expect.any(Function) }),
  ]);
  expect(repository.clear).not.toHaveBeenCalled();
});
