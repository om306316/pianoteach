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
import { createLesson } from '../src/engine';
import { tempoMap } from '../src/engine/timeline';
import { provenanceOf, rightsDraft, withProvenance } from '../src/import/provenance';
import { parseMusicFile } from '../src/music';
import { checkpoint } from '../src/practice/session';
import { bundledScore, catalogue, findArrangement, ladderState, linkedSongId, loadBundledArrangement } from '../src/repertoire';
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

test('first launch leads to playable editions and all songs without filtering through lessons', async () => {
  const available = catalogue.songs.filter(s => s.discoverable && s.arrangements.length);
  const count = available.reduce((sum, song) => sum + song.arrangements.length, 0);
  const ui = await renderRouter(routes, { initialUrl: '/library' });
  expect(await screen.findByText(`${available.length} songs · ${count} arrangements ready offline · KeyFlow repertoire`)).toBeVisible();
  expect(screen.getByRole('button', { name: /^Canon in D, .*Playable\./ })).toBeEnabled();
  await press('See all Playable now');
  expect(screen.getByText(`${available.length} matching songs · showing 12`)).toBeVisible();
  await fireEvent.press(screen.getByText('Canon in D'));
  expect(ui.getSearchParams()).toMatchObject({ id: 'pachelbel-canon-in-d' });
  const left = findArrangement(canon[1].id)!.arrangement;
  await press(`Choose ${left.title}`);
  await press('Preview score');
  await fireEvent.layout(await screen.findByTestId('score-preview'), { width: 640, height: 192 });
  expect(screen.getByLabelText('Measure 1, D3')).toBeVisible();
  await press('Set up practice');
  expect(ui.getSearchParams()).toEqual({ id: left.id });
  expect(screen.getByText('Left hand arrangement.')).toBeVisible();
  expect(useStudio.getState().sessions).toEqual([]);
});

test('the left-hand filter selects the matching Canon edition and Learn checks the part before microphone practice', async () => {
  await studio.preferences({ source: 'microphone' });
  const ui = await renderRouter(routes, { initialUrl: '/library' });
  await fireEvent.changeText(screen.getByLabelText('Search'), 'Canon in D');
  await press('Filters');
  await press('Left');
  await press('Level 2 · Easy');
  const result = await screen.findByRole('button', { name: /^Canon in D, .*Left-hand bass line, Level 2 · Easy · Left hand/ });
  await fireEvent.press(result);
  expect(ui.getSearchParams()).toEqual({ id: 'pachelbel-canon-in-d', edition: canon[1].id });
  await press('Learn');
  expect(ui.getPathname()).toBe('/song');
  expect(ui.getSearchParams()).toEqual({ id: canon[1].id });
  expect(await screen.findByText('Left hand arrangement.')).toBeVisible();
  expect(audio.startMicrophone).not.toHaveBeenCalled();
  expect(useStudio.getState().sessions).toEqual([]);
});

test('Mutopia 78: preview, demo and Wait use the selected edition, a transposed run earns only local exercise progress', async () => {
  const id = 'bach-aria-bwv-515--score';
  const { song: entry } = findArrangement(id)!;
  const original = loadBundledArrangement(id);
  let now = 1000;
  jest.mocked(audio.nowMs).mockImplementation(() => now);
  jest.mocked(audio.onInput).mockReturnValue(() => {});
  const ui = await renderRouter(routes, { initialUrl: `/repertoire?id=${entry.id}` });
  await fireEvent.press(await screen.findByRole('button', { name: 'Preview score' }));
  await fireEvent.layout(await screen.findByTestId('score-preview'), { width: 640, height: 192 });
  expect(screen.getByLabelText(/^Estimated from MIDI\. Measure 1, D[34]$/)).toBeVisible();
  await press('Play');
  expect(ui.getSearchParams()).toEqual({ id, mode: 'demo' });
  await press('Play');
  now += 35_000;
  await act(async () => jest.advanceTimersByTimeAsync(1000));
  expect(screen.getByText('Demo complete')).toBeVisible();
  await press('Back');
  expect(useStudio.getState().sessions).toEqual([]);
  expect(audio.onInput).not.toHaveBeenCalled();
  await press('Learn');
  expect(ui.getSearchParams()).toEqual({ id, mode: 'wait' });
  expect(screen.getByLabelText(/Play Left D3 .*Right D4/)).toBeVisible();
  await press('Back');
  await press('Set up practice');
  expect(screen.getByRole('button', { name: 'Save practice copy' })).toBeDisabled();
  await press('Increase Semitones');
  expect(screen.getByLabelText('Semitones: +1')).toBeVisible();
  await press('Save practice copy');
  expect(await screen.findByText(`+1 semitone · ${original.title}`)).toBeVisible();
  const copy = useStudio.getState().songs.find(s => s.id.startsWith('drill:'))!;
  expect(ui.getSearchParams()).toEqual({ id: copy.id });
  expect(copy.metadata.attribution).toEqual(original.metadata.attribution);
  expect(linkedSongId(copy)).toBeUndefined();
  expect(screen.queryByRole('button', { name: 'Save practice copy' })).toBeNull();
  await fireEvent.layout(screen.getByTestId('score-preview'), { width: 640, height: 192 });
  expect(screen.getByLabelText(/^Estimated from MIDI\. Measure 1, D#[34]$/)).toBeVisible();
  await press('Start practice');
  await fireEvent.layout(screen.getByTestId('practice-stage'), { width: 1120, height: 520 });
  expect(screen.getByTestId('tile-runway')).toBeVisible();
  expect(screen.getByLabelText(/Play Left D sharp 3 .*Right D sharp 4/)).toBeVisible();
  await press('Play');
  const receive = jest.mocked(audio.onInput).mock.calls[0][0];
  // Drive the exercise from the actual unmodified file, not its compiled targets.
  const notes = performance(original, now);
  await act(() => {
    for (const event of notes) {
      now = event.timestampMs;
      receive(key(event.midiNote + 1, now, event.eventType));
    }
  });
  await act(async () => jest.advanceTimersByTimeAsync(6000));
  expect(screen.getByText('96 correct · 0 wrong · 0 missed · 0 extra')).toBeVisible();
  expect(useStudio.getState().songs.find(s => s.id === id)).toEqual(original);
  await cleanup();
  useStudio.setState({ songs: [], sessions: [] });
  await studio.reload();
  const { songs, sessions } = useStudio.getState();
  expect(songs.find(s => s.id === copy.id)).toEqual(copy);
  expect(sessions).toMatchObject([{ songId: copy.id, completed: true, metrics: { accuracy: 100 } }]);
  expect(ladderState(entry, sessions).passed.size).toBe(0);
  expect(db.prepare('SELECT * FROM midi_sources').get()).toBeUndefined();
  expect(audio.play).not.toHaveBeenCalled();
  expect(createCloud).not.toHaveBeenCalled();
}, 30_000);

test('a linked private Aria MIDI stays selectable and unaltered when saving a local exercise with unknown modification terms', async () => {
  const id = 'bach-aria-bwv-515--score';
  const { song: entry } = findArrangement(id)!;
  const bytes = bundledScore(id)!;
  const parsed = parseMusicFile({ id: 'import:aria', name: 'aria.mid', bytes });
  const own = withProvenance({ ...parsed, title: 'My Aria' }, provenanceOf({
    ...rightsDraft(parsed, entry.id), rights: 'public_domain', personalUseAttested: true,
  }, parsed, 'midi'));
  await studio.saveSong(own, [], bytes);
  await studio.reload();
  jest.mocked(audio.nowMs).mockReturnValue(1000);
  const ui = await renderRouter(routes, { initialUrl: `/repertoire?id=${entry.id}` });
  await fireEvent.press(await screen.findByRole('button', { name: 'Choose My import: My Aria' }));
  await press('Preview score');
  await fireEvent.layout(screen.getByTestId('score-preview'), { width: 640, height: 192 });
  expect(screen.getByLabelText(/^Estimated from MIDI\. Measure 1,/)).toBeVisible();
  await press('Learn');
  expect(ui.getSearchParams()).toEqual({ id: own.id, mode: 'wait' });
  await press('Back');
  await press('Set up practice');
  expect(ui.getSearchParams()).toEqual({ id: own.id });
  await press('Decrease Semitones');
  await press('Save practice copy');
  expect(await screen.findByText('-1 semitone · My Aria')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^(Left|Right)$/ })).toBeNull();
  const copy = useStudio.getState().songs.find(s => s.id.startsWith('drill:'))!;
  expect(copy.metadata.provenance).toBeUndefined();
  expect(copy.metadata.attribution).toEqual(own.metadata.provenance!.attribution);
  expect(db.prepare('SELECT original FROM midi_sources').all().map(row => row.original)).toEqual([bytes]);
  await cleanup();
  useStudio.setState({ songs: [], sessions: [] });
  await studio.reload();
  expect(useStudio.getState().songs.find(s => s.id === own.id)).toEqual(own);
  await renderRouter(routes, { initialUrl: '/library' });
  await press('My Imported Songs');
  expect(screen.getByText('My Aria')).toBeVisible();
  expect(screen.queryByText(copy.title)).toBeNull();
  expect(createCloud).not.toHaveBeenCalled();
});

test('Mutopia 78: switching hands and tracks keeps exact Resume separate from a new section run', async () => {
  const id = 'bach-aria-bwv-515--score';
  const song = await studio.openArrangement(id);
  for (const [hand, count] of [['right', 8], ['left', 13]] as const) {
    const options = { mode: 'wait', countInBeats: 0, hand } as const;
    const lesson = createLesson(song, options);
    lesson.start(0);
    const notes = song.tracks.find(t => t.hand === hand)!.notes;
    const clock = tempoMap(song);
    let now = 0;
    for (const note of notes.slice(0, count)) {
      now = clock.millisecondsAt(note.startBeat);
      lesson.input(key(note.midiNote, now));
      lesson.input(key(note.midiNote, now + 10, 'note_off'));
    }
    await studio.saveSession(checkpoint(song, { id: hand, options }, lesson.pause(now + 100), count)!);
  }
  await studio.reload();
  const saved = useStudio.getState().sessions;
  let now = 1000;
  jest.mocked(audio.nowMs).mockImplementation(() => now);
  jest.mocked(audio.onInput).mockReturnValue(() => {});
  const ui = await renderRouter(routes, { initialUrl: `/song?id=${id}` });
  expect(screen.getByLabelText('Tempo: 105 BPM')).toBeVisible();
  expect(screen.getByText(/16 measures · 105 BPM/)).toBeVisible();
  expect(screen.getByText('Left hand · Wait for Me · 105 BPM')).toBeVisible();
  expect(screen.queryByText(/^Last practice/)).toBeNull();
  await press('Left');
  expect(screen.getByText('Last practice · Left hand')).toBeVisible();
  expect(screen.getByText('Bar 5 · 26% of run · 13 correct')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Review bars 2–5' })).toBeEnabled();
  await press('Right');
  expect(screen.getByText('Last practice · Right hand')).toBeVisible();
  expect(screen.getByText('Bar 3 · 17% of run · 8 correct')).toBeVisible();
  await press('1. one:');
  expect(screen.getByText(/No notes in this selection/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Start practice' })).toBeDisabled();
  expect(screen.queryByText(/^Last practice/)).toBeNull();
  await press('1. one:');
  await press('2. two:');
  expect(screen.getByRole('button', { name: 'Start practice' })).toBeEnabled();
  expect(screen.queryByText(/^Last practice/)).toBeNull();
  await press('2. two:');
  await press('Decrease Tempo');
  expect(screen.getByLabelText('Tempo: 100 BPM')).toBeVisible();
  await press('Continuous');
  await press('Score');
  await press('Resume');
  expect(ui.getSearchParams()).toEqual({ id, resume: '1' });
  expect(screen.getByLabelText(/Measure 5\. Play Left D3/)).toBeVisible();
  await press('Back');
  await press('Start one bar earlier · bars 2–16');
  expect(ui.getSearchParams()).toEqual({
    id, hand: 'right', mode: 'continuous', view: 'score', tempo: String(song.tempo - 5), fromMeasure: '2', toMeasure: '16',
  });
  expect(screen.getByLabelText(/Measure 2\. Play Right G4/)).toBeVisible();
  await press('Back');
  await press('Wait for Me');
  await press('Reset measures and tempo');
  await press('Review bars 1–3');
  expect(ui.getSearchParams()).toEqual({ id, hand: 'right', mode: 'wait', view: 'score', fromMeasure: '1', toMeasure: '3' });
  await press('Play');
  const receive = jest.mocked(audio.onInput).mock.calls[0][0];
  const notes = performance({ ...song, tracks: song.tracks.filter(t => t.hand === 'right') }, now, 3);
  await act(() => {
    for (const event of notes) {
      now = event.timestampMs;
      receive(event);
    }
  });
  await act(async () => jest.advanceTimersByTimeAsync(6000));
  expect(screen.getByText('Practice complete')).toBeVisible();
  await press('Back');
  await act(() => studio.reload());
  const history = useStudio.getState().sessions;
  expect(history).toHaveLength(3);
  expect(history).toEqual(expect.arrayContaining(saved));
  expect(history.find(s => s.completed)).toMatchObject({
    fullSong: false, metrics: { correct: 11 }, selection: { hand: 'right', fromMeasure: 1, toMeasure: 3 },
  });
  expect(screen.queryByRole('button', { name: /^Start one bar earlier/ })).toBeNull();
  await press('2. two:');
  expect(screen.queryByText(/^Last practice/)).toBeNull();
  const right = saved.find(s => s.id === 'right')!;
  await act(() => studio.saveSession({
    ...right, id: 'upper-only', selection: { ...right.selection, trackIds: ['t2'] },
  }));
  await press('Review bars 1–3');
  expect(ui.getSearchParams()).toMatchObject({ tracks: '["t2"]', hand: 'right', fromMeasure: '1', toMeasure: '3' });
  expect(audio.play).not.toHaveBeenCalled();
  expect(createCloud).not.toHaveBeenCalled();
}, 30_000);

test('review labels the pickup as bar 0, routes by measure and checks microphone safety per range', async () => {
  const id = 'liszt-liebestraum-no-3--noctave-easy';
  const song = await studio.openArrangement(id);
  const options = { mode: 'wait', hand: 'both', countInBeats: 0, toMeasure: 3 } as const;
  const lesson = createLesson(song, options);
  lesson.start(0);
  lesson.input(key(63, 0));
  await studio.saveSession(checkpoint(song, { id: 'pickup', options }, lesson.pause(600), 1)!);
  await studio.preferences({ source: 'microphone' });
  const ui = await renderRouter(routes, { initialUrl: `/song?id=${id}` });
  expect(screen.getByLabelText('From measure: 0')).toBeVisible();
  expect(screen.getByLabelText('Through measure: 28')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Start practice' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Start one bar earlier · bars 0–2' })).toBeDisabled();
  await press('Review bar 0');
  expect(ui.getSearchParams()).toEqual({ id, mode: 'wait', hand: 'both', fromMeasure: '1', toMeasure: '1' });
  expect(screen.getByLabelText(/Measure 0\. Play Right D sharp 4/)).toBeVisible();
  expect(audio.startMicrophone).not.toHaveBeenCalled();
  expect(audio.play).not.toHaveBeenCalled();
});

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
