import { keywords, normalize, type QueryPlan } from './query';
import type { MidiSearchResult } from './types';

export interface RankedResult extends MidiSearchResult {
  score: number;
  // Other listings of the identical file, by declared checksum or download URL.
  alsoAt?: { providerName: string; sourcePageUrl?: string }[];
}

const generic = /^(?:(?:main|openings?|endings?|op|ed|themes?|soundtrack|ost|songs?|intro|outro|\d+)\s?)+$/;
const contains = (haystack: string, needle: string) => !!needle && ` ${haystack} `.includes(` ${needle} `);
const stripped = (text: string) => normalize(text)
  .replace(/\b(?:midi?|piano(?: solo)?|version|arrangement|easy|ver|tv size|full)\b/g, ' ').replace(/\s+/g, ' ').trim();

function hits(words: readonly string[], text: string) {
  const present = new Set(text.split(' '));
  return words.filter(word => present.has(word) || (word.length > 4 && [...present].some(p => p.startsWith(word)))).length;
}

const reliability: Record<MidiSearchResult['accessMethod'], number> = {
  documented_api: 3, public_direct_url: 3, permitted_web_integration: 2, external_page_only: 0,
  manual_download_required: 0, restricted: -6, unknown: -1,
};

// 0 means irrelevant. Exact titles and series matches outrank metadata completeness or availability.
export function relevance(plan: QueryPlan, result: MidiSearchResult) {
  const title = stripped(result.title);
  const file = stripped(result.fileName?.replace(/\.[^.]+$/, '') ?? '');
  const text = normalize([result.title, result.context, result.collection, result.fileName, result.artist,
    result.composer, result.description].filter(Boolean).join(' '));
  const wanted = keywords(plan.title);
  const titleHits = hits(wanted, `${title} ${file}`);
  const anyHits = hits(wanted, text);
  const series = [plan.context, ...plan.aliases].filter((v): v is string => !!v);
  const inSeries = series.some(name => contains(text, name));
  const exact = title === plan.title || title === plan.phrase || file === plan.title;
  const phrase = contains(text, plan.phrase);
  const complete = wanted.length > 0 && anyHits === wanted.length;
  const titlePrefix = title === plan.title || title.startsWith(`${plan.title} `);
  if (!exact && !phrase && !inSeries && anyHits === 0) return 0;
  // A short title like "Orange" or "Time" with a named series must match that series or the full phrase.
  if (plan.context && !inSeries && !phrase && !(exact && wanted.length > 1)) return 0;
  // Another song from the named series ("Hikaru Nara" for "Orange Your Lie in April") is not this song. A page that
  // only names the series stays as a lead; a generic title such as "openings" accepts any track from the series.
  if (plan.context && result.downloadable && anyHits === 0 && !exact && !generic.test(plan.title)) return 0;
  if (!plan.context && wanted.length > 1 && anyHits / wanted.length < 0.5 && !inSeries && !exact) return 0;
  const credited = normalize(`${result.artist ?? ''} ${result.composer ?? ''}`);
  const person = plan.people.some(name => contains(normalize(`${credited} ${result.title} ${result.context ?? ''} ${result.description ?? ''}`), name));
  // A different named composer or artist means a different piece, e.g. Bach's "Canon alla Ottava" for "Canon in D".
  const otherPerson = plan.people.length > 0 && !person && !!credited.trim();
  const piano = /\bpiano\b/i.test([result.arrangement, result.title, result.fileName, result.description].join(' '));
  let score = 1
    + (exact ? 40 : contains(title, plan.title) ? 26 : 0)
    + (titlePrefix && !exact ? 12 : 0)
    + (phrase ? 10 : 0)
    + (complete ? 18 : wanted.length ? Math.round(12 * anyHits / wanted.length) : 0)
    + (titleHits === wanted.length && wanted.length ? 6 : 0)
    + (inSeries ? 15 : 0)
    + (person ? 8 : otherPerson ? -12 : 0)
    + (result.downloadable ? 10 : result.sourcePageUrl ? -2 : -6)
    + reliability[result.accessMethod]
    + (piano ? 6 : 0) + (/\bsolo\b/i.test(result.arrangement ?? result.title) ? 2 : 0)
    + [result.artist || result.composer, result.licence, result.fileSizeBytes, result.description].filter(Boolean).length
    + (result.metadataConfidence === 'high' ? 2 : result.metadataConfidence === 'medium' ? 1 : 0)
    + (result.rating ? Math.round(result.rating) / 2.5 : 0);
  return Math.max(1, Math.round(score * 10) / 10);
}

function fileKeys(result: MidiSearchResult) {
  const c = result.checksums ?? {};
  return [c.sha256 && `sha256:${c.sha256}`, c.sha1 && `sha1:${c.sha1}`, c.md5 && `md5:${c.md5}`,
    c.gitBlob && `git:${c.gitBlob}`, result.directDownloadUrl && `url:${result.directDownloadUrl}`]
    .filter((key): key is string => !!key);
}

// Merge only identical files. Distinct arrangements that share a title stay separate.
export function rank(plan: QueryPlan, results: readonly MidiSearchResult[]): RankedResult[] {
  const scored = results.map(result => ({ ...result, score: relevance(plan, result) }))
    .filter(result => result.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const byKey = new Map<string, RankedResult>();
  const out: RankedResult[] = [];
  const ids = new Set<string>();
  for (const result of scored) {
    if (ids.has(result.id)) continue;
    ids.add(result.id);
    const keys = fileKeys(result);
    const kept = keys.map(key => byKey.get(key)).find(Boolean);
    if (kept && !kept.downloadable && result.downloadable) {
      // The same file as a page-only listing: the direct download takes that row and the listing becomes "also at".
      const primary: RankedResult = { ...result, score: Math.max(kept.score, result.score),
        alsoAt: [...kept.alsoAt ?? [], { providerName: kept.providerName, sourcePageUrl: kept.sourcePageUrl }] };
      out[out.indexOf(kept)] = primary;
      for (const [key, value] of byKey) if (value === kept) byKey.set(key, primary);
      keys.forEach(key => byKey.set(key, primary));
      continue;
    }
    if (kept) {
      if (kept.providerName !== result.providerName || kept.sourcePageUrl !== result.sourcePageUrl) {
        kept.alsoAt = [...kept.alsoAt ?? [], { providerName: result.providerName, sourcePageUrl: result.sourcePageUrl }];
      }
      keys.forEach(key => byKey.set(key, kept));
      continue;
    }
    const entry = { ...result };
    keys.forEach(key => byKey.set(key, entry));
    out.push(entry);
  }
  return out;
}

// Same normalized title and creator: show as numbered versions rather than hiding any of them.
export function versionLabels(results: readonly RankedResult[]) {
  const groups = new Map<string, string[]>();
  for (const result of results) {
    const key = `${stripped(result.title)}|${normalize(result.artist ?? result.composer ?? result.context ?? '')}`;
    groups.set(key, [...groups.get(key) ?? [], result.id]);
  }
  const labels = new Map<string, string>();
  for (const ids of groups.values()) {
    if (ids.length > 1) ids.forEach((id, i) => labels.set(id, `Version ${i + 1} of ${ids.length}`));
  }
  return labels;
}
