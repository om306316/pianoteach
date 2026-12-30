/// <reference types="jest" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Dimensions } from 'react-native';
import ImportCenter from '../../app/import';
import { midi, page } from '../../tests/music-fixtures';
import { referenceScore } from '../../tests/reference-score';
import { createLesson } from '../engine';
import { studio } from '../runtime';
import { pickDocument, type PickedDocument } from '../runtime/documents';
import { ScoreReview } from './ScoreReview';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'added-note' }));
jest.mock('expo-router', () => ({
  router: { replace: jest.fn() }, useFocusEffect: jest.requireActual('react').useEffect, useLocalSearchParams: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => ({}));
jest.mock('../runtime/documents', () => ({ pickDocument: jest.fn() }));
jest.mock('../runtime', () => ({
  hardware: { silence: jest.fn(), play: jest.fn() },
  useDevice: () => true,
  studio: { saveSong: jest.fn() },
}));

function picked(name: string, bytes = midi): jest.Mocked<PickedDocument> {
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
  expect(screen.getByText(/Unmarked hands are estimated/)).toBeTruthy();
  expect(button('Beginner')).toBeEnabled();
  expect(screen.queryByText('Beginner Two Hands')).toBeNull();
  expect(button('Save to library')).toBeDisabled();
  expect(screen.getByText(/Choose how you may use this arrangement/)).toBeTruthy();
  await press('Bought or licensed');
  expect(button('Save to library')).toBeDisabled();
  await fireEvent.press(screen.getByRole('switch', { name: 'I may use this arrangement for personal practice' }));
  await press('Easy');
  await fireEvent.changeText(screen.getByLabelText('Arrangement name'), ' Right-hand melody ');
  await press('Save to library');
  const [song] = jest.mocked(studio.saveSong).mock.calls[0];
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
  await press('Beginner');
  await press('Edit note');
  await press('Left');
  await press('Apply correction');
  expect(screen.getByText('Arrangement · Both hands')).toBeVisible();
  expect(button('Beginner Two Hands')).toBeSelected();
  await press('Undo correction');
  expect(button('Beginner')).toBeSelected();
  expect(screen.getByText('Arrangement · Right hand')).toBeVisible();
});

test('a file name suggests its catalogue song, and an unlinked import saves with unknown rights marked unverified', async () => {
  jest.mocked(pickDocument).mockResolvedValueOnce(picked('River Flows In You (my copy).mid'));
  await render(<ImportCenter />);
  await press('MIDI file');
  expect(button('Link to River Flows in You')).toBeEnabled();
  await press('Save to library');
  const [song] = jest.mocked(studio.saveSong).mock.calls[0];
  expect(song.metadata.provenance).toMatchObject({ origin: 'user_import', rights: 'unknown', personalUseAttested: false, verification: 'unverified' });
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
  const [song, edits] = jest.mocked(studio.saveSong).mock.calls[0];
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
