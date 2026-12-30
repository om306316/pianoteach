import { strict as assert } from 'node:assert';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { test } from 'node:test';
import { resolve } from '@expo/metro/metro-resolver';
import type { getDefaultConfig } from 'expo/metro-config';
import { unzlibSync, zipSync } from 'fflate';
import catalogue from '../../content/catalogue.json';
import manifest from '../../content/licensing-manifest.json';
import scores from '../../content/scores.json';
import { arrangementSong, loadBundledArrangement } from '../../src/repertoire/arrangements';
import { decodeBase64 } from '../../src/repertoire/bytes';
import { parseCatalogue } from '../../src/repertoire/catalogue';
import { createScoreStore, type ScoreCache } from '../../src/repertoire/store';
import { root, sha256 } from './lib/derive';
import { selectExtras, stageContent } from './pack';
import { assertPrivatePaths, buildPrivatePack, cleanTitle, reviewPrivateMidi } from './privatePack';

const xml = 'alouette--commons-cc0-melody-rh';
const midi = 'beethoven-moonlight-sonata-op-27-2--score';
const mxl = 'pachelbel-canon-in-d--noctave-piano';
const aria = 'bach-aria-bwv-515--score';

// Use the project's config and Metro's Android resolver, not a dev server.
function androidInput(pack = '', url = 'https://scores.invalid/keyflow/', personal = '') {
  const load = createRequire(import.meta.url);
  const path = load.resolve('../../metro.config.js');
  const env = process.env;
  try {
    process.env = { ...env, KEYFLOW_CONTENT_PACK: pack, KEYFLOW_PRIVATE_PACK: personal, EXPO_PUBLIC_KEYFLOW_CONTENT_URL: url };
    const { resolver }: ReturnType<typeof getDefaultConfig> = load(path);
    return (specifier: string) => {
      const result = resolve({
        ...resolver, assetExts: new Set(resolver.assetExts), mainFields: resolver.resolverMainFields,
        originModulePath: join(root, 'src', 'repertoire', 'arrangements.ts'),
        allowHaste: false, preferNativePlatform: true, customResolverOptions: {}, dev: false, isESMImport: false,
        getPackage: () => null, getPackageForModule: () => null, resolveAsset: () => null,
        resolveHasteModule: () => null, resolveHastePackage: () => null, unstable_logWarning: assert.fail,
        fileSystemLookup(file) {
          const stat = statSync(file, { throwIfNoEntry: false });
          return stat ? { exists: true, type: stat.isFile() ? 'f' : 'd', realPath: realpathSync(file) } : { exists: false };
        },
      }, specifier, 'android');
      assert.equal(result.type, 'sourceFile');
      return result.filePath;
    };
  } finally {
    delete load.cache[path];
    process.env = env;
  }
}

test('personal pack paths are ignored and untracked, and both default build inputs are empty', () => {
  assertPrivatePaths();
  const input = androidInput();
  assert.deepEqual(JSON.parse(readFileSync(input('../import/private-index.json'), 'utf8')), []);
  assert.deepEqual(JSON.parse(readFileSync(input('../import/private-originals.json'), 'utf8')), {});
});

test('only an explicit private Android build sees the deduplicated files, not the catalogue or public staging', t => {
  const packs = join(root, 'content-packs');
  mkdirSync(packs, { recursive: true });
  const downloads = mkdtempSync(join(packs, 'imports-test-'));
  t.after(() => rmSync(downloads, { recursive: true }));
  const folder = join(downloads, 'tuneonmusic-midi');
  mkdirSync(folder);
  const first = decodeBase64(scores[aria]);
  const second = decodeBase64(scores[midi]);
  writeFileSync(join(folder, 'lesson.mid'), first);
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ songs: [
    { file: 'lesson.mid', title: 'Piano study', category: 'Bach', level: 'beginner', genres: ['classical'] },
  ] }));
  writeFileSync(join(downloads, 'midi.zip'), zipSync({ 'nested/duplicate.mid': first, 'nested/Other.midi': second }));
  writeFileSync(join(downloads, 'same.mid'), second);
  const overrides = join(downloads, 'local.json');
  writeFileSync(overrides, JSON.stringify({ [sha256(second)]: { shelves: ['romantic'], review: true } }));
  const { name, report } = buildPrivatePack(downloads, overrides);
  const directory = join(packs, name);
  t.after(() => rmSync(directory, { recursive: true }));
  assert.equal(report.unique, 2);
  assert.equal(report.duplicates.length, 2);
  assert.equal(report.imported, 2);
  assert.deepEqual(report.shelves, { classical: 1, romantic: 1 });
  assert.deepEqual(report.categories, { classical: 1, instrumental: 1 });
  assert.deepEqual(report.linked, {});
  assert.ok(!readdirSync(directory).includes('public'));
  const input = androidInput('', '', name);
  assert.equal(input('../../content/scores.json'), androidInput()('../../content/scores.json'));
  assert.equal(input('../../content/catalogue.json'), androidInput()('../../content/catalogue.json'));
  const cards = JSON.parse(readFileSync(input('../import/private-index.json'), 'utf8'));
  assert.equal(cards[0].title, 'Other');
  assert.equal(cards[0].metadata.primaryCategory, 'instrumental');
  assert.equal(cards[0].metadata.categorySuggested, true);
  assert.match(cards[0].metadata.warnings.join(' '), /ambiguous/);
  assert.equal(cards[1].title, 'Piano study');
  assert.equal(cards[1].metadata.attribution, 'Bach · Source level: beginner');
  const scale = { file: 'lesson.mid', title: 'Piano study', category: 'Piano Scales', level: 'beginner' as const, genres: ['classical'] };
  const study = reviewPrivateMidi(scale.file, first, {}, scale);
  assert.equal(study.metadata.primaryCategory, 'practice');
  assert.deepEqual(study.metadata.libraryShelves, ['classical']);
  const reviewed = reviewPrivateMidi(scale.file, first, { primaryCategory: 'ragtime', shelves: ['classical', 'pop'] }, scale);
  assert.equal(reviewed.metadata.primaryCategory, 'ragtime');
  assert.deepEqual(reviewed.metadata.libraryShelves, ['classical', 'pop']);
  const loose = reviewPrivateMidi('study.mid', first, {});
  assert.equal(loose.metadata.primaryCategory, 'instrumental');
  assert.ok(loose.metadata.categorySuggested);
  assert.deepEqual(loose.metadata.libraryShelves, ['piano']);
  const path = input('../import/private-originals.json');
  const sources = JSON.parse(readFileSync(path, 'utf8'));
  for (const bytes of [first, second]) assert.deepEqual(unzlibSync(decodeBase64(sources[sha256(bytes)])), bytes);
  assert.equal(cleanTitle('Test_file.mid.mid.rtx'), 'Test file');
  assert.throws(() => reviewPrivateMidi('test.mid', first, { review: true, match: 'river-flows-in-you' }), /ambiguous/);
  assert.throws(() => reviewPrivateMidi('test.mid', first, { match: 'bach-aria-bwv-515' }), /Invalid/);
  assert.throws(() => androidInput('pack-123456', '', name), /cannot be combined/);
  assert.throws(() => androidInput('', '', '../unsafe'), /Invalid KEYFLOW_PRIVATE_PACK/);
  appendFileSync(path, '\n');
  assert.throws(() => androidInput('', '', name), /Private pack changed/);
  assert.deepEqual(JSON.parse(readFileSync(androidInput()('../import/private-originals.json'), 'utf8')), {});
});

test('only the selected editions move from the Android bundle input to public staging with their credits', t => {
  const name = stageContent([midi, aria]);
  assert.match(name, /^pack-[a-zA-Z0-9]{6}$/);
  const pack = join(root, 'content-packs', name);
  t.after(() => rmSync(pack, { recursive: true }));
  const staging = join(pack, 'public');
  const offline = androidInput();
  const selected = androidInput(name);
  assert.equal(offline('../../content/scores.json'), join(root, 'content', 'scores.json'));
  assert.equal(offline('../../content/catalogue.json'), join(root, 'content', 'catalogue.json'));
  assert.equal(selected('../../app.json'), offline('../../app.json'));

  const files = [aria, midi].map(id => manifest.files.find(f => f.arrangementId === id)!);
  const paths = readdirSync(staging, { recursive: true, encoding: 'utf8' }).filter(path => statSync(join(staging, path)).isFile());
  assert.deepEqual(paths.sort(), ['credits.json', ...files.map(f => normalize(f.file))].sort());
  assert.deepEqual(JSON.parse(readFileSync(join(staging, 'credits.json'), 'utf8')), { files });
  const expected: Record<string, string> = { ...scores };
  const metadata = structuredClone(catalogue);
  for (const file of files) {
    const bytes = readFileSync(join(staging, file.file));
    assert.deepEqual(bytes, readFileSync(join(root, file.file)));
    assert.equal(bytes.toString('base64'), expected[file.arrangementId]);
    delete expected[file.arrangementId];
    const song = metadata.songs.find(s => s.id === file.songId)!;
    Object.assign(song.arrangements.find(a => a.id === file.arrangementId)!, { delivery: 'remote' });
  }
  const payload = selected('../../content/scores.json');
  assert.equal(payload, join(pack, 'bundle', 'scores.json'));
  assert.deepEqual(JSON.parse(readFileSync(payload, 'utf8')), expected);
  assert.deepEqual(JSON.parse(readFileSync(selected('../../content/catalogue.json'), 'utf8')), metadata);
  assert.deepEqual(JSON.parse(readFileSync(offline('../../content/scores.json'), 'utf8')), scores);
  assert.deepEqual(JSON.parse(readFileSync(offline('../../content/catalogue.json'), 'utf8')), catalogue);
  assert.throws(() => androidInput(name, 'http://scores.invalid'), /public HTTPS/);
  appendFileSync(join(pack, 'bundle', 'scores.json'), '\n');
  assert.throws(() => androidInput(name), /Stale or modified/);
});

test('an otherwise eligible Academy score cannot be staged as download-only, even in a mixed pack', () => {
  for (const id of [xml, mxl, 'satie-gymnopedie-no-1--score']) {
    assert.throws(() => stageContent([midi, id]), /Academy requires this arrangement offline/);
  }
});

test('staged MIDI loads through the score store, then reopens offline from the verified cache', async t => {
  const name = stageContent([midi]);
  const pack = join(root, 'content-packs', name);
  t.after(() => rmSync(pack, { recursive: true }));
  const baseUrl = 'https://scores.invalid/editions/v1';
  const input = androidInput(name, baseUrl);
  const { songs } = parseCatalogue(JSON.parse(readFileSync(input('../../content/catalogue.json'), 'utf8')));
  const bundled: Record<string, string> = JSON.parse(readFileSync(input('../../content/scores.json'), 'utf8'));
  const files = new Map<string, Uint8Array>();
  const cache: ScoreCache = {
    async keys() { return [...files.keys()]; },
    async read(key) { return files.get(key) ?? null; },
    async write(key, bytes) { files.set(key, bytes); },
    async remove(key) { files.delete(key); },
  };
  const local = {
    cache, isBundled: (id: string) => Object.hasOwn(bundled, id),
    bundled: (id: string) => bundled[id] ? decodeBase64(bundled[id]) : undefined,
  };
  const requests: string[] = [];
  const store = createScoreStore({
    ...local, baseUrl,
    async fetch(url) {
      requests.push(url);
      const bytes = new Uint8Array(readFileSync(join(pack, 'public', url.slice(baseUrl.length + 1))));
      return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer };
    },
  });
  const remote = songs.flatMap(song => song.arrangements.filter(a => a.delivery === 'remote')
    .map(arrangement => ({ song, arrangement })));
  assert.deepEqual(remote.map(({ arrangement }) => arrangement.id), [midi]);
  for (const { song, arrangement } of remote) {
    const { id, scoreFile } = arrangement;
    assert.equal(local.isBundled(id), false);
    assert.equal(await store.availability(arrangement), 'download');
    await assert.rejects(store.load(arrangement, { allowDownload: false }), /choose Download/);
    assert.ok(!requests.includes(`${baseUrl}/${scoreFile.path}`));
    const bytes = await store.load(arrangement, { allowDownload: true });
    assert.deepEqual(Buffer.from(bytes), readFileSync(join(root, scoreFile.path)));
    assert.ok(files.has(`${scoreFile.sha256}${extname(scoreFile.path)}`));
    const offline = createScoreStore(local);
    assert.equal(await offline.availability(arrangement), 'cached');
    const saved = await offline.load(arrangement, { allowDownload: false });
    assert.deepEqual(arrangementSong(song, arrangement, saved), loadBundledArrangement(id));
  }
  assert.deepEqual(requests, remote.map(({ arrangement }) => `${baseUrl}/${arrangement.scoreFile.path}`));
});

test('missing, duplicate, unknown, personal, catalogue-only and unlicensed selections fail closed', () => {
  assert.throws(() => selectExtras([], catalogue, manifest), /distinct/);
  assert.throws(() => selectExtras([xml, xml], catalogue, manifest), /distinct/);
  for (const id of ['../scores', 'unknown--score', 'import:my-midi', 'tum-hi-ho']) {
    assert.throws(() => selectExtras([xml, id], catalogue, manifest), /Unknown arrangement/);
  }
  for (const id of ['ode-to-joy--l1-melody', 'alouette--keyflow-1929-piano', 'sakura-sakura--keyflow-1888-melody-rh']) {
    assert.throws(() => selectExtras([id], catalogue, manifest), /Not eligible/);
  }
});

test('a hold on verification or redistribution blocks a previously eligible edition', () => {
  const held = structuredClone(manifest);
  const { verification, permissions } = held.files.find(f => f.arrangementId === midi)!.provenance;
  verification.status = 'rejected';
  assert.throws(() => selectExtras([midi], catalogue, held), /Not eligible/);
  verification.status = 'verified';
  permissions.redistribution = 'not_allowed';
  assert.throws(() => selectExtras([midi], catalogue, held), /Not eligible/);
});
