import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseMusicFile } from '../../src/music';
import { analyze, assignHands, levelFromMetrics, loadModel } from './lib/analyze';
import { readJson, root } from './lib/derive';
import { ndlMelodyProblems, ndlRecordProblems, ndlSourceProblems, noctaveProblems, permissionProblems, verifyAll } from './lib/verify';

const report = verifyAll();
const manifest = readJson<{ files: Record<string, any>[] }>('content/licensing-manifest.json').files;
const noctaveLock = readJson<{ pieces: Record<string, any> }>('content/sources/noctave-lock.json').pieces;
const record = (id: string) => structuredClone(manifest.find(f => f.arrangementId === id)!);
const SAKURA = 'sakura-sakura--keyflow-1888-melody-rh';
const ndlItem = readJson<{ items: Record<string, any>[] }>('content/sources/ndl-transcriptions.json').items.find(i => i.arrangementId === SAKURA)!;
const ndlSource = () => structuredClone(readJson<{ scanSources: Record<string, any>[] }>('content/licensing-manifest.json').scanSources.find(s => s.kind === 'ndl-scan')!);
const readFile = (file: string) => existsSync(join(root, file)) ? new Uint8Array(readFileSync(join(root, file))) : undefined;
const sakura = () => parseMusicFile({ id: SAKURA, name: `${SAKURA}.musicxml`, bytes: readFile(ndlItem.file)! });
const sakuraArrangement = () => readJson<{ songs: Record<string, any>[] }>('content/catalogue.json').songs.find(s => s.id === 'sakura-sakura')!.arrangements[0];

test('the content set is non-empty', () => {
  assert.ok(report.totals.arrangementsVerified > 0);
});

test('permissions: a CC BY file marked as unconditionally redistributable is rejected', () => {
  const unconditional = { basis: 'cc-by', commercialUse: 'allowed', redistribution: 'allowed', modification: 'allowed', attributionRequired: true, shareAlike: false, conditions: ['Give attribution'] };
  assert.ok(permissionProblems(unconditional, 'cc-by').some(p => p.startsWith('redistribution is allowed')));
});

test('permissions: a CC BY-SA file must state share-alike beside its conditional flags', () => {
  const missingShareAlike = { basis: 'cc-by-sa', commercialUse: 'allowed_with_conditions', redistribution: 'allowed_with_conditions', modification: 'allowed_with_conditions',
    attributionRequired: true, shareAlike: true, conditions: ['Give attribution: show the attribution text'] };
  assert.ok(permissionProblems(missingShareAlike, 'cc-by-sa').some(p => p.includes('same or a compatible licence')));
});

test('permissions: a Public Domain Mark presented as an unconditional clearance is rejected', () => {
  const unscoped = { basis: 'public-domain-mark', commercialUse: 'allowed', redistribution: 'allowed', modification: 'allowed', attributionRequired: false, shareAlike: false,
    conditions: ['Public Domain Mark 1.0 is the digitising library\'s statement about the printed edition'] };
  const problems = permissionProblems(unscoped, 'public-domain-mark');
  assert.ok(problems.some(p => p.startsWith('redistribution is allowed')) && problems.some(p => p.includes('not scoped')));
});

test('noctave: the bundled CC BY and CC0 editions pass, judged against their lock entries', () => {
  for (const id of ['pachelbel-canon-in-d--noctave-piano', 'liszt-liebestraum-no-3--noctave-easy']) {
    assert.deepEqual(noctaveProblems(record(id), noctaveLock[id]), [], id);
  }
});

test('noctave: a CC BY edition without the exact credit, edition link and licence link is rejected', () => {
  const id = 'pachelbel-canon-in-d--noctave-piano';
  const f = record(id);
  f.attribution = 'Canon in D, arranged by Noctave (CC BY 4.0).';
  assert.ok(noctaveProblems(f, noctaveLock[id]).some(p => p.startsWith('attribution lacks the exact credit')));
});

test('noctave: a file whose rights field states a different licence from its record is rejected', () => {
  const id = 'liszt-liebestraum-no-3--noctave-easy';
  const f = record(id);
  f.source.headerRights = 'Noctave edition, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Attribution: Noctave.';
  const problems = noctaveProblems(f, noctaveLock[id]);
  assert.ok(problems.includes('file rights field does not state the licence') && problems.includes('record differs from the lock'));
});

test('noctave: an HTTP page, a file outside the piece folder, or a CC BY file over a share-alike source is rejected', () => {
  const id = 'pachelbel-canon-in-d--noctave-easy';
  const f = record(id);
  f.source.pageUrl = 'http://noctavepiano.com/en/sheet-music/pachelbel-canon-facile/';
  f.source.fileUrl = 'https://noctavepiano.com/partitions/pachelbel-canon-facile/other.mxl';
  f.source.upstream = { ...f.source.upstream, license: 'CC-BY-SA-4.0' };
  const problems = noctaveProblems(f, noctaveLock[id]);
  assert.ok(problems.includes('page URL is not an HTTPS Noctave piece page') && problems.includes('file URL is not the HTTPS Noctave MXL of the piece')
    && problems.some(p => p.startsWith('upstream licence CC-BY-SA-4.0')));
});

test('ndl: the Sakura record, its source lock and its melody pass', () => {
  assert.deepEqual(ndlRecordProblems(record(SAKURA), sakuraArrangement()), []);
  assert.deepEqual(ndlSourceProblems(ndlSource(), readFile), []);
  assert.deepEqual(ndlMelodyProblems(sakura(), ndlItem.expected), []);
});

test('ndl: a frame that differs from its lock, or a frame the item record does not list, is rejected', () => {
  const tampered = (file: string) => {
    const bytes = readFile(file);
    if (!bytes || !file.endsWith('R0000023.jpg')) return bytes;
    const copy = bytes.slice();
    copy[copy.length - 3] ^= 0xff;
    return copy;
  };
  assert.ok(ndlSourceProblems(ndlSource(), tampered).some(p => p.includes('R0000023.jpg differs from its recorded hash')));
  const src = ndlSource();
  src.frames[0].itemContentFile = '0099.jp2';
  assert.ok(ndlSourceProblems(src, readFile).some(p => p.startsWith('item record has no 0099.jp2')));
});

test('ndl: a record without the NDL credit, or presenting the PDM as a worldwide clearance, is rejected', () => {
  const f = record(SAKURA);
  f.attribution = 'Sakura Sakura, traditional, public domain.';
  f.restrictions = f.restrictions.filter((r: string) => !/^Credit the National Diet Library/.test(r) && !/worldwide copyright clearance/.test(r));
  f.source.scanClearanceNote = 'Public domain worldwide.';
  const problems = ndlRecordProblems(f, sakuraArrangement());
  for (const expected of ['attribution does not credit the NDL item or says it is a published or licensed edition', 'the NDL credit request is not a usage condition',
    'the PDM is not scoped in the restrictions', 'clearance note does not scope the PDM']) assert.ok(problems.includes(expected), expected);
});

test('ndl: a forced major key or a changed pitch in the melody is rejected', () => {
  const song = sakura();
  song.keySignature = 'C major';
  song.tracks[0].notes[0].midiNote += 1;
  const problems = ndlMelodyProblems(song, ndlItem.expected);
  assert.ok(problems.some(p => p.startsWith('key C major')) && problems.some(p => p.startsWith('bar 1 is "A#4:1 A4:1 B4:2"')));
});

test('levels: a one-hand melody the app plays at the 120 BPM default is not level 2, but would be at 100 BPM', () => {
  const song = sakura();
  const metrics = analyze(song, assignHands(song), 0, loadModel());
  assert.equal(levelFromMetrics(metrics, 'right_hand'), 3);
  assert.equal(levelFromMetrics({ ...metrics, tempo: 100, notesPerSecond: metrics.notesPerSecond * 100 / 120 }, 'right_hand'), 2);
});

for (const check of report.checks) {
  test(check.name, () => {
    assert.deepEqual(check.failures.slice(0, 10), [], `${check.failures.length} failure(s)`);
  });
}
