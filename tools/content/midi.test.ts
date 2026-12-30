import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { songSchema } from '../../src/contracts/music';
import { parseMusicFile } from '../../src/music';
import { smf } from '../../tests/music-fixtures';
import { run } from './midi';
import { performances, retrievePerformance } from './lib/commonsMidi';
import { AcquireError, acquire, importLocal, loadCandidates, loadRegistry, mergeExpected, sourceRecord } from './midi/acquire';
import { compareMido, midoPython, runMido } from './midi/crosscheck';
import { DownloadError, downloadMidi, hashes } from './midi/download';
import { assertStagingDir, checkDownloadUrl, PolicyError, safeRelativePath, statIfExists, type UrlRule } from './midi/policy';
import { authorizedEntrySchema, discoverAuthorized } from './midi/sources/authorized';
import { COMMONS_RULES, commonsCandidates, commonsDownloadUrl, commonsRights, searchCommons } from './midi/sources/commons';
import { DiscoveryError } from './midi/sources/common';
import {
  githubRules, githubSourceSchema, ladogerCandidate, lockedBlobs, marmoooCollectionCandidates, marmoooFileCandidates, tactileCandidates,
} from './midi/sources/github';
import { discoverLocal } from './midi/sources/local';
import {
  discoverMutopiaLock, MUTOPIA_LOCKED_STATEMENT, MUTOPIA_PAGE_STATEMENT, MUTOPIA_RULES, mutopiaLicence, parsePiecePage, readMutopiaLock,
} from './midi/sources/mutopia';
import { effectiveRights, loadStaged, REPO_ROOT, stageMidi, StoreError } from './midi/store';
import { approvalSchema, manifestSchema, type Candidate, type SourceRecord } from './midi/types';

const work = mkdtempSync(join(tmpdir(), 'keyflow-midi-'));
after(() => rmSync(work, { recursive: true, force: true }));
let dirs = 0;
const freshDir = () => join(work, `out-${++dirs}`);

const lock = Object.fromEntries(readMutopiaLock().map(p => [p.mutopiaId, p]));
const bach = lock[78];
const grieg = lock[1888];
const bachBytes = readFileSync(join(REPO_ROOT, bach.file));
const griegBytes = readFileSync(join(REPO_ROOT, grieg.file));
const registry = loadRegistry();
const ladoger = registry.github.find(s => s.id === 'ladoger')!;
const marmooo = registry.github.find(s => s.id === 'marmooo')!;
const noSleep = async () => undefined;
const html = new TextEncoder().encode('<!DOCTYPE html><html><body>Not Found</body></html>');

type Handler = (init: RequestInit) => Response | Promise<Response>;
function fakeFetch(routes: Record<string, Handler | Handler[]>) {
  const calls: string[] = [];
  const impl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push(url);
    const route = routes[url];
    const handler = Array.isArray(route) ? route[Math.min(calls.filter(c => c === url).length, route.length) - 1] : route;
    if (!handler) return new Response('missing', { status: 404 });
    return handler(init);
  }) as typeof fetch;
  return { impl, calls };
}
const midi = (bytes: Uint8Array, headers: Record<string, string> = {}): Handler =>
  () => new Response(bytes as Uint8Array<ArrayBuffer>, { status: 200, headers: { 'content-type': 'audio/midi', 'content-length': String(bytes.byteLength), ...headers } });

test('Commons MIDI recheck requires the reviewed author, release and page before requesting the exact file', async () => {
  const pin = performances[0];
  const src = pin.source;
  const info = {
    descriptionurl: src.descriptionUrl, timestamp: src.uploadedAt, user: src.uploader, sha1: pin.sha1,
    size: pin.bytes, url: `${src.fileUrl}?utm_source=commons.wikimedia.org`,
    extmetadata: {
      License: { value: 'pd' }, LicenseShortName: { value: 'Public domain' },
      Copyrighted: { value: 'False' }, Restrictions: { value: '' },
    },
  };
  const revision = {
    revid: src.pageRevisionId, timestamp: src.pageRevisionAt,
    slots: { main: { content: `[[User:${src.author}|${src.author}]] ${src.scoreUrl} {{PD-self}}` } },
  };
  let downloads = 0;
  const check = (metadata = info, rev = revision) => retrievePerformance(pin, {
    fetch: async input => {
      if (String(input).startsWith('https://commons.wikimedia.org/w/api.php?')) {
        assert.equal(new URL(String(input)).searchParams.get('titles'), src.commonsTitle);
        return Response.json({ query: { pages: [{ title: src.commonsTitle, imageinfo: [metadata], revisions: [rev] }] } });
      }
      assert.equal(String(input), src.fileUrl);
      downloads++;
      return midi(readFileSync(join(REPO_ROOT, pin.file)))({});
    },
  });
  await assert.rejects(check({ ...info, user: 'Another uploader' }), /review before use/);
  await assert.rejects(check(info, { ...revision, revid: revision.revid + 1 }), /review before use/);
  await assert.rejects(check({ ...info, extmetadata: { ...info.extmetadata, Restrictions: { value: 'restricted' } } }), /review before use/);
  assert.equal(downloads, 0);
  assert.equal((await check()).sha256, pin.sha256);
  assert.equal(downloads, 1);
});

// A body that delivers one chunk, then waits until the request is aborted.
function stalled(first: Uint8Array): Handler {
  return init => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(first);
      init.signal?.addEventListener('abort', () => controller.error(init.signal!.reason), { once: true });
    },
  }), { status: 200, headers: { 'content-type': 'audio/midi' } });
}

const lockCandidate = (id: number) => discoverMutopiaLock().find(c => c.id === `mutopia:${id}`)!;
const download = (url: string, extra: Partial<Parameters<typeof downloadMidi>[1]> = {}) =>
  downloadMidi(url, { rules: MUTOPIA_RULES, sleep: noSleep, retries: 2, ...extra });
async function rejectsWith(promise: Promise<unknown>, kind: string, code: string, attempts?: number) {
  await assert.rejects(promise, (error: DownloadError) => {
    assert.ok(error instanceof DownloadError, String(error));
    assert.equal(`${error.kind}:${error.code}`, `${kind}:${code}`, error.message);
    if (attempts !== undefined) assert.equal(error.attempts, attempts);
    return true;
  });
}

function record(candidate: Candidate, overrides: Partial<SourceRecord> = {}): SourceRecord {
  return {
    ...sourceRecord(candidate, {
      approval: null, basis: candidate.authority.basis, fileName: 'file.mid', retrievedAt: '2027-01-01T00:00:00.000Z',
      http: null, finalUrl: candidate.downloadUrl, expected: candidate.expected ?? {}, matched: ['sha256'],
    }),
    ...overrides,
  };
}

const ladogerItem = {
  title: 'In the Hall of the Mountain King', composer: 'Edvard Grieg', catalog: 'Op. 46 No. 4',
  editable_source_url: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1888', editable_license: 'Public Domain',
  local_score_path: 'files/scores/grieg_peer_gynt_mountain_king.mid', verified: 'yes', licence_status: 'clean', added_by: 'claude',
};
const ladogerPath = ladogerItem.local_score_path;
const ladogerBlobs = new Map([[ladogerPath, { sha: hashes(griegBytes).gitBlobSha1, size: griegBytes.byteLength }]]);
const mirror = () => ladogerCandidate(ladoger, 'data/items/grieg_peer_gynt_mountain_king.json', ladogerItem, ladogerBlobs, lockedBlobs())!;

test('SMF inspection accepts publisher MIDI and rejects HTML, wrappers and corrupted files', () => {
  assert.deepEqual(hashes(bachBytes).sha256, bach.sha256);
  const cases: [Uint8Array, string][] = [
    [new Uint8Array(), 'empty'],
    [html, 'html'],
    [new TextEncoder().encode('\uFEFF  <?xml version="1.0"?><error/>'), 'html'],
    [Uint8Array.of(...new TextEncoder().encode('RIFF'), 0, 0, 0, 0, ...new TextEncoder().encode('RMID')), 'not-midi'],
    [bachBytes.subarray(0, bachBytes.length - 10), 'invalid-smf'],
    [Uint8Array.of(...bachBytes, 0), 'invalid-smf'],
    [smf([0, 0x90, 60, 64, 96, 0x80, 60, 0]), 'invalid-smf'],
  ];
  for (const [bytes, code] of cases) {
    assert.throws(() => stageBytes(bytes), (e: DownloadError) => e.code === code, code);
  }
});

function stageBytes(bytes: Uint8Array) {
  return stageMidi(freshDir(), bytes, record(lockCandidate(78)));
}

test('URL policy allows only approved HTTPS MIDI paths and commit-pinned GitHub raw files', () => {
  const ok = 'https://www.mutopiaproject.org/ftp/BachJS/BWV515/x/x.mid';
  assert.equal(checkDownloadUrl(ok, MUTOPIA_RULES).href, ok);
  const refused = [
    'http://www.mutopiaproject.org/ftp/a/b.mid',
    'https://user:pw@www.mutopiaproject.org/ftp/a/b.mid',
    'https://www.mutopiaproject.org/ftp/a/../../cgibin/b.mid',
    'https://www.mutopiaproject.org/ftp/a/%2e%2e/b.mid',
    'https://www.mutopiaproject.org/ftp/a/b.pdf',
    'https://www.mutopiaproject.org/ftp/a/b.zip#b.mid',
    'https://www.mutopiaproject.org:8443/ftp/a/b.mid',
    'https://evil.example/ftp/a/b.mid',
    'https://www.mutopiaproject.org/ftp/a/b.mid?redirect=1',
  ];
  for (const url of refused) assert.throws(() => checkDownloadUrl(url, MUTOPIA_RULES), PolicyError, url);
  const pinned = githubRules(ladoger);
  const raw = `https://raw.githubusercontent.com/LaDoger/music-library/${ladoger.commit}/${ladogerPath}`;
  assert.equal(checkDownloadUrl(raw, pinned).href, raw);
  assert.throws(() => checkDownloadUrl(raw.replace(ladoger.commit, 'main'), pinned), PolicyError);
  const branch: UrlRule[] = [{ kind: 'github-raw', owner: 'LaDoger', repo: 'music-library', commit: 'main' }];
  assert.throws(() => checkDownloadUrl(raw, branch), /40-character commit/);
  assert.throws(() => githubSourceSchema.parse({ ...ladoger, commit: 'main' }), /full commit/);
  for (const bad of ['../x.mid', '/abs.mid', 'a\\b.mid', 'a//b.mid', 'a/./b.mid', 'c:/x.mid', 'a/%2e%2e/b.mid']) {
    assert.throws(() => safeRelativePath(bad), PolicyError, bad);
  }
  assert.throws(() => assertStagingDir(join(REPO_ROOT, 'content', 'midi'), REPO_ROOT), PolicyError);
  assert.equal(assertStagingDir(join(REPO_ROOT, '.keyflow-local', 'midi'), REPO_ROOT), join(REPO_ROOT, '.keyflow-local', 'midi'));
  assert.equal(assertStagingDir(work, REPO_ROOT), work);
});

test('downloader retries transient failures with backoff and Retry-After, never permanent ones', async () => {
  const url = bach.midUrl;
  const delays: number[] = [];
  const sleep = async (ms: number) => { delays.push(ms); };
  const flaky = fakeFetch({
    [url]: [() => new Response('busy', { status: 503 }), () => new Response('', { status: 429, headers: { 'retry-after': '2' } }), midi(bachBytes)],
  });
  const result = await download(url, { fetch: flaky.impl, sleep, expected: { sha256: bach.sha256, bytes: bach.bytes } });
  assert.equal(result.attempts, 3);
  assert.deepEqual(delays, [750, 2000]);
  assert.deepEqual(result.matched, ['bytes', 'sha256']);
  assert.equal(result.gitBlobSha1, hashes(bachBytes).gitBlobSha1);

  const gone = fakeFetch({ [url]: () => new Response('gone', { status: 404 }) });
  await rejectsWith(download(url, { fetch: gone.impl }), 'permanent', 'http-404', 1);
  assert.equal(gone.calls.length, 1);

  const down = fakeFetch({ [url]: () => { throw new TypeError('fetch failed'); } });
  await rejectsWith(download(url, { fetch: down.impl }), 'transient', 'network', 3);

  const partial = fakeFetch({ [url]: () => new Response(bachBytes.subarray(0, 100), { headers: { 'content-length': String(bachBytes.length) } }) });
  await rejectsWith(download(url, { fetch: partial.impl }), 'transient', 'partial', 3);

  // An omitted option keeps its default, and a defect in the tool is never retried as a network error.
  const plain = fakeFetch({ [url]: midi(bachBytes) });
  assert.equal((await download(url, { fetch: plain.impl, now: undefined, userAgent: undefined })).attempts, 1);
  const broken = fakeFetch({ [url]: midi(bachBytes) });
  await rejectsWith(download(url, { fetch: broken.impl, onEvent: () => { throw new Error('bug'); } }), 'permanent', 'internal', 1);
  assert.equal(broken.calls.length, 0);
});

test('downloader rejects HTML, oversize, wrong hashes and unapproved redirects', async () => {
  const url = bach.midUrl;
  const page = fakeFetch({ [url]: () => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }) });
  await rejectsWith(download(url, { fetch: page.impl }), 'permanent', 'html', 1);
  const renamed = fakeFetch({ [url]: midi(html, { 'content-type': 'application/octet-stream' }) });
  await rejectsWith(download(url, { fetch: renamed.impl }), 'permanent', 'html', 1);
  const declared = fakeFetch({ [url]: midi(bachBytes) });
  await rejectsWith(download(url, { fetch: declared.impl, maxBytes: 512 }), 'permanent', 'oversize', 1);
  const streamed = fakeFetch({ [url]: () => new Response(new Blob([bachBytes]).stream(), { headers: { 'content-type': 'audio/midi' } }) });
  await rejectsWith(download(url, { fetch: streamed.impl, maxBytes: 512 }), 'permanent', 'oversize', 1);
  const empty = fakeFetch({ [url]: midi(new Uint8Array()) });
  await rejectsWith(download(url, { fetch: empty.impl }), 'permanent', 'empty', 1);
  const wrong = fakeFetch({ [url]: midi(bachBytes) });
  await rejectsWith(download(url, { fetch: wrong.impl, expected: { sha256: grieg.sha256 } }), 'permanent', 'hash-mismatch', 1);
  await rejectsWith(download(url, { fetch: wrong.impl, expected: { bytes: bach.bytes + 1 } }), 'permanent', 'size-mismatch', 1);
  await rejectsWith(download('https://example.org/x.mid', { fetch: wrong.impl }), 'permanent', 'unapproved-url', 0);

  // Full files only: a parseable body is still refused with partial-content status or metadata.
  const ranged = fakeFetch({ [url]: midi(bachBytes, { 'content-range': `bytes 0-${bachBytes.length - 1}/${bachBytes.length}` }) });
  await rejectsWith(download(url, { fetch: ranged.impl }), 'permanent', 'partial-content', 1);
  const partialStatus = fakeFetch({ [url]: () => new Response(bachBytes, { status: 206, headers: { 'content-type': 'audio/midi' } }) });
  await rejectsWith(download(url, { fetch: partialStatus.impl }), 'permanent', 'partial-content', 1);
  const noContent = fakeFetch({ [url]: () => new Response(null, { status: 204 }) });
  await rejectsWith(download(url, { fetch: noContent.impl }), 'permanent', 'http-204', 1);

  const moved = 'https://www.mutopiaproject.org/ftp/BachJS/moved/aria.mid';
  const redirect = fakeFetch({ [url]: () => new Response(null, { status: 302, headers: { location: moved } }), [moved]: midi(bachBytes) });
  const followed = await download(url, { fetch: redirect.impl });
  assert.deepEqual([followed.finalUrl, followed.redirects], [moved, [moved]]);
  const escape = fakeFetch({ [url]: () => new Response(null, { status: 301, headers: { location: 'https://cdn.example/aria.mid' } }) });
  await rejectsWith(download(url, { fetch: escape.impl }), 'permanent', 'redirect-unapproved', 1);
  assert.deepEqual(escape.calls, [url]);
});

test('cancellation stops backoff waits and in-flight streams without another request', async () => {
  const url = bach.midUrl;
  const waiting = new AbortController();
  const busy = fakeFetch({ [url]: () => new Response('busy', { status: 503 }) });
  const pending = downloadMidi(url, { rules: MUTOPIA_RULES, fetch: busy.impl, signal: waiting.signal, backoffMs: 60_000 });
  setTimeout(() => waiting.abort(new Error('user stop')), 20);
  await rejectsWith(pending, 'cancelled', 'cancelled', 1);
  assert.equal(busy.calls.length, 1);

  const reading = new AbortController();
  const slow = fakeFetch({ [url]: stalled(bachBytes.subarray(0, 64)) });
  const stream = downloadMidi(url, { rules: MUTOPIA_RULES, fetch: slow.impl, signal: reading.signal, sleep: noSleep });
  setTimeout(() => reading.abort(new Error('user stop')), 20);
  await rejectsWith(stream, 'cancelled', 'cancelled', 1);
  assert.equal(slow.calls.length, 1);

  const timedOut = fakeFetch({ [url]: stalled(bachBytes.subarray(0, 64)) });
  await rejectsWith(download(url, { fetch: timedOut.impl, timeoutMs: 30, retries: 1 }), 'transient', 'timeout', 2);

  const already = fakeFetch({ [url]: midi(bachBytes) });
  await rejectsWith(download(url, { fetch: already.impl, signal: AbortSignal.abort() }), 'cancelled', 'cancelled', 0);
  assert.equal(already.calls.length, 0);

  // Aborted after the headers arrive: the body is never read.
  const headers = new AbortController();
  const answered = fakeFetch({ [url]: init => { headers.abort(new Error('stop')); return midi(bachBytes)(init); } });
  await rejectsWith(download(url, { fetch: answered.impl, signal: headers.signal }), 'cancelled', 'cancelled', 1);

  // Aborted after a complete, verified download: nothing is staged.
  const done = new AbortController();
  const out = freshDir();
  await rejectsWith(acquire(lockCandidate(78), {
    registry, outDir: out, fetch: fakeFetch({ [url]: midi(bachBytes) }).impl, signal: done.signal, sleep: noSleep,
    onEvent: e => { if (e.type === 'complete') done.abort(new Error('stop')); },
  }), 'cancelled', 'cancelled', 1);
  assert.equal(existsSync(out), false);
});

test('staging keeps originals, processed Songs and analysis separate, atomic and content-addressed', () => {
  const out = freshDir();
  const first = stageMidi(out, bachBytes, record(lockCandidate(78)));
  assert.equal(first.status, 'staged');
  assert.deepEqual(readFileSync(first.paths.original), bachBytes);
  const song = songSchema.parse(JSON.parse(readFileSync(first.paths.processed, 'utf8')));
  assert.equal(song.metadata.midi?.sha256, bach.sha256);
  assert.equal(song.metadata.license, undefined, 'rights stay in the manifest');
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(first.paths.manifest, 'utf8')));
  assert.deepEqual(manifest.admission, first.manifest.admission);
  assert.equal(manifest.admission.redistribution, 'not-determined');
  const analysis = JSON.parse(readFileSync(first.paths.analysis, 'utf8'));
  assert.equal(analysis.difficulty.basis, 'automatic-estimate');
  assert.deepEqual(analysis.tracks, manifest.processed.analysis.tracks);
  const hands = manifest.processed.analysis.tracks.filter(t => t.noteCount);
  assert.deepEqual(hands.map(t => [t.trackId, t.handSource, t.suggestedHand, t.role]),
    [['t2', 'estimated', 'right', 'melody'], ['t3', 'estimated', 'left', 'accompaniment']]);

  const failed = freshDir();
  assert.throws(() => stageMidi(failed, griegBytes, record(lockCandidate(1888)), {
    beforeCommit: step => { if (step === 'manifest') throw new Error('disk full'); },
  }), /disk full/);
  for (const sub of ['original', 'processed', 'analysis', 'manifest']) assert.deepEqual(readdirSync(join(failed, sub)), [], sub);
  assert.equal(existsSync(join(failed, '.lock')), false);

  const format2 = smf([0, 0x90, 60, 64, 96, 0x80, 60, 0, 0, 0xff, 0x2f, 0], [0, 0xff, 0x2f, 0]);
  format2[9] = 2;
  assert.throws(() => stageMidi(freshDir(), format2, record(lockCandidate(78))), (e: StoreError) => e.code === 'unplayable');
  assert.throws(() => stageMidi(join(REPO_ROOT, 'content', 'staged'), bachBytes, record(lockCandidate(78))), PolicyError);
});

test('duplicates add provenance aliases without overwriting files or loosening rights', () => {
  const out = freshDir();
  const publisher = stageMidi(out, griegBytes, record(lockCandidate(1888)));
  const before = statSync(publisher.paths.original).mtimeMs;
  const alias = stageMidi(out, griegBytes, record(mirror(), { fileName: 'grieg_peer_gynt_mountain_king.mid' }));
  assert.equal(alias.status, 'alias-added');
  assert.equal(statSync(publisher.paths.original).mtimeMs, before);
  const json = (value: unknown) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(json(alias.manifest.processed), json(publisher.manifest.processed));
  assert.deepEqual(alias.manifest.sources.map(s => s.verification.status), ['publisher-locked', 'mirror-claim']);
  assert.deepEqual({ ...alias.manifest.rights, conflicts: alias.manifest.rights.conflicts.length }, {
    effectiveClass: 'public_domain', basis: ['mutopia:1888'], conflict: true, conflicts: 1, classes: ['public_domain', 'unclassified'], conditions: [],
  });
  assert.match(alias.manifest.rights.conflicts[0], /Rights classes differ: public_domain \(mutopia:1888\) vs unclassified \(github:/);
  assert.equal(stageMidi(out, griegBytes, record(mirror(), { fileName: 'grieg_peer_gynt_mountain_king.mid' })).status, 'already-recorded');
  // A repeat retrieval differs only in time and HTTP details: idempotent.
  const again = stageMidi(out, griegBytes, record(lockCandidate(1888), {
    retrievedAt: '2027-02-02T00:00:00.000Z', http: { status: 200, contentType: 'audio/midi', etag: '"x"', lastModified: null, redirects: [], attempts: 2 },
  }));
  assert.deepEqual([again.status, again.manifest.sources.length], ['already-recorded', 2]);

  // The same local file imported for personal use and for research keeps both rights records.
  const local = freshDir();
  const personal = importLocal(discoverLocal(join(REPO_ROOT, grieg.file))[0], { outDir: local });
  const research = importLocal(discoverLocal(join(REPO_ROOT, grieg.file), { researchOnly: true })[0], { outDir: local });
  assert.deepEqual([personal.status, research.status], ['staged', 'alias-added']);
  assert.deepEqual(research.manifest.sources.map(s => s.rightsClass), ['user_imported', 'research_only']);
  assert.deepEqual([research.manifest.rights.effectiveClass, research.manifest.rights.conditions, research.manifest.rights.conflict],
    ['research_only', ['personal-use', 'research-only'], true]);
  assert.equal(importLocal(discoverLocal(join(REPO_ROOT, grieg.file), { researchOnly: true })[0], { outDir: local }).status, 'already-recorded');

  // Conflicting terms within one class are flagged, and every condition of the tier applies.
  const by = record(lockCandidate(355));
  const bySa = record(lockCandidate(355), {
    candidateId: 'authorized:other-grant', licence: { ...by.licence, spdx: 'CC-BY-SA-3.0', conditions: [...by.licence.conditions, 'share-alike'] },
  });
  const sameClass = effectiveRights([by, bySa]);
  assert.deepEqual([sameClass.effectiveClass, sameClass.conflict, sameClass.conditions.includes('share-alike')], ['creative_commons', true, true]);
  assert.match(sameClass.conflicts.join(' '), /Different creative_commons terms: CC-BY-3\.0 .* vs CC-BY-SA-3\.0/);
  assert.equal(effectiveRights([by, record(lockCandidate(355), { retrievedAt: 'later' })]).conflict, false);

  const localResearch = discoverLocal(join(REPO_ROOT, grieg.file), { researchOnly: true })[0];
  const weak = [record(localResearch), record(mirror())];
  assert.equal(effectiveRights(weak).effectiveClass, 'research_only');
  assert.equal(effectiveRights([...weak, record(localResearch, { rightsClass: 'user_imported' })]).effectiveClass, 'research_only');
  assert.equal(effectiveRights([...weak, record(lockCandidate(1888))]).effectiveClass, 'public_domain');
});

test('staged records are trusted only while the Song, analysis and manifest still match', async () => {
  const stage = () => {
    const out = freshDir();
    return { out, staged: stageMidi(out, griegBytes, record(lockCandidate(1888))) };
  };
  const corrupt = (fn: () => unknown, pattern: RegExp, code = 'corrupt-store') =>
    assert.throws(fn, (e: StoreError) => e instanceof StoreError && e.code === code && pattern.test(e.message));

  const changed = stage();
  writeFileSync(changed.staged.paths.processed, readFileSync(changed.staged.paths.processed, 'utf8').replace('"title"', '"title" '));
  corrupt(() => stageMidi(changed.out, griegBytes, record(mirror())), /changed since staging/);
  corrupt(() => loadStaged(changed.out, grieg.sha256), /changed since staging/);
  const lines: string[] = [];
  const cli = await run(['crosscheck', grieg.sha256, '--out', changed.out], { stdout: l => lines.push(l), stderr: l => lines.push(l) });
  assert.equal(cli, 2);
  assert.match(lines.join('\n'), /corrupt-store: .*changed since staging/);
  assert.doesNotMatch(lines.join('\n'), /MATCH/);

  const missing = stage();
  rmSync(missing.staged.paths.analysis);
  corrupt(() => stageMidi(missing.out, griegBytes, record(lockCandidate(1888))), /staged analysis is missing/);

  const renamed = stage();
  const manifest = JSON.parse(readFileSync(renamed.staged.paths.manifest, 'utf8'));
  writeFileSync(renamed.staged.paths.manifest, JSON.stringify({ ...manifest, sha256: bach.sha256 }));
  corrupt(() => loadStaged(renamed.out, grieg.sha256), /records SHA-256/);
  writeFileSync(renamed.staged.paths.manifest, JSON.stringify({ ...manifest, schemaVersion: 1 }));
  corrupt(() => stageMidi(renamed.out, griegBytes, record(lockCandidate(1888))), /manifest schema 1/, 'outdated-manifest');

  const intact = stage();
  const loaded = loadStaged(intact.out, grieg.sha256);
  assert.equal(loaded.song.id, intact.staged.manifest.processed.songId);
  assert.deepEqual([intact.staged.manifest.processed.trackCount, intact.staged.manifest.processed.playableTrackCount], [2, 2]);

  // Only note-bearing tracks are playable: here a program-change-only track is not.
  const end = [0, 0xff, 0x2f, 0];
  const silentTrack = smf([0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, ...end], [0, 0xc0, 0, 0, 0x90, 60, 64, 96, 0x80, 60, 0, ...end],
    [0, 0xc1, 40, 0, 0xb1, 64, 127, ...end]);
  const silent = stageMidi(freshDir(), silentTrack, record(lockCandidate(78), { fileName: 'silent.mid' }));
  assert.deepEqual([silent.manifest.processed.trackCount, silent.manifest.processed.playableTrackCount], [2, 1]);
});

test('staging refuses links or junctions into tracked content and reports filesystem errors', () => {
  const root = join(work, 'repo');
  mkdirSync(join(root, 'content'), { recursive: true });
  symlinkSync(join(root, 'content'), join(root, '.keyflow-local'), 'junction');
  assert.throws(() => assertStagingDir(join(root, '.keyflow-local', 'midi'), root), /resolves to .*outside \.keyflow-local/);
  const outside = join(work, 'outside-link');
  symlinkSync(join(root, 'content'), outside, 'junction');
  assert.throws(() => assertStagingDir(join(outside, 'midi'), root), /resolves to/);

  const safeRoot = join(work, 'repo2');
  mkdirSync(join(safeRoot, 'content'), { recursive: true });
  const out = join(safeRoot, '.keyflow-local', 'midi');
  mkdirSync(out, { recursive: true });
  symlinkSync(join(safeRoot, 'content'), join(out, 'original'), 'junction');
  assert.throws(() => stageMidi(out, bachBytes, record(lockCandidate(78)), { root: safeRoot }), PolicyError);
  assert.deepEqual(readdirSync(join(safeRoot, 'content')), []);

  // Real filesystem errors are reported, not treated as a missing path: a junction loop and a file in place of a folder.
  const loop = join(work, 'loop');
  mkdirSync(loop);
  symlinkSync(join(loop, 'b'), join(loop, 'a'), 'junction');
  symlinkSync(join(loop, 'a'), join(loop, 'b'), 'junction');
  assert.throws(() => assertStagingDir(join(loop, 'a', 'midi'), REPO_ROOT), (e: NodeJS.ErrnoException) => e.code === 'ELOOP');
  const file = join(work, 'not-a-folder');
  writeFileSync(file, 'x');
  assert.throws(() => stageMidi(file, bachBytes, record(lockCandidate(78))), (e: NodeJS.ErrnoException) => e.code === 'ENOTDIR' || e.code === 'EEXIST');
  assert.equal(statIfExists(join(work, 'does-not-exist', 'x')), null);
});

test('leads need explicit, matching, hash-pinned approvals before any request', async () => {
  const lead = mirror();
  assert.deepEqual([lead.rightsClass, lead.verification.status, lead.authority.download], ['unclassified', 'mirror-claim', false]);
  assert.deepEqual(lead.related, ['mutopia:1888']);
  assert.match(lead.verification.notes.join(' '), /Byte-identical .* locked Mutopia 1888/);
  assert.equal(lead.arranger, null);
  const net = fakeFetch({ [lead.downloadUrl!]: midi(griegBytes) });
  const options = { registry, outDir: freshDir(), fetch: net.impl, sleep: noSleep };
  await assert.rejects(acquire(lead, options), (e: AcquireError) => e.code === 'no-approval');
  const approval = approvalSchema.parse({
    candidateId: lead.id, downloadUrl: lead.downloadUrl, approvedBy: 'test owner', approvedAt: '2027-01-01',
    decision: 'stage-for-review', basis: 'owner-decision', rightsClass: 'public_domain', licence: lockCandidate(1888).licence, attribution: null,
    evidence: [{ kind: 'piece-page', url: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1888', note: 'Publisher listing.' }],
    expected: { sha256: grieg.sha256 },
  });
  await assert.rejects(acquire(lead, { ...options, approvals: [{ ...approval, downloadUrl: `${lead.downloadUrl}x.mid` }] }),
    (e: AcquireError) => e.code === 'approval-mismatch');
  await assert.rejects(acquire(lead, { ...options, approvals: [{ ...approval, expected: { gitBlobSha1: 'f'.repeat(40) } }] }),
    (e: AcquireError) => e.code === 'expected-conflict');
  assert.equal(net.calls.length, 0);
  assert.throws(() => approvalSchema.parse({ ...approval, expected: { bytes: 15156 } }), /pin the bytes/);
  assert.throws(() => approvalSchema.parse({ ...approval, basis: undefined }));
  assert.throws(() => mergeExpected({ sha256: grieg.sha256 }, { sha256: bach.sha256 }), AcquireError);

  const saved = join(work, 'tampered.json');
  writeFileSync(saved, JSON.stringify({ schemaVersion: 1, generatedAt: 'now', candidates: [{ ...lead, authority: { download: true, basis: 'forged' } }] }));
  assert.equal(loadCandidates(saved)[0].authority.download, false);

  // A verification-test approval allows the download but is never an owner decision.
  const test = approvalSchema.parse({
    candidateId: lead.id, downloadUrl: lead.downloadUrl, approvedBy: 'tooling check', approvedAt: '2027-01-01',
    decision: 'stage-for-review', basis: 'verification-test', purpose: 'duplicate-provenance demo',
    evidence: [{ kind: 'piece-page', url: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1888', note: 'Publisher listing.' }],
    expected: { sha256: grieg.sha256 },
  });
  const tested = await acquire(lead, { ...options, outDir: freshDir(), approvals: [test] });
  const source = tested.manifest.sources[0];
  assert.deepEqual([source.verification.status, source.rightsClass, source.licence.status], ['mirror-claim', 'unclassified', 'claimed']);
  assert.match(source.authority, /Verification-test approval .*not an owner decision or permission/);
  assert.match(source.verification.notes[0], /no owner decision or permission was recorded/);
  assert.equal(tested.manifest.rights.effectiveClass, 'unclassified');

  const staged = await acquire(lead, { ...options, approvals: [approval] });
  assert.equal(staged.status, 'staged');
  assert.equal(staged.manifest.sources[0].verification.status, 'owner-authorized');
  assert.match(staged.manifest.sources[0].authority, /^Owner decision by test owner/);
  assert.deepEqual(staged.manifest.sources[0].integrity.matched, ['bytes', 'sha256', 'gitBlobSha1']);
  assert.match(staged.manifest.sources[0].verification.notes[0], /claimed licence "Public Domain"/);
});

test('Mutopia licences: page-only evidence, and restricted, ported or mismatched wording held for review', () => {
  for (const candidate of discoverMutopiaLock()) {
    assert.ok(['public_domain', 'creative_commons'].includes(candidate.rightsClass), candidate.id);
    assert.ok(!candidate.licence.conditions.includes('review-required'), candidate.id);
    assert.equal(candidate.licence.statedBy, MUTOPIA_LOCKED_STATEMENT);
  }
  const page = (licence: string) => `<h2>Example</h2><h4>by A. Composer (1800–1850)</h4>
<table><tr><td><b>Instrument(s):</b> Piano</td></tr><tr><td><b>Copyright:</b> <a href="x">${licence}</a></td></tr></table>
<td><a href="https://www.mutopiaproject.org/ftp/A/b/b.mid">MIDI file</a></td>`;
  const pd = parsePiecePage(page('Public Domain'), 9);
  assert.equal(pd.candidate.licence.statedBy, MUTOPIA_PAGE_STATEMENT);
  assert.match(pd.candidate.verification.evidence[0].note, /^Page only, LilyPond header not checked/);
  assert.equal(pd.pick?.licenseKey, 'publicdomain');

  const nc = parsePiecePage(page('Creative Commons Attribution-NonCommercial-ShareAlike 4.0'), 9);
  assert.deepEqual([nc.candidate.rightsClass, nc.candidate.licence.spdx, nc.pick], ['other_licensed', 'CC-BY-NC-SA-4.0', null]);
  assert.ok(nc.candidate.licence.conditions.includes('noncommercial') && nc.candidate.licence.conditions.includes('share-alike'));
  const nd = mutopiaLicence(null, 'Creative Commons Attribution-NoDerivs 3.0', MUTOPIA_PAGE_STATEMENT);
  assert.deepEqual([nd.rightsClass, nd.licence.spdx, nd.licence.conditions.includes('no-derivatives')], ['other_licensed', 'CC-BY-ND-3.0', true]);

  const ported = parsePiecePage(page('Creative Commons Attribution 3.0 Germany'), 9);
  assert.deepEqual([ported.candidate.rightsClass, ported.candidate.licence.spdx, ported.pick], ['unclassified', null, null]);
  assert.ok(ported.candidate.licence.conditions.includes('review-required'));
  assert.equal(mutopiaLicence(null, 'Some other licence', MUTOPIA_PAGE_STATEMENT).rightsClass, 'unclassified');
  const mismatch = mutopiaLicence('cca', 'Creative Commons Attribution-ShareAlike 3.0', MUTOPIA_LOCKED_STATEMENT);
  assert.deepEqual([mismatch.rightsClass, mismatch.licence.spdx], ['unclassified', null]);
  assert.match(mismatch.licence.statedBy, /listing key cca does not match/);
  assert.equal(mutopiaLicence('cca', 'Creative Commons Attribution-NonCommercial 4.0', MUTOPIA_LOCKED_STATEMENT).rightsClass, 'unclassified');
  assert.deepEqual(mutopiaLicence('ccasa', 'Creative Commons Attribution-ShareAlike 4.0', MUTOPIA_LOCKED_STATEMENT).licence.spdx, 'CC-BY-SA-4.0');
});

test('tactilegalactic catalogue records stay claims, with category filtering and a reported limit', async () => {
  const tactile = registry.github.find(s => s.id === 'tactilegalactic')!;
  assert.equal(tactile.commit, '09b39605e6654f3e71756ce19c1b505d63f90054');
  const sakura = {
    id: 'dittrich-sakura', title: 'Sakura — Cherry Blossoms', composer: 'Traditional Japanese; arranged by Rudolf Dittrich',
    categories: ['classical piano'], description: 'Solo piano · Dittrich’s 1894 Japanese folk-song arrangement.', file: 'dittrich-sakura.mid',
    provenance: {
      provider: 'Daisyfield Music Archive', sourceUrl: 'https://www.daisyfield.com/music/htm/japan/Sakura.htm', sourceVersion: '2006-09-24',
      downloadUrl: 'https://www.daisyfield.com/music/jpm/mid/NGS04-Sakura-Piano.mid', retrievedAt: '2026-09-09T11:09:08+00:00',
      contributor: 'Tom Potter', license: 'Public Domain', licenseUrl: 'https://www.daisyfield.com/music/jpm/pdf/NGS04-Sakura-Piano.pdf',
      licenseEvidence: 'The linked score explicitly states that Tom Potter donates this transcription to the public domain.',
      licenseScope: 'The underlying historical edition and Potter’s own Finale transcription and MIDI export.',
      changes: 'None; unchanged MIDI downloaded from the contributor’s own archive.',
      sha256: 'ece62568ad07c1c05f3775599bb0498aee4199d81c9897f010ff1065af457882', bytes: 7245,
      sourceEdition: 'Rudolf Dittrich, Nippon Gakufu, Breitkopf & Härtel, Leipzig, 1894.', evidenceFile: 'evidence/daisyfield-editions.json',
    },
  };
  const mountain = {
    ...sakura, id: 'mutopia-1888', title: 'In the Hall of the Mountain King — Op. 46, No. 4', composer: 'E. Grieg', file: 'mutopia-1888.mid',
    description: 'Piano reduction; Mutopia edition.',
    provenance: { ...sakura.provenance, provider: 'Mutopia Project', sourceUrl: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1888',
      contributor: 'Coyau', license: 'Public Domain', sha256: grieg.sha256, bytes: grieg.bytes, evidenceFile: undefined, sourceEdition: undefined },
  };
  const anthem = { ...sakura, id: 'example-anthem', title: 'Example Anthem', composer: 'Anonymous', categories: ['national anthem'],
    file: 'example-anthem.mid', provenance: { ...sakura.provenance, license: 'CC0-1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' } };
  const unsafe = { ...sakura, id: 'unsafe', file: '../escape.mid' };
  const data = [sakura, mountain, anthem, unsafe];
  const locked = new Map(readMutopiaLock().map(p => [p.sha256, p]));
  const notices: string[] = [];

  const [candidate] = tactileCandidates(tactile, data, { collection: 'Classical Piano', query: 'sakura', notice: m => notices.push(m) }, locked);
  assert.deepEqual([candidate.title, candidate.composer, candidate.arranger, candidate.rightsClass, candidate.verification.status, candidate.authority.download],
    ['Sakura — Cherry Blossoms', 'Traditional Japanese; arranged by Rudolf Dittrich', null, 'unclassified', 'mirror-claim', false]);
  assert.deepEqual([candidate.licence.status, candidate.licence.scope, candidate.licence.name, candidate.licence.spdx], ['claimed', 'file', 'Public Domain', null]);
  assert.match(candidate.attribution!, /Tom Potter \(Daisyfield Music Archive\)/);
  assert.equal(candidate.downloadUrl, 'https://raw.githubusercontent.com/tactilegalactic/public-domain-midi/09b39605e6654f3e71756ce19c1b505d63f90054/midi/dittrich-sakura.mid');
  assert.equal(checkDownloadUrl(candidate.downloadUrl!, githubRules(tactile)).href, candidate.downloadUrl);
  assert.deepEqual(candidate.expected, { sha256: sakura.provenance.sha256, bytes: 7245 });
  assert.deepEqual(candidate.verification.evidence.map(e => e.kind), ['catalog-record', 'upstream-page', 'upstream-licence', 'upstream-download', 'evidence-file']);
  assert.match(candidate.verification.notes.join(' '), /composer field also carries arrangement/);
  assert.match(notices[0], /1 of 4 catalogue records do not match/);

  const all = tactileCandidates(tactile, data, { limit: 1, notice: m => notices.push(m) }, locked);
  assert.equal(all.length, 1);
  assert.match(notices.at(-1)!, /Showing 1 of 3 matching/);
  const [grieg1888] = tactileCandidates(tactile, data, { query: 'mountain king' }, locked);
  assert.deepEqual(grieg1888.related, ['mutopia:1888']);
  assert.match(grieg1888.verification.notes.join(' '), /SHA-256 equals locked .* \(Mutopia 1888\)/);
  const [anthemLead] = tactileCandidates(tactile, data, { collection: 'national anthem' }, locked);
  assert.deepEqual([anthemLead.licence.spdx, anthemLead.rightsClass], ['CC0-1.0', 'unclassified']);
  assert.match(anthemLead.verification.notes.join(' '), /Not catalogued as piano/);
  assert.throws(() => tactileCandidates(tactile, data, { collection: 'jazz' }, locked), /Unknown category "jazz"\. Categories: classical piano, national anthem/);
  assert.throws(() => tactileCandidates(tactile, { records: data }, {}, locked), DiscoveryError);

  const catalog = `https://raw.githubusercontent.com/tactilegalactic/public-domain-midi/${tactile.commit}/catalog.json`;
  const net = fakeFetch({ [catalog]: () => Response.json(data) });
  const lines: string[] = [];
  const code = await run(['discover', '--online', '--source', 'github', '--github', 'tactilegalactic', '--collection', 'classical piano', '--query', 'dittrich'],
    { fetch: net.impl, stdout: l => lines.push(l), stderr: l => lines.push(l) });
  assert.equal(code, 0);
  assert.deepEqual(net.calls, [catalog]);
  assert.match(lines.join('\n'), /Sakura — Cherry Blossoms[\s\S]*verification: mirror-claim \| download: lead only[\s\S]*1 candidate\(s\); 0 with download authority/);
});

test('adapters report title, composer, arranger, URLs, format, licence scope and verification from real formats', () => {
  const locked = discoverMutopiaLock('bach aria bwv 515').find(c => c.id === 'mutopia:78')!;
  assert.deepEqual([locked.expected?.sha256, locked.authority.download, locked.verification.status], [bach.sha256, true, 'publisher-locked']);
  const zip = lockCandidate(276);
  assert.deepEqual([zip.downloadUrl, zip.authority.download], [null, false]);

  const page = `<h2>In the Hall of the Mountain King</h2>
        <h4>by E. Grieg (1843–1907)</h4>
<table class="table table-bordered result-table"><tr><td><b>Instrument(s):</b> Piano</td>
<td><b>Style:</b> Classical</td></tr>
<tr><td>&nbsp;</td>
<td><b>Arranger(s):</b> Edvard Grieg</td></tr>
<tr><td><b>Opus:</b> Op. 46, No. 4</td>
<td><b>Date of composition:</b> 1874</td></tr>
<tr><td><b>Source:</b> The University Society, 1918</td>
<td><b>Copyright:</b> <a href="../legal.html#publicdomain">Public Domain</a>
 &nbsp;&nbsp;&nbsp;<a href="http://creativecommons.org/licenses/publicdomain/"><img src="../images/cc.primary.nrr.gif" alt="CC: No rights reserved" /></a></td></tr>
<tr><td><b>Music ID Number:</b> Mutopia-2013/12/07-1888</td></tr></table>
<td><a href="https://www.mutopiaproject.org/ftp/GriegE/O46/Dans_l_antre_du_roi_de_la_montagne/Dans_l_antre_du_roi_de_la_montagne.mid">MIDI file</a></td>
<td><b>Maintainer:</b> Coyau</td>`;
  const parsed = parsePiecePage(page, 1888);
  assert.deepEqual([parsed.candidate.composer, parsed.candidate.arranger, parsed.candidate.rightsClass, parsed.candidate.downloadUrl],
    ['E. Grieg', 'Edvard Grieg', 'public_domain', grieg.midUrl]);
  assert.equal(parsed.candidate.authority.download, false);
  assert.equal(parsed.pick?.ftpPath, 'GriegE/O46/Dans_l_antre_du_roi_de_la_montagne/Dans_l_antre_du_roi_de_la_montagne');
  const violin = parsePiecePage(page.replace('Piano</td>', 'Violin</td>').replace('Public Domain</a>', 'Creative Commons Attribution 3.0</a>'), 1);
  assert.match(violin.candidate.verification.notes[0], /Not a keyboard edition/);
  assert.deepEqual([violin.candidate.licence.spdx, violin.candidate.licence.conditions.includes('attribution')], ['CC-BY-3.0', true]);

  const [collection] = marmoooCollectionCandidates(marmooo, [
    { id: 'piano-midi.de', name: 'piano-midi.de', status: 'OPEN', license: 'CC-BY-SA-3.0-DE', web: 'http://www.piano-midi.de/' },
  ]);
  assert.deepEqual([collection.kind, collection.downloadUrl, collection.licence.scope, collection.licence.status], ['collection', null, 'collection', 'claimed']);
  const [liszt] = marmoooFileCandidates(marmooo, { id: 'piano-midi.de', license: 'CC-BY-SA-3.0-DE', web: 'http://www.piano-midi.de/' },
    [{ title: 'Love dreams', composer: 'Franz Liszt', opus: 'No. 3', file: 'piano-midi.de/liz_liebestraum.mid' }], 'liszt');
  assert.deepEqual([liszt.title, liszt.rightsClass, liszt.licence.spdx, liszt.authority.download], ['Love dreams, No. 3', 'unclassified', 'CC-BY-SA-3.0-DE', false]);
  assert.match(liszt.downloadUrl!, /^https:\/\/raw\.githubusercontent\.com\/marmooo\/classical-midi-db\/6847e718a9255162300cd21d2e6d2f9456aed541\/docs\/piano-midi\.de\/liz_liebestraum\.mid$/);
  assert.throws(() => ladogerCandidate(ladoger, 'data/items/x.json', { ...ladogerItem, local_score_path: '../x.mid' }, ladogerBlobs, new Map()), PolicyError);

  const meta = (value: string) => ({ value });
  const [commons] = commonsCandidates([{
    title: 'File:Example.mid',
    imageinfo: [{
      url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Example%2C_No._1.mid?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=original',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Example.mid',
      sha1: 'a'.repeat(40), size: 1200, mime: 'audio/midi',
      extmetadata: { LicenseShortName: meta('CC BY-SA 4.0'), LicenseUrl: meta('https://creativecommons.org/licenses/by-sa/4.0'), Artist: meta('<a href="x">Uploader</a>') },
    }],
  }, { title: 'File:Recording.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/x.ogg', descriptionurl: 'https://commons.wikimedia.org/x', sha1: 'b'.repeat(40), size: 1, mime: 'audio/ogg' }] }]);
  assert.deepEqual([commons.rightsClass, commons.licence.spdx, commons.attribution, commons.expected, commons.authority.download],
    ['creative_commons', 'CC-BY-SA-4.0', 'Uploader', { sha1: 'a'.repeat(40), bytes: 1200 }, false]);
  assert.equal(commons.downloadUrl, 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Example%2C_No._1.mid');
  assert.equal(checkDownloadUrl(commons.downloadUrl!, COMMONS_RULES).href, commons.downloadUrl);
  const tracked = commonsDownloadUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/Example.mid?utm_source=x&download=1');
  assert.throws(() => checkDownloadUrl(tracked, COMMONS_RULES), PolicyError);
  assert.ok(commons.licence.conditions.includes('share-alike'));
  assert.equal(commonsRights('CC BY-NC-SA 4.0', null).rightsClass, 'other_licensed');
  assert.deepEqual(commonsRights('Public domain', null).licence.conditions, ['jurisdiction-specific']);

  const entry = {
    id: 'example-grant', title: 'Example', composer: null, arranger: null, downloadUrl: 'https://example.org/scores/example.mid',
    sourceUrl: 'https://example.org/scores/', licence: { ...lockCandidate(78).licence, statedBy: 'publisher letter' }, attribution: 'Example',
    rightsClass: 'other_licensed', expected: { sha256: bach.sha256 },
    authorization: { grantedBy: 'Example Publisher', recordedBy: 'content owner', recordedAt: '2027-01-01', scope: 'staging for review',
      evidence: [{ kind: 'written-permission', url: 'https://example.org/permission', note: 'Grant for this file.' }] },
  };
  assert.deepEqual(discoverAuthorized([entry]).map(c => [c.verification.status, c.authority.download]), [['owner-authorized', true]]);
  assert.throws(() => authorizedEntrySchema.parse({ ...entry, downloadUrl: 'http://example.org/scores/example.mid' }));
  assert.throws(() => authorizedEntrySchema.parse({ ...entry, authorization: { ...entry.authorization, evidence: [] } }));
  assert.throws(() => authorizedEntrySchema.parse({ ...entry, rightsClass: 'unclassified' }));

  const folder = join(work, 'local');
  mkdirSync(join(folder, 'nested'), { recursive: true });
  writeFileSync(join(folder, 'nested', 'Aria.MID'), bachBytes);
  writeFileSync(join(folder, 'notes.txt'), 'not music');
  const found = discoverLocal(folder, { researchOnly: true });
  assert.deepEqual(found.map(c => [c.title, c.rightsClass, c.licence.conditions, c.downloadUrl]), [['Aria', 'research_only', ['research-only'], null]]);
});

test('Commons API error bodies are reported as retryable failures, never as an empty search', async () => {
  const busy = (async () => Response.json({ error: { code: 'cirrussearch-too-busy-error', info: 'Search is currently too busy.' } })) as typeof fetch;
  await assert.rejects(searchCommons('Grieg', { fetch: busy, sleep: noSleep }),
    (e: unknown) => e instanceof DiscoveryError && e.transient && /cirrussearch-too-busy-error/.test(e.message));
  const lines: string[] = [];
  assert.equal(await run(['discover', '--online', '--source', 'commons', '--query', 'Grieg'], { fetch: busy, stdout: l => lines.push(l), stderr: l => lines.push(l) }), 3);
  assert.match(lines.join('\n'), /transient discovery: .*too-busy/);
  const empty = (async () => Response.json({ batchcomplete: true, query: { searchinfo: { totalhits: 0 }, search: [] } })) as typeof fetch;
  assert.deepEqual(await searchCommons('no such piece', { fetch: empty, sleep: noSleep }), []);
});

test('CLI stages an approved publisher file end to end and refuses leads', async () => {
  const out = freshDir();
  const lines: string[] = [];
  const errors: string[] = [];
  const io = { stdout: (l: string) => lines.push(l), stderr: (l: string) => errors.push(l), sleep: noSleep };
  const net = fakeFetch({ [bach.midUrl]: midi(bachBytes) });
  assert.equal(await run(['discover', '--source', 'mutopia', '--query', 'bach aria', '--json'], io), 0);
  assert.ok(JSON.parse(lines.pop()!).candidates.some((c: Candidate) => c.id === 'mutopia:78'));
  assert.equal(await run(['fetch', 'mutopia:78', '--out', out], { ...io, fetch: net.impl }), 0, errors.join('\n'));
  assert.match(lines.pop()!, /^staged: [0-9a-f]{64} \(1024 bytes/);
  assert.deepEqual(readFileSync(join(out, 'original', `${bach.sha256}.mid`)), bachBytes);
  assert.equal(await run(['list', '--out', out], io), 0);
  assert.match(lines.pop()!, /^1 staged file/);
  assert.equal(await run(['import', join(REPO_ROOT, grieg.file), '--out', out, '--json'], io), 0);
  assert.equal(JSON.parse(lines.pop()!)[0].manifest.rights.effectiveClass, 'user_imported');

  const saved = join(work, 'candidates.json');
  writeFileSync(saved, JSON.stringify({ schemaVersion: 1, generatedAt: 'now', candidates: [mirror()] }));
  const blocked = fakeFetch({});
  assert.equal(await run(['fetch', mirror().id, '--candidates', saved, '--out', out], { ...io, fetch: blocked.impl }), 2);
  assert.match(errors.pop()!, /^no-approval/);
  assert.equal(blocked.calls.length, 0);
  const failing = fakeFetch({ [bach.midUrl]: () => new Response('busy', { status: 503 }) });
  assert.equal(await run(['fetch', 'mutopia:78', '--out', freshDir(), '--retries', '1'], { ...io, fetch: failing.impl }), 3);
  assert.equal(await run(['fetch', 'mutopia:999999', '--out', out], io), 2);
});

const python = midoPython();
test('Mido cross-check agrees with the production reader on real and edge-case MIDI', { skip: python ? false : 'Mido venv not installed' }, () => {
  const edge = join(work, 'edge.mid');
  // Overlapping same-pitch presses, velocity-zero release, zero-length note, unmatched release,
  // unreleased note, mid-file tempo change, program change and pitch bend.
  writeFileSync(edge, smf([
    0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 0, 0xc0, 19,
    0, 0x90, 60, 80, 48, 0x90, 60, 70, 48, 0x80, 60, 10, 96, 0x90, 60, 0,
    0, 0x90, 62, 50, 0, 0x80, 62, 0, 0, 0x80, 64, 0,
    0, 0xff, 0x51, 3, 0x03, 0xd0, 0x90, 0, 0xe0, 0x1c, 0x3f, 48, 0x90, 67, 90, 48, 0x80, 67, 0, 0, 0x90, 72, 40,
    0, 0xff, 0x2f, 0,
  ], [0, 0xff, 0x03, 4, 76, 101, 102, 116, 0, 0x91, 48, 60, 96, 0x81, 48, 0, 0, 0xff, 0x2f, 0]));
  for (const path of [join(REPO_ROOT, bach.file), join(REPO_ROOT, grieg.file), edge]) {
    const bytes = readFileSync(path);
    const song = parseMusicFile({ id: 'crosscheck', name: 'file.mid', bytes });
    const dump = runMido(path, python);
    const report = compareMido(song, dump);
    assert.ok(report.ok, JSON.stringify(report.checks.filter(c => !c.ok), null, 2));
    assert.equal(report.counts.keyflowNotes, dump.notes.length);
    if (path === edge) {
      assert.deepEqual(dump.dropped, { zeroLength: 0, unreleased: 1, unmatchedReleases: 1 });
      assert.equal(dump.notes.filter(n => n.endTick === n.startTick).length, 1);
    }
    const shifted = structuredClone(dump);
    shifted.notes[0].endTick += 1;
    shifted.tempos[0].microsecondsPerQuarter += 1;
    const failed = compareMido(song, shifted).checks.filter(c => !c.ok).map(c => c.name);
    assert.ok(failed.includes('notes.ticks') && failed.includes('tempos'), failed.join());
  }
});
