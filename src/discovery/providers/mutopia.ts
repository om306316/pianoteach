import { keywords } from '../query';
import type { MidiSearchProvider, MidiSearchResult } from '../types';
import { baseResult, categories, enc, plain, shapeError } from './common';

const publisher = 'https://www.mutopiaproject.org/cgibin/';
// Mutopia only publishes these licences. Anything else is shown but not downloaded.
export const mutopiaLicence = /^(?:Public Domain|Creative Commons Attribution(?:-ShareAlike)? (?:[1-4]\.0|2\.5))$/;
const ftp = /^https:\/\/www\.mutopiaproject\.org\/ftp\/(?:[\w.+()%-]+\/)+[\w.+()%-]+\.midi?$/i;

// Exact publisher edition reviewed in docs/CONTENT_LICENSING_REGISTER.md. Not an assertion about other arrangements.
export const reviewedCanon = {
  sourceUrl: `${publisher}piece-info.cgi?id=1700`,
  licence: 'Creative Commons Attribution 3.0',
  url: 'https://www.mutopiaproject.org/ftp/PachelbelJ/CanonInD/CanonInD.mid',
  size: 1370,
  sha256: '1358ba0799aeb727be0ef155fc9090ea55762a3b41f85d3dbb02918f4ac66515',
  credit: 'Canon in D · Johann Pachelbel · Anonymous, after Jim Paterson (mfiles.co.uk), © 2009 · Mutopia-2009/09/07-1700 · CC BY 3.0 https://creativecommons.org/licenses/by/3.0/',
} as const;

export function isReviewedCanon(result: Pick<MidiSearchResult, 'providerId' | 'sourcePageUrl' | 'directDownloadUrl' | 'licence'>, sha256?: string) {
  return result.providerId === 'mutopia' && result.sourcePageUrl === reviewedCanon.sourceUrl && result.directDownloadUrl === reviewedCanon.url
    && result.licence === reviewedCanon.licence && (sha256 === undefined || sha256 === reviewedCanon.sha256);
}

function cells(row: string) {
  return [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(match => plain(match[1]));
}

function restrictions(licence: string) {
  if (/^Public Domain$/.test(licence)) return ['Public-domain edition. Keep the Mutopia credit when sharing.'];
  const out = ['Credit the editor and Mutopia when sharing.'];
  if (/ShareAlike/.test(licence)) out.push('Share adaptations under the same licence.');
  return out;
}

export function parseMutopia(html: string): { results: MidiSearchResult[]; more: boolean } {
  const tables = html.split(/<table class="table-bordered result-table">/i).slice(1);
  if (!tables.length && !/no matches were found/i.test(html)) shapeError('Mutopia');
  const results: MidiSearchResult[] = [];
  for (const block of tables) {
    const table = block.split('</table>')[0];
    const fields = cells(table);
    const id = table.match(/href="piece-info\.cgi\?id=(\d+)"/)?.[1];
    if (!id || !fields[0]) continue;
    const licence = fields[9] ?? '';
    const direct = table.match(/href="([^"]+\.midi?)"/i)?.[1];
    const sourcePageUrl = `${publisher}piece-info.cgi?id=${id}`;
    const reviewed = sourcePageUrl === reviewedCanon.sourceUrl && direct === reviewedCanon.url && licence === reviewedCanon.licence;
    // A listing that claims the reviewed edition's page or file without matching it exactly is never downloaded.
    const impostor = !reviewed && (sourcePageUrl === reviewedCanon.sourceUrl || direct === reviewedCanon.url);
    const composer = reviewed ? 'Johann Pachelbel' : (fields[1] ?? '').replace(/^by /, '').replace(/\s*\([^)]*\)$/, '') || undefined;
    const permitted = mutopiaLicence.test(licence) && !impostor;
    const url = direct && ftp.test(direct) && permitted ? direct : undefined;
    const midi = !!direct || /-mids\.zip"/i.test(table);
    const instrument = fields[4]?.replace(/^for /, '');
    results.push(baseResult({
      id: `mutopia:${id}`, providerId: 'mutopia', providerName: 'Mutopia', title: fields[0], composer,
      context: [fields[2], fields[8]].filter(Boolean).join(' · ') || undefined,
      description: instrument ? `For ${instrument}` : undefined,
      fileName: url?.split('/').pop(), sourcePageUrl, directDownloadUrl: url,
      downloadable: !!url, previewAvailable: !!url,
      accessMethod: url ? 'public_direct_url' : midi && !mutopiaLicence.test(licence) ? 'restricted' : 'external_page_only',
      format: midi ? 'midi' : 'unknown', licence: licence || undefined,
      usageRestrictions: impostor ? ['This listing does not match the reviewed edition. Open the page to check it.']
        : mutopiaLicence.test(licence) ? restrictions(licence) : ['Licence not supported for in-app download.'],
      attribution: reviewed ? reviewedCanon.credit : [fields[0], composer, fields[8], `Mutopia #${id}`, licence].filter(Boolean).join(' · ').slice(0, 512),
      metadataConfidence: 'high', arrangement: instrument && /piano/i.test(instrument) ? 'Piano' : instrument,
      categories: ['classical', ...categories(fields[0]).filter(c => c !== 'classical')],
      ...(reviewed && { fileSizeBytes: reviewedCanon.size, checksums: { sha256: reviewedCanon.sha256 } }),
    }));
  }
  return { results, more: />Next 10<\/a>/i.test(html) };
}

export const mutopia: MidiSearchProvider = {
  id: 'mutopia', name: 'Mutopia', hosts: ['www.mutopiaproject.org'], spacingMs: 1200, pagination: 'page',
  paths: [/^https:\/\/www\.mutopiaproject\.org\/cgibin\/make-table\.cgi\?searchingfor=[^&#]*&startat=\d{1,3}$/, ftp],
  async search(_, { signal, http, plan, paging }) {
    const offset = (paging.page - 1) * 10;
    // Mutopia matches every word across its fields, so "pachelbel canon" finds an edition "canon in d" buries.
    // A known composer is tried first; the plain title follows only if that finds nothing.
    const person = [...plan.people].sort((a, b) => a.length - b.length)[0];
    const words = keywords(plan.title).join(' ');
    const terms = typeof paging.cursor === 'string' ? [paging.cursor]
      : [...new Set([person && words ? `${person} ${words}` : '', plan.title].filter(Boolean))];
    for (const [index, term] of terms.entries()) {
      const html = await http.text(`${publisher}make-table.cgi?searchingfor=${enc(term)}&startat=${offset}`, { signal, maxBytes: 1024 * 1024 });
      const { results, more } = parseMutopia(html);
      if (results.length || index === terms.length - 1) {
        paging.cursor = term;
        paging.hasMore = more && paging.page < 5;
        return results;
      }
    }
    return [];
  },
  async getDownloadInfo(result) {
    if (!result.downloadable || !result.directDownloadUrl || !ftp.test(result.directDownloadUrl)) return null;
    return {
      url: result.directDownloadUrl, fileName: result.fileName ?? `${result.title}.mid`,
      expectedBytes: result.fileSizeBytes, checksums: result.checksums,
    };
  },
};
