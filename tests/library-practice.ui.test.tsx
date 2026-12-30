/// <reference types="jest" />
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import Library from '../app/(tabs)/library';
import Practice from '../app/practice';
import Repertoire from '../app/repertoire';
import Details from '../app/song';
import { audio } from '../modules/keyflow-audio';
import type { Song, SongNote } from '../src/contracts';
import { createCloud, openRepository } from '../src/data';
import { openTestRepository } from '../src/data/testing';
import { tempoMap } from '../src/engine/timeline';
import { findArrangement } from '../src/repertoire';
import { studio, useDevice, useStudio } from '../src/runtime';
import { scoreStore } from '../src/runtime/repertoire';
import { key } from './reference-score';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
jest.mock('expo-file-system', () => ({
  Paths: { document: 'memory:' },
  Directory: jest.fn(() => ({ exists: true, list: () => [] })),
}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('./skia'));
jest.mock('../modules/keyflow-audio', () => ({
  audioAvailable: true,
  audio: {
    nowMs: jest.fn(), onInput: jest.fn(), play: jest.fn(), stop: jest.fn(), silence: jest.fn(),
    startMicrophone: jest.fn(), stopMicrophone: jest.fn(),
  },
}));
jest.mock('../src/data', () => ({ openRepository: jest.fn(), createCloud: jest.fn(() => null) }));

const db = new DatabaseSync(':memory:');
const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false, animation: 'none' }} />,
  library: Library, repertoire: Repertoire, song: Details, practice: Practice,
};
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

beforeAll(async () => {
  jest.mocked(openRepository).mockImplementation(ids => openTestRepository(db, ids));
  await studio.boot();
});

beforeEach(async () => {
  await studio.clear();
  await studio.preferences({ onboarded: true, source: 'midi', sound: 'silent', haptics: false });
  jest.clearAllMocks();
  jest.useFakeTimers();
  const connected = { id: 'test', name: 'Keys', transport: 'virtual' as const, ports: [{ number: 0, name: 'Keys' }] };
  useDevice.setState({ status: { microphone: false, connected, port: 0 }, devices: [connected], available: true });
});

afterEach(async () => {
  await cleanup();
  useStudio.setState({ songs: [] });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

afterAll(() => db.close());

// Play the file, not the evaluator's answers. Two voices sharing a key strike hold it until the longer one ends.
function performance(song: Song, start: number, through = Infinity) {
  const strikes = new Map<string, SongNote>();
  for (const note of song.tracks.flatMap(track => track.notes)) {
    if (note.measure > through) continue;
    const id = `${note.startBeat}:${note.midiNote}`;
    if (note.durationBeats > (strikes.get(id)?.durationBeats ?? 0)) strikes.set(id, note);
  }
  const clock = tempoMap(song);
  const at = (beat: number) => start + 2 * 60_000 / song.tempo + clock.millisecondsAt(beat);
  return [...strikes.values()].flatMap(n => [
    key(n.midiNote, at(n.startBeat)), key(n.midiNote, at(n.startBeat + n.durationBeats), 'note_off'),
  ]).sort((a, b) => a.timestampMs - b.timestampMs || a.velocity - b.velocity);
}

interface Trace {
  id: string;
  part?: string;
  bars?: number;
  through?: number;
  pickup?: number;
  opening: RegExp;
  next: RegExp;
  gates: number;
  left: number;
  right: number;
  chords: number;
}

const canon: Trace[] = [
  { id: 'pachelbel-canon-in-d--l2-melody-right-hand', part: 'Right hand', bars: 13,
    opening: /Play Right F sharp 5\./, next: /Right E5\./, gates: 33, left: 0, right: 33, chords: 0 },
  { id: 'pachelbel-canon-in-d--l2-bass-line', part: 'Left hand', bars: 13,
    opening: /Play Left D3\./, next: /Left A2\./, gates: 25, left: 25, right: 0, chords: 0 },
  { id: 'pachelbel-canon-in-d--osl-easy-piano', bars: 13,
    opening: /Play Left D3 A3 .*Right F sharp 5\./, next: /Left A2 E3 .*Right E5\./, gates: 33, left: 50, right: 33, chords: 25 },
  { id: 'pachelbel-canon-in-d--noctave-easy', bars: 11,
    opening: /Play Left D3\./, next: /Left A2\./, gates: 57, left: 42, right: 49, chords: 33 },
  { id: 'pachelbel-canon-in-d--noctave-piano', bars: 57,
    opening: /Play Left D3 A3\./, next: /Left A2 E3\./, gates: 527, left: 450, right: 512, chords: 225 },
];
const sakura = 'sakura-sakura--keyflow-1888-melody-rh';

test.each<Trace>([
  { ...canon[0], through: 12, gates: 32, right: 32 },
  ...canon,
  { id: sakura, part: 'Right hand', bars: 14,
    opening: /Play Right A4\./, next: /Next .*Right A4\./, gates: 50, left: 0, right: 50, chords: 0 },
  { id: 'bach-prelude-in-c-major-bwv-846--score',
    opening: /Play Left C4\./, next: /Left E4\./, gates: 545, left: 134, right: 415, chords: 1 },
  { id: 'alouette--keyflow-1929-piano',
    opening: /Play Left G2 .*Right G4\./, next: /Left D3 G3 B3\./, gates: 106, left: 180, right: 117, chords: 76 },
  { id: 'duff-montreal-bazaar-waltz--keyflow-transcription', pickup: 0.5,
    opening: /Play Right F5\./, next: /Next .*Right F5\./, gates: 325, left: 460, right: 289, chords: 211 },
  { id: 'liszt-liebestraum-no-3--noctave-easy', pickup: 1,
    opening: /Play Right D sharp 4\./, next: /Left G sharp 2 .*Right C5\./, gates: 246, left: 253, right: 66, chords: 67 },
  { id: 'mozart-rondo-alla-turca-k-331--noctave-easy', pickup: 2,
    opening: /Play Right B4\./, next: /Right A4\./, gates: 110, left: 55, right: 110, chords: 42 },
])('Library to Wait to SQLite: $id ($gates gates)', async trace => {
  const { id, part, through, pickup, opening, next, gates, left, right, chords } = trace;
  const { song: entry, arrangement } = findArrangement(id)!;
  const load = jest.spyOn(scoreStore, 'load');
  const start = 1000;
  let now = start;
  jest.mocked(audio.nowMs).mockImplementation(() => now);
  const input = new EventEmitter();
  jest.mocked(audio.onInput).mockImplementation(receive => {
    input.on('note', receive);
    return () => { input.off('note', receive); };
  });
  const ui = await renderRouter(routes, { initialUrl: '/library' });
  await fireEvent.changeText(screen.getByLabelText('Search'), entry.title);
  if (id === sakura) {
    await press('Filters');
    await press('Level 3 · Beginner');
    await press('Two hands');
    expect(screen.queryByText(entry.title)).toBeNull();
    await press('One hand');
    expect(screen.getByRole('button', { name: /^Sakura Sakura, .*Level 3 · Beginner · Right hand/ })).toBeVisible();
  }
  await fireEvent.press(screen.getByText(entry.title));
  expect(ui.getPathname()).toBe('/repertoire');
  expect(ui.getSearchParams()).toMatchObject({ id: entry.id });
  expect(screen.getAllByText(arrangement.attribution)).toHaveLength(
    entry.arrangements.filter(a => a.attribution === arrangement.attribution).length,
  );
  if (arrangement.licenseUrl && arrangement.licenseName) {
    expect(screen.getAllByRole('link', { name: arrangement.licenseName })[0]).toBeVisible();
  }
  expect(useStudio.getState().songs.some(s => s.id === id)).toBe(false);
  const practice = await screen.findByRole('button', { name: `Practice ${arrangement.title}` });
  const rung = canon.findIndex(step => step.id === id);
  if (rung === 0 && !through) {
    const steps = screen.getAllByRole('button', { name: /^Practice / });
    expect(steps.map(button => button.props.accessibilityLabel)).toEqual(
      canon.map(step => `Practice ${findArrangement(step.id)!.arrangement.title}`),
    );
  }
  if (id === sakura) {
    expect(screen.getByText(/^TRADITIONAL AND FOLK/)).toBeVisible();
    expect(screen.queryByText(/Beginner Two Hands/i)).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Practice / })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /dl\.ndl\.go\.jp.*857651/ })).toBeVisible();
  }
  await fireEvent.press(practice);
  expect(ui.getPathname()).toBe('/song');
  expect(await screen.findByRole('button', { name: 'Start practice' })).toBeEnabled();
  expect(load).toHaveBeenCalledWith(arrangement, { allowDownload: false });
  const song = useStudio.getState().songs.find(s => s.id === id)!;
  expect(song.title).toBe(`${entry.title} — ${arrangement.title}`);
  if (trace.bars) expect(song.totalMeasures).toBe(trace.bars);
  if (id === sakura) {
    expect(screen.getByText('No opening tempo. Playback starts at 120 BPM.')).toBeVisible();
  }
  expect(screen.queryByRole('button', { name: 'Delete piece' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Wait for Me' })).toBeSelected();
  if (part) {
    expect(screen.getByText(`${part} arrangement.`)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^(Right|Left|Melody|All notes)$/ })).toBeNull();
  } else {
    await press('All notes');
  }
  if (through) {
    await press('Decrease Through measure');
    expect(screen.getByLabelText(`Through measure: ${through}`)).toBeVisible();
  }
  if (pickup) {
    expect(song.pickupBeats).toBe(pickup);
    await fireEvent.layout(screen.getByTestId('score-preview'), { width: 640, height: 192 });
    expect(screen.getByLabelText(/^Measure 0, /)).toBeVisible();
  }
  await press('Start practice');
  expect(ui.getPathname()).toBe('/practice');
  // A one-hand edition is a whole piece, not a hand filter on another score.
  const selection = { mode: 'wait', hand: 'both', ...(through && { toMeasure: through }) };
  expect(ui.getSearchParams()).toMatchObject({ id, ...selection, ...(through && { toMeasure: String(through) }) });
  await fireEvent.layout(screen.getByTestId('practice-stage'), { width: 1120, height: 520 });
  expect(screen.getByTestId('tile-runway')).toBeVisible();
  expect(screen.getByLabelText(opening)).toBeVisible();
  if (pickup) {
    expect(screen.getByText(/^Bar 0 /)).toBeVisible();
    expect(screen.getByLabelText(/^Measure 0\. Play/)).toBeVisible();
  }
  await press('Play');
  expect(input.listenerCount('note')).toBe(1);

  const events = performance(song, start, through);
  let i = 0;
  const send = () => {
    now = events[i].timestampMs;
    input.emit('note', events[i++]);
  };
  await act(send);
  if (events[i].timestampMs === now) {
    const keys = events.filter(e => e.timestampMs === now).length;
    expect(screen.getByLabelText(`1 of ${keys}`, { exact: false })).toBeVisible();
    await act(() => { while (events[i].timestampMs === now) send(); });
  }
  expect(screen.getByLabelText(next)).toBeVisible();
  await act(() => { while (i < events.length) send(); });
  expect(input.listenerCount('note')).toBe(0);
  await act(async () => jest.advanceTimersByTimeAsync(6000));
  expect(screen.getByText('Practice complete')).toBeVisible();
  expect(screen.getByText(`${left + right} correct · 0 wrong · 0 missed · 0 extra`)).toBeVisible();

  await cleanup();
  useStudio.setState({ songs: [], sessions: [] });
  await studio.reload();
  expect(useStudio.getState().songs.find(s => s.id === id)?.title).toBe(song.title);
  expect(useStudio.getState().sessions).toMatchObject([{
    songId: id, completed: true, fullSong: !through, index: gates, selection,
    metrics: { correct: left + right, wrong: 0, missed: 0, extras: 0, accuracy: 100,
      left: { correct: left }, right: { correct: right }, chords: { correct: chords } },
  }]);
  await renderRouter(routes, { initialUrl: `/repertoire?id=${entry.id}` });
  expect(await screen.findByText(through ? /^Section complete/ : /^Passed/)).toBeVisible();
  if (through) {
    expect(await screen.findByRole('button', { name: `Practise ${arrangement.title} again` })).toBeEnabled();
  } else if (rung >= 0 && canon[rung + 1]) {
    const target = findArrangement(canon[rung + 1].id)!.arrangement;
    expect(await screen.findByRole('button', { name: `Start ${target.title}` })).toBeEnabled();
  } else if (rung >= 0 || id === sakura) {
    expect(await screen.findByRole('button', { name: `Practice ${arrangement.title}` })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^Start / })).toBeNull();
  }
  expect(audio.startMicrophone).not.toHaveBeenCalled();
  expect(audio.play).not.toHaveBeenCalled();
  expect(createCloud).not.toHaveBeenCalled();
}, 30_000);
