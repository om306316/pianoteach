import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { fakeFetch, type Reply } from '../../tests/fake-fetch';
import { layeredMidi, midi, smf } from '../../tests/music-fixtures';
import { DuplicateMidiError, type LibraryPiece } from '../contracts';
import { importDraft } from './draft';
import { createDownloads, dispositionName, type CachedRecord, type MidiCache } from './downloads';
import { createHttp } from './http';
import { createFavourites } from './store';
import type { MidiSearchProvider, MidiSearchResult } from './types';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const files: MidiSearchProvider = {
  id: 'files', name: 'Files', hosts: ['files.example.org'], paths: [/^https:\/\/files\.example\.org\/[a-z]+\.mid$/], spacingMs: 0, pagination: 'none',
  search: async () => [],
  getDownloadInfo: async result => result.directDownloadUrl
    ? { url: result.directDownloadUrl, fileName: `${result.title}.mid`, expectedBytes: result.fileSizeBytes, checksums: result.checksums }
    : null,
};
const result = (name: string, extra: Partial<MidiSearchResult> = {}): MidiSearchResult => ({
  id: `files:${name}`, providerId: 'files', providerName: 'Files', title: `Piece ${name}`, format: 'midi',
  sourcePageUrl: `https://files.example.org/pages/${name}`, directDownloadUrl: `https://files.example.org/${name}.mid`,
  downloadable: true, previewAvailable: true, accessMethod: 'documented_api', metadataConfidence: 'medium',
  licence: 'CC BY 4.0', attribution: `Piece ${name} · Editor · CC BY 4.0`, usageRestrictions: ['Credit the creator when sharing.'], ...extra,
});

function memoryCache() {
  const stored = new Map<string, Uint8Array>();
  const cache: MidiCache = {
    write: async (key, bytes) => { stored.set(key, bytes.slice()); },
    read: async key => stored.get(key),
    remove: async key => { stored.delete(key); },
    sweep: async keep => { for (const key of [...stored.keys()]) if (!keep.has(key)) stored.delete(key); },
  };
  return { cache, stored };
}

function engine(routes: Record<string, Reply | Reply[]>, options: Partial<Parameters<typeof createDownloads>[0]> = {}) {
  const seen = new Map<string, number>();
  const { fetcher, calls } = fakeFetch(url => {
    const name = /\/([a-z]+)\.mid$/.exec(url)?.[1] ?? '';
    const reply = routes[name];
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    return Array.isArray(reply) ? reply[Math.min(count, reply.length - 1)] : reply;
  });
  const downloads = createDownloads({ http: createHttp(fetcher), providers: [files], retryDelayMs: 1, ...options });
  return { downloads, calls };
}
const midiReply = (bytes: Uint8Array, extra: Reply = {}): Reply => ({ body: bytes, headers: { 'content-type': 'audio/midi' }, ...extra });
const settle = () => new Promise(resolve => setTimeout(resolve, 5));

test('a checked original keeps KeyFlow timing, notes, channels and pedals; the draft carries full provenance', async () => {
  const { downloads, calls } = engine({ layered: midiReply(layeredMidi, { headers: {
    'content-type': 'audio/midi', 'content-disposition': 'attachment; filename="Layered &amp; Pedal.mid"',
  } }) });
  const item = result('layered');
  const file = await downloads.start(item);
  assert.equal(calls.length, 1);
  assert.deepEqual(file.bytes, layeredMidi);
  assert.equal(file.sha256, sha(layeredMidi));
  assert.equal(file.fileName, 'Layered & Pedal.mid');
  assert.deepEqual(file.song.tempoChanges, [{ startBeat: 0, tempo: 120 }, { startBeat: 3, tempo: 60 }]);
  assert.equal(file.song.tracks[1].pedals?.length, 2);
  assert.equal(file.song.tracks[0].notes[0].durationBeats, 0.125);
  assert.equal(file.song.tracks[0].notes[0].velocity, 90);
  assert.deepEqual([file.facts.notes, file.facts.tracks, file.facts.hands], [6, 2, 'two']);
  assert.equal(file.title, 'Piece layered');
  assert.deepEqual(downloads.get(item.id), { phase: 'ready', file });

  const { song, originalMidi, rights } = importDraft(item, file, []);
  assert.deepEqual(originalMidi, layeredMidi);
  assert.notEqual(originalMidi, file.bytes);
  assert.equal(rights.personalUseAttested, false);
  assert.equal(rights.commercialUse, 'unknown');
  assert.equal(rights.attribution, 'Piece layered · Editor · CC BY 4.0');
  assert.deepEqual(rights.discovery, {
    sourceUrl: 'https://files.example.org/pages/layered', publisher: 'Files', title: 'Piece layered', license: 'CC BY 4.0',
    verification: 'source_statement', provider: 'files', fileName: 'Layered & Pedal.mid', downloadUrl: 'https://files.example.org/layered.mid',
    retrievedAt: file.retrievedAt, sha256: file.sha256, access: 'documented_api', restrictions: ['Credit the creator when sharing.'],
  });
  assert.throws(() => importDraft(item, file, [song as LibraryPiece]), DuplicateMidiError);
  assert.equal(importDraft({ ...item, licence: undefined }, file, []).rights.discovery?.license, 'No licence stated');
});

test('web pages, other file types, invalid and empty MIDI are refused with clear reasons', async () => {
  const noNotes = smf([0, 0xff, 0x2f, 0]);
  const { downloads } = engine({
    html: { body: '<!doctype html><html>Please log in</html>', headers: { 'content-type': 'text/html' } },
    json: { body: ' {"error":"rate"}', headers: { 'content-type': 'application/octet-stream' } },
    pdf: { body: midi, headers: { 'content-type': 'application/pdf' } },
    junk: midiReply(new TextEncoder().encode('RIFF....RMIDdata')),
    bad: midiReply(Uint8Array.of(0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, 4, 0, 0x90, 60)),
    empty: midiReply(noNotes),
    zero: midiReply(new Uint8Array(0)),
  });
  const codes: Record<string, string> = {};
  for (const name of ['html', 'json', 'pdf', 'junk', 'bad', 'empty', 'zero']) {
    await downloads.start(result(name)).catch(() => undefined);
    const state = downloads.get(`files:${name}`);
    assert.equal(state?.phase, 'failed', name);
    if (state?.phase === 'failed') codes[name] = state.code;
  }
  assert.deepEqual(codes, { html: 'web_page', json: 'web_page', pdf: 'wrong_type', junk: 'not_midi', bad: 'truncated', empty: 'no_notes', zero: 'empty' });
});

test('size, truncation and checksum checks run before parsing; truncated downloads are retried once', async () => {
  const sha1 = createHash('sha1').update(midi).digest('hex');
  const { downloads, calls } = engine({
    big: { body: 'x', headers: { 'content-length': String(64 * 1024 * 1024) } },
    short: midiReply(midi.slice(0, 20)),
    long: midiReply(midi),
    sum: midiReply(midi),
    good: midiReply(midi),
  });
  await assert.rejects(downloads.start(result('big')), /too large/);
  await assert.rejects(downloads.start(result('short', { fileSizeBytes: midi.length })), /ended early/);
  assert.equal(calls.filter(call => call.url.endsWith('/short.mid')).length, 2, 'a cut-off file is fetched again once');
  assert.deepEqual(downloads.get('files:short'), { phase: 'failed', code: 'truncated', message: 'The download ended early. Try again.', retryable: true });
  await assert.rejects(downloads.start(result('long', { fileSizeBytes: midi.length - 1 })), /differs from the source record/);
  await assert.rejects(downloads.start(result('sum', { checksums: { sha1: '0'.repeat(40) } })), /differs from the source record/);
  const ok = await downloads.start(result('good', { fileSizeBytes: midi.length, checksums: { sha1 } }));
  assert.equal(ok.verified, 'sha1');
});

test('double taps share one request; identical bytes from another result are marked; unsupported results never fetch', async () => {
  const { downloads, calls } = engine({ one: midiReply(midi), two: midiReply(midi) });
  const first = downloads.start(result('one'));
  assert.equal(downloads.start(result('one')), first);
  await first;
  assert.equal(calls.length, 1);
  assert.equal(await downloads.start(result('one')), await first, 'a ready file is reused');
  const twin = await downloads.start(result('two'));
  assert.equal(twin.sameAs, 'files:one');
  await assert.rejects(downloads.start(result('page', { downloadable: false, directDownloadUrl: undefined })), /source page/);
  await assert.rejects(downloads.start({ ...result('other'), providerId: 'unknown' }), /source page/);
  await assert.rejects(downloads.start(result('evil', { directDownloadUrl: 'https://evil.example.com/evil.mid' })), /Unsupported source address/);
  assert.equal(calls.length, 2);
});

test('network failures retry, slow downloads time out, rate limits pause the host, and cancel clears the state', async () => {
  const { downloads, calls } = engine({
    slow: { hang: true },
    busy: { status: 429, headers: { 'retry-after': '30' } },
    later: midiReply(midi),
    stop: { hang: true },
  }, { timeoutMs: 30, retries: 1 });
  // The first attempt finds the device offline; the retry succeeds.
  let offline = true;
  const flaky = createDownloads({
    http: createHttp(fakeFetch(() => (offline ? (offline = false, undefined) : midiReply(midi))).fetcher), providers: [files], retryDelayMs: 1,
  });
  assert.equal((await flaky.start(result('flaky'))).sha256, sha(midi));

  await assert.rejects(downloads.start(result('slow')), /took too long/);
  assert.equal(calls.filter(call => call.url.endsWith('/slow.mid')).length, 2);
  assert.deepEqual(downloads.get('files:slow'), { phase: 'failed', code: 'timeout', message: 'The download took too long.', retryable: true });

  const pending = downloads.start(result('stop'));
  await settle();
  assert.equal(downloads.get('files:stop')?.phase, 'downloading');
  downloads.cancel('files:stop');
  await assert.rejects(pending, /Cancelled/);
  assert.equal(downloads.get('files:stop'), undefined);

  await assert.rejects(downloads.start(result('busy')), /busy/);
  const busy = downloads.get('files:busy');
  assert.ok(busy?.phase === 'failed' && busy.code === 'rate_limited' && busy.retryable);
  await assert.rejects(downloads.start(result('later')), /Paused for \d+s/);
  assert.equal(calls.filter(call => call.url.endsWith('/later.mid')).length, 0, 'no request while the host is cooling down');
});

test('concurrency is limited and queued downloads can be cancelled before they start', async () => {
  const { downloads, calls } = engine({ a: { hang: true }, b: { hang: true }, c: midiReply(midi) }, { concurrency: 2 });
  const a = downloads.start(result('a'));
  const b = downloads.start(result('b'));
  const c = downloads.start(result('c'));
  await settle();
  assert.equal(calls.length, 2);
  assert.equal(downloads.get('files:c')?.phase, 'queued');
  downloads.cancel('files:c');
  await assert.rejects(c, /Cancelled/);
  downloads.cancelAll();
  await Promise.allSettled([a, b]);
  assert.equal(calls.length, 2);
});

test('completed downloads are cached across restarts, checked again before reuse, and dropped after import', async () => {
  const { cache, stored } = memoryCache();
  let saved: CachedRecord[] = [];
  const records = { load: async () => saved, save: async (next: CachedRecord[]) => { saved = next; } };
  const first = engine({ keep: midiReply(midi), gone: midiReply(layeredMidi) }, { cache, records });
  const file = await first.downloads.start(result('keep'));
  await first.downloads.start(result('gone'));
  await settle();
  assert.deepEqual([...stored.keys()].sort(), [sha(midi), sha(layeredMidi)].sort());
  assert.deepEqual(saved.map(r => r.resultId), ['files:keep', 'files:gone']);

  first.downloads.drop('files:gone');
  await settle();
  assert.equal(first.downloads.get('files:gone')?.phase, 'ready', 'imported results still show as done');
  assert.deepEqual([...stored.keys()], [sha(midi)]);

  const second = engine({}, { cache, records });
  assert.deepEqual(await second.downloads.cached(), ['files:keep']);
  const again = await second.downloads.start(result('keep'));
  assert.equal(second.calls.length, 0, 'reused without the network');
  assert.equal(again.sha256, file.sha256);

  stored.set(sha(midi), layeredMidi);
  const third = engine({ keep: midiReply(midi) }, { cache, records });
  await third.downloads.start(result('keep'));
  assert.equal(third.calls.length, 1, 'a cached copy that no longer matches is fetched again');

  saved = [{ ...saved[0], retrievedAt: 0 }];
  stored.set('stray', midi);
  const fourth = engine({}, { cache, records, clock: { now: () => 8 * 24 * 60 * 60_000 } });
  assert.deepEqual(await fourth.downloads.cached(), []);
  assert.equal(stored.size, 0, 'expired and stray files are swept');
});

test('erasing local data stops downloads and removes every cached copy, record and favourite', async () => {
  const { cache, stored } = memoryCache();
  let saved: CachedRecord[] = [];
  const records = { load: async () => saved, save: async (next: CachedRecord[]) => { saved = next; } };
  const { downloads } = engine({ keep: midiReply(midi), stop: { hang: true } }, { cache, records });
  await downloads.start(result('keep'));
  await settle();
  stored.set('stray', layeredMidi);
  const pending = downloads.start(result('stop'));
  await settle();
  assert.equal(downloads.get('files:stop')?.phase, 'downloading');
  await downloads.clear();
  await assert.rejects(pending, /Cancelled/);
  assert.deepEqual([downloads.get('files:keep'), downloads.get('files:stop'), saved, stored.size], [undefined, undefined, [], 0]);
  assert.deepEqual(await downloads.cached(), []);

  let text: string | undefined;
  const favourites = createFavourites({ read: async () => text, write: async (next: string) => { text = next; } });
  await favourites.toggle(result('old'));
  text = undefined;
  favourites.forget();
  assert.deepEqual(favourites.list(), []);
  await favourites.toggle(result('new'));
  assert.deepEqual(JSON.parse(text!).map((f: { id: string }) => f.id), ['files:new'], 'an erased favourite is not written back');
});

test('file names: RFC 6266, entities and paths removed, MIDI extension enforced', () => {
  assert.equal(dispositionName("attachment; filename*=UTF-8''F%C3%BCr%20Elise.mid", 'x'), 'Für Elise.mid');
  assert.equal(dispositionName('attachment; filename="Tum Hi Ho &amp; More.mid"', 'x'), 'Tum Hi Ho & More.mid');
  assert.equal(dispositionName('attachment; filename="../../etc/passwd"', 'x'), 'passwd.mid');
  assert.equal(dispositionName(undefined, 'C:\\temp\\song.kar'), 'song.mid');
  assert.equal(dispositionName('inline', 'Song.MIDI'), 'Song.MIDI');
  assert.equal(dispositionName('attachment; filename=""', ''), 'download.mid');
});

test('favourites keep a sanitised snapshot and survive reloads', async () => {
  let text: string | undefined = '[{"id":"files:x","providerId":"files","title":"Old","accessMethod":"bogus","downloadable":"yes"},{"bad":1}]';
  const store = { read: async () => text, write: async (next: string) => { text = next; } };
  const favourites = createFavourites(store, { now: () => 42 });
  await favourites.load();
  assert.deepEqual(favourites.list().map(f => [f.id, f.accessMethod, f.downloadable]), [['files:x', 'unknown', false]]);
  await favourites.toggle(result('fav'));
  assert.ok(favourites.has('files:fav'));
  assert.equal(favourites.list()[0].savedAt, 42);
  const reloaded = createFavourites(store);
  await reloaded.load();
  assert.deepEqual(reloaded.list().map(f => f.id), ['files:fav', 'files:x']);
  await reloaded.toggle(result('fav'));
  assert.equal(reloaded.has('files:fav'), false);
});
