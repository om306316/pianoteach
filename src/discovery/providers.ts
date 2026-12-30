import { z } from 'zod';
import { MAX_BYTES } from '../music/common';
import { browserUrl, groupResults, type MidiResult, type SearchQuery } from './model';
import { midiHost, SourceError, type ReadMetadata } from './network';

export interface MidiSearchProvider {
  id: string;
  name: string;
  staticIndex?: boolean;
  search(query: SearchQuery, read: ReadMetadata): Promise<MidiResult[]>;
}

const enc = encodeURIComponent;
const text = z.string().max(2048);
const entities: Record<string, string> = { amp: '&', nbsp: ' ', quot: '"', lt: '<', gt: '>', apos: "'", rsquo: '’', ndash: '–' };

// Extract bounded, plain text only, never render remote markup or follow embedded third-party links.
function plain(value: string) {
  return value.replace(/<[^>]*>/g, ' ').replace(/&(#x?[\da-f]+|[a-z]+);/gi, (_, key: string) => {
    if (!key.startsWith('#')) return Object.hasOwn(entities, key) ? entities[key] : ' ';
    const code = Number(key.slice(1).replace(/^x/i, '0x'));
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  }).replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, 512);
}

function cells(row: string) {
  return [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(match => plain(match[1]));
}

function page(sourceName: string, title: string, sourceUrl: string, key = sourceUrl): MidiResult {
  return { id: `${sourceName}:${key}`, title, sourceName, sourceUrl, format: 'unknown', access: 'page', licenceStatus: 'unknown' };
}

const wordpress = z.object({ content: z.string() });
async function publicPage(read: ReadMetadata, site: string, slug: string) {
  const url = `https://public-api.wordpress.com/rest/v1.1/sites/${site}/posts/slug:${slug}?fields=content`;
  return wordpress.parse(JSON.parse(await read(url))).content;
}

export const kenzie: MidiSearchProvider = {
  id: 'kenzie', name: 'Kenzie Smith Piano', staticIndex: true,
  async search(_, read) {
    const slug = 'free-anime-sheet-music';
    const html = await publicPage(read, 'kenziesmithpiano.com', slug);
    const results: MidiResult[] = [];
    let context = '';
    for (const part of html.split(/(?=<h[25]\b)/i)) {
      const heading = part.match(/^<h([25])\b[^>]*>([\s\S]*?)<\/h\1>/i);
      if (!heading) continue;
      const title = plain(heading[2]).replace(/:$/, '');
      if (heading[1] === '2') { context = title; continue; }
      const midi = [...part.matchAll(/<a\b[^>]*href="https:\/\/[^"]+"[^>]*>([\s\S]*?)<\/a>/gi)]
        .some(anchor => plain(anchor[1]).toUpperCase() === 'MIDI');
      results.push({ ...page(this.name, title, `https://kenziesmithpiano.com/${slug}/`, String(results.length)),
        context, arranger: 'Kenzie Smith', ...(midi && { format: 'midi', access: 'visit' }) });
    }
    if (!results.length) throw new SourceError('The score index changed.');
    return results;
  },
};

export const animeMidi: MidiSearchProvider = {
  id: 'anime', name: 'AnimeMidi', staticIndex: true,
  async search(_, read) {
    const slug = 'sheet-music-midi-files';
    const html = await publicPage(read, 'animemidi.wordpress.com', slug);
    const results: MidiResult[] = [];
    for (const table of html.split(/<tbody\b[^>]*>/i).slice(1)) {
      let context = '';
      for (const row of table.split('</tbody>')[0].split('</tr>')) {
        const fields = cells(row);
        if (fields.length !== 4 || !fields[2] || !fields[3]) continue;
        context = fields[0] || context;
        results.push({ ...page(this.name, fields[2], `https://animemidi.wordpress.com/${slug}/`, String(results.length)),
          context, access: 'unknown' });
      }
    }
    if (!results.length) throw new SourceError('The score index changed.');
    return results;
  },
};

const github = 'https://api.github.com';
const tree = z.object({ truncated: z.literal(false), tree: z.array(z.object({
  path: text, type: text, size: z.number().optional(), sha: z.string().regex(/^[a-f0-9]{40}$/),
})) });
export const pianoSheets: MidiSearchProvider = {
  id: 'sheets', name: 'PianoSheets', staticIndex: true,
  async search(_, read) {
    const directory = tree.parse(JSON.parse(await read(`${github}/repos/jkleinne/PianoSheets/git/trees/master?recursive=1`)));
    return directory.tree.flatMap(file => {
      if (file.type !== 'blob' || !/\.(?:midi?|pdf|musicxml|mxl)$/i.test(file.path)) return [];
      const parts = file.path.split('/');
      if (parts.some(value => !value || value === '..' || value === '.')) return [];
      const url = `https://github.com/jkleinne/PianoSheets/blob/master/${parts.map(enc).join('/')}`;
      const title = parts.pop()!.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
      const format = /\.pdf$/i.test(file.path) ? 'pdf' : /\.midi?$/i.test(file.path) ? 'midi' : 'musicxml';
      return [{ ...page(this.name, title, url), context: parts.join(' · '), fileSize: file.size, fileKey: `blob:${file.sha}`,
        format, access: format === 'midi' ? 'visit' : format } satisfies MidiResult];
    });
  },
};

const repositories = z.object({ items: z.array(z.object({ full_name: text, description: z.string().nullish() })) });
export const repositorySearch: MidiSearchProvider = {
  id: 'github', name: 'GitHub repositories',
  async search(query, read) {
    const url = `${github}/search/repositories?q=${enc(`"${query.title}" midi in:name,description,readme`)}&per_page=8`;
    return repositories.parse(JSON.parse(await read(url))).items.flatMap(item => {
      if (!/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(item.full_name)) return [];
      // Search includes READMEs. A repository hit is a lead, not evidence that it contains the file.
      return [{ ...page(this.name, item.full_name, `https://github.com/${item.full_name}`),
        context: plain(item.description ?? '') }];
    });
  },
};

const archiveResponse = z.object({ response: z.object({ docs: z.array(z.object({
  title: text, identifier: text, format: z.array(text), licenseurl: text.optional(),
})) }) });
const archiveDirectory = z.object({ result: z.array(z.object({
  name: text, format: text.optional(), size: z.coerce.number().int().nonnegative().optional(),
  sha1: z.string().regex(/^[a-f0-9]{40}$/).optional(), private: z.union([z.boolean(), text]).optional(),
})) });

export const archive: MidiSearchProvider = {
  id: 'archive', name: 'Internet Archive',
  async search(query, read) {
    const term = query.title.replace(/\b(\w{4,})s\b/g, '$1*').replace(/ /g, ' AND ');
    const url = `https://archive.org/advancedsearch.php?q=${enc(`title:(${term}) AND format:"MIDI"`)}`
      + '&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=format&fl%5B%5D=licenseurl&rows=20&output=json';
    const { response } = archiveResponse.parse(JSON.parse(await read(url)));
    const listings = response.docs.flatMap(item => {
      if (!item.format.includes('MIDI') || !/^[\w][\w.-]{0,199}$/.test(item.identifier)) return [];
      return [{ ...page(this.name, plain(item.title), `https://archive.org/details/${item.identifier}`),
        format: 'midi', access: 'visit', licence: item.licenseurl, licenceStatus: item.licenseurl ? 'unverified' : 'unknown' } satisfies MidiResult];
    });
    // An item can hold multiple MIDIs, sometimes copied between items. Read only bounded directory metadata.
    const ranked = groupResults(query, listings).flatMap(group => group.versions);
    const results: MidiResult[] = [];
    for (const [index, item] of ranked.entries()) {
      if (index >= 3) { results.push(item); continue; }
      const identifier = item.sourceUrl.split('/').at(-1);
      try {
        const data = await read(`https://archive.org/metadata/${identifier}/files`);
        const files = archiveDirectory.parse(JSON.parse(data)).result.filter(file =>
          file.format === 'MIDI' && /\.midi?$/i.test(file.name) && file.size !== 0);
        if (!files.length) {
          results.push({ ...item, format: 'unknown', access: 'unknown', warning: 'No standalone MIDI confirmed in the directory.' });
        }
        for (const [i, file] of files.slice(0, 20).entries()) {
          const restricted = file.private === true || file.private === 'true';
          results.push({ ...item, id: `${item.id}:${i}`, fileSize: file.size, context: plain(file.name),
            fileKey: file.sha1 && `sha1:${file.sha1}`,
            ...(restricted && { access: 'restricted', licenceStatus: 'restricted' }) });
        }
      } catch (cause) {
        const message = cause instanceof SourceError ? cause.message : 'Directory unavailable.';
        results.push({ ...item, warning: `Item listing only. ${message}` }, ...ranked.slice(index + 1));
        break;
      }
    }
    return results;
  },
};

const webResponse = z.array(z.object({ URL: text, Title: text, Snippet: z.string().optional(), Description: z.string().optional() }));
export const wiby: MidiSearchProvider = {
  id: 'wiby', name: 'Wiby',
  async search(query, read) {
    const rows = webResponse.parse(JSON.parse(await read(`https://wiby.me/json/?q=${enc(`${query.phrase} midi`)}`)));
    return rows.slice(0, 12).flatMap(row => {
      const url = browserUrl(row.URL);
      const context = plain(`${row.Snippet ?? ''} ${row.Description ?? ''}`);
      if (!url || !/\bmidi?\b/i.test(`${row.Title} ${context} ${url}`)) return [];
      return [{ ...page(this.name, plain(row.Title) || url.split('/')[2], url), context: context.slice(0, 200) }];
    });
  },
};

const commonsResponse = z.object({
  error: z.object({ code: text }).optional(), batchcomplete: z.boolean().optional(),
  query: z.object({ pages: z.array(z.object({ title: text, imageinfo: z.array(z.object({
    url: text, descriptionurl: text, mime: text, size: z.number(), sha1: text,
    extmetadata: z.record(z.string(), z.object({ value: z.string() })).optional(),
  })).optional() })) }).optional(),
});
export const commons: MidiSearchProvider = {
  id: 'commons', name: 'Wikimedia Commons',
  async search(query, read) {
    const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search'
      + `&gsrsearch=${enc(`filemime:audio/midi ${query.title}`)}&gsrnamespace=6&gsrlimit=10&prop=imageinfo`
      + '&iiprop=url%7Csize%7Cmime%7Csha1%7Cextmetadata&iiextmetadatafilter=LicenseShortName%7CLicenseUrl%7CArtist%7CCredit';
    const reply = commonsResponse.parse(JSON.parse(await read(url)));
    if (reply.error) throw new SourceError(`Commons: ${plain(reply.error.code)}`, 60_000);
    if (!reply.query && !reply.batchcomplete) throw new SourceError('Missing Commons search response.');
    return (reply.query?.pages ?? []).flatMap(row => {
      const info = row.imageinfo?.[0];
      if (!info || !/^audio\/(x-)?midi$/i.test(info.mime) || !info.descriptionurl.startsWith('https://commons.wikimedia.org/')) return [];
      const credit = (key: string) => plain(info.extmetadata?.[key]?.value ?? '');
      const licence = credit('LicenseShortName');
      const midi = info.url;
      const restricted = /(?:\bNC\b|\bND\b|noncommercial|noderivatives)/i.test(licence);
      const direct = commonsLicence.test(licence) && midiHost(midi) === this.name
        && info.size >= 14 && info.size <= MAX_BYTES;
      return [{ ...page(this.name, row.title.replace(/^File:/, '').replace(/\.midi?$/i, ''), info.descriptionurl),
        format: 'midi', fileKey: `sha1:${info.sha1}`, fileSize: info.size, licence,
        attribution: [credit('Artist'), credit('Credit'), credit('LicenseUrl')].filter(Boolean).join(' · ').slice(0, 512),
        licenceStatus: restricted ? 'restricted' : licence ? 'unverified' : 'unknown',
        access: direct ? 'direct' : restricted ? 'restricted' : 'visit', downloadUrl: direct ? midi : undefined }];
    });
  },
};

export const mutopiaLicence = /^(?:Public Domain|Creative Commons Attribution(?:-ShareAlike)? (?:[1-4]\.0|2\.5))$/;
export const commonsLicence = /^CC(?:0 1\.0| BY(?:-SA)? (?:[1-4]\.0|2\.5))$/;
const publisher = 'https://www.mutopiaproject.org/cgibin/';
// Exact publisher edition reviewed in docs/CONTENT_LICENSING_REGISTER.md. Not an assertion about other arrangements.
export const reviewedCanon = {
  sourceUrl: `${publisher}piece-info.cgi?id=1700`,
  licence: 'Creative Commons Attribution 3.0',
  url: 'https://www.mutopiaproject.org/ftp/PachelbelJ/CanonInD/CanonInD.mid',
  size: 1370,
  sha256: '1358ba0799aeb727be0ef155fc9090ea55762a3b41f85d3dbb02918f4ac66515',
  credit: 'Canon in D · Johann Pachelbel · Anonymous, after Jim Paterson (mfiles.co.uk), © 2009 · Mutopia-2009/09/07-1700 · CC BY 3.0 https://creativecommons.org/licenses/by/3.0/',
} as const;

export const mutopia: MidiSearchProvider = {
  id: 'mutopia', name: 'Mutopia',
  async search(query, read) {
    const results: MidiResult[] = [];
    for (const offset of [0, 10]) {
      const html = await read(`${publisher}make-table.cgi?searchingfor=${enc(query.title)}&startat=${offset}`);
      const tables = html.split(/<table class="table-bordered result-table">/i).slice(1);
      if (!tables.length && !/no matches were found/i.test(html)) throw new SourceError('The publisher index changed.');
      for (const block of tables) {
        const table = block.split('</table>')[0];
        const fields = cells(table);
        const id = table.match(/href="piece-info\.cgi\?id=(\d+)"/)?.[1];
        if (!id || !fields[0]) continue;
        const licence = fields[9];
        const direct = table.match(/href="([^"]+\.midi?)"/i)?.[1];
        const composer = fields[1].replace(/^by /, '').replace(/\s*\([^)]*\)$/, '');
        const sourceUrl = `${publisher}piece-info.cgi?id=${id}`;
        const reviewed = sourceUrl === reviewedCanon.sourceUrl && direct === reviewedCanon.url && licence === reviewedCanon.licence;
        const permitted = mutopiaLicence.test(licence);
        const downloadUrl = direct && midiHost(direct) === this.name && permitted ? direct : undefined;
        const midi = !!direct || /-mids\.zip"/i.test(table);
        const pdf = /\.pdf"/i.test(table);
        results.push({
          ...page(this.name, fields[0], sourceUrl), composer: reviewed ? 'Johann Pachelbel' : composer,
          instrument: fields[4]?.replace(/^for /, ''),
          context: [fields[2], fields[8]].filter(Boolean).join(' · '), licence,
          licenceStatus: reviewed ? 'verified' : !licence ? 'unknown' : permitted ? 'unverified' : 'restricted',
          attribution: reviewed ? reviewedCanon.credit : [fields[0], composer, fields[8], `Mutopia #${id}`, licence].filter(Boolean).join(' · ').slice(0, 512),
          format: midi ? 'midi' : pdf ? 'pdf' : 'unknown',
          access: downloadUrl ? 'direct' : midi ? permitted ? 'visit' : 'restricted' : pdf ? 'pdf' : 'page',
          downloadUrl, ...(reviewed && { sha256: reviewedCanon.sha256, fileSize: reviewedCanon.size }),
        });
      }
      if (!/>Next 10<\/a>/i.test(html)) break;
    }
    return results;
  },
};

export const providers: readonly MidiSearchProvider[] = [mutopia, commons, archive, kenzie, animeMidi, pianoSheets, repositorySearch, wiby];
