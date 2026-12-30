import { z } from 'zod';
import { difficultySchema, type Song } from '../contracts/music';

// IDs the app already owns. Catalogue content must never claim them.
export const reservedPrefixes = ['keyflow-', 'drill:', 'import:'] as const;

const id = z.string().min(1).max(180).refine(
  value => !reservedPrefixes.some(prefix => value.startsWith(prefix)), 'Reserved KeyFlow identifier',
);
const label = z.string().trim().min(1).max(512);
const optionalText = z.string().max(2048).nullish().transform(value => value?.trim() || undefined);
const handModeSchema = z.enum(['right_hand', 'left_hand', 'both_hands']);
const handsStatusSchema = z.enum(['explicit', 'inferred', 'unknown']);
export type HandMode = z.infer<typeof handModeSchema>;
export type HandsStatus = z.infer<typeof handsStatusSchema>;

const arrangementSchema = z.looseObject({
  id,
  songId: id,
  title: label,
  level: z.int().min(1).max(6),
  legacyDifficulty: difficultySchema,
  levelSource: optionalText,
  scope: optionalText,
  // full-score | simplified | transcription; more may follow. Playability depends on rights, not kind.
  kind: z.string().min(1).max(64),
  handMode: handModeSchema,
  handsStatus: handsStatusSchema,
  trackHands: z.record(z.string().max(64), z.enum(['left', 'right'])).default({}),
  tempo: z.number().positive().max(1000),
  // null means explicitly unmarked; older records omit this field.
  sourceTempo: z.number().positive().nullish(),
  timeSignature: z.string().max(16),
  timeSignatureChanges: z.boolean().default(false),
  keySignature: optionalText,
  durationMs: z.number().nonnegative(),
  measureCount: z.int().positive(),
  pickupBeats: z.number().min(0).max(64).default(0),
  noteRange: z.object({ min: z.int().min(0).max(127), max: z.int().min(0).max(127) }),
  sourceFormat: z.enum(['midi', 'musicxml']),
  contentStatus: z.string().max(64),
  rightsStatus: z.string().max(64),
  license: z.string().max(128).nullish().transform(value => value || undefined),
  licenseName: optionalText,
  licenseUrl: z.url().max(2048).nullish().transform(value => value ?? undefined),
  // The arrangement's own HTTPS origin. Kept as text so one malformed link cannot hide the catalogue; checked where linked.
  sourceUrl: z.string().max(2048).nullish().transform(value => value ?? undefined),
  attribution: z.string().max(4096),
  scoreFile: z.looseObject({
    path: z.string().min(1).max(512).regex(/^content\/[^\\]+\.(?:mid|midi|musicxml|xml|mxl)$/i),
    mediaType: z.string().max(128),
    bytes: z.int().positive().max(8 * 1024 * 1024),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  metrics: z.looseObject({
    noteCount: z.int().nonnegative(),
    rightNoteCount: z.int().nonnegative().optional(),
    leftNoteCount: z.int().nonnegative().optional(),
    notesPerSecond: z.number().nonnegative().optional(),
    maxSimultaneous: z.int().nonnegative().optional(),
    maxSimultaneousPerHand: z.int().nonnegative().optional(),
    chordRatio: z.number().nonnegative().optional(),
    pitchSpan: z.int().nonnegative().optional(),
    handIndependence: z.number().optional(),
    rhythmicComplexity: z.number().optional(),
    difficultyIndex: z.number().optional(),
  }),
  derivedFrom: z.looseObject({ arrangementId: id.nullish() }).nullish(),
  delivery: z.enum(['bundled', 'remote']).nullish().transform(value => value ?? undefined),
  addedIn: z.int().positive().nullish().transform(value => value ?? undefined),
});
export type CatalogueArrangement = z.infer<typeof arrangementSchema>;

const songSchema = z.looseObject({
  id,
  title: label,
  composer: optionalText,
  composerYears: optionalText,
  artist: optionalText,
  movie: optionalText,
  album: optionalText,
  opus: optionalText,
  era: optionalText,
  year: z.int().nullish().transform(value => value ?? undefined),
  category: z.string().min(1).max(64),
  genres: z.array(z.string().max(64)).max(32).default([]),
  collections: z.array(z.string().max(64)).max(32).default([]),
  bollywoodSections: z.array(z.string().max(64)).max(16).default([]),
  searchHints: z.array(z.string().max(256)).max(64).default([]),
  // Titles of different works that must never be matched to this entry, e.g. a same-named film or remix.
  avoidMatching: z.array(z.string().max(256)).max(64).default([]),
  discoverable: z.boolean().default(true),
  copyright: z.looseObject({ status: z.string().max(64), note: optionalText }),
  contentStatus: z.string().max(64),
  arrangements: z.array(arrangementSchema).max(64),
  addedIn: z.int().positive().nullish().transform(value => value ?? undefined),
});
export type CatalogueSong = z.infer<typeof songSchema>;

const named = z.looseObject({ id: z.string().min(1).max(64), label, description: optionalText });
export type CatalogueGroup = z.infer<typeof named>;

const catalogueSchema = z.looseObject({
  schemaVersion: z.literal(1),
  catalogueVersion: z.int().positive(),
  contentDate: z.string().max(32),
  categories: z.array(named),
  collections: z.array(named),
  bollywoodSections: z.array(named).default([]),
  levels: z.array(z.looseObject({ level: z.int().min(1).max(6), difficulty: z.string().max(64), label, meaning: optionalText })),
  songs: z.array(songSchema),
}).superRefine((value, ctx) => {
  const ids = new Set<string>();
  for (const song of value.songs) {
    if (ids.has(song.id)) ctx.addIssue({ code: 'custom', message: `Duplicate id ${song.id}` });
    ids.add(song.id);
    for (const arrangement of song.arrangements) {
      if (arrangement.songId !== song.id) ctx.addIssue({ code: 'custom', message: `${arrangement.id} belongs to ${arrangement.songId}` });
      if (ids.has(arrangement.id)) ctx.addIssue({ code: 'custom', message: `Duplicate id ${arrangement.id}` });
      ids.add(arrangement.id);
    }
  }
});
export type Catalogue = z.infer<typeof catalogueSchema>;

// Only rights the content pipeline has verified may produce a Play button. These mirror the approved content contract
// (tools/content/lib/verify.ts): public domain is a Public Domain file or a CC0 dedication, "licensed" is Creative Commons
// BY or BY-SA, and a KeyFlow original carries no third-party licence. A missing, NonCommercial, NoDerivatives or unknown
// code is never taken on trust.
const licences: Record<string, [string, string?]> = {
  'LicenseRef-Public-Domain': ['Public domain'],
  'CC0-1.0': ['CC0 1.0 public domain dedication', 'https://creativecommons.org/publicdomain/zero/1.0/'],
  'CC-BY-3.0': ['Creative Commons Attribution 3.0', 'https://creativecommons.org/licenses/by/3.0/'],
  'CC-BY-4.0': ['Creative Commons Attribution 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
  'CC-BY-SA-2.5': ['Creative Commons Attribution-ShareAlike 2.5', 'https://creativecommons.org/licenses/by-sa/2.5/'],
  'CC-BY-SA-3.0': ['Creative Commons Attribution-ShareAlike 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/'],
  'CC-BY-SA-4.0': ['Creative Commons Attribution-ShareAlike 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
};
const publicDomain = new Set(['LicenseRef-Public-Domain', 'CC0-1.0']);

function licenceFits({ rightsStatus, license }: CatalogueArrangement) {
  if (rightsStatus === 'public_domain') return !!license && publicDomain.has(license);
  if (rightsStatus === 'licensed') return !!license && license.startsWith('CC-BY-') && Object.hasOwn(licences, license);
  if (rightsStatus === 'original') return !license;
  return false;
}

export function isPlayable(arrangement: CatalogueArrangement, song?: Pick<CatalogueSong, 'contentStatus' | 'copyright'>) {
  if (song && (song.contentStatus !== 'available' || song.copyright.status !== 'public_domain_composition')) return false;
  return arrangement.contentStatus === 'available' && !!arrangement.attribution.trim() && licenceFits(arrangement);
}

// Within a level, one hand comes before two: right-hand melody, then left-hand part, then both together.
const handOrder: Record<HandMode, number> = { right_hand: 0, left_hand: 1, both_hands: 2 };

export function parseCatalogue(raw: unknown): Catalogue {
  const parsed = catalogueSchema.parse(raw);
  for (const song of parsed.songs) {
    const allowed = song.arrangements.filter(arrangement => isPlayable(arrangement, song));
    // Combine the parts in the edition they came from before trying a different edition at the same level.
    const parents = new Set(allowed.filter(a => a.handMode !== 'both_hands').map(a => a.derivedFrom?.arrangementId));
    song.arrangements = allowed.sort((a, b) => a.level - b.level || handOrder[a.handMode] - handOrder[b.handMode]
      || Number(parents.has(b.id)) - Number(parents.has(a.id)));
  }
  return parsed;
}

export const catalogue: Catalogue = parseCatalogue(require('../../content/catalogue.json'));

const songsById = new Map(catalogue.songs.map(song => [song.id, song]));
const arrangementsById = new Map(catalogue.songs.flatMap(song =>
  song.arrangements.map(arrangement => [arrangement.id, { song, arrangement }] as const)));

export function findCatalogueSong(songId: string | undefined): CatalogueSong | undefined {
  return songId === undefined ? undefined : songsById.get(songId);
}

export function findArrangement(arrangementId: string | undefined) {
  return arrangementId === undefined ? undefined : arrangementsById.get(arrangementId);
}

export function isCatalogueArrangement(songId: string) {
  return arrangementsById.has(songId);
}

// Older private saves remain accessible, but cannot advertise a playable title or influence the catalogue's levels.
export function eligibleProvenance({ metadata: { provenance, recognition } }: Pick<Song, 'metadata'>) {
  if (recognition !== 'parsed' && recognition !== 'reviewed') return undefined;
  if (!provenance?.personalUseAttested || provenance.verification !== 'user_attested') return undefined;
  if (!provenance.rights || provenance.rights === 'unknown') return undefined;
  return provenance;
}

export function linkedSongId(song: Pick<Song, 'metadata'> & { id?: string; sha256?: string }): string | undefined {
  // A local association is for discovery only. It is not an attestation, recommendation or Academy credit.
  const hash = song.sha256 ?? song.metadata.midi?.sha256;
  if (hash && song.id === `import:private:${hash}` && song.metadata.recognition === 'reviewed' && song.metadata.privateMatch) {
    const match = findCatalogueSong(song.metadata.privateMatch);
    if (match?.contentStatus === 'user_import_required') return match.id;
  }
  return findCatalogueSong(eligibleProvenance(song)?.catalogueSongId)?.id;
}

// Rows the repository keeps as bundled: song ids (favorites) and arrangement ids (practice progress).
export function catalogueRecordIds(source: Catalogue = catalogue): string[] {
  return source.songs.flatMap(song => [song.id, ...song.arrangements.map(arrangement => arrangement.id)]);
}

export function levelLabel(level: number, handMode?: HandMode) {
  if (level === 3 && handMode !== 'both_hands') return 'Beginner';
  return catalogue.levels.find(item => item.level === level)?.label ?? `Level ${level}`;
}

export const handModeLabels: Record<HandMode, string> = {
  right_hand: 'Right hand', left_hand: 'Left hand', both_hands: 'Both hands',
};

export function levelAndHands({ level, handMode, handsStatus }: { level?: number; handMode?: HandMode; handsStatus?: HandsStatus }) {
  const mode = handsStatus === 'unknown' ? undefined : handMode;
  const hands = mode ? handModeLabels[mode] : 'Hands unmarked';
  if (level === undefined) return hands;
  const difficulty = `Level ${level} · ${levelLabel(level, mode)}`;
  return level === 3 && mode === 'both_hands' ? difficulty : `${difficulty} · ${hands}`;
}

export function tempoNote(arrangement: CatalogueArrangement | undefined) {
  return arrangement?.sourceTempo === null
    ? `No tempo marked in the source. KeyFlow starts at ${arrangement.tempo} BPM by default.`
    : undefined;
}

export function licence(arrangement: CatalogueArrangement): { name: string; url?: string } {
  const known = arrangement.license ? licences[arrangement.license] : undefined;
  const name = arrangement.licenseName ?? known?.[0] ?? arrangement.license
    ?? (arrangement.rightsStatus === 'original' ? 'KeyFlow original arrangement' : 'See the licensing manifest');
  return { name, url: arrangement.licenseUrl ?? known?.[1] };
}

export const rightsLabels: Record<string, string> = {
  public_domain: 'Public domain', licensed: 'Openly licensed', original: 'KeyFlow arrangement',
};

export const kindLabels: Record<string, string> = {
  'full-score': 'As published', simplified: 'KeyFlow simplification', transcription: 'Transcription',
  'midi-melody': 'MIDI melody',
};

function decoded(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

// A readable name for a source page, e.g. "Mutopia Project piece 528" rather than a raw query string.
export function linkLabel(url: string) {
  const mutopia = /^https:\/\/(?:www\.)?mutopiaproject\.org\/cgibin\/piece-info\.cgi\?id=(\d+)/i.exec(url)?.[1];
  if (mutopia) return `Mutopia Project piece ${mutopia}`;
  const commons = /^https:\/\/commons\.wikimedia\.org\/wiki\/File:([^?#]+)/i.exec(url)?.[1];
  if (commons) return `Wikimedia Commons: ${decoded(commons).replace(/_/g, ' ')}`;
  const archive = /^https:\/\/(?:www\.)?archive\.org\/details\/([^/?#]+)/i.exec(url)?.[1];
  if (archive) return `Internet Archive: ${decoded(archive)}`;
  const [, host = url, path = ''] = /^https:\/\/([^/?#]+)([^?#]*)/i.exec(url) ?? [];
  const last = path.split('/').filter(Boolean).at(-1);
  return `${host.replace(/^www\./i, '')}${last ? `: ${decoded(last)}` : ''}`;
}

// Where the edition behind an arrangement can be inspected: its own origin URL first, then its recorded derivation.
export function sourceLink(arrangement: CatalogueArrangement): { label: string; url: string } | undefined {
  const https = (value: unknown) => typeof value === 'string' && /^https:\/\/\S+$/.test(value) ? value : undefined;
  const direct = https(arrangement.sourceUrl);
  if (direct) return { label: linkLabel(direct), url: direct };
  const from = arrangement.derivedFrom as Record<string, unknown> | null | undefined;
  if (!from) return undefined;
  const mutopia = from.mutopiaPieceId;
  if (typeof mutopia === 'number' || (typeof mutopia === 'string' && /^\d+$/.test(mutopia))) {
    return { label: `Mutopia Project piece ${mutopia}`, url: `https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=${mutopia}` };
  }
  const commons = from.commonsFile;
  if (typeof commons === 'string' && commons.trim()) {
    const name = commons.trim().replace(/^File:/i, '');
    return { label: `Wikimedia Commons: ${name}`, url: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(name.replace(/ /g, '_'))}` };
  }
  const url = https(from.sourceUrl ?? from.url);
  return url ? { label: linkLabel(url), url } : undefined;
}

export function fold(text: string) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()
    .replace(/[\s_'’.,:;!?()"“”\-–—/]+/g, ' ').trim();
}

const searchIndex = new Map(catalogue.songs.map(song => {
  const text = fold([song.title, song.composer, song.artist, song.movie, song.album, song.opus, ...song.searchHints]
    .filter(Boolean).join(' | '));
  return [song.id, { text, compact: text.replace(/ /g, ''), title: fold(song.title), words: new Set(text.split(' ')) }];
}));

function searchRank(song: CatalogueSong, query: string, terms: string[]) {
  const index = searchIndex.get(song.id);
  if (!index || !terms.every(term => index.text.includes(term) || index.compact.includes(term))) return -1;
  const title = ` ${index.title} `;
  const phrase = ` ${query} `;
  if (title === phrase) return 5;
  if (phrase.includes(title) || title.includes(phrase)) return 4;
  // Keep a musical key intact even when other search terms (e.g. the composer) aren't in the title.
  const key = query.match(/\b[a-g][#b]?(?: sharp| flat)? (?:minor|major)\b/)?.[0];
  if (key && title.includes(` ${key} `)) return 3;
  if (terms.every(term => title.includes(` ${term} `))) return 2;
  return terms.every(term => index.words.has(term)) ? 1 : 0;
}

export function matchesSearch(song: CatalogueSong, query: string) {
  const text = fold(query);
  return searchRank(song, text, text.split(' ')) >= 0;
}

export function searchCatalogue(query: string, songs: readonly CatalogueSong[] = catalogue.songs) {
  const text = fold(query);
  if (!text) return [];
  const terms = text.split(' ');
  return songs.filter(song => song.discoverable)
    .map(song => ({ song, rank: searchRank(song, text, terms) }))
    .filter(match => match.rank >= 0)
    .sort((a, b) => b.rank - a.rank)
    .map(match => match.song);
}

// Suggest the catalogue entry an imported file most likely belongs to, using the curated search hints.
export function suggestCatalogueSong(text: string, songs: readonly CatalogueSong[] = catalogue.songs): CatalogueSong | undefined {
  const name = fold(text.replace(/\.[a-z0-9]{2,8}$/i, '')).replace(/ /g, '');
  if (name.length < 4) return undefined;
  let best: { song: CatalogueSong; score: number } | undefined;
  for (const song of songs) {
    if (song.avoidMatching.some(other => {
      const tight = fold(other).replace(/ /g, '');
      return tight.length >= 4 && name.includes(tight);
    })) continue;
    for (const hint of [song.title, ...song.searchHints]) {
      const tight = fold(hint).replace(/ /g, '');
      if (tight.length < 4) continue;
      const score = name === tight ? 3_000 : name.includes(tight) ? 2_000 + tight.length : 0;
      if (score > (best?.score ?? 0)) best = { song, score };
    }
  }
  return best?.song;
}
