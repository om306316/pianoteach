/// <reference types="jest" />
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Linking } from 'react-native';
import Collection from '../../app/collection';
import Repertoire from '../../app/repertoire';
import Details from '../../app/song';
import { midi } from '../../tests/music-fixtures';
import { referenceScore } from '../../tests/reference-score';
import { preferencesSchema, type PracticeSession, type SkillMetrics, type Song } from '../contracts';
import { parseMusicFile } from '../music';
import { barLabel, catalogue, findCatalogueSong, loadBundledArrangement, sourceLink, versionMatches } from '../repertoire';
import { studio } from '../runtime';
import { arrangementAvailability } from '../runtime/repertoire';
import { localVersion, RecommendationCard, SongCard, useContinueLearning, useRecommendations } from './repertoire';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true, dismissTo: jest.fn() },
  useLocalSearchParams: jest.fn(),
  useFocusEffect(effect: () => () => void) {
    jest.requireActual('react').useEffect(effect, [effect]);
  },
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@shopify/react-native-skia', () => jest.requireActual('../../tests/skia'));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('../runtime', () => ({
  useStudio: (select: (state: typeof mockLibrary) => unknown) => select(mockLibrary),
  useDevice: (select: (state: { status: object }) => unknown) => select({ status: {} }),
  studio: { favorite: jest.fn(), openArrangement: jest.fn() },
}));
jest.mock('../runtime/repertoire', () => ({ arrangementAvailability: jest.fn(async () => 'bundled') }));

const mockLibrary = {
  songs: [] as Song[], sessions: [] as PracticeSession[], favorites: [] as string[], recommended: undefined,
  preferences: preferencesSchema.parse({ source: 'midi' }),
};
const button = (name: string) => screen.getByRole('button', { name });

function finished(songId: string): PracticeSession {
  const metrics: SkillMetrics = {
    correct: 20, wrong: 0, missed: 0, extras: 0, wrongOctaves: 0, earlyReleases: 0, accuracy: 100,
    left: { correct: 0, attempts: 0 }, right: { correct: 20, attempts: 20 }, chords: { correct: 0, attempts: 0 },
    timing: { correct: 0, attempts: 0 }, notes: {}, mistakes: [],
  };
  return { id: 'done', songId, updatedAt: 1, elapsedMs: 1, index: 0, measure: 1, progress: 1, completed: true, fullSong: true, metrics };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(arrangementAvailability).mockResolvedValue('bundled');
  mockLibrary.songs = [];
  mockLibrary.sessions = [];
});

test('a copyrighted song is catalogued without a Play button and offers a local import of the learner’s own arrangement', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'river-flows-in-you' });
  await render(<Repertoire />);
  expect(screen.getByText('River Flows in You')).toBeVisible();
  expect(screen.getByText('No KeyFlow arrangement yet')).toBeVisible();
  expect(screen.getByText(/under copyright/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Practice / })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Listen to / })).toBeNull();
  await fireEvent.press(button('Import your arrangement'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/import', params: { for: 'river-flows-in-you' } });
});

test('a public-domain song lists only its real arrangements as a ladder with credits, and the next rung follows progress', async () => {
  const entry = findCatalogueSong('ode-to-joy')!;
  expect(entry.arrangements.length).toBeGreaterThan(2);
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: entry.id });
  mockLibrary.sessions = [finished(entry.arrangements[0].id)];
  await render(<Repertoire />);
  for (const arrangement of entry.arrangements) {
    expect(await screen.findByRole('button', { name: `Practice ${arrangement.title}` })).toBeEnabled();
  }
  expect(screen.getAllByRole('button', { name: /^Practice / })).toHaveLength(entry.arrangements.length);
  expect(screen.getAllByText(/derived from the public-domain Mutopia Project file 528/).length).toBeGreaterThan(0);
  expect(screen.getAllByRole('link', { name: 'Mutopia Project piece 528' }).length)
    .toBe(entry.arrangements.filter(arrangement => sourceLink(arrangement)?.label === 'Mutopia Project piece 528').length);
  await fireEvent.press(button(`Start ${entry.arrangements[1].title}`));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/song', params: { id: entry.arrangements[1].id } });
  await fireEvent.press(button(`Listen to ${entry.arrangements[0].title}`));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/practice', params: { mode: 'demo', id: entry.arrangements[0].id } });
});

test.each(catalogue.songs.flatMap(entry => entry.arrangements).filter(item =>
  item.id === 'duff-montreal-bazaar-waltz--keyflow-transcription' || item.id === 'sakura-sakura--keyflow-1888-melody-rh'))(
  'the song card, learning path and setup all identify the playing configuration: $id', async item => {
    const entry = findCatalogueSong(item.songId)!;
    const label = item.handMode === 'right_hand' ? 'Right hand' : 'Both hands';
    const card = await render(<SongCard song={entry} />);
    expect(screen.getByRole('button', { name: new RegExp(label) })).toBeVisible();
    await card.unmount();
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: entry.id });
    const page = await render(<Repertoire />);
    expect(screen.getByText(new RegExp(`LEVEL ${item.level} .*${label.toUpperCase()}`))).toBeVisible();
    expect(screen.getByText(/No tempo marked.*120 BPM by default/)).toBeVisible();
    await page.unmount();
    mockLibrary.songs = [loadBundledArrangement(item.id)];
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: item.id });
    await render(<Details />);
    expect(screen.getByText(/No tempo marked.*120 BPM by default/)).toBeVisible();
    if (item.handMode === 'right_hand') {
      expect(screen.getByText('Level 3 · Beginner · Right hand')).toBeVisible();
      expect(screen.queryByText(/two hands/i)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Left' })).toBeNull();
    }
    await fireEvent.press(button('Start practice'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/practice', params: { id: item.id, mode: 'wait', hand: 'both' } });
  },
);

test('a remote-only arrangement offers an explicit Download, not Start, Practice or Listen', async () => {
  const entry = findCatalogueSong('ode-to-joy')!;
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: entry.id });
  jest.mocked(arrangementAvailability).mockResolvedValue('download');
  await render(<Repertoire />);
  expect(await screen.findAllByRole('button', { name: /^Download / })).toHaveLength(entry.arrangements.length);
  expect(screen.queryByRole('button', { name: /^Start / })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Practice / })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Listen to / })).toBeNull();
  expect(studio.openArrangement).not.toHaveBeenCalled();
  jest.mocked(studio.openArrangement).mockRejectedValueOnce(new Error('Download refused'));
  await fireEvent.press(button(`Download ${entry.arrangements[0].title}`));
  expect(studio.openArrangement).toHaveBeenCalledWith(entry.arrangements[0].id, { download: true });
  expect(await screen.findByText('Download refused')).toBeVisible();
});

test.each(['unavailable', 'corrupt', 'error'] as const)('a %s score never offers Download or play actions', async state => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'ode-to-joy' });
  if (state === 'error') jest.mocked(arrangementAvailability).mockRejectedValue(new Error('Storage offline'));
  else jest.mocked(arrangementAvailability).mockResolvedValue(state);
  await render(<Repertoire />);
  const message = state === 'error' ? /Storage offline/ : state === 'corrupt' ? /does not match the catalogue/ : /no content server/;
  expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
  expect(screen.queryAllByRole('button', { name: /^(Start|Practice|Listen to|Download) / })).toHaveLength(0);
});

test('unknown and partial local inventories never offer the absent first step', async () => {
  const entry = findCatalogueSong('pachelbel-canon-in-d')!;
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: entry.id });
  let resolve!: (value: 'download') => void;
  const pending = new Promise<'download'>(done => { resolve = done; });
  jest.mocked(arrangementAvailability).mockImplementation(async id =>
    id === entry.arrangements[0].id ? pending : id === entry.arrangements[1].id ? 'cached' : 'unavailable');
  await render(<Repertoire />);
  expect(screen.getAllByText(/Checking this device/).length).toBeGreaterThan(0);
  expect(screen.queryAllByRole('button', { name: /^(Start|Practice|Listen to) / })).toHaveLength(0);
  await act(() => resolve('download'));
  expect(await screen.findByText(new RegExp(`1 of ${entry.arrangements.length} ready`))).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Start / })).toBeNull();
  expect(screen.getAllByRole('button', { name: /^Practice / })).toHaveLength(1);
  expect(button(`Practice ${entry.arrangements[1].title}`)).toBeEnabled();
});

test('Canon Start, Continue, recommendations and the next button all follow the same parent edition', async () => {
  const entry = findCatalogueSong('pachelbel-canon-in-d')!;
  const [right, left, combined] = entry.arrangements;
  mockLibrary.sessions = [finished(right.id), finished(left.id)];
  mockLibrary.songs = [loadBundledArrangement(left.id)];
  const hooks = await renderHook(() => ({ continuing: useContinueLearning(), picks: useRecommendations(300) }));
  expect(hooks.result.current.continuing.reasons.get(entry.id)).toContain(`Next step: ${combined.title}`);
  expect(hooks.result.current.picks.find(pick => pick.songId === entry.id)?.arrangementId).toBe(left.derivedFrom?.arrangementId);
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: entry.id });
  const page = await render(<Repertoire />);
  await fireEvent.press(button(`Start ${combined.title}`));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/song', params: { id: combined.id } });
  await page.unmount();
  await hooks.unmount();
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: left.id });
  const details = await render(<Details />);
  expect(await screen.findByRole('button', { name: `Next step: ${combined.title}` })).toBeEnabled();
  await details.unmount();
  jest.mocked(arrangementAvailability).mockImplementation(async id => id === combined.id ? 'download' : 'bundled');
  await render(<Details />);
  expect(screen.queryByRole('button', { name: /^Next step:/ })).toBeNull();
  expect(studio.openArrangement).not.toHaveBeenCalled();
});

test('the published edition scope and pickup count are visible before practice', async () => {
  const pickups = catalogue.songs.flatMap(song => song.arrangements).filter(item => item.pickupBeats > 0);
  const item = pickups.find(entry => entry.scope && entry.measureCount === 28) ?? pickups[0];
  mockLibrary.songs = [loadBundledArrangement(item.id)];
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: item.id });
  await render(<Details />);
  if (item.scope) expect(screen.getByText(item.scope)).toBeVisible();
  expect(screen.getByText(`${barLabel(item)}. The pickup is the first practice measure.`)).toBeVisible();
  expect(screen.getByText(new RegExp(`^${item.measureCount + 1} measures ·`))).toBeVisible();
});

test('a failed source link shows a copyable address instead of an unhandled rejection', async () => {
  const entry = findCatalogueSong('ode-to-joy')!;
  const source = sourceLink(entry.arrangements[0])!;
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: entry.id });
  jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no handler'));
  await render(<Repertoire />);
  await fireEvent.press(screen.getAllByRole('link', { name: source.label })[0]);
  expect(await screen.findByText(`Could not open a browser. The address is ${source.url}`)).toBeVisible();
});

test('linked imports use the actual marked hand in the library, recommendations and setup, not stale metadata', async () => {
  const own = referenceScore();
  own.metadata.recognition = 'reviewed';
  own.metadata.provenance = {
    origin: 'user_import', catalogueSongId: 'river-flows-in-you', format: 'midi', rights: 'own_arrangement', level: 3, handMode: 'both_hands',
    commercialUse: 'no', redistribution: 'no', modification: 'yes', personalUseAttested: true, verification: 'user_attested', recordedAt: 1,
  };
  mockLibrary.songs = [own];
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'river-flows-in-you' });
  const page = await render(<Repertoire />);
  expect(screen.getByText('Your arrangements')).toBeVisible();
  expect(screen.getByText(own.title)).toBeVisible();
  expect(screen.getByText(/Your import .*Level 3 · Beginner · Right hand/)).toBeVisible();
  expect(screen.getByText('Playable from your imports')).toBeVisible();
  expect(button('Import another arrangement')).toBeEnabled();
  await page.unmount();
  const picks = await renderHook(() => useRecommendations(300));
  const pick = picks.result.current.find(result => result.arrangementId === own.id)!;
  const card = await render(<RecommendationCard item={pick} />);
  expect(screen.getByText('Your import · Level 3 · Beginner · Right hand')).toBeVisible();
  await card.unmount();
  await picks.unmount();
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: own.id });
  await render(<Details />);
  expect(button('Right')).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Left' })).toBeNull();
  expect(versionMatches(localVersion(own), { level: 3, hand: 'one' })).toBe(true);
  const unmarked = { ...own, tracks: own.tracks.map(track => ({ ...track, hand: undefined })) };
  expect(versionMatches(localVersion(unmarked), { hand: 'one' })).toBe(false);
});

test('partially assigned MIDI keeps marked practice splits without promising a one- or two-hand arrangement', () => {
  const imported = parseMusicFile({ id: 'partial', name: 'study.mid', bytes: midi });
  const notes = imported.tracks[0].notes;
  notes[0].hand = 'right';
  const oneSplit = localVersion(imported);
  expect(versionMatches(oneSplit, { hand: 'right' })).toBe(true);
  expect(versionMatches(oneSplit, { hand: 'one' })).toBe(false);
  notes[1].hand = 'left';
  const twoSplits = localVersion(imported);
  expect(versionMatches(twoSplits, { hand: 'left' })).toBe(true);
  expect(versionMatches(twoSplits, { hand: 'both' })).toBe(false);
  imported.tracks[0].hand = 'right';
  expect(versionMatches(localVersion(imported), { hand: 'both' })).toBe(true);
});

test('the Bollywood collection is browsable by section and never claims playable arrangements it does not have', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'bollywood' });
  await render(<Collection />);
  expect(screen.getByText('Bollywood Piano')).toBeVisible();
  expect(screen.getByText(/^\d+ songs · Import to play$/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Playable now' })).toBeNull();
  const cards = screen.getAllByRole('button', { name: /\. (Import to play|Your import)$/ });
  expect(cards.length).toBeGreaterThan(0);
  expect(screen.queryAllByRole('button', { name: /\d+ arrangements?$/ })).toHaveLength(0);
  const section = catalogue.bollywoodSections.find(item =>
    catalogue.songs.some(song => song.bollywoodSections.includes(item.id)))!;
  await fireEvent.press(button(section.label));
  const inSection = catalogue.songs.filter(song => song.category === 'bollywood' && song.bollywoodSections.includes(section.id));
  expect(screen.getAllByRole('button', { name: /\. (Import to play|Your import)$/ }).length)
    .toBe(Math.min(inSection.length, cards.length));
});
