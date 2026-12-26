// Generates content/catalogue.json, content/licensing-manifest.json, content/scores.json and
// content/CREDITS.md from the curated sources in content/sources and the files in content/arrangements.
// Usage: npx tsx tools/content/build.ts   (run tools/content/derive.ts first when recipes change)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Song } from '../../src/contracts/music';
import {
  analyze, assignHands, difficultyName, legacyDifficulty, levelFromMetrics, loadModel,
  type HandAssignment, type HandMode, type Metrics,
} from './lib/analyze';
import { loadLock, parseFile, readJson, root, sha256, writeJson, type LockPiece, type Recipe } from './lib/derive';

interface Taxonomy {
  categories: { id: string; label: string; description: string }[];
  collections: { id: string; label: string }[];
  bollywoodSections: { id: string; label: string }[];
  levels: { level: number; difficulty: string; label: string; meaning: string }[];
}
interface PdSeed {
  composers: Record<string, { name: string; years: string; era: string }>;
  songs: { id: string; title: string; composer: string; opus?: string; year?: number; category: string; genres: string[]; collections: string[]; searchHints?: string[] }[];
}
interface OnlySeed {
  defaults: Record<string, { genres: string[]; collections: string[]; rights: string }>;
  songs: { id: string; category: string; title: string; artist?: string; composer?: string; movie?: string; album?: string; year?: number;
    bollywood?: string[]; hints?: string[]; note?: string; opus?: string; genres?: string[]; collections?: string[]; rights?: string }[];
}
interface DerivedOutput {
  id: string; songId: string; file: string; bytes: number; sha256: string; sourceMutopiaId: number; sourceFile: string;
  sourceSha256: string; noteCounts: { right: number; left: number }; pickupBeats: number; fullMeasures: number; recipe: Recipe;
}

const taxonomy = readJson<Taxonomy>('content/sources/taxonomy.json');
const pd = readJson<PdSeed>('content/sources/songs.public-domain.json');
const only = readJson<OnlySeed>('content/sources/songs.catalogue-only.json');
const lock = loadLock();
const derived = readJson<{ outputs: DerivedOutput[] }>('content/sources/derivations-lock.json').outputs;
const references = readJson<{ levels: Record<string, number> }>('content/sources/difficulty-references.json').levels;
const model = loadModel();

const read = (file: string) => new Uint8Array(readFileSync(join(root, file)));
const uniq = <T>(list: T[]) => [...new Set(list)];

const LICENSES = {
  publicdomain: { spdx: 'LicenseRef-Public-Domain', name: 'Public Domain', url: 'https://www.mutopiaproject.org/legal.html', attributionRequired: false, shareAlike: false },
} as const;

function licenseOf(piece: LockPiece) {
  const key = piece.listing.licenseKey;
  const text = piece.header.license ?? piece.header.mutopiacopyright ?? piece.header.copyright ?? '';
  if (key === 'publicdomain') {
    if (!/public domain/i.test(text)) throw new Error(`${piece.songId}: listing says public domain but the header says "${text}"`);
    return { ...LICENSES.publicdomain, rightsStatus: 'public_domain' as const };
  }
  const version = text.match(/(\d\.\d)\s*$/)?.[1];
  if (!version) throw new Error(`${piece.songId}: cannot read the licence version from "${text}"`);
  if (key === 'ccasa' && /Attribution-ShareAlike/.test(text)) {
    return { spdx: `CC-BY-SA-${version}`, name: text, url: `https://creativecommons.org/licenses/by-sa/${version}/`, attributionRequired: true, shareAlike: true, rightsStatus: 'licensed' as const };
  }
  if (key === 'cca' && /^Creative Commons Attribution \d/.test(text)) {
    return { spdx: `CC-BY-${version}`, name: text, url: `https://creativecommons.org/licenses/by/${version}/`, attributionRequired: true, shareAlike: false, rightsStatus: 'licensed' as const };
  }
  throw new Error(`${piece.songId}: licence key ${key} does not match "${text}"`);
}

const deathYear = (years: string) => Number(years.match(/(\d{4})\D*$/)?.[1]) || undefined;

function describe(file: string, pickup: number, hands?: HandAssignment[]) {
  const song: Song = parseFile(file);
  const assignment = hands ?? assignHands(song);
  const metrics: Metrics = analyze(song, assignment, pickup, model);
  const left = assignment.some(h => h.hand === 'left');
  const right = assignment.some(h => h.hand === 'right');
  const handMode: HandMode = left && !right ? 'left_hand' : right && !left ? 'right_hand' : 'both_hands';
  const sources = uniq(assignment.map(h => h.source));
  const handsStatus = assignment.some(h => h.hand === 'unknown') ? 'unknown'
    : sources.every(s => s === 'explicit' || s === 'single-track') ? 'explicit' : 'inferred';
  const trackHands = Object.fromEntries(assignment.filter(h => h.hand === 'left' || h.hand === 'right').map(h => [h.trackId, h.hand]));
  const appMeasureCount = song.totalMeasures ?? metrics.measureCount;
  return { song, assignment, metrics, handMode, handsStatus, trackHands, appMeasureCount };
}

function arrangementCommon(songId: string, id: string, title: string, file: string, pickup: number, level: number,
  levelSource: string, hands?: HandAssignment[]) {
  const d = describe(file, pickup, hands);
  const bytes = read(file);
  const m = d.metrics;
  const measureCount = file.endsWith('.mid') && (d.song.timeSignatureChanges?.length ?? 0) <= 1
    ? m.measureCount : d.appMeasureCount - (pickup > 0 ? 1 : 0);
  const ts = d.song.timeSignature;
  const computed = levelFromMetrics(m, d.handMode);
  return {
    d, bytes, record: {
      id, songId, title, level, difficulty: difficultyName(level), legacyDifficulty: legacyDifficulty(level),
      levelSource, computedLevel: computed,
      handMode: d.handMode, handsStatus: d.handsStatus,
      tempo: Math.round(d.song.tempo * 100) / 100, timeSignature: `${ts.numerator}/${ts.denominator}`,
      timeSignatureChanges: (d.song.timeSignatureChanges?.length ?? 0) > 1,
      keySignature: d.song.keySignature ?? null,
      durationMs: m.durationMs, measureCount, appMeasureCount: d.appMeasureCount, pickupBeats: pickup,
      noteRange: { min: m.pitchMin, max: m.pitchMax },
      sourceFormat: file.endsWith('.mid') ? 'midi' : 'musicxml',
      contentStatus: 'available',
    },
  };
}

const arrangementsBySong = new Map<string, Record<string, unknown>[]>();
const manifestFiles: Record<string, unknown>[] = [];
const scores: Record<string, string> = {};
const credits: string[] = [];

function addArrangement(songId: string, record: Record<string, unknown>, manifest: Record<string, unknown>, bytes: Uint8Array) {
  (arrangementsBySong.get(songId) ?? arrangementsBySong.set(songId, []).get(songId)!).push(record);
  manifestFiles.push(manifest);
  scores[record.id as string] = Buffer.from(bytes).toString('base64');
}

const songById = new Map(pd.songs.map(s => [s.id, s]));
const composerName = (id: string) => pd.composers[songById.get(id)!.composer].name;
const metricsFor = (m: Metrics) => ({
  noteCount: m.noteCount, rightNoteCount: m.rightNoteCount, leftNoteCount: m.leftNoteCount,
  notesPerSecond: m.notesPerSecond, peakNotesPerSecond: m.peakNotesPerSecond, fastNoteRatio: m.fastNoteRatio,
  maxSimultaneous: m.maxSimultaneous, maxSimultaneousPerHand: m.maxSimultaneousPerHand, chordRatio: m.chordRatio,
  pitchSpan: m.pitchSpan, handSpan: m.handSpan, handIndependence: m.handIndependence, bothHandsActiveRatio: m.bothHandsActiveRatio,
  rhythmicComplexity: m.rhythmicComplexity, outOfKeyRatio: m.outOfKeyRatio, distinctDurations: m.distinctDurations,
  difficultyIndex: m.difficultyIndex, difficultyScore: m.difficultyScore,
});

// Full scores straight from the Mutopia Project.
for (const piece of Object.values(lock).filter(p => p.role === 'playable')) {
  const song = songById.get(piece.songId);
  if (!song) throw new Error(`No song metadata for ${piece.songId}`);
  const license = licenseOf(piece);
  const pickup = piece.ly.partialBeats ?? 0;
  const id = `${piece.songId}--score`;
  const probe = describe(piece.file, pickup);
  const anchor = references[piece.songId];
  const level = anchor ?? levelFromMetrics(probe.metrics, probe.handMode);
  const { d, bytes, record } = arrangementCommon(piece.songId, id, 'Original score', piece.file, pickup, level,
    anchor ? 'curated-reference' : 'computed');
  const name = composerName(piece.songId);
  const maintainer = piece.header.maintainer;
  const attribution = license.attributionRequired
    ? `${name}, “${piece.header.mutopiatitle ?? song.title}”. Typeset by ${maintainer} for the Mutopia Project (piece ${piece.mutopiaId}), licensed under ${license.name}. The MIDI file is unmodified.`
    : `${name}, “${piece.header.mutopiatitle ?? song.title}”. Public domain. Typeset by ${maintainer} for the Mutopia Project (piece ${piece.mutopiaId}).`;
  const restrictions = license.shareAlike
    ? ['Attribution required: show the attribution text wherever the arrangement is presented.',
      `Share-alike: any adaptation of this file (transposition, simplification, re-export) must be released under ${license.spdx} or a compatible licence. KeyFlow does not derive its own arrangements from share-alike files.`]
    : license.attributionRequired ? ['Attribution required: show the attribution text wherever the arrangement is presented.'] : [];
  addArrangement(piece.songId, {
    ...record, kind: 'full-score', rightsStatus: license.rightsStatus, license: license.spdx,
    contentUri: piece.file, scoreFile: { path: piece.file, mediaType: 'audio/midi', bytes: bytes.length, sha256: sha256(bytes) },
    handAssignment: d.assignment, trackHands: d.trackHands, metrics: metricsFor(d.metrics),
    attribution, derivedFrom: null,
  }, {
    arrangementId: id, songId: piece.songId, file: piece.file, mediaType: 'audio/midi', bytes: bytes.length, sha256: sha256(bytes),
    kind: 'full-score', rightsStatus: license.rightsStatus,
    license: { spdx: license.spdx, name: license.name, url: license.url, attributionRequired: license.attributionRequired, shareAlike: license.shareAlike },
    attribution, restrictions,
    composer: { name, years: pd.composers[song.composer].years, diedYear: deathYear(pd.composers[song.composer].years) ?? null },
    source: {
      kind: 'mutopia-project', pieceId: piece.mutopiaId, pieceInfoUrl: piece.infoUrl, fileUrl: piece.midUrl,
      lilypondUrl: piece.lyUrl, lilypondSha256: piece.ly.sha256, edition: piece.header.source ?? piece.listing.edition,
      maintainer, retrievedAt: piece.retrievedAt,
    },
    derivation: null,
    verification: {
      status: 'verified',
      checks: ['Mutopia listing licence key matches the LilyPond header licence text',
        'File parses with the KeyFlow music parser (src/music)', 'SHA-256 recorded at retrieval equals the bundled bytes'],
      parserWarnings: d.song.metadata.warnings ?? [],
    },
  }, bytes);
  credits.push(`- ${attribution} (${license.spdx})`);
}

// KeyFlow's own simplified arrangements of public-domain works.
for (const out of derived) {
  const song = songById.get(out.songId)!;
  const source = Object.values(lock).find(p => p.mutopiaId === out.sourceMutopiaId)!;
  const license = licenseOf(source);
  if (license.rightsStatus !== 'public_domain') throw new Error(`${out.id}: derived from a non-public-domain source`);
  const { d, bytes, record } = arrangementCommon(out.songId, out.id, out.recipe.title, out.file, out.pickupBeats, out.recipe.level, 'recipe');
  const name = composerName(out.songId);
  const attribution = `KeyFlow simplified arrangement of “${song.title}” (${name}, public domain), derived from the public-domain Mutopia Project file ${source.mutopiaId} typeset by ${source.header.maintainer}.`;
  addArrangement(out.songId, {
    ...record, kind: 'simplified', rightsStatus: 'original', license: null,
    contentUri: out.file, scoreFile: { path: out.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes) },
    handAssignment: d.assignment, trackHands: d.trackHands, metrics: metricsFor(d.metrics),
    attribution, derivedFrom: { mutopiaPieceId: source.mutopiaId, sourceFile: out.sourceFile, sourceSha256: out.sourceSha256, recipeId: out.recipe.id },
  }, {
    arrangementId: out.id, songId: out.songId, file: out.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes),
    kind: 'simplified', rightsStatus: 'original',
    license: { spdx: null, name: 'KeyFlow original arrangement of a public-domain work', url: null, attributionRequired: false, shareAlike: false,
      note: 'The underlying composition and the source file are public domain. The licence of KeyFlow-authored arrangements is for the repository owner to choose; CC0-1.0 is suggested.' },
    attribution, restrictions: ['Never describe as a published or authentic edition; it is a mechanical simplification of a public-domain source.'],
    composer: { name, years: pd.composers[song.composer].years, diedYear: deathYear(pd.composers[song.composer].years) ?? null },
    source: null,
    derivation: {
      method: 'tools/content/derive.ts (mechanical: skyline / lowest / bass-per-bar rules, no hand-typed notes)',
      recipeId: out.recipe.id, recipeFile: 'content/sources/derivations.json',
      from: { kind: 'mutopia-project', pieceId: source.mutopiaId, pieceInfoUrl: source.infoUrl, file: out.sourceFile, sha256: out.sourceSha256,
        license: license.spdx, retrievedAt: source.retrievedAt },
      note: out.recipe.note ?? null,
    },
    verification: {
      status: 'verified',
      checks: ['Source file is public domain (listing and header agree)', 'Derived notes round-trip through the KeyFlow music parser exactly',
        'No quantisation error when snapping to the 1/24-beat grid'],
      parserWarnings: d.song.metadata.warnings ?? [],
    },
  }, bytes);
}

// Songs.
const categoryIds = new Set(taxonomy.categories.map(c => c.id));
const collectionIds = new Set(taxonomy.collections.map(c => c.id));
const sectionIds = new Set(taxonomy.bollywoodSections.map(s => s.id));
const songs: Record<string, unknown>[] = [];

for (const s of pd.songs) {
  const composer = pd.composers[s.composer];
  songs.push({
    id: s.id, title: s.title, composer: composer.name, composerYears: composer.years || undefined, artist: undefined, movie: undefined, album: undefined,
    opus: s.opus, year: s.year, era: composer.era, category: s.category, genres: s.genres, collections: s.collections,
    searchHints: uniq(s.searchHints ?? []), discoverable: true, artwork: null,
    copyright: { status: 'public_domain_composition' },
  });
}
for (const s of only.songs) {
  const d = only.defaults[s.category];
  if (!d) throw new Error(`No defaults for category ${s.category}`);
  const status = s.rights === 'unverified' ? 'unverified' : d.rights;
  songs.push({
    id: s.id, title: s.title, composer: s.composer, artist: s.artist, movie: s.movie, album: s.album, opus: s.opus, year: s.year,
    category: s.category, genres: uniq([...d.genres, ...(s.genres ?? [])]), collections: uniq([...d.collections, ...(s.collections ?? [])]),
    bollywoodSections: s.category === 'bollywood' ? s.bollywood ?? [] : undefined,
    searchHints: uniq(s.hints ?? []), discoverable: true, artwork: null,
    copyright: { status, ...(s.note ? { note: s.note } : {}) },
  });
}

const categoryOrder = taxonomy.categories.map(c => c.id);
songs.sort((a, b) => categoryOrder.indexOf(a.category as string) - categoryOrder.indexOf(b.category as string)
  || (a.title as string).localeCompare(b.title as string, 'en'));
const levelOrder = (a: Record<string, unknown>) => (a.level as number) * 10 + ({ right_hand: 0, left_hand: 1, both_hands: 2 }[a.handMode as string] ?? 3);
const finalSongs = songs.map((s): Record<string, unknown> => {
  const arrangements = (arrangementsBySong.get(s.id as string) ?? []).sort((a, b) => levelOrder(a) - levelOrder(b) || (a.id as string).localeCompare(b.id as string));
  if (!categoryIds.has(s.category as string)) throw new Error(`Unknown category on ${s.id}`);
  for (const c of s.collections as string[]) if (!collectionIds.has(c)) throw new Error(`Unknown collection ${c} on ${s.id}`);
  for (const x of (s.bollywoodSections as string[] | undefined) ?? []) if (!sectionIds.has(x)) throw new Error(`Unknown Bollywood section ${x} on ${s.id}`);
  return { ...s, contentStatus: arrangements.length ? 'available' : 'user_import_required', arrangements };
});
const ids = finalSongs.map(s => s.id as string);
if (new Set(ids).size !== ids.length) throw new Error('Duplicate song ids');
for (const id of arrangementsBySong.keys()) if (!ids.includes(id)) throw new Error(`Arrangement for unknown song ${id}`);

const count = <T>(list: T[], key: (x: T) => string) => list.reduce<Record<string, number>>((acc, x) => {
  const k = key(x);
  acc[k] = (acc[k] ?? 0) + 1;
  return acc;
}, {});
const allArrangements = finalSongs.flatMap(s => s.arrangements as Record<string, unknown>[]);
const retrieved = Object.values(lock).map(p => p.retrievedAt).sort().at(-1);

writeJson('content/catalogue.json', {
  schemaVersion: 1, catalogueVersion: 1, contentDate: retrieved,
  notes: [
    'Songs are discoverable catalogue entries. Only entries whose arrangements array is not empty have playable content.',
    'Copyrighted works are metadata only: contentStatus "user_import_required", no notes, no artwork, no lyrics.',
    'isFavorite is user state and is not stored here.',
  ],
  files: { licensingManifest: 'content/licensing-manifest.json', scores: 'content/scores.json', credits: 'content/CREDITS.md' },
  categories: taxonomy.categories, collections: taxonomy.collections, bollywoodSections: taxonomy.bollywoodSections, levels: taxonomy.levels,
  counts: {
    songs: finalSongs.length,
    songsByCategory: count(finalSongs, s => s.category as string),
    songsByContentStatus: count(finalSongs, s => s.contentStatus as string),
    bollywoodBySection: count(finalSongs.filter(s => s.category === 'bollywood').flatMap(s => (s.bollywoodSections as string[]).map(x => ({ x }))), r => r.x),
    arrangements: allArrangements.length,
    arrangementsByLevel: count(allArrangements, a => String(a.level)),
    arrangementsByHandMode: count(allArrangements, a => a.handMode as string),
    arrangementsByRightsStatus: count(allArrangements, a => a.rightsStatus as string),
    arrangementsByKind: count(allArrangements, a => a.kind as string),
    arrangementsByFormat: count(allArrangements, a => a.sourceFormat as string),
  },
  songs: finalSongs,
});

const sources = Object.values(lock).filter(p => p.role === 'derivation-source').map(p => ({
  songId: p.songId, file: p.file, bytes: p.bytes, sha256: p.sha256, role: 'derivation-source (not offered for playback)',
  license: licenseOf(p).spdx, mutopiaPieceId: p.mutopiaId, pieceInfoUrl: p.infoUrl, fileUrl: p.midUrl, lilypondUrl: p.lyUrl,
  lilypondSha256: p.ly.sha256, edition: p.header.source ?? p.listing.edition, maintainer: p.header.maintainer, retrievedAt: p.retrievedAt,
}));
manifestFiles.sort((a, b) => (a.arrangementId as string).localeCompare(b.arrangementId as string));
writeJson('content/licensing-manifest.json', {
  schemaVersion: 1, contentDate: retrieved,
  policy: [
    'Only public-domain works and files lawfully published under Creative Commons licences are bundled. Each file below records where it came from and under which licence.',
    'No copyrighted melody, MIDI, sheet music, lyric or artwork is bundled. Copyrighted catalogue entries have no entry in this manifest.',
    'Files are bundled byte-for-byte as retrieved; the SHA-256 of each file is recorded and re-checked by tools/content/verify.test.ts.',
    'Nothing here was scraped from an unauthorised site. User-imported files are never part of this manifest.',
  ],
  files: manifestFiles, derivationSources: sources,
});
writeJson('content/scores.json', scores);

credits.sort();
writeFileSync(join(root, 'content/CREDITS.md'), `# Content credits

Generated by \`tools/content/build.ts\` from \`content/licensing-manifest.json\`. Do not edit by hand.

## Files that require attribution (Creative Commons)

${(manifestFiles.filter(f => (f.license as { attributionRequired: boolean }).attributionRequired) as { attribution: string; license: { spdx: string } }[])
    .map(f => `- ${f.attribution} (${f.license.spdx})`).join('\n')}

## Public-domain files (attribution not required, given as courtesy)

${(manifestFiles.filter(f => f.kind === 'full-score' && !(f.license as { attributionRequired: boolean }).attributionRequired) as { attribution: string }[])
    .map(f => `- ${f.attribution}`).join('\n')}

## KeyFlow simplified arrangements of public-domain works

${(manifestFiles.filter(f => f.kind === 'simplified') as { attribution: string; arrangementId: string }[])
    .map(f => `- \`${f.arrangementId}\`: ${f.attribution}`).join('\n')}
`);
console.log(JSON.stringify({ songs: finalSongs.length, arrangements: allArrangements.length, playableSongs: finalSongs.filter(s => (s.arrangements as unknown[]).length).length }));

const cell = (text: unknown) => String(text ?? '').replace(/\|/g, '\\|');
const hand = { right_hand: 'RH', left_hand: 'LH', both_hands: 'Both' } as Record<string, string>;
const tables: string[] = ['# Catalogue tables', '',
  'Generated by `tools/content/build.ts`. Do not edit by hand. Level 1 is easiest, 6 is performance. `Hands` says how the file marks the hands: explicit (named in the file), inferred (upper/lower staff confirmed by register) or unknown.', '',
  '## Playable arrangements', '',
  '| Song | Composer | Arrangement | Level | Mode | Hands | Bars | Tempo | Source |', '|---|---|---|---|---|---|---|---|---|'];
for (const s of finalSongs.filter(x => (x.arrangements as unknown[]).length)) {
  for (const a of s.arrangements as Record<string, any>[]) {
    tables.push(`| ${cell(s.title)} | ${cell(s.composer)} | \`${a.id}\` | ${a.level} | ${hand[a.handMode]} | ${a.handsStatus} | ${a.measureCount} | ${a.tempo} | ${a.rightsStatus === 'original' ? 'KeyFlow (from PD)' : a.license === 'LicenseRef-Public-Domain' ? 'Mutopia, PD' : `Mutopia, ${a.license}`} |`);
  }
}
tables.push('', '## Catalogue-only entries (no bundled notes)', '',
  'Copyrighted works and public-domain compositions without a sourced edition. They are discoverable and can be matched to a user-imported file through their search hints.', '');
for (const c of taxonomy.categories) {
  const list = finalSongs.filter(s => s.category === c.id && !(s.arrangements as unknown[]).length);
  if (!list.length) continue;
  tables.push(`### ${c.label} (${list.length})`, '');
  for (const s of list) {
    const by = [s.artist, s.composer].filter(Boolean).join(' / ');
    const from = [s.movie, s.album].filter(Boolean).join(', ');
    const sections = (s.bollywoodSections as string[] | undefined)?.length ? ` [${(s.bollywoodSections as string[]).join(', ')}]` : '';
    const status = (s.copyright as { status: string }).status;
    tables.push(`- ${s.title}${by ? ` — ${by}` : ''}${from ? ` (${from})` : ''}${sections}${status === 'copyrighted' ? '' : ` — _${status.replace(/_/g, ' ')}_`}`);
  }
  tables.push('');
}
writeFileSync(join(root, 'content/CATALOGUE_TABLES.md'), `${tables.join('\n')}\n`);
