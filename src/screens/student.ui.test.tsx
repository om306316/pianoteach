/// <reference types="jest" />
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, testRouter } from 'expo-router/testing-library';
import { Alert, Dimensions, PermissionsAndroid, StyleSheet } from 'react-native';

import StudentTabs from '../../app/(tabs)/_layout';
import Discover from '../../app/(tabs)/discover';
import Home from '../../app/(tabs)/home';
import Learn from '../../app/(tabs)/learn';
import Library from '../../app/(tabs)/library';
import Progress from '../../app/(tabs)/progress';
import Settings from '../../app/(tabs)/settings';
import Devices from '../../app/devices';
import ImportCenter from '../../app/import';
import Launch from '../../app/index';
import LessonPage from '../../app/lesson';
import Onboarding from '../../app/onboarding';
import Practice from '../../app/practice';
import Collection from '../../app/collection';
import Repertoire from '../../app/repertoire';
import Details from '../../app/song';
import { audio } from '../../modules/keyflow-audio';
import { playedExercise } from '../../tests/academy-replay';
import { midi } from '../../tests/music-fixtures';
import { key, referenceScore } from '../../tests/reference-score';
import { noteTrack, rollCommands } from '../../tests/skia';
import { academyExercise, academyLessons } from '../academy/content';
import { preferencesSchema, type Library as SavedLibrary, type Repository } from '../contracts';
import { openRepository } from '../data';
import { createLesson, curriculum } from '../engine';
import { compile } from '../engine/timeline';
import { parseMusicFile } from '../music';
import { checkpoint } from '../practice/session';
import { catalogue, filterCatalogue, findCatalogueSong, isBundled, libraryShelves, loadBundledArrangement } from '../repertoire';
import { studio, useDevice, useStudio } from '../runtime';
import * as documents from '../runtime/documents';
import { liftMs } from '../visuals/piano';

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
jest.mock('expo-crypto', () => {
  let id = 0;
  return { randomUUID: () => `test-run-${++id}` };
});
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({
  __esModule: true, ...jest.requireActual('react-native-reanimated/mock'),
}));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('../../tests/skia'));
jest.mock('../../modules/keyflow-audio', () => ({
  audioAvailable: true,
  audio: {
    nowMs: () => 1000, status: jest.fn(), devices: jest.fn(), connect: jest.fn(), disconnect: jest.fn(),
    pairedBluetoothDevices: jest.fn(), connectBluetooth: jest.fn(),
    onInput: jest.fn(), play: jest.fn(), stop: jest.fn(), silence: jest.fn(), playBacking: jest.fn(), stopBacking: jest.fn(),
    startMicrophone: jest.fn(), stopMicrophone: jest.fn(),
  },
}));
jest.mock('../data', () => ({ openRepository: jest.fn(), createCloud: () => null }));

const repository: jest.Mocked<Repository> = {
  load: jest.fn(), savePreferences: jest.fn(), updateSearches: jest.fn(), saveSong: jest.fn(), deleteSong: jest.fn(),
  favorite: jest.fn(), saveSession: jest.fn(), clear: jest.fn(), backup: jest.fn(), restore: jest.fn(),
};

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false, animation: 'none' }} />,
  index: Launch, onboarding: Onboarding, song: Details, devices: Devices,
  '(tabs)/_layout': StudentTabs, '(tabs)/home': Home, '(tabs)/learn': Learn,
  '(tabs)/discover': Discover,
  '(tabs)/library': Library, '(tabs)/progress': Progress, '(tabs)/settings': Settings,
  practice: Practice, lesson: LessonPage, import: ImportCenter, repertoire: Repertoire, collection: Collection,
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
  const setup = () => ui.getByRole('progressbar', { name: 'Setup' }).props.accessibilityValue.now;
  expect(setup()).toBe(14);
  await press('Continue');
  await press('Read music');
  await press('Jazz');
  expect(setup()).toBe(29);
  await press('Back');
  expect(setup()).toBe(14);
  await press('Continue');
  expect(ui.getByRole('button', { name: 'Read music' })).toBeSelected();
  expect(ui.getByRole('button', { name: 'Jazz' })).toBeSelected();
  await press('Continue');
  await press('15 min');
  await press('Score');
  await press('Continue');
  await press('Touch');
  await press('Continue');
  await press('Start quick check');
  const firstCheck = setup();
  await fireEvent(ui.getByRole('button', { name: 'C4' }), 'pressIn');
  await fireEvent(ui.getByRole('button', { name: 'C4' }), 'pressOut');
  await fireEvent(ui.getByRole('button', { name: 'E4' }), 'pressIn');
  expect(ui.getByText('You got it.')).toBeTruthy();
  await press('Continue');
  expect(setup()).toBeGreaterThan(firstCheck);
  expect(setup()).toBeLessThan(100);
  await press('Finish check');
  expect(setup()).toBe(100);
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

test('a first-use MIDI quick check retains its port when discovery finishes after the picker closes', async () => {
  const device = { id: '7', name: 'Keys', transport: 'usb' as const, ports: [{ number: 1, name: 'Notes' }] };
  const inventory = Promise.withResolvers<typeof device[]>();
  jest.mocked(audio.devices).mockResolvedValue([device]);
  const detach = jest.fn();
  jest.mocked(audio.onInput).mockReturnValueOnce(detach);
  const ui = await launch({ preferences: preferencesSchema.parse({ source: 'midi', haptics: false }) });
  for (const label of ['Continue', 'Continue', 'Continue', 'Continue', 'Start quick check']) await press(label);
  jest.mocked(audio.status).mockResolvedValue({ microphone: false, connected: device, port: 1 });
  jest.mocked(audio.devices).mockReturnValueOnce(inventory.promise);
  await press('Keys, Port 1 · Notes, connect');
  await act(async () => inventory.resolve([device]));
  expect(audio.disconnect).not.toHaveBeenCalled();
  const [receive] = jest.mocked(audio.onInput).mock.calls[0];
  await act(() => { receive(key(60, 1200)); receive(key(60, 1220, 'note_off')); receive(key(64, 1250)); });
  expect(ui.getByText('You got it.')).toBeVisible();
  expect(detach).not.toHaveBeenCalled();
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
  await press('Quick studies');
  expect(ui.getByRole('button', { name: /^Lesson 2: .*Locked/ })).toBeDisabled();
  await press('Start lesson');
  expect(ui.getPathname()).toBe('/practice');
  expect(ui.getSearchParams()).toMatchObject({ id: curriculum[0].id, mode: 'wait' });
  await testRouter.back('/learn');
  await tab('Library');
  await press('Import MIDI');
  expect(ui.getPathname()).toBe('/import');
  expect(ui.getByRole('button', { name: /^(Import MIDI|MIDI file)$/ })).toBeEnabled();
  await press('Back');
  expect(ui.getPathname()).toBe('/library');
});

test('the roadmap keeps status and skill text clear of rounded clipping on every non-current row', async () => {
  const options = { mode: 'wait', countInBeats: 0 } as const;
  const lesson = createLesson(curriculum[0], options);
  lesson.start(0);
  for (const [i, pitch] of [60, 62, 64, 67].entries()) lesson.input(key(pitch, i * 1000));
  const completed = checkpoint(curriculum[0], { id: 'first', options }, lesson.snapshot(), Date.now())!;
  const ui = await launch({
    preferences: preferencesSchema.parse({ onboarded: true, experience: 'intermediate' }),
    sessions: [completed],
  }, '/learn');
  await press('Quick studies');
  expect(ui.queryByText(/^Just unlocked/)).toBeNull();
  const rows = ui.getAllByRole('button', { name: /^Lesson \d+:/ });
  for (const state of ['Complete', 'Available', 'Locked']) {
    expect(rows.some(row => row.props.accessibilityLabel.endsWith(`. ${state}`))).toBe(true);
  }
  for (const row of rows) {
    const style = StyleSheet.flatten(row.props.style);
    if (style.overflow === 'hidden') {
      expect(style.borderRadius ?? 0).toBeLessThanOrEqual(style.padding ?? 0);
    }
  }
});

test('Learn marks an earned unlock on return, not initial placement, a section or repeated visits', async () => {
  const ui = await launch({}, '/learn');
  await press('Quick studies');
  expect(ui.getByText(curriculum[0].metadata.objective!)).toBeVisible();
  expect(ui.queryByText(/^Just unlocked/)).toBeNull();
  await tab('Profile');
  await press('Settings');
  await act(() => studio.preferences({ experience: 'intermediate' }));
  await tab('Learn');
  expect(ui.getByRole('button', { name: /^Lesson 2: .*Available/ })).toBeEnabled();
  expect(ui.queryByText(/^Just unlocked/)).toBeNull();
  await act(() => studio.preferences({ experience: 'beginner' }));

  const options = { mode: 'wait', countInBeats: 0 } as const;
  const lesson = createLesson(curriculum[0], options);
  lesson.start(0);
  for (const [i, pitch] of [60, 62, 64, 67].entries()) lesson.input(key(pitch, i * 1000));
  const full = checkpoint(curriculum[0], { id: 'full', options }, lesson.snapshot(), Date.now())!;
  await act(() => studio.saveSession({ ...full, id: 'section', fullSong: false, updatedAt: full.updatedAt - 1 }));
  expect(ui.getByRole('button', { name: /^Lesson 2: .*Locked/ })).toBeDisabled();
  expect(ui.queryByText(/^Just unlocked/)).toBeNull();
  await tab('Library');
  await act(() => studio.saveSession(full));
  await tab('Learn');
  expect(ui.getByRole('button', { name: /^Lesson 2: .*Available/ })).toBeEnabled();
  expect(ui.getByText(/^Just unlocked/)).toBeVisible();
  await tab('Library');
  await tab('Learn');
  expect(ui.queryByText(/^Just unlocked/)).toBeNull();
});

function academyInput() {
  jest.useFakeTimers();
  const connected = { id: 'keys', name: 'Keys', transport: 'virtual' as const, ports: [{ number: 1, name: 'Keys' }] };
  useDevice.setState({ status: { microphone: false, connected, port: 1 }, devices: [connected] });
  let now = 1000;
  jest.spyOn(audio, 'nowMs').mockImplementation(() => now);
  const listeners = new Set<Parameters<typeof audio.onInput>[0]>();
  jest.mocked(audio.onInput).mockImplementation(receive => {
    listeners.add(receive);
    return () => { listeners.delete(receive); };
  });
  return {
    preferences: preferencesSchema.parse({ onboarded: true, source: 'midi', sound: 'silent', haptics: false,
      strictHold: true, penalizeExtras: false, tolerateOctave: true }),
    input: (note: number, after: number, down = true) => act(() => {
      now += after;
      for (const receive of listeners) receive(key(note, now, down ? 'note_on' : 'note_off'));
    }),
    advance: (after: number) => act(async () => {
      now += after;
      await jest.advanceTimersByTimeAsync(32);
    }),
  };
}

test('Academy teaches on the real keyboard, plays a Demo, then grades guided MIDI without passing the assessment', async () => {
  const { preferences, advance, input } = academyInput();
  const ui = await launch({ preferences }, '/learn');
  const first = academyLessons()[0];
  await press('Start lesson');
  expect(ui.getPathname()).toBe('/lesson');
  expect(ui.getByText(first.teach.summary)).toBeVisible();
  await press('Next: Demo');
  expect(ui.getByText(first.demo.directions[0])).toBeVisible();
  await press('Watch demo');
  expect(ui.getSearchParams()).toMatchObject({ id: first.demo.exercise, mode: 'demo' });
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 960, height: 520 });
  expect(ui.getByTestId('piano-keys').props.pointerEvents).toBe('none');
  expect(ui.getByTestId('tile-runway')).toBeVisible();
  await press('Play');
  await advance(2000);
  expect(ui.getByText(/Finger 1/)).toBeVisible();
  await advance(13000);
  expect(ui.getByText('Demo complete')).toBeVisible();
  expect(repository.saveSession).not.toHaveBeenCalled();
  expect(audio.onInput).not.toHaveBeenCalled();
  await press('Start guided practice');
  expect(ui.getSearchParams()).toEqual({ id: first.guided[0].exercise });
  await press('Play');
  await input(62, 2000);
  expect(ui.getByLabelText(/Played D4 .*try Right C4/)).toBeVisible();
  await input(62, 100, false);
  await input(60, 100);
  await act(async () => jest.advanceTimersByTimeAsync(4000));
  expect(ui.getByText('Exercise complete')).toBeVisible();
  expect(ui.getByText(/1 correct .*1 wrong/)).toBeVisible();
  expect(ui.getByText(/Completed without a star/)).toBeVisible();
  expect(ui.queryByText(/XP total/)).toBeNull();
  expect(ui.getByText(academyExercise(first.guided[0].exercise)!.hints[0])).toBeVisible();
  await press('Back to Academy');
  expect(ui.getByRole('button', { name: /^Level 2: .*Locked/ })).toBeEnabled();
  await press('Continue lesson');
  expect(ui.getByText(first.guided[1].prompt)).toBeVisible();
  await press(/^Play: Low, middle, high/);
  expect(ui.getSearchParams()).toEqual({ id: first.guided[1].exercise });
  expect(useStudio.getState().sessions).toHaveLength(1);
}, 25_000);

test('a saved assessment unlocks the next lesson and earns stars; a rehearsal never replaces it', async () => {
  const { preferences, input } = academyInput();
  const [first, second] = academyLessons();
  const ui = await launch({ preferences }, `/lesson?id=${first.id}`);
  await press('5 · Assessment');
  await press(/^Start assessment:/);
  expect(ui.getByRole('button', { name: 'Practice controls' })).toBeEnabled();
  await press('Play');
  for (const pitch of [48, 60, 72, 60, 48, 72, 60]) {
    await input(pitch, 2000);
    await input(pitch, 10, false);
  }
  await act(async () => jest.advanceTimersByTimeAsync(5500));
  expect(ui.getByText('Lesson complete')).toBeVisible();
  expect(ui.getByLabelText('3 of 3 stars')).toBeVisible();
  expect(ui.getByText(/^\+\d+ XP .* XP total$/)).toBeVisible();
  expect(ui.getByText(first.completion.learned[0])).toBeVisible();
  const [saved] = useStudio.getState().sessions;
  expect(saved).toMatchObject({
    songId: first.assessment, completed: true, fullSong: false, metrics: { correct: 7, wrong: 0 },
    selection: { strictHold: false, tolerateOctave: false, penalizeExtras: true },
  });
  expect(repository.saveSession).toHaveBeenCalledWith(saved);
  await press(`Next lesson: ${second.title}`);
  expect(ui.getSearchParams()).toEqual({ id: second.id });
  expect(ui.getByText(second.teach.summary)).toBeVisible();
  await press('5 · Assessment');
  await press('Free practice');
  expect(ui.getByText(/Free practice · not graded/)).toBeVisible();
  await press('Play');
  await input(60, 4000);
  await press('Pause');
  expect(useStudio.getState().sessions).toEqual([saved]);
}, 25_000);

test('Home and Library open the same Academy phrase; playing it returns to the full offline edition without passing it', async () => {
  const { preferences, input } = academyInput();
  const sessions = academyLessons().slice(0, 3).map((lesson, i) => playedExercise(lesson.assessment, i + 1));
  const ui = await launch({ preferences, sessions });
  const edition = 'au-clair-de-la-lune--l1-melody';
  const exercise = academyExercise('keyflow-academy-w01-l04-e4')!;
  await press('Continue Academy: Finding Middle C');
  expect(ui.getSearchParams()).toEqual({ id: exercise.lesson });
  await press('4 · Practice');
  const full = 'Open full edition: Au clair de la lune';
  await fireEvent.press(await ui.findByRole('button', { name: full }));
  expect(ui.getSearchParams()).toEqual({ id: edition });
  expect(await ui.findByText(/16 measures · 60 BPM/)).toBeVisible();
  await press('Open all arrangements of Au clair de la lune');
  expect(ui.getSearchParams()).toEqual({ id: 'au-clair-de-la-lune', edition });
  expect(ui.getByRole('button', { name: 'Choose Melody' })).toBeSelected();
  await press('Choose Melody + simple bass');
  expect(ui.queryByRole('button', { name: /^Academy: Finding Middle C/ })).toBeNull();
  await press(/^Academy: .*Locked$/);
  expect(ui.getByText('Lesson locked')).toBeVisible();
  await press('Back');
  await press('Choose Melody');
  await press('Academy: Finding Middle C. Available');
  expect(ui.getSearchParams()).toEqual({ id: exercise.lesson, exercise: exercise.id });
  expect(ui.getByText(/Measures 1–4 · Melody · Level 1 .*Right hand/)).toBeVisible();
  await press(`Play: ${exercise.title}`);
  await press('Play');
  for (const pitch of [60, 60, 60, 62, 64, 62, 60, 64, 62, 62, 60]) {
    await input(pitch, 2000);
    await input(pitch, 50, false);
  }
  await act(async () => jest.advanceTimersByTimeAsync(5000));
  expect(ui.getByText('Exercise complete')).toBeVisible();
  await press(full);
  expect(ui.getPathname()).toBe('/song');
  expect(ui.getSearchParams()).toEqual({ id: edition });
  expect(useStudio.getState().sessions[0]).toMatchObject({
    songId: exercise.id, fullSong: false, completed: true, selection: { hand: 'right' }, metrics: { correct: 11 },
  });
  expect(useStudio.getState().sessions.some(session => session.songId === edition)).toBe(false);
  await press('Open all arrangements of Au clair de la lune');
  expect(ui.getByRole('button', { name: 'Start Melody' })).toBeEnabled();
}, 35_000);

test('a narrow Library, lesson, piano and resume prompt agree that the Lullaby pickup is bar 0', async () => {
  const { preferences, input } = academyInput();
  const window = Dimensions.get('window');
  const exercise = academyExercise('keyflow-academy-w04-l04-e3')!;
  const lessons = academyLessons();
  const sessions = lessons.slice(0, lessons.findIndex(l => l.id === exercise.lesson)).map((l, i) => playedExercise(l.assessment, i + 1));
  await act(() => Dimensions.set({ window: { ...window, width: 320, height: 640, fontScale: 1.5 } }));
  try {
    const ui = await launch({ preferences, sessions }, '/song?id=brahms-lullaby--l2-melody');
    expect(await ui.findByText('This edition · Measures 0–4 (including pickup) · right hand')).toBeVisible();
    await press('Academy: Skipping Notes. Available');
    expect(ui.getByText(/Measures 0–4 \(including pickup\) · /)).toBeVisible();
    await press(`Play: ${exercise.title}`);
    expect(ui.getByLabelText(/^Measure 0\. Play Right E4/)).toBeVisible();
    await press('Play');
    await input(64, 1800);
    await input(64, 50, false);
    await press('Back');
    expect(useStudio.getState().sessions[0]).toMatchObject({ songId: exercise.id, measure: 1, index: 1, completed: false });
    expect(ui.getByText('Resume at measure 0')).toBeVisible();
    await press(`Resume: ${exercise.title}`);
    expect(ui.getByLabelText(/^Measure 0\. Play Right E4/)).toBeVisible();
  } finally {
    await act(() => Dimensions.set({ window }));
  }
}, 25_000);

test('the skill tree opens earned, parallel and locked paths with assessment-backed skill links', async () => {
  const sessions = academyLessons().slice(0, 8).map((l, i) => playedExercise(l.assessment, i + 1));
  const ui = await launch({ sessions }, '/learn');
  await press('Skill tree');
  expect(ui.getByRole('button', { name: /^World 1: .*Mastered\. 100%/ })).toBeEnabled();
  for (const world of [2, 3]) {
    expect(ui.getByRole('button', { name: new RegExp(`^World ${world}: .*Available. 0%`) })).toBeEnabled();
  }
  await press(/^World 4: .*Locked/);
  expect(ui.getByText('World locked')).toBeVisible();
  expect(ui.getByText(/First complete Rhythm Challenge and Sheet Music Challenge/)).toBeVisible();
  await press('Skill tree');
  await press(/^World 3: /);
  await press(/^Treble clef\. .*Open Treble Clef/);
  expect(ui.getSearchParams()).toEqual({ id: academyLessons()[16].id });
  expect(ui.getByText(academyLessons()[16].teach.summary)).toBeVisible();
});

test('a named challenge records actual key presses, not the surrounding boss or a repeat XP payout', async () => {
  const { preferences, input } = academyInput();
  const sessions = academyLessons().slice(0, 7).map((l, i) => playedExercise(l.assessment, i + 1));
  const ui = await launch({ preferences, sessions }, '/learn');
  await press('Challenges');
  await press('Five clean notes. Available');
  await press('Play: Five clean notes');
  for (const replay of [false, true]) {
    await press('Play');
    for (const note of [60, 62, 64, 65, 67]) {
      await input(note, note === 60 ? 2000 : 900);
      await input(note, 100, false);
    }
    await act(async () => jest.advanceTimersByTimeAsync(5500));
    expect(ui.getByText('Challenge complete · Five clean notes')).toBeVisible();
    expect(ui.getByText(replay ? /Best score kept · no new XP/ : /^\+\d+ XP/)).toBeVisible();
    if (!replay) await press('Play again');
  }
  await press('View progress');
  expect(ui.getByText(/7 lessons complete .*1 playing challenge/)).toBeVisible();
  expect(ui.getByText('First star · Earned')).toBeVisible();
  expect(ui.getByText('World champion · Next goal')).toBeVisible();
  expect(ui.getByText('Weekly goal · 1 / 3 days')).toBeVisible();
  await press('Open Academy');
  await press('Challenges');
  expect(ui.getByRole('button', { name: 'Five clean notes. Earned' })).toBeEnabled();
}, 25_000);

test('locked lessons explain prerequisites and their exercise deep links reject every mode', async () => {
  const [first, second] = academyLessons();
  const ui = await launch({}, '/learn');
  await press(/^Level 2: .*Locked/);
  expect(ui.getByText(`First complete ${first.title}.`)).toBeVisible();
  expect(ui.queryByText(second.teach.summary)).toBeNull();
  for (const extra of ['', '&mode=demo', '&resume=1', '&free=1']) {
    await testRouter.push(`/practice?id=${second.assessment}${extra}`);
    expect(ui.getByText('Exercise unavailable')).toBeVisible();
    expect(ui.queryByTestId('practice-stage')).toBeNull();
  }
  await testRouter.push(`/practice?id=${first.assessment}&tempo=70`);
  expect(ui.getByText('Check selection')).toBeVisible();
  expect(repository.saveSession).not.toHaveBeenCalled();
});

test('an Academy checkpoint resumes the written hand and count-in, waits for the final lift and supports retry', async () => {
  const { preferences, advance, input } = academyInput();
  const sessions = academyLessons().slice(0, 11).map((lesson, i) => playedExercise(lesson.assessment, i + 1));
  const id = 'keyflow-academy-w02-l04-e4';
  const ui = await launch({ preferences, sessions }, `/lesson?id=keyflow-academy-w02-l04&exercise=${id}`);
  expect(ui.getByText(/^To hear the right hand, use Touch or MIDI/)).toBeVisible();
  await press(/^Play: An anchor under the tune/);
  await press('Practice controls');
  await tab('Playback');
  expect(ui.getByText(/60 BPM · 4 count-in beats/)).toBeVisible();
  expect(ui.queryByRole('button', { name: 'Increase Tempo' })).toBeNull();
  const backing = () => ui.getByRole('switch', { name: 'Hear other hand' });
  expect(backing()).toBeDisabled();
  await press('App piano');
  expect(backing()).not.toBeChecked();
  await fireEvent.press(backing());
  await press('Apply controls');
  await press('Play');
  await advance(3999);
  expect(ui.getByLabelText(/Count in 1 .*Left C3/)).toBeVisible();
  expect(audio.playBacking).not.toHaveBeenCalled();
  await input(48, 1);
  expect(audio.playBacking).toHaveBeenCalledWith(64, expect.any(Number), 1000);
  await input(48, 4000, false);
  await input(53, 0);
  await press('Back');
  const [partial] = useStudio.getState().sessions;
  expect(partial).toMatchObject({
    songId: id, completed: false, index: 1, fullSong: false,
    selection: { countInBeats: 4, tempo: 60, hand: 'left', assessRelease: true },
  });
  await press(/^Resume: An anchor under the tune/);
  expect(useStudio.getState().preferences.sound).toBe('silent');
  expect(ui.getByLabelText(/Measure 2\. Play Left F3/)).toBeVisible();
  await press('Resume');
  await advance(3999);
  expect(ui.getByLabelText(/Count in 1 .*Left F3/)).toBeVisible();
  for (const note of [53, 55]) {
    await input(note, note === 53 ? 1 : 0);
    await input(note, 4000, false);
  }
  await input(48, 0);
  await advance(3900);
  expect(ui.getByText('Release C3')).toBeVisible();
  await input(48, 500, false);
  await act(async () => jest.advanceTimersByTimeAsync(1300));
  expect(ui.getByText('Try again')).toBeVisible();
  expect(ui.getByText(/Held too long/)).toBeVisible();
  expect(useStudio.getState().sessions[0]).toMatchObject({
    id: partial.id, completed: true, fullSong: false, metrics: { correct: 3, wrong: 1, observations: { overholds: 1 } },
  });
  await press('Play again');
  expect(ui.getByLabelText(/Measure 1\. Play Left C3/)).toBeVisible();
}, 25_000);

test('repeated navigation from Home through Library and back leaves no practice route or input listener', async () => {
  const song = referenceScore();
  const ui = await launch({ songs: [song] });
  for (let visit = 0; visit < 10; visit++) {
    await tab('Library');
    await fireEvent.changeText(ui.getByLabelText('Search'), song.title);
    await fireEvent.press(ui.getByText(song.title));
    await press('Learn Song');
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

test('Back from the unplayed sharp-chord demo returns to the selected piece without recording progress', async () => {
  const ui = await launch({}, '/library');
  await fireEvent.changeText(ui.getByLabelText('Search'), 'third');
  await fireEvent.press(ui.getByText('Change just the third'));
  for (let i = 1; i < 4; i++) await press('Increase From measure');
  await press('Play Song');
  expect(ui.getPathname()).toBe('/practice');
  expect(ui.getByLabelText(/^Measure 4\. Play Right C4 D sharp 4 G4\./)).toBeVisible();
  await press('Back');
  expect(ui.getPathname()).toBe('/song');
  expect(ui.getByText('Change just the third')).toBeVisible();
  await press('Back');
  expect(ui.getPathname()).toBe('/library');
  expect(repository.saveSession).not.toHaveBeenCalled();
  expect(audio.play).not.toHaveBeenCalled();
});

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
  await press('Favourites');
  await fireEvent.press(ui.getByText(song.title));
  expect(ui.getPathname()).toBe('/song');
  expect(ui.getByRole('button', { name: 'Remove Two bars from favorites' })).toBeEnabled();
  await press('Right');
  await press('Learn Song');
  expect(ui.getPathname()).toBe('/practice');
  expect(ui.getSearchParams()).toMatchObject({ id: song.id, hand: 'right', mode: 'wait' });
  expect(ui.getByRole('button', { name: 'Play' })).toBeEnabled();
  expect(ui.getByLabelText(/Measure 1\. Play Right C4\./)).toBeTruthy();
});

test('Library shortcuts use real skills and imports; the selected score view applies to this run only', async () => {
  const song = { ...referenceScore(), sourceType: 'midi' as const };
  song.tracks[0].name = song.title;
  const ui = await launch({ songs: [song] }, '/library');
  const field = ui.getByLabelText('Search');
  await fireEvent(field, 'focus');
  await press('Search for notes');
  expect(field).toHaveDisplayValue('notes');
  expect(ui.getByText(curriculum[0].title)).toBeVisible();
  expect(ui.queryByText(song.title)).toBeNull();
  await press('Clear');
  await press('My Imported Songs');
  expect(ui.queryByText(curriculum[0].title)).toBeNull();
  await fireEvent.press(ui.getByText(song.title));
  expect(ui.getByText(song.title)).toBeVisible();
  expect(ui.getByText('1 track')).toBeVisible();
  await press('Score');
  await press('Learn Song');
  expect(ui.getByRole('button', { name: 'Switch to Both' })).toBeEnabled();
  expect(useStudio.getState().preferences.style).toBe('tiles');
  expect(repository.savePreferences).not.toHaveBeenCalled();
  expect(repository.saveSession).not.toHaveBeenCalled();
});

test('sorting the local list keeps the selected collection and opens the matching file', async () => {
  const melody = { ...referenceScore(), id: 'import:b', title: 'Ballad', composer: 'Adams' };
  const study = { ...melody, id: 'import:a', title: 'Arpeggio', composer: 'Young' };
  const ui = await launch({ songs: [melody, study] }, '/library');
  await press('My Imported Songs');
  const titles = () => ui.getAllByText(/^(Arpeggio|Ballad)$/).map(node => node.props.children);
  await press('Sort');
  await press('Title');
  expect(titles()).toEqual(['Arpeggio', 'Ballad']);
  await press('Sort');
  await press('Composer');
  expect(titles()).toEqual(['Ballad', 'Arpeggio']);
  expect(ui.getByRole('button', { name: 'My Imported Songs' })).toBeSelected();
  await press('Learn Ballad');
  expect(ui.getSearchParams()).toMatchObject({ id: melody.id, mode: 'wait' });
});

test('Discover opens curated collections and Library filters by arrangement level independently of lesson difficulty', async () => {
  const ui = await launch({}, '/discover');
  await press('Popular Piano Pieces');
  expect(ui.getSearchParams()).toMatchObject({ id: 'popular-piano-pieces' });
  await press('Back');
  await press('Classical Essentials');
  expect(ui.getSearchParams()).toMatchObject({ id: 'classical-essentials' });
  await press('Back');
  await press('Anime and Game Music');
  expect(ui.getSearchParams()).toMatchObject({ id: 'anime-and-game-music' });
  await press('Back');
  await tab('Library');
  await press('Recently Added');
  expect(await ui.findByText(/^[1-9]\d* pieces · Saved/)).toBeVisible();
  await press('Clear');
  await press('Filters');
  for (const { level, label } of catalogue.levels) {
    expect(ui.getByRole('button', { name: `Level ${level} · ${level === 3 ? 'Beginner' : label}` })).toBeEnabled();
  }
  await press('Level 3 · Beginner');
  await press('One hand');
  expect(ui.queryByRole('button', { name: /^Canon in D[,.]/ })).toBeNull();
  await press('Two hands');
  expect(ui.getByRole('button', { name: /^Canon in D[,.]/ })).toBeVisible();
  await press('All hands');
  await press('Level 2 · Easy');
  const matches = filterCatalogue({ level: 2, availability: 'now' }, { onDevice: isBundled });
  expect(ui.getByText(new RegExp(`^${matches.length} pieces · Saved`))).toBeVisible();
  await press('Hide filters');
  await press('Clear');
  await press('Filters');
  await press('Beginner');
  await press('KeyFlow lessons');
  expect(ui.getByText(curriculum[0].title)).toBeVisible();
  expect(ui.queryByText(/matching songs/)).toBeNull();
}, 30_000);

test('Library genre filters show only ready editions and never an unimported listing', async () => {
  const shelf = libraryShelves.find(item => item.id === 'bollywood')!;
  const total = filterCatalogue({ shelf: shelf.id }, { onDevice: () => true }).length;
  expect(total).toBeGreaterThan(36);
  const ui = await launch({}, '/library');
  await press('Filters');
  await press(shelf.title);
  const scored = filterCatalogue({ shelf: shelf.id, availability: 'now' }, { onDevice: isBundled }).length;
  expect(scored).toBeLessThan(total);
  expect(await ui.findByText(`${scored} ${scored === 1 ? 'piece' : 'pieces'} · Saved on this device`)).toBeVisible();
  expect(ui.queryByRole('button', { name: 'Needs import' })).toBeNull();
  await fireEvent.changeText(ui.getByLabelText('Search'), 'Tum Hi Ho');
  expect(ui.queryByText('Import to play')).toBeNull();
  expect(ui.queryByText('Tum Hi Ho')).toBeNull();
  await tab('Discover');
  await fireEvent.changeText(ui.getByLabelText('Song, show or composer'), 'Tum Hi Ho');
  await press(/^KeyFlow catalogue \(/);
  await press('Needs import');
  expect(ui.getByText('Tum Hi Ho')).toBeVisible();
  await press('Playable now');
  expect(ui.getByText('No catalogue matches for this filter.')).toBeVisible();
  await tab('Library');
  expect(ui.queryByText('Tum Hi Ho')).toBeNull();
});

test('a catalogue arrangement opens from Library and its left hand alone completes in Wait for Me with saved progress', async () => {
  const preferences = preferencesSchema.parse({ onboarded: true, source: 'midi', sound: 'silent', haptics: false });
  const connected = { id: 'keys', name: 'Keys', transport: 'virtual' as const, ports: [{ number: 1, name: 'Keys' }] };
  useDevice.setState({ status: { microphone: false, connected, port: 1 }, devices: [connected] });
  let now = 1000;
  jest.spyOn(audio, 'nowMs').mockImplementation(() => now);
  const listeners = new Set<Parameters<typeof audio.onInput>[0]>();
  jest.mocked(audio.onInput).mockImplementation(receive => {
    listeners.add(receive);
    return () => { listeners.delete(receive); };
  });
  const entry = findCatalogueSong('ode-to-joy')!;
  const target = entry.arrangements.find(item => item.handMode === 'both_hands' && item.handsStatus !== 'unknown')!;
  const ui = await launch({ preferences });
  await tab('Library');
  await fireEvent.changeText(ui.getByLabelText('Search'), 'ode to joy');
  await press(/^Ode to Joy[,.]/);
  expect(ui.getPathname()).toBe('/repertoire');
  expect(ui.getAllByRole('button', { name: /^Practice / })).toHaveLength(entry.arrangements.length);
  await fireEvent.press(await ui.findByRole('button', { name: `Practice ${target.title}` }));
  expect(ui.getPathname()).toBe('/song');
  expect(await ui.findByText(`${entry.title} — ${target.title}`)).toBeVisible();
  expect(ui.queryByRole('button', { name: 'Delete piece' })).toBeNull();
  await press('Left');
  await press('Learn Song');
  expect(ui.getPathname()).toBe('/practice');
  expect(ui.getSearchParams()).toMatchObject({ id: target.id, hand: 'left', mode: 'wait' });
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 540 });
  await press('Play');
  const events = compile(loadBundledArrangement(target.id), { hand: 'left' }).events;
  expect(events.length).toBeGreaterThan(4);
  now += 4000;
  // Wait for Me holds each note at the line, so press once it has arrived rather than early.
  for (const event of events) {
    now += 5000;
    await act(() => { for (const note of event.notes) for (const receive of listeners) receive(key(note.midiNote, now)); });
    now += 300;
    await act(() => { for (const note of event.notes) for (const receive of listeners) receive(key(note.midiNote, now, 'note_off')); });
  }
  expect(await ui.findByText('Practice complete', {}, { timeout: 4000 })).toBeVisible();
  expect(repository.saveSession).toHaveBeenCalledWith(expect.objectContaining({
    songId: target.id, completed: true, fullSong: false, selection: expect.objectContaining({ hand: 'left' }),
    metrics: expect.objectContaining({ wrong: 0, left: expect.objectContaining({ correct: expect.any(Number) }) }),
  }));
}, 30_000);

test('practice refuses a hand that an arrangement cannot split instead of guessing by pitch', async () => {
  const unknown = catalogue.songs.flatMap(song => song.arrangements).find(item => item.handsStatus === 'unknown')!;
  const ui = await launch({}, `/practice?id=${unknown.id}&hand=left`);
  expect(await ui.findByText('Check selection')).toBeVisible();
  expect(ui.getByText(/does not mark which hand/)).toBeVisible();
  expect(repository.saveSession).not.toHaveBeenCalled();
});

describe('tablet rotation and split screen', () => {
  const original = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };

  async function resize(width: number, height: number, fontScale = 1) {
    await act(() => Dimensions.set({ window: { width, height, scale: 2, fontScale } }));
  }

  beforeEach(() => resize(1280, 800));
  afterEach(async () => { await act(() => Dimensions.set(original)); });

  test('five destinations keep a Discover query and Profile selection across dock and rail layouts', async () => {
    const ui = await launch({}, '/library');
    expect(ui.getAllByRole('tab').map(node => node.props.accessibilityLabel)).toEqual(
      ['Home', 'Learn', 'Library', 'Discover', 'Profile'],
    );
    expect(ui.getByTestId('library-grid')).toBeVisible();
    await tab('Discover');
    await press('Try River Flows in You');
    await resize(360, 720);
    expect(ui.getByPlaceholderText('Search songs, anime, movies, artists...')).toHaveDisplayValue('River Flows in You');
    await tab('Library');
    expect(ui.getByTestId('library-list')).toBeVisible();
    expect(ui.getByLabelText('Search')).toHaveDisplayValue('');
    await tab('Profile');
    expect(ui.getPathname()).toBe('/progress');
    await press('Settings');
    expect(ui.getPathname()).toBe('/settings');
    await resize(1280, 800);
    expect(ui.getByRole('tab', { name: 'Profile' })).toBeSelected();
    await press('Progress');
    expect(ui.getPathname()).toBe('/progress');
    await tab('Discover');
    expect(ui.getByLabelText('Song, show or composer')).toHaveDisplayValue('River Flows in You');
  });

  test.each([{ width: 1280, height: 800, fontScale: 1 }, { width: 320, height: 640, fontScale: 2 }])(
    'collection artwork leaves room for the playable count at width $width and font scale $fontScale', async size => {
      await resize(size.width, size.height, size.fontScale);
      const ui = await launch({}, '/collection?id=classical-essentials');
      const count = await ui.findByText(/^\d+ songs · [1-9]\d* playable now$/);
      const [cover] = count.parent!.parent!.queryAll(node => node.props.importantForAccessibility === 'no-hide-descendants');
      const { width, height } = StyleSheet.flatten(cover.props.style);
      expect(width).toBeGreaterThan(0);
      expect(width).toBeLessThan(size.width / 2);
      expect(height).toBe(width);
      await press('Playable now');
      await press(/^Ode to Joy[,.]/);
      expect(ui.getPathname()).toBe('/repertoire');
    },
  );

  function impactBodies(runway: ReturnType<typeof screen.getByTestId>) {
    const [rail] = runway.queryAll(n => n.type === 'SkRect' && n.props.height === 2);
    const layers = runway.queryAll(n => n.type === 'SkPicture' ||
      (n.type === 'SkGroup' && n.props.clip?.height === rail.props.y));
    expect(layers.map(n => n.type)).toEqual(['SkPicture', 'SkGroup', 'SkPicture', 'SkPicture', 'SkPicture', 'SkPicture']);
    return rollCommands(noteTrack(layers[1])).bodies;
  }

  test('live Learn and Concert switches keep an unfinished chord; the last impact outlives saving, not grading', async () => {
    jest.useFakeTimers();
    const song = referenceScore();
    song.tracks[0].notes = song.tracks[0].notes.slice(4).map(n => ({ ...n, measure: 1, startBeat: n.startBeat - 4 }));
    song.totalMeasures = 1;
    const preferences = preferencesSchema.parse({ onboarded: true, source: 'midi', sound: 'silent', haptics: false });
    const connected = { id: 'test', name: 'Test', transport: 'virtual' as const, ports: [{ number: 1, name: 'Test' }] };
    useDevice.setState({ status: { microphone: false, connected, port: 1 }, devices: [connected] });
    let now = 1000;
    jest.spyOn(audio, 'nowMs').mockImplementation(() => now);
    const detach = jest.fn();
    jest.mocked(audio.onInput).mockReturnValueOnce(detach);
    const ui = await launch({ songs: [song], preferences }, `/practice?id=${song.id}`);
    await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 540 });
    await press('Play');
    const [receive] = jest.mocked(audio.onInput).mock.calls[0];
    await act(() => {
      now += 2000;
      receive(key(62, now));
      receive(key(62, now += 10, 'note_off'));
      receive(key(60, now += 10));
    });
    expect(ui.getByText(/1 of 3/)).toBeVisible();
    await press('Switch to Concert');
    const runway = () => ui.getByTestId('tile-runway');
    expect(impactBodies(runway())[0].gradient).toBeDefined();
    await press('Keyboard zoom');
    await press('Full Keyboard');
    expect(ui.getByLabelText(/Keyboard A0–C8$/)).toBeVisible();
    await press('Pan higher');
    expect(ui.queryByLabelText(/Keyboard A0–C8$/)).toBeNull();
    await press('Focused');
    expect(repository.savePreferences).toHaveBeenLastCalledWith(expect.objectContaining({ keyboardZoom: 'focused' }));
    expect(ui.getByRole('button', { name: 'Focused' })).toBeSelected();
    await press('Close keyboard zoom');
    expect(ui.getByRole('button', { name: 'Pause' })).toBeEnabled();
    expect(ui.getByText(/1 of 3/)).toBeVisible();
    await act(() => {
      receive(key(64, now += 10));
      receive(key(67, now += 10));
    });
    expect(ui.getByLabelText(/Right A4/)).toBeVisible();
    await press('Switch to Learn');
    expect(impactBodies(runway())[0].gradient).toBeUndefined();
    await press('Switch to Concert');
    expect(ui.getByLabelText(/Right A4/)).toBeVisible();
    expect(audio.onInput).toHaveBeenCalledTimes(1);
    expect(detach).not.toHaveBeenCalled();
    expect(repository.saveSession).not.toHaveBeenCalled();
    await act(() => { receive(key(69, now += 1000)); });
    expect(detach).toHaveBeenCalledTimes(1);
    expect(repository.saveSession).toHaveBeenCalledTimes(1);
    expect(repository.saveSession).toHaveBeenCalledWith(expect.objectContaining({
      songId: song.id, completed: true, index: 2,
      metrics: expect.objectContaining({ correct: 4, wrong: 1 }),
    }));
    const final = ui.getByTestId('tile-runway', { includeHiddenElements: true });
    expect(impactBodies(final).at(-1)!.gradient).toBeDefined();
    expect(rollCommands(noteTrack(final)).labels.map(n => n.text).join('')).toContain('A4');
    expect(ui.queryByRole('button', { name: 'Play' })).toBeNull();
    // The final A4 lasts two seconds; only its last particles can outlive it.
    await act(async () => jest.advanceTimersByTimeAsync(2949));
    expect(ui.getByTestId('tile-runway', { includeHiddenElements: true })).toBe(final);
    expect(ui.queryByText('Practice complete')).toBeNull();
    await act(async () => jest.advanceTimersByTimeAsync(2));
    expect(ui.queryByTestId('tile-runway', { includeHiddenElements: true })).toBeNull();
    expect(ui.getByText('Practice complete')).toBeVisible();
    expect(repository.saveSession).toHaveBeenCalledTimes(1);
  });

  test('the scratch preview plays once without studio I/O, cancels cleanly, and only Apply saves a look', async () => {
    jest.useFakeTimers();
    const song = referenceScore();
    const ui = await launch({ songs: [song] }, `/practice?id=${song.id}`);
    await press('Practice controls');
    await press('Small');
    await tab('Visualizer');
    await press('Golden Shatter');
    const preview = ui.getByRole('button', { name: 'Replay silent Golden Shatter preview' });
    await fireEvent.layout(preview, { width: 420, height: 132 });
    const field = preview.queryAll(n => n.props.testID === 'practice-stage')[0];
    await fireEvent.layout(field, { width: 420, height: 132 });
    const labels = () => rollCommands(noteTrack(preview)).labels.map(n => n.text).join('');
    const bodies = () => impactBodies(preview.queryAll(n => n.props.testID === 'tile-runway')[0]);
    const targets = () => preview.queryAll(n => n.props.testID === 'piano-keys')[0]
      .queryAll(n => n.type === 'SkRect' && n.props.height === 2.5);
    const waiting = bodies();
    expect(waiting).toHaveLength(3);
    expect(targets()).toHaveLength(3);
    expect(labels()).toBe('C4E4G4');
    await act(async () => jest.advanceTimersByTimeAsync(560));
    expect(labels()).toBe('C4E4G4');
    expect(targets()).toHaveLength(0);
    const sounding = bodies();
    expect(sounding).toHaveLength(3);
    expect(sounding).toEqual(waiting);
    await act(async () => jest.advanceTimersByTimeAsync(2100));
    expect(labels()).toBe('C4E4G4');
    expect(targets()).toHaveLength(3);
    await fireEvent.press(preview);
    await press('Cancel');
    await act(async () => jest.advanceTimersByTimeAsync(2500));
    expect(audio.onInput).not.toHaveBeenCalled();
    expect(audio.play).not.toHaveBeenCalled();
    expect(audio.startMicrophone).not.toHaveBeenCalled();
    expect(repository.saveSession).not.toHaveBeenCalled();
    expect(repository.savePreferences).not.toHaveBeenCalled();
    expect(ui.getByRole('button', { name: 'Switch to Concert' })).toBeEnabled();
    await press('Practice controls');
    expect(ui.getByRole('button', { name: 'Medium' })).toBeSelected();
    await press('Large');
    await tab('Visualizer');
    await press('Crystal');
    await press('Apply controls');
    expect(repository.savePreferences).toHaveBeenCalledTimes(1);
    expect(repository.savePreferences).toHaveBeenCalledWith(expect.objectContaining({
      keyboardSize: 'large',
      visualizer: expect.objectContaining({ mode: 'concert', preset: 'crystal' }),
    }));
    expect(ui.getByRole('button', { name: 'Switch to Learn' })).toBeEnabled();
    expect(ui.getByRole('button', { name: 'Play' })).toBeEnabled();
  });

  test('debug USB exercise shows real practice cues without saving a grade on pause or completion', async () => {
    jest.useFakeTimers();
    const preferences = preferencesSchema.parse({ onboarded: true, source: 'midi' });
    const connected = { id: 'keys', name: 'Piano', transport: 'usb' as const, ports: [{ number: 0, name: 'Keys' }] };
    useDevice.setState({ status: { microphone: false, connected, port: 0 } });
    jest.mocked(audio.status).mockResolvedValue({ microphone: false, connected, port: 0 });
    let now = 1000;
    jest.spyOn(audio, 'nowMs').mockImplementation(() => now);
    jest.spyOn(console, 'info').mockImplementation(() => {});
    const listeners = new Set<Parameters<typeof audio.onInput>[0]>();
    jest.mocked(audio.onInput).mockImplementation(receive => {
      listeners.add(receive);
      return () => { listeners.delete(receive); };
    });
    const ui = await launch({ preferences }, '/devices');
    await fireEvent.press(await ui.findByRole('button', { name: 'USB study: warmup' }));
    expect(ui.getPathname()).toBe('/practice');
    expect(ui.getByText(/USB check .*Not saved/)).toBeVisible();
    const observers = new Set(listeners);
    await press('Play');
    expect(listeners.size).toBe(observers.size + 1);
    now += 2000;
    const send = (pitch: number, down: boolean) => act(() => {
      const event = key(pitch, now, down ? 'note_on' : 'note_off');
      for (const receive of listeners) receive(event);
    });
    await send(62, true);
    expect(ui.getByLabelText(/Played D4 .*try Right C4/)).toBeVisible();
    await send(62, false);
    await press('Pause');
    await press('Resume');
    for (const pitch of [60, 62, 64, 67]) {
      now += 1000;
      await send(pitch, true);
      await send(pitch, false);
    }
    expect(listeners).toEqual(observers);
    // Wait finishes on the final G4 attack. Only the written beat and lever return remain.
    await act(async () => jest.advanceTimersByTimeAsync(1000 + liftMs - 1));
    expect(ui.queryByText('Practice complete')).toBeNull();
    await act(async () => jest.advanceTimersByTimeAsync(1));
    expect(ui.getByText('Practice complete')).toBeVisible();
    expect(ui.getByText(/4 correct .*1 wrong/)).toBeVisible();
    expect(repository.saveSession).not.toHaveBeenCalled();
    expect(audio.startMicrophone).not.toHaveBeenCalled();
  });

  test('Library keeps the query, active filter and selected piece when changing navigation layout', async () => {
    const song = referenceScore();
    const copy = { ...song, id: 'midi-copy', title: 'Two bars MIDI', sourceType: 'midi' as const };
    const ui = await launch({ songs: [song, copy] });
    expect(ui.getByRole('tab', { name: 'Home' })).toBeSelected();
    await tab('Library');
    await fireEvent.changeText(ui.getByLabelText('Search'), 'two bars');
    expect(ui.getByText(copy.title)).toBeVisible();
    await press('Filters');
    await press('Exercise');
    for (const [width, height] of [[800, 1280], [420, 800]]) {
      await resize(width, height);
      expect(ui.getByRole('tab', { name: 'Library' })).toBeSelected();
      expect(ui.getByLabelText('Search')).toHaveDisplayValue('two bars');
      expect(ui.getByRole('button', { name: 'Exercise' })).toBeSelected();
      expect(ui.getByText(/1 piece · Saved/)).toBeVisible();
      expect(ui.queryByText(copy.title)).toBeNull();
    }
    await fireEvent.press(ui.getByText(song.title));
    expect(ui.getPathname()).toBe('/song');
    await press('Right');
    await resize(960, 600);
    expect(ui.getByRole('button', { name: 'Right' })).toBeSelected();
    await press('Learn Song');
    expect(ui.getPathname()).toBe('/practice');
    expect(ui.getSearchParams()).toMatchObject({ id: song.id, hand: 'right' });
  });

  test('active MIDI practice survives rotation and a narrow split; view controls pause without restarting', async () => {
    const song = referenceScore();
    const preferences = preferencesSchema.parse({ onboarded: true, source: 'midi', haptics: false });
    const connected = { id: 'keys', name: 'Piano', transport: 'usb' as const, ports: [{ number: 1, name: 'Keys' }] };
    useDevice.setState({ status: { microphone: false, connected, port: 1 }, devices: [connected] });
    let now = 1000;
    jest.spyOn(audio, 'nowMs').mockImplementation(() => now);
    const detach = jest.fn();
    jest.mocked(audio.onInput).mockReturnValueOnce(detach);
    const ui = await launch({ songs: [song], preferences }, `/song?id=${song.id}`);
    await press('Learn Song');
    expect(ui.getByText('USB MIDI connected')).toBeVisible();
    expect(ui.getByText('Controls')).toBeVisible();
    await press('Practice controls');
    await press('Cancel');
    await press('Play');
    expect(audio.onInput).toHaveBeenCalledTimes(1);
    const [receive] = jest.mocked(audio.onInput).mock.calls[0];
    await act(() => {
      now += 2000; // Two count-in beats at 60 BPM.
      receive(key(60, now));
      now += 50;
      receive(key(60, now, 'note_off'));
    });
    expect(ui.getByLabelText(/Measure 1\..*Right D4\./)).toBeVisible();
    await resize(800, 1280);
    expect(ui.getByRole('button', { name: 'USB MIDI connected. Input settings' })).toBeEnabled();
    expect(ui.getByText('Controls')).toBeVisible();
    await resize(420, 800);
    expect(ui.getByRole('button', { name: /MIDI connected\. Input settings/ })).toBeEnabled();
    expect(ui.getByRole('button', { name: 'Pause' })).toBeEnabled();
    expect(ui.getByLabelText(/Measure 1\..*Right D4\./)).toBeVisible();
    expect(audio.onInput).toHaveBeenCalledTimes(1);
    expect(detach).not.toHaveBeenCalled();
    await press('Practice controls');
    expect(detach).toHaveBeenCalledTimes(1);
    expect(repository.saveSession).toHaveBeenCalledWith(expect.objectContaining({ songId: song.id, index: 1 }));
    await press('Score');
    await press('Small');
    await resize(960, 600);
    await press('Apply controls');
    expect(repository.savePreferences).toHaveBeenCalledWith({ ...preferences, keyboardSize: 'small' });
    expect(ui.getByLabelText(/Paused · Right D4\./)).toBeVisible();
    expect(ui.getByRole('button', { name: 'Switch to Both' })).toBeEnabled();
    await press('Resume');
    expect(audio.onInput).toHaveBeenCalledTimes(2);
    await act(() => {
      now = 4000;
      jest.mocked(audio.onInput).mock.calls[1][0](key(62, now));
    });
    await press('Pause');
    expect(ui.getByLabelText(/Paused · Right E4\./)).toBeVisible();
  });

  test('the live zoom replaces the two-octave window and reset restores the selected song without a restart', async () => {
    const song = referenceScore();
    const preferences = preferencesSchema.parse({ onboarded: true, keyboardZoom: 'balanced' });
    const ui = await launch({ songs: [song], preferences }, `/practice?id=${song.id}`);
    await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 540 });
    const value = () => ui.getByRole('button', { name: 'Keyboard zoom' }).props.accessibilityValue.text;
    expect(value()).toMatch(/^Balanced, /);
    await press('Practice controls');
    await press('Two octaves');
    await press('Higher octave');
    await press('Apply controls');
    expect(value()).toBe('Two octaves, C4–C6');
    expect(repository.savePreferences).not.toHaveBeenCalled();
    await press('Keyboard zoom');
    await press('Balanced');
    await press('Close keyboard zoom');
    expect(value()).toMatch(/^Balanced, /);
    expect(ui.queryByRole('button', { name: 'Lower octave' })).toBeNull();
    await press('Keyboard zoom');
    await press('Zoom in');
    await press('Pan higher');
    await press('Reset to song range');
    await press('Close keyboard zoom');
    expect(value()).toMatch(/^Auto Fit, /);
    expect(value()).not.toMatch(/C4–C6/);
    expect(repository.savePreferences).toHaveBeenCalledWith({ ...preferences, keyboardZoom: 'fit' });
    expect(repository.saveSession).not.toHaveBeenCalled();
    expect(ui.getByRole('button', { name: 'Play' })).toBeEnabled();
  });

  test('Progress and Learn, Settings and Devices, and a pending import stay navigable across resizes', async () => {
    const ui = await launch();
    await tab('Profile');
    expect(ui.getByText('Your first notes start here')).toBeVisible();
    expect(ui.queryByRole('progressbar')).toBeNull();
    await press('Choose a lesson');
    await resize(800, 1280);
    expect(ui.getByRole('tab', { name: 'Learn' })).toBeSelected();
    expect(ui.getByRole('button', { name: 'Start lesson' })).toBeEnabled();
    await tab('Profile');
    await press('Settings');
    expect(ui.getByRole('tab', { name: 'Profile' })).toBeSelected();
    await press('Input · Touch');
    await resize(420, 800);
    expect(ui.getPathname()).toBe('/devices');
    await press('MIDI');
    expect(ui.getByRole('button', { name: 'Refresh devices' })).toBeEnabled();
    await press('Back');
    expect(ui.getByRole('button', { name: 'Input · MIDI' })).toBeEnabled();
    await tab('Home');
    await resize(1280, 800);
    await press('Import your music');
    let cancel!: () => void;
    const picker = jest.spyOn(documents, 'pickDocument').mockImplementationOnce(() => new Promise(resolve => {
      cancel = () => resolve(null);
    }));
    await press('MusicXML score');
    await resize(800, 1280);
    expect(ui.getByRole('button', { name: 'MusicXML score' })).toBeDisabled();
    await resize(420, 800);
    expect(picker).toHaveBeenCalledTimes(1);
    expect(picker).toHaveBeenCalledWith('musicxml');
    await act(cancel);
    expect(ui.getByRole('button', { name: 'MusicXML score' })).toBeEnabled();
    expect(repository.saveSong).not.toHaveBeenCalled();
    await press('Back');
    expect(ui.getPathname()).toBe('/home');
  });
});

test('Library separates full and section runs, while Progress counts a learned piece only once', async () => {
  const song = { ...referenceScore(), sourceType: 'midi' as const, metadata: { recognition: 'parsed' as const } };
  const section = { ...song, id: 'part', title: 'One hand only' };
  const options = { mode: 'wait', countInBeats: 0 } as const;
  const lesson = createLesson(curriculum[0], options);
  lesson.start(0);
  for (const [i, pitch] of [60, 62, 64, 67].entries()) lesson.input(key(pitch, i * 1000));
  const full = checkpoint(curriculum[0], { id: 'one', options }, lesson.snapshot(), Date.now())!;
  const recent = { ...full, id: 'two', songId: section.id, fullSong: false, updatedAt: full.updatedAt + 1 };
  const ui = await launch({ songs: [song, section], sessions: [
    recent, full, { ...full, id: 'earlier', updatedAt: full.updatedAt - 1 },
  ] });
  await tab('Library');
  await press('Continue Learning');
  expect(ui.getByText('One hand only')).toBeVisible();
  expect(ui.queryByText(curriculum[0].title)).toBeNull();
  expect(ui.queryByText(song.title)).toBeNull();
  await press('My Songs');
  await press('Filters');
  await press('In progress');
  expect(ui.getByText('One hand only')).toBeVisible();
  expect(ui.getByText(/· Section complete$/)).toBeVisible();
  expect(ui.queryByText(curriculum[0].title)).toBeNull();
  await press('Finished');
  expect(ui.getByText(curriculum[0].title)).toBeVisible();
  expect(ui.queryByText('One hand only')).toBeNull();
  await press('Recently played');
  expect(ui.getByText(/2 pieces · Saved/)).toBeVisible();
  expect(ui.queryByText(song.title)).toBeNull();
  await tab('Profile');
  expect(ui.getByText('Songs learned · 1')).toBeVisible();
  expect(ui.getByText('Current lesson level · Beginner')).toBeVisible();
  expect(ui.getByText('Notes mastered · 0')).toBeVisible();
});

test('unassigned imported MIDI never promises a pitch-based hand in details, practice cues or controls', async () => {
  const song = parseMusicFile({ id: 'study', name: 'study.mid', bytes: midi });
  const ui = await launch({ songs: [song] }, `/song?id=${song.id}`);
  const onlyNotes = () => {
    expect(ui.getByRole('button', { name: 'All notes' })).toBeSelected();
    expect(ui.getByRole('button', { name: 'Melody' })).toBeEnabled();
    expect(ui.queryByRole('button', { name: /^(Left|Right)$/ })).toBeNull();
    expect(ui.getByText(/Only assigned notes count/)).toBeVisible();
  };
  expect(ui.getByText(/Hands unassigned/)).toBeVisible();
  expect(ui.queryByText(/below C4|Hands estimated/)).toBeNull();
  onlyNotes();
  await press('Learn Song');
  expect(ui.getByLabelText(/Measure 1\. Play C4\./)).toBeVisible();
  await press('Practice controls');
  await fireEvent.press(ui.getByRole('tab', { name: 'Section' }));
  onlyNotes();
});

test('the section preview and microphone gate reflect the selected bars, mode and overlapping holds', async () => {
  const song = referenceScore();
  song.tracks[0].notes[0].durationBeats = 2;
  const preferences = preferencesSchema.parse({ onboarded: true, source: 'microphone', strictHold: true });
  const ui = await launch({ songs: [song], preferences }, `/song?id=${song.id}`);
  expect(ui.getByRole('button', { name: 'Learn Song' })).toBeDisabled();
  await press('Decrease Through measure');
  expect(ui.getByText(/4 sec selected/)).toBeVisible();
  expect(ui.getByRole('button', { name: 'Learn Song' })).toBeEnabled();
  await press('Continuous');
  expect(ui.getByRole('button', { name: 'Learn Song' })).toBeDisabled();
  await press('Melody');
  expect(ui.getByRole('button', { name: 'Learn Song' })).toBeEnabled();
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
  await tab('Profile');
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
  await tab('Profile');
  await press('Settings');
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

test('a paired BLE name stays disconnected until the Android input port is confirmed', async () => {
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
  const candidate = { id: 'paired:9', name: 'Test keys' };
  const port = { id: '44', name: 'Test keys', transport: 'bluetooth' as const, ports: [{ name: 'Keys', number: 0 }] };
  const opened = Promise.withResolvers<void>();
  jest.mocked(audio.pairedBluetoothDevices).mockResolvedValueOnce([candidate]);
  jest.mocked(audio.connectBluetooth).mockReturnValueOnce(opened.promise);
  const ui = await launch({ preferences: preferencesSchema.parse({ onboarded: true, source: 'midi' }) }, '/devices');
  expect(audio.pairedBluetoothDevices).not.toHaveBeenCalled();
  await press('Check paired Bluetooth devices');
  expect(ui.getByText('No MIDI keyboard connected')).toBeVisible();
  await press('Open paired Test keys');
  expect(audio.connectBluetooth).toHaveBeenCalledWith(candidate.id);
  expect(ui.getByText(/Play a key within 20 seconds/)).toBeVisible();
  expect(ui.queryByText(/^Connected ·/)).toBeNull();
  expect(ui.getByRole('button', { name: 'Cancel connection' })).toBeEnabled();
  jest.mocked(audio.status).mockResolvedValue({ microphone: false, connected: port, port: 0 });
  await act(async () => opened.resolve());
  expect(ui.getByText('Connected · Test keys · Port 0')).toBeVisible();
  expect(ui.queryByText(/Open paired/)).toBeNull();
  jest.mocked(audio.status).mockResolvedValue({ microphone: false });
  await press('Disconnect');
  expect(ui.getByText('No MIDI keyboard connected')).toBeVisible();
});

test('microphone diagnostics distinguish silent frames, noise and received notes and stop polling on exit', async () => {
  jest.useFakeTimers();
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
  const detach = jest.fn();
  jest.mocked(audio.onInput).mockReturnValue(detach);
  const ui = await launch({ preferences: preferencesSchema.parse({ onboarded: true, source: 'microphone' }) }, '/devices');
  const reading = { sampleRate: 16000, levelDb: -96, peakDb: -96, attacks: 0 };
  jest.mocked(audio.status).mockResolvedValue({ microphone: true, microphoneSignal: { ...reading, state: 'silent' } });
  await press('Test microphone');
  const input = jest.mocked(audio.onInput).mock;
  expect(input.invocationCallOrder[0]).toBeLessThan(jest.mocked(audio.startMicrophone).mock.invocationCallOrder[0]);
  expect(ui.getByText(/No sound in the audio frames/)).toBeVisible();
  const signal = { ...reading, state: 'signal' as const, peakDb: -26 };
  jest.mocked(audio.status).mockResolvedValue({ microphone: true, microphoneSignal: signal });
  await act(async () => jest.advanceTimersByTimeAsync(400));
  expect(ui.getByText(/Sound received, no stable note/)).toBeVisible();
  jest.mocked(audio.status).mockResolvedValue({ microphone: true, microphoneSignal: { ...signal, attacks: 1 } });
  await act(async () => jest.advanceTimersByTimeAsync(400));
  expect(ui.getByText(/waiting for a note event/)).toBeVisible();
  await act(() => {
    for (const [receive] of input.calls) receive({ ...key(60, 1000), source: 'microphone' });
  });
  expect(ui.getByText('Single notes detected.')).toBeVisible();
  expect(ui.getByText(/C4 · Pressed/)).toBeVisible();
  jest.mocked(audio.status).mockResolvedValue({ microphone: false });
  await press('Stop listening');
  const reads = jest.mocked(audio.status).mock.calls.length;
  await act(async () => jest.advanceTimersByTimeAsync(1250));
  expect(audio.status).toHaveBeenCalledTimes(reads);
  expect(ui.queryByText(/dBFS/)).toBeNull();
  await press('Touch');
  expect(detach).toHaveBeenCalledTimes(2);
});

test('opening the destructive local erase confirmation does not erase any data', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await launch();
  await tab('Profile');
  await press('Settings');
  await press('Erase local data');
  expect(alert).toHaveBeenCalledWith('Erase local data?', expect.stringContaining('cannot be undone'), [
    expect.objectContaining({ style: 'cancel' }),
    expect.objectContaining({ style: 'destructive', onPress: expect.any(Function) }),
  ]);
  expect(repository.clear).not.toHaveBeenCalled();
});

test('manual sync refreshes pages already saved before a transfer failure without claiming success', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const cloud = {
    project: 'https://example.invalid', deviceSetup: false,
    email: jest.fn().mockResolvedValue('learner@example.invalid'), signIn: jest.fn(), signInWithGoogle: jest.fn(), signUp: jest.fn(),
    signOut: jest.fn(), forgetSignIn: jest.fn(), clear: jest.fn(),
    sync: jest.fn().mockRejectedValue(new Error('Connection lost after page one. Retry Sync.')),
  };
  jest.spyOn(studio, 'cloud').mockResolvedValue(cloud);
  const client = new QueryClient();
  repository.load.mockResolvedValue(library());
  jest.mocked(openRepository).mockResolvedValue(repository);
  await studio.boot();
  await renderRouter({
    ...routes, '(tabs)/settings': () => <QueryClientProvider client={client}><Settings /></QueryClientProvider>,
  }, { initialUrl: '/settings' });
  await press('Check cloud account');
  await press('Sync progress');
  expect(cloud.sync).not.toHaveBeenCalled();
  const confirm = alert.mock.calls.at(-1)?.[2]?.[1].onPress;
  expect(confirm).toBeDefined();
  repository.load.mockClear();
  await act(async () => { await confirm?.(); });
  expect(cloud.sync).toHaveBeenCalledTimes(1);
  expect(repository.load).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Connection lost after page one/)).toBeVisible();
  expect(screen.queryByText('Progress synced.')).toBeNull();
  client.clear();
});
