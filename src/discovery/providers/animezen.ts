import { z } from 'zod';
import { normalize, type QueryPlan } from '../query';
import type { MidiSearchProvider, MidiSearchResult } from '../types';
import { baseResult, indexCache, plain, shapeError } from './common';

const BASE = 'https://animezen.net';
const collectionUrl = /^https:\/\/animezen\.net\/midis\/([a-z0-9-]{1,120})$/;
const trackUrl = /^https:\/\/animezen\.net\/midis\/[^/?#]{1,240}\.midi?$/i;
// Download invitation shown on collection pages. If it disappears, files stay external.
const invitation = /download it for your own synth/i;
const jsonLd = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
const indexShape = z.object({ '@type': z.literal('CollectionPage'), hasPart: z.array(z.object({ name: z.string(), url: z.string() })) });
const albumShape = z.object({ '@type': z.literal('MusicAlbum'), name: z.string(), track: z.array(z.object({ name: z.string(), url: z.string() })) });

// Quoted from every collection page (checked 2026-12-28). The site states no licence.
export const usage = [
  'Animezen: “Preview any track in the browser or download it for your own synth.”',
  'No licence is stated for this fan-archive file. Do not share or publish it.',
];

interface Collection { slug: string; name: string; aliases: string[] }

function blocks(html: string) {
  return [...html.matchAll(jsonLd)].flatMap(match => {
    try { return [JSON.parse(match[1]) as unknown]; } catch { return []; }
  });
}

// The index page's structured data lists every collection. Aliases ("also Heidi") come from its visible list.
export function parseIndex(html: string): Collection[] {
  const index = blocks(html).map(block => indexShape.safeParse(block)).find(result => result.success)?.data;
  if (!index) shapeError('Animezen');
  const aliases = new Map<string, string[]>();
  for (const anchor of html.matchAll(/<a\b[^>]*href="\/midis\/([a-z0-9-]{1,120})"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const found = [...anchor[2].matchAll(/class="[^"]*Alias[^"]*"[^>]*>([\s\S]*?)<\//gi)]
      .map(alias => plain(alias[1], 120).replace(/^also\s+/i, '')).filter(Boolean);
    if (found.length) aliases.set(anchor[1], found);
  }
  return index.hasPart.flatMap(part => {
    const slug = collectionUrl.exec(part.url)?.[1];
    if (!slug) return [];
    return [{ slug, name: plain(part.name, 160).replace(/\s+MIDI Collection$/i, ''), aliases: aliases.get(slug) ?? [] }];
  });
}

export function parseCollection(html: string) {
  const album = blocks(html).map(block => albumShape.safeParse(block)).find(result => result.success)?.data;
  if (!album) shapeError('Animezen');
  const invited = invitation.test(plain(html.replace(/<script[\s\S]*?<\/script>/gi, ' '), 1_000_000));
  return { invited, tracks: album.track.filter(track => trackUrl.test(track.url)).map(track => ({ name: plain(track.name, 200), url: track.url })) };
}

// Collections whose title or alias is named in the query, or that the query names in full.
export function matchCollections(plan: QueryPlan, collections: readonly Collection[]) {
  const names = [plan.phrase, plan.title, plan.context, ...plan.aliases].filter((v): v is string => !!v);
  const scored = collections.map(collection => {
    const own = [collection.name, ...collection.aliases].map(normalize).filter(n => n.length > 2);
    let score = 0;
    for (const name of own) {
      if (names.some(n => n === name)) score = Math.max(score, 3);
      else if (names.some(n => ` ${n} `.includes(` ${name} `))) score = Math.max(score, 2);
      else if (plan.phrase.length > 3 && ` ${name} `.includes(` ${plan.phrase} `)) score = Math.max(score, 1);
    }
    return { collection, score };
  });
  return scored.filter(row => row.score > 0).sort((a, b) => b.score - a.score).map(row => row.collection);
}

const pages = indexCache<string>(12 * 60 * 60_000);

export const animezen: MidiSearchProvider = {
  id: 'animezen', name: 'Animezen', hosts: ['animezen.net'], spacingMs: 1500, pagination: 'none',
  // robots.txt allows /midis and its files, not /api/, query strings or /_next/.
  paths: [/^https:\/\/animezen\.net\/midis$/, collectionUrl, trackUrl],
  async search(_, { signal, http, plan }) {
    const index = parseIndex(await pages('index', () => http.text(`${BASE}/midis`, { signal, maxBytes: 1024 * 1024 }), signal));
    const results: MidiSearchResult[] = [];
    // Open at most two collections per search.
    for (const collection of matchCollections(plan, index).slice(0, 2)) {
      const page = `${BASE}/midis/${collection.slug}`;
      const html = await pages(collection.slug, () => http.text(page, { signal, maxBytes: 1024 * 1024 }), signal);
      const { invited, tracks } = parseCollection(html);
      for (const track of tracks) {
        results.push(baseResult({
          id: `animezen:${track.url}`, providerId: 'animezen', providerName: 'Animezen', title: track.name,
          context: collection.name, description: collection.aliases.length ? `Also known as ${collection.aliases.join(', ')}` : undefined,
          fileName: decodeURIComponent(track.url.split('/').pop()!), sourcePageUrl: page, directDownloadUrl: invited ? track.url : undefined,
          downloadable: invited, previewAvailable: invited, accessMethod: invited ? 'permitted_web_integration' : 'external_page_only',
          metadataConfidence: 'medium', attribution: `Animezen MIDI archive, built on Jessi's Anime-Archive (1998–2007) · ${collection.name}`,
          usageRestrictions: invited ? usage : ['No licence stated. Open the page to check how its files may be used.'],
          arrangement: /\bpiano\b/i.test(track.name) ? 'Piano' : undefined, categories: ['anime'],
        }));
      }
    }
    return results;
  },
  async getDownloadInfo(result) {
    const url = result.directDownloadUrl;
    if (!url || !result.downloadable || !trackUrl.test(url)) return null;
    return { url, fileName: result.fileName ?? `${result.title}.mid` };
  },
};
