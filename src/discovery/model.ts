import { fold } from '../repertoire/catalogue';

export const availability = {
  direct: 'Direct MIDI link', visit: 'MIDI listed at source', musicxml: 'MusicXML available',
  pdf: 'PDF only', page: 'External page only', paid: 'Paid download', restricted: 'Licence restricted',
  unknown: 'Availability unknown',
};

export interface MidiResult {
  id: string;
  title: string;
  context?: string;
  composer?: string;
  arranger?: string;
  instrument?: string;
  sourceName: string;
  sourceUrl: string;
  format: 'midi' | 'musicxml' | 'pdf' | 'unknown';
  access: keyof typeof availability;
  licence?: string;
  licenceStatus: 'verified' | 'unverified' | 'restricted' | 'unknown';
  attribution?: string;
  fileSize?: number;
  downloadUrl?: string;
  sha256?: string;
  fileKey?: string;
  warning?: string;
}

export interface SearchQuery {
  title: string;
  context: string;
  phrase: string;
  web: string;
}

const series = [
  ['Your Lie in April', 'Shigatsu wa Kimi no Uso'], ['Your Name', 'Kimi no Na wa'],
  ["Howl's Moving Castle", 'Howl no Ugoku Shiro'], ['Harry Potter'], ['Interstellar'],
];

function normalize(value: string) {
  return fold(value.replace(/[’']/g, '')).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Only the explicitly submitted text is used. Never derive a query from library or practice history.
export function queryFor(value: string): SearchQuery {
  const phrase = normalize(value.slice(0, 150)).replace(/\b(?:midi?|piano|download|arrangement|file|ost)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
  if (!phrase || phrase.length < 2) throw new Error('Enter a song title or composer.');
  let title = phrase, context = '';
  for (const aliases of series) {
    const match = aliases.map(normalize).find(alias => ` ${phrase} `.includes(` ${alias} `));
    if (!match || phrase === match) continue;
    context = normalize(aliases[0]);
    title = ` ${phrase} `.replace(` ${match} `, ' ').trim();
    break;
  }
  return { title, context, phrase, web: `"${title}"${context ? ` "${context}"` : ''} piano MIDI download` };
}

function score(query: SearchQuery, item: MidiResult) {
  const title = normalize(item.title);
  const text = normalize([item.title, item.context, item.composer, item.arranger].filter(Boolean).join(' '));
  const terms = new Set(text.split(' '));
  const match = query.title.split(' ').every(word => terms.has(word));
  if (!match) return 0;
  const aliases = query.context && series.find(group => normalize(group[0]) === query.context);
  const context = aliases && aliases.some(value => ` ${text} `.includes(` ${normalize(value)} `));
  if (query.context && !context && !query.title.includes(' ')) return 0;
  if (/\bin [a-g]$/.test(query.title) && !title.startsWith(query.title) && !text.includes(` ${query.title} for `)) return 0;
  const piano = /\bpiano\b/i.test(item.instrument ?? item.title);
  const normalizedTitle = title.replace(/ piano(?: solo)?$/, '');
  return 1 + (normalizedTitle === query.title ? 30 : title.includes(query.title) ? 16 : 0)
    + (context ? 20 : 0) + (piano ? 7 : 0)
    + (item.access === 'direct' ? 12 : item.format === 'midi' ? 8 : item.format !== 'unknown' ? 3 : 0);
}

export interface SongGroup { title: string; versions: MidiResult[] }

export function groupResults(query: SearchQuery, items: readonly MidiResult[]): SongGroup[] {
  const groups = new Map<string, SongGroup>();
  const seen = new Set<string>();
  const ranked = items.map(item => ({ item, score: score(query, item) })).filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title) || a.item.id.localeCompare(b.item.id));
  for (const { item } of ranked) {
    const keys = [item.id, item.downloadUrl, item.fileKey, item.sha256].filter((k): k is string => !!k);
    if (keys.some(key => seen.has(key))) continue;
    keys.forEach(key => seen.add(key));
    // Group variants, never deduplicate by title. One composer may have several distinct editions.
    const base = item.title.replace(/\s+[(\[]?(?:arrang(?:ed|ement)\b.*|(?:easy|beginner|intermediate|advanced|piano solo|piano|midi)(?: version)?[)\]]?)$/i, '').trim();
    const exact = ` ${normalize(base)} `.includes(` ${query.title} `);
    const key = exact && (query.context || query.title.includes(' ')) ? query.title : normalize(base);
    const group = groups.get(key) ?? { title: base || item.title, versions: [] };
    group.versions.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

// These are browser shortcuts, not hits. Never fetch an untrusted search result inside the app.
export function browserSearches(query: SearchQuery) {
  const term = encodeURIComponent(query.title);
  return [
    { name: 'Search the web', url: `https://www.google.com/search?q=${encodeURIComponent(query.web)}` },
    { name: 'MidiShow · points may apply', url: 'https://www.midishow.com/en' },
    { name: "Ichigo’s Sheet Music · personal use", url: 'https://ichigos.com/search' },
    { name: 'FreeMIDI', url: `https://freemidi.org/search?q=${term}` },
    { name: 'MuseScore · account or payment may apply', url: `https://musescore.com/sheetmusic?text=${term}` },
    { name: 'IMSLP', url: `https://imslp.org/wiki/Special:Search?search=${term}` },
    { name: 'GitHub code · sign-in required', url: `https://github.com/search?type=code&q=${encodeURIComponent(`"${query.title}" path:*.mid`)}` },
  ];
}

export function browserUrl(value: string): string | undefined {
  if (value.length > 2048 || /[\s\\\u0000-\u001f\u007f]/.test(value)) return;
  const host = /^https:\/\/([a-z0-9.-]+)(?:[/?#]|$)/i.exec(value)?.[1]?.toLowerCase();
  if (!host || !/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$/.test(host)
    || /\.(?:local|internal|localhost|home|lan|test|invalid|onion|arpa)$/.test(host)) return;
  return value;
}
