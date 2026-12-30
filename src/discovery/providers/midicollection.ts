import { ProviderError } from '../http';
import { keywords } from '../query';
import type { MidiSearchProvider, MidiSearchResult } from '../types';
import { baseResult, indexCache, shapeError } from './common';

const BASE = 'https://midicollection.com';
const sitemapUrl = `${BASE}/sitemap.xml`;
const shardUrl = /^https:\/\/midicollection\.com\/sitemap-songs-\d{1,2}\.xml$/;
const songUrl = /^https:\/\/midicollection\.com\/song\/(\d{1,9})\/([a-z0-9-]{1,200})$/;
const fileUrl = /^https:\/\/midicollection\.com\/midi\/[^?#]{1,300}\.midi?$/i;
const LIMIT = 40;
export const practiceStatement = 'MIDI Collection: “Download the free MIDI file … slow it down for practice. No account needed.” No licence is stated: keep it to your own practice.';

// robots.txt disallows the site search (/*?q=) and /play-remote but advertises /sitemap.xml, whose song shards
// list every /song/{id}/{slug}. Only those public lists are matched locally; one song page is read per download.
export function parseSitemapIndex(xml: string) {
  const shards = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(match => match[1]).filter(url => shardUrl.test(url)).slice(0, 12);
  if (!shards.length) shapeError('MIDI Collection');
  return shards;
}

// One compact string per shard ("\n{id} {slug}" lines). The site sends Cache-Control: no-store, so this stays in
// memory for the app session and is never written to the device.
export async function compactShard(xml: string, signal: AbortSignal) {
  const entries = /<loc>https:\/\/midicollection\.com\/song\/(\d{1,9})\/([a-z0-9-]{1,200})<\/loc>/g;
  const blocks: string[] = [];
  const lines: string[] = [];
  let started = Date.now();
  for (let match = entries.exec(xml); match; match = entries.exec(xml)) {
    lines.push(`${match[1]} ${match[2]}\n`);
    if (lines.length < 512) continue;
    // Don't hold 25,000 match strings or monopolise the JS thread on slower phones.
    blocks.push(lines.join(''));
    lines.length = 0;
    if (Date.now() - started >= 8) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (signal.aborted) throw new ProviderError('cancelled', 'Cancelled.');
      started = Date.now();
    }
  }
  if (!blocks.length && !lines.length) shapeError('MIDI Collection');
  blocks.push(lines.join(''));
  return `\n${blocks.join('')}`;
}

// Slugs are either hyphenated words or run together ("toradora-orange", "riverflowsinyou").
export function matchShard(shard: string, words: readonly string[], limit = LIMIT) {
  if (!words.length) return [];
  const joined = words.join('');
  const needle = [...words].sort((a, b) => b.length - a.length)[0];
  const found: { id: string; slug: string }[] = [];
  for (let at = shard.indexOf(needle); at !== -1 && found.length < limit;) {
    const start = shard.lastIndexOf('\n', at) + 1;
    const end = shard.indexOf('\n', at);
    if (end === -1) break;
    const [id, slug] = shard.slice(start, end).split(' ');
    const tokens = slug?.split('-') ?? [];
    if (slug && (words.every(word => tokens.includes(word)) || (joined.length >= 8 && slug.replace(/-/g, '').includes(joined)))) found.push({ id, slug });
    at = shard.indexOf(needle, end);
  }
  return found;
}

export function slugTitle(slug: string) {
  return slug.split('-').filter(Boolean).map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
}

// The song page links its file as <a href="/midi/…/name.mid" download>.
export function parseSongPage(html: string) {
  const href = /<a\b[^>]*href="(\/midi\/[^"?#]{1,300}\.midi?)"[^>]*\bdownload\b/i.exec(html)?.[1];
  if (!href) shapeError('MIDI Collection');
  const url = new URL(href, BASE);
  if (url.origin !== BASE || !fileUrl.test(url.href)) throw new ProviderError('invalid_response', 'MIDI Collection linked a file KeyFlow doesn’t recognise.');
  return url.href;
}

const sitemaps = indexCache<string[]>(60 * 60_000);
const shards = indexCache<string>(60 * 60_000);

export const midicollection: MidiSearchProvider = {
  id: 'midicollection', name: 'MIDI Collection', hosts: ['midicollection.com'], spacingMs: 1500, pagination: 'none',
  paths: [/^https:\/\/midicollection\.com\/sitemap\.xml$/, shardUrl, songUrl, fileUrl],
  async search(_, { signal, http, plan, warn, progress }) {
    const sets = [...new Set([plan.phrase, plan.title, ...plan.variants])].map(keywords).filter(set => set.length);
    const list = await sitemaps('index', async () => parseSitemapIndex(await http.text(sitemapUrl, { signal, accept: 'application/xml', maxBytes: 64 * 1024 })), signal);
    const seen = new Set<string>();
    const found: MidiSearchResult[] = [];
    for (const [index, url] of list.entries()) {
      if (signal.aborted) throw new ProviderError('cancelled', 'Cancelled.');
      let shard: string;
      try {
        shard = await shards(url, async () => compactShard(await http.text(url, { signal, accept: 'application/xml', maxBytes: 4 * 1024 * 1024 }), signal), signal);
      } catch (cause) {
        // Shards already read still count; the rest are retried by the next search.
        if (!index || signal.aborted) throw cause;
        warn?.(`Only ${index} of ${list.length} song lists could be read.`);
        break;
      }
      for (const words of sets) {
        for (const song of matchShard(shard, words)) {
          if (seen.has(song.id)) continue;
          seen.add(song.id);
          found.push(baseResult({
            id: `midicollection:${song.id}`, providerId: 'midicollection', providerName: 'MIDI Collection', title: slugTitle(song.slug),
            sourcePageUrl: `${BASE}/song/${song.id}/${song.slug}`,
            downloadable: true, previewAvailable: true, accessMethod: 'permitted_web_integration', metadataConfidence: 'low',
            usageRestrictions: [practiceStatement], attribution: `MIDI Collection · midicollection.com/song/${song.id}/${song.slug}`,
          }));
          if (found.length === LIMIT) return found;
        }
      }
      if (index + 1 < list.length) progress?.(index + 1, list.length, found);
    }
    return found;
  },
  async getDownloadInfo(result, { signal, http }) {
    const page = result.sourcePageUrl ?? '';
    const match = songUrl.exec(page);
    if (!result.downloadable || !match || result.id !== `midicollection:${match[1]}`) return null;
    const url = parseSongPage(await http.text(page, { signal, maxBytes: 512 * 1024 }));
    let name: string;
    try { name = decodeURIComponent(url.split('/').pop()!); } catch { name = `${match[2]}.mid`; }
    return { url, fileName: name, rights: { restrictions: [practiceStatement], attribution: result.attribution } };
  },
};
