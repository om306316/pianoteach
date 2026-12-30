import { lstatSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { academyArrangements } from '../../src/academy/content';
import { readJson, root, sha256 } from './lib/derive';
import { verifyAll } from './lib/verify';

type Catalogue = typeof import('../../content/catalogue.json');
type Manifest = typeof import('../../content/licensing-manifest.json');

export function selectExtras(ids: readonly string[], catalogue: Catalogue, manifest: Manifest) {
  if (!ids.length || new Set(ids).size !== ids.length) throw new Error('Specify one or more distinct arrangement IDs.');
  return [...ids].sort().map(id => {
    const file = manifest.files.find(f => f.arrangementId === id);
    if (!file || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`Unknown arrangement ID: ${id}`);
    const song = catalogue.songs.find(s => s.id === file.songId);
    const arrangement = song?.arrangements.find(a => a.id === id);
    const { permissions, verification } = file.provenance;
    const eligible = (file.provenance.class === 'public_domain' && permissions.redistribution === 'allowed')
      || (file.provenance.class === 'licensed' && permissions.redistribution === 'allowed_with_conditions');
    if (!eligible || file.verification.status !== 'verified' || verification.status !== 'verified'
      || verification.bundledSha256 !== file.sha256 || song?.contentStatus !== 'available'
      || song.copyright.status !== 'public_domain_composition' || arrangement?.contentStatus !== 'available'
      || !file.license.spdx || arrangement.license !== file.license.spdx
      || !file.attribution.trim() || arrangement.attribution !== file.attribution) {
      throw new Error(`Not eligible for public staging: ${id}`);
    }
    if (!/^content\/arrangements\/[a-z0-9-]+\/[a-z0-9-]+\.(mid|musicxml|mxl)$/.test(file.file)
      || file.file !== arrangement.scoreFile.path) throw new Error(`Invalid score path: ${id}`);
    return { file, arrangement };
  });
}

function hashes(directory: string, names: string[]) {
  return Object.fromEntries(names.map(name => [name, sha256(readFileSync(join(directory, name)))]));
}

export function stageContent(ids: readonly string[]) {
  const inputs = ['catalogue.json', 'scores.json'];
  const sourceHashes = () => hashes(join(root, 'content'), [...inputs, 'licensing-manifest.json']);
  const source = sourceHashes();
  const catalogue = readJson<Catalogue>('content/catalogue.json');
  const manifest = readJson<Manifest>('content/licensing-manifest.json');
  const scores = readJson<Record<string, string>>('content/scores.json');
  const extras = selectExtras(ids, catalogue, manifest);
  const required = new Set(academyArrangements());
  for (const id of ids) {
    if (required.has(id)) throw new Error(`Academy requires this arrangement offline: ${id}`);
  }
  const report = verifyAll();
  const failed = report.checks.find(check => check.failures.length);
  if (failed) throw new Error(`Content verification failed: ${failed.name}: ${failed.failures[0]}`);
  if (!isDeepStrictEqual(source, sourceHashes())) throw new Error('Content changed during verification. Run packaging again.');

  const packs = join(root, 'content-packs');
  mkdirSync(packs, { recursive: true });
  if (!lstatSync(packs).isDirectory()) throw new Error('content-packs must be a local directory, not a link.');
  const pack = mkdtempSync(join(packs, 'pack-'));
  const bundle = join(pack, 'bundle');
  const staging = join(pack, 'public');
  const write = (path: string, data: unknown) => writeFileSync(path, `${JSON.stringify(data)}\n`, { flag: 'wx' });
  mkdirSync(bundle);
  for (const { file, arrangement } of extras) {
    const target = join(staging, file.file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, Buffer.from(scores[arrangement.id], 'base64'), { flag: 'wx' });
    delete scores[arrangement.id];
    Object.assign(arrangement, { delivery: 'remote' });
  }
  write(join(staging, 'credits.json'), { files: extras.map(({ file }) => file) });
  write(join(bundle, 'catalogue.json'), catalogue);
  write(join(bundle, 'scores.json'), scores);
  // Write the selection marker last. A partial pack must never be a build input.
  write(join(pack, 'pack.json'), { source, bundle: hashes(bundle, inputs) });
  return basename(pack);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('tools/content/pack.ts')) {
  console.log(stageContent(process.argv.slice(2)));
}
