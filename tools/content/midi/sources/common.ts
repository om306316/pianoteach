import { readCapped, USER_AGENT } from '../download';
import type { Candidate } from '../types';

export interface SourceContext {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  userAgent?: string;
  // Optional, for the GitHub REST API's rate limit. Never logged or stored.
  githubToken?: string;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  // Non-fatal information for the operator, such as results cut by --limit or skipped records.
  notice?: (message: string) => void;
}

export class DiscoveryError extends Error {
  // transient: worth retrying later (rate limits, server load), never a verdict on the source.
  constructor(message: string, readonly status?: number, readonly transient = false) {
    super(message);
    this.name = 'DiscoveryError';
  }
}

const TRANSIENT_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

const METADATA_LIMIT = 16 * 1024 * 1024;

// Metadata only (piece pages, API responses, index JSON). MIDI bytes go through downloadMidi.
export async function getText(url: string, ctx: SourceContext, headers: Record<string, string> = {}): Promise<string> {
  if (!url.startsWith('https://')) throw new DiscoveryError(`Discovery uses HTTPS only: ${url}`);
  const signal = ctx.signal ? AbortSignal.any([ctx.signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000);
  const response = await (ctx.fetch ?? fetch)(url, {
    redirect: 'error', signal, headers: { 'user-agent': ctx.userAgent ?? USER_AGENT, ...headers },
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    const limited = response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0';
    throw new DiscoveryError(limited
      ? `GitHub API rate limit reached for ${url}; set GITHUB_TOKEN or retry later.`
      : `HTTP ${response.status} from ${url}`, response.status, limited || TRANSIENT_STATUS.has(response.status));
  }
  return new TextDecoder().decode(await readCapped(response, METADATA_LIMIT, signal));
}

export async function getJson<T>(url: string, ctx: SourceContext, headers: Record<string, string> = {}): Promise<T> {
  const text = await getText(url, ctx, headers);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new DiscoveryError(`Expected JSON from ${url}`);
  }
}

export const normalize = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function queryMatches(query: string | undefined, ...fields: (string | number | null | undefined)[]): boolean {
  const tokens = normalize(query ?? '').split(/[^a-z0-9]+/).filter(Boolean);
  if (!tokens.length) return true;
  const haystack = normalize(fields.filter(f => f !== null && f !== undefined).join(' '));
  return tokens.every(token => haystack.includes(token));
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
      if (code[0] === '#') {
        const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : entity;
      }
      return ENTITIES[code.toLowerCase()] ?? entity;
    })
    .replace(/\s+/g, ' ').trim();
}

export const isWebUrl = (value: unknown): value is string =>
  typeof value === 'string' && /^https?:\/\/[^\s]+$/i.test(value) && URL.canParse(value);

export const LEAD_ONLY = 'Lead only: downloading needs an explicit owner approval that pins the bytes.';

export function byTitle(a: Candidate, b: Candidate) {
  return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}
