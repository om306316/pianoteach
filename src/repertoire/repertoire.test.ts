import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { key } from '../../tests/reference-score';
import { preferencesSchema, songSchema, type PracticeSession, type SkillMetrics, type Song, type SongNote } from '../contracts';
import { createLesson } from '../engine';
import { compile, sustainedReleases, tempoMap } from '../engine/timeline';
import { provenanceOf, rightsDraft } from '../import/provenance';
import { parseMusicFile } from '../music';
import { fitRange, pianoGeometry } from '../visuals/piano';
import {
  arrangementSong, barLabel, bundledScore, fileName, handOptions, isBundled, loadBundledArrangement, partName, practiceHands, rangeLabel,
} from './arrangements';
import { decodeBase64, sha256Hex } from './bytes';
import {
  catalogue, catalogueRecordIds, findArrangement, findCatalogueSong, isPlayable, levelAndHands, levelLabel, licence, linkedSongId, parseCatalogue,
  searchCatalogue, sourceLink, suggestCatalogueSong, tempoNote, type CatalogueArrangement,
} from './catalogue';
import { importCandidate, recommendRepertoire, skillProfile } from './recommend';
import { ladderState } from './progress';
import { transposedPracticeCopy } from './transpose';
import { arrangementVersion, durationBand, filterCatalogue, tempoBand, versionMatches, type Version } from './filters';
import { fileableShelves, filedIn, filedShelves, privateShelvesFor, suggestedFiling, withFiledShelves } from './filing';
import { collections, findShelf, homeShelves, libraryShelves, newlyAdded, shelfSongs } from './shelves';
import { cacheKey, createScoreStore, matchesRecord, remoteUrl, type ScoreCache } from './store';

const raw = JSON.parse(readFileSync(join(__dirname, '../../content/catalogue.json'), 'utf8'));
const arrangements = catalogue.songs.flatMap(song => song.arrangements.map(arrangement => ({ song, arrangement })));
const notesOf = (song: Song) => song.tracks.flatMap(track => track.notes)
  .map(note => `${note.midiNote}@${note.startBeat}+${note.durationBeats}`).sort();

test('the catalogue offers only rights-verified arrangements, and metadata-only songs never gain a play target', () => {
  const verified = (raw.songs as { arrangements: { contentStatus: string; rightsStatus: string }[] }[])
    .flatMap(song => song.arrangements)
    .filter(item => item.contentStatus === 'available' && ['public_domain', 'licensed', 'original'].includes(item.rightsStatus));
  assert.ok(arrangements.length >= 100);
  assert.equal(arrangements.length, verified.length);
  for (const { song, arrangement } of arrangements) {
    assert.ok(isPlayable(arrangement), arrangement.id);
    assert.ok(['public_domain', 'licensed', 'original'].includes(arrangement.rightsStatus));
    assert.notEqual(song.copyright.status, 'copyrighted', `${song.title} is copyrighted but has a bundled arrangement`);
    assert.ok(arrangement.attribution.trim(), arrangement.id);
    assert.ok(licence(arrangement).name);
  }
  for (const song of catalogue.songs) {
    if (song.contentStatus === 'user_import_required') assert.equal(song.arrangements.length, 0, song.id);
  }
  const ids = catalogueRecordIds();
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every(id => !id.startsWith('keyflow-') && !id.startsWith('drill:') && !id.startsWith('import:')));
});

test('parsing drops unverified or research-only arrangements and rejects ids the app owns', () => {
  const copy = structuredClone(raw);
  const song = copy.songs.find((item: { arrangements: unknown[] }) => item.arrangements.length > 1);
  song.arrangements[0].rightsStatus = 'research_only';
  song.arrangements[1].contentStatus = 'user_import_required';
  const parsed = parseCatalogue(copy).songs.find(item => item.id === song.id)!;
  assert.equal(parsed.arrangements.length, song.arrangements.length - 2);
  const reserved = structuredClone(raw);
  reserved.songs[0].id = 'keyflow-lesson-1';
  assert.throws(() => parseCatalogue(reserved), /Reserved KeyFlow identifier/);
});

test('a licence code or parent record outside the approved contract never reaches a Play path', () => {
  type Raw = { id: string; contentStatus: string; copyright: { status: string }; arrangements: { rightsStatus: string; license: string | null }[] };
  const kept = (edit: (song: Raw) => void) => {
    const copy = structuredClone(raw);
    const song = (copy.songs as Raw[]).find(item => item.arrangements.length && item.arrangements[0].rightsStatus === 'licensed')!;
    edit(song);
    return parseCatalogue(copy).songs.find(item => item.id === song.id)!.arrangements.length;
  };
  const all = kept(() => undefined);
  assert.ok(all > 0);
  for (const license of [null, 'CC-BY-NC-4.0', 'CC-BY-ND-4.0', 'CC-BY-NC-SA-3.0', 'CC-BY-9.9', 'CC-BY-SA-0.0', 'LicenseRef-Unknown', 'All rights reserved']) {
    assert.equal(kept(song => { song.arrangements[0].license = license; }), all - 1, `licensed ${license}`);
  }
  assert.equal(kept(song => { song.arrangements[0].license = 'CC-BY-4.0'; }), all);
  assert.equal(kept(song => { song.arrangements[0].rightsStatus = 'public_domain'; song.arrangements[0].license = 'CC-BY-SA-3.0'; }), all - 1);
  assert.equal(kept(song => { song.arrangements[0].rightsStatus = 'public_domain'; song.arrangements[0].license = 'CC0-1.0'; }), all);
  assert.equal(kept(song => { song.arrangements[0].rightsStatus = 'original'; song.arrangements[0].license = 'CC-BY-NC-4.0'; }), all - 1);
  // A contradictory parent hides every arrangement.
  assert.equal(kept(song => { song.contentStatus = 'user_import_required'; }), 0);
  assert.equal(kept(song => { song.copyright.status = 'unverified'; }), 0);
  assert.equal(kept(song => { song.copyright.status = 'copyrighted'; }), 0);
  assert.equal(kept(song => { song.copyright.status = 'pending'; }), 0);
  // Legitimate KeyFlow originals carry no licence and stay playable.
  const originals = arrangements.filter(({ arrangement }) => arrangement.rightsStatus === 'original');
  assert.ok(originals.length > 0 && originals.every(({ arrangement }) => arrangement.license === undefined));
  assert.equal(arrangements.length, (raw.songs as Raw[]).flatMap(song => song.arrangements).length, 'every approved record is kept');
});

test('additive transcription arrangements with Commons provenance are accepted and credited', () => {
  const copy = structuredClone(raw);
  const song = copy.songs.find((item: { arrangements: unknown[] }) => item.arrangements.length);
  Object.assign(song.arrangements[0], {
    kind: 'transcription', rightsStatus: 'public_domain', license: 'CC0-1.0', licenseName: null, licenseUrl: null, sourceUrl: null,
    derivedFrom: { commonsFile: 'File:Alouette.mid', sourceFile: 'content/sources/raw/alouette.mid', sourceSha256: '0'.repeat(64), pageRevisionId: 123 },
  });
  const parsed = parseCatalogue(copy).songs.find(item => item.id === song.id)!;
  const arrangement = parsed.arrangements.find(item => item.id === song.arrangements[0].id)!;
  assert.equal(licence(arrangement).name, 'CC0 1.0 public domain dedication');
  assert.deepEqual(sourceLink(arrangement), { label: 'Wikimedia Commons: Alouette.mid', url: 'https://commons.wikimedia.org/wiki/File:Alouette.mid' });
  const direct = { ...arrangement, sourceUrl: 'https://example.org/scores/alouette.mxl' };
  assert.deepEqual(sourceLink(direct), { label: 'example.org: alouette.mxl', url: 'https://example.org/scores/alouette.mxl' });
  assert.deepEqual(sourceLink({ ...direct, derivedFrom: undefined }), sourceLink(direct));
  assert.deepEqual(sourceLink({ ...arrangement, sourceUrl: 'http://example.org/a.mid' }), sourceLink(arrangement));
  // Every catalogue arrangement links its own HTTPS origin under a readable name.
  for (const { arrangement: item } of arrangements) {
    const link = sourceLink(item);
    assert.ok(link && link.url === item.sourceUrl && !link.label.startsWith('https://'), item.id);
  }
  assert.equal(sourceLink(findArrangement('alouette--commons-cc0-melody-rh')!.arrangement)?.label, 'Wikimedia Commons: Alouette (Folk Song).pdf');
});

test('each learning path puts one hand before two within a level', () => {
  const rank = { right_hand: 0, left_hand: 1, both_hands: 2 };
  for (const song of catalogue.songs) {
    for (let i = 1; i < song.arrangements.length; i++) {
      const [a, b] = [song.arrangements[i - 1], song.arrangements[i]];
      assert.ok(a.level < b.level || (a.level === b.level && rank[a.handMode] <= rank[b.handMode]), `${a.id} before ${b.id}`);
    }
  }
  const canon = catalogue.songs.find(song => song.id === 'pachelbel-canon-in-d');
  if (canon?.arrangements.some(item => item.id === 'pachelbel-canon-in-d--l2-melody-right-hand')) {
    assert.deepEqual(canon.arrangements.slice(0, 3).map(item => [item.level, item.handMode]),
      [[2, 'right_hand'], [2, 'left_hand'], [3, 'both_hands']]);
  }
});

test('wide scores keep every written pitch and fit on screen without transposition', () => {
  const wide = arrangements.filter(({ arrangement: { noteRange } }) => noteRange.min < 36 || noteRange.max > 96);
  assert.ok(wide.length > 0);
  for (const { arrangement } of wide) {
    const song = loadBundledArrangement(arrangement.id);
    const pitches = song.tracks.flatMap(track => track.notes.map(note => note.midiNote));
    assert.deepEqual([Math.min(...pitches), Math.max(...pitches)], [arrangement.noteRange.min, arrangement.noteRange.max], arrangement.id);
    assert.match(rangeLabel(arrangement.noteRange), /wider than 61 keys$/);
    const notes = compile(song, { hand: 'both' }).events.flatMap(event => event.notes);
    for (const touch of [false, true]) {
      const geometry = pianoGeometry(fitRange(notes, 1280, touch), 1280, 200);
      assert.ok(notes.every(note => geometry.byPitch.has(note.midiNote)), `${arrangement.id} hides a key`);
    }
  }
  assert.equal(rangeLabel({ min: 48, max: 84 }), 'C3–C6');
});

test('every bundled arrangement matches its catalogue hash and keeps the file’s exact notes and durations', () => {
  for (const { song, arrangement } of arrangements) {
    assert.ok(isBundled(arrangement.id), arrangement.id);
    const bytes = bundledScore(arrangement.id)!;
    assert.equal(bytes.byteLength, arrangement.scoreFile.bytes, arrangement.id);
    assert.equal(sha256Hex(bytes), arrangement.scoreFile.sha256, arrangement.id);
    assert.equal(sha256Hex(bytes), createHash('sha256').update(bytes).digest('hex'));
    const loaded = loadBundledArrangement(arrangement.id);
    if (arrangement.pickupBeats > 0) {
      assert.equal(barLabel(arrangement), `${arrangement.measureCount} bars + pickup`);
      assert.equal(loaded.totalMeasures, arrangement.measureCount + 1, arrangement.id);
    }
    const file = parseMusicFile({ id: arrangement.id, name: fileName(arrangement), bytes });
    assert.deepEqual(notesOf(loaded), notesOf(file), `${arrangement.id} changed note timing`);
    assert.equal(loaded.metadata.difficulty, arrangement.legacyDifficulty);
    if (arrangement.sourceFormat === 'midi' && arrangement.pickupBeats > 0 && !arrangement.timeSignatureChanges) {
      assert.equal(loaded.totalMeasures, arrangement.measureCount + 1, arrangement.id);
      assert.equal(loaded.measures?.[0].label, '0');
    }
    void song;
  }
});

// One piano key can be struck only once at the same instant. Keep the longer voice for simultaneous unisons.
function strikes(notes: readonly SongNote[]) {
  const durations = new Map<string, number>();
  for (const note of notes) {
    const key = `${note.midiNote}@${note.startBeat}`;
    durations.set(key, Math.max(durations.get(key) ?? 0, note.durationBeats));
  }
  return durations;
}

test('each arrangement compiles for exactly the hands it offers, and unknown hand splits offer both hands only', () => {
  let unknown = 0;
  for (const { arrangement } of arrangements) {
    const song = loadBundledArrangement(arrangement.id);
    const hands = handOptions(arrangement);
    assert.deepEqual(practiceHands(arrangement.id), hands);
    if (arrangement.handsStatus === 'unknown') {
      unknown++;
      assert.deepEqual(hands, ['both']);
      if (arrangement.handMode === 'both_hands') assert.equal(partName(arrangement.id), 'Full score');
    }
    if (arrangement.handMode !== 'both_hands') {
      assert.deepEqual(hands, ['both']);
      assert.equal(partName(arrangement.id), arrangement.handMode === 'right_hand' ? 'Right hand' : 'Left hand');
    }
    const played = (hand: 'left' | 'right' | 'both') => compile(song, { hand }).events.flatMap(event => event.notes);
    const both = played('both');
    const expected = strikes(song.tracks.flatMap(track => track.notes));
    assert.ok(both.length > 0, arrangement.id);
    assert.equal(both.length, expected.size, `${arrangement.id} should merge only simultaneous unisons`);
    assert.deepEqual(strikes(both), expected, `${arrangement.id} lost timing in compile`);
    if (hands.includes('melody')) {
      const melody = compile(song, { hand: 'melody' }).events;
      assert.ok(melody.length && melody.every(event => event.notes.length === 1), `${arrangement.id} melody`);
    }
    if (hands.includes('left')) {
      const left = played('left');
      const right = played('right');
      assert.ok(left.length > 0 && right.length > 0, arrangement.id);
      assert.deepEqual(strikes([...left, ...right]), strikes(both), `${arrangement.id} hands do not partition the score`);
    }
  }
  assert.ok(unknown >= 1);
  assert.deepEqual(practiceHands('a-user-import'), ['both', 'right', 'left', 'melody']);
});

test('an arrangement cannot be attached to another song', () => {
  const [first, second] = catalogue.songs.filter(song => song.arrangements.length);
  assert.throws(() => arrangementSong(second, first.arrangements[0], bundledScore(first.arrangements[0].id)!), /different song/);
});

test('an empty track map keeps the hands the score marks on each note', () => {
  const found = arrangements.find(({ arrangement }) => arrangement.sourceFormat === 'musicxml' &&
    loadBundledArrangement(arrangement.id).tracks.some(track => track.notes.some(note => note.hand === 'left')));
  assert.ok(found, 'a two-staff MusicXML arrangement');
  const bytes = bundledScore(found.arrangement.id)!;
  const file = parseMusicFile({ id: found.arrangement.id, name: fileName(found.arrangement), bytes });
  const song = arrangementSong(found.song, { ...found.arrangement, handsStatus: 'explicit', trackHands: {} }, bytes);
  const hands = (value: Song) => value.tracks.flatMap(track => track.notes.map(note => `${note.midiNote}@${note.startBeat}:${note.hand}`)).sort();
  assert.deepEqual(hands(song), hands(file));
  const left = compile(song, { hand: 'left' }).events.flatMap(event => event.notes);
  assert.ok(left.length > 0 && left.every(note => note.hand === 'left'));
});

test('base64 decoding matches Node for every padding length', () => {
  for (const size of [0, 1, 2, 3, 4, 255, 1000]) {
    const bytes = new Uint8Array(size).map((_, i) => (i * 37 + 11) & 255);
    assert.deepEqual(decodeBase64(Buffer.from(bytes).toString('base64')), bytes);
  }
});

function memoryCache(initial: Record<string, Uint8Array> = {}): ScoreCache & { files: Map<string, Uint8Array> } {
  const files = new Map(Object.entries(initial));
  return {
    files,
    async read(key) { return files.get(key) ?? null; },
    async write(key, bytes) { files.set(key, bytes); },
    async remove(key) { files.delete(key); },
    async keys() { return [...files.keys()]; },
  };
}

test('remote arrangements download over HTTPS, verify size and hash, cache for offline use and reject tampering', async () => {
  const { arrangement } = arrangements[0];
  const remote: CatalogueArrangement = { ...arrangement, delivery: 'remote' };
  const bytes = bundledScore(arrangement.id)!;
  const urls: string[] = [];
  const cache = memoryCache();
  let body = bytes;
  const store = createScoreStore({
    bundled: () => bytes, isBundled: () => true, cache, baseUrl: 'https://content.example/keyflow/',
    fetch: async url => { urls.push(url); return { ok: true, status: 200, arrayBuffer: async () => body.slice().buffer }; },
  });
  assert.equal(await store.availability(arrangement), 'bundled');
  assert.equal(await store.availability(remote), 'download');
  await assert.rejects(store.load(remote, { allowDownload: false }), /choose Download/);
  assert.equal(urls.length, 0);
  assert.deepEqual(await store.load(remote), bytes);
  assert.equal(urls[0], `https://content.example/keyflow/${arrangement.scoreFile.path}`);
  assert.equal(await store.availability(remote), 'cached');
  assert.deepEqual(await store.load(remote), bytes);
  assert.equal(urls.length, 1, 'cached file is used offline');

  cache.files.set(cacheKey(remote), new Uint8Array([1, 2, 3]));
  body = bytes.slice();
  body[body.length - 1] ^= 1;
  await assert.rejects(store.load(remote), /integrity check/);
  assert.equal(cache.files.has(cacheKey(remote)), false, 'corrupt cache entry removed');
  await store.clear();
  assert.equal(await store.availability(remote), 'download');

  assert.equal(remoteUrl('http://insecure.example', arrangement), undefined);
  const offline = createScoreStore({ bundled: () => undefined, isBundled: () => false, cache: memoryCache() });
  assert.equal(await offline.availability(remote), 'unavailable');
  await assert.rejects(offline.load(remote), /no content server/);
});

test('availability only reports files whose bytes were checked, and storage failures are reported, not hidden', async () => {
  const { arrangement } = arrangements[0];
  const remote: CatalogueArrangement = { ...arrangement, delivery: 'remote' };
  const bytes = bundledScore(arrangement.id)!;
  const key = cacheKey(remote);
  const server = { bundled: () => undefined, isBundled: () => false, baseUrl: 'https://content.example/' };

  // Missing although the index listed it (deleted outside the app): needs a download, not "ready".
  const stale = memoryCache({ [key]: bytes });
  const staleStore = createScoreStore({ ...server, cache: stale, fetch: async () => ({ ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) }) });
  stale.read = async () => null;
  assert.equal(await staleStore.availability(remote), 'download');

  // A known catalogue score that is not in the app bundle is fetched from its registered path and cached.
  const urls: string[] = [];
  const unbundled: CatalogueArrangement = { ...arrangement, delivery: undefined };
  const fetching = memoryCache();
  const fetchingStore = createScoreStore({ ...server, cache: fetching,
    fetch: async url => { urls.push(url); return { ok: true, status: 200, arrayBuffer: async () => bytes.slice().buffer }; } });
  assert.equal(await fetchingStore.availability(unbundled), 'download');
  assert.deepEqual(await fetchingStore.load(unbundled), bytes);
  assert.deepEqual(urls, [`https://content.example/${arrangement.scoreFile.path}`]);
  assert.deepEqual([...fetching.files.keys()], [key]);
  assert.equal(await fetchingStore.availability(unbundled), 'cached');
  // Damaged or an older version saved under the same name: removed, never playable.
  const damaged = memoryCache({ [key]: bytes.slice(1) });
  assert.equal(await createScoreStore({ ...server, cache: damaged }).availability(remote), 'corrupt');
  assert.equal(damaged.files.has(key), false);
  // A verified copy is ready offline.
  assert.equal(await createScoreStore({ ...server, cache: memoryCache({ [key]: bytes }) }).availability(remote), 'cached');

  const failing = memoryCache({ [key]: bytes });
  failing.read = async () => { throw new Error('EACCES'); };
  const failingStore = createScoreStore({ ...server, cache: failing });
  await assert.rejects(failingStore.availability(remote), /Could not read the saved copy of this arrangement on this device \(EACCES\)/);
  await assert.rejects(failingStore.load(remote), /Could not read the saved copy/);
  const unlisted = memoryCache();
  unlisted.keys = async () => { throw new Error('EIO'); };
  await assert.rejects(createScoreStore({ ...server, cache: unlisted }).availability(remote), /list the downloaded arrangements on this device \(EIO\)/);
  const full = memoryCache();
  full.write = async () => { throw new Error('ENOSPC'); };
  const fullStore = createScoreStore({ ...server, cache: full, fetch: async () => ({ ok: true, status: 200, arrayBuffer: async () => bytes.slice().buffer }) });
  await assert.rejects(fullStore.load(remote), /save this arrangement for offline use on this device \(ENOSPC\)/);

  // A bundled file that no longer matches its record is refused and stops being offered.
  const altered = bytes.slice();
  altered[0] ^= 1;
  const bundledStore = createScoreStore({ bundled: () => altered, isBundled: () => true, cache: memoryCache() });
  assert.equal(await bundledStore.availability(arrangement), 'corrupt', 'availability checks bundle bytes before showing Practice');
  await assert.rejects(bundledStore.load(arrangement), /does not match its licensing record/);
  assert.equal(await bundledStore.availability(arrangement), 'corrupt');
  assert.ok(matchesRecord(arrangement, bytes));
});

test('erase re-lists the cache and removal failures stay visible and retryable', async () => {
  const remote = { ...arrangements[0].arrangement, delivery: 'remote' as const };
  const key = cacheKey(remote);
  const cache = memoryCache({ [key]: new Uint8Array([1]) });
  const store = createScoreStore({ cache, bundled: () => undefined, isBundled: () => false });
  const remove = cache.remove;
  cache.remove = async () => { throw new Error('EACCES'); };
  await assert.rejects(store.availability(remote), /remove a downloaded arrangement.*EACCES/);
  await assert.rejects(store.availability(remote), /EACCES/);
  await assert.rejects(store.clear(), /EACCES/);
  assert.ok(cache.files.has(key));
  cache.files.set('older-version.mid', new Uint8Array([2]));
  cache.remove = remove;
  await store.clear();
  assert.equal(cache.files.size, 0);
  assert.equal(await store.availability(remote), 'unavailable');
});

test('library and home shelves cover the requested categories with stable ids and real catalogue songs', () => {
  assert.deepEqual(libraryShelves.map(shelf => shelf.id),
    ['anime', 'romantic', 'emotional', 'pop', 'classical', 'cinematic', 'bollywood', 'games', 'beginner', 'advanced']);
  const sizes = Object.fromEntries(libraryShelves.map(shelf => [shelf.id, shelfSongs(shelf)]));
  for (const id of ['anime', 'romantic', 'emotional', 'pop', 'classical', 'cinematic', 'bollywood', 'beginner', 'advanced']) {
    assert.ok(sizes[id].length > 0, id);
  }
  assert.ok(sizes.bollywood.every(song => song.category === 'bollywood'));
  assert.deepEqual(sizes.bollywood.flatMap(song => song.arrangements.map(a => [song.id, a.id])),
    [['tagore-ekla-cholo-re', 'tagore-ekla-cholo-re--melody']]);
  assert.ok(sizes.bollywood.filter(song => song.id !== 'tagore-ekla-cholo-re').every(song => song.contentStatus === 'user_import_required'));
  assert.ok(sizes.advanced.every(song => song.arrangements.some(a => a.level >= 5)));
  const classical = sizes.classical;
  const essentials = shelfSongs(findShelf('classical-essentials')!);
  assert.deepEqual(new Set(classical), new Set([...catalogue.songs.filter(s => s.discoverable && s.category === 'classical'), ...essentials]));
  assert.equal(classical.length, new Set(classical).size);
  for (const id of ['satie-gymnopedie-no-1', 'beethoven-moonlight-sonata-op-27-2', 'debussy-clair-de-lune', 'chopin-nocturne-op-9-no-2']) {
    assert.ok(classical.some(song => song.id === id), id);
  }
  const firstMetadataOnly = classical.findIndex(song => !song.arrangements.length);
  assert.ok(classical.slice(firstMetadataOnly).every(song => !song.arrangements.length), 'playable songs come first');
  assert.deepEqual(homeShelves.map(shelf => shelf.title),
    ['Anime Favourites', 'Romantic Piano', 'Emotional Piano', 'Classical Essentials', 'Cinematic Soundtracks', 'Modern Pop',
      'Bollywood Piano', 'Video Game Music']);
  assert.deepEqual(new Set(homeShelves.flatMap(shelf => privateShelvesFor(shelf.link))), new Set(fileableShelves.map(shelf => shelf.id)));
  for (const item of homeShelves) assert.deepEqual(shelfSongs(findShelf(item.link)!), shelfSongs(item));
  for (const item of collections) {
    const members = shelfSongs(findShelf(item.id)!);
    assert.ok(members.length > 0 && members.every(song => song.collections.includes(item.id)));
  }
  const combined = shelfSongs(findShelf('anime-and-game-music')!);
  assert.ok(combined.some(song => sizes.anime.includes(song)) && combined.some(song => sizes.games.includes(song)));
  assert.ok(![...combined, ...sizes.anime].some(song => song.category === 'traditional_folk'));
  const fresh = newlyAdded();
  assert.deepEqual(shelfSongs(findShelf('recently-added')!), fresh.songs);
  assert.equal(fresh.version, catalogue.catalogueVersion);
  assert.ok(fresh.songs.length > 0 && fresh.songs.every(song => song.arrangements.length));
});

test('search and import suggestions use titles, people and curated hints without inventing matches', () => {
  assert.ok(searchCatalogue('yiruma').some(song => song.id === 'river-flows-in-you'));
  assert.ok(searchCatalogue('pachelbel').some(song => song.title === 'Canon in D'));
  assert.deepEqual(searchCatalogue('   '), []);
  const context = { onDevice: () => true };
  const waltzes = filterCatalogue({ text: 'Waltz in A Minor - Chopin' }, context);
  assert.equal(waltzes[0].id, 'chopin-waltz-in-a-minor');
  assert.equal(waltzes[0].arrangements.length, 0);
  assert.ok(waltzes.some(song => song.id === 'chopin-waltz-in-b-minor-op-69-no-2' && song.arrangements.length));
  assert.equal(filterCatalogue({ text: 'Chopin waltz A minor' }, context)[0].id, 'chopin-waltz-in-a-minor');
  assert.equal(searchCatalogue('Waltz in B Minor - Chopin')[0].id, 'chopin-waltz-in-b-minor-op-69-no-2');
  assert.equal(suggestCatalogueSong('River_Flows_In_You-easy.mid')?.id, 'river-flows-in-you');
  assert.equal(suggestCatalogueSong('study.mid'), undefined);
  const copy = structuredClone(raw) as { songs: { id: string; avoidMatching?: string[] }[] };
  copy.songs.find(song => song.id === 'river-flows-in-you')!.avoidMatching = ['River Flows in You (Remix)'];
  const songs = parseCatalogue(copy).songs;
  assert.equal(suggestCatalogueSong('River_Flows_In_You-easy.mid', songs)?.id, 'river-flows-in-you');
  assert.notEqual(suggestCatalogueSong('River Flows in You (Remix).mid', songs)?.id, 'river-flows-in-you');
});

test('library filters search the whole catalogue, hold for one real version, and never call a download or import playable now', () => {
  const all = () => true;
  const bollywood = filterCatalogue({ shelf: 'bollywood' }, { onDevice: all });
  assert.equal(bollywood.length, shelfSongs(libraryShelves.find(shelf => shelf.id === 'bollywood')!).length);
  assert.ok(bollywood.length > 12, 'matches beyond the first page');
  const needImport = filterCatalogue({ availability: 'import' }, { onDevice: all });
  assert.ok(needImport.length > 0 && needImport.every(song => !song.arrangements.length));
  const now = filterCatalogue({ availability: 'now' }, { onDevice: all });
  assert.equal(now.length + needImport.length, catalogue.songs.filter(song => song.discoverable).length);

  // A remote arrangement that has not been downloaded is neither playable now nor an import target.
  const remote = now[0];
  const offline = (id: string) => !remote.arrangements.some(item => item.id === id);
  assert.ok(!filterCatalogue({ availability: 'now' }, { onDevice: offline }).some(song => song.id === remote.id));
  assert.ok(!filterCatalogue({ availability: 'import' }, { onDevice: offline }).some(song => song.id === remote.id));

  // The learner's own linked import makes a catalogue-only song playable now, and it then needs no import.
  const target = needImport[0];
  const own: Version = { level: 2, difficulty: 'beginner', hands: new Set(['right']), oneHand: true, twoHands: false, durationMs: 50_000, tempo: 70, engraved: false, onDevice: true };
  const imports = (id: string) => id === target.id ? [own] : [];
  assert.ok(filterCatalogue({ availability: 'now', hand: 'right', duration: 'short', tempo: 'slow' }, { onDevice: all, imports })
    .some(song => song.id === target.id));
  assert.ok(!filterCatalogue({ availability: 'import' }, { onDevice: all, imports }).some(song => song.id === target.id));
  for (const { level } of catalogue.levels) {
    const matches = filterCatalogue({ level }, { onDevice: all, imports });
    const expected = catalogue.songs.filter(song => song.discoverable &&
      (song.arrangements.some(item => item.level === level) || (song.id === target.id && level === own.level)));
    assert.deepEqual(new Set(matches.map(song => song.id)), new Set(expected.map(song => song.id)));
  }
  const canon = findCatalogueSong('pachelbel-canon-in-d')!;
  assert.deepEqual(filterCatalogue({ level: 2, hand: 'both' }, { onDevice: all }, [canon]), []);

  // Every criterion holds for one arrangement of each result, and unknown hands never satisfy a one-hand filter.
  const query = { difficulty: 'beginner', hand: 'left', duration: 'medium', engraved: true } as const;
  const strict = filterCatalogue(query, { onDevice: all });
  assert.ok(strict.length > 0);
  for (const song of strict) assert.ok(song.arrangements.some(item => versionMatches(arrangementVersion(item, true), query)), song.id);
  const unknown = arrangements.find(({ arrangement }) => arrangement.handsStatus === 'unknown')!.arrangement;
  assert.equal(versionMatches(arrangementVersion(unknown, true), { hand: 'left' }), false);
  assert.equal(versionMatches(arrangementVersion(unknown, true), { hand: 'one' }), false);
  assert.equal(versionMatches(arrangementVersion(unknown, true), { hand: 'both' }), true);

  assert.ok(filterCatalogue({ text: 'kabira', shelf: 'bollywood', favorites: new Set(['kabira']) }, { onDevice: all }).length === 1);
  assert.deepEqual([durationBand(59_999), durationBand(60_000), durationBand(180_000), durationBand(180_001)], ['short', 'medium', 'medium', 'long']);
  assert.deepEqual([tempoBand(79), tempoBand(80), tempoBand(120), tempoBand(121)], ['slow', 'moderate', 'moderate', 'fast']);
});

const blank = (): SkillMetrics => ({
  correct: 0, wrong: 0, missed: 0, extras: 0, wrongOctaves: 0, earlyReleases: 0, accuracy: 0,
  left: { correct: 0, attempts: 0 }, right: { correct: 0, attempts: 0 }, chords: { correct: 0, attempts: 0 },
  timing: { correct: 0, attempts: 0 }, notes: {}, mistakes: [],
});
let clock = 1;
function run(songId: string, patch: Partial<SkillMetrics>, extra: Partial<PracticeSession> = {}): PracticeSession {
  const metrics = { ...blank(), ...patch };
  return {
    id: `run-${clock}`, songId, updatedAt: clock++, elapsedMs: 60_000, index: 0, measure: 1, progress: 1,
    completed: true, fullSong: true, metrics, ...extra,
  };
}
const preferences = (patch: Record<string, unknown> = {}) => preferencesSchema.parse({ source: 'midi', ...patch });

test('a single-hand arrangement is not a practice split, and its difficulty never implies a second hand', () => {
  const canon = findCatalogueSong('pachelbel-canon-in-d')!;
  const [right, left, combined] = canon.arrangements.map(item => arrangementVersion(item, true));
  assert.ok(versionMatches(right, { hand: 'one' }) && versionMatches(left, { hand: 'one' }));
  assert.ok(!versionMatches(combined, { hand: 'one' }));
  for (const hand of ['left', 'right', 'both'] as const) assert.ok(versionMatches(combined, { hand }));
  assert.equal(levelLabel(3), 'Beginner');
  assert.equal(levelAndHands({ level: 3, handMode: 'right_hand' }), 'Level 3 · Beginner · Right hand');
  assert.equal(levelAndHands({ level: 3, handMode: 'left_hand' }), 'Level 3 · Beginner · Left hand');
  assert.equal(levelAndHands(canon.arrangements[2]), 'Level 3 · Beginner Two Hands');
  assert.equal(levelAndHands({ level: 3 }), 'Level 3 · Beginner · Hands unmarked');
  const unknown = { ...canon.arrangements[0], level: 3, handsStatus: 'unknown' as const };
  assert.equal(levelAndHands(unknown), 'Level 3 · Beginner · Hands unmarked');
  assert.equal(versionMatches(arrangementVersion(unknown, true), { hand: 'one' }), false);
  assert.equal(tempoNote({ ...canon.arrangements[0], sourceTempo: undefined }), undefined);
  assert.equal(tempoNote({ ...canon.arrangements[0], sourceTempo: 120 }), undefined);
  const one = filterCatalogue({ hand: 'one' }, { onDevice: () => true });
  assert.deepEqual(new Set(one.map(song => song.id)), new Set(arrangements
    .filter(({ arrangement: a }) => a.handMode !== 'both_hands' && a.handsStatus !== 'unknown').map(({ song }) => song.id)));
});

test('Japanese folk stays searchable outside anime; a cleared Sakura melody retains its written part and fallback tempo', () => {
  const sakura = findCatalogueSong('sakura-sakura')!;
  for (const text of ['Japanese folk', 'さくらさくら']) assert.ok(searchCatalogue(text).includes(sakura));
  assert.ok(!shelfSongs(findShelf('anime')!).includes(sakura));
  const search = (hand: 'one' | 'right' | 'left' | 'both') => filterCatalogue(
    { text: 'Sakura Sakura', level: 3, hand, availability: 'now' }, { onDevice: () => true });
  if (!sakura.arrangements.length) {
    assert.ok(!search('one').includes(sakura), 'a catalogue-only entry has no playable hand');
    return;
  }
  const arrangement = sakura.arrangements.find(item => item.id === 'sakura-sakura--keyflow-1888-melody-rh')!;
  const song = loadBundledArrangement(arrangement.id);
  assert.ok(search('one').includes(sakura) && search('right').includes(sakura));
  assert.ok(!search('both').includes(sakura) && !search('left').includes(sakura));
  assert.equal(song.metadata.objective, 'Level 3 · Beginner · Right hand');
  assert.equal(partName(song.id), 'Right hand');
  assert.equal(song.tempo, 120);
  assert.match(tempoNote(arrangement)!, /No tempo marked.*120 BPM by default/);
  const notes = compile(song, { hand: 'both' }).events.flatMap(event => event.notes);
  assert.equal(notes.length, 50);
  assert.ok(notes.every(note => note.hand === 'right'));
  const pick = recommendRepertoire({ preferences: preferences(), sessions: [], limit: 300 }).find(item => item.songId === sakura.id)!;
  assert.equal(pick.handMode, 'right_hand');
  assert.match(pick.reasons.join(' '), /Beginner · Right hand/);
  assert.doesNotMatch(pick.reasons.join(' '), /two hands/i);
});

test('practice copies transpose whole scores, never the original, its hand assignments, timing or pedals', () => {
  for (const id of ['bach-aria-bwv-515--score', 'schumann-romanze-op-28-no-2--score',
    'chopin-prelude-op-28-no-7--score', 'pachelbel-canon-in-d--osl-easy-piano', 'schumann-curious-story-op-15-no-2--score']) {
    const source = loadBundledArrangement(id);
    const before = JSON.stringify(source);
    const copy = transposedPracticeCopy(source, -5, 'drill:copy');
    assert.equal(copy.metadata.attribution, source.metadata.attribution);
    assert.equal(copy.metadata.license, source.metadata.license);
    assert.equal(linkedSongId(copy), undefined);
    assert.equal(findArrangement(copy.id), undefined);
    assert.deepEqual(copy.tempoChanges, source.tempoChanges);
    assert.deepEqual(copy.measures, source.measures);
    assert.deepEqual(copy.metadata.midi, source.metadata.midi);
    const targets = (s: Song) => compile(s, {}).events.flatMap(e => e.notes.map(n => ({
      pitch: n.midiNote, hand: n.hand, start: n.startBeat, duration: n.durationBeats, velocity: n.velocity,
      tick: n.startTick, release: n.endTick, original: n.sourceMidiNote,
    })));
    assert.deepEqual(targets(copy), targets(source).map(n => ({ ...n, pitch: n.pitch - 5 })), id);
    assert.equal(compile(copy, {}).endMs, compile(source, {}).endMs, id);
    assert.deepEqual(sustainedReleases(copy, Infinity), sustainedReleases(source, Infinity), id);
    assert.equal(JSON.stringify(source), before, id);
    assert.ok(copy.tracks.every(t => t.notes.every(n => !n.fingering)));
    if (source.sourceType === 'musicxml') {
      assert.ok(copy.tracks.every(t => t.notes.every(n => !n.spelling && !n.accidental)));
      assert.equal(copy.keySignature, undefined);
    }
  }
  const song = loadBundledArrangement('bach-aria-bwv-515--score');
  assert.throws(() => transposedPracticeCopy(song, 0.5, 'drill:a'), /whole number/);
  assert.throws(() => transposedPracticeCopy(song, 0, 'drill:a'), /Choose a shift/);
  assert.throws(() => transposedPracticeCopy(song, 1, song.id), /new practice copy/);
  song.tracks[0].notes[0].midiNote = 127;
  assert.throws(() => transposedPracticeCopy(song, 1, 'drill:a'), /outside MIDI/);
  assert.equal(song.tracks[0].notes[0].midiNote, 127);
});

test('recommendations read the range actually played in Mutopia 78, including sharps and legacy pitch keys', () => {
  const song = loadBundledArrangement('bach-aria-bwv-515--score');
  const lesson = createLesson(song, { mode: 'wait', hand: 'right', countInBeats: 0 });
  const clock = tempoMap(song);
  lesson.start(0);
  for (const note of song.tracks.find(t => t.hand === 'right')!.notes.slice(0, 20)) {
    lesson.input(key(note.midiNote, clock.millisecondsAt(note.startBeat)));
    lesson.input(key(note.midiNote, clock.millisecondsAt(note.startBeat + note.durationBeats), 'note_off'));
  }
  const played = lesson.pause(15_000).metrics;
  assert.equal(played.notes['A#4'].correct, 2);
  const history = [run(song.id, played, { completed: false })];
  assert.deepEqual(skillProfile(preferences(), history).range, { min: 62, max: 70 });
  const hits = { attempts: 3, correct: 3 };
  history.push(run('legacy', { notes: { 60: hits, 72: hits, 128: hits, '-1': hits, '': hits } }));
  assert.deepEqual(skillProfile(preferences(), history).range, { min: 60, max: 72 });
  const picks = recommendRepertoire({ preferences: preferences(), sessions: history, limit: 300 });
  assert.ok(picks.some(pick => pick.reasons.some(reason => reason.includes('notes you already play (C4–C5)'))));
});

test('recommendations explain themselves from practice evidence, never popularity, and respect input limits', () => {
  const start = recommendRepertoire({ preferences: preferences({ experience: 'beginner' }), sessions: [] });
  assert.ok(start.length > 0);
  assert.ok(start.every(item => item.reasons.length > 0 && (item.level ?? 9) <= 3));
  assert.ok(start.every(item => !item.reasons.some(reason => /popular/i.test(reason))));
  assert.equal(new Set(start.map(item => item.songId)).size, start.length, 'one arrangement per song');

  const ladder = catalogue.songs.find(song => song.arrangements.length >= 3 && song.arrangements[0].level < song.arrangements[1].level)!;
  const first = ladder.arrangements[0];
  const climbed = recommendRepertoire({
    preferences: preferences(), limit: 40,
    sessions: [run(first.id, { correct: 30, accuracy: 95, right: { correct: 30, attempts: 31 } })],
  });
  const next = climbed.find(item => item.songId === ladder.id);
  assert.ok(next && next.arrangementId !== first.id);
  assert.match(next.reasons.join(' '), /next step for the same piece/);

  const lefty = catalogue.songs.flatMap(song => song.arrangements).find(a => a.level <= 2)!;
  const struggling = recommendRepertoire({
    preferences: preferences(), limit: 40,
    sessions: [run(lefty.id, { correct: 20, wrong: 10, accuracy: 66, left: { correct: 6, attempts: 15 } }, { completed: false, progress: 0.5 })],
  });
  const coordination = struggling.filter(item => item.reasons.some(reason => /left hand is at 40%/.test(reason)));
  assert.ok(coordination.length > 0);
  for (const item of coordination) {
    const arrangement = findArrangement(item.arrangementId)!.arrangement;
    assert.notEqual(arrangement.handsStatus, 'unknown');
    assert.ok(arrangement.handMode === 'left_hand' || (arrangement.metrics.maxSimultaneousPerHand ?? 2) <= 1);
  }

  const chordal = recommendRepertoire({ preferences: preferences({ assessment: ['chords'] }), sessions: [], limit: 40 });
  assert.ok(chordal.some(item => item.reasons.some(reason => /chord and arpeggio/.test(reason))));

  const mic = recommendRepertoire({ preferences: preferences({ source: 'microphone' }), sessions: [], limit: 100 });
  assert.ok(mic.length > 0);
  for (const item of mic) assert.ok((findArrangement(item.arrangementId)!.arrangement.metrics.maxSimultaneous ?? 2) <= 1);
});

test('a user import only counts toward recommendations with its own recorded provenance', () => {
  const song = loadBundledArrangement(arrangements[0].arrangement.id);
  const imported: Song = {
    ...song, id: 'my-import', title: 'My River Flows arrangement',
    metadata: { ...song.metadata, provenance: {
      origin: 'user_import', catalogueSongId: 'river-flows-in-you', level: 2, format: 'midi', rights: 'purchased_or_licensed',
      commercialUse: 'unknown', redistribution: 'no', modification: 'unknown', personalUseAttested: true,
      verification: 'user_attested', recordedAt: 1,
    } },
  };
  const result = recommendRepertoire({ preferences: preferences({ experience: 'beginner' }), sessions: [], imports: [imported], limit: 300 });
  const mine = result.find(item => item.arrangementId === 'my-import');
  assert.ok(mine && mine.songId === 'river-flows-in-you');
  assert.ok(mine.reasons.includes('Your own imported arrangement'));
  const anonymous = { ...imported, id: 'unlabelled', metadata: { ...imported.metadata, provenance: undefined } };
  assert.equal(recommendRepertoire({ preferences: preferences(), sessions: [], imports: [anonymous], limit: 300 })
    .some(item => item.arrangementId === 'unlabelled'), false);
  assert.equal(skillProfile(preferences(), [run('my-import', { correct: 10, accuracy: 90 })], new Map([['my-import', imported]])).ability, 2);

  // Only an attested, rights-stated, reviewed import links to a catalogue song.
  const linked = (patch: Partial<NonNullable<Song['metadata']['provenance']>>, recognition: Song['metadata']['recognition'] = 'parsed') =>
    linkedSongId({ metadata: { ...imported.metadata, recognition, provenance: { ...imported.metadata.provenance!, ...patch } } });
  assert.equal(linked({}), 'river-flows-in-you');
  assert.equal(linked({ personalUseAttested: false }), undefined);
  assert.equal(linked({ rights: 'unknown' }), undefined);
  assert.equal(linked({ verification: 'unverified' }), undefined);
  assert.equal(linked({}, 'review'), undefined);
  assert.equal(linked({}, 'reviewed'), 'river-flows-in-you');
  assert.equal(linked({ catalogueSongId: 'not-a-song' }), undefined);
  const unattested = { ...imported, id: 'unattested', metadata: { ...imported.metadata, provenance: { ...imported.metadata.provenance!, personalUseAttested: false } } };
  const unverified = { ...imported, id: 'unverified', metadata: {
    ...imported.metadata, provenance: { ...imported.metadata.provenance!, verification: 'unverified' as const },
  } };
  const unreviewed = { ...imported, id: 'old', metadata: { ...imported.metadata, recognition: undefined } };
  assert.equal(linkedSongId(unreviewed), undefined);
  assert.equal(importCandidate(unreviewed), null);
  assert.equal(importCandidate({ ...imported, metadata: { ...imported.metadata, recognition: 'review' } }), null);
  const ineligible = [unattested, unreviewed, unverified];
  assert.equal(recommendRepertoire({ preferences: preferences(), sessions: [], imports: ineligible, limit: 300 })
    .some(item => ineligible.some(song => song.id === item.arrangementId)), false);
  assert.equal(skillProfile(preferences(), [run('unattested', { correct: 10, accuracy: 90 })], new Map([[unattested.id, unattested]])).ability, 0);
});

test('private Library filing keeps known genres, needs no rights, deduplicates linked imports and never follows a practice copy', () => {
  const bytes = bundledScore('bach-aria-bwv-515--score')!;
  const own = parseMusicFile({ id: 'import:aria', name: 'aria.mid', bytes });
  const filed = withFiledShelves(own, ['pop', 'anime', 'pop', 'beginner', 'not-a-shelf']);
  assert.deepEqual(filed.metadata.libraryShelves, ['anime', 'pop']);
  assert.equal(own.metadata.libraryShelves, undefined);
  assert.equal(filed.metadata.provenance, undefined);
  assert.deepEqual(songSchema.parse(filed).metadata.libraryShelves, ['anime', 'pop']);
  assert.equal('libraryShelves' in withFiledShelves(filed, []).metadata, false);
  assert.deepEqual(filedShelves({ metadata: { libraryShelves: ['games', 'gone', 'anime'] } }), ['anime', 'games']);
  assert.deepEqual(privateShelvesFor('classical-essentials'), ['classical']);
  assert.deepEqual(privateShelvesFor('anime-and-game-music'), ['anime', 'games']);
  for (const id of ['beginner', 'advanced', 'recently-added', 'popular-piano-pieces', 'missing']) assert.deepEqual(privateShelvesFor(id), []);
  assert.deepEqual(filedIn([filed], 'anime'), [filed]);
  assert.deepEqual(filedIn([filed], 'anime-and-game-music'), [filed]);
  assert.deepEqual(filedIn([filed], 'romantic'), []);
  assert.deepEqual(filedIn([filed], 'beginner'), []);

  // A linked import already sits on its catalogue song's card wherever that song is shelved.
  const entry = findArrangement('bach-aria-bwv-515--score')!.song;
  const linked = withFiledShelves({ ...own, metadata: { ...own.metadata, provenance: provenanceOf({
    ...rightsDraft(own, entry.id), rights: 'public_domain', personalUseAttested: true,
  }, own, 'midi') } }, ['classical', 'anime']);
  assert.equal(linkedSongId(linked), entry.id);
  assert.deepEqual(filedIn([linked], 'classical'), []);
  const essentials = shelfSongs(findShelf('classical-essentials')!).some(song => song.id === entry.id);
  assert.deepEqual(filedIn([linked], 'classical-essentials'), essentials ? [] : [linked]);
  assert.deepEqual(filedIn([linked], 'anime'), [linked]);

  assert.equal(transposedPracticeCopy(filed, 2, 'drill:filed').metadata.libraryShelves, undefined);
  const river = suggestedFiling({ title: 'Untitled', metadata: { sourceFileName: 'River Flows In You (my copy).mid' } });
  assert.equal(river?.song.id, 'river-flows-in-you');
  assert.deepEqual(river?.shelves, fileableShelves.filter(shelf => shelfSongs(shelf).some(song => song.id === river.song.id)).map(shelf => shelf.id));
  assert.ok(river!.shelves.length > 0);
  assert.equal(suggestedFiling({ title: 'Zqxv study', metadata: {} }), undefined);
});

test('the learning ladder advances only on a passed full-song run, in ladder order', () => {
  const canon = findCatalogueSong('pachelbel-canon-in-d')!;
  const [melody, bass, together] = canon.arrangements;
  assert.deepEqual([melody.handMode, bass.handMode, together.handMode], ['right_hand', 'left_hand', 'both_hands']);
  assert.equal(melody.level, bass.level);
  assert.equal(together.id, melody.derivedFrom?.arrangementId);
  assert.equal(together.id, bass.derivedFrom?.arrangementId);
  assert.equal(together.measureCount, 13);
  // Extra two-hand versions keep the melody, bass and their related 13-bar combined score in that order.
  const more = structuredClone(raw);
  const rawCanon = more.songs.find((song: { id: string }) => song.id === canon.id);
  const template = rawCanon.arrangements.find((item: { id: string }) => item.id === together.id);
  rawCanon.arrangements.unshift({ ...template, id: `${canon.id}--another-edition`, measureCount: 11 }, { ...template, id: `${canon.id}--extra-l4`, level: 4 });
  const order = parseCatalogue(more).songs.find(song => song.id === canon.id)!.arrangements.map(item => item.id);
  assert.deepEqual(order.slice(0, 3), [melody.id, bass.id, together.id]);
  assert.equal(order.length, canon.arrangements.length + 2);
  const pass = (id: string, extra: Partial<PracticeSession> = {}) => run(id, { correct: 40, accuracy: 92 }, extra);

  assert.equal(ladderState(canon, []).next?.id, melody.id);
  const afterMelody = ladderState(canon, [pass(melody.id)]);
  assert.equal(afterMelody.next?.id, bass.id, 'the same-level left hand follows the right-hand melody');
  assert.equal(afterMelody.open, undefined);
  // A section run or a run under 85% keeps the step open instead of advancing.
  const section = ladderState(canon, [pass(melody.id, { fullSong: false })]);
  assert.equal(section.passed.size, 0);
  assert.equal(section.open?.id, melody.id);
  assert.equal(ladderState(canon, [run(melody.id, { correct: 20, accuracy: 70 })]).open?.id, melody.id);
  // A later weaker run does not undo a pass.
  assert.ok(ladderState(canon, [pass(melody.id), run(melody.id, { correct: 5, accuracy: 40 })]).passed.has(melody.id));
  assert.equal(ladderState(canon, [pass(melody.id), pass(bass.id)]).next?.id, together.id);

  const options = { preferences: preferences(), limit: 300 };
  const nextFor = (sessions: PracticeSession[]) => recommendRepertoire({ ...options, sessions }).find(item => item.songId === canon.id);
  const step = nextFor([pass(melody.id)]);
  assert.equal(step?.arrangementId, bass.id);
  const partsPassed = [pass(melody.id), pass(bass.id)];
  assert.equal(nextFor(partsPassed)?.arrangementId, together.id);
  assert.equal(nextFor([pass(melody.id, { fullSong: false })])?.arrangementId, melody.id);
  assert.ok(!recommendRepertoire({ ...options, sessions: partsPassed, available: id => id !== together.id })
    .some(item => item.songId === canon.id), 'do not skip the missing parent to recommend a different version');
  assert.match(step!.reasons.join(' '), /You passed .+ so this is the next step for the same piece/);
  assert.ok(!nextFor([pass(melody.id, { fullSong: false })])?.reasons.some(reason => /next step/.test(reason)));
  // A left-hand part is accompaniment: it is never offered as a melody.
  for (const item of recommendRepertoire({ ...options, sessions: [run(melody.id, { correct: 30, accuracy: 95, right: { correct: 30, attempts: 31 } })] })) {
    const found = findArrangement(item.arrangementId)?.arrangement;
    if (item.reasons.some(reason => /melody/.test(reason))) assert.notEqual(found?.handMode, 'left_hand');
  }
  // Downloads are never recommended.
  assert.ok(recommendRepertoire({ ...options, sessions: [], available: () => false }).every(item => !findArrangement(item.arrangementId)));
});

test('an import is judged hand by hand only when its file states the hands', () => {
  const two = loadBundledArrangement(arrangements.find(({ arrangement }) =>
    arrangement.handMode === 'both_hands' && arrangement.handsStatus !== 'unknown')!.arrangement.id);
  const provenance = { ...{
    origin: 'user_import', format: 'musicxml', rights: 'own_arrangement', commercialUse: 'unknown', redistribution: 'no',
    modification: 'unknown', personalUseAttested: true, verification: 'user_attested', recordedAt: 1,
  } as const };
  // One track holding both staves, hands on each note.
  const notes = [
    { midiNote: 48, startBeat: 0, durationBeats: 1, hand: 'left' as const }, { midiNote: 72, startBeat: 0, durationBeats: 1, hand: 'right' as const },
    { midiNote: 76, startBeat: 0, durationBeats: 1, hand: 'right' as const }, { midiNote: 50, startBeat: 1, durationBeats: 1, hand: 'left' as const },
  ];
  const stated: Song = { ...two, id: 'one-track', tracks: [{ ...two.tracks[0], hand: 'both', notes: notes.map(note => ({ ...two.tracks[0].notes[0], ...note })) }],
    metadata: { ...two.metadata, provenance } };
  const candidate = importCandidate(stated)!;
  const record = (song: Song) => provenanceOf(rightsDraft(song), song, 'musicxml').handMode;
  assert.equal(record(stated), 'both_hands');
  assert.equal(record({ ...stated, tracks: [{ ...stated.tracks[0], hand: 'right' }] }), 'both_hands');
  assert.equal(candidate.handMode, 'both_hands');
  assert.equal(candidate.chordal, true, 'two right-hand notes together');
  assert.equal(candidate.simpleLeft, true, 'one left-hand note at a time');
  const guessed: Song = {
    ...stated, metadata: { ...stated.metadata, provenance: { ...provenance, handMode: 'both_hands' } },
    tracks: [{ ...stated.tracks[0], notes: stated.tracks[0].notes.map(({ hand: _hand, ...note }) => note) }],
  };
  const unsure = importCandidate(guessed)!;
  assert.equal(record(guessed), undefined);
  assert.equal(unsure.handMode, undefined);
  assert.equal(unsure.simpleLeft, false);
});

test('a 100,000-note import preserves its range and chord profile without large argument lists', () => {
  const source = loadBundledArrangement(findCatalogueSong('pachelbel-canon-in-d')!.arrangements[0].id);
  const track = source.tracks.find(t => t.notes.length)!;
  const notes = Array.from({ length: 100_000 }, (_, index) => ({
    ...track.notes[0], id: `n${index}`, startBeat: index < 2 ? 0 : index, midiNote: index === 99_999 ? 94 : 56,
    hand: 'right' as const,
  }));
  const provenance = provenanceOf({ ...rightsDraft(source), rights: 'permission', personalUseAttested: true }, source, 'musicxml');
  const own: Song = { ...source, id: 'long', tracks: [{ ...track, notes }], metadata: { provenance, recognition: 'parsed' } };
  const candidate = importCandidate(own)!;
  assert.deepEqual(candidate.noteRange, { min: 56, max: 94 });
  assert.ok(candidate.polyphonic && candidate.chordal);
  assert.equal(candidate.handMode, 'right_hand');
});
