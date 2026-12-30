/// <reference types="jest" />
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { getDocumentAsync } from 'expo-document-picker';
import { Stack } from 'expo-router';
import { renderRouter, testRouter } from 'expo-router/testing-library';
import { AccessibilityInfo, Alert, Linking, StyleSheet } from 'react-native';
import Library from '../../app/(tabs)/library';
import StudentTabs from '../../app/(tabs)/_layout';
import Discover from '../../app/(tabs)/discover';
import Learn from '../../app/(tabs)/learn';
import ImportCenter from '../../app/import';
import Practice from '../../app/practice';
import SongDetails from '../../app/song';
import { audio } from '../../modules/keyflow-audio';
import { scoreBridge } from '../../modules/keyflow-score';
import { key } from '../../tests/reference-score';
import { noteTrack, rollCommands } from '../../tests/skia';
import { createCloud, openRepository } from '../data';
import { openTestRepository } from '../data/testing';
import type { Fetcher } from '../discovery/http';
import { createLesson, curriculum } from '../engine';
import { compile } from '../engine/timeline';
import { analyzeMidi, parseMusicFile } from '../music';
import * as notation from '../music/midiNotation';
import { bundledScore } from '../repertoire/arrangements';
import { studio, useDevice, useStudio } from '../runtime';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
jest.mock('expo/fetch', () => ({ fetch: (...args: Parameters<Fetcher>) => mockWeb(...args) }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
// Picker reads return the Aria. Discover's own cache and favourites files live on a small in-memory disk.
jest.mock('expo-file-system', () => ({
  Paths: { document: 'memory:' },
  Directory: jest.fn(() => ({ exists: true, list: () => [...mockDisk.keys()].map(key => ({ name: key, delete: () => mockDisk.delete(key) })) })),
  File: jest.fn((_: unknown, name?: string) => typeof name === 'string' && /^(?:[0-9a-f]{64}\.mid|favourites\.json|downloads\.json)$/.test(name)
    ? {
      get exists() { return mockDisk.has(name); },
      write: async (value: string | Uint8Array) => { mockDisk.set(name, value); },
      text: async () => mockDisk.get(name) as string,
      bytes: async () => mockDisk.get(name) as Uint8Array,
      delete: () => { mockDisk.delete(name); },
    }
    : { bytes: async () => mockMidi }),
}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('../../tests/skia'));
jest.mock('../../modules/keyflow-audio', () => ({
  audioAvailable: true,
  audio: {
    startScore: jest.fn(jest.requireActual('../../tests/playback-clock').mountedClock),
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
const mockWeb: jest.MockedFunction<Fetcher> = jest.fn();
const mockDisk = new Map<string, string | Uint8Array>();
const db = new DatabaseSync(':memory:');
const ids = curriculum.map(song => song.id);
const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false, animation: 'none' }} />,
  import: ImportCenter, library: Library, song: SongDetails, practice: Practice,
};
const tabs = {
  _layout: routes._layout, '(tabs)/_layout': StudentTabs, '(tabs)/home': () => null, '(tabs)/learn': Learn,
  '(tabs)/library': Library, '(tabs)/discover': Discover, '(tabs)/settings': () => null, '(tabs)/progress': () => null,
  import: ImportCenter, song: SongDetails, practice: Practice,
};
const tab = (name: string) => fireEvent.press(screen.getByRole('tab', { name }));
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

function respond(url: string, status: number, body: string | Uint8Array, type = 'text/html; charset=utf-8') {
  const bytes = typeof body === 'string' ? new Uint8Array(Buffer.from(body)) : body;
  let sent = false;
  return {
    url, status,
    headers: { get: (header: string) => header.toLowerCase() === 'content-type' ? type : null },
    body: { getReader: () => ({
      read: async () => {
        if (sent || !bytes.length) return { done: true as const, value: undefined };
        sent = true;
        return { done: false as const, value: bytes };
      },
      releaseLock() {}, async cancel() {},
    }) },
  };
}

test('Discover searches every provider, downloads and previews the chosen MIDI, then imports it through review', async () => {
  const file = 'https://www.mutopiaproject.org/ftp/BachJS/aria/aria.mid';
  const source = 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=78';
  const listing = '<table class="table-bordered result-table">'
    + ['Aria', 'by J. S. Bach', '', '', 'for Keyboard', '', '', '', 'Mutopia', 'Public Domain'].map(v => `<td>${v}</td>`).join('')
    + `<a href="piece-info.cgi?id=78">Details</a><a href="${file}">MIDI</a></table>`;
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  mockWeb.mockImplementation(async (url, init) => {
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'manual' });
    if (url === file) return respond(url, 200, mockMidi, 'audio/midi');
    if (url.startsWith('https://www.mutopiaproject.org/cgibin/make-table.cgi?searchingfor=aria&')) return respond(url, 200, listing);
    if (url === 'https://midisss.com/api.php?action=search&q=aria') return respond(url, 200, ' []', 'application/json');
    if (url.startsWith('https://archive.org/services/search/v1/scrape?q=')) return respond(url, 200, '{"items":[],"total":0}', 'application/json');
    if (url.startsWith('https://archive.org/advancedsearch.php?q=')) return respond(url, 200, '{"response":{"numFound":0,"docs":[]}}', 'application/json');
    if (url === 'https://animezen.net/midis') return respond(url, 200, '<script type="application/ld+json">{"@type":"CollectionPage","hasPart":[]}</script>');
    if (url.startsWith('https://api.github.com/repos/craftonautJP/')) return respond(url, 200, '{"truncated":false,"tree":[]}', 'application/json');
    if (url === 'https://freemidi.org/search?q=aria') return respond(url, 200, '<a href="download3-4-aria-bach">Aria</a>');
    if (url === 'https://pianovera.com/en/midi/') {
      return respond(url, 200, '<article class="card midi-card" data-k="gymnopedie"><h3><a href="/en/midi/gymnopedie-1/">Gymnopédie No. 1</a></h3>'
        + '<p class="mc-comp">Erik Satie</p><p class="mc-meta"></p><a href="/assets/partitions/gymnopedie-1/gymnopedie-1.mid" download>MIDI</a></article>');
    }
    if (url === 'https://midicollection.com/sitemap.xml') {
      return respond(url, 200, '<sitemapindex><sitemap><loc>https://midicollection.com/sitemap-songs-1.xml</loc></sitemap></sitemapindex>', 'application/xml');
    }
    if (url === 'https://midicollection.com/sitemap-songs-1.xml') {
      return respond(url, 200, '<urlset><url><loc>https://midicollection.com/song/1/secret-base</loc></url></urlset>', 'application/xml');
    }
    if (url.startsWith('https://huggingface.co/datasets/ddPn08/maestro-v3.0.0/raw/')) {
      return respond(url, 200, JSON.stringify({ canonical_composer: { 0: 'Erik Satie' }, canonical_title: { 0: 'Gymnopédie No. 1' },
        year: { 0: 2018 }, duration: { 0: 200 }, midi_filename: { 0: '2018/A.midi' } }), 'application/json');
    }
    if (url.startsWith('https://api.github.com/repos/imsparsh/')) {
      return respond(url, 200, JSON.stringify({ truncated: false, tree: [{ path: 'Erik_Satie/Gymnopedie.mid', type: 'blob', size: 100, sha: 'a'.repeat(40) }] }),
        'application/json');
    }
    return respond(url, 502, '');
  });
  const ui = await renderRouter(tabs, { initialUrl: '/library' });
  expect(screen.queryByText('Search online')).toBeNull();
  await tab('Discover');
  expect(ui.getPathname()).toBe('/discover');
  expect(screen.getByRole('tab', { name: 'Discover' })).toBeSelected();
  expect(screen.getByPlaceholderText('Search songs, anime, movies, artists...')).toBeVisible();
  await press('Try Canon in D');
  const input = screen.getByLabelText('Song, show or composer');
  expect(input).toHaveDisplayValue('Canon in D');
  await fireEvent.changeText(input, 'Aria piano MIDI');
  expect(mockWeb).not.toHaveBeenCalled();
  await press('Search online');
  expect(await screen.findByText('J. S. Bach · Mutopia')).toBeVisible();
  // MIDI Collection's song list and Lakh's GitHub tree wait for each host's request spacing.
  await waitFor(() => expect(screen.getByText('10 of 11 sources responded · 1 source page without a file')).toBeVisible(), { timeout: 5000 });
  expect(mockWeb).toHaveBeenCalledTimes(13);
  expect(screen.getByText('1 MIDI file to download')).toBeVisible();
  expect(screen.getAllByText('Aria')).toHaveLength(1);
  await press('Show 1 source page');
  expect(screen.getAllByText('Aria')).toHaveLength(2);
  await press('Hide source pages');
  expect(screen.getAllByText('Aria')).toHaveLength(1);
  expect(screen.getByText('Wikimedia Commons: The site had a problem (HTTP 502).')).toBeVisible();
  expect(screen.getByText('Keyboard')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
  expect(mockWeb.mock.calls.filter(([url]) => url === file)).toHaveLength(0);
  await tab('Library');
  await fireEvent.changeText(screen.getByLabelText('Search'), 'Aria');
  expect(screen.queryByText('J. S. Bach · Mutopia')).toBeNull();
  await tab('Discover');
  expect(screen.getByLabelText('Song, show or composer')).toHaveDisplayValue('Aria piano MIDI');
  expect(screen.getByText('J. S. Bach · Mutopia')).toBeVisible();
  expect(mockWeb).toHaveBeenCalledTimes(13);
  await press('Source & usage');
  expect(screen.getByText('Direct file · Public Domain')).toBeVisible();
  expect(screen.getByText('Public-domain edition. Keep the Mutopia credit when sharing.')).toBeVisible();
  await press('Open source page');
  expect(open).toHaveBeenCalledWith(source);
  await press('Download');
  expect(await screen.findByText(/^0:27 · \d tracks? · 97 notes · /, {}, { timeout: 4000 })).toBeVisible();
  expect(screen.getByText('Downloaded')).toBeVisible();
  expect(screen.getByText(/^File: aria\.mid$/)).toBeVisible();
  expect(screen.getByText(/^SHA-256 [0-9a-f]{16}…$/)).toBeVisible();
  expect(mockWeb.mock.calls.filter(([url]) => url === file)).toHaveLength(1);
  expect(db.prepare('SELECT original FROM midi_sources').get()).toBeUndefined();
  let clock = 100;
  jest.mocked(audio.nowMs).mockImplementation(() => clock);
  const last = () => jest.mocked(audio.startScore).mock.calls.at(-1)![0];
  await press('Preview');
  expect(screen.getByText('Tracks')).toBeVisible();
  await press('Listen with falling notes');
  await layout();
  expect(screen.getByTestId('tile-runway')).toBeVisible();
  expect(last().notes).toHaveLength(97);
  await press('Stop preview');
  await press('Hide preview');
  await press('Favourite Aria');
  expect(screen.getByRole('button', { name: 'Remove Aria from favourites' })).toBeVisible();
  await press('Import');
  expect(await screen.findByText('MIDI validation report')).toBeVisible();
  expect(mockWeb.mock.calls.filter(([url]) => url === file)).toHaveLength(1);
  expect(screen.getByLabelText('Source link').props.value).toBe(source);
  expect(screen.queryByText('Preview: Right')).toBeNull();
  await press('Right · t2');
  await press('Left · t3');
  await tab('Library');
  expect(screen.getByLabelText('Search')).toHaveDisplayValue('Aria');
  await tab('Discover');
  expect(screen.getByRole('button', { name: 'Left · t3' })).toBeSelected();
  await press('Preview: Right');
  await press('Listen with falling notes');
  await layout();
  expect(screen.getByTestId('tile-runway')).toBeVisible();
  expect(last().notes).toHaveLength(47);
  clock += 180;
  await press('Pause preview');
  await press('Resume preview');
  expect(last().positionMs).toBeCloseTo(180);
  await press('Restart preview');
  expect(last().positionMs).toBe(0);
  await press('Preview: Left');
  await press('Listen with falling notes');
  expect(last().notes).toHaveLength(50);
  await press('Preview: Both hands');
  await press('Decrease Opening tempo');
  await press('Listen with falling notes');
  expect(last().notes).toHaveLength(97);
  expect(last().notes[0].endMs).toBeCloseTo(600);
  const score = last();
  const strip = screen.getByTestId('edge-cues');
  const { height } = StyleSheet.flatten(strip.props.style);
  expect(height).toBeGreaterThan(0);
  const field = screen.getByTestId('practice-stage');
  await fireEvent.layout(field, { width: 720, height: 320 - height });
  const runway = screen.getByTestId('tile-runway');
  clock += 7300;
  await act(() => { jest.advanceTimersByTime(16); });
  await press('Pause preview');
  const lettering = rollCommands(noteTrack(runway)).labels.map(label => label.text).join('');
  for (const pitch of ['D2', 'A#2', 'C5']) expect(lettering).toContain(pitch);
  expect(within(strip).queryByTestId('lower-notes')).toBeNull();
  expect(within(strip).queryByTestId('higher-notes')).toBeNull();
  expect(within(field).queryByTestId('lower-notes')).toBeNull();
  expect(within(field).queryByTestId('higher-notes')).toBeNull();
  expect(strip).toHaveStyle({ height });
  expect(strip).not.toHaveStyle({ position: 'absolute' });
  expect(screen.getByTestId('tile-runway')).toBe(runway);
  expect(last()).toBe(score);
  await press('Discard import');
  await act(() => { alert.mock.calls.at(-1)![2]![1].onPress!(); });
  expect(screen.getByText('Downloaded')).toBeVisible();
  expect(screen.getByText(/^0:27 · \d tracks? · 97 notes · /)).toBeVisible();
  expect(db.prepare('SELECT original FROM midi_sources').get()).toBeUndefined();
  await press('Import');
  await press('Save to library');
  expect(ui.getPathname()).toBe('/song');
  const hash = createHash('sha256').update(mockMidi).digest('hex');
  expect(screen.getByText(`Original MIDI · Mutopia · Public Domain · Source statement, not independently verified`)).toBeVisible();
  expect(screen.getByText(new RegExp(`^Downloaded in KeyFlow .+ · aria\\.mid · SHA-256 ${hash.slice(0, 12)}…$`))).toBeVisible();
  expect(screen.getByText('Public-domain edition. Keep the Mutopia credit when sharing.')).toBeVisible();
  await act(() => studio.reload());
  const saved = (await (await openTestRepository(db, ids)).load()).songs[0];
  expect(saved.metadata.provenance).toMatchObject({
    sourceUrl: source, originalWork: 'Aria', personalUseAttested: false, commercialUse: 'unknown',
    discovery: {
      publisher: 'Mutopia', license: 'Public Domain', verification: 'source_statement', provider: 'mutopia', fileName: 'aria.mid',
      downloadUrl: file, sha256: hash, access: 'public_direct_url',
      restrictions: ['Public-domain edition. Keep the Mutopia credit when sharing.'],
    },
  });
  expect(saved.metadata.provenance?.discovery?.retrievedAt).toEqual(expect.any(Number));
  expect(db.prepare('SELECT original FROM midi_sources').get()!.original).toEqual(mockMidi);
  expect((await (await openTestRepository(db, ids)).load()).recentSearches).toEqual(['Aria piano MIDI']);
  await testRouter.back('/discover');
  expect(screen.getByText('Imported')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
  expect(mockDisk.has(`${hash}.mid`)).toBe(false);
  await press('Open in Library');
  expect(ui.getSearchParams()).toMatchObject({ id: saved.id });
  await testRouter.back('/discover');
  await press('Clear search');
  expect(screen.getByText('Recently Discovered')).toBeVisible();
  expect(screen.getByText('Favourite MIDI')).toBeVisible();
  expect(JSON.parse(mockDisk.get('favourites.json') as string)).toMatchObject([{ id: 'mutopia:78', title: 'Aria', sourcePageUrl: source }]);
  expect(screen.getByRole('button', { name: 'Recent search: Aria piano MIDI' })).toBeVisible();
  await press('Clear history');
  expect(screen.queryByText('Recently Discovered')).toBeNull();
  expect(screen.getByText('Favourite MIDI')).toBeVisible();
  expect(db.prepare('SELECT query FROM recent_searches').get()).toBeUndefined();
  await tab('Library');
  await press('Recently Added');
  expect(screen.getAllByText(saved.title)).toHaveLength(1);
  await press(`Favorite ${saved.title}`);
  await press('Favourites');
  expect(screen.getAllByText(saved.title)).toHaveLength(1);
  await tab('Learn');
  await press('Learn an imported song');
  expect(ui.getPathname()).toBe('/library');
  expect(screen.getByRole('button', { name: 'My Imported Songs' })).toBeSelected();
  await press('Clear');
  await tab('Learn');
  await press('Learn an imported song');
  expect(screen.getByRole('button', { name: 'My Imported Songs' })).toBeSelected();
  await press(`Play ${saved.title}`);
  expect(ui.getSearchParams()).toMatchObject({ id: saved.id, mode: 'demo' });
  jest.mocked(audio.startScore).mockClear();
  await press('Play');
  expect(audio.startScore).toHaveBeenCalledTimes(1);
  expect(last().notes).toHaveLength(97);
  await press('Back');
  await press('Import MIDI');
  await press('MIDI file');
  await press('Save to library');
  expect(await screen.findByText(/already in My Library/)).toBeVisible();
  expect(db.prepare('SELECT count(*) AS n FROM midi_sources').get()?.n).toBe(1);
  expect(useStudio.getState().sessions).toEqual([]);
  expect(createCloud).not.toHaveBeenCalled();
}, 60_000);

test('Discover cancellation stops every provider request and still permits the native picker', async () => {
  mockWeb.mockImplementation((_, init) => new Promise((__, reject) => init.signal.addEventListener('abort', () =>
    reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })));
  const ui = await renderRouter(tabs, { initialUrl: '/import?online=midi' });
  expect(ui.getPathname()).toBe('/discover');
  // Erasing local data before this test removed the earlier test's favourite and Discover files.
  expect(screen.queryByText('Favourite MIDI')).toBeNull();
  expect(mockDisk.size).toBe(0);
  await fireEvent.changeText(screen.getByLabelText('Song, show or composer'), 'Secret Base');
  await press('Search online');
  expect(screen.getByText(/^Searching 11 sources · \d+ responded$/)).toBeVisible();
  const calls = mockWeb.mock.calls.length;
  expect(calls).toBeGreaterThan(1);
  await tab('Library');
  expect(screen.queryByText('Cancel search')).toBeNull();
  await tab('Discover');
  expect(mockWeb).toHaveBeenCalledTimes(calls);
  expect(mockWeb.mock.calls.every(([, init]) => !init.signal.aborted)).toBe(true);
  await press('Cancel search');
  expect(mockWeb.mock.calls.every(([, init]) => init.signal.aborted)).toBe(true);
  expect(screen.getByText('Search cancelled')).toBeVisible();
  expect(screen.queryByText(/had a problem|Couldn’t reach/)).toBeNull();
  await press('Import downloaded MIDI');
  expect(scoreBridge!.stage).toHaveBeenCalledWith(uri, 'midi');
  expect(screen.getByText('MIDI validation report')).toBeVisible();
});

test('Mutopia 78: picker to edited falling notes, private SQLite reopen and Wait practice', async () => {
  const reopened = new DatabaseSync(':memory:');
  try {
    const source = parseMusicFile({ id, name, bytes: mockMidi });
    const treble = source.tracks.find(t => t.id === 't2')!;
    const bass = source.tracks.find(t => t.id === 't3')!;
    const first = treble.notes[0];
    const ui = await renderRouter(tabs, { initialUrl: '/library' });
    await press('Import MIDI');
    expect(ui.getPathname()).toBe('/import');
    expect(screen.queryByText('Search online')).toBeNull();
    await press('MIDI file');
    expect(mockWeb).not.toHaveBeenCalled();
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
    expect(audio.startScore).toHaveBeenCalledTimes(1);
    const [{ notes }] = jest.mocked(audio.startScore).mock.calls[0];
    expect(notes).toHaveLength(treble.notes.length);
    expect(notes[0]).toMatchObject({ midiNote: pitch, velocity: first.velocity, startMs: 0 });
    expect(notes[0].endMs).toBeCloseTo(60_000 * first.durationBeats / tempo);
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
    expect(lesson.millisecondsAt(first.durationBeats)).toBeCloseTo(notes[0].endMs);
    expect(JSON.parse(await repo.backup()).songs[0].corrections).toHaveLength(6);
    expect(audio.onInput).not.toHaveBeenCalled();
    expect(audio.startMicrophone).not.toHaveBeenCalled();
    expect(createCloud).not.toHaveBeenCalled();
    await press('Learn Song');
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
  await press('Learn Song');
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
  await press('Learn Song');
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
  expect(jest.mocked(audio.startScore).mock.calls[0][0].notes.filter(n => !n.startMs).map(n => n.midiNote))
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
  expect(screen.getByText(/^Advanced · /)).toBeVisible();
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
    await press('Learn Song');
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
  jest.mocked(audio.startScore).mockClear();
  await press('Play Song');
  expect(ui.getSearchParams()).toMatchObject({ id, mode: 'demo', hand: 'both' });
  await layout();
  await press('Play');
  expect(input.listenerCount('key')).toBe(0);
  const duration = Math.ceil(packets.at(-1)!.timestampMs);
  const halfway = Math.floor(duration / 2);
  await act(() => { jest.advanceTimersByTime(halfway); });
  expect(screen.getByTestId('tile-runway')).toBeVisible();
  expect(audio.startScore).toHaveBeenCalledTimes(1);
  expect((await repo.load()).sessions).toEqual(scored);
  await act(() => { jest.advanceTimersByTime(duration - halfway + 32); });
  await act(async () => jest.advanceTimersByTimeAsync(6000));
  expect(screen.getByText('Demo complete')).toBeVisible();
  expect(audio.play).not.toHaveBeenCalled();
  const scheduled = jest.mocked(audio.startScore).mock.calls[0][0].notes;
  expect(scheduled.map(n => [n.startTick, n.endTick, n.channel, n.midiNote, n.velocity]).sort())
    .toEqual(voices.map(n => [n.start, n.end, n.channel, n.pitch, n.velocity]).sort());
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
