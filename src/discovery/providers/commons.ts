import { z } from 'zod';
import { MAX_BYTES } from '../../music/common';
import { ProviderError } from '../http';
import type { MidiSearchProvider } from '../types';
import { baseResult, categories, enc, plain, shapeError } from './common';

const API = 'https://commons.wikimedia.org/w/api.php';
const upload = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\/[^/?#]+\.midi?$/i;
// Only these licence statements allow an in-app download. Other or missing statements stay on the file page.
export const commonsLicence = /^CC(?:0 1\.0| BY(?:-SA)? (?:[1-4]\.0|2\.5))$/;
const fileInfo = z.object({
  url: z.string().max(2048), descriptionurl: z.string().max(2048), mime: z.string().max(200), size: z.number(), sha1: z.string(),
  extmetadata: z.record(z.string(), z.object({ value: z.unknown() })).optional(),
});
// Pages are checked one by one: a hidden or deleted file (no sha1 or URL) is skipped rather than failing the search.
const reply = z.object({
  error: z.object({ code: z.string().max(200) }).optional(),
  batchcomplete: z.boolean().optional(),
  // Image-info continuation ({ iistart | iicontinue, continue: '||' }) has no gsroffset; it is not a format change.
  continue: z.object({ gsroffset: z.number().optional() }).loose().optional(),
  query: z.object({ pages: z.array(z.object({ title: z.string().max(2048), imageinfo: z.array(z.unknown()).optional() })) }).optional(),
});

function restrictions(licence: string) {
  if (/^CC0/.test(licence)) return [];
  return /SA/.test(licence) ? ['Credit the creator when sharing.', 'Share adaptations under the same licence.'] : ['Credit the creator when sharing.'];
}

export const commons: MidiSearchProvider = {
  id: 'commons', name: 'Wikimedia Commons', hosts: ['commons.wikimedia.org', 'upload.wikimedia.org'], spacingMs: 1200, pagination: 'page',
  paths: [/^https:\/\/commons\.wikimedia\.org\/w\/api\.php\?action=query&[^#]+$/, upload],
  async search(_, { signal, http, plan, paging }) {
    const offset = (paging.cursor as number | undefined) ?? 0;
    const url = `${API}?action=query&format=json&formatversion=2&maxlag=5&generator=search`
      + `&gsrsearch=${enc(`filemime:audio/midi ${plan.title}`)}&gsrnamespace=6&gsrlimit=12&gsroffset=${offset}&prop=imageinfo`
      + '&iiprop=url%7Csize%7Cmime%7Csha1%7Cextmetadata&iiextmetadatafilter=LicenseShortName%7CLicenseUrl%7CArtist%7CCredit%7CImageDescription';
    const parsed = reply.safeParse(await http.json(url, { signal, maxBytes: 1024 * 1024 }));
    if (!parsed.success) shapeError('Wikimedia Commons');
    const data = parsed.data;
    if (data.error) {
      // maxlag and CirrusSearch pool limits are Commons asking clients to back off. Honour them for this host.
      if (/maxlag|ratelimit|too-?busy/i.test(data.error.code)) {
        http.pause(60_000);
        throw new ProviderError('rate_limited', 'Search is busy right now. Try again in a minute.', 60_000);
      }
      throw new ProviderError('server', `Commons: ${plain(data.error.code, 80)}`);
    }
    if (!data.query && !data.batchcomplete) throw new ProviderError('invalid_response', 'Missing Commons search response.');
    paging.cursor = data.continue?.gsroffset;
    paging.hasMore = paging.cursor !== undefined && paging.page < 4;
    return (data.query?.pages ?? []).flatMap(page => {
      const info = fileInfo.safeParse(page.imageinfo?.[0]).data;
      if (!info || !/^audio\/(?:x-)?midi$/i.test(info.mime) || !info.descriptionurl.startsWith('https://commons.wikimedia.org/')) return [];
      const meta = (key: string) => plain(String(info.extmetadata?.[key]?.value ?? ''), 300);
      const licence = meta('LicenseShortName');
      const known = commonsLicence.test(licence);
      const direct = known && upload.test(info.url) && info.size >= 14 && info.size <= MAX_BYTES;
      const restricted = /(?:\bNC\b|\bND\b|noncommercial|noderivatives)/i.test(licence);
      const title = page.title.replace(/^File:/, '').replace(/\.midi?$/i, '').replace(/_/g, ' ');
      return [baseResult({
        id: `commons:${page.title}`, providerId: 'commons', providerName: 'Wikimedia Commons', title,
        artist: meta('Artist') || undefined, description: meta('ImageDescription').slice(0, 280) || undefined,
        fileName: page.title.replace(/^File:/, ''), fileSizeBytes: info.size,
        sourcePageUrl: info.descriptionurl, directDownloadUrl: direct ? info.url : undefined,
        downloadable: direct, previewAvailable: direct,
        accessMethod: direct ? 'documented_api' : restricted ? 'restricted' : 'external_page_only', metadataConfidence: 'medium',
        licence: licence || undefined,
        usageRestrictions: known ? restrictions(licence) : [licence ? 'Licence not supported for in-app download.' : 'No licence statement in the file metadata.'],
        attribution: [meta('Artist'), meta('Credit'), meta('LicenseUrl')].filter(Boolean).join(' · ').slice(0, 512) || undefined,
        checksums: /^[a-f0-9]{40}$/.test(info.sha1) ? { sha1: info.sha1 } : undefined,
        arrangement: /\bpiano\b/i.test(title) ? 'Piano' : undefined, categories: categories(title, meta('ImageDescription')),
      })];
    });
  },
  async getDownloadInfo(result) {
    if (!result.downloadable || !result.directDownloadUrl || !upload.test(result.directDownloadUrl)) return null;
    return { url: result.directDownloadUrl, fileName: result.fileName ?? `${result.title}.mid`, expectedBytes: result.fileSizeBytes, checksums: result.checksums };
  },
};
