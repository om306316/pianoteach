import assert from 'node:assert/strict';
import { test } from 'node:test';
import { midi } from '../../tests/music-fixtures';
import { fakeFetch, jsonReply as json, type Route } from '../../tests/fake-fetch';
import { cleanPath, createHttp, safeUrl } from './http';
import { createOrchestrator, type SearchSnapshot } from './orchestrator';
import { animezen, matchCollections, parseCollection, parseIndex } from './providers/animezen';
import { archive } from './providers/archive';
import { commons } from './providers/commons';
import { shapeError } from './providers/common';
import { parseFreeMidi } from './providers/freemidi';
import { github, repositories } from './providers/github';
import { midicollection } from './providers/midicollection';
import { midisss } from './providers/midisss';
import { mutopia, parseMutopia, reviewedCanon } from './providers/mutopia';
import { planQuery } from './query';
import { rank, relevance, versionLabels } from './rank';
import type { MidiSearchProvider, MidiSearchResult, SearchPaging } from './types';

const signal = new AbortController().signal;
const pager = (page = 1, cursor?: unknown): SearchPaging => ({ page, cursor, hasMore: false });
function client(route: Route, provider: MidiSearchProvider) {
  const { fetcher, calls } = fakeFetch(route);
  return { http: createHttp(fetcher).forProvider({ ...provider, spacingMs: 0 }), calls };
}

test('query plans expand series aliases without inventing results and reject filler-only input', () => {
  const plan = planQuery('Orange Your Lie in April piano MIDI');
  assert.equal(plan.title, 'orange');
  assert.equal(plan.context, 'your lie in april');
  assert.ok(plan.variants.includes('orange shigatsu wa kimi no uso'));
  assert.ok(plan.variants.length <= 6);
  assert.equal(planQuery('Mariage d’Amour').phrase, planQuery("Mariage d'Amour").phrase);
  assert.throws(() => planQuery('MIDI file'), /title/);
  assert.equal(planQuery('Orange').context, undefined);
});

test('addresses: HTTPS to named hosts only; traversal, encoded separators and queries never reach a file route', async () => {
  for (const bad of ['javascript:alert(1)', 'http://archive.org/x', 'https://user@archive.org/', 'https://archive.org:8443/',
    'https://127.0.0.1/a.mid', 'https://router.local/a.mid', 'https://[::1]/a.mid']) assert.equal(safeUrl(bad), undefined, bad);
  for (const bad of ['https://a.org/a%2fb.mid', 'https://a.org/a%5cb.mid', 'https://a.org/a%00.mid', 'https://a.org/a%252e.mid', 'https://a.org/a.mid#x']) {
    assert.equal(cleanPath(new URL(bad)), false, bad);
  }
  assert.ok(cleanPath(new URL('https://animezen.net/midis/Bleach%20-%20Wing%20Stock%20-%20Piano.mid')));
  const { http, calls } = client(() => ({ body: midi }), mutopia);
  for (const bad of ['https://www.mutopiaproject.org/ftp/A/../../cgibin/x.mid', 'https://www.mutopiaproject.org/ftp/A/%2e%2e/%2e%2e/x.mid',
    'https://www.mutopiaproject.org/ftp/A/B.mid?x=1', 'https://www.mutopiaproject.org/cgibin/x.mid', 'https://evil.example.com/ftp/A/B.mid']) {
    await assert.rejects(http.bytes(bad, { signal }), /Unsupported source address/, bad);
  }
  assert.equal(calls.length, 0);
});

test('http: a clock moved backwards keeps the remaining pause instead of stretching it', () => {
  const now = { value: 100_000, now() { return this.value; } };
  const client = createHttp(fakeFetch(() => undefined).fetcher, now);
  client.forProvider({ id: 'p', hosts: ['archive.org'], paths: [], spacingMs: 0 }).pause(60_000);
  now.value = 10_000;
  assert.equal(client.cooldown('archive.org'), 60_000);
  now.value = 40_000;
  assert.equal(client.cooldown('archive.org'), 30_000);
});

test('http: metadata redirects stay in shape, files follow only the exact reported route, cooldowns, size and interruption', async () => {
  const provider = { id: 'p', hosts: ['archive.org'], paths: [/^https:\/\/archive\.org\/metadata\/\w+$/, /^https:\/\/archive\.org\/download\/\w+\/\w+\.mid$/], spacingMs: 0 };
  const { fetcher, calls } = fakeFetch(url => {
    if (url.endsWith('/metadata/moved')) return { status: 301, headers: { location: 'https://evil.example.com/metadata/x' } };
    if (url.endsWith('/metadata/renamed')) return { status: 301, headers: { location: '/metadata/other' } };
    if (url.endsWith('/metadata/other')) return json({ ok: true });
    if (url.endsWith('/metadata/busy')) return { status: 429, headers: { 'retry-after': '120' } };
    if (url.endsWith('/metadata/big')) return { headers: { 'content-length': String(2 * 1024 * 1024) }, body: 'x' };
    if (url.endsWith('/metadata/cut')) return { headers: { 'content-length': '100' }, body: '{"a":1}' };
    if (url.endsWith('/download/item/file.mid')) return { status: 302, headers: { location: 'https://dn1.us.archive.org/0/items/item/file.mid' } };
    if (url === 'https://dn1.us.archive.org/0/items/item/file.mid') return { body: midi, headers: { 'content-type': 'audio/midi' } };
    return undefined;
  });
  const now = { value: 0, now() { return this.value; } };
  const http = createHttp(fetcher, now).forProvider(provider);
  await assert.rejects(http.json('https://archive.org/advancedsearch.php?q=x', { signal }), /Unsupported source address/);
  await assert.rejects(http.json('https://archive.org/metadata/moved', { signal }), /redirected to an unexpected address/);
  assert.deepEqual(await http.json('https://archive.org/metadata/renamed', { signal }), { ok: true });
  const file = { signal, redirectRoutes: [{ host: 'ia8.us.archive.org', path: '/20/items/item/file.mid' }, { host: 'dn1.us.archive.org', path: '/0/items/item/file.mid' }] };
  const fetched = await http.bytes('https://archive.org/download/item/file.mid', file);
  assert.deepEqual([fetched.bytes, fetched.finalUrl], [midi, 'https://dn1.us.archive.org/0/items/item/file.mid']);
  await assert.rejects(http.bytes('https://archive.org/download/item/file.mid', { signal, redirectRoutes: [{ host: 'dn1.us.archive.org', path: '/0/items/item/other.mid' }] }), /unexpected address/);
  await assert.rejects(http.bytes('https://archive.org/download/item/file.mid', { signal, redirectRoutes: [{ host: 'dn2.us.archive.org', path: '/0/items/item/file.mid' }] }), /unexpected address/);
  await assert.rejects(http.bytes('https://archive.org/download/item/file.mid', { signal, redirectRoutes: [{ host: 'ia8.us.archive.org', path: '/0/items/item/file.mid' }] }), /unexpected address/, 'a host is not paired with another route\'s path');
  await assert.rejects(http.bytes('https://archive.org/download/item/file.mid', { signal, redirectRoutes: [] }), /unexpected address/);
  await assert.rejects(http.json('https://archive.org/metadata/busy', { signal }), /busy/);
  const before = calls.length;
  await assert.rejects(http.json('https://archive.org/metadata/other', { signal }), /Paused for 120s/);
  assert.equal(calls.length, before, 'a cooling host is not contacted');
  now.value = 121_000;
  await assert.rejects(http.json('https://archive.org/metadata/big', { signal }), /too large/);
  await assert.rejects(http.json('https://archive.org/metadata/cut', { signal }), /interrupted/);
  assert.ok(calls.every(call => call.init.redirect === 'manual' && call.init.credentials === 'omit'));
  assert.ok(calls.every(call => /^KeyFlow\//.test(call.init.headers['User-Agent'])));
});

test('MIDIsss: documented search JSON (leading space), result fields, terms and download route', async () => {
  const { http, calls } = client(url => url.includes('action=search')
    ? { body: ' [{"id":"138","name":"Electricity","notes":"Piano","average_rating":"4.0"}]' } : undefined, midisss);
  const results = await midisss.search('electricity', { signal, http, plan: planQuery('Electricity'), paging: pager() });
  assert.equal(calls[0].url, 'https://midisss.com/api.php?action=search&q=electricity');
  assert.deepEqual(results.map(r => [r.title, r.arrangement, r.rating, r.accessMethod, r.downloadable]),
    [['Electricity', 'Piano', 4, 'documented_api', true]]);
  assert.match(results[0].usageRestrictions!.join(' '), /personal and educational use only/);
  assert.equal((await midisss.getDownloadInfo!(results[0], { signal, http }))!.url, 'https://midisss.com/api.php?action=get_midi&id=138');
  await assert.rejects(http.json('https://midisss.com/api.php?action=delete&id=1', { signal }), /Unsupported/);
  const empty = client(() => ({ body: ' []' }), midisss);
  assert.deepEqual(await midisss.search('x', { signal, http: empty.http, plan: planQuery('Harry Potter'), paging: pager() }), []);
  assert.equal(empty.calls.length, 2, 'the phrase and one useful variant');
  const broken = client(() => ({ body: '{"error":"x"}' }), midisss);
  await assert.rejects(midisss.search('x', { signal, http: broken.http, plan: planQuery('Electricity'), paging: pager() }), /changed its response format/);
});

const elise = (meta: Record<string, unknown>, file: Record<string, unknown> = {}) => ({
  // Shape observed live: the item's own servers use `dir`, the alternate storage location reports a different dir.
  dir: '/20/items/x', workable_servers: ['ia801602.us.archive.org'],
  alternate_locations: { workable: [{ server: 'dn711601.ca.archive.org', dir: '/0/items/x' }] },
  metadata: { title: 'Für Elise', creator: 'Chordzy', collection: ['opensource_audio'], ...meta },
  files: [{ name: 'fur-elise_piano.midi', size: '8282', sha1: '6'.repeat(40), md5: '5'.repeat(32), format: 'MIDI', ...file }],
});
function archiveRoute(items: Record<string, unknown>): Route {
  const scrape = Object.keys(items).map(identifier => ({ identifier, title: 'Für Elise' }));
  return url => {
    if (url.includes('/services/search/v1/scrape')) return json({ items: scrape, total: scrape.length });
    const id = /\/metadata\/(.+)$/.exec(url)?.[1];
    if (id && items[id] === 'fail') return { status: 500 };
    return id && items[id] ? json(items[id]) : undefined;
  };
}

test('Internet Archive: open and unstated rights download on request; denied and restricted rights stay external; credit is kept', async () => {
  const cc0 = 'https://creativecommons.org/publicdomain/zero/1.0/';
  const items = {
    cc: elise({ licenseurl: 'https://creativecommons.org/licenses/by/4.0/' }),
    none: elise({}),
    denied: elise({ licenseurl: 'https://creativecommons.org/licenses/by/4.0/', rights: 'All rights reserved.' }),
    stated: elise({ rights: 'Free for personal use' }),
    dark: elise({ licenseurl: cc0, 'access-restricted-item': ['true'] }),
    fileDenied: elise({ licenseurl: cc0 }, { rights: 'All rights reserved.' }),
    fileRestricted: elise({ licenseurl: cc0 }, { 'access-restricted-item': ['yes'] }),
    topRestricted: { ...elise({ licenseurl: cc0 }), 'access-restricted': 'true' },
    lent: elise({ licenseurl: cc0, collection: ['inlibrary'] }),
    hidden: elise({ licenseurl: cc0 }, { private: 'true' }),
  };
  const { http } = client(archiveRoute(items), archive);
  const rows: MidiSearchResult[] = [];
  let cursor: unknown;
  for (const page of [1, 2, 3]) {
    const paging = pager(page, cursor);
    rows.push(...await archive.search('fur elise', { signal, http, plan: planQuery('Für Elise'), paging }));
    cursor = paging.cursor;
  }
  const by = (id: string) => rows.find(r => r.id.startsWith(`archive:${id}/`))!;
  assert.deepEqual(Object.keys(items).map(id => [id, by(id).downloadable, by(id).accessMethod]), [
    ['cc', true, 'documented_api'], ['none', true, 'documented_api'], ['denied', false, 'external_page_only'],
    ['stated', true, 'documented_api'], ['dark', false, 'restricted'],
    ['fileDenied', false, 'external_page_only'], ['fileRestricted', false, 'restricted'], ['topRestricted', false, 'restricted'],
    ['lent', false, 'restricted'], ['hidden', false, 'restricted'],
  ]);
  assert.equal(by('cc').licence, 'CC BY 4.0');
  assert.deepEqual(by('cc').usageRestrictions, ['Credit the creator when sharing.']);
  assert.ok(rows.every(r => /Chordzy/.test(r.attribution!)), 'credit is kept whether or not the file downloads');
  assert.equal(by('none').licence, undefined, 'a downloadable file without a licence keeps its rights unknown');
  assert.match(by('none').usageRestrictions![0], /No licence stated\. Rights are unknown/);
  assert.match(by('stated').usageRestrictions![0], /Uploader rights statement \(unverified\)/);
  assert.doesNotMatch(rows.map(r => r.usageRestrictions?.join(' ')).join(' '), /personal practice/i);
  assert.equal(by('stated').licence, 'Free for personal use');
  assert.equal(by('denied').usageRestrictions![0], 'The item’s rights text conflicts with its licence link. Open the item to check.');
  assert.ok(rows.every(r => !r.downloadable === !r.directDownloadUrl));
});

test('Internet Archive: cursors are copied, cached pages repeat exactly, and failed item lists stay visible', async () => {
  const items: Record<string, unknown> = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map(id =>
    [id, elise({ licenseurl: 'https://creativecommons.org/licenses/by/4.0/' })]));
  items.c = 'fail';
  const { http, calls } = client(archiveRoute(items), archive);
  const plan = planQuery('Für Elise');
  const first = pager();
  const warnings: string[] = [];
  const page1 = await archive.search('', { signal, http, plan, paging: first, warn: w => warnings.push(w) });
  assert.equal(page1.length, 4);
  assert.match(page1.find(r => r.id === 'archive:c')!.description!, /Couldn’t read the file list for “Für Elise”: The site had a problem \(HTTP 500\)/);
  assert.equal(warnings.length, 1);
  assert.equal(first.hasMore, true);
  const snapshot = JSON.stringify(first.cursor);
  const second = pager(2, first.cursor);
  const page2 = await archive.search('', { signal, http, plan, paging: second });
  assert.deepEqual(page2.map(r => r.id.split('/')[0]), ['archive:e', 'archive:f']);
  assert.equal(second.hasMore, false);
  assert.equal(JSON.stringify(first.cursor), snapshot, 'following page 1 leaves its cursor unchanged');
  const repeat = await archive.search('', { signal, http, plan, paging: pager(2, first.cursor) });
  assert.deepEqual(repeat.map(r => r.id), page2.map(r => r.id));
  const cancelled = new AbortController();
  cancelled.abort();
  const before = calls.length;
  const aborted = pager(2, first.cursor);
  await assert.rejects(archive.search('', { signal: cancelled.signal, http, plan, paging: aborted }), /Cancelled/);
  assert.equal(JSON.stringify(first.cursor), snapshot, 'a cancelled page leaves the cursor alone');
  assert.equal(aborted.cursor, first.cursor);
  assert.equal(calls.length, before);
});

test('Internet Archive: an unrelated scrape answer falls back once to Advanced Search; unrelated items are never opened', async () => {
  const route = (scraped: string[], advanced: string[]): Route => url => {
    const docs = (titles: string[]) => titles.map((title, i) => ({ identifier: `item${i}`, title }));
    if (url.includes('/scrape')) return json({ items: docs(scraped), total: scraped.length });
    if (url.includes('/advancedsearch.php')) return json({ response: { numFound: advanced.length, docs: docs(advanced) } });
    return json(elise({ licenseurl: 'https://creativecommons.org/licenses/by/4.0/' }));
  };
  const stale = client(route(['3 part canon', 'Canon Dios esta a mi lado'], ['Hip hop archive']), archive);
  const warnings: string[] = [];
  const paging = pager();
  assert.deepEqual(await archive.search('', { signal, http: stale.http, plan: planQuery('Naruto'), paging, warn: w => warnings.push(w) }), []);
  assert.deepEqual(warnings, ['Internet Archive answered with items unrelated to this search, so they were skipped. Try again shortly.']);
  assert.equal(paging.hasMore, false);
  assert.deepEqual(stale.calls.map(c => new URL(c.url).pathname), ['/services/search/v1/scrape', '/advancedsearch.php'], 'no unrelated item is opened');
  assert.match(stale.calls[1].url, /fl%5B%5D=identifier&.*rows=100&page=1&output=json$/);
  const recovered = client(route(['3 part canon'], ['Bagatelle No. 25 in A minor', 'Unrelated']), archive);
  const fallbackWarnings: string[] = [];
  const rows = await archive.search('', { signal, http: recovered.http, plan: planQuery('Für Elise'), paging: pager(), warn: w => fallbackWarnings.push(w) });
  assert.deepEqual(rows.map(r => r.id.split('/')[0]), ['archive:item0'], 'aliases such as Bagatelle No. 25 still count');
  assert.equal(fallbackWarnings.length, 0);
  const empty = client(route([], []), archive);
  assert.deepEqual(await archive.search('', { signal, http: empty.http, plan: planQuery('Tum Hi Ho'), paging: pager(), warn: w => fallbackWarnings.push(w) }), []);
  assert.deepEqual(fallbackWarnings, [], 'no results is not reported as a problem');
});

test('Internet Archive downloads re-read the item and follow only its workable storage route', async () => {
  const item = elise({ licenseurl: 'https://creativecommons.org/licenses/by/4.0/' });
  let current: Record<string, unknown> = item;
  const { http } = client(url => url.includes('/scrape') ? json({ items: [{ identifier: 'x', title: 'Für Elise' }] }) : json(current), archive);
  const [row] = await archive.search('', { signal, http, plan: planQuery('Für Elise'), paging: pager() });
  const info = (await archive.getDownloadInfo!(row, { signal, http }))!;
  assert.deepEqual([info.url, info.redirectRoutes, info.expectedBytes, info.checksums?.sha1],
    ['https://archive.org/download/x/fur-elise_piano.midi', [
      { host: 'dn711601.ca.archive.org', path: '/0/items/x/fur-elise_piano.midi' },
      { host: 'ia801602.us.archive.org', path: '/20/items/x/fur-elise_piano.midi' },
    ], 8282, '6'.repeat(40)]);
  current = { ...item, metadata: { ...item.metadata, licenseurl: undefined } };
  await assert.rejects(archive.getDownloadInfo!(row, { signal, http }), /changed since the search/);
  current = { ...item, files: [{ ...item.files[0], size: '9000' }] };
  await assert.rejects(archive.getDownloadInfo!(row, { signal, http }), /changed since the search/);
  current = { ...item, workable_servers: [], alternate_locations: { workable: [{ server: 'evil.example.com', dir: '/0/items/x' }] } };
  await assert.rejects(archive.getDownloadInfo!(row, { signal, http }), /storage location/);
  current = { ...item, workable_servers: [], alternate_locations: { workable: [{ server: 'dn1.ca.archive.org', dir: '/0/items/other' }] } };
  await assert.rejects(archive.getDownloadInfo!(row, { signal, http }), /storage location/, 'a location for another item is never used');
  assert.equal(await archive.getDownloadInfo!({ ...row, downloadable: false }, { signal, http }), null);
});

test('ranking: identical files collapse by checksum with "also at"; distinct versions stay numbered', () => {
  const plan = planQuery('Orange Your Lie in April');
  const base = { providerId: 'archive', providerName: 'Internet Archive', format: 'midi' as const, downloadable: true, previewAvailable: true,
    accessMethod: 'documented_api' as const, metadataConfidence: 'medium' as const, title: 'Orange (Your Lie in April)' };
  const rows = rank(plan, [
    { ...base, id: 'archive:a/Shared.mid', checksums: { sha1: '1'.repeat(40) }, sourcePageUrl: 'https://archive.org/details/a' },
    { ...base, id: 'archive:b/Shared.mid', checksums: { sha1: '1'.repeat(40) }, sourcePageUrl: 'https://archive.org/details/b' },
    { ...base, id: 'archive:b/Alternate.mid', checksums: { sha1: '2'.repeat(40) }, sourcePageUrl: 'https://archive.org/details/b' },
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.find(r => r.alsoAt)?.alsoAt, [{ providerName: 'Internet Archive', sourcePageUrl: 'https://archive.org/details/b' }]);
  assert.deepEqual([...versionLabels(rows).values()].sort(), ['Version 1 of 2', 'Version 2 of 2']);
});

test('ranking: a named series is required for short titles, and exact titles outrank near matches', () => {
  const base = { providerId: 'x', providerName: 'X', format: 'midi' as const, previewAvailable: false, metadataConfidence: 'low' as const };
  const plan = planQuery('Interstellar Time');
  assert.equal(relevance(plan, { ...base, id: '1', title: 'Time', context: 'Inception', downloadable: true, accessMethod: 'documented_api' }), 0);
  assert.ok(relevance(plan, { ...base, id: '2', title: 'Time', context: 'Interstellar', downloadable: false, accessMethod: 'external_page_only' }) > 0);
  const [top] = rank(planQuery('Canon in D'), [
    { ...base, id: 'a', title: 'Canon Rock', downloadable: true, accessMethod: 'documented_api' },
    { ...base, id: 'b', title: 'Canon in D', downloadable: true, accessMethod: 'documented_api', arrangement: 'Piano' },
  ]);
  assert.equal(top.id, 'b');
  const byComposer = rank(planQuery('Canon in D'), [
    { ...base, id: 'bach', title: 'Contrapunctus XII - Canon alla Ottava', composer: 'J. S. Bach', downloadable: true, accessMethod: 'public_direct_url' },
    { ...base, id: 'pachelbel', title: 'Canon', composer: 'J. Pachelbel', downloadable: true, accessMethod: 'public_direct_url' },
  ]);
  assert.deepEqual(byComposer.map(r => r.id), ['pachelbel', 'bach'], 'a different named composer ranks below the known one');
  assert.deepEqual(rank(planQuery('Orange Your Lie in April'), [
    { ...base, id: 'c', title: 'Orange', context: 'Clockwork Orange', downloadable: true, accessMethod: 'documented_api' },
  ]), []);
  const series = rank(planQuery('Orange Your Lie in April'), [
    { ...base, id: 'hikaru', title: 'Hikaru Nara', context: 'Your Lie in April', downloadable: true, accessMethod: 'documented_api' },
    { ...base, id: 'orange', title: 'Orange - Piano', context: 'Shigatsu wa Kimi no Uso', downloadable: true, accessMethod: 'documented_api' },
    { ...base, id: 'lead', title: 'Your Lie in April', downloadable: false, accessMethod: 'external_page_only', sourcePageUrl: 'https://x.example/a' },
  ]);
  assert.deepEqual(series.map(r => r.id), ['orange', 'lead'], 'another song from the series is not a hit; a series page stays a lead');
  assert.deepEqual(rank(planQuery('One Piece openings'), [
    { ...base, id: 'we-are', title: 'We Are!', context: 'One Piece', downloadable: true, accessMethod: 'documented_api' },
  ]).map(r => r.id), ['we-are'], 'a generic title accepts any track from the named series');
});

test('ranking: titles beginning with the query outrank incidental phrase matches', () => {
  const base = { providerId: 'midicollection', providerName: 'MIDI Collection', format: 'midi' as const,
    downloadable: true, previewAvailable: true, accessMethod: 'permitted_web_integration' as const, metadataConfidence: 'low' as const };
  const rows = rank(planQuery('One Piece'), [
    { ...base, id: 'incidental', title: 'Aaliyah Back In One Piece' },
    { ...base, id: 'series', title: 'One Piece Because We Are Alive' },
  ]);
  assert.deepEqual(rows.map(row => row.id), ['series', 'incidental']);
});

test('ranking: a direct file replaces a page-only listing of the same file even when its title scored lower', () => {
  const base = { providerName: 'X', format: 'midi' as const, previewAvailable: false, metadataConfidence: 'low' as const };
  const rows = rank(planQuery('Für Elise'), [
    { ...base, id: 'page', providerId: 'p', providerName: 'Page', title: 'Für Elise', downloadable: false, accessMethod: 'external_page_only',
      sourcePageUrl: 'https://p.example/elise', checksums: { sha1: '3'.repeat(40) } },
    { ...base, id: 'file', providerId: 'f', title: 'Beethoven - Elise (piano)', downloadable: true, accessMethod: 'documented_api',
      sourcePageUrl: 'https://f.example/elise', checksums: { sha1: '3'.repeat(40) } },
  ]);
  assert.deepEqual(rows.map(r => [r.id, r.downloadable]), [['file', true]]);
  assert.deepEqual(rows[0].alsoAt, [{ providerName: 'Page', sourcePageUrl: 'https://p.example/elise' }]);
});

test('Animezen: JSON-LD index with aliases, collection tracks and the site’s own download invitation', () => {
  const index = '<script type="application/ld+json">{"@type":"CollectionPage","hasPart":['
    + '{"name":"Your Lie in April MIDI Collection","url":"https://animezen.net/midis/your-lie-in-april"},'
    + '{"name":"Bleach MIDI Collection","url":"https://animezen.net/midis/bleach"},{"name":"Bad","url":"https://evil.example/midis/x"}]}</script>'
    + '<a href="/midis/your-lie-in-april">Your Lie in April <span class="midiItemAlias">also Shigatsu wa Kimi no Uso</span></a>';
  const collections = parseIndex(index);
  assert.deepEqual(collections.map(c => [c.slug, c.aliases]), [['your-lie-in-april', ['Shigatsu wa Kimi no Uso']], ['bleach', []]]);
  assert.deepEqual(matchCollections(planQuery('Shigatsu wa Kimi no Uso Orange'), collections).map(c => c.slug), ['your-lie-in-april']);
  assert.throws(() => parseIndex('<html></html>'), /changed its response format/);
  const album = (extra: string) => '<script type="application/ld+json">{"@type":"MusicAlbum","name":"Bleach","track":['
    + '{"name":"Wing Stock - Piano","url":"https://animezen.net/midis/Bleach%20-%20Wing%20Stock%20-%20Piano.mid"},'
    + `{"name":"Bad","url":"https://animezen.net/api/x.mid?y=1"}]}</script>${extra}`;
  const invited = parseCollection(album('<p>Preview any track in the browser or download it for your own synth.</p>'));
  assert.equal(invited.invited, true);
  assert.deepEqual(invited.tracks.map(t => t.name), ['Wing Stock - Piano']);
  assert.equal(parseCollection(album('<p>Listen online.</p>')).invited, false);
  assert.ok(animezen.paths.every(path => !path.test('https://animezen.net/api/midis?q=1')));
  assert.ok(animezen.paths.every(path => !path.test('https://animezen.net/midis?page=2')));
});

test('Mutopia: publisher licences, the reviewed Canon edition, impostor listings and pagination', () => {
  function table(id: number, licence: string, url: string) {
    const fields = ['Canon in D', 'by J. Pachelbel (1653–1706)', '', '', 'for Piano', '', '', '', 'Editor', licence];
    return '<table class="table-bordered result-table">' + fields.map(v => `<td>${v}</td>`).join('')
      + `<a href="piece-info.cgi?id=${id}">Details</a><a href="${url}">MIDI</a></table>`;
  }
  const file = 'https://www.mutopiaproject.org/ftp/A/B/B.mid';
  const { results, more } = parseMutopia(table(1, 'Restricted', file) + table(1700, reviewedCanon.licence, reviewedCanon.url)
    + table(3, 'Public Domain', `${file}-mids.zip`) + table(4, 'Public Domain', reviewedCanon.url) + '<a href="#">Next 10</a>');
  assert.deepEqual(results.map(r => [r.id, r.accessMethod, r.downloadable]), [
    ['mutopia:1', 'restricted', false], ['mutopia:1700', 'public_direct_url', true], ['mutopia:3', 'external_page_only', false],
    ['mutopia:4', 'external_page_only', false],
  ]);
  assert.deepEqual([results[1].checksums?.sha256, results[1].fileSizeBytes, results[1].attribution],
    [reviewedCanon.sha256, reviewedCanon.size, reviewedCanon.credit]);
  assert.match(results[3].usageRestrictions![0], /does not match the reviewed edition/);
  assert.equal(more, true);
  assert.deepEqual(parseMutopia('<p>No matches were found</p>').results, []);
  assert.throws(() => parseMutopia('<p>maintenance</p>'), /changed its response format/);
});

test('Mutopia searches a known composer with the title first and falls back to the title alone', async () => {
  const listing = (id: number) => `<table class="table-bordered result-table"><td>Canon in D</td><td>by J. Pachelbel</td>`
    + `<a href="piece-info.cgi?id=${id}">Details</a></table>`;
  const { http, calls } = client(url => ({ body: url.includes('searchingfor=pachelbel%20canon&') ? listing(1700) : listing(746) }), mutopia);
  const paging = pager();
  const rows = await mutopia.search('', { signal, http, plan: planQuery('Canon in D'), paging });
  assert.deepEqual([rows.map(r => r.id), paging.cursor], [['mutopia:1700'], 'pachelbel canon']);
  assert.equal(calls.length, 1);
  const none = client(url => ({ body: url.includes('beethoven') ? '<p>No matches were found</p>' : listing(9) }), mutopia);
  const fallback = pager();
  assert.deepEqual((await mutopia.search('', { signal, http: none.http, plan: planQuery('Für Elise'), paging: fallback })).map(r => r.id), ['mutopia:9']);
  assert.deepEqual(none.calls.map(c => new URL(c.url).searchParams.get('searchingfor')), ['beethoven fur elise', 'fur elise']);
  assert.equal(fallback.cursor, 'fur elise');
  await mutopia.search('', { signal, http: none.http, plan: planQuery('Für Elise'), paging: pager(2, fallback.cursor) });
  assert.equal(new URL(none.calls[2].url).searchParams.get('startat'), '10');
  assert.equal(new URL(none.calls[2].url).searchParams.get('searchingfor'), 'fur elise', 'later pages keep the query that worked');
});

test('Commons: actual MIDI MIME, scoped upload URL, supported licence statements and visible API errors', async () => {
  const info = {
    url: 'https://upload.wikimedia.org/wikipedia/commons/a/aa/Aria.mid', size: 1400, mime: 'audio/midi',
    descriptionurl: 'https://commons.wikimedia.org/wiki/File:Aria.mid', sha1: '1'.repeat(40),
    extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: '<b>Editor</b>' } },
  };
  const pages = [{ title: 'File:Aria.mid', imageinfo: [info] }, { title: 'File:B.mid', imageinfo: [{ ...info, extmetadata: undefined }] },
    { title: 'File:C.mid', imageinfo: [{ ...info, mime: 'application/pdf' }] },
    { title: 'File:D.mid', imageinfo: [{ ...info, extmetadata: { LicenseShortName: { value: 'CC BY-NC 4.0' } } }] },
    { title: 'File:E.mid', imageinfo: [{ ...info, url: 'https://evil.example.com/E.mid' }] },
    { title: 'File:Hidden.mid', imageinfo: [{ ...info, sha1: undefined, sha1hidden: true }] }, { title: 'File:Gone.mid' }];
  const { http } = client(() => json({ batchcomplete: true, query: { pages } }), commons);
  const rows = await commons.search('', { signal, http, plan: planQuery('Aria'), paging: pager() });
  assert.deepEqual(rows.map(r => [r.title, r.downloadable, r.accessMethod]),
    [['Aria', true, 'documented_api'], ['B', false, 'external_page_only'], ['D', false, 'restricted'], ['E', false, 'external_page_only']]);
  assert.deepEqual([rows[0].attribution, rows[0].checksums?.sha1], ['Editor', '1'.repeat(40)]);
  const busy = client(() => json({ error: { code: 'cirrussearch-too-busy-error' } }), commons);
  await assert.rejects(commons.search('', { signal, http: busy.http, plan: planQuery('Aria'), paging: pager() }), /Search is busy/);
  await assert.rejects(commons.search('', { signal, http: busy.http, plan: planQuery('Aria'), paging: pager() }), /Paused for 60s/);
  assert.equal(busy.calls.length, 1, 'Commons is not asked again while it is busy');
  const failing = client(() => json({ error: { code: 'internal_api_error_DBQueryError' } }), commons);
  await assert.rejects(commons.search('', { signal, http: failing.http, plan: planQuery('Aria'), paging: pager() }), /Commons: internal_api_error_DBQueryError/);
  const missing = client(() => json({}), commons);
  await assert.rejects(commons.search('', { signal, http: missing.http, plan: planQuery('Aria'), paging: pager() }), /Missing Commons search response/);
  const split = client(() => json({ continue: { iistart: '2019-10-19T02:19:24Z', continue: '||' }, query: { pages: [{ title: 'File:Aria.mid', imageinfo: [info] }, { title: 'File:Later.mid' }] } }), commons);
  const splitPaging = pager();
  assert.deepEqual((await commons.search('', { signal, http: split.http, plan: planQuery('Aria'), paging: splitPaging })).map(r => r.title), ['Aria'],
    'image-info continuation without gsroffset is not a format change');
  assert.equal(splitPaging.hasMore, false);
});

test('GitHub: only the reviewed repository at its pinned commit, with Git blob checksums', async () => {
  const [repo] = repositories;
  const tree = { truncated: false, tree: [
    { path: '01_Chopin_Waltz-No19-Aminor-Op-posth/01_01.MID', type: 'blob', size: 8840, sha: 'a'.repeat(40) },
    { path: '../escape.mid', type: 'blob', size: 10, sha: 'b'.repeat(40) },
    { path: 'README.md', type: 'blob', size: 10, sha: 'c'.repeat(40) },
  ] };
  const { http, calls } = client(() => json(tree), github);
  const rows = await github.search('', { signal, http, plan: planQuery('Chopin waltz'), paging: pager() });
  assert.equal(calls[0].url, `https://api.github.com/repos/${repo.owner}/${repo.repo}/git/trees/${repo.ref}?recursive=1`);
  assert.deepEqual(rows.map(r => [r.title, r.composer, r.checksums?.gitBlob, r.licence]),
    [['Waltz No. 19 in A minor, Op. posth. — take 01', 'Frédéric Chopin', 'a'.repeat(40), 'CC0 1.0']]);
  assert.match(rows[0].arrangement!, /Practice take/);
  assert.ok((await github.getDownloadInfo!(rows[0], { signal, http }))!.url.includes(`/${repo.ref}/`));
  for (const url of [rows[0].directDownloadUrl!.replace(repo.ref, 'main'), rows[0].directDownloadUrl!.replace(repo.repo, 'other')]) {
    assert.equal(await github.getDownloadInfo!({ ...rows[0], directDownloadUrl: url }, { signal, http }), null);
  }
  await assert.rejects(http.json(`https://api.github.com/repos/${repo.owner}/${repo.repo}/git/trees/main?recursive=1`, { signal }), /Unsupported/);
  await assert.rejects(http.bytes(`https://raw.githubusercontent.com/${repo.owner}/other/${repo.ref}/a.mid`, { signal }), /Unsupported/);
});

test('FreeMIDI: public search listings open the source page and never offer a fake download', () => {
  const rows = parseFreeMidi('<a href="download3-15836-river-flows-in-you-yiruma">River Flows In You</a>'
    + '<a href="/movietheme-1992-harry-potter">Harry Potter</a><a href="getter-15836">Download</a><a href="https://evil.example/download3-1-x">x</a>');
  assert.deepEqual(rows.map(r => [r.title, r.sourcePageUrl, r.downloadable, r.accessMethod]), [
    ['River Flows In You', 'https://freemidi.org/download3-15836-river-flows-in-you-yiruma', false, 'external_page_only'],
    ['Harry Potter', 'https://freemidi.org/movietheme-1992-harry-potter', false, 'external_page_only'],
  ]);
});

test('cold MIDI Collection publishes matches beyond 20s without extending other sources, then retries only a stalled list', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 });
  const base = 'https://midicollection.com';
  const index = Array.from({ length: 7 }, (_, i) => `<loc>${base}/sitemap-songs-${i + 1}.xml</loc>`).join('');
  let stall = true;
  const { fetcher, calls } = fakeFetch(url => {
    if (url === `${base}/sitemap.xml`) return { body: index };
    const n = /sitemap-songs-(\d)\.xml$/.exec(url)?.[1];
    if (n === '7' && stall) return { hang: true };
    return { body: `<loc>${base}/song/${n}/${n === '1' ? 'unrelated' : 'orange-your-lie-in-april'}</loc>` };
  });
  const times: number[] = [];
  const http = createHttp(async (url, init) => {
    times.push(Date.now());
    if (url !== `${base}/sitemap.xml`) await new Promise<void>(resolve => setTimeout(resolve, 3500));
    return fetcher(url, init);
  });
  const fast: MidiSearchProvider = { ...midicollection, id: 'fast', name: 'Fast', search: async () => [{
    id: 'fast:1', providerId: 'fast', providerName: 'Fast', title: 'Orange Your Lie in April', format: 'midi',
    downloadable: true, previewAvailable: true, accessMethod: 'documented_api', metadataConfidence: 'high',
  }] };
  const stalled: MidiSearchProvider = { ...fast, id: 'stalled', name: 'Stalled', search: () => new Promise(() => {}) };
  const engine = createOrchestrator({ http, providers: [midicollection, fast, stalled] });
  const tick = async (ms: number) => {
    t.mock.timers.tick(ms);
    await new Promise<void>(resolve => setImmediate(resolve));
  };
  const query = 'Orange — Your Lie in April';
  const session = engine.search(query);
  await tick(0);
  assert.deepEqual(session.snapshot().results.map(r => r.id), ['fast:1']);
  await tick(1500);
  for (let n = 1; n <= 6; n++) {
    await tick(3500);
    const current = session.snapshot();
    assert.deepEqual(current.providers[0].progress, { completed: n, total: 7 });
    assert.equal(current.results.length, n, 'fast provider plus matches since list 2');
  }
  assert.equal(session.snapshot().providers[2].code, 'timeout', 'other providers still have a 20s deadline');
  assert.equal(session.snapshot().status, 'searching');
  await tick(3500);
  await tick(16_500);
  const partial = await session.done;
  assert.equal(partial.results.length, 6);
  assert.match(partial.providers[0].warnings![0], /incomplete/);
  assert.ok(calls.at(-1)!.init.signal.aborted);
  stall = false;
  const retry = engine.search(query);
  await tick(0);
  await tick(3500);
  await tick(16_500);
  const complete = await retry.done;
  assert.equal(complete.results.length, 7);
  assert.equal(complete.providers[0].warnings, undefined);
  assert.equal(calls.length, 9, 'only list 7 was fetched twice');
  assert.ok(times.slice(1).every((at, i) => at - times[i] >= 1500));
});

test('progress without hits is bounded by the cold-index cap and cannot revive a cancelled search', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 });
  let advance: (list: number) => void;
  const provider: MidiSearchProvider = {
    ...midicollection,
    search: (_, { progress }) => new Promise(() => { advance = list => progress?.(list, 7, []); }),
  };
  const engine = createOrchestrator({ http: createHttp(fakeFetch(() => undefined).fetcher), providers: [provider] });
  const session = engine.search('Orange');
  for (let n = 1; n <= 3; n++) {
    t.mock.timers.tick(19_000);
    advance!(n);
  }
  t.mock.timers.tick(3000);
  const partial = await session.done;
  assert.match(partial.providers[0].warnings![0], /3 of 7/);
  const next = engine.search('Orange');
  advance!(1);
  next.cancel();
  advance!(2);
  assert.equal((await next.done).status, 'cancelled');
  assert.equal(next.snapshot().providers[0].progress?.completed, 1);
});

test('orchestrator: progressive results, failures, timeouts, joined submits, pagination, cache and cancellation', async () => {
  let pages = 0;
  const make = (id: string, search: (paging: SearchPaging) => Promise<MidiSearchResult[]>): MidiSearchProvider => ({
    id, name: id.toUpperCase(), hosts: [], paths: [], spacingMs: 0, pagination: id === 'paged' ? 'page' : 'none',
    search: (_, { paging }) => search(paging),
  });
  const row = (id: string): MidiSearchResult => ({ id, providerId: id.split(':')[0], providerName: 'X', title: 'Aria', format: 'midi',
    downloadable: true, previewAvailable: true, accessMethod: 'documented_api', metadataConfidence: 'high' });
  const providers = [
    make('fast', async () => [row('fast:1')]),
    make('down', async () => { throw new TypeError('Network request failed'); }),
    make('slow', () => new Promise(() => {})),
    make('paged', async paging => { pages++; paging.hasMore = paging.page < 2; return [row(`paged:${paging.page}`)]; }),
    make('odd', async () => shapeError('ODD')),
  ];
  const search = createOrchestrator({ http: createHttp(fakeFetch(() => undefined).fetcher), providers, timeoutMs: 50 });
  const updates: SearchSnapshot[] = [];
  const session = search.search('Aria', s => updates.push(s));
  assert.equal(search.search('Aria MIDI'), session, 'a repeated submit joins the search in flight');
  const done = await session.done;
  assert.ok(updates.some(u => u.status === 'searching' && u.results.length > 0), 'results arrive before every provider answers');
  assert.deepEqual(done.providers.map(p => [p.id, p.state]),
    [['fast', 'done'], ['down', 'failed'], ['slow', 'failed'], ['paged', 'done'], ['odd', 'failed']]);
  assert.equal(done.providers[1].error, 'Couldn’t reach DOWN.');
  assert.equal(done.providers[2].error, 'SLOW took too long to answer.');
  assert.equal(done.providers[4].error, 'ODD changed its response format.', 'the actual reason stays visible');
  const more = await session.loadMore();
  assert.deepEqual(more.results.map(r => r.id).sort(), ['fast:1', 'paged:1', 'paged:2']);
  assert.equal(more.providers.find(p => p.id === 'paged')!.hasMore, false);
  const cached = await search.search('Aria').done;
  assert.equal(cached.results.length, 2);
  await search.search('Aria').loadMore();
  assert.equal(pages, 2, 'repeated pages come from the cache');
  const late = search.search('Another song');
  late.cancel();
  const stopped = await late.done;
  assert.equal(stopped.status, 'cancelled');
  assert.ok(stopped.providers.filter(p => p.id !== 'fast' && p.id !== 'odd').every(p => p.code === 'cancelled'));
});
