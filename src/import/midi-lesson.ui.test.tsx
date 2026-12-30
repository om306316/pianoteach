/// <reference types="jest" />
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import { getDocumentAsync } from 'expo-document-picker';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { AccessibilityInfo } from 'react-native';
import Library from '../../app/(tabs)/library';
import ImportCenter from '../../app/import';
import Practice from '../../app/practice';
import SongDetails from '../../app/song';
import { audio } from '../../modules/keyflow-audio';
import { scoreBridge } from '../../modules/keyflow-score';
import { key } from '../../tests/reference-score';
import { createCloud, openRepository } from '../data';
import { openTestRepository } from '../data/testing';
import { createLesson, curriculum } from '../engine';
import { compile } from '../engine/timeline';
import { analyzeMidi, parseMusicFile } from '../music';
import * as notation from '../music/midiNotation';
import { bundledScore } from '../repertoire/arrangements';
import { studio, useDevice, useStudio } from '../runtime';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  Paths: { document: 'memory:' },
  Directory: jest.fn(() => ({ exists: true, list: () => [] })),
  File: jest.fn(() => ({ bytes: async () => mockMidi })),
}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('../../tests/skia'));
jest.mock('../../modules/keyflow-audio', () => ({
  audioAvailable: true,
  audio: {
    nowMs: jest.fn(() => Date.now()), play: jest.fn(), stop: jest.fn(), silence: jest.fn(),
    playBacking: jest.fn(), stopBacking: jest.fn(),
    onInput: jest.fn(), startMicrophone: jest.fn(), stopMicrophone: jest.fn(),
  },
}));
jest.mock('../../modules/keyflow-score', () => ({
  scoreBridge: { stage: jest.fn(), close: jest.fn(), cancel: jest.fn() },
}));
jest.mock('../data', () => ({ openRepository: jest.fn(), createCloud: jest.fn(() => null) }));

const mockMidi = bundledScore('bach-aria-bwv-515--score')!;
const db = new DatabaseSync(':memory:');
const ids = curriculum.map(song => song.id);
const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false, animation: 'none' }} />,
  import: ImportCenter, library: Library, song: SongDetails, practice: Practice,
};
const name = 'Aria.mid';
const uri = 'content://picker/aria';
const id = 'import:aria';
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const layout = () => fireEvent(screen.getByTestId('practice-stage'), 'layout', {
  nativeEvent: { layout: { width: 720, height: 320 } },
});

beforeAll(async () => {
  jest.mocked(openRepository).mockResolvedValue(await openTestRepository(db, ids));
  await studio.boot();
});

beforeEach(async () => {
  await studio.clear();
  await studio.preferences({ onboarded: true, style: 'keyboard', haptics: false });
  jest.clearAllMocks();
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  jest.mocked(audio.nowMs).mockImplementation(() => Date.now());
  jest.mocked(getDocumentAsync).mockResolvedValueOnce({ canceled: false, assets: [{ name, uri, lastModified: 1 }] });
  jest.mocked(scoreBridge!.stage).mockResolvedValue({ id, uri: 'file:///private/aria', pages: 0 });
  jest.mocked(scoreBridge!.close).mockResolvedValue(undefined);
});

afterEach(async () => {
  await cleanup();
  await studio.reload();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

afterAll(() => db.close());

test('Mutopia 78: picker to edited falling notes, private SQLite reopen and Wait practice', async () => {
  const reopened = new DatabaseSync(':memory:');
  try {
    const source = parseMusicFile({ id, name, bytes: mockMidi });
    const treble = source.tracks.find(t => t.id === 't2')!;
    const bass = source.tracks.find(t => t.id === 't3')!;
    const first = treble.notes[0];
    const ui = await renderRouter(routes, { initialUrl: '/import' });
    await press('MIDI file');
    expect(getDocumentAsync).toHaveBeenCalledWith({ type: '*/*', copyToCacheDirectory: false, multiple: false });
    expect(scoreBridge!.stage).toHaveBeenCalledWith(uri, 'midi');
    expect(scoreBridge!.close).toHaveBeenCalledWith(id);
    expect(screen.getByText('MIDI validation report')).toBeVisible();
    expect(screen.getByText(/Format 1 · 384 ticks per quarter · 3 source tracks/)).toBeVisible();
    expect(screen.getByText(/27.43 s · 105 BPM detected/)).toBeVisible();
    expect(screen.getByText(/2 active tracks · 97 note events · 61 onsets/)).toBeVisible();
    expect(screen.getByText(/35 chords/)).toBeVisible();
    expect(screen.getByText(/control track · t1/)).toBeVisible();
    expect(screen.queryByRole('switch', { name: /control track/ })).toBeNull();
    expect(screen.getByText(/melody · Hand: right \(suggested\)/)).toBeVisible();
    expect(screen.getByText(/accompaniment · Hand: left \(suggested\)/)).toBeVisible();
    expect(screen.getByText('Left 0 · Right 0 · Unassigned 97')).toBeVisible();
    expect(screen.getByText(/C2–C5 · Fits C2–C7/)).toBeVisible();
    expect(screen.getByText(/not the original published sheet music/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Auto' })).toBeSelected();
    await press('Intermediate');
    await press('Auto');
    expect(screen.getByLabelText('Composer').props.value).toContain('attribution uncertain');
    expect(screen.getByLabelText('Licence').props.value).toBe('LicenseRef-Public-Domain');
    expect(screen.getByLabelText('Credit line').props.value).toContain('Allen Garvin');
    expect(screen.getByText(/97 notes/)).toBeVisible();
    await press('Right · t2');
    await press('Left · t3');
    expect(screen.getByText('Left 50 · Right 47 · Unassigned 0')).toBeVisible();
    expect(screen.getByText('Arrangement · Both hands')).toBeVisible();
    await press('Undo correction');
    expect(screen.queryByText('Arrangement · Both hands')).toBeNull();
    await press('Left · t3');
    await fireEvent.press(screen.getByRole('switch', { name: new RegExp(bass.name) }));
    expect(screen.getByText('Arrangement · Right hand')).toBeVisible();
    await fireEvent.press(screen.getByRole('switch', { name: new RegExp(treble.name) }));
    expect(screen.getByText(/Keep at least one track/)).toBeVisible();
    await press('Up one octave');
    await press('Down one semitone');
    await press('Decrease Opening tempo');
    expect(screen.getByText('Left 0 · Right 47 · Unassigned 0')).toBeVisible();
    expect(screen.getByText(/1 active track · 47 note events/)).toBeVisible();
    expect(screen.getByText(/Original · D4 · ticks 0–384/)).toBeVisible();
    expect(screen.getByText(/Practice · MIDI 73 · 600 ms · velocity 90/)).toBeVisible();
    await fireEvent.layout(screen.getByTestId('score-preview'), { width: 540, height: 180 });
    expect(screen.getByLabelText('Estimated from MIDI. Measure 1, C#5')).toBeVisible();
    const pitch = first.midiNote + 11;
    const tempo = source.tempo - 5;
    await press('Listen with falling notes');
    await layout();
    expect(screen.getByTestId('tile-runway')).toBeVisible();
    expect(screen.getByTestId('keyboard-panel')).toBeVisible();
    expect(audio.play).toHaveBeenCalledTimes(1);
    const attack = jest.mocked(audio.play).mock.calls[0];
    expect(attack.slice(0, 2)).toEqual([pitch, first.velocity]);
    expect(attack[2]).toBeCloseTo(60_000 * first.durationBeats / tempo);
    expect(useStudio.getState().sessions).toEqual([]);
    expect(db.prepare('SELECT * FROM midi_sources').get()).toBeUndefined();
    await press('Undo correction');
    expect(screen.queryByTestId('practice-stage')).toBeNull();
    expect(audio.silence).toHaveBeenCalled();
    await press('Down one semitone');
    await fireEvent.changeText(screen.getByLabelText('Licence'), 'Public domain');
    await press('Listen with falling notes');
    await press('Save to library');
    expect(ui.getPathname()).toBe('/song');
    await act(() => studio.reload());
    reopened.deserialize(db.serialize());
    const repo = await openTestRepository(reopened, ids);
    const { songs: [saved], sessions } = await repo.load();
    expect(sessions).toEqual([]);
    const raw = reopened.prepare('SELECT original, sha256 FROM midi_sources WHERE song_id = ?').get(id)!;
    expect(Buffer.from(raw.original as Uint8Array)).toEqual(Buffer.from(mockMidi));
    expect(raw.sha256).toBe(createHash('sha256').update(mockMidi).digest('hex'));
    expect(saved.metadata.provenance).toMatchObject({
      format: 'midi', license: 'Public domain', attribution: expect.stringContaining('Mutopia Project (piece 78)'),
      handMode: 'right_hand', verification: 'unverified',
    });
    expect(saved.tempo).toBe(tempo);
    expect(saved.metadata.difficulty).toBe(analyzeMidi(saved).difficulty);
    expect(saved.metadata.difficultyReview).toEqual({ source: 'auto', estimate: saved.metadata.difficulty });
    expect(screen.getByText(/Practice: Beginner \(estimate\)/)).toBeVisible();
    expect(saved.tracks.find(t => t.id === treble.id)?.notes).toEqual(
      treble.notes.map(note => ({ ...note, midiNote: note.midiNote + 11 })),
    );
    expect(saved.tracks.find(t => t.id === bass.id)?.notes).toEqual([]);
    await fireEvent.layout(screen.getByTestId('score-preview'), { width: 540, height: 180 });
    expect(screen.getByLabelText('Estimated from MIDI. Measure 1, C#5')).toBeVisible();
    const lesson = createLesson(saved);
    expect(lesson.events[0].notes[0]).toMatchObject({ hand: 'right', midiNote: pitch });
    expect(lesson.millisecondsAt(first.durationBeats)).toBeCloseTo(attack[2]);
    expect(JSON.parse(await repo.backup()).songs[0].corrections).toHaveLength(6);
    expect(audio.onInput).not.toHaveBeenCalled();
    expect(audio.startMicrophone).not.toHaveBeenCalled();
    expect(createCloud).not.toHaveBeenCalled();
    await press('Start practice');
    expect(ui.getPathname()).toBe('/practice');
    await layout();
    await press('Play');
    await act(() => { jest.advanceTimersByTime(2600); });
    expect(screen.getByLabelText(/Measure 1\. Play Right C sharp 5/)).toBeVisible();
    await press('Play C#5');
    await press('Release C#5');
    await press('Back');
    await act(() => studio.reload());
    expect(useStudio.getState().sessions).toMatchObject([{ songId: id, index: 1, metrics: { correct: 1 } }]);
  } finally {
    reopened.close();
  }
}, 30_000);

// Independent trace for this specific LilyPond export: one fixed tempo and
// two monophonic tracks with explicit note-on / velocity-zero pairs.
function ariaPerformance() {
  const bytes = Buffer.from(mockMidi);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe('2c96998eabb6e77007ec4278cf4747f4dfa7df19436401eaedc8062c6164a04f');
  const ppq = bytes.readUInt16BE(12);
  const quarterMs = bytes.readUIntBE(bytes.indexOf(Buffer.from([0xff, 0x51, 3])) + 3, 3) / 1000;
  const voices: { channel: number; pitch: number; start: number; end: number; velocity: number }[] = [];
  let offset = 22 + bytes.readUInt32BE(18); // Skip the conductor.
  for (const channel of [0, 1]) {
    const end = offset + 8 + bytes.readUInt32BE(offset + 4);
    offset += 8;
    let tick = 0;
    while (offset < end) {
      let delta = bytes[offset++];
      if (delta >= 128) delta = (delta - 128) * 128 + bytes[offset++];
      tick += delta;
      const status = bytes[offset++];
      if (status === 0xff) {
        offset += 2 + bytes[offset + 1];
        continue;
      }
      expect(status).toBe(0x90 + channel);
      const pitch = bytes[offset++], velocity = bytes[offset++];
      if (velocity) voices.push({ channel, pitch, velocity, start: tick, end: -1 });
      else {
        const attack = voices.at(-1)!;
        expect(attack).toMatchObject({ channel, pitch, end: -1 });
        attack.end = tick;
      }
    }
    expect(offset).toBe(end);
  }
  expect(voices).toHaveLength(97);
  expect(voices.every(n => n.end > n.start)).toBe(true);
  expect(voices.filter(n => n.start === ppq && n.pitch === 62).map(n => [n.channel, n.end]))
    .toEqual([[0, 2 * ppq], [1, 2 * ppq]]);
  const strikes = [...new Map(voices.map(n => [`${n.start}:${n.pitch}`, n])).values()]
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  expect(strikes).toHaveLength(96);
  const at = (tick: number) => (2 + tick / ppq) * quarterMs; // Two beats of count-in.
  const packets = strikes.flatMap(n => [
    { ...key(n.pitch, at(n.start)), velocity: n.velocity }, key(n.pitch, at(n.end), 'note_off'),
  ]).sort((a, b) => a.timestampMs - b.timestampMs || a.velocity - b.velocity);
  return { voices, strikes, packets, quarterMs };
}

async function reopenLibrary() {
  await cleanup();
  await studio.reload();
  const image = db.serialize();
  db.close();
  useStudio.setState({ songs: [], sessions: [], ready: false });
  db.open();
  db.deserialize(image);
  const repo = await openTestRepository(db, ids);
  await studio.boot();
  expect(useStudio.getState().ready).toBe(true);
  return repo;
}

test('the mixed-key warning follows the selected Aria voices through review, SQLite reopen and practice', async () => {
  const title = 'Aria with a shifted treble';
  const warning = notation.MIXED_TRANSPOSITION;
  const estimate = jest.spyOn(notation, 'estimateMidiNotation');
  await renderRouter(routes, { initialUrl: '/import' });
  await press('MIDI file');
  await fireEvent.changeText(screen.getByLabelText('Title'), title);
  const bass = () => fireEvent.press(screen.getByRole('switch', { name: /two:/ }));
  await bass();
  await press('Up one semitone');
  expect(screen.queryByText(warning)).toBeNull();
  await bass();
  expect(screen.getByText(warning)).toBeVisible();
  expect(screen.getByLabelText(warning)).toBeVisible();
  await press('Save to library');
  const repo = await reopenLibrary();
  const { songs: [saved] } = await repo.load();
  expect(saved.metadata.warnings).not.toContain(warning);
  expect(saved.tracks.every(t => !t.hand && !t.clefs && !t.rests && t.notes.every(n => !n.hand && !n.staff))).toBe(true);

  await renderRouter(routes, { initialUrl: '/library' });
  await press('My Imported Songs');
  await fireEvent.press(screen.getByText(title));
  expect(screen.getByText(warning)).toBeVisible();
  expect(screen.getByLabelText(warning)).toBeVisible();
  await press('2. two:');
  expect(screen.queryByText(warning)).toBeNull();
  await press('2. two:');
  expect(screen.getByText(warning)).toBeVisible();
  await press('Both');
  await press('Start practice');
  await layout();
  expect(screen.getByText('Mixed transpositions: key estimated')).toBeVisible();
  expect(screen.getByLabelText(warning)).toBeVisible();
  const estimates = estimate.mock.calls.length;
  expect(estimates).toBeGreaterThan(0);
  await press('Play');
  await act(() => { jest.advanceTimersByTime(2600); });
  expect(estimate).toHaveBeenCalledTimes(estimates);
  await press('Back');
}, 30_000);

test('Mutopia 78: Hear other hand plays only assigned bass through the sink while the imported right part waits', async () => {
  const { voices, quarterMs } = ariaPerformance();
  const bass = voices.find(note => note.channel === 1 && note.start === 0)!;
  await studio.preferences({ source: 'touch', sound: 'app', metronome: false });
  await renderRouter(routes, { initialUrl: '/import' });
  await press('MIDI file');
  await press('Right · t2');
  await press('Left · t3');
  await press('Save to library');
  await press('Right');
  await press('Start practice');
  await layout();
  await press('Practice controls');
  await fireEvent.press(screen.getByRole('tab', { name: 'Playback' }));
  const backing = screen.getByRole('switch', { name: 'Hear other hand' });
  expect(backing).not.toBeChecked();
  await fireEvent.press(backing);
  await press('Apply controls');
  await press('Switch to Concert');
  expect(audio.playBacking).not.toHaveBeenCalled();
  await press('Play');
  await act(() => { jest.advanceTimersByTime(1000); });
  expect(audio.playBacking).not.toHaveBeenCalled();
  await act(() => { jest.advanceTimersByTime(3000); });
  expect(audio.playBacking).toHaveBeenCalledTimes(1);
  const [pitch, velocity, duration] = jest.mocked(audio.playBacking).mock.calls[0];
  expect([pitch, velocity]).toEqual([bass.pitch, bass.velocity]);
  expect(duration).toBeCloseTo(quarterMs);
  expect(audio.play).not.toHaveBeenCalled();
  expect(screen.getByLabelText(/Measure 1\. Play Right D4/)).toBeVisible();
  await press('Switch to Learn');
  await press('Play D4');
  expect(audio.play).toHaveBeenCalledWith(62, 90, 0);
  await act(() => { jest.advanceTimersByTime(800); });
  expect(audio.playBacking).toHaveBeenCalledTimes(2);
  expect(jest.mocked(audio.playBacking).mock.calls[1][0]).toBe(62);
  expect(audio.stop).not.toHaveBeenCalled();
  await press('Release D4');
  expect(audio.stop).toHaveBeenCalledWith(62);
  await press('Back');
  await act(() => studio.reload());
  const { sessions, preferences } = useStudio.getState();
  expect(sessions).toMatchObject([{ index: 1, fullSong: false, selection: { hand: 'right' },
    metrics: { correct: 1, left: { attempts: 0 }, right: { correct: 1 } } }]);
  expect(preferences.sound).toBe('app');
  expect(preferences).not.toHaveProperty('hearOtherHand');
  expect(audio.onInput).not.toHaveBeenCalled();
  expect(audio.startMicrophone).not.toHaveBeenCalled();
}, 30_000);

test('Mutopia 78: both voices survive offline Library reopen, full Wait and Continuous score 96 keys, Demo adds no history', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'));
  const { voices, strikes, packets, quarterMs } = ariaPerformance();
  const connected = { id: 'keys', name: 'Keys', transport: 'virtual' as const, ports: [{ number: 0, name: 'Keys' }] };
  useDevice.setState({ available: true, status: { microphone: false, connected, port: 0 }, devices: [connected] });
  await studio.preferences({ source: 'midi', sound: 'external', style: 'tiles', metronome: false });
  const title = 'My two-hand Aria';
  const picker = await renderRouter(routes, { initialUrl: '/import' });
  await press('MIDI file');
  await fireEvent.changeText(screen.getByLabelText('Title'), title);
  await press('Advanced');
  await press('Right · t2');
  await press('Left · t3');
  expect(screen.getByRole('button', { name: 'Advanced' })).toBeSelected();
  expect(screen.getByText('Current arrangement · Beginner estimate')).toBeVisible();
  await press('Listen with falling notes');
  await layout();
  expect(screen.getByTestId('tile-runway')).toBeVisible();
  expect(jest.mocked(audio.play).mock.calls.map(([pitch]) => pitch))
    .toEqual(strikes.filter(n => n.start === 0).map(n => n.pitch));
  expect(audio.onInput).not.toHaveBeenCalled();
  await press('Save to library');
  expect(picker.getPathname()).toBe('/song');
  const repo = await reopenLibrary();
  const { songs: [saved], sessions } = await repo.load();
  expect(sessions).toEqual([]);
  const source = db.prepare('SELECT original FROM midi_sources WHERE song_id = ?').get(id)!;
  expect(Buffer.from(source.original as Uint8Array)).toEqual(Buffer.from(mockMidi));
  expect(saved.metadata.provenance?.handMode).toBe('both_hands');
  expect(saved.metadata.provenance?.level).toBeUndefined();
  expect(saved.metadata.difficulty).toBe('advanced');
  expect(saved.metadata.difficultyReview).toEqual({ source: 'learner', estimate: analyzeMidi(saved).difficulty });
  expect(compile(saved, {}).windows[0].tolerance).toBeLessThan(compile(saved, { difficulty: 'beginner' }).windows[0].tolerance);
  expect(saved.tracks.flatMap(t => t.notes.map(n => ({
    channel: n.channel, pitch: n.midiNote, velocity: n.velocity, start: n.startTick, end: n.endTick,
  })))).toEqual(voices);

  const ui = await renderRouter(routes, { initialUrl: '/library' });
  await press('My Imported Songs');
  expect(screen.getByRole('button', { name: 'My Imported Songs' })).toBeSelected();
  expect(screen.getByText(/Practice: Advanced \(your choice\)/)).toBeVisible();
  await fireEvent.press(screen.getByText(title));
  expect(ui.getPathname()).toBe('/song');
  expect(ui.getSearchParams()).toMatchObject({ id });
  expect(screen.getByText('Automatic difficulty estimate: Beginner.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'All notes' })).toBeSelected();
  await fireEvent.layout(screen.getByTestId('score-preview'), { width: 540, height: 180 });
  await press('Right');
  expect(screen.getByLabelText('Estimated from MIDI. Measure 1, D4')).toBeVisible();
  await press('All notes');
  await press('Both');
  const input = new EventEmitter();
  jest.mocked(audio.onInput).mockImplementation(receive => {
    input.on('key', receive);
    return () => { input.off('key', receive); };
  });
  for (const mode of ['wait', 'continuous']) {
    let now = 0;
    jest.mocked(audio.nowMs).mockImplementation(() => now);
    await press(mode === 'wait' ? 'Wait for Me' : 'Continuous');
    await press('Start practice');
    expect(ui.getSearchParams()).toMatchObject({ id, mode, hand: 'both' });
    await layout();
    expect(screen.getByTestId('tile-runway')).toBeVisible();
    expect(screen.getByLabelText(/^Estimated from MIDI\. Measure 1,/)).toBeVisible();
    await press('Play');
    expect(input.listenerCount('key')).toBe(1);
    let index = 0;
    const playUntil = (time: number) => act(() => {
      while (index < packets.length && packets[index].timestampMs <= time) {
        now = packets[index].timestampMs;
        input.emit('key', packets[index++]);
      }
    });
    await playUntil(2 * quarterMs);
    expect(screen.getByLabelText(/Right D4/)).toBeVisible();
    await playUntil(3 * quarterMs);
    expect(screen.getByLabelText(/Left C4 .*Right D4/)).toBeVisible();
    await playUntil(Infinity);
    now += 1000;
    await act(async () => jest.advanceTimersByTimeAsync(6000));
    expect(input.listenerCount('key')).toBe(0);
    expect(screen.getByText('Practice complete')).toBeVisible();
    expect(screen.getByText('96 correct · 0 wrong · 0 missed · 0 extra')).toBeVisible();
    await press('Back');
    expect(ui.getPathname()).toBe('/song');
    await act(() => studio.reload());
    const history = (await repo.load()).sessions;
    expect(history).toHaveLength(mode === 'wait' ? 1 : 2);
    expect(history.find(s => s.selection?.mode === mode)).toMatchObject({
      songId: id, completed: true, fullSong: true, index: 61, progress: 1, selection: { mode, hand: 'both' },
      metrics: { correct: 96, accuracy: 100, wrong: 0, missed: 0, extras: 0, chords: { correct: 35 },
        left: { correct: 49 }, right: { correct: 47 } },
    });
  }

  const scored = (await repo.load()).sessions;
  jest.mocked(audio.nowMs).mockImplementation(() => Date.now());
  jest.mocked(audio.play).mockClear();
  await press('Hear demo');
  expect(ui.getSearchParams()).toMatchObject({ id, mode: 'demo', hand: 'both' });
  await layout();
  await press('Play');
  expect(input.listenerCount('key')).toBe(0);
  const duration = Math.ceil(packets.at(-1)!.timestampMs);
  const halfway = Math.floor(duration / 2);
  await act(() => { jest.advanceTimersByTime(halfway); });
  expect(screen.getByTestId('tile-runway')).toBeVisible();
  expect(audio.play).toHaveBeenCalled();
  expect((await repo.load()).sessions).toEqual(scored);
  await act(() => { jest.advanceTimersByTime(duration - halfway + 32); });
  await act(async () => jest.advanceTimersByTimeAsync(6000));
  expect(screen.getByText('Demo complete')).toBeVisible();
  expect(jest.mocked(audio.play).mock.calls.map(([pitch, velocity]) => [pitch, velocity]))
    .toEqual(strikes.map(n => [n.pitch, n.velocity]));
  expect(audio.onInput).toHaveBeenCalledTimes(2);
  await press('Back');
  const final = await reopenLibrary();
  expect((await final.load()).sessions).toEqual(scored);
  expect(useStudio.getState().sessions).toEqual(scored);
  await renderRouter(routes, { initialUrl: '/library' });
  await press('My Imported Songs');
  expect(screen.getByText(title)).toBeVisible();
  expect(screen.getByText(/· Finished$/)).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
  expect(audio.startMicrophone).not.toHaveBeenCalled();
  expect(createCloud).not.toHaveBeenCalled();
}, 30_000);
