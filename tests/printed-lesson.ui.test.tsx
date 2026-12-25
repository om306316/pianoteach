/// <reference types="jest" />
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import { getDocumentAsync } from 'expo-document-picker';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { AccessibilityInfo, Alert, AppState, Dimensions, PermissionsAndroid, Platform } from 'react-native';
import ImportCenter from '../app/import';
import Practice from '../app/practice';
import SongDetails from '../app/song';
import { audio } from '../modules/keyflow-audio';
import { scoreBridge } from '../modules/keyflow-score';
import { createCloud, openRepository } from '../src/data';
import { openTestRepository } from '../src/data/testing';
import { curriculum } from '../src/engine';
import { studio, useStudio } from '../src/runtime';
import { overfullPage, page, pdf } from './music-fixtures';

// Keep the actual picker adapter, page jobs, review, router, runtime and SQL. Only replace platform I/O.
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  File: jest.fn((uri: string) => ({ bytes: async () => mockFiles.get(uri) })),
}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => ({
  Canvas: 'SkCanvas', Group: 'SkGroup', Rect: 'SkRect', RoundedRect: 'SkRoundedRect',
  Circle: 'SkCircle', Path: 'SkPath', LinearGradient: 'SkGradient',
}));
jest.mock('../modules/keyflow-audio', () => ({
  audioAvailable: true,
  audio: {
    nowMs: () => Date.now(), play: jest.fn(), stop: jest.fn(), silence: jest.fn(),
    onInput: jest.fn(), startMicrophone: jest.fn(), stopMicrophone: jest.fn(),
  },
}));
jest.mock('../modules/keyflow-score', () => ({
  scoreBridge: {
    stage: jest.fn(), preview: jest.fn(), close: jest.fn(),
    beginRecognition: jest.fn(), recognize: jest.fn(), cancel: jest.fn(),
  },
}));
jest.mock('../src/data', () => ({ openRepository: jest.fn(), createCloud: jest.fn(() => null) }));

const mockFiles = new Map([['file:///private/export', page.bytes], ['file:///private/result', page.bytes]]);
const db = new DatabaseSync(':memory:');
const ids = curriculum.map(song => song.id);
const bridge = jest.mocked(scoreBridge!);
const pick = jest.mocked(getDocumentAsync);
const signals = new EventEmitter();
const originalDimensions = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
const origin = 'https://recognition.example.invalid';
const marker = 'synthetic-consent-marker-not-a-credential';
const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false, animation: 'none' }} />,
  import: ImportCenter, song: SongDetails, practice: Practice,
};
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
jest.setTimeout(30_000);

function choose(name: string) {
  pick.mockResolvedValueOnce({ canceled: false, assets: [{ name, uri: `content://picker/${name}`, lastModified: 1 }] });
}

async function selectPages() {
  choose(pdf.name);
  const ui = await renderRouter(routes, { initialUrl: '/import' });
  await press('PDF sheet music');
  expect(pick).toHaveBeenCalledWith({ type: 'application/pdf', copyToCacheDirectory: false, multiple: false });
  expect(bridge.stage).toHaveBeenCalledWith(`content://picker/${pdf.name}`, 'pdf');
  await press('Remove page 1');
  await press('Increase Page');
  await press('Include page 2');
  await press('Increase Page');
  await press('Increase Page');
  await press('Include page 4');
  return ui;
}

async function prompt(destination = origin) {
  await fireEvent.changeText(screen.getByLabelText('Host token'), marker);
  await press('Start recognition');
  const [, body, buttons] = jest.mocked(Alert.alert).mock.calls.at(-1)!;
  expect(body).toContain(`2, 4 to ${destination}`);
  const send = buttons!.find(button => button.text === 'Send selected pages')!;
  return () => act(() => { send.onPress!(); });
}

function android17() {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(37);
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
  return jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
}

beforeAll(async () => {
  jest.mocked(openRepository).mockResolvedValue(await openTestRepository(db, ids));
  await studio.boot();
});

beforeEach(async () => {
  await studio.clear();
  await studio.preferences({ onboarded: true, style: 'keyboard', haptics: false });
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
    signals.on(event, listener);
    return { remove: () => { signals.off(event, listener); } };
  });
  bridge.stage.mockImplementation(async (_, kind) => kind === 'pdf'
    ? { id: pdf.id, uri: 'file:///private/source', pages: 5 }
    : { id: 'export', uri: 'file:///private/export', pages: 0 });
  bridge.preview.mockImplementation(async (_, page) => ({ uri: `file:///private/p${page}`, page, width: 600, height: 800 }));
  bridge.close.mockResolvedValue(undefined);
});

afterEach(async () => {
  await cleanup();
  Dimensions.set(originalDimensions);
  await studio.reload();
  signals.removeAllListeners();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

afterAll(() => db.close());

test('Android 17 LAN recognition waits for page consent and permission, then checks again on retry', async () => {
  const request = android17();
  const local = 'https://192.168.1.24:8443';
  await selectPages();
  await press('My recognition host');
  await fireEvent.changeText(screen.getByLabelText('Recognition host'), local);
  const send = await prompt(local);
  expect(PermissionsAndroid.check).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  await send();
  expect(request).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.ACCESS_LOCAL_NETWORK);
  expect(screen.getByText(/No pages sent/)).toBeTruthy();
  expect(screen.getByLabelText('Host token').props.value).toBe('');
  expect(bridge.beginRecognition).not.toHaveBeenCalled();
  expect(bridge.recognize).not.toHaveBeenCalled();

  jest.mocked(PermissionsAndroid.check).mockResolvedValueOnce(true);
  bridge.recognize.mockResolvedValue('file:///private/result');
  const retry = await prompt(local);
  await retry();
  expect(request).toHaveBeenCalledTimes(1);
  expect(bridge.recognize.mock.calls.map(call => [call[1], call[2]])).toEqual([[2, local], [4, local]]);
});

test('opting a named host into LAN access cannot turn a late permission grant into an upload', async () => {
  const grant = Promise.withResolvers<typeof PermissionsAndroid.RESULTS.GRANTED>();
  const request = android17().mockReturnValueOnce(grant.promise);
  await selectPages();
  await press('My recognition host');
  await fireEvent.changeText(screen.getByLabelText('Recognition host'), origin);
  await fireEvent.press(screen.getByRole('switch', { name: 'Host is on my local network' }));
  const send = await prompt();
  await send();
  expect(request).toHaveBeenCalledTimes(1);
  await act(() => {
    signals.emit('change', 'background');
    signals.emit('change', 'active');
    grant.resolve(PermissionsAndroid.RESULTS.GRANTED);
  });
  expect(bridge.beginRecognition).not.toHaveBeenCalled();
  expect(bridge.recognize).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Host token').props.value).toBe('');
});

test('background invalidates PDF consent and an in-flight result cannot submit the next page on return', async () => {
  const first = Promise.withResolvers<string>();
  bridge.recognize.mockReturnValueOnce(first.promise);
  await selectPages();
  await press('My recognition host');
  await fireEvent.changeText(screen.getByLabelText('Recognition host'), origin);
  const oldSend = await prompt();
  const interrupt = () => act(() => {
    signals.emit('change', 'background');
    signals.emit('change', 'active');
  });
  await interrupt();
  await oldSend();
  expect(screen.getByLabelText('Host token').props.value).toBe('');
  expect(bridge.beginRecognition).not.toHaveBeenCalled();
  expect(bridge.recognize).not.toHaveBeenCalled();

  const send = await prompt();
  await send();
  expect(bridge.recognize).toHaveBeenCalledWith(pdf.id, 2, origin, marker, 8 * 1024 * 1024);
  bridge.cancel.mockClear();
  await interrupt();
  expect(bridge.cancel).toHaveBeenCalledWith(pdf.id);
  await act(() => { first.resolve('file:///private/result'); });
  expect(bridge.recognize).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Review printed score')).toBeNull();
  await press('Back');
  expect(bridge.close).toHaveBeenCalledWith(pdf.id);
  expect(useStudio.getState().songs).toHaveLength(ids.length);
});

test('a failed second selected page exposes no private diagnostic and saves no partial song', async () => {
  const request = android17();
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  bridge.recognize.mockResolvedValueOnce('file:///private/result')
    .mockRejectedValueOnce(Object.assign(new Error(`${origin} ${marker}`), { code: 'ERR_OMR_504' }));
  await selectPages();
  await press('My recognition host');
  await fireEvent.changeText(screen.getByLabelText('Recognition host'), origin);
  const send = await prompt();
  await send();
  expect(PermissionsAndroid.check).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  expect(bridge.recognize.mock.calls).toEqual([
    [pdf.id, 2, origin, marker, 8 * 1024 * 1024],
    [pdf.id, 4, origin, marker, 8 * 1024 * 1024 - page.bytes.byteLength],
  ]);
  expect(screen.getByText(/Could not finish page 4/)).toBeTruthy();
  expect(screen.getByText(/Recognition timed out/)).toBeTruthy();
  expect(JSON.stringify(log.mock.calls)).not.toContain(marker);
  expect(screen.getByLabelText('Host token').props.value).toBe('');
  expect(screen.queryByText('Review printed score')).toBeNull();
  expect(db.prepare("SELECT count(*) n FROM songs WHERE kind = 'local'").get()!.n).toBe(0);
});

test('repairing an overfull printed measure survives tablet resize, undo, SQLite and Wait practice', async () => {
  Dimensions.set({ window: { width: 1280, height: 800, scale: 2, fontScale: 1 } });
  const ui = await selectPages();
  await press('Remove page 4');
  choose('overfull.musicxml');
  mockFiles.set('file:///private/export', overfullPage);
  try {
    await press('Pair page exports');
  } finally {
    mockFiles.set('file:///private/export', page.bytes);
  }
  expect(screen.getByText(/this measure had 5 quarter beats/)).toBeVisible();
  await press('Fit measure to meter');
  expect(screen.getByText(/Correct notes past the new barline first/)).toBeVisible();
  await press('Edit note');
  await fireEvent.changeText(screen.getByLabelText('Duration in beats'), '4');
  await act(() => Dimensions.set({ window: { width: 800, height: 1280, scale: 2, fontScale: 1 } }));
  expect(screen.getByLabelText('Duration in beats')).toHaveDisplayValue('4');
  await press('Apply correction');
  const confirm = () => fireEvent.press(screen.getByRole('switch', { name: 'I reviewed the notes and timing' }));
  await confirm();
  await press('Fit measure to meter');
  expect(screen.getByRole('button', { name: 'Generate lesson' })).toBeDisabled();
  await press('Next note');
  expect(screen.getByText(/Starts at beat 4 /)).toBeVisible();
  await press('Undo correction');
  expect(screen.getByText(/Starts at beat 5 /)).toBeVisible();
  await press('Next timing warning');
  await press('Fit measure to meter');
  await confirm();
  await press('Generate lesson');
  expect(ui.getPathname()).toBe('/song');
  await act(() => studio.reload());
  const song = useStudio.getState().songs.find(s => s.id === pdf.id)!;
  expect(song.measures?.map(m => m.startBeat)).toEqual([0, 4]);
  expect(song.tracks[0].notes.map(n => [n.startBeat, n.sourcePage])).toEqual([[0, 2], [4, 2]]);
  const corrections = db.prepare('SELECT corrections FROM songs WHERE id = ?').get(pdf.id)!.corrections;
  expect(JSON.parse(String(corrections))).toHaveLength(2);
  await press('Start practice');
  await fireEvent(screen.getByTestId('practice-stage'), 'layout', { nativeEvent: { layout: { width: 760, height: 800 } } });
  await press('Play');
  await act(() => { jest.advanceTimersByTime(2080); });
  await press('Play C4');
  await press('Release C4');
  await act(() => { jest.advanceTimersByTime(4100); });
  expect(screen.getByLabelText(/Measure 2\. Play Right G4/)).toBeVisible();
  await press('Play G4');
  expect(screen.getByText('Practice complete')).toBeVisible();
});

test('local export cancellation, corrected score, accessible Wait, checkpoint and completion work offline', async () => {
  const ui = await selectPages();
  await press('Remove page 4');
  pick.mockResolvedValueOnce({ canceled: true, assets: null });
  await press('Pair page exports');
  expect(screen.getByText(/Export selection cancelled/)).toBeTruthy();
  choose('study.musicxml');
  await press('Pair page exports');
  expect(bridge.close).toHaveBeenCalledWith('export');
  await press('Edit note');
  await press('Increase Pitch · F#4');
  await press('Apply correction');
  await fireEvent.press(screen.getByRole('switch', { name: 'I reviewed the notes and timing' }));
  await press('Generate lesson');
  expect(ui.getPathname()).toBe('/song');
  expect(bridge.close).toHaveBeenCalledWith(pdf.id);

  await act(() => studio.reload());
  await press('Start practice');
  expect(ui.getPathname()).toBe('/practice');
  const layout = () => fireEvent(screen.getByTestId('practice-stage'), 'layout', {
    nativeEvent: { layout: { width: 420, height: 320 } },
  });
  const countIn = () => act(() => { jest.advanceTimersByTime(2080); });
  await layout();
  await press('Play');
  await countIn();
  await press('Play F#4');
  expect(screen.getByLabelText(/Played F sharp 4 · try Right G4/)).toBeTruthy();
  await press('Release F#4');
  await press('Play G4');
  await press('Release G4');
  await press('Back');
  expect(ui.getPathname()).toBe('/song');
  await act(() => studio.reload());
  expect(useStudio.getState().sessions).toMatchObject([{ index: 1, completed: false, metrics: { correct: 1, wrong: 1 } }]);
  await press('Resume');
  await layout();
  await press('Resume');
  await countIn();
  await press('Play A4');
  expect(screen.getByText('Practice complete')).toBeTruthy();

  const reopened = new DatabaseSync(':memory:');
  try {
    reopened.deserialize(db.serialize());
    const repo = await openTestRepository(reopened, ids);
    const { songs, sessions } = await repo.load();
    expect(songs[0].metadata.recognition).toBe('reviewed');
    expect(songs[0].tracks[0].notes[0]).toMatchObject({ midiNote: 67, sourcePage: 2 });
    expect(sessions).toMatchObject([{ songId: pdf.id, completed: true, metrics: { correct: 2, wrong: 1 } }]);
    const backup = await repo.backup();
    expect(JSON.parse(backup).songs[0].corrections).toHaveLength(1);
    expect(backup).not.toMatch(/file:|content:|\.example\.invalid|synthetic-consent-marker/);
  } finally {
    reopened.close();
  }
  expect(bridge.beginRecognition).not.toHaveBeenCalled();
  expect(bridge.recognize).not.toHaveBeenCalled();
  expect(createCloud).not.toHaveBeenCalled();
  expect(audio.startMicrophone).not.toHaveBeenCalled();
  expect(audio.onInput).not.toHaveBeenCalled();
});
