import { z } from 'zod';
import { ProviderError } from '../http';
import { keywords, normalize } from '../query';
import type { ConfirmedRights, MidiSearchProvider, MidiSearchResult } from '../types';
import { baseResult, indexCache, licenceTerms, plain, shapeError } from './common';

const BASE = 'https://pianovera.com';
const indexUrl = `${BASE}/en/midi/`;
const pageUrl = /^https:\/\/pianovera\.com\/en\/midi\/([a-z0-9-]{1,80})\/$/;
const fileUrl = /^https:\/\/pianovera\.com\/(?:assets\/partitions\/[a-z0-9-]{1,80}\/[a-z0-9-]{1,80}|midi\/files\/[a-z0-9-]{1,80})\.mid$/;
const jsonLd = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi;
const media = z.object({
  '@type': z.literal('MusicComposition'),
  associatedMedia: z.object({ contentUrl: z.string(), encodingFormat: z.string().optional(), license: z.string().optional() }).loose(),
}).loose();

// From /en/legal.html and the index FAQ (checked 2026-12-28): each file is public domain or Creative Commons,
// licence on its own page, free to download and play.
export const siteStatement = 'Pianovera: “each file’s license (public domain or Creative Commons) is stated on its page.”';

export interface Piece {
  slug: string; title: string; composer?: string; level?: string; notes?: number;
  keywords: string; file: string; licence?: string;
}

const attr = (html: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(html)?.[1];

// The public index lists every piece as a card: title, composer, level, note count, optional licence chip and its file.
export function parseIndex(html: string): Piece[] {
  const cards = html.split(/<article\b[^>]*class="card midi-card"/).slice(1).map(card => card.split('</article>')[0]);
  const pieces = cards.flatMap(card => {
    const link = /<h3><a href="\/en\/midi\/([a-z0-9-]{1,80})\/">([\s\S]*?)<\/a><\/h3>/.exec(card);
    const href = /<a href="(\/(?:assets\/partitions|midi\/files)\/[^"]+\.mid)"[^>]*\bdownload\b/.exec(card)?.[1];
    const file = href && `${BASE}${href}`;
    if (!link || !file || !fileUrl.test(file)) return [];
    const meta = /class="mc-meta">([\s\S]*?)<\/p>/.exec(card)?.[1] ?? '';
    const chip = /class="mc-lic"\s+title="[^"]*:\s*([^"]{1,60})"/.exec(meta)?.[1];
    return [{
      slug: link[1], title: plain(link[2], 200), composer: plain(/class="mc-comp">([\s\S]*?)<\/p>/.exec(card)?.[1] ?? '', 160) || undefined,
      level: plain(/class="lv[^"]*">([\s\S]*?)<\/span>/.exec(meta)?.[1] ?? '', 40) || undefined,
      notes: Number(/<span>(\d{1,6}) notes<\/span>/.exec(meta)?.[1]) || undefined,
      keywords: normalize(plain(attr(card.slice(0, 600), 'data-k') ?? '', 600)),
      file, licence: chip ? plain(chip.replace(/^CC-/, 'CC '), 60) : undefined,
    }];
  });
  if (!pieces.length) shapeError('Pianovera');
  return pieces;
}

// Every searched word must name the piece by its title or composer. The site's own keywords (French titles such as
// "pour Élise") are used only when nothing matches by name, so "Sonate au clair de lune" never answers "Clair de Lune".
export function matchPieces(words: readonly string[], pieces: readonly Piece[]) {
  if (!words.length) return [];
  const named = (text: string) => words.every(word => ` ${text} `.includes(` ${word} `));
  const byName = pieces.filter(piece => named(normalize(`${piece.title} ${piece.composer ?? ''}`)));
  return byName.length ? byName : pieces.filter(piece => named(piece.keywords));
}

// The selected piece's page names its actual MIDI file and that file's licence.
export function parsePage(html: string) {
  for (const match of html.matchAll(jsonLd)) {
    let block: unknown;
    try { block = JSON.parse(match[1]); } catch { continue; }
    const parsed = media.safeParse(block);
    if (parsed.success) return { file: parsed.data.associatedMedia.contentUrl, licenceUrl: parsed.data.associatedMedia.license };
  }
  shapeError('Pianovera');
}

const pages = indexCache<string>(12 * 60 * 60_000);

export const pianovera: MidiSearchProvider = {
  id: 'pianovera', name: 'Pianovera', hosts: ['pianovera.com'], spacingMs: 1500, pagination: 'none',
  // robots.txt allows everything except /dl/ and /go/.
  paths: [/^https:\/\/pianovera\.com\/en\/midi\/$/, pageUrl, fileUrl],
  async search(_, { signal, http, plan }) {
    const index = parseIndex(await pages('index', () => http.text(indexUrl, { signal, maxBytes: 1024 * 1024 }), signal));
    const sets = [plan.phrase, plan.title, ...plan.variants].map(keywords).filter(words => words.length);
    const seen = new Set<string>();
    const found = sets.flatMap(words => matchPieces(words, index)).filter(piece => !seen.has(piece.slug) && !!seen.add(piece.slug));
    return found.map(piece => baseResult({
      id: `pianovera:${piece.slug}`, providerId: 'pianovera', providerName: 'Pianovera', title: piece.title, composer: piece.composer,
      description: [piece.level, piece.notes && `${piece.notes} notes`].filter(Boolean).join(' · ') || undefined,
      fileName: piece.file.split('/').pop(), sourcePageUrl: `${BASE}/en/midi/${piece.slug}/`, directDownloadUrl: piece.file,
      downloadable: true, previewAvailable: true, accessMethod: 'permitted_web_integration', metadataConfidence: 'high',
      licence: piece.licence, usageRestrictions: [siteStatement],
      attribution: [piece.title, piece.composer, `Pianovera · pianovera.com/en/midi/${piece.slug}/`].filter(Boolean).join(' · '),
      arrangement: 'Piano', categories: ['classical'],
    }) satisfies MidiSearchResult);
  },
  async getDownloadInfo(result, { signal, http }) {
    const page = result.sourcePageUrl;
    if (!result.downloadable || !page || !pageUrl.test(page) || result.id !== `pianovera:${pageUrl.exec(page)![1]}`) return null;
    const { file, licenceUrl } = parsePage(await pages(page, () => http.text(page, { signal, maxBytes: 1024 * 1024 }), signal));
    if (!fileUrl.test(file)) throw new ProviderError('invalid_response', 'Pianovera’s page links a file KeyFlow doesn’t recognise.');
    const terms = licenceTerms(licenceUrl);
    const rights: ConfirmedRights = terms.known
      ? { licence: terms.licence, restrictions: terms.restrictions.length ? terms.restrictions : undefined, attribution: result.attribution }
      : { restrictions: [siteStatement, 'This page did not name a licence for the file.'], attribution: result.attribution };
    return { url: file, fileName: file.split('/').pop()!, rights };
  },
};
