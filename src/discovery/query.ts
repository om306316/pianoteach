import { fold } from '../repertoire/catalogue';
import type { MidiCategory } from './types';

export function normalize(value: string) {
  return fold(value.replace(/[’']/g, '').replace(/&/g, ' and ')).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Query expansion only: names, romanisations and series a learner may type. These never become results.
// A "series" is a show, film, game or soundtrack; a "song" is one piece that may belong to a series.
interface Entry {
  kind: 'series' | 'song'; names: string[]; series?: string[]; related?: string[]; people?: string[]; categories: MidiCategory[];
}
const entries: Entry[] = [
  { kind: 'series', names: ['Your Lie in April', 'Shigatsu wa Kimi no Uso'], categories: ['anime'] },
  { kind: 'song', names: ['Orange'], series: ['Your Lie in April', 'Shigatsu wa Kimi no Uso'], people: ['Seven Oops'], categories: ['anime'] },
  { kind: 'song', names: ['Merry Go Round of Life', 'Jinsei no Merry Go Round'], series: ["Howl's Moving Castle", 'Hauru no Ugoku Shiro'], people: ['Joe Hisaishi'], categories: ['anime', 'movie'] },
  { kind: 'series', names: ["Howl's Moving Castle", 'Hauru no Ugoku Shiro'], related: ['Merry Go Round of Life'], people: ['Joe Hisaishi'], categories: ['anime', 'movie'] },
  { kind: 'series', names: ['Spirited Away', 'Sen to Chihiro no Kamikakushi'], people: ['Joe Hisaishi'], categories: ['anime', 'movie'] },
  { kind: 'series', names: ['Your Name', 'Kimi no Na wa'], people: ['RADWIMPS'], categories: ['anime', 'movie'] },
  { kind: 'series', names: ['Naruto', 'Naruto Shippuden'], categories: ['anime'] },
  { kind: 'series', names: ['One Piece'], categories: ['anime'] },
  { kind: 'series', names: ['Attack on Titan', 'Shingeki no Kyojin'], categories: ['anime'] },
  { kind: 'series', names: ['Demon Slayer', 'Kimetsu no Yaiba'], categories: ['anime'] },
  { kind: 'series', names: ['Bleach'], categories: ['anime'] },
  { kind: 'series', names: ['Neon Genesis Evangelion', 'Evangelion'], categories: ['anime'] },
  { kind: 'series', names: ['Detective Conan', 'Meitantei Conan', 'Case Closed'], categories: ['anime'] },
  { kind: 'series', names: ['Cardcaptor Sakura', 'Card Captor Sakura'], categories: ['anime'] },
  { kind: 'series', names: ['Harry Potter'], related: ["Hedwig's Theme"], people: ['John Williams'], categories: ['movie'] },
  { kind: 'song', names: ["Hedwig's Theme"], series: ['Harry Potter'], people: ['John Williams'], categories: ['movie'] },
  { kind: 'series', names: ['Interstellar'], related: ['Cornfield Chase'], people: ['Hans Zimmer'], categories: ['movie'] },
  { kind: 'song', names: ['Cornfield Chase'], series: ['Interstellar'], people: ['Hans Zimmer'], categories: ['movie'] },
  { kind: 'series', names: ['Pirates of the Caribbean'], people: ['Klaus Badelt', 'Hans Zimmer'], categories: ['movie'] },
  { kind: 'series', names: ['Star Wars'], people: ['John Williams'], categories: ['movie'] },
  { kind: 'series', names: ['Super Mario', 'Mario'], people: ['Koji Kondo'], categories: ['game'] },
  { kind: 'series', names: ['Legend of Zelda', 'Zelda'], people: ['Koji Kondo'], categories: ['game'] },
  { kind: 'series', names: ['Pokemon'], categories: ['game', 'anime'] },
  { kind: 'series', names: ['Final Fantasy'], people: ['Nobuo Uematsu'], categories: ['game'] },
  { kind: 'series', names: ['Undertale'], people: ['Toby Fox'], categories: ['game'] },
  { kind: 'song', names: ['River Flows in You'], people: ['Yiruma'], categories: ['pop'] },
  { kind: 'song', names: ['Canon in D', 'Pachelbel Canon', 'Canon and Gigue'], people: ['Johann Pachelbel', 'Pachelbel'], categories: ['classical'] },
  { kind: 'song', names: ['Fur Elise', 'Bagatelle No 25'], people: ['Ludwig van Beethoven', 'Beethoven'], categories: ['classical'] },
  { kind: 'song', names: ['Moonlight Sonata'], people: ['Ludwig van Beethoven', 'Beethoven'], categories: ['classical'] },
  { kind: 'song', names: ['Tum Hi Ho'], series: ['Aashiqui 2'], people: ['Arijit Singh', 'Mithoon'], categories: ['bollywood'] },
];

const fillers = /\b(?:midi?|mid|piano|download|arrangement|file|files|sheet|music|free|ost|version|cover)\b/g;
const patterns: [MidiCategory, RegExp][] = [
  ['anime', /\b(?:anime|opening|ending|op\s?\d+|ed\s?\d+|ghibli|hisaishi|naruto|one piece|bleach|evangelion|gundam|sailor moon|dragon ?ball|inuyasha|card ?captor|digimon|totoro|your lie in april|shigatsu|kimi no)\b/],
  ['classical', /\b(?:sonata|sonatina|prelude|nocturne|etude|waltz|valse|mazurka|polonaise|fugue|invention|minuet|menuet|gavotte|bagatelle|symphony|concerto|rondo|impromptu|ballade|scherzo|opus|bwv|kv|bach|mozart|beethoven|chopin|liszt|schubert|schumann|brahms|debussy|satie|handel|haydn|pachelbel|vivaldi|tchaikovsky|clementi|czerny|grieg|mendelssohn|rachmaninoff|ravel|scarlatti|public domain)\b/],
  ['movie', /\b(?:movie|film|soundtrack|motion picture|theme from|disney|pixar|john williams|hans zimmer|harry potter|star wars|interstellar|titanic|pirates of the caribbean|jurassic|james bond)\b/],
  ['game', /\b(?:game|games|nintendo|zelda|mario|pokemon|final fantasy|kingdom hearts|undertale|megalovania|tetris|sonic|chrono|minecraft|doom|street fighter|darkstalkers|fatal fury|arc the lad|vgm)\b/],
  ['bollywood', /\b(?:bollywood|hindi|arijit|tum hi ho|aashiqui|lata mangeshkar|a r rahman|ar rahman|pritam|punjabi)\b/],
];

export function classify(text: string): MidiCategory[] {
  const value = ` ${normalize(text)} `;
  return patterns.filter(([, pattern]) => pattern.test(value)).map(([category]) => category);
}

export interface QueryPlan {
  raw: string;
  // Normalized text without filler words such as "piano" or "midi".
  phrase: string;
  // The song or work the learner probably means, without a recognised series name.
  title: string;
  context?: string;
  aliases: string[];
  people: string[];
  categories: MidiCategory[];
  // Distinct provider queries, most specific first. Providers take only as many as their budget allows.
  variants: string[];
}

const generic = /^(?:(?:main|opening|ending|op|ed|theme|themes|soundtrack|song|songs|intro|outro|\d+)\s?)+$/;
const contains = (haystack: string, needle: string) => !!needle && ` ${haystack} `.includes(` ${needle} `);
const without = (text: string, part: string) => ` ${text} `.replace(` ${part} `, ' ').replace(/\s+/g, ' ').trim();

export function planQuery(value: string): QueryPlan {
  const raw = value.replace(/\s+/g, ' ').trim().slice(0, 150);
  const full = normalize(raw);
  const phrase = full.replace(fillers, ' ').replace(/\s+/g, ' ').trim();
  if (phrase.length < 2) throw new Error('Enter a song title, artist, composer or show.');
  let title = phrase;
  let context: string | undefined;
  const series = new Set<string>();
  const others = new Set<string>();
  const people = new Set<string>();
  const categories = new Set<MidiCategory>(classify(phrase));
  const matched = entries.flatMap(entry => {
    const names = entry.names.map(normalize);
    const shows = (entry.series ?? []).map(normalize);
    const name = names.find(n => contains(phrase, n));
    const show = shows.find(n => contains(phrase, n));
    // A one-word song such as "Orange" only expands when its series is also present.
    if (!name || (entry.kind === 'song' && shows.length && !show && name.split(' ').length < 2)) return [];
    return [{ entry, names, shows, name, show }];
  });
  for (const { entry, names, shows, name, show } of matched) {
    for (const person of entry.people ?? []) people.add(normalize(person));
    for (const category of entry.categories) categories.add(category);
    for (const alias of [...names, ...(entry.related ?? []).map(normalize)]) if (alias !== name && !contains(phrase, alias)) others.add(alias);
    for (const alias of shows) if (!contains(phrase, alias)) series.add(alias);
    if (entry.kind === 'song' && show) {
      context = show;
      title = without(phrase, show) || name;
    } else if (entry.kind === 'series' && !context && phrase !== name) {
      const rest = without(phrase, name);
      if (rest && !matched.some(m => m.entry.kind === 'series' && m.name !== name && contains(rest, m.name))) {
        context = name;
        title = rest;
      }
    }
    if (entry.kind === 'series') for (const alias of names) if (alias !== name && !contains(phrase, alias)) series.add(alias);
  }
  if (context) series.delete(context);
  const variants = [phrase];
  if (!generic.test(title)) variants.push(title);
  const [firstSeries] = series;
  if (context && firstSeries) variants.push(`${title} ${firstSeries}`);
  if (context) variants.push(`${context} ${title}`);
  variants.push(...series, ...others);
  return {
    raw, phrase, title, context, aliases: [...new Set([...series, ...others])], people: [...people], categories: [...categories],
    variants: [...new Set(variants)].slice(0, 6),
  };
}

const suggestionSource = entries.flatMap(entry => entry.names);

// Typing help from the same expansion table and the learner's own recent searches. Never a remote call.
export function suggestions(value: string, recent: readonly string[], limit = 6): string[] {
  const text = normalize(value);
  if (!text) return recent.slice(0, limit);
  const seen = new Set<string>([text]);
  const out: string[] = [];
  for (const item of [...recent, ...suggestionSource]) {
    const key = normalize(item);
    if (seen.has(key)) continue;
    if (key.startsWith(text) || (text.length > 2 && key.split(' ').some(word => word.startsWith(text)))) {
      seen.add(key);
      out.push(item);
      if (out.length >= limit) break;
    }
  }
  return out;
}

const stop = new Set(['the', 'a', 'an', 'of', 'in', 'to', 'and', 'for', 'no', 'wa', 'de', 'la', 'le', 'from', 'theme', 'song', 'op', 'by']);

// Distinctive words used for relevance. Common short words alone never qualify a result.
export function keywords(text: string) {
  return normalize(text).split(' ').filter(word => word.length > 1 && !stop.has(word));
}
