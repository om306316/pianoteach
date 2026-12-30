import type { MidiSearchProvider, MidiSearchResult } from '../types';
import { baseResult, categories, enc, plain } from './common';

const BASE = 'https://freemidi.org';
const songPage = /^download3-(\d{1,9})-[a-z0-9-]{0,200}$/;
const groupPage = /^(movietheme|tvtheme|videogame|artist)-(\d{1,9})-[a-z0-9-]{0,200}$/;
const groupLabel: Record<string, string> = { movietheme: 'Movie theme collection', tvtheme: 'TV theme collection', videogame: 'Game music collection', artist: 'Artist collection' };

// FreeMIDI's public search page (robots: Allow /). Its file button only works inside a browser session,
// so results open the song page instead of downloading. KeyFlow never replays cookies or referrers.
export function parseFreeMidi(html: string): MidiSearchResult[] {
  const results: MidiSearchResult[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*href="?\/?((?:download3|movietheme|tvtheme|videogame|artist)-[^"\s>]+)"?[^>]*>([\s\S]{1,400}?)<\/a>/gi)) {
    const path = match[1];
    const group = groupPage.exec(path);
    const id = songPage.exec(path)?.[1] ?? (group && `${group[1]}-${group[2]}`);
    const title = plain(match[2], 200);
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const slug = path.replace(/^[a-z0-9]+-\d+-/, '');
    results.push(baseResult({
      id: `freemidi:${id}`, providerId: 'freemidi', providerName: 'FreeMIDI', title,
      description: group ? `${groupLabel[group[1]]} on FreeMIDI` : slug ? plain(slug.replace(/-/g, ' '), 200) : undefined,
      sourcePageUrl: `${BASE}/${path}`, accessMethod: 'external_page_only', metadataConfidence: 'low',
      usageRestrictions: ['Download from the FreeMIDI page in your browser, then import the file.'],
      categories: categories(title, slug),
    }));
  }
  return results;
}

export const freemidi: MidiSearchProvider = {
  id: 'freemidi', name: 'FreeMIDI', hosts: ['freemidi.org'], spacingMs: 2000, pagination: 'none',
  paths: [/^https:\/\/freemidi\.org\/search\?q=[^&#]+$/],
  async search(_, { signal, http, plan }) {
    return parseFreeMidi(await http.text(`${BASE}/search?q=${enc(plan.phrase)}`, { signal, maxBytes: 1024 * 1024 }));
  },
};
