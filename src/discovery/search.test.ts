import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { layeredMidi } from '../../tests/music-fixtures';
import { DuplicateMidiError } from '../contracts';
import { MAX_BYTES } from '../music/common';
import { canCheck, checkMidi, comparison } from './download';
import { browserSearches, browserUrl, groupResults, queryFor, type MidiResult } from './model';
import { metadataReader, midiHost, readResponse, type RequestFile } from './network';
import {
  animeMidi, archive, commons, kenzie, mutopia, pianoSheets, repositorySearch, reviewedCanon, wiby, type MidiSearchProvider,
} from './providers';
import { createSearch, type SearchReport } from './search';

const signal = new AbortController().signal;
const file = 'https://www.mutopiaproject.org/ftp/Composer/Title/Title.mid';
const direct: MidiResult = {
  id: 'publisher:1', title: 'Test piece', sourceName: 'Mutopia', format: 'midi', access: 'direct',
  sourceUrl: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1', downloadUrl: file,
  licence: 'Public Domain', licenceStatus: 'unverified',
};
const body = (value: unknown) => async () => JSON.stringify(value);
function reply(data: string | Uint8Array, init?: ResponseInit): RequestFile {
  return async url => {
    const response = new Response(typeof data === 'string' ? data : new Uint8Array(data), init);
    return { url, redirected: false, status: response.status, headers: response.headers, body: response.body };
  };
}

test('franchise context disambiguates repeated titles and browser searches are not results', async () => {
  const query = queryFor('Again — Your Lie in April piano MIDI download');
  assert.equal(query.web, '"again" "your lie in april" piano MIDI download');
  assert.equal(queryFor("Mariage d’Amour").phrase, queryFor("Mariage d'Amour").phrase);
  assert.throws(() => queryFor('MIDI file'), /title/);
  const [match] = await kenzie.search(query, body({
    content: '<h2>Shigatsu wa Kimi no Uso:</h2><h5>Again</h5><a href="https://drive.google.com/view"><b>MIDI&nbsp;</b></a>',
  }));
  assert.equal(match.access, 'visit');
  assert.equal(match.downloadUrl, undefined);
  const anime = await animeMidi.search(query, body({
    content: '<tbody><tr><td>Other show</td><td>Singer</td><td>Part I</td><td>Folder</td></tr>' +
      '<tr><td></td><td>Singer</td><td>Again</td><td>Folder</td></tr></tbody>',
  }));
  assert.equal(anime[1].context, 'Other show');
  assert.equal(anime[1].composer, undefined);
  assert.equal(anime[1].format, 'unknown');
  assert.deepEqual(groupResults(query, [match, ...anime]).flatMap(group => group.versions), [match]);
  assert.equal(groupResults(queryFor('Interstellar Time'), [{ ...direct, title: 'Time', context: 'Inception' }]).length, 0);
  const shortcuts = browserSearches(query);
  assert.ok(shortcuts.every(link => browserUrl(link.url)));
  assert.equal(shortcuts.find(link => link.name.includes('Ichigo'))?.url, 'https://ichigos.com/search');
  assert.equal((await createSearch(fetch, []).search(query.phrase, () => {})).groups.length, 0);
});

test('PianoSheets distinguishes individual files, malformed or truncated indexes and identical blobs', async () => {
  const query = queryFor('Aria');
  const tree = ['Aria.pdf', 'Aria.musicxml', 'Aria.midi', 'Aria.txt', 'Alternate/Aria.midi'].map((path, i) =>
    ({ path, sha: (i === 4 ? '2' : String(i)).repeat(40), type: 'blob', size: 1024 }));
  const hits = await pianoSheets.search(query, body({ tree, truncated: false }));
  const rows = groupResults(query, hits).flatMap(group => group.versions);
  assert.deepEqual(rows.map(v => v.access).sort(), ['musicxml', 'pdf', 'visit']);
  assert.ok(!rows.some(canCheck));
  await assert.rejects(pianoSheets.search(query, body({ tree, truncated: true })));
  const [repo] = await repositorySearch.search(query, body({ items: [{ full_name: 'score/aria', description: 'MIDI' }] }));
  assert.equal(repo.access, 'page');
  assert.equal(repo.format, 'unknown');
});

test('open-world leads remain browser-only, HTTPS and scoped to titles with MIDI evidence', async () => {
  const query = queryFor('Aria');
  const rows = await wiby.search(query, body([
    { URL: 'https://example.org/arrangements', Title: 'Aria', Description: 'MIDI collection' },
    { URL: 'https://example.org/score', Title: 'Aria' },
    { URL: 'http://example.com/aria.mid', Title: 'Aria MIDI' },
    { URL: 'https://127.0.0.1/aria.mid', Title: 'Aria MIDI' },
  ]));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].access, 'page');
  assert.ok(!canCheck(rows[0]));
  for (const target of ['javascript:test()', 'https://user@host.com', 'https://app.local/', 'https://example.org:8090/']) {
    assert.equal(browserUrl(target), undefined);
  }
});

test('publisher vs Archive: piano ranks ahead of a different instrument without inheriting a licence', async () => {
  const query = queryFor('Canon in D');
  function table(id: number, label: string, url: string) {
    const fields = ['Canon in D', 'by J. Pachelbel (1653–1706)', '', '', 'for Violin', '', '', '', '', label];
    return '<table class="table-bordered result-table">' + fields.map(value => `<td>${value}</td>`).join('') +
      `<a href="piece-info.cgi?id=${id}">Details</a><a href="${url}">MIDI</a></table>`;
  }
  const items = await mutopia.search(query, async url => url.endsWith('=0')
    ? table(1, 'Restricted', file) + '<a href="#">Next 10</a>'
    : table(1700, reviewedCanon.licence, reviewedCanon.url) + table(3, 'Public Domain', `${file}-mids.zip`));
  assert.deepEqual(items.map(item => item.access), ['restricted', 'direct', 'visit']);
  assert.deepEqual(items.filter(canCheck).map(item => item.licenceStatus), ['verified']);
  const [piano] = await archive.search(query, async url => url.includes('/metadata/')
    ? JSON.stringify({ result: [{ name: 'Piano.mid', size: '4151', format: 'MIDI' }] })
    : JSON.stringify({ response: { docs: [
      { title: 'Canon in D (Piano)', identifier: 'piano', format: ['MIDI'], licenseurl: 'https://creativecommons.org/licenses/by/4.0/' },
    ] } }));
  assert.equal(piano.licenceStatus, 'unverified');
  const [group] = groupResults(query, [...items, piano, { ...items[1], id: 'mirror' }]);
  assert.equal(group.versions[0], piano);
  assert.equal(group.versions.length, 4);
  await assert.rejects(checkMidi(items[1], reply(layeredMidi), signal, 'import:test', []), /differs/);
});

test('Archive file directories retain alternate versions but collapse the same MIDI in different items', async () => {
  const query = queryFor('Orange Your Lie in April');
  const shared = { name: 'Shared.mid', size: '5000', format: 'MIDI', sha1: '1'.repeat(40) };
  const alternate = { ...shared, name: 'Alternate.midi', size: '7000', sha1: '2'.repeat(40) };
  const items = await archive.search(query, async url => {
    if (url.includes('advancedsearch')) return JSON.stringify({ response: { docs: ['a', 'b'].map(identifier =>
      ({ identifier, title: 'Orange (Your Lie in April)', format: ['MIDI'] })) } });
    assert.match(url, /^https:\/\/archive\.org\/metadata\/[ab]\/files$/);
    return JSON.stringify({ result: url.endsWith('a/files') ? [shared] : [alternate, shared] });
  });
  const groups = groupResults(query, items);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].versions.map(v => v.fileSize).sort(), [5000, 7000]);
  assert.ok(groups[0].versions.every(v => !canCheck(v)));
});

test('Commons requires the actual file MIME, a scoped upload URL and a supported licence statement', async () => {
  const item = { title: 'File:Aria.mid', imageinfo: [{
    url: 'https://upload.wikimedia.org/wikipedia/commons/a/aa/Aria.mid', size: 1400, mime: 'audio/midi',
    descriptionurl: 'https://commons.wikimedia.org/wiki/File:Aria.mid', sha1: '1'.repeat(40),
    extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: '<b>Editor</b>' } },
  }] };
  const info = item.imageinfo[0];
  const rows = await commons.search(queryFor('Aria'), body({ query: { pages: [
    item, { ...item, imageinfo: [{ ...info, extmetadata: undefined }] }, { ...item, imageinfo: [{ ...info, mime: 'application/pdf' }] },
  ] } }));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(canCheck), [true, false]);
  assert.equal(rows[0].attribution, 'Editor');
  assert.equal(rows[0].licenceStatus, 'unverified');
  await assert.rejects(commons.search(queryFor('Aria'), body({ error: { code: 'too-busy' } })), /too-busy/);
});

test('partial updates, timeout, repeated-submit deduplication, explicit cancellation and cache', async () => {
  let reads = 0;
  const request: RequestFile = (...args) => {
    reads++;
    return reply('[{"URL":"https://example.org/","Title":"Aria MIDI"}]')(...args);
  };
  const slow: MidiSearchProvider = { id: 'slow', name: 'Slow', search: () => new Promise(() => {}) };
  const client = createSearch(request, [wiby, slow], 100);
  const reports: SearchReport[] = [];
  const first = client.search('Aria', report => reports.push(report));
  assert.equal(client.search('Aria MIDI', () => {}), first);
  const complete = await first;
  assert.equal(reports[0].sources.length, 0);
  assert.equal(reports[1].groups[0].versions[0].access, 'page');
  assert.match(complete.sources[1].error!, /Timed out/);
  const cached = await client.search('Aria', () => {});
  assert.equal(cached.groups.length, 1);
  assert.equal(reads, 1);
  const cancelled: SearchReport[] = [];
  const late = client.search('Another song', report => cancelled.push(report));
  client.cancel();
  await late;
  assert.equal(cancelled.length, 1);
  assert.equal(reads, 1);
});

test('download policy refuses unsupported files, redirects, HTML, quota errors, over-limit streams and forged verification', async () => {
  for (const url of [file + '?foo=1', file.replace('ftp/', 'ftp/../'), file.replace('ftp/', 'ftp/%2e%2e/'),
    file.replace('.org/', '.org.example.org/'), file.replace('https:', 'http:')]) assert.equal(midiHost(url), undefined);
  assert.ok(!canCheck({ ...direct, licenceStatus: 'verified', sha256: '0'.repeat(64) }));
  assert.ok(!canCheck({ ...direct, licence: 'No reproduction' }));
  assert.ok(!canCheck({ ...direct, licenceStatus: 'restricted' }));
  assert.ok(!canCheck({ ...direct, access: 'paid' }));
  const redirected: RequestFile = async (...args) => ({ ...await reply(layeredMidi)(...args), url: 'https://other.org/' });
  await assert.rejects(readResponse(redirected, file, signal, true), /redirect/);
  await assert.rejects(readResponse(reply('<html>login</html>'), file, signal, true), /not MIDI/);
  await assert.rejects(readResponse(reply(new Uint8Array(MAX_BYTES + 1)), file, signal, true), /too large/);
  await assert.rejects(checkMidi(direct, reply(new Uint8Array(30)), signal, 'import:x', []), /standard MIDI/);
  const read = metadataReader(reply('', { status: 429, headers: { 'retry-after': '90' } }))(signal);
  await assert.rejects(read('https://wiby.me/json/?q=aria'), /HTTP 429/);
  await assert.rejects(read('https://wiby.me/json/?q=other'), /Please wait/);
});

test('checked original goes through KeyFlow timing, note, channel, pedal and hand handling; duplicates are blocked', async () => {
  const { song, originalMidi, rights } = await checkMidi(direct, reply(layeredMidi), signal, 'import:one', []);
  const hash = createHash('sha256').update(layeredMidi).digest('hex');
  assert.deepEqual(originalMidi, layeredMidi);
  assert.equal(song.metadata.midi?.sha256, hash);
  assert.deepEqual(song.tempoChanges, [{ startBeat: 0, tempo: 120 }, { startBeat: 3, tempo: 60 }]);
  assert.equal(song.tracks[1].pedals?.length, 2);
  assert.equal(song.tracks[0].notes[0].durationBeats, 0.125);
  assert.equal(song.tracks[0].notes[0].velocity, 90);
  const facts = comparison(song);
  assert.match(facts.summary, /6 notes · 3 tracks/);
  assert.match(facts.arrangement, /Both hands/);
  assert.equal(rights.personalUseAttested, false);
  assert.equal(rights.discovery?.verification, 'source_statement');
  assert.equal(rights.commercialUse, 'unknown');
  await assert.rejects(checkMidi(direct, reply(layeredMidi), signal, 'import:two', [song]), DuplicateMidiError);
  assert.equal(groupResults(queryFor('Test piece'), [
    { ...direct, sha256: hash }, { ...direct, id: 'copy', downloadUrl: undefined, sha256: hash },
  ])[0].versions.length, 1);
});
