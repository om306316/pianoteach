import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeFetch, jsonReply as json, type Route } from '../../tests/fake-fetch';
import { createHttp } from './http';
import { compactTree, lakh, lakhRights } from './providers/lakh';
import { maestro, parseIndex as parseMaestro } from './providers/maestro';
import { compactShard, matchShard, midicollection, parseSitemapIndex, parseSongPage, practiceStatement, slugTitle } from './providers/midicollection';
import { matchPieces, parseIndex as parsePianovera, parsePage, pianovera, siteStatement } from './providers/pianovera';
import { planQuery } from './query';
import type { MidiSearchProvider, SearchPaging } from './types';

// Synthetic fixtures shaped like the live responses recorded in docs/MIDI_PROVIDER_INTEGRATION.md. No real files.
const signal = new AbortController().signal;
const pager = (): SearchPaging => ({ page: 1, hasMore: false });
function client(route: Route, provider: MidiSearchProvider) {
  const { fetcher, calls } = fakeFetch(route);
  return { http: createHttp(fetcher).forProvider({ ...provider, spacingMs: 0 }), calls };
}

const card = (slug: string, title: string, composer: string, extra = '', file = `/assets/partitions/${slug}/${slug}.mid`) =>
  `<article class="card midi-card" data-level="inter" data-k="${title.toLowerCase()} ${extra}"><h3><a href="/en/midi/${slug}/">${title}</a></h3>`
  + `<p class="mc-comp">${composer}</p><p class="mc-meta"><span class="lv lv-inter">Intermediate</span><span>2:10</span><span>1092 notes</span>`
  + (slug === 'gnossienne-2' ? '<span class="mc-lic" title="MIDI file license : CC-BY-SA 4.0">CC BY-SA</span>' : '')
  + `</p><a href="${file}" download>MIDI</a></article>`;

test('Pianovera: the static index is matched locally and the chosen page names the actual file and its licence', async () => {
  const index = card('fur-elise', 'Für Elise', 'Ludwig van Beethoven', 'pour elise') + card('clair-de-lune', 'Clair de Lune', 'Claude Debussy')
    + card('moonlight-sonata', 'Moonlight Sonata', 'Ludwig van Beethoven', 'clair de lune sonate')
    + card('gnossienne-2', 'Gnossienne No. 2', 'Erik Satie', '', '/midi/files/gnossienne-2.mid')
    + card('bad', 'Bad', 'X', '', '/assets/partitions/bad/../evil.mid');
  const pieces = parsePianovera(index);
  assert.deepEqual(pieces.map(p => [p.slug, p.notes, p.level, p.licence]), [
    ['fur-elise', 1092, 'Intermediate', undefined], ['clair-de-lune', 1092, 'Intermediate', undefined],
    ['moonlight-sonata', 1092, 'Intermediate', undefined], ['gnossienne-2', 1092, 'Intermediate', 'CC BY-SA 4.0'],
  ]);
  assert.deepEqual(matchPieces(['pour', 'elise'], pieces).map(p => p.slug), ['fur-elise'], 'the site’s own French keywords count');
  assert.throws(() => parsePianovera('<html></html>'), /changed its response format/);

  const page = (license: string, url = 'https://pianovera.com/assets/partitions/fur-elise/fur-elise.mid') =>
    `<script type="application/ld+json">{"@type":"BreadcrumbList"}</script><script type="application/ld+json">${JSON.stringify(
      { '@type': 'MusicComposition', name: 'Für Elise', associatedMedia: { contentUrl: url, encodingFormat: 'audio/midi', license } })}</script>`;
  let detail = page('https://creativecommons.org/publicdomain/zero/1.0/');
  const { http, calls } = client(url => ({ body: url.endsWith('/en/midi/') ? index : detail }), pianovera);
  const rows = await pianovera.search('', { signal, http, plan: planQuery('Clair de Lune'), paging: pager() });
  assert.deepEqual(rows.map(r => [r.id, r.downloadable, r.accessMethod, r.durationMs]), [['pianovera:clair-de-lune', true, 'permitted_web_integration', undefined]],
    'the listing duration is not used and Moonlight Sonata’s keywords do not make it Clair de Lune');
  const [elise] = await pianovera.search('', { signal, http, plan: planQuery('Für Elise'), paging: pager() });
  assert.equal(calls.length, 1, 'the index is cached between searches');
  assert.deepEqual(await pianovera.getDownloadInfo!(elise, { signal, http }), {
    url: 'https://pianovera.com/assets/partitions/fur-elise/fur-elise.mid', fileName: 'fur-elise.mid',
    rights: { licence: 'CC0 1.0', restrictions: undefined, attribution: elise.attribution },
  });
  assert.equal(calls.at(-1)!.url, 'https://pianovera.com/en/midi/fur-elise/');
  detail = page('');
  const unstated = await pianovera.getDownloadInfo!({ ...elise, sourcePageUrl: 'https://pianovera.com/en/midi/fur-elise-2/', id: 'pianovera:fur-elise-2' }, { signal, http });
  assert.deepEqual(unstated!.rights!.restrictions, [siteStatement, 'This page did not name a licence for the file.']);
  detail = page('https://creativecommons.org/publicdomain/zero/1.0/', 'https://evil.example/x.mid');
  await assert.rejects(pianovera.getDownloadInfo!({ ...elise, sourcePageUrl: 'https://pianovera.com/en/midi/fur-elise-3/', id: 'pianovera:fur-elise-3' }, { signal, http }),
    /doesn’t recognise/);
  assert.equal(await pianovera.getDownloadInfo!({ ...elise, id: 'pianovera:other' }, { signal, http }), null);
  assert.throws(() => parsePage('<script type="application/ld+json">{"@type":"WebPage"}</script>'), /changed its response format/);
  assert.ok(pianovera.paths.every(path => !path.test('https://pianovera.com/dl/fur-elise')), 'robots-disallowed /dl/ is never requested');
});

test('MAESTRO: the pinned index matches titles and composers; only pinned per-file routes are fetched', async () => {
  const table = {
    canonical_composer: { 0: 'Franz Liszt', 1: 'Franz Liszt', 2: 'Frédéric Chopin', 3: 'X' },
    canonical_title: { 0: 'Paganini Etude No. 3, S. 141/3 "La Campanella"', 1: '"La Campanella"', 2: 'Ballade No. 1', 3: 'Bad' },
    year: { 0: 2008, 1: 2011, 2: 2018, 3: 2018 }, duration: { 0: 280.5, 1: 300, 2: 600, 3: 1 },
    midi_filename: { 0: '2008/MIDI-A--3.midi', 1: '2011/MIDI-B.midi', 2: '2018/MIDI-C.midi', 3: '../2018/escape.midi' },
  };
  assert.equal(parseMaestro(table).length, 3);
  assert.throws(() => parseMaestro({ canonical_title: {} }), /changed its response format/);
  const { http, calls } = client(() => json(table), maestro);
  const rows = await maestro.search('', { signal, http, plan: planQuery('La Campanella'), paging: pager() });
  assert.deepEqual(rows.map(r => [r.title, r.composer, r.context, r.durationMs, r.licence]), [
    ['Paganini Etude No. 3, S. 141/3 "La Campanella"', 'Franz Liszt', 'Piano-e-Competition 2008', 280500, 'CC BY-NC-SA 4.0'],
    ['"La Campanella"', 'Franz Liszt', 'Piano-e-Competition 2011', 300000, 'CC BY-NC-SA 4.0'],
  ]);
  assert.equal(calls[0].url, 'https://huggingface.co/datasets/ddPn08/maestro-v3.0.0/raw/67e586b1dcf5925c94a6729fcd5eb7f23d504fac/maestro-v3.0.0.json');
  assert.deepEqual(rows[0].usageRestrictions, ['Credit the creator when sharing.', 'No commercial use.', 'Share adaptations under the same licence.']);
  const info = await maestro.getDownloadInfo!(rows[0], { signal, http });
  assert.equal(info!.url, 'https://huggingface.co/datasets/ddPn08/maestro-v3.0.0/raw/67e586b1dcf5925c94a6729fcd5eb7f23d504fac/2008/MIDI-A--3.midi');
  assert.equal(await maestro.getDownloadInfo!({ ...rows[0], directDownloadUrl: info!.url.replace('67e586b', '0000000') }, { signal, http }), null);
  await assert.rejects(http.bytes(info!.url.replace('/raw/67e586b1dcf5925c94a6729fcd5eb7f23d504fac/', '/raw/main/'), { signal }), /Unsupported/);
});

test('Lakh MIDI: a compact index of the pinned tree, unknown song rights and Git blob checks', async () => {
  const tree = { truncated: false, tree: [
    { path: 'Ludwig_van_Beethoven', type: 'tree', sha: 'd'.repeat(40) },
    { path: 'Ludwig_van_Beethoven/Fur_Elise.2.mid', type: 'blob', size: 10785, sha: 'f4cde33e93249cd5a325bb3a0d76d83f30f5ee43' },
    { path: 'Ludwig_van_Beethoven/Fur_Elise.mid', type: 'blob', size: 9000, sha: 'a'.repeat(40) },
    { path: 'R.E.M./Orange_Crush.mid', type: 'blob', size: 9000, sha: 'b'.repeat(40) },
    { path: 'Queen/temp2.wav', type: 'blob', size: 9000, sha: 'c'.repeat(40) },
    { path: 'Deep/Nested/song.mid', type: 'blob', size: 9000, sha: 'e'.repeat(40) },
    { path: 'Huge/Song.mid', type: 'blob', size: 9 * 1024 * 1024, sha: '1'.repeat(40) },
  ] };
  assert.deepEqual(compactTree(tree).map(s => [s.artist, s.title]),
    [['Ludwig van Beethoven', 'Fur Elise'], ['Ludwig van Beethoven', 'Fur Elise'], ['R.E.M.', 'Orange Crush']]);
  assert.throws(() => compactTree({ ...tree, truncated: true }), /changed its response format/);
  const { http, calls } = client(() => json(tree), lakh);
  const rows = await lakh.search('', { signal, http, plan: planQuery('Für Elise'), paging: pager() });
  assert.deepEqual(rows.map(r => [r.fileName, r.licence, r.checksums?.gitBlob]), [
    ['Fur_Elise.2.mid', undefined, 'f4cde33e93249cd5a325bb3a0d76d83f30f5ee43'], ['Fur_Elise.mid', undefined, 'a'.repeat(40)],
  ]);
  assert.deepEqual(rows[0].usageRestrictions, lakhRights);
  assert.match(calls[0].url, /\/repos\/imsparsh\/Lakh-MIDI-Dataset-Clean\/git\/trees\/10c79f6fa87a56e8a3ebe7e6ac2d97caf307b138\?recursive=1$/);
  assert.deepEqual(await lakh.getDownloadInfo!(rows[0], { signal, http }), {
    url: 'https://raw.githubusercontent.com/imsparsh/Lakh-MIDI-Dataset-Clean/10c79f6fa87a56e8a3ebe7e6ac2d97caf307b138/Ludwig_van_Beethoven/Fur_Elise.2.mid',
    fileName: 'Fur_Elise.2.mid', expectedBytes: 10785, checksums: { gitBlob: 'f4cde33e93249cd5a325bb3a0d76d83f30f5ee43' },
  });
  assert.equal(await lakh.getDownloadInfo!({ ...rows[0], id: 'lakh:../x/Fur_Elise.2.mid' }, { signal, http }), null);
  await assert.rejects(http.bytes('https://raw.githubusercontent.com/imsparsh/Lakh-MIDI-Dataset-Clean/main/A/B.mid', { signal }), /Unsupported/);
});

test('MIDI Collection: robots-advertised sitemaps matched locally, one song page per download, never the disallowed search', async () => {
  const index = '<sitemapindex><sitemap><loc>https://midicollection.com/sitemap-static.xml</loc></sitemap>'
    + '<sitemap><loc>https://midicollection.com/sitemap-songs-1.xml</loc></sitemap><sitemap><loc>https://midicollection.com/sitemap-songs-2.xml</loc></sitemap>'
    + '<sitemap><loc>https://evil.example/sitemap-songs-3.xml</loc></sitemap></sitemapindex>';
  assert.deepEqual(parseSitemapIndex(index), ['https://midicollection.com/sitemap-songs-1.xml', 'https://midicollection.com/sitemap-songs-2.xml']);
  const urls = (songs: string[]) => `<urlset>${songs.map(s => `<url><loc>https://midicollection.com/song/${s}</loc></url>`).join('')}</urlset>`;
  const one = urls(['1543/ludwig-van-beethoven-fur-elise', '6711/toriorange', '6734/toradora-orange', '48474/fur-elise', '9/elise-and-fur']);
  const two = urls(['900/riverflowsinyou', '901/river-flows-in-you-yiruma', '902/flows']);
  const shard = await compactShard(one, signal);
  assert.deepEqual(matchShard(shard, ['fur', 'elise']).map(s => s.id), ['1543', '48474', '9']);
  assert.deepEqual(matchShard(await compactShard(two, signal), ['river', 'flows', 'in', 'you']).map(s => s.id), ['900', '901'], 'run-together slugs match the joined phrase');
  assert.deepEqual(matchShard(shard, ['orange']).map(s => s.slug), ['toradora-orange'], 'a short word must be a whole slug word');
  assert.equal(slugTitle('ludwig-van-beethoven-fur-elise'), 'Ludwig Van Beethoven Fur Elise');

  const song = '<a class="btn" href="/midi/MIDI/fur-elise.mid" download>&#11015; Download .mid</a>';
  const { http, calls } = client(url => {
    if (url.endsWith('/sitemap.xml')) return { body: index };
    if (url.endsWith('/sitemap-songs-1.xml')) return { body: one };
    if (url.endsWith('/sitemap-songs-2.xml')) return { status: 500 };
    if (url.endsWith('/song/48474/fur-elise')) return { body: song };
    return undefined;
  }, midicollection);
  const warnings: string[] = [];
  const rows = await midicollection.search('', { signal, http, plan: planQuery('Für Elise'), paging: pager(), warn: w => warnings.push(w) });
  assert.deepEqual(rows.map(r => [r.id, r.title, r.downloadable]), [
    ['midicollection:1543', 'Ludwig Van Beethoven Fur Elise', true], ['midicollection:48474', 'Fur Elise', true], ['midicollection:9', 'Elise And Fur', true]]);
  assert.deepEqual(warnings, ['Only 1 of 2 song lists could be read.'], 'a failed shard keeps the others visible');
  assert.ok(calls.every(c => !c.url.includes('?')), 'the disallowed ?q= search is never used');
  assert.deepEqual(await midicollection.getDownloadInfo!(rows[1], { signal, http }), {
    url: 'https://midicollection.com/midi/MIDI/fur-elise.mid', fileName: 'fur-elise.mid', rights: { restrictions: [practiceStatement], attribution: rows[1].attribution },
  });
  assert.throws(() => parseSongPage('<a href="https://evil.example/midi/x.mid" download>x</a>'), /changed its response format/);
  assert.throws(() => parseSongPage('<a href="/midi/../../x.mid" download>x</a>'), /doesn’t recognise|changed/);
  assert.equal(await midicollection.getDownloadInfo!({ ...rows[1], id: 'midicollection:1' }, { signal, http }), null);
  for (const path of ['/?q=orange', '/play-remote/1', '/cleanup']) assert.ok(midicollection.paths.every(p => !p.test(`https://midicollection.com${path}`)));
});
