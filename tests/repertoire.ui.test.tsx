/// <reference types="jest" />
import { DatabaseSync } from 'node:sqlite';
import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import { getDocumentAsync } from 'expo-document-picker';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { AccessibilityInfo, Alert } from 'react-native';
import ImportCenter from '../app/import';
import Practice from '../app/practice';
import SongDetails from '../app/song';
import { audio } from '../modules/keyflow-audio';
import { scoreBridge } from '../modules/keyflow-score';
import { noteName, type Song } from '../src/contracts';
import { openRepository } from '../src/data';
import { openTestRepository } from '../src/data/testing';
import { curriculum } from '../src/engine';
import { compile } from '../src/engine/timeline';
import { studio, useStudio } from '../src/runtime';

// Real repertoire files from content/scores.json, imported the way a student imports their own file,
// then learnt hand by hand on the practice screen with the touch keyboard and the shipped evaluator.
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  // App-private download storage (src/runtime/repertoire.ts) is empty here: every score comes from the bundle or an import.
  Paths: { document: 'memory:' },
  Directory: jest.fn(() => ({ exists: true, list: () => [] })),
  File: jest.fn((uri: string) => ({ bytes: async () => mockFiles.get(uri) })),
}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('./skia'));
jest.mock('../modules/keyflow-audio', () => ({
  audioAvailable: true,
  audio: {
    startScore: jest.fn(jest.requireActual('./playback-clock').mountedClock),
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

const { readFileSync } = jest.requireActual<typeof import('node:fs')>('node:fs');
const scores: Record<string, string> = JSON.parse(readFileSync(`${__dirname}/../content/scores.json`, 'utf8'));
const mockFiles = new Map<string, Uint8Array>();
const db = new DatabaseSync(':memory:');
const bridge = jest.mocked(scoreBridge!);
const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false, animation: 'none' }} />,
  import: ImportCenter, song: SongDetails, practice: Practice,
};
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const wait = (ms: number) => act(() => { jest.advanceTimersByTime(Math.ceil(ms)); });
jest.setTimeout(180_000);

async function importArrangement(arrangementId: string, format: 'MIDI file' | 'MusicXML score', extension: string) {
  const bytes = scores[arrangementId];
  expect(bytes).toBeDefined();
  const id = `qa-${arrangementId}`;
  const name = `${arrangementId}.${extension}`;
  mockFiles.set(`file:///private/${id}`, new Uint8Array(Buffer.from(bytes, 'base64')));
  bridge.stage.mockResolvedValueOnce({ id, uri: `file:///private/${id}`, pages: 0 });
  jest.mocked(getDocumentAsync).mockResolvedValueOnce({ canceled: false, assets: [{ name, uri: `content://picker/${name}`, lastModified: 1 }] });
  const ui = await renderRouter(routes, { initialUrl: '/import' });
  await press(format);
  await press('Save to library');
  expect(ui.getPathname()).toBe('/song');
  return { ui, song: useStudio.getState().songs.find(s => s.id === id)! };
}

// Plays the selection exactly as written: every chord together, each onset after the playhead reaches it.
async function learn(song: Song, part: string, hand: 'both' | 'right' | 'left' | 'melody', cue: RegExp) {
  await press(part);
  await press('Learn Song');
  await fireEvent(screen.getByTestId('practice-stage'), 'layout', { nativeEvent: { layout: { width: 760, height: 800 } } });
  await press('Play');
  const lesson = compile(song, { hand, mode: 'wait' });
  const onsets = lesson.events.map(event => lesson.map.millisecondsAt(event.startBeat));
  await wait(2 * 60_000 / lesson.map.bpmAt(lesson.startBeat) + onsets[0] - lesson.startMs + 40);
  expect(screen.getByLabelText(cue)).toBeTruthy();
  let targets = 0;
  for (const [i, event] of lesson.events.entries()) {
    if (i) await wait(onsets[i] - onsets[i - 1] + 40);
    const pitches = [...new Set(event.notes.map(note => note.midiNote))];
    targets += pitches.length;
    for (const pitch of pitches) await press(`Play ${noteName(pitch)}`);
    if (i + 1 < lesson.events.length) for (const pitch of pitches) await press(`Release ${noteName(pitch)}`);
  }
  expect(screen.getByText('Practice complete')).toBeVisible();
  await press('Back');
  await act(() => studio.reload());
  const runs = useStudio.getState().sessions.filter(s => s.songId === song.id && s.completed);
  expect(runs.some(s => s.metrics.correct === targets && s.metrics.wrong === 0)).toBe(true);
  return { events: lesson.events, targets };
}

beforeAll(async () => {
  jest.mocked(openRepository).mockResolvedValue(await openTestRepository(db, curriculum.map(song => song.id)));
  await studio.boot();
});

beforeEach(async () => {
  await studio.clear();
  await studio.preferences({ onboarded: true, style: 'keyboard', haptics: false });
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  bridge.close.mockResolvedValue(undefined);
});

afterEach(async () => {
  await cleanup();
  await studio.reload();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

afterAll(() => db.close());

test('a two-hand repertoire score is learnt right hand, then left hand, then both hands to completion', async () => {
  const { song } = await importArrangement('au-clair-de-la-lune--l3-two-hands', 'MusicXML score', 'musicxml');
  const notes = song.tracks.flatMap(track => track.notes);
  expect(new Set(notes.map(note => note.hand))).toEqual(new Set(['right', 'left']));

  const right = await learn(song, 'Right', 'right', /Measure \d+\. Play Right /);
  expect(right.events.every(event => event.notes.every(note => note.hand === 'right'))).toBe(true);
  const left = await learn(song, 'Left', 'left', /Measure \d+\. Play Left /);
  expect(left.events.every(event => event.notes.every(note => note.hand === 'left'))).toBe(true);
  const both = await learn(song, 'All notes', 'both', /Measure \d+\. Play /);
  expect(both.targets).toBe(right.targets + left.targets);
  expect(useStudio.getState().sessions.filter(s => s.songId === song.id && s.completed)).toHaveLength(3);
  expect(audio.startMicrophone).not.toHaveBeenCalled();
});

test('a public-domain MIDI performance imported by the user plays to completion with every note graded', async () => {
  const { song } = await importArrangement('bach-aria-bwv-515--score', 'MIDI file', 'mid');
  const durations = new Set(song.tracks.flatMap(track => track.notes.map(note => note.durationBeats)));
  expect(durations.size).toBeGreaterThan(1);
  await learn(song, 'All notes', 'both', /Measure \d+\. Play /);
});

test('Play Song sounds the repertoire file through the audio bridge', async () => {
  const { song } = await importArrangement('ode-to-joy--l1-melody', 'MusicXML score', 'musicxml');
  await press('Play Song');
  await fireEvent(screen.getByTestId('practice-stage'), 'layout', { nativeEvent: { layout: { width: 760, height: 800 } } });
  await press('Play');
  const lesson = compile(song, { hand: 'both', mode: 'demo' });
  await wait(2 * 60_000 / lesson.map.bpmAt(lesson.startBeat) + lesson.map.millisecondsAt(lesson.events[3].startBeat) - lesson.startMs + 40);
  expect(audio.startScore).toHaveBeenCalledTimes(1);
  const planned = jest.mocked(audio.startScore).mock.calls[0][0];
  expect(planned.notes.map(n => n.midiNote)).toEqual(lesson.events.map(event => event.notes[0].midiNote));
  expect(planned.positionMs).toBeCloseTo(lesson.startMs - 2 * 60_000 / lesson.map.bpmAt(lesson.startBeat));
  expect(audio.play).not.toHaveBeenCalled();
});
