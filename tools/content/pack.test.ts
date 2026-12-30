import { strict as assert } from 'node:assert';
import { appendFileSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { test } from 'node:test';
import { resolve } from '@expo/metro/metro-resolver';
import type { getDefaultConfig } from 'expo/metro-config';
import catalogue from '../../content/catalogue.json';
import manifest from '../../content/licensing-manifest.json';
import scores from '../../content/scores.json';
import { arrangementSong, loadBundledArrangement } from '../../src/repertoire/arrangements';
import { decodeBase64 } from '../../src/repertoire/bytes';
import { parseCatalogue } from '../../src/repertoire/catalogue';
import { createScoreStore, type ScoreCache } from '../../src/repertoire/store';
import { root } from './lib/derive';
import { selectExtras, stageContent } from './pack';

const xml = 'alouette--commons-cc0-melody-rh';
const midi = 'beethoven-moonlight-sonata-op-27-2--score';
const mxl = 'pachelbel-canon-in-d--noctave-piano';
const aria = 'bach-aria-bwv-515--score';

// Use the project's config and Metro's Android resolver, not a dev server.
function androidInput(pack = '', url = 'https://scores.invalid/keyflow/') {
  const load = createRequire(import.meta.url);
  const path = load.resolve('../../metro.config.js');
  const env = process.env;
  try {
    process.env = { ...env, KEYFLOW_CONTENT_PACK: pack, EXPO_PUBLIC_KEYFLOW_CONTENT_URL: url };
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
