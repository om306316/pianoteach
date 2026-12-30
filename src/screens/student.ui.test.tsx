/// <reference types="jest" />
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, testRouter } from 'expo-router/testing-library';
import { Alert, Dimensions, PermissionsAndroid, StyleSheet } from 'react-native';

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
import Collection from '../../app/collection';
import Repertoire from '../../app/repertoire';
import Details from '../../app/song';
import { audio } from '../../modules/keyflow-audio';
import { midi } from '../../tests/music-fixtures';
import { key, referenceScore } from '../../tests/reference-score';
import { preferencesSchema, type Library as SavedLibrary, type Repository } from '../contracts';
import { openRepository } from '../data';
import { createLesson, curriculum } from '../engine';
import { compile } from '../engine/timeline';
import { parseMusicFile } from '../music';
import { checkpoint } from '../practice/session';
import { catalogue, filterCatalogue, findCatalogueSong, libraryShelves, loadBundledArrangement } from '../repertoire';
import { studio, useDevice, useStudio } from '../runtime';
import * as documents from '../runtime/documents';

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
jest.mock('@shopify/react-native-skia', () => jest.requireActual('../../tests/skia'));
jest.mock('../../modules/keyflow-audio', () => ({
  audioAvailable: true,
  audio: {
    nowMs: () => 1000, status: jest.fn(), devices: jest.fn(), connect: jest.fn(), disconnect: jest.fn(),
    pairedBluetoothDevices: jest.fn(), connectBluetooth: jest.fn(),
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
  practice: Practice, import: ImportCenter, repertoire: Repertoire, collection: Collection,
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
  expect(ui.getByText(curriculum[0].metadata.objective!)).toBeVisible();
  expect(ui.queryByText(/^Just unlocked/)).toBeNull();
  await tab('Settings');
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

test('Back from the unplayed sharp-chord demo returns to the selected piece without recording progress', async () => {
  const ui = await launch({}, '/library');
  await fireEvent.changeText(ui.getByLabelText('Search'), 'third');
  await fireEvent.press(ui.getByText('Change just the third'));
  for (let i = 1; i < 4; i++) await press('Increase From measure');
  await press('Hear demo');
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
  await press('My Favourites');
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
  await press('Start practice');
  expect(ui.getByRole('button', { name: 'Switch to Both' })).toBeEnabled();
  expect(useStudio.getState().preferences.style).toBe('tiles');
  expect(repository.savePreferences).not.toHaveBeenCalled();
  expect(repository.saveSession).not.toHaveBeenCalled();
});

test('Library opens curated collections and filters by arrangement level independently of lesson difficulty', async () => {
  const ui = await launch({}, '/library');
  await press('Popular Piano Pieces');
  expect(ui.getSearchParams()).toMatchObject({ id: 'popular-piano-pieces' });
  await press('Back');
  await press('Classical Essentials');
  expect(ui.getSearchParams()).toMatchObject({ id: 'classical-essentials' });
  await press('Back');
  await press('Anime and Game Music');
  expect(ui.getSearchParams()).toMatchObject({ id: 'anime-and-game-music' });
  await press('Back');
  await press('Recently Added');
  expect(ui.getByText(/matching songs/)).toBeVisible();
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
  const matches = filterCatalogue({ level: 2 }, { onDevice: () => true });
  expect(ui.getByText(new RegExp(`^${matches.length} matching songs`))).toBeVisible();
  await press('Hide filters');
  await press('Level 2 · Easy ×');
  await press('Filters');
  await press('Beginner');
  await press('KeyFlow lessons');
  expect(ui.getByText(curriculum[0].title)).toBeVisible();
  expect(ui.queryByText(/matching songs/)).toBeNull();
}, 30_000);

test('Library filters reach every catalogue match: Bollywood pages past twelve and availability stays honest', async () => {
  const shelf = libraryShelves.find(item => item.id === 'bollywood')!;
  const total = filterCatalogue({ shelf: shelf.id }, { onDevice: () => true }).length;
  expect(total).toBeGreaterThan(36);
  const ui = await launch({}, '/library');
  await press('Filters');
  await press(shelf.title);
  expect(ui.getByText(`${total} matching songs · showing 12`)).toBeTruthy();
  await press(`Show more catalogue songs, ${total - 12} not shown`);
  expect(ui.getByText(`${total} matching songs · showing 36`)).toBeTruthy();
  await press(`Show more catalogue songs, ${total - 36} not shown`);
  expect(ui.getByText(`${total} matching songs`)).toBeTruthy();
  expect(ui.queryByRole('button', { name: /^Show more catalogue songs/ })).toBeNull();
  // No Bollywood arrangement is bundled, so none is playable now; every one needs the learner's import.
  await press('Playable now');
  expect(ui.queryByText(/matching song/)).toBeNull();
  await press('Needs import');
  expect(ui.getByText(`${total} matching songs · showing 12`)).toBeTruthy();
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
  await press('Start practice');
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

  async function resize(width: number, height: number) {
    await act(() => Dimensions.set({ window: { width, height, scale: 2, fontScale: 1 } }));
  }

  beforeEach(() => resize(1280, 800));
  afterEach(async () => { await act(() => Dimensions.set(original)); });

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
    expect(runway().queryAll(n => n.type === 'SkPicture')).toHaveLength(1);
    expect(ui.getByText(/1 of 3/)).toBeVisible();
    await act(() => {
      receive(key(64, now += 10));
      receive(key(67, now += 10));
    });
    expect(ui.getByLabelText(/Right A4/)).toBeVisible();
    await press('Switch to Learn');
    expect(runway().queryAll(n => n.type === 'SkPicture')).toHaveLength(0);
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
    expect(final.queryAll(n => n.type === 'SkPicture')).toHaveLength(1);
    expect(final.queryAll(n => n.type === 'SkText').map(n => n.props.text).join('')).toContain('A4');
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
    const labels = () => preview.queryAll(n => n.type === 'SkText').map(n => n.props.text).join('');
    expect(labels()).toBe('C4E4G4');
    await act(async () => jest.advanceTimersByTimeAsync(560));
    expect(labels()).toBe('C4E4G4');
    expect(preview.queryAll(n => n.type === 'SkGroup' && n.props.clip?.get)).toHaveLength(3);
    await act(async () => jest.advanceTimersByTimeAsync(2100));
    expect(labels()).toBe('C4E4G4');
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
    await press('Play');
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
    await act(async () => jest.advanceTimersByTimeAsync(1001));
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
    await press('Start practice');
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
    await press('Start practice');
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

  test('Progress and Learn, Settings and Devices, and a pending import stay navigable across resizes', async () => {
    const ui = await launch();
    await tab('Progress');
    expect(ui.getByText('Your first notes start here')).toBeVisible();
    expect(ui.queryByRole('progressbar')).toBeNull();
    await press('Choose a lesson');
    await resize(800, 1280);
    expect(ui.getByRole('tab', { name: 'Learn' })).toBeSelected();
    expect(ui.getByRole('button', { name: 'Start lesson' })).toBeEnabled();
    await tab('Settings');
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
  await press('Filters');
  await press('In progress');
  expect(ui.getByText('One hand only')).toBeVisible();
  expect(ui.getByText('Your import · MIDI · Right hand · Parsed')).toBeVisible();
  expect(ui.queryByText(curriculum[0].title)).toBeNull();
  await press('Finished');
  expect(ui.getByText(curriculum[0].title)).toBeVisible();
  expect(ui.queryByText('One hand only')).toBeNull();
  await press('Recently played');
  expect(ui.getByText(/2 pieces · Saved/)).toBeVisible();
  expect(ui.queryByText(song.title)).toBeNull();
  await tab('Progress');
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
  await press('Start practice');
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
  expect(ui.getByRole('button', { name: 'Start practice' })).toBeDisabled();
  await press('Decrease Through measure');
  expect(ui.getByText(/4 sec selected/)).toBeVisible();
  expect(ui.getByRole('button', { name: 'Start practice' })).toBeEnabled();
  await press('Continuous');
  expect(ui.getByRole('button', { name: 'Start practice' })).toBeDisabled();
  await press('Melody');
  expect(ui.getByRole('button', { name: 'Start practice' })).toBeEnabled();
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
  await tab('Settings');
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
    email: jest.fn().mockResolvedValue('learner@example.invalid'), signIn: jest.fn(), signUp: jest.fn(),
    signOut: jest.fn(), forgetSignIn: jest.fn(), clear: jest.fn(),
    sync: jest.fn().mockRejectedValue(new Error('Connection lost after page one. Retry Sync.')),
  };
  jest.spyOn(studio, 'cloud').mockReturnValue(cloud);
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
