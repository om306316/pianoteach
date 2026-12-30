import { ProviderError } from '../http';
import { classify } from '../query';
import type { MidiSearchResult } from '../types';

export const enc = encodeURIComponent;
const entities: Record<string, string> = { amp: '&', nbsp: ' ', quot: '"', lt: '<', gt: '>', apos: "'", rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', hellip: '…' };

// Bounded plain text. Remote markup is never rendered or followed.
export function plain(value: string, max = 512) {
  return value.replace(/<[^>]*>/g, ' ').replace(/&(#x?[\da-f]+|[a-z]+);/gi, (_, key: string) => {
    if (!key.startsWith('#')) return Object.hasOwn(entities, key.toLowerCase()) ? entities[key.toLowerCase()] : ' ';
    const code = Number(key.slice(1).replace(/^x/i, '0x'));
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  }).replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, max);
}

export function fileTitle(name: string) {
  const base = name.split('/').pop()!.replace(/\.(?:midi?|kar)$/i, '');
  return plain(base.replace(/_+/g, ' ').replace(/\s*-\s*/g, ' - ').replace(/\s+/g, ' '), 200) || base;
}

export function encodePath(path: string) {
  return path.split('/').map(enc).join('/');
}

export function shapeError(provider: string): never {
  throw new ProviderError('invalid_response', `${provider} changed its response format.`);
}

// Creative Commons and public-domain URLs to short labels and the obligations a learner should see.
// Missing or unrecognised rights are never turned into a permission.
export function licenceTerms(url?: string, statement?: string): { licence?: string; known: boolean; restrictions: string[] } {
  const value = (url ?? '').toLowerCase().trim();
  if (/^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/?$/.test(value)) return { licence: 'CC0 1.0', known: true, restrictions: [] };
  if (/^https?:\/\/creativecommons\.org\/publicdomain\/mark\/1\.0\/?$/.test(value)) return { licence: 'Public Domain Mark 1.0', known: true, restrictions: [] };
  const cc = /^https?:\/\/creativecommons\.org\/licenses\/(by(?:-nc)?(?:-nd|-sa)?)\/(\d\.\d)(?:\/[a-z-]{0,12})?\/?$/.exec(value);
  if (cc) {
    const parts = cc[1].split('-');
    const restrictions = ['Credit the creator when sharing.'];
    if (parts.includes('nc')) restrictions.push('No commercial use.');
    if (parts.includes('nd')) restrictions.push('Do not share modified versions.');
    if (parts.includes('sa')) restrictions.push('Share adaptations under the same licence.');
    return { licence: `CC ${cc[1].toUpperCase()} ${cc[2]}`, known: true, restrictions };
  }
  const said = statement?.trim() ? plain(statement, 160) : undefined;
  if (said) return { licence: said, known: false, restrictions: ['Rights stated by the uploader. KeyFlow cannot confirm them.'] };
  return { known: false, restrictions: ['No licence stated. Rights unknown.'] };
}

// Rights text that withholds permission or contradicts an open licence.
export const deniedRights = /all rights reserved|not (?:for|to be) (?:re)?distribut|no (?:re)?distribution|do not (?:copy|share|redistribute|download)|permission required|unauthori[sz]ed|non-free/i;

export function categories(...text: (string | undefined)[]) {
  return classify(text.filter(Boolean).join(' '));
}

export function baseResult(fields: Pick<MidiSearchResult, 'id' | 'providerId' | 'providerName' | 'title'> & Partial<MidiSearchResult>): MidiSearchResult {
  return {
    format: 'midi', downloadable: false, previewAvailable: false, accessMethod: 'unknown', metadataConfidence: 'low',
    ...fields,
  };
}

export function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  return typeof value === 'string' ? [value] : [];
}

// Archive-style flags arrive as booleans, "true" strings or one-element arrays.
export function flag(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(flag);
  return value === true || value === 1 || (typeof value === 'string' && /^\s*(?:true|1|yes)\s*$/i.test(value));
}

// In-memory TTL cache for provider indexes that rarely change, shared across searches in one app session.
export function indexCache<T>(ttlMs: number, clock: { now(): number } = Date) {
  const entries = new Map<string, { value: Promise<T>; expires: number }>();
  return async (key: string, load: () => Promise<T>, signal: AbortSignal): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      let hit = entries.get(key);
      if (!hit || hit.expires <= clock.now()) {
        hit = { value: load(), expires: clock.now() + ttlMs };
        entries.set(key, hit);
        if (entries.size > 32) entries.delete(entries.keys().next().value!);
      }
      try {
        return await hit.value;
      } catch (cause) {
        if (entries.get(key) === hit) entries.delete(key);
        // Another search may have started this load and then been cancelled. Retry once for this caller.
        if (attempt === 0 && !signal.aborted && (cause as ProviderError)?.code === 'cancelled') continue;
        throw cause;
      }
    }
  };
}
