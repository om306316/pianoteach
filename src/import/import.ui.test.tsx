/// <reference types="jest" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, AppState, Dimensions } from 'react-native';
import ImportCenter from '../../app/import';
import { audio } from '../../modules/keyflow-audio';
import { midi, page, smf } from '../../tests/music-fixtures';
import { referenceScore } from '../../tests/reference-score';
import { DuplicateMidiError } from '../contracts';
import { createLesson } from '../engine';
import { parseMusicFile } from '../music';
import { HAND_ANALYSIS_FAILED, NOTATION_DETAIL_LIMITED } from '../music/midiNotation';
import { bundledScore } from '../repertoire/arrangements';
import { studio } from '../runtime';
import { pickDocument, type PickedDocument } from '../runtime/documents';
import { ScoreReview } from './ScoreReview';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'added-note' }));
jest.mock('expo-router', () => ({
  router: { replace: jest.fn() }, useLocalSearchParams: jest.fn(),
  useFocusEffect: (effect: React.EffectCallback) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('../../tests/skia'));
jest.mock('../../modules/keyflow-audio', () => ({
  audio: {
    startScore: jest.fn(jest.requireActual('../../tests/playback-clock').mountedClock),
    play: jest.fn(), nowMs: () => Date.now(), silence: jest.fn(), onInput: jest.fn(),
  },
}));
jest.mock('../runtime/documents', () => ({ pickDocument: jest.fn() }));
jest.mock('../runtime', () => ({
  hardware: { silence: jest.fn(), play: jest.fn() },
  useDevice: () => true,
  studio: { saveSong: jest.fn() },
}));

function picked(name: string, bytes: Uint8Array = midi): jest.Mocked<PickedDocument> {
  return {
    id: 'chosen', name, uri: 'file:///cache/source', pages: 3,
    bytes: jest.fn(async () => bytes), close: jest.fn(async () => {}),
    preview: jest.fn(async (page: number) => ({ page, width: 600, height: 800, uri: 'file:///cache/preview' })),
    beginRecognition: jest.fn(), cancel: jest.fn(),
    recognize: jest.fn<Promise<Uint8Array>, Parameters<PickedDocument['recognize']>>().mockResolvedValue(page.bytes),
  };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(studio.saveSong).mockResolvedValue(undefined);
  jest.mocked(useLocalSearchParams).mockReturnValue({});
});
afterEach(() => jest.restoreAllMocks());

test('an arrangement imported for a catalogue song needs a stated right to use it and keeps its provenance local', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ for: 'river-flows-in-you' });
  jest.mocked(pickDocument).mockResolvedValueOnce(picked('study.mid'));
  await render(<ImportCenter />);
  expect(screen.getByText(/arrangement of River Flows in You that you own/)).toBeTruthy();
  await press('MIDI file');
  expect(screen.getByText('Arrangement of River Flows in You')).toBeTruthy();
  expect(screen.getByText(/Unassigned hands/)).toBeTruthy();
  expect(button('Auto')).toBeSelected();
  expect(button('Beginner')).toBeEnabled();
  expect(button('Level 3 · Beginner')).toBeEnabled();
  expect(screen.queryByText(/Beginner Two Hands/)).toBeNull();
  expect(button('Save to library')).toBeDisabled();
  expect(screen.getByText(/Choose how you may use this arrangement/)).toBeTruthy();
  await press('Bought or licensed');
  expect(button('Save to library')).toBeDisabled();
  await fireEvent.press(screen.getByRole('switch', { name: 'I may use this arrangement for personal practice' }));
  await press('Level 2 · Easy');
  await press('Beginner');
  expect(button('Level 2 · Easy')).toBeSelected();
  await fireEvent.changeText(screen.getByLabelText('Arrangement name'), ' Right-hand melody ');
  await press('Save to library');
  const [song] = jest.mocked(studio.saveSong).mock.calls[0];
  expect(song.metadata).toMatchObject({ difficulty: 'beginner', difficultyReview: { source: 'learner', estimate: 'beginner' } });
  expect(song.metadata.provenance).toMatchObject({
    origin: 'user_import', catalogueSongId: 'river-flows-in-you', originalWork: 'River Flows in You', level: 2,
    arrangementTitle: 'Right-hand melody', format: 'midi', rights: 'purchased_or_licensed', personalUseAttested: true,
    verification: 'user_attested', commercialUse: 'unknown', redistribution: 'unknown', modification: 'unknown',
  });
});

test('the import level label follows hand corrections on a single track, including Undo', async () => {
  await render(<ScoreReview initial={referenceScore()} linkTo="river-flows-in-you"
    onSave={jest.fn()} discard={jest.fn()} saving={false} />);
  expect(screen.getByText('Arrangement · Right hand')).toBeVisible();
  await press('Level 3 · Beginner');
  await press('Edit note');
  await press('Left');
  await press('Apply correction');
  expect(screen.getByText('Arrangement · Both hands')).toBeVisible();
  expect(button('Level 3 · Beginner Two Hands')).toBeSelected();
  await press('Undo correction');
  expect(button('Level 3 · Beginner')).toBeSelected();
  expect(screen.getByText('Arrangement · Right hand')).toBeVisible();
});

test('a file name suggests its catalogue song, and an unlinked import saves with unknown rights marked unverified', async () => {
  jest.mocked(pickDocument).mockResolvedValueOnce(picked('River Flows In You (my copy).mid'));
  await render(<ImportCenter />);
  await press('MIDI file');
  expect(button('Link to River Flows in You')).toBeEnabled();
  expect(screen.getByLabelText('Licence').props.value).toBe('');
  expect(screen.getByLabelText('Credit line').props.value).toBe('');
  expect(screen.getByText(/stay unknown/)).toBeVisible();
  await press('Save to library');
  const [song] = jest.mocked(studio.saveSong).mock.calls[0];
  expect(song.metadata.provenance).toMatchObject({ origin: 'user_import', rights: 'unknown', personalUseAttested: false, verification: 'unverified' });
  expect(song.metadata.provenance?.catalogueSongId).toBeUndefined();
});

test('an unlinked MIDI is filed in suggested and chosen Library categories with no licence details', async () => {
  jest.mocked(pickDocument).mockResolvedValueOnce(picked('River Flows In You (my copy).mid'));
  await render(<ImportCenter />);
  await press('MIDI file');
  expect(screen.getByText(/no licence details are needed/)).toBeVisible();
  await press('File in Romantic Piano and Emotional Piano');
  expect(button('File in Romantic Piano')).toBeSelected();
  expect(button('File in Emotional Piano')).toBeSelected();
  expect(screen.queryByRole('button', { name: 'File in Romantic Piano and Emotional Piano' })).toBeNull();
  await press('File in Anime and Japanese Soundtracks');
  await press('File in Romantic Piano');
  expect(button('File in Romantic Piano')).not.toBeSelected();
  expect(button('File in Romantic Piano (suggestion)')).toBeEnabled();
  expect(button('Save to library')).toBeEnabled();
  await press('Save to library');
  const [song] = jest.mocked(studio.saveSong).mock.calls[0];
  expect(song.metadata.libraryShelves).toEqual(['anime', 'emotional']);
  expect(song.metadata.provenance).toMatchObject({ rights: 'unknown', personalUseAttested: false, verification: 'unverified' });
  expect(song.metadata.provenance?.catalogueSongId).toBeUndefined();
});

test('a pending picker keeps formats visible but disabled across resizes and ignores a late result after cancellation', async () => {
  const previous = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
  const xml = picked('score.xml', page.bytes);
  let finish!: (file: PickedDocument) => void;
  jest.mocked(pickDocument).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const ui = await render(<ImportCenter />);
  try {
    await press('MusicXML score');
    for (const [width, height] of [[800, 1280], [420, 800]]) {
      await act(() => Dimensions.set({ window: { width, height, scale: 2, fontScale: 1 } }));
      expect(button('MusicXML score')).toBeDisabled();
      expect(button('MIDI file')).toBeDisabled();
    }
    expect(pickDocument).toHaveBeenCalledTimes(1);
    await press('Cancel import');
    await act(() => { finish(xml); });
    expect(xml.close).toHaveBeenCalledTimes(1);
    expect(xml.bytes).not.toHaveBeenCalled();
    expect(button('MusicXML score')).toBeEnabled();
    expect(screen.queryByText('Review import')).toBeNull();
  } finally {
    await ui.unmount();
    Dimensions.set(previous);
  }
});

test('cancelling a staged MIDI read releases the file once and ignores its late bytes', async () => {
  const file = picked('local.mid');
  let finish!: (bytes: Uint8Array) => void;
  file.bytes.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  jest.mocked(pickDocument).mockResolvedValueOnce(file);
  await render(<ImportCenter />);
  await press('MIDI file');
  await press('Cancel import');
  expect(file.cancel).toHaveBeenCalledTimes(1);
  expect(file.close).toHaveBeenCalledTimes(1);
  await act(() => { finish(midi); });
  expect(file.close).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Review import')).toBeNull();
  expect(studio.saveSong).not.toHaveBeenCalled();
});

test('a real MIDI import can be corrected, undone, and retried after a failed save without losing the draft', async () => {
  const source = picked('study.mid');
  jest.mocked(pickDocument).mockResolvedValueOnce(source);
  jest.mocked(studio.saveSong).mockRejectedValueOnce(new Error('disk full'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  await render(<ImportCenter />);
  await press('MIDI file');
  expect(source.close).toHaveBeenCalledTimes(1);
  await press('Edit note');
  await press('Octave down');
  await press('Apply correction');
  expect(screen.getByText(/^C3 · /)).toBeTruthy();
  await press('Undo correction');
  expect(screen.getByText(/^C4 · /)).toBeTruthy();
  await press('Save to library');
  expect(screen.getByText(/Your draft is still here/)).toBeTruthy();
  expect(router.replace).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledWith(expect.stringContaining('Could not save'));
  await press('Save to library');
  const [song, history] = jest.mocked(studio.saveSong).mock.calls[1];
  expect(history).toEqual([]);
  expect(createLesson(song).events.map(e => e.notes.map(n => n.midiNote))).toEqual([[60], [62], [64], [67], [60, 64, 67], [69]]);
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/song', params: { id: source.id } });
});

test('MIDI review shows omitted detail alongside parser warnings without writing estimates into the saved song', async () => {
  // The conductor ends after 4,096 bars. Each of the 32 parts plays just one note.
  const bytes = smf([0, 0xe0, 1, 64, 0xe0, 0x80, 0, 0xff, 0x2f, 0],
    ...Array.from({ length: 32 }, (_, i) => [0, 0x90, 45 + i, 80, 96, 45 + i, 0, 0, 0xff, 0x2f, 0]));
  jest.mocked(pickDocument).mockResolvedValueOnce(picked('sparse.mid', bytes));
  await render(<ImportCenter />);
  await press('MIDI file');
  const parserWarning = 'Pitch bends are not reproduced on the piano.';
  expect(screen.getByText(parserWarning)).toBeVisible();
  expect(screen.getByText(NOTATION_DETAIL_LIMITED)).toBeVisible();
  expect(screen.getByLabelText(NOTATION_DETAIL_LIMITED)).toBeVisible();
  await press('Save to library');
  const [saved] = jest.mocked(studio.saveSong).mock.calls[0];
  expect(saved.metadata.warnings).toEqual([parserWarning]);
  expect(saved.tracks.flatMap(track => track.notes)).toHaveLength(32);
});

test('MIDI review explains register-only notation when the selection has no matching source track', async () => {
  const initial = parseMusicFile({ id: 'study', name: 'study.mid', bytes: midi });
  initial.tracks[0].id = 'renamed';
  await render(<ScoreReview initial={initial} onSave={jest.fn()} discard={jest.fn()} saving={false} />);
  expect(screen.getByText('No playable MIDI notes to analyze.')).toBeVisible();
  expect(screen.getByText(HAND_ANALYSIS_FAILED)).toBeVisible();
  expect(screen.getByLabelText(HAND_ANALYSIS_FAILED)).toBeVisible();
  expect(screen.queryByText(/Current arrangement ·/)).toBeNull();
});

test('the report separates the original timing from a rescaled tempo map and checks the actual keyboard range', async () => {
  const bytes = bundledScore('schumann-traumerei-op-15-no-7--score')!;
  jest.mocked(pickDocument).mockResolvedValueOnce(picked('Traumerei.mid', bytes));
  await render(<ImportCenter />);
  await press('MIDI file');
  expect(screen.getByText(/110.68 s · 60 BPM detected/)).toBeVisible();
  expect(screen.getByText(/100 BPM at beat 0.25/)).toBeVisible();
  expect(screen.getByText(/A#1–A#5 · Outside C2–C7/)).toBeVisible();
  await press('Decrease Opening tempo');
  await press('Up one octave');
  expect(screen.getByText(/110.68 s · 60 BPM detected/)).toBeVisible();
  expect(screen.getByText(/120.75 s · 55 BPM/)).toBeVisible();
  expect(screen.getByText(/91.67 BPM at beat 0.25/)).toBeVisible();
  expect(screen.getByText(/A#2–A#6 · Fits C2–C7/)).toBeVisible();
  await press('Save to library');
  const [song, , original] = jest.mocked(studio.saveSong).mock.calls[0];
  expect(song.tempoChanges?.[1].tempo).toBeCloseTo(100 * 55 / 60);
  expect(song.metadata.midi?.tempos.slice(0, 3)).toEqual([
    { trackId: 't2', tick: 0, microsecondsPerQuarter: 1000000 },
    { trackId: 't3', tick: 0, microsecondsPerQuarter: 1000000 },
    { trackId: 't2', tick: 96, microsecondsPerQuarter: 600000 },
  ]);
  expect(original).toEqual(bytes);
});

test('background, an audio error, correction, discard and unmount all stop preview without a save or input', async () => {
  jest.useFakeTimers();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const lifecycle = jest.spyOn(AppState, 'addEventListener');
  const source = picked('study.midi');
  jest.mocked(pickDocument).mockResolvedValueOnce(source);
  const ui = await render(<ImportCenter />);
  try {
    await press('MIDI file');
    const listen = () => press('Listen with falling notes');
    const stopped = async () => {
      expect(screen.queryByTestId('practice-stage')).toBeNull();
      expect(button('Listen with falling notes')).toBeEnabled();
      const played = jest.mocked(audio.startScore).mock.calls.length;
      await act(() => { jest.advanceTimersByTime(1500); });
      expect(audio.startScore).toHaveBeenCalledTimes(played);
      expect(audio.play).not.toHaveBeenCalled();
    };
    await listen();
    expect(audio.startScore).toHaveBeenCalled();
    const change = lifecycle.mock.calls.find(([event]) => event === 'change')!;
    await act(() => { change[1]('background'); });
    expect(audio.silence).toHaveBeenCalled();
    await stopped();
    await act(() => { change[1]('active'); });
    jest.mocked(audio.startScore).mockImplementationOnce(() => { throw new Error('private device detail'); });
    await listen();
    expect(screen.getByText(/Preview stopped/)).toBeVisible();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Preview stopped'));
    await stopped();
    await listen();
    expect(button('Stop preview')).toBeEnabled();
    await press('Edit note');
    await press('Cancel edit');
    await stopped();
    await listen();
    expect(button('Stop preview')).toBeEnabled();
    jest.mocked(audio.silence).mockClear();
    await press('Discard import');
    expect(audio.silence).toHaveBeenCalled();
    await stopped();
    await act(() => { alert.mock.calls.at(-1)![2]![1].onPress!(); });
    expect(button('MIDI file')).toBeVisible();
    expect(source.close).toHaveBeenCalledTimes(1);
    jest.mocked(pickDocument).mockResolvedValueOnce(picked('other.mid'));
    await press('MIDI file');
    await listen();
    expect(screen.getByTestId('practice-stage')).toBeVisible();
    jest.mocked(audio.silence).mockClear();
    await ui.unmount();
    expect(audio.silence).toHaveBeenCalled();
    expect(studio.saveSong).not.toHaveBeenCalled();
    expect(audio.onInput).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

test('duplicate MIDI is an explicit save error; a rejected file closes before review', async () => {
  const bad = picked('invalid.mid', midi.slice(0, 8));
  jest.mocked(pickDocument).mockResolvedValueOnce(bad).mockResolvedValueOnce(picked('copy.mid'));
  jest.mocked(studio.saveSong).mockRejectedValueOnce(new DuplicateMidiError());
  await render(<ImportCenter />);
  await press('MIDI file');
  expect(bad.close).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Review import')).toBeNull();
  await press('MIDI file');
  await press('Save to library');
  expect(screen.getByText(/already in My Library/)).toBeVisible();
  expect(studio.saveSong).toHaveBeenCalledWith(expect.objectContaining({ sourceType: 'midi' }), [], midi);
  expect(router.replace).not.toHaveBeenCalled();
});

test('an inexact MusicXML rhythm stays editable without saving or substituting a rounded note', async () => {
  jest.mocked(pickDocument).mockResolvedValueOnce(picked('score.xml', page.bytes));
  await render(<ImportCenter />);
  await press('MusicXML score');
  expect(screen.getByText(/creates MIDI on this device/)).toBeVisible();
  await fireEvent.changeText(screen.getByLabelText('Title'), 'My correction');
  const changeLength = async (value: string) => {
    await press('Edit note');
    await fireEvent.changeText(screen.getByLabelText('Duration in beats'), value);
    await press('Apply correction');
  };
  await changeLength('0.00001');
  await press('Save to library');
  expect(screen.getByText(/no exact MIDI tick position/)).toBeVisible();
  expect(screen.getByLabelText('Title').props.value).toBe('My correction');
  expect(screen.getByText(/0.00001 beats/)).toBeVisible();
  expect(studio.saveSong).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
  await changeLength('0.5');
  await press('Save to library');
  const [song, , original] = jest.mocked(studio.saveSong).mock.calls[0];
  expect(original).toBeUndefined();
  expect(song.sourceType).toBe('musicxml');
  expect(song.metadata.provenance?.format).toBe('musicxml');
  expect(song.tracks[0].notes[0]).toMatchObject({ durationBeats: 0.5, startTick: 0, endTick: song.metadata.midi!.ticksPerQuarterNote / 2 });
});

test('pairing a local MusicXML export never contacts a host, and editing invalidates review consent', async () => {
  const pdf = picked('printed.pdf');
  const xml = picked('export.mxl', page.bytes);
  jest.mocked(pickDocument).mockResolvedValueOnce(pdf).mockResolvedValueOnce(xml);
  await render(<ImportCenter />);
  await press('PDF sheet music');
  await press('Increase Page');
  await press('Include page 2');
  await press('Decrease Page');
  await press('Remove page 1');
  await press('Pair page exports');
  expect(xml.close).toHaveBeenCalledTimes(1);
  expect(pdf.recognize).not.toHaveBeenCalled();
  expect(pdf.preview).toHaveBeenLastCalledWith(2);
  expect(screen.getByText('Paired desktop exports · page 2')).toBeVisible();
  expect(screen.getByLabelText('Import step 3 of 4: Review')).toBeVisible();
  expect(button('Generate lesson')).toBeDisabled();
  const accept = () => fireEvent.press(screen.getByRole('switch', { name: 'I reviewed the notes and timing' }));
  await accept();
  await press('Edit note');
  await press('Octave down');
  await press('Apply correction');
  expect(button('Generate lesson')).toBeDisabled();
  await accept();
  await press('Generate lesson');
  const [song, edits, original] = jest.mocked(studio.saveSong).mock.calls[0];
  expect(original).toBeUndefined();
  expect(song.metadata.provenance?.format).toBe('pdf');
  expect(song.metadata.midi).toBeDefined();
  expect(song.metadata.recognition).toBe('reviewed');
  expect(edits).toHaveLength(1);
  expect(createLesson(song).events[0].notes[0]).toMatchObject({ sourcePage: 2, midiNote: 54 });
  expect(pdf.close).toHaveBeenCalledTimes(1);
});

test('review finds the weakest measured head, refocuses the print and removes stale grades on edit', async () => {
  const head = (step: string, grade: number, x: number, y: number) => `
    <note><pitch><step>${step}</step><octave>4</octave></pitch><duration>2</duration>
      <notations><other-notation type="single">keyflow-head-v1 ${grade} ${x} ${y} 0.0625 0.0625</other-notation></notations>
    </note>`;
  const exportBytes = new TextEncoder().encode(`<score-partwise><part id="P1"><measure number="1">
    ${head('C', 0.91, 0.0625, 0.125)}${head('G', 0.49, 0.875, 0.875)}
  </measure></part></score-partwise>`);
  const pdf = picked('study.pdf');
  jest.mocked(pickDocument).mockResolvedValueOnce(pdf).mockResolvedValueOnce(picked('page.xml', exportBytes));
  await render(<ImportCenter />);
  await press('PDF sheet music');
  await press('Pair page exports');
  const original = screen.getByRole('imagebutton', { name: 'Original page 1, magnify' });
  await fireEvent(original, 'layout', { nativeEvent: { layout: { width: 300 } } });
  expect(screen.getByTestId('source-notehead')).toHaveStyle({ left: 53.25, top: 147 });
  await fireEvent.press(original, { nativeEvent: { locationX: 160, locationY: 100 } });
  expect(screen.queryByTestId('source-notehead')).toBeNull();
  await press('Show lowest notehead score');
  expect(screen.getByText(/^G4 · /)).toBeTruthy();
  expect(screen.getByText(/Notehead score 0.49 out of 1/)).toBeTruthy();
  expect(screen.getByTestId('source-notehead')).toHaveStyle({ left: 184.5, top: 247 });
  expect(pdf.recognize).not.toHaveBeenCalled();
  await press('Edit note');
  await press('Octave down');
  await press('Apply correction');
  expect(screen.getByText(/Confidence unknown/)).toBeTruthy();
  expect(screen.getByTestId('source-notehead')).toBeTruthy();
  expect(button('Generate lesson')).toBeDisabled();
  await press('Previous note');
  await press('Next unscored note');
  expect(screen.getByText(/^G3 · /)).toBeVisible();
  expect(screen.getByText(/Confidence unknown/)).toBeVisible();
});

test('a strong notehead score never masks a timing discrepancy in another measure', async () => {
  const exportBytes = new TextEncoder().encode(`<score-partwise><part id="P1">
    <measure number="1"><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure>
    <measure number="2"><note><pitch><step>E</step><octave>4</octave></pitch><duration>4.5</duration>
      <notations><other-notation type="single">keyflow-head-v1 0.95 0.4 0.6 0.03 0.02</other-notation></notations>
    </note></measure>
  </part></score-partwise>`);
  jest.mocked(pickDocument).mockResolvedValueOnce(picked('study.pdf')).mockResolvedValueOnce(picked('page.xml', exportBytes));
  await render(<ImportCenter />);
  await press('PDF sheet music');
  await press('Pair page exports');
  expect(screen.queryByText(/At import, this measure/)).toBeNull();
  await press('Next timing warning');
  expect(screen.getByText(/^E4 · /)).toBeTruthy();
  expect(screen.getByText(/Notehead score 0.95/)).toBeTruthy();
  expect(screen.getByText(/4.5 quarter beats. The meter calls for 4/)).toBeTruthy();
  expect(button('Generate lesson')).toBeDisabled();
});

test('remote recognition requires a named HTTPS destination and confirmation; cancelling stops subsequent pages', async () => {
  const pdf = picked('printed.pdf');
  let finish!: (bytes: Uint8Array) => void;
  pdf.recognize.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const confirmation = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.mocked(pickDocument).mockResolvedValueOnce(pdf);
  await render(<ImportCenter />);
  await press('PDF sheet music');
  await press('Select all pages');
  await press('My recognition host');
  const address = screen.getByLabelText('Recognition host');
  const token = 'x'.repeat(32);
  await fireEvent.changeText(screen.getByLabelText('Host token'), token);
  await fireEvent.changeText(address, 'http://worker.example');
  await press('Start recognition');
  expect(confirmation).not.toHaveBeenCalled();
  await fireEvent.changeText(address, 'https://worker.example/');
  await press('Start recognition');
  expect(confirmation.mock.calls[0][1]).toContain('1, 2, 3 to https://worker.example');
  expect(pdf.beginRecognition).not.toHaveBeenCalled();
  expect(pdf.recognize).not.toHaveBeenCalled();
  await act(() => { confirmation.mock.calls[0][2]![1].onPress!(); });
  expect(pdf.recognize).toHaveBeenCalledWith(1, 'https://worker.example', token, 8 * 1024 * 1024);
  expect(screen.getByText('0 of 3 page results received')).toBeVisible();
  expect(screen.getByRole('progressbar', { name: 'page results received' }).props.accessibilityValue.now).toBe(0);
  expect(screen.getByLabelText('Host token').props.value).toBe('');
  pdf.cancel.mockClear();
  await press('Cancel processing');
  expect(pdf.cancel).toHaveBeenCalled();
  await act(() => { finish(page.bytes); });
  expect(pdf.recognize).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Review printed score')).toBeNull();
  expect(studio.saveSong).not.toHaveBeenCalled();
});

test('only completed page results count toward progress, and the reviewed draft names the selected pages', async () => {
  const pdf = picked('printed.pdf');
  let finish!: (value: Uint8Array) => void;
  pdf.recognize.mockResolvedValueOnce(page.bytes).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const confirmation = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.mocked(pickDocument).mockResolvedValueOnce(pdf);
  await render(<ImportCenter />);
  await press('PDF sheet music');
  await press('Increase Page');
  await press('Include page 2');
  await press('My recognition host');
  await fireEvent.changeText(screen.getByLabelText('Host token'), 'x'.repeat(32));
  await fireEvent.changeText(screen.getByLabelText('Recognition host'), 'https://worker.example');
  await press('Start recognition');
  await act(() => { confirmation.mock.calls[0][2]![1].onPress!(); });
  expect(screen.getByText('Recognizing page 2 at https://worker.example')).toBeVisible();
  expect(screen.getByText('1 of 2 page results received')).toBeVisible();
  expect(screen.getByRole('progressbar', { name: 'page results received' }).props.accessibilityValue.now).toBe(50);
  expect(screen.queryByText('Review printed score')).toBeNull();
  await act(() => { finish(page.bytes); });
  expect(screen.getByText('Recognition host results · pages 1, 2')).toBeVisible();
  expect(screen.queryByText(/page results received/)).toBeNull();
  expect(button('Generate lesson')).toBeDisabled();
});
