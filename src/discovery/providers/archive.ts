import { z } from 'zod';
import { MAX_BYTES } from '../../music/common';
import { ProviderError, type ProviderHttp } from '../http';
import { keywords, normalize } from '../query';
import type { MidiSearchOptions, MidiSearchProvider, MidiSearchResult } from '../types';
import { baseResult, categories, deniedRights, enc, encodePath, fileTitle, flag, licenceTerms, list, plain, shapeError } from './common';

const BASE = 'https://archive.org';
const identifierPattern = /^[A-Za-z0-9][\w.-]{0,199}$/;
const storageHost = /^[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})*\.archive\.org$/;
const storageDir = /^\/[\w.-]{1,40}(?:\/[\w.-]{1,200}){1,4}$/;
const field = z.union([z.string(), z.array(z.string())]).optional();
const candidate = z.object({ identifier: z.string(), title: field, creator: field, collection: field, subject: field });
const scrape = z.object({
  items: z.array(candidate),
  cursor: z.string().optional(),
  total: z.number().optional(),
});
const advanced = z.object({ response: z.object({ docs: z.array(candidate) }) });
const location = z.object({ server: z.string(), dir: z.string() });
const item = z.object({
  is_dark: z.unknown().optional(),
  'access-restricted': z.unknown().optional(),
  'access-restricted-item': z.unknown().optional(),
  dir: z.string().optional(),
  server: z.string().optional(),
  workable_servers: z.array(z.string()).optional(),
  alternate_locations: z.object({ workable: z.array(location).optional() }).loose().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  files: z.array(z.object({
    name: z.string(), format: z.string().optional(), size: z.coerce.number().optional(),
    sha1: z.string().optional(), md5: z.string().optional(), private: z.unknown().optional(),
    rights: field, licenseurl: field, 'access-restricted': z.unknown().optional(),
    'access-restricted-item': z.unknown().optional(),
  }).loose()).optional(),
});
type Item = z.infer<typeof item>;
type Candidate = z.infer<typeof candidate>;
interface Cursor { pending: readonly Candidate[]; next?: string; started: boolean }

const restrictedCollections = new Set(['loggedin', 'printdisabled', 'inlibrary', 'lendinglibrary', 'americana_restricted']);
const perPage = 4;

export const archivePaths = [
  /^https:\/\/archive\.org\/services\/search\/v1\/scrape\?q=[^#]+$/,
  /^https:\/\/archive\.org\/advancedsearch\.php\?q=[^#]+$/,
  /^https:\/\/archive\.org\/metadata\/[A-Za-z0-9][\w.-]{0,199}$/,
  /^https:\/\/archive\.org\/download\/[A-Za-z0-9][\w.-]{0,199}\/[^?#]+\.midi?$/i,
];

function clause(text: string) {
  const words = keywords(text).slice(0, 8);
  return words.length ? `(${words.join(' AND ')})` : '';
}

// Item-level metadata from search ranks which items to open. File names decide which MIDI rows to show.
function itemScore(words: readonly string[], candidate: Candidate) {
  const text = normalize([candidate.identifier.replace(/[-_.]+/g, ' '), ...list(candidate.title), ...list(candidate.creator),
    ...list(candidate.subject)].join(' '));
  return words.filter(word => ` ${text} `.includes(` ${word} `)).length;
}

const midiFile = (name: string) => /\.midi?$/i.test(name) && !/(?:^|\/)\.|\.\.|[\\?#]/.test(name);

// Internet Archive documents selected-file downloads (help.archive.org/help/how-to-download-files,
// archive.org/developers/bots.html). That makes retrieval available, not reuse licensed. Unknown rights stay unknown.
export function archiveRights(data: Item, file?: NonNullable<Item['files']>[number]) {
  const meta = data.metadata ?? {};
  const collections = list(meta.collection);
  const statements = [...list(meta.rights), ...list(file?.rights)];
  const statement = statements.join(' ');
  const terms = licenceTerms(list(file?.licenseurl)[0] ?? list(meta.licenseurl)[0], statement);
  const restricted = flag(data.is_dark) || flag(data['access-restricted-item']) || flag(data['access-restricted'])
    || flag(meta['access-restricted-item']) || flag(meta['access-restricted']) || flag(meta.private)
    || collections.some(c => restrictedCollections.has(c))
    || flag(file?.private) || flag(file?.['access-restricted']) || flag(file?.['access-restricted-item']);
  const denied = deniedRights.test(statement);
  const state = restricted ? 'restricted' as const : denied ? 'denied' as const : terms.known ? 'licensed' as const : 'unknown' as const;
  const reason = {
    restricted: 'Access restricted by Internet Archive.',
    denied: terms.known ? 'The item’s rights text conflicts with its licence link. Open the item to check.' : `Rights: ${plain(statement, 160)}`,
    unknown: statement.trim()
      ? `Uploader rights statement (unverified): ${plain(statement, 160)}. Check the item before reusing or sharing.`
      : 'No licence stated. Rights are unknown; check the item before reusing or sharing.',
    licensed: undefined,
  }[state];
  return { state, licence: terms.licence, restrictions: reason ? [reason] : terms.restrictions };
}

const retrievable = (state: ReturnType<typeof archiveRights>['state']) => state === 'licensed' || state === 'unknown';

export const archive: MidiSearchProvider = {
  id: 'archive', name: 'Internet Archive', hosts: ['archive.org'], paths: archivePaths, spacingMs: 1000, pagination: 'cursor',
  async search(_, { signal, http, plan, paging, warn }) {
    // Never mutate the caller's cursor: it may be cached, and a failed or cancelled page must not move it.
    const previous = paging.cursor as Cursor | undefined;
    let state: Cursor = previous ? { ...previous, pending: [...previous.pending] } : { pending: [], started: false };
    const words = keywords(plan.phrase);
    if (!state.pending.length && (!state.started || state.next)) {
      const sent = plan.variants.slice(0, 3);
      const terms = [...new Set(sent.map(clause).filter(Boolean))];
      if (!terms.length) return [];
      const q = `(${terms.join(' OR ')}) AND format:(MIDI)`;
      const fields = ['identifier', 'title', 'creator', 'collection', 'subject'];
      const url = `${BASE}/services/search/v1/scrape?q=${enc(q)}&fields=${fields.join(',')}&count=100`
        + (state.next ? `&cursor=${enc(state.next)}` : '');
      const parsed = scrape.safeParse(await http.json(url, { signal, maxBytes: 1024 * 1024 }));
      if (!parsed.success) shapeError('Internet Archive');
      // Only items that carry a searched word in their identifier, title, creator or subject are opened.
      const searched = [...new Set(sent.flatMap(keywords))];
      let unrelated = false;
      const relate = (items: readonly Candidate[]) => {
        const valid = items.filter(c => identifierPattern.test(c.identifier));
        const rows = valid.map((c, i) => ({ c, i, s: itemScore(words, c), any: itemScore(searched, c) })).filter(row => row.any > 0);
        unrelated ||= valid.length > 0 && !rows.length;
        return rows.sort((a, b) => b.s - a.s || b.any - a.any || a.i - b.i).map(row => row.c);
      };
      let pending = relate(parsed.data.items);
      let next = pending.length ? parsed.data.cursor : undefined;
      // The scrape service has answered with another search's items, or none, while the documented Advanced Search
      // answered the same query correctly (observed 2026-12-28). A first page with nothing related asks it once.
      if (!pending.length && !state.started) {
        const alt = advanced.safeParse(await http.json(`${BASE}/advancedsearch.php?q=${enc(q)}&`
          + `${fields.map(f => `fl%5B%5D=${f}`).join('&')}&rows=100&page=1&output=json`, { signal, maxBytes: 1024 * 1024 }));
        if (!alt.success) shapeError('Internet Archive');
        pending = relate(alt.data.response.docs);
        next = undefined;
      }
      if (unrelated && !pending.length) {
        warn?.('Internet Archive answered with items unrelated to this search, so they were skipped. Try again shortly.');
      }
      state = { started: true, next, pending };
    }
    const batch = state.pending.slice(0, perPage);
    const results: MidiSearchResult[] = [];
    for (const candidate of batch) {
      try {
        results.push(...await files(candidate, words, http, signal));
      } catch (cause) {
        const error = cause as ProviderError;
        if (signal.aborted || error.code === 'rate_limited' || error.code === 'cancelled') throw cause;
        const message = `Couldn’t read the file list for “${plain(list(candidate.title)[0] ?? candidate.identifier, 80)}”: ${error.message ?? 'unexpected response'}`;
        warn?.(message);
        results.push(listing(candidate, message));
      }
    }
    paging.cursor = { ...state, pending: state.pending.slice(perPage) } satisfies Cursor;
    paging.hasMore = state.pending.length > perPage || !!state.next;
    return results;
  },
  async getDownloadInfo(result, { signal, http }) {
    const match = /^archive:([^/]+)\/(.+)$/.exec(result.id);
    if (!match || !result.downloadable || !identifierPattern.test(match[1]) || !midiFile(match[2])) return null;
    const [, identifier, name] = match;
    // Re-read the item so the decision and the storage route are current, not from a cached search.
    const parsed = item.safeParse(await http.json(`${BASE}/metadata/${identifier}`, { signal, maxBytes: 2 * 1024 * 1024 }));
    if (!parsed.success) shapeError('Internet Archive');
    const file = parsed.data.files?.find(entry => entry.name === name);
    const rights = archiveRights(parsed.data, file);
    if (!file || !retrievable(rights.state) || rights.licence !== result.licence
      || (result.fileSizeBytes !== undefined && file.size !== result.fileSizeBytes)
      || (result.checksums?.sha1 && file.sha1 !== result.checksums.sha1)) {
      throw new ProviderError('invalid_response', 'This file or its rights changed since the search. Search again.');
    }
    const dir = parsed.data.dir;
    // Each storage location has its own directory: workable_servers serve the item's dir, alternates serve theirs.
    const routes = [
      ...(parsed.data.alternate_locations?.workable ?? []).map(entry => ({ host: entry.server, dir: entry.dir })),
      ...(parsed.data.workable_servers ?? []).map(host => ({ host, dir })),
    ].map(route => ({ host: route.host.toLowerCase(), dir: route.dir }))
      .filter((route): route is { host: string; dir: string } => storageHost.test(route.host) && !!route.dir && storageDir.test(route.dir)
        && route.dir.endsWith(`/${identifier}`));
    if (!routes.length) throw new ProviderError('invalid_response', 'Internet Archive did not report a storage location.');
    return {
      url: `${BASE}/download/${identifier}/${encodePath(name)}`, fileName: name.split('/').pop()!,
      expectedBytes: file.size, checksums: { sha1: result.checksums?.sha1, md5: result.checksums?.md5 },
      // archive.org/download answers with a redirect to one of the item's workable storage routes.
      redirectRoutes: [...new Map(routes.map(r => [`${r.host}${r.dir}`, { host: r.host, path: `${r.dir}/${name}` }])).values()],
    };
  },
};

function listing(candidate: Candidate, note: string): MidiSearchResult {
  const title = plain(list(candidate.title)[0] ?? candidate.identifier, 200);
  return baseResult({
    id: `archive:${candidate.identifier}`, providerId: 'archive', providerName: 'Internet Archive', title,
    artist: list(candidate.creator)[0], description: note,
    collection: list(candidate.collection).filter(c => !c.startsWith('fav-')).join(', ') || undefined,
    sourcePageUrl: `${BASE}/details/${candidate.identifier}`, accessMethod: 'external_page_only', metadataConfidence: 'low',
    categories: categories(title, ...list(candidate.subject)),
  });
}

async function files(candidate: Candidate, words: readonly string[], http: ProviderHttp, signal: MidiSearchOptions['signal']) {
  let data: Item;
  try {
    const parsed = item.safeParse(await http.json(`${BASE}/metadata/${candidate.identifier}`, { signal, maxBytes: 2 * 1024 * 1024 }));
    if (!parsed.success) shapeError('Internet Archive');
    data = parsed.data;
  } catch (cause) {
    if ((cause as ProviderError).code === 'too_large') return [listing(candidate, 'Large collection. Open it on Internet Archive to choose a file.')];
    throw cause;
  }
  const meta = data.metadata ?? {};
  const title = plain(list(meta.title)[0] ?? list(candidate.title)[0] ?? candidate.identifier, 200);
  const collections = list(meta.collection ?? candidate.collection);
  const creator = plain(list(meta.creator)[0] ?? '', 160) || undefined;
  const subject = list(meta.subject).join('; ');
  const description = plain(list(meta.description)[0] ?? '', 280) || undefined;
  const midi = (data.files ?? []).filter(file => midiFile(file.name)
    && (file.size === undefined || (file.size >= 14 && file.size <= MAX_BYTES)));
  if (!midi.length) return [];
  const named = midi.length <= 12 ? midi : midi.filter(file => words.some(word => normalize(file.name).split(' ').includes(word)));
  const shown = (named.length ? named : midi).slice(0, 12);
  return shown.map(file => {
    const rights = archiveRights(data, file);
    const direct = retrievable(rights.state);
    const single = midi.length === 1;
    const name = fileTitle(file.name);
    const fileText = `${title} ${name} ${subject}`;
    return baseResult({
      id: `archive:${candidate.identifier}/${file.name}`, providerId: 'archive', providerName: 'Internet Archive',
      title: single ? title : name, context: single ? undefined : title, artist: creator, description,
      collection: collections.filter(c => !c.startsWith('fav-')).join(', ') || undefined,
      fileName: file.name.split('/').pop(), fileSizeBytes: file.size,
      sourcePageUrl: `${BASE}/details/${candidate.identifier}`,
      directDownloadUrl: direct ? `${BASE}/download/${candidate.identifier}/${encodePath(file.name)}` : undefined,
      downloadable: direct, previewAvailable: direct,
      accessMethod: direct ? 'documented_api' : rights.state === 'restricted' ? 'restricted' : 'external_page_only',
      metadataConfidence: 'medium', licence: rights.licence, usageRestrictions: rights.restrictions,
      attribution: [title, creator, rights.licence, `archive.org/details/${candidate.identifier}`].filter(Boolean).join(' · ').slice(0, 512),
      checksums: { sha1: /^[a-f0-9]{40}$/.test(file.sha1 ?? '') ? file.sha1 : undefined, md5: /^[a-f0-9]{32}$/.test(file.md5 ?? '') ? file.md5 : undefined },
      arrangement: /\bpiano\b/i.test(fileText) ? 'Piano' : undefined,
      categories: categories(fileText, collections.join(' ')),
    });
  });
}
