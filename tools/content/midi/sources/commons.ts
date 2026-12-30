import type { UrlRule } from '../policy';
import type { Candidate, Licence, RightsClass } from '../types';
import { DiscoveryError, getJson, LEAD_ONLY, stripHtml, type SourceContext } from './common';

export const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
export const COMMONS_RULES: UrlRule[] = [{ kind: 'prefix', prefix: 'https://upload.wikimedia.org/wikipedia/commons/' }];

interface ApiError { error?: { code?: string; info?: string } }

// MediaWiki reports failures such as an overloaded search as HTTP 200 with an error body.
function apiResult<T extends ApiError>(response: T): T {
  if (!response.error) return response;
  const code = response.error.code ?? 'unknown';
  throw new DiscoveryError(`Wikimedia Commons API error ${code}: ${response.error.info ?? 'no details'}`, undefined,
    /too-busy|ratelimited|maxlag|readonly|internal_api_error/i.test(code));
}

// imageinfo appends analytics parameters to upload URLs; any other query keeps the URL (and the policy refuses it).
export function commonsDownloadUrl(url: string): string {
  const parsed = new URL(url);
  if ([...parsed.searchParams.keys()].every(key => key.startsWith('utm_'))) parsed.search = '';
  return parsed.href;
}

interface MetaValue { value?: string }
export interface CommonsPage {
  title: string;
  missing?: boolean;
  imageinfo?: {
    url: string;
    descriptionurl: string;
    sha1: string;
    size: number;
    mime: string;
    timestamp?: string;
    user?: string;
    extmetadata?: Record<string, MetaValue | undefined>;
  }[];
}

const CC = ['attribution', 'licence-notice', 'indicate-changes'];

// Licence of the file page itself. Public-domain tags on Commons can be jurisdiction-specific.
export function commonsRights(shortName: string | null, url: string | null): { licence: Licence; rightsClass: RightsClass } {
  const name = shortName?.trim() || null;
  const statedBy = 'Wikimedia Commons file page licence (uploader statement)';
  const base = { status: name ? 'stated' as const : 'unknown' as const, scope: 'file' as const, name, url, statedBy };
  if (!name) return { rightsClass: 'unclassified', licence: { ...base, spdx: null, conditions: [] } };
  if (/^cc0\b/i.test(name)) return { rightsClass: 'public_domain', licence: { ...base, spdx: 'CC0-1.0', conditions: [] } };
  if (/^(public domain|pd\b|pd-)/i.test(name)) {
    return { rightsClass: 'public_domain', licence: { ...base, spdx: null, conditions: ['jurisdiction-specific'] } };
  }
  const cc = name.match(/^cc[ -]by((?:-nc)?(?:-sa|-nd)?)[ -]?(\d\.\d)?/i);
  if (cc) {
    const kind = cc[1].toLowerCase();
    const conditions = [...CC, ...(kind.includes('sa') ? ['share-alike'] : []),
      ...(kind.includes('nc') ? ['noncommercial'] : []), ...(kind.includes('nd') ? ['no-derivatives'] : [])];
    return {
      rightsClass: kind.includes('nc') || kind.includes('nd') ? 'other_licensed' : 'creative_commons',
      licence: { ...base, spdx: cc[2] ? `CC-BY${kind.toUpperCase()}-${cc[2]}` : null, conditions },
    };
  }
  const copyleft = /GFDL|GPL|Free Art|FAL\b|Art Libre/i.test(name);
  return { rightsClass: 'other_licensed', licence: { ...base, spdx: null, conditions: copyleft ? ['copyleft'] : [] } };
}

export function commonsCandidates(pages: readonly CommonsPage[]): Candidate[] {
  const candidates: Candidate[] = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (page.missing || !info || !/^audio\/(x-)?midi$/i.test(info.mime)) continue;
    const meta = info.extmetadata ?? {};
    const value = (key: string) => stripHtml(meta[key]?.value ?? '') || null;
    const { licence, rightsClass } = commonsRights(value('LicenseShortName'), value('LicenseUrl'));
    const attribution = [value('Artist'), value('Credit')].filter(Boolean).join('; ') || null;
    candidates.push({
      id: `commons:${page.title}`,
      adapter: 'commons',
      kind: 'file',
      title: value('ObjectName') ?? page.title.replace(/^File:/, '').replace(/\.midi?$/i, ''),
      composer: null,
      arranger: null,
      sourceUrl: info.descriptionurl,
      downloadUrl: commonsDownloadUrl(info.url),
      format: 'midi',
      licence,
      attribution,
      rightsClass,
      verification: {
        status: licence.status === 'stated' ? 'publisher-stated' : 'unverified',
        evidence: [{
          kind: 'file-page', url: info.descriptionurl,
          note: `Uploaded ${info.timestamp ?? 'at an unknown time'} by ${info.user ?? 'an unknown user'}; licence ${licence.name ?? 'not stated'}.`,
        }],
        notes: ['Commons has no structured composer or arranger field; read the description and source before approving.'],
      },
      expected: { sha1: info.sha1, bytes: info.size },
      authority: { download: false, basis: LEAD_ONLY },
    });
  }
  return candidates;
}

export async function searchCommons(query: string, ctx: SourceContext, limit = 10): Promise<Candidate[]> {
  const search = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', list: 'search', srnamespace: '6',
    srlimit: String(Math.min(Math.max(limit, 1), 50)), srsearch: `filemime:audio/midi ${query}`.trim(),
  });
  const found = apiResult(await getJson<ApiError & { query?: { search?: { title: string }[] } }>(`${COMMONS_API}?${search}`, ctx));
  const titles = (found.query?.search ?? []).map(r => r.title);
  if (!titles.length) return [];
  await (ctx.sleep ?? (ms => new Promise(r => setTimeout(r, ms))))(1000, ctx.signal);
  const info = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo',
    iiprop: 'url|sha1|size|mime|timestamp|user|extmetadata', titles: titles.join('|'),
  });
  const pages = apiResult(await getJson<ApiError & { query?: { pages?: CommonsPage[] } }>(`${COMMONS_API}?${info}`, ctx));
  const order = new Map(titles.map((t, i) => [t, i]));
  return commonsCandidates((pages.query?.pages ?? []).slice().sort((a, b) => (order.get(a.title) ?? 0) - (order.get(b.title) ?? 0)));
}
