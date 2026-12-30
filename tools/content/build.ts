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
import { loadLock, parseFile, readJson, root, sha256, writeJson, type LockPiece, type OslPiece, type Recipe } from './lib/derive';
import { PD_SELF, performances } from './lib/commonsMidi';
import { matchesMelody, melodies, publishers } from './lib/midiMelodies';
import { hashes, verifyExpected } from './midi/download';
import type { Transcription } from './transcribe';

interface Taxonomy {
  categories: { id: string; label: string; description: string }[];
  collections: { id: string; label: string; description?: string; legacy?: boolean; replacedBy?: string[]; derived?: { rule: string; minLevel: number } }[];
  bollywoodSections: { id: string; label: string }[];
  levels: { level: number; difficulty: string; label: string; meaning: string }[];
}
interface PdSeed {
  composers: Record<string, { name: string; years: string; era: string }>;
  songs: { id: string; title: string; composer: string; opus?: string; year?: number; category: string; genres: string[]; collections: string[]; bollywood?: string[]; searchHints?: string[]; note?: string }[];
}
interface OnlySeed {
  defaults: Record<string, { genres: string[]; collections: string[]; rights: string }>;
  songs: { id: string; category: string; title: string; artist?: string; composer?: string; movie?: string; album?: string; year?: number;
    bollywood?: string[]; hints?: string[]; note?: string; opus?: string; genres?: string[]; collections?: string[]; collectionsOverride?: string[]; rights?: string }[];
}
interface OverlayEntry {
  credits?: { role: string; name: string; version?: string }[];
  medium?: string[];
  set?: { album?: string; movie?: string; year?: number; yearKind?: string };
  appearsIn?: { title: string; medium: string; year?: number; note?: string }[];
  addHints?: string[]; removeHints?: string[]; avoidMatching?: string[];
  addCollections?: string[]; removeCollections?: string[];
  sources?: { label: string; url?: string; supports: string; use: string }[];
}
interface DerivedOutput {
  id: string; songId: string; file: string; bytes: number; sha256: string; sourceMutopiaId: number | null; sourceKind?: 'mutopia' | 'osl';
  sourceArrangementId?: string | null; sourceFile: string;
  sourceSha256: string; noteCounts: { right: number; left: number }; pickupBeats: number; fullMeasures: number; recipe: Recipe;
}
interface TranscriptionOutput {
  id: string; songId: string; file: string; bytes: number; sha256: string; source: string; sourceTempo: number | null; noteCount: number;
  bars: number; key: string; timeSignature: string; transcription: Transcription;
}
interface CommonsSource {
  songId: string; commonsTitle: string; descriptionUrl: string; fileUrl: string; licence: { name: string; url: string; template: string };
  author: string; authorUrl: string; uploader: string; uploadedAt: string; pageRevisionId: number; pageRevisionAt: string; retrievedAt: string;
  file: string; bytes: number; sha256: string; sha1: string; lilypondFile: string; lilypondBytes: number; lilypondSha256: string;
}
interface ScanItem {
  arrangementId: string; songId: string; title: string; file: string; bytes: number; sha256: string; transcriber: string; retrievedAt: string;
  scan: { kind: string; recordUrl: string; pdfUrl: string; file: string; bytes: number; sha256: string; sha1: string; sha1Source: string; licenceName: string;
    licenceUrl: string; printEdition: string; digitisedFrom: string; musicPage: string };
  review: { file: string; bytes: number; sha256: string; status: string };
  expected: { noteEvents: number; playedBars: number; totalQuarterBeats: number; timeSignature: string; keySignature: string; pickupBeats: number };
  sourceTempo: number | null; tempoNote: string; editorialNotes: string[]; printCredit: string; publicDomainBasis: string; clearanceNote: string; limits: string[];
}
interface NdlRecord { url: string | null; file: string; bytes: number; sha256: string; note?: string; requestEcho?: Record<string, string> }
interface NdlFrame { canvas: number; imageId: string; itemContentFile: string; url: string; file: string; bytes: number; sha256: string; width: number; height: number; music: string }
interface NdlItem {
  arrangementId: string; songId: string; title: string; file: string; reviewedFileName: string; bytes: number; sha256: string; transcriber: string; retrievedAt: string;
  printCredit: string; publicDomainBasis: string; clearanceNote: string; reuseTerms: { url: string; statement: string; creditRequest: string }; limits: string[];
  ndl: {
    pid: string; itemUrl: string; doi: string; bibliographicUrl: string; bibliographicId: string; callNumber: string; printEdition: string;
    rights: { itemRightsCode: string; itemPermissionType: string; manifestAccessRestrictions: string; oaiRights: string; manifestAttribution: string };
    records: { manifest: NdlRecord; item: NdlRecord; oai: NdlRecord }; frames: NdlFrame[];
  };
  review: { file: string; bytes: number; sha256: string; status: string };
  expected: Record<string, unknown>; sourceTempo: number | null; tempoNote: string; keyNote: string; editorialNotes: string[];
}

const taxonomy = readJson<Taxonomy>('content/sources/taxonomy.json');
const pd = readJson<PdSeed>('content/sources/songs.public-domain.json');
const only = readJson<OnlySeed>('content/sources/songs.catalogue-only.json');
const lock = loadLock();
const derived = readJson<{ outputs: DerivedOutput[] }>('content/sources/derivations-lock.json').outputs;
const transcribed = readJson<{ outputs: TranscriptionOutput[] }>('content/sources/transcriptions-lock.json').outputs;
const commons = readJson<{ files: Record<string, CommonsSource> }>('content/sources/commons-lock.json').files;
const scans = readJson<{ items: ScanItem[] }>('content/sources/scan-transcriptions.json').items;
const ndlItems = readJson<{ items: NdlItem[] }>('content/sources/ndl-transcriptions.json').items;
const overlay = readJson<{ songs: Record<string, OverlayEntry> }>('content/sources/metadata-overlay.json').songs;
const references = readJson<{ levels: Record<string, number> }>('content/sources/difficulty-references.json').levels;
const model = loadModel();

const read = (file: string) => new Uint8Array(readFileSync(join(root, file)));
const uniq = <T>(list: T[]) => [...new Set(list)];

const LICENSES = {
  publicdomain: { spdx: 'LicenseRef-Public-Domain', name: 'Public Domain', url: 'https://www.mutopiaproject.org/legal.html', attributionRequired: false, shareAlike: false },
  cc0: { spdx: 'CC0-1.0', name: 'CC0 1.0 Universal Public Domain Dedication', url: 'https://creativecommons.org/publicdomain/zero/1.0/', attributionRequired: false, shareAlike: false },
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
const composerRecord = (id: string) => {
  const c = pd.composers[songById.get(id)!.composer];
  return { name: c.name, years: c.years, diedYear: deathYear(c.years) ?? null, ...(/^Traditional\b/.test(c.name) ? { traditional: true } : {}) };
};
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
    composer: composerRecord(piece.songId),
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

// The recording and the score it was played from are distinct editions.
for (const pin of performances) {
  const { arrangementId: id, songId, title, file, source } = pin;
  const score = Object.values(lock).find(p => p.infoUrl === source.scoreUrl && p.songId === songId);
  if (!score || licenseOf(score).spdx !== LICENSES.publicdomain.spdx || source.licenceTemplate !== 'PD-self'
    || source.uploader !== source.author || source.kind !== 'commons-midi') throw new Error(`${id}: unreviewed performance or backing score`);
  const probe = describe(file, 0);
  const { d, bytes, record } = arrangementCommon(songId, id, title, file, 0, levelFromMetrics(probe.metrics, probe.handMode), 'computed');
  verifyExpected(bytes, hashes(bytes), pin);
  const license = { ...LICENSES.publicdomain, url: PD_SELF };
  const attribution = `${composerName(songId)}, “${songById.get(songId)!.title}”. Live piano performance by ${source.author} without a metronome, from Mutopia ${score.mutopiaId} (${score.header.maintainer}). Wikimedia Commons, PD-self. Original MIDI; notation is estimated.`;
  const scoreFile = { path: file, mediaType: 'audio/midi', bytes: bytes.length, sha256: pin.sha256 };
  addArrangement(songId, {
    ...record, kind: 'full-score', rightsStatus: 'public_domain', license: license.spdx, contentUri: file, scoreFile,
    scope: 'Live performance without a metronome. Follow the played timing; the bar grid is estimated and the hands are not separated.',
    handAssignment: d.assignment, trackHands: d.trackHands, metrics: metricsFor(d.metrics), attribution, derivedFrom: null,
  }, {
    arrangementId: id, songId, file, mediaType: scoreFile.mediaType, bytes: bytes.length, sha256: pin.sha256,
    kind: 'full-score', rightsStatus: 'public_domain', license, attribution, restrictions: [], composer: composerRecord(songId),
    source: { ...source, fileSha1: pin.sha1 }, derivation: null,
    verification: {
      status: 'verified',
      checks: ['Performer is the uploader; Commons page revision declares PD-self and identifies the public-domain score',
        'Original SMF size, publisher SHA-1 and SHA-256 match the lock', 'File parses with the KeyFlow music parser (src/music)'],
      parserWarnings: d.song.metadata.warnings ?? [],
    },
  }, bytes);
}

for (const pin of melodies) {
  const { arrangementId: id, songId, file, source, attribution, scope } = pin;
  const tagore = source.kind === 'tagore-swaralipi';
  const license = tagore ? {
    spdx: 'CC-BY-4.0', name: 'Creative Commons Attribution 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', attributionRequired: true, shareAlike: false,
  } : LICENSES.cc0;
  const rightsStatus = tagore ? 'licensed' : 'public_domain';
  const title = tagore ? 'Tagore melody (not the film version)' : 'Piano guide (machine-composed)';
  const probe = describe(file, 0);
  const { d, bytes, record } = arrangementCommon(songId, id, title, file, 0, levelFromMetrics(probe.metrics, probe.handMode), 'computed');
  if (!matchesMelody(pin, d.song) || d.handMode !== 'right_hand') throw new Error(`${id}: practice MIDI differs from the reviewed melody`);
  const scoreFile = { path: file, mediaType: 'audio/midi', bytes: bytes.length, sha256: pin.sha256 };
  const kind = 'midi-melody';
  addArrangement(songId, {
    ...record, kind, rightsStatus, license: license.spdx, contentUri: file, scoreFile, scope,
    handAssignment: d.assignment, trackHands: d.trackHands, metrics: metricsFor(d.metrics), attribution,
    derivedFrom: { sourceUrl: source.fileUrl, sha256: source.sha256, track: source.track },
  }, {
    arrangementId: id, songId, file, mediaType: scoreFile.mediaType, bytes: bytes.length, sha256: pin.sha256,
    kind, rightsStatus, license, attribution, composer: composerRecord(songId), source,
    restrictions: tagore ? ['Credit the corpus, link CC BY 4.0 and identify changes when sharing.'] : [],
    derivation: { method: pin.changes, script: 'tools/content/midi/prepare_melodies.py' },
    verification: {
      status: 'verified', checks: ['Pinned music data terms and edition metadata reviewed separately from software',
        'Original and practice MIDI hashes match the lock', 'All melody pitches, channels, velocities, releases, ticks and tempo agree'],
      parserWarnings: d.song.metadata.warnings ?? [],
    },
  }, bytes);
}

// Open Score Library easy-piano arrangements (written by the library itself, released under CC0 1.0), bundled byte for byte.
const oslLock = readJson<{ pieces: Record<string, OslPiece> }>('content/sources/osl-lock.json').pieces;
const oslPicks = readJson<{ picks: { arrangementId: string; title: string }[] }>('content/sources/osl-picks.json').picks;
const OSL_CHECKS = ['Page and MusicXML header both state CC0 1.0 and name Open Score Library as the arranger',
  'File names no third-party source (no <source> element, no musescore.com reference)', 'File parses with the KeyFlow music parser (src/music)',
  'Melody and bass compared with the public-domain tune (known note sequences)', 'SHA-256 recorded at retrieval equals the bundled bytes'];
for (const piece of Object.values(oslLock)) {
  const song = songById.get(piece.songId);
  if (!song) throw new Error(`No song metadata for ${piece.songId}`);
  if (!/CC0 1\.0/.test(piece.headerRights) || !/^CC0/.test(piece.pageLicense) || piece.arranger !== 'Open Score Library') throw new Error(`${piece.arrangementId}: not an Open Score Library CC0 arrangement`);
  const title = oslPicks.find(p => p.arrangementId === piece.arrangementId)?.title;
  if (!title) throw new Error(`${piece.arrangementId}: missing title in osl-picks.json`);
  const probe = describe(piece.file, parseFile(piece.file).pickupBeats ?? 0);
  const pickup = probe.song.pickupBeats ?? 0;
  const level = levelFromMetrics(probe.metrics, probe.handMode);
  const { d, bytes, record } = arrangementCommon(piece.songId, piece.arrangementId, title, piece.file, pickup, level, 'computed');
  const attribution = `“${song.title}” (${composerName(piece.songId)}${pd.composers[song.composer].years ? `, ${pd.composers[song.composer].years}` : ''}, public domain). `
    + 'Easy-piano arrangement by Open Score Library (musicnotesdir.com), released under CC0 1.0; credit is not required and is given as a courtesy.';
  const license = { spdx: LICENSES.cc0.spdx, name: LICENSES.cc0.name, url: LICENSES.cc0.url, attributionRequired: false, shareAlike: false };
  addArrangement(piece.songId, {
    ...record, kind: 'full-score', rightsStatus: 'public_domain', license: license.spdx,
    contentUri: piece.file, scoreFile: { path: piece.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes) },
    handAssignment: d.assignment, trackHands: d.trackHands, metrics: metricsFor(d.metrics),
    attribution, derivedFrom: null,
  }, {
    arrangementId: piece.arrangementId, songId: piece.songId, file: piece.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes),
    kind: 'full-score', rightsStatus: 'public_domain', license, attribution,
    restrictions: ['The arrangement is the library operator\'s own work and is dedicated to the public domain by the operator on the piece page and in the file header; the operator is not individually named.',
      'Never describe as a published or authentic piano edition; it is a simplified easy-piano arrangement.'],
    composer: composerRecord(piece.songId),
    source: {
      kind: 'open-score-library', repository: 'https://musicnotesdir.com', pageUrl: piece.pageUrl, fileUrl: piece.fileUrl, revision: piece.revision,
      arranger: piece.arranger, maintainer: piece.arranger, composerCredit: piece.composerCredit, pageLicense: piece.pageLicense,
      pageSource: piece.pageSource, headerRights: piece.headerRights, licenseUrl: piece.licenseUrl,
      edition: `Open Score Library easy-piano arrangement, file revision ${piece.revision}`, retrievedAt: piece.retrievedAt,
    },
    derivation: null,
    verification: { status: 'verified', checks: OSL_CHECKS, parserWarnings: d.song.metadata.warnings ?? [] },
  }, bytes);
  credits.push(`- ${attribution} (${license.spdx})`);
}

// Noctave piano editions (noctavepiano.com), bundled byte for byte as the publisher's MXL. Each keeps its own licence (CC0 or CC BY 4.0);
// the page and the file's rights field both state it, and the titles say how much of the piece the file covers.
interface NoctavePiece {
  arrangementId: string; songId: string; slug: string; pageUrl: string; fileUrl: string; retrievedAt: string; lastModified: string | null; file: string; bytes: number; sha256: string;
  rootFile: string; rootBytes: number; rootSha256: string; workTitle: string | null; composerCredit: string | null; arranger: string; encodingSoftware: string | null;
  encodingDate: string | null; headerRights: string; headerRightsNote: string | null; license: 'CC0-1.0' | 'CC-BY-4.0'; licenseUrl: string; credit: string | null;
  pageLicense: string | null; pageSource: string; pageChanges: string; editionNotes: string; measures: number; staves: number; tempo: number;
}
interface NoctavePick { arrangementId: string; title: string; scope: string; license: string; credit?: string; upstream: Record<string, unknown> | null }
const noctaveSeed = readJson<{ legalNoticeUrl: string; picks: NoctavePick[] }>('content/sources/noctave-picks.json');
const noctaveLockFile = readJson<{ pieces: Record<string, NoctavePiece>; legalNotice: { url: string; lastUpdated: string; statement: string; reservation: string; checkedAt: string } }>('content/sources/noctave-lock.json');
const noctaveLock = noctaveLockFile.pieces;
const NOCTAVE_LICENSES = {
  'CC0-1.0': { ...LICENSES.cc0, rightsStatus: 'public_domain' as const },
  'CC-BY-4.0': { spdx: 'CC-BY-4.0', name: 'Creative Commons Attribution 4.0 International', url: 'https://creativecommons.org/licenses/by/4.0/', attributionRequired: true, shareAlike: false, rightsStatus: 'licensed' as const },
};
const NOCTAVE_CHECKS = ['English piece page and the MXL rights field state the same licence (and, for CC BY, the same credit), and the page says the edition was arranged for Noctave',
  'Noctave legal notice keeps catalogue score files under their own free licence, separate from the protected app, art and site text (only the MXL is bundled)',
  'MXL names Noctave as arranger; bar count, staves and tempo match the pick', 'File parses with the KeyFlow music parser (src/music) with no meter mismatch and no grace notes',
  'SHA-256 recorded at retrieval equals the bundled bytes'];
for (const pick of noctaveSeed.picks) {
  const piece = noctaveLock[pick.arrangementId];
  if (!piece) throw new Error(`${pick.arrangementId}: not in noctave-lock.json (run tools/content/fetch-noctave.mjs)`);
  const song = songById.get(piece.songId);
  if (!song) throw new Error(`No song metadata for ${piece.songId}`);
  const license = NOCTAVE_LICENSES[piece.license];
  if (!license || license.spdx !== pick.license || piece.licenseUrl !== license.url || piece.arranger !== 'Noctave') throw new Error(`${piece.arrangementId}: licence or arranger differs from the pick`);
  if (license.attributionRequired && (!piece.credit || piece.credit !== pick.credit || !piece.headerRights.includes(`Attribution: ${piece.credit}.`))) throw new Error(`${piece.arrangementId}: credit differs from the file`);
  const probe = describe(piece.file, parseFile(piece.file).pickupBeats ?? 0);
  const pickup = probe.song.pickupBeats ?? 0;
  const level = levelFromMetrics(probe.metrics, probe.handMode);
  const { d, bytes, record } = arrangementCommon(piece.songId, piece.arrangementId, pick.title, piece.file, pickup, level, 'computed');
  if (sha256(bytes) !== piece.sha256 || bytes.length !== piece.bytes) throw new Error(`${piece.arrangementId}: bundled file differs from the lock`);
  const years = pd.composers[song.composer].years;
  const attribution = license.attributionRequired
    ? `“${song.title}” (${composerName(piece.songId)}${years ? `, ${years}` : ''}, public domain). Credit: ${piece.credit}. Noctave edition: ${piece.pageUrl}. Licence: ${license.url}. The MXL file is unmodified.`
    : `“${song.title}” (${composerName(piece.songId)}${years ? `, ${years}` : ''}, public domain). Noctave edition (${piece.pageUrl}), released by Noctave under CC0 1.0; credit is not required and is given as a courtesy.`;
  addArrangement(piece.songId, {
    ...record, kind: 'full-score', rightsStatus: license.rightsStatus, license: license.spdx,
    contentUri: piece.file, scoreFile: { path: piece.file, mediaType: 'application/vnd.recordare.musicxml', bytes: bytes.length, sha256: sha256(bytes) },
    handAssignment: d.assignment, trackHands: d.trackHands, metrics: metricsFor(d.metrics),
    attribution, derivedFrom: null, scope: pick.scope,
  }, {
    arrangementId: piece.arrangementId, songId: piece.songId, file: piece.file, mediaType: 'application/vnd.recordare.musicxml', bytes: bytes.length, sha256: sha256(bytes),
    kind: 'full-score', rightsStatus: license.rightsStatus,
    license: { spdx: license.spdx, name: license.name, url: license.url, attributionRequired: license.attributionRequired, shareAlike: license.shareAlike },
    attribution,
    restrictions: [
      ...(license.attributionRequired ? [`Attribution required: show “${piece.credit}”, a link to the Noctave edition and a link to the licence wherever the file or an adaptation of it is shared.`] : []),
      `Never describe as an original or complete edition of the piece; it is Noctave's piano arrangement. ${pick.scope}`,
      'Only the MXL score file is licensed for reuse; Noctave\'s app, artwork, recordings and page text are not, and none of them is bundled.',
    ],
    composer: composerRecord(piece.songId),
    source: {
      kind: 'noctave', repository: 'https://noctavepiano.com', pageUrl: piece.pageUrl, fileUrl: piece.fileUrl, arranger: piece.arranger, maintainer: piece.arranger,
      publisher: 'Noctave (418 DevOps)', legalNoticeUrl: noctaveLockFile.legalNotice.url, legalNoticeUpdated: noctaveLockFile.legalNotice.lastUpdated,
      composerCredit: piece.composerCredit, workTitle: piece.workTitle, pageLicense: piece.pageLicense, pageSource: piece.pageSource, pageChanges: piece.pageChanges,
      headerRights: piece.headerRights, licenseUrl: piece.licenseUrl, credit: piece.credit, scope: pick.scope, upstream: pick.upstream,
      edition: `Noctave edition, ${piece.encodingSoftware ?? 'publisher file'}, encoded ${piece.encodingDate ?? 'undated'}`, rootFile: piece.rootFile, rootSha256: piece.rootSha256,
      lastModified: piece.lastModified, retrievedAt: piece.retrievedAt,
    },
    derivation: null,
    verification: { status: 'verified', checks: NOCTAVE_CHECKS, parserWarnings: d.song.metadata.warnings ?? [] },
  }, bytes);
  credits.push(`- ${attribution} (${license.spdx})`);
}

// KeyFlow's own simplified arrangements of public-domain works.
for (const out of derived) {
  const song = songById.get(out.songId)!;
  const fromOsl = out.sourceKind === 'osl';
  const source = fromOsl ? undefined : Object.values(lock).find(p => p.mutopiaId === out.sourceMutopiaId)!;
  const oslSource = fromOsl ? oslLock[out.sourceArrangementId!] : undefined;
  const license = source ? licenseOf(source) : undefined;
  if (source && license!.rightsStatus !== 'public_domain') throw new Error(`${out.id}: derived from a non-public-domain source`);
  if (oslSource && (!/CC0 1\.0/.test(oslSource.headerRights) || !/^CC0/.test(oslSource.pageLicense))) throw new Error(`${out.id}: derived from a source that is not CC0`);
  const { d, bytes, record } = arrangementCommon(out.songId, out.id, out.recipe.title, out.file, out.pickupBeats, out.recipe.level, 'recipe');
  const name = composerName(out.songId);
  const attribution = oslSource
    ? `KeyFlow simplified arrangement of “${song.title}” (${name}, public domain), derived from the CC0 easy-piano arrangement by Open Score Library (musicnotesdir.com).`
    : `KeyFlow simplified arrangement of “${song.title}” (${name}, public domain), derived from the public-domain Mutopia Project file ${source!.mutopiaId} typeset by ${source!.header.maintainer}.`;
  addArrangement(out.songId, {
    ...record, kind: 'simplified', rightsStatus: 'original', license: null,
    contentUri: out.file, scoreFile: { path: out.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes) },
    handAssignment: d.assignment, trackHands: d.trackHands, metrics: metricsFor(d.metrics),
    attribution, derivedFrom: oslSource
      ? { arrangementId: oslSource.arrangementId, sourceFile: out.sourceFile, sourceSha256: out.sourceSha256, recipeId: out.recipe.id }
      : { mutopiaPieceId: source!.mutopiaId, sourceFile: out.sourceFile, sourceSha256: out.sourceSha256, recipeId: out.recipe.id },
  }, {
    arrangementId: out.id, songId: out.songId, file: out.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes),
    kind: 'simplified', rightsStatus: 'original',
    license: { spdx: null, name: 'KeyFlow original arrangement of a public-domain work', url: null, attributionRequired: false, shareAlike: false,
      note: oslSource
        ? 'The underlying composition is public domain and the source arrangement is CC0 1.0. The licence of KeyFlow-authored arrangements is for the repository owner to choose; none has been applied.'
        : 'The underlying composition and the source file are public domain. The licence of KeyFlow-authored arrangements is for the repository owner to choose; CC0-1.0 is suggested.' },
    attribution, restrictions: ['Never describe as a published or authentic edition; it is a mechanical simplification of a public-domain source.'],
    composer: composerRecord(out.songId),
    source: null,
    derivation: {
      method: 'tools/content/derive.ts (mechanical: skyline / lowest / bass-per-bar rules, no hand-typed notes)',
      recipeId: out.recipe.id, recipeFile: 'content/sources/derivations.json',
      from: oslSource
        ? { kind: 'open-score-library', arrangementId: oslSource.arrangementId, pageUrl: oslSource.pageUrl, file: out.sourceFile, sha256: out.sourceSha256,
          license: LICENSES.cc0.spdx, retrievedAt: oslSource.retrievedAt }
        : { kind: 'mutopia-project', pieceId: source!.mutopiaId, pieceInfoUrl: source!.infoUrl, file: out.sourceFile, sha256: out.sourceSha256,
          license: license!.spdx, retrievedAt: source!.retrievedAt },
      note: out.recipe.note ?? null,
    },
    verification: {
      status: 'verified',
      checks: [oslSource ? 'Source file is a CC0 Open Score Library arrangement (page and header agree)' : 'Source file is public domain (listing and header agree)',
        'Derived notes round-trip through the KeyFlow music parser exactly', 'No quantisation error when snapping to the 1/24-beat grid'],
      parserWarnings: d.song.metadata.warnings ?? [],
    },
  }, bytes);
}

// KeyFlow conversions of CC0 sources that ship their own notation source (Wikimedia Commons + LilyPond).
for (const out of transcribed) {
  const source = commons[out.source];
  if (!source) throw new Error(`${out.id}: no locked Commons source ${out.source}`);
  if (source.licence.name !== 'CC0') throw new Error(`${out.id}: Commons source is not CC0`);
  const t = out.transcription;
  const song = songById.get(out.songId)!;
  const { d, bytes, record } = arrangementCommon(out.songId, out.id, t.title, out.file, 0, t.level, 'computed');
  if (record.computedLevel !== t.level) throw new Error(`${out.id}: curated level ${t.level} differs from the computed level ${record.computedLevel}`);
  const attribution = `“${song.title}”, traditional French-Canadian folk song. Melody engraved by ${source.author} on Wikimedia Commons (${source.uploadedAt.slice(0, 4)}), `
    + `released under ${LICENSES.cc0.name}. Converted to MusicXML note for note from the author's published LilyPond source by KeyFlow. `
    + 'This is not the 1929 Lucerne-in-Quebec arrangement.';
  const license = { spdx: LICENSES.cc0.spdx, name: LICENSES.cc0.name, url: LICENSES.cc0.url, attributionRequired: false, shareAlike: false };
  addArrangement(out.songId, {
    ...record, kind: 'transcription', rightsStatus: 'public_domain', license: license.spdx,
    contentUri: out.file, scoreFile: { path: out.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes) },
    handAssignment: d.assignment, trackHands: d.trackHands, metrics: metricsFor(d.metrics),
    attribution, derivedFrom: { commonsFile: source.commonsTitle, sourceFile: source.lilypondFile, sourceSha256: source.lilypondSha256, pageRevisionId: source.pageRevisionId },
    sourceTempo: out.sourceTempo,
  }, {
    arrangementId: out.id, songId: out.songId, file: out.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes),
    kind: 'transcription', rightsStatus: 'public_domain', license,
    attribution,
    restrictions: ['Attribution to the engraver is given as a courtesy; CC0 does not require it.',
      'Never describe as the 1929 Lucerne-in-Quebec arrangement or as any published piano edition; it is a single-line melody.'],
    composer: composerRecord(out.songId),
    source: {
      kind: 'wikimedia-commons', commonsTitle: source.commonsTitle, descriptionUrl: source.descriptionUrl, fileUrl: source.fileUrl,
      author: source.author, authorUrl: source.authorUrl, uploader: source.uploader, uploadedAt: source.uploadedAt,
      pageRevisionId: source.pageRevisionId, pageRevisionAt: source.pageRevisionAt, licenceTemplate: source.licence.template,
      fileSha256: source.sha256, fileSha1: source.sha1, lilypondFile: source.lilypondFile, lilypondSha256: source.lilypondSha256,
      edition: 'Single-staff melody engraved with LilyPond 2.22.1 (author: Nachtbold, 2023)', retrievedAt: source.retrievedAt,
    },
    derivation: {
      method: 'tools/content/transcribe.ts (mechanical conversion of the author\'s LilyPond source; no hand-typed notes)',
      transcriptionId: out.id, seedFile: 'content/sources/transcriptions.json',
      from: { kind: 'wikimedia-commons', file: source.lilypondFile, sha256: source.lilypondSha256, license: license.spdx, retrievedAt: source.retrievedAt },
      practiceTempo: t.tempo, sourceTempo: out.sourceTempo, note: t.note ?? null,
    },
    verification: {
      status: 'verified',
      checks: ['Commons file page states CC0 (licence template self|cc-zero) and "own work" by the uploader at retrieval',
        'Downloaded PDF matches the SHA-1 reported by Commons', 'Rendered engraving agrees with the converted notes (visual check, octaves included)',
        'Converted notes round-trip through the KeyFlow music parser exactly', 'Every bar sums to the time signature'],
      parserWarnings: d.song.metadata.warnings ?? [],
    },
  }, bytes);
  credits.push(`- ${attribution}`);
}

// Reviewed KeyFlow transcriptions of public-domain printed scores (Internet Archive scans). Ingested byte for byte.
for (const item of scans) {
  if (!songById.has(item.songId)) throw new Error(`${item.arrangementId}: no song metadata for ${item.songId}`);
  const onDisk = read(item.file);
  if (sha256(onDisk) !== item.sha256 || onDisk.length !== item.bytes) throw new Error(`${item.arrangementId}: transcription file differs from the recorded hash`);
  if (item.scan.licenceUrl !== 'https://creativecommons.org/publicdomain/mark/1.0/') throw new Error(`${item.arrangementId}: scan is not marked Public Domain Mark 1.0`);
  if (!item.clearanceNote) throw new Error(`${item.arrangementId}: say how far the scan's public-domain status was established (clearanceNote)`);
  const probe = describe(item.file, parseFile(item.file).pickupBeats ?? 0);
  const pickup = probe.song.pickupBeats ?? 0;
  const level = levelFromMetrics(probe.metrics, probe.handMode);
  const { d, bytes, record } = arrangementCommon(item.songId, item.arrangementId, item.title, item.file, pickup, level, 'computed');
  const attribution = `${item.printCredit}. Reviewed KeyFlow transcription of the printed score, both staves. It is not a published edition and no licence has been applied to the transcription.`;
  addArrangement(item.songId, {
    ...record, kind: 'transcription', rightsStatus: 'original', license: null,
    contentUri: item.file, scoreFile: { path: item.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes) },
    handAssignment: d.assignment, trackHands: d.trackHands, metrics: metricsFor(d.metrics),
    attribution, derivedFrom: { scanUrl: item.scan.recordUrl, scanSha256: item.scan.sha256 }, sourceTempo: item.sourceTempo,
  }, {
    arrangementId: item.arrangementId, songId: item.songId, file: item.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes),
    kind: 'transcription', rightsStatus: 'original',
    license: { spdx: null, name: 'KeyFlow transcription of a public-domain print', url: null, attributionRequired: false, shareAlike: false,
      note: `${item.publicDomainBasis} That mark does not dedicate KeyFlow's editorial work; the licence of the transcription is for the repository owner to choose and none has been applied.` },
    attribution,
    restrictions: ['Never describe as a published edition or as the original engraving; it is a KeyFlow transcription (the editorial notes say what is not encoded).',
      ...item.limits, `Do not present the Public Domain Mark as a worldwide copyright clearance of the printed edition. ${item.clearanceNote}`,
      'Do not apply or imply a licence to the transcription on the owner\'s behalf.'],
    composer: composerRecord(item.songId),
    compositionStatus: { status: 'public_domain', basis: item.publicDomainBasis },
    source: {
      kind: 'internet-archive-scan', recordUrl: item.scan.recordUrl, fileUrl: item.scan.pdfUrl, scanLicenceName: item.scan.licenceName, scanLicenceUrl: item.scan.licenceUrl,
      scanClearanceNote: item.clearanceNote,
      scanSha256: item.scan.sha256, scanSha1: item.scan.sha1, printEdition: item.scan.printEdition, digitisedFrom: item.scan.digitisedFrom,
      edition: 'Reviewed KeyFlow transcription of the one-page print', retrievedAt: item.retrievedAt,
    },
    derivation: {
      method: 'Bar-by-bar transcription of the scan, reviewed against two independent machine readings; ingested byte for byte (not generated by tools/content)',
      transcriber: item.transcriber, from: { kind: 'internet-archive-scan', file: item.scan.file, sha256: item.scan.sha256, license: null },
      reviewNotes: { file: item.review.file, sha256: item.review.sha256, status: item.review.status },
      expected: item.expected, tempoNote: item.tempoNote, editorialNotes: item.editorialNotes,
    },
    verification: {
      status: 'verified',
      checks: ['Scan SHA-1 equals the value the Internet Archive reports for the file, and the Internet Archive record carries Public Domain Mark 1.0',
        'Transcription file hash equals the reviewed file; note events, played bars, total beats, time signature and pickup match the review',
        'File parses with the KeyFlow music parser (src/music) with both staves assigned to right and left hand', 'Reviewed bar by bar against the 300 dpi scan'],
      parserWarnings: d.song.metadata.warnings ?? [],
    },
  }, bytes);
  credits.push(`- ${attribution}`);
}

// Reviewed KeyFlow transcriptions of public-domain prints digitised by the National Diet Library of Japan (IIIF frames). Ingested byte for byte;
// every frame, record and review file is hash-checked here and again by the verifier.
for (const item of ndlItems) {
  if (!songById.has(item.songId)) throw new Error(`${item.arrangementId}: no song metadata for ${item.songId}`);
  const onDisk = read(item.file);
  if (sha256(onDisk) !== item.sha256 || onDisk.length !== item.bytes) throw new Error(`${item.arrangementId}: transcription file differs from the reviewed file`);
  for (const r of [...item.ndl.frames, ...Object.values(item.ndl.records), item.review]) {
    const b = read(r.file);
    if (sha256(b) !== r.sha256 || b.length !== r.bytes) throw new Error(`${item.arrangementId}: ${r.file} differs from its recorded hash`);
  }
  if (item.ndl.rights.itemRightsCode !== 'pdm' || item.ndl.rights.itemPermissionType !== 'internet') throw new Error(`${item.arrangementId}: the NDL item is not marked PDM for internet use`);
  if (!item.clearanceNote || !item.reuseTerms?.creditRequest) throw new Error(`${item.arrangementId}: record the clearance note and the NDL credit request`);
  const probe = describe(item.file, parseFile(item.file).pickupBeats ?? 0);
  const pickup = probe.song.pickupBeats ?? 0;
  const level = levelFromMetrics(probe.metrics, probe.handMode);
  const { d, bytes, record } = arrangementCommon(item.songId, item.arrangementId, item.title, item.file, pickup, level, 'computed');
  const frames = item.ndl.frames.map(f => ({ canvas: f.canvas, url: f.url, file: f.file, sha256: f.sha256 }));
  const attribution = `${item.printCredit}. Reviewed KeyFlow transcription of the printed song line as a right-hand melody (no koto part, no lyrics). It is not a published edition and no licence has been applied to the transcription.`;
  addArrangement(item.songId, {
    ...record, kind: 'transcription', rightsStatus: 'original', license: null,
    contentUri: item.file, scoreFile: { path: item.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes) },
    handAssignment: d.assignment, trackHands: d.trackHands, metrics: metricsFor(d.metrics),
    attribution, derivedFrom: { scanUrl: item.ndl.itemUrl, frames: frames.map(f => ({ url: f.url, sha256: f.sha256 })) }, sourceTempo: item.sourceTempo,
  }, {
    arrangementId: item.arrangementId, songId: item.songId, file: item.file, mediaType: 'application/vnd.recordare.musicxml+xml', bytes: bytes.length, sha256: sha256(bytes),
    kind: 'transcription', rightsStatus: 'original',
    license: { spdx: null, name: 'KeyFlow transcription of a public-domain print', url: null, attributionRequired: false, shareAlike: false,
      note: `${item.publicDomainBasis} That mark does not dedicate KeyFlow's editorial work; the licence of the transcription is for the repository owner to choose and none has been applied.` },
    attribution,
    restrictions: ['Never describe as a published edition or as the original engraving; it is a KeyFlow transcription of the printed song line only (the editorial notes say what is not encoded).',
      ...item.limits, `Do not present the PDM as a worldwide copyright clearance of the printed edition. ${item.clearanceNote}`,
      `${item.reuseTerms.creditRequest} wherever the transcription is shown or shared (NDL reuse terms: ${item.reuseTerms.url}).`,
      'Do not apply or imply a licence to the transcription on the owner\'s behalf.'],
    composer: composerRecord(item.songId),
    compositionStatus: { status: 'public_domain', basis: item.publicDomainBasis },
    source: {
      kind: 'ndl-scan', recordUrl: item.ndl.itemUrl, fileUrl: item.ndl.records.manifest.url, pid: item.ndl.pid, doi: item.ndl.doi,
      bibliographicUrl: item.ndl.bibliographicUrl, callNumber: item.ndl.callNumber, printEdition: item.ndl.printEdition,
      scanLicenceName: 'PDM (National Diet Library)', ndlRights: item.ndl.rights, reuseTermsUrl: item.reuseTerms.url, reuseTerms: item.reuseTerms.statement,
      scanClearanceNote: item.clearanceNote, frames, manifestSha256: item.ndl.records.manifest.sha256,
      reviewedFileName: item.reviewedFileName, edition: 'Reviewed KeyFlow melody transcription of the printed song line', retrievedAt: item.retrievedAt,
    },
    derivation: {
      method: 'Bar-by-bar transcription of the printed song staff from the NDL IIIF frames, pitches measured against the detected staff lines; ingested byte for byte (not generated by tools/content)',
      transcriber: item.transcriber, from: { kind: 'ndl-scan', file: null, sha256: null, frames, license: null },
      reviewNotes: { file: item.review.file, sha256: item.review.sha256, status: item.review.status },
      expected: item.expected, tempoNote: item.tempoNote, keyNote: item.keyNote, editorialNotes: item.editorialNotes,
    },
    verification: {
      status: 'verified',
      checks: ['Both IIIF frames, the IIIF manifest, the NDL item and OAI records and the review notes equal their recorded SHA-256 and size',
        'The NDL item is rights code pdm with internet permission, the frames carry no permission override, the manifest says PDM and the OAI record says PDM',
        'Transcription file hash equals the reviewed file; notes, bars, beats, meter, key and range match the review, and every note equals the reviewed bar table',
        'File parses with the KeyFlow music parser (src/music) as one right-hand track'],
      parserWarnings: d.song.metadata.warnings ?? [],
    },
  }, bytes);
  credits.push(`- ${attribution}`);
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
    bollywoodSections: s.category === 'bollywood' ? s.bollywood ?? [] : undefined,
    searchHints: uniq(s.searchHints ?? []), discoverable: true, artwork: null,
    copyright: { status: 'public_domain_composition', ...(s.note ? { note: s.note } : {}) },
  });
}
for (const s of only.songs) {
  const d = only.defaults[s.category];
  if (!d) throw new Error(`No defaults for category ${s.category}`);
  const status = s.rights === 'unverified' ? 'unverified' : d.rights;
  songs.push({
    id: s.id, title: s.title, composer: s.composer, artist: s.artist, movie: s.movie, album: s.album, opus: s.opus, year: s.year,
    category: s.category, genres: uniq([...d.genres, ...(s.genres ?? [])]), collections: s.collectionsOverride ?? uniq([...d.collections, ...(s.collections ?? [])]),
    bollywoodSections: s.category === 'bollywood' ? s.bollywood ?? [] : undefined,
    searchHints: uniq(s.hints ?? []), discoverable: true, artwork: null,
    copyright: { status, ...(s.note ? { note: s.note } : {}) },
  });
}

const categoryOrder = taxonomy.categories.map(c => c.id);

// Credits, aliases, collection memberships, screen-work associations and evidence (content/sources/metadata-overlay.json).
const ROLES = ['composer', 'lyricist', 'performer', 'arranger'];
const MEDIA = ['anime', 'game', 'film', 'tv'];
const joinNames = (list: string[]) => list.join(', ');
const bySong = new Map(songs.map(s => [s.id as string, s]));
for (const [id, o] of Object.entries(overlay)) {
  const s = bySong.get(id);
  if (!s) throw new Error(`Metadata overlay names an unknown song: ${id}`);
  if (o.credits) {
    for (const c of o.credits) if (!ROLES.includes(c.role) || !c.name) throw new Error(`${id}: invalid credit ${JSON.stringify(c)}`);
    const names = (role: string) => uniq(o.credits!.filter(c => c.role === role).map(c => c.name));
    s.credits = o.credits;
    if (names('composer').length) { s.composers = names('composer'); s.composer = joinNames(names('composer')); }
    if (names('lyricist').length) s.lyricists = names('lyricist');
    if (names('performer').length) { s.performers = names('performer'); s.artist = joinNames(names('performer')); }
  }
  Object.assign(s, o.set ?? {});
  if (o.appearsIn) s.appearsIn = o.appearsIn;
  if (o.medium) {
    if (o.medium.some(m => !MEDIA.includes(m))) throw new Error(`${id}: unknown medium in ${o.medium}`);
    s.medium = o.medium;
  }
  const remove = new Set(o.removeHints ?? []);
  s.searchHints = uniq([...(s.searchHints as string[]), ...(o.addHints ?? [])]).filter(h => !remove.has(h));
  if (o.avoidMatching) {
    if (o.avoidMatching.some(h => (s.searchHints as string[]).includes(h))) throw new Error(`${id}: a search hint is also listed in avoidMatching`);
    s.avoidMatching = o.avoidMatching;
  }
  if (o.sources) s.metadataSources = o.sources;
  s.collections = uniq([...(s.collections as string[]), ...(o.addCollections ?? [])]).filter(c => !(o.removeCollections ?? []).includes(c));
}
for (const s of songs) {
  const medium = (s.medium as string[] | undefined) ?? [];
  if (s.category === 'anime_game' && !medium.length) throw new Error(`${s.id}: anime and game entries need a medium (anime or game)`);
  const add: string[] = [];
  if (medium.includes('anime')) add.push('anime-japanese');
  if (medium.includes('game')) add.push('video-game-music');
  const collections = s.collections as string[];
  if (add.length || collections.includes('anime-japanese') || collections.includes('video-game-music')) add.push('anime-and-game-music');
  s.collections = uniq([...collections, ...add]);
  s.genres = uniq([...(s.genres as string[]), ...(medium.includes('anime') ? ['anime'] : []), ...(medium.includes('game') ? ['game'] : [])]);
}
songs.sort((a, b) => categoryOrder.indexOf(a.category as string) - categoryOrder.indexOf(b.category as string)
  || (a.title as string).localeCompare(b.title as string, 'en'));
const levelOrder = (a: Record<string, unknown>) => (a.level as number) * 10 + ({ right_hand: 0, left_hand: 1, both_hands: 2 }[a.handMode as string] ?? 3);
const collectionOrder = taxonomy.collections.map(c => c.id);
const advancedMin = taxonomy.collections.find(c => c.id === 'advanced-piano-pieces')?.derived?.minLevel ?? 5;
const finalSongs = songs.map((s): Record<string, unknown> => {
  const arrangements = (arrangementsBySong.get(s.id as string) ?? []).sort((a, b) => levelOrder(a) - levelOrder(b) || (a.id as string).localeCompare(b.id as string));
  if (!categoryIds.has(s.category as string)) throw new Error(`Unknown category on ${s.id}`);
  for (const c of s.collections as string[]) if (!collectionIds.has(c)) throw new Error(`Unknown collection ${c} on ${s.id}`);
  for (const x of (s.bollywoodSections as string[] | undefined) ?? []) if (!sectionIds.has(x)) throw new Error(`Unknown Bollywood section ${x} on ${s.id}`);
  const withAdvanced = arrangements.some(a => (a.level as number) >= advancedMin) ? [...(s.collections as string[]), 'advanced-piano-pieces'] : (s.collections as string[]);
  const collections = uniq(withAdvanced).sort((a, b) => collectionOrder.indexOf(a) - collectionOrder.indexOf(b));
  return { ...s, collections, contentStatus: arrangements.length ? 'available' : 'user_import_required', arrangements };
});
const ids = finalSongs.map(s => s.id as string);
if (new Set(ids).size !== ids.length) throw new Error('Duplicate song ids');
for (const id of arrangementsBySong.keys()) if (!ids.includes(id)) throw new Error(`Arrangement for unknown song ${id}`);

// Per-arrangement rights and provenance: licence name and URL on the catalogue record, the full record in the manifest.
type Loose = Record<string, any>;
const REPOSITORIES: Record<string, string> = {
  'mutopia-project': 'https://www.mutopiaproject.org', 'open-score-library': 'https://musicnotesdir.com',
  'wikimedia-commons': 'https://commons.wikimedia.org', 'internet-archive-scan': 'https://archive.org', 'noctave': 'https://noctavepiano.com',
  'ndl-scan': 'https://dl.ndl.go.jp',
  'commons-midi': 'https://commons.wikimedia.org',
  'tagore-swaralipi': `https://github.com/${publishers['tagore-swaralipi'].repo}`,
  'keynata-commons': `https://github.com/${publishers['keynata-commons'].repo}`,
};
// Every flag that depends on a condition says so (allowed_with_conditions) and the condition is listed beside it, so no consumer can read
// a Creative Commons file, or a library's Public Domain Mark, as unconditional permission. Only CC0 and public-domain files are plain "allowed".
const ATTRIBUTION_CONDITION = 'Give attribution: show the attribution text and a link to the licence wherever the file or an adaptation of it is shared';
const SHARE_ALIKE_CONDITION = 'Release adaptations under the same or a compatible licence';
const conditional = (basis: string, attributionRequired: boolean, shareAlike: boolean, conditions: string[], extra: Loose = {}) => ({
  basis, commercialUse: 'allowed_with_conditions', redistribution: 'allowed_with_conditions', modification: 'allowed_with_conditions',
  attributionRequired, shareAlike, ...extra, conditions,
});
const permissionsFor = (spdx: string | null, mark?: { name: string; clearanceNote: string; extra?: string[] }) => {
  if (spdx === 'CC0-1.0') return { basis: 'cc0', commercialUse: 'allowed', redistribution: 'allowed', modification: 'allowed', attributionRequired: false, shareAlike: false, conditions: [] as string[] };
  if (spdx === 'LicenseRef-Public-Domain') return { basis: 'public-domain', commercialUse: 'allowed', redistribution: 'allowed', modification: 'allowed', attributionRequired: false, shareAlike: false, conditions: [] };
  if (spdx === null && mark) return conditional('public-domain-mark', false, false, [
    `${mark.name} is the digitising library's statement about this printed copy; it is not a licence and not a worldwide copyright clearance`, mark.clearanceNote, ...(mark.extra ?? []),
  ], { clearance: 'not_independently_established' });
  if (/^CC-BY-SA-\d/.test(spdx ?? '')) return conditional('cc-by-sa', true, true, [ATTRIBUTION_CONDITION, SHARE_ALIKE_CONDITION]);
  if (/^CC-BY-\d/.test(spdx ?? '')) return conditional('cc-by', true, false, [ATTRIBUTION_CONDITION]);
  throw new Error(`No permission model for licence ${spdx}`);
};
const manifestById = new Map(manifestFiles.map(f => [f.arrangementId as string, f as Loose]));
for (const s of finalSongs as Loose[]) {
  for (const a of s.arrangements as Loose[]) {
    const f = manifestById.get(a.id)!;
    const cls = f.rightsStatus === 'original' ? 'original_keyflow' : f.rightsStatus === 'licensed' ? 'licensed' : 'public_domain';
    const src = f.source as Loose | null;
    const from = f.derivation?.from as Loose | undefined;
    const root0 = src ?? from ?? {};
    const kind = src?.kind ?? from?.kind;
    const sourceLicence = kind === 'internet-archive-scan'
      ? { spdx: null, mark: { name: src?.scanLicenceName ?? 'Public Domain Mark 1.0', clearanceNote: src?.scanClearanceNote } }
      : kind === 'ndl-scan'
        ? { spdx: null, mark: { name: src?.scanLicenceName, clearanceNote: src?.scanClearanceNote, extra: [`National Diet Library reuse terms (${src?.reuseTermsUrl}): ${src?.reuseTerms}`] } }
        : { spdx: (src ? f.license.spdx : from?.license) ?? null };
    const author = kind === 'mutopia-project' && src ? { name: src.maintainer, role: 'typesetter' }
      : kind === 'tagore-swaralipi' || kind === 'keynata-commons' ? { name: root0.author, role: 'source MIDI; right-hand edition by KeyFlow' }
      : kind === 'commons-midi' ? { name: root0.author, role: 'performer' }
      : kind === 'open-score-library' && src ? { name: 'Open Score Library', role: 'arranger' }
        : kind === 'noctave' && src ? { name: 'Noctave', role: 'arranger' }
        : kind === 'wikimedia-commons' && src ? { name: src.author, role: 'engraver of the melody' }
          : kind === 'internet-archive-scan' || kind === 'ndl-scan' ? { name: f.derivation.transcriber, role: 'transcriber' }
            : { name: 'KeyFlow', role: 'mechanical simplification by recipe' };
    const evidence: Loose[] = [];
    if (kind === 'mutopia-project') evidence.push({ type: 'listing', url: root0.pieceInfoUrl }, { type: 'file', url: root0.fileUrl ?? root0.midUrl, sha256: a.scoreFile.sha256 });
    else if (kind === 'tagore-swaralipi' || kind === 'keynata-commons') evidence.push(
      { type: 'source-file', url: root0.fileUrl, file: root0.file, sha256: root0.sha256 },
      { type: 'metadata', url: root0.metadataUrl, sha256: root0.metadataSha256 },
      { type: 'music-terms', url: root0.termsUrl, sha256: root0.termsSha256 });
    else if (kind === 'open-score-library') evidence.push({ type: 'page', url: root0.pageUrl, detail: root0.pageLicense }, { type: 'file-header', url: root0.fileUrl ?? undefined, detail: root0.headerRights, revision: root0.revision });
    else if (kind === 'noctave') {
      evidence.push({ type: 'page', url: root0.pageUrl, detail: root0.pageLicense }, { type: 'file-header', url: root0.fileUrl, detail: root0.headerRights, sha256: a.scoreFile.sha256 },
        { type: 'legal-notice', url: root0.legalNoticeUrl, detail: `Catalogue score files keep their own licence (notice last updated ${root0.legalNoticeUpdated})` });
      if (root0.upstream?.pieceInfoUrl) evidence.push({ type: 'upstream-source', url: root0.upstream.pieceInfoUrl, detail: `Mutopia Project ${root0.upstream.pieceId} by ${root0.upstream.maintainer}, ${root0.upstream.license}` });
    }
    else if (kind === 'wikimedia-commons' || kind === 'commons-midi') {
      evidence.push({ type: 'page', url: root0.descriptionUrl, revision: root0.pageRevisionId, detail: `licence template ${root0.licenceTemplate}` }, { type: 'file', url: root0.fileUrl, sha1: root0.fileSha1 });
      if (kind === 'commons-midi') evidence.push({ type: 'upstream-source', url: root0.scoreUrl, detail: 'Score used by the performer' });
    }
    else if (kind === 'internet-archive-scan') evidence.push({ type: 'record', url: root0.recordUrl, detail: root0.scanLicenceName }, { type: 'file', url: root0.fileUrl, sha1: root0.scanSha1, sha256: root0.scanSha256 }, { type: 'review-notes', file: f.derivation.reviewNotes.file, sha256: f.derivation.reviewNotes.sha256 });
    else if (kind === 'ndl-scan') evidence.push({ type: 'record', url: root0.recordUrl, detail: `NDL item rights ${root0.ndlRights.itemRightsCode}, permission ${root0.ndlRights.itemPermissionType}; OAI rights ${root0.ndlRights.oaiRights}` },
      { type: 'iiif-manifest', url: root0.fileUrl, sha256: root0.manifestSha256, detail: `Access Restrictions ${root0.ndlRights.manifestAccessRestrictions}` },
      ...(root0.frames as Loose[]).map(fr => ({ type: 'frame', url: fr.url, sha256: fr.sha256, detail: `IIIF canvas ${fr.canvas}` })),
      { type: 'reuse-terms', url: root0.reuseTermsUrl }, { type: 'review-notes', file: f.derivation.reviewNotes.file, sha256: f.derivation.reviewNotes.sha256 });
    if (from?.file && f.rightsStatus === 'original' && kind !== 'internet-archive-scan' && kind !== 'ndl-scan') evidence.push({ type: 'source-file', file: from.file, sha256: from.sha256 });
    const sourceNote = f.rightsStatus === 'original'
      ? { sourceKind: kind, sourceFile: from?.file ?? null, sourceSha256: from?.sha256 ?? null, sourcePermissions: permissionsFor(sourceLicence.spdx, (sourceLicence as Loose).mark) }
      : undefined;
    const permissions = f.rightsStatus === 'original'
      ? { basis: 'owner-decision', commercialUse: 'owner_decision', redistribution: 'owner_decision', modification: 'owner_decision', attributionRequired: false, shareAlike: false,
        conditions: ['No licence has been applied to this KeyFlow-authored file; granting permissions to others is for the repository owner to decide'] }
      : permissionsFor(f.license.spdx);
    f.provenance = {
      class: cls,
      originalWork: { title: s.title, composer: f.composer.name, composerYears: f.composer.years || null, year: s.year ?? null, copyrightStatus: s.copyright.status },
      arrangementAuthor: author,
      originUrl: root0.pageUrl ?? root0.pieceInfoUrl ?? root0.descriptionUrl ?? root0.recordUrl ?? null,
      fileUrl: root0.fileUrl ?? root0.midUrl ?? null,
      repository: kind ? REPOSITORIES[kind] ?? null : null,
      format: f.mediaType === 'audio/midi' ? 'MIDI' : 'MusicXML',
      licence: { spdx: f.license.spdx, name: f.license.name, url: f.license.url },
      attribution: f.attribution,
      permissions, ...(sourceNote ? { underlyingSource: sourceNote } : {}),
      verification: { status: f.verification.status, method: 'tools/content/verify.ts and review of the source page, header or scan', checkCount: f.verification.checks.length, bundledSha256: f.sha256 },
      evidence: evidence.filter(e => e.url || e.file),
      usageLimits: f.restrictions,
    };
    a.licenseName = f.license.name;
    a.licenseUrl = f.license.url;
    a.rightsClass = cls;
    a.sourceUrl = f.provenance.originUrl;
  }
}

const count = <T>(list: T[], key: (x: T) => string) => list.reduce<Record<string, number>>((acc, x) => {
  const k = key(x);
  acc[k] = (acc[k] ?? 0) + 1;
  return acc;
}, {});
const allArrangements = finalSongs.flatMap(s => s.arrangements as Record<string, unknown>[]);
const retrieved = [...Object.values(lock).map(p => p.retrievedAt), ...Object.values(commons).map(c => c.retrievedAt), ...performances.map(p => p.source.retrievedAt), ...melodies.map(p => p.source.retrievedAt), ...Object.values(oslLock).map(p => p.retrievedAt),
  ...Object.values(noctaveLock).map(p => p.retrievedAt), ...scans.map(s => s.retrievedAt), ...ndlItems.map(s => s.retrievedAt)].sort().at(-1);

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
const transcriptionSources = Object.values(commons).map(c => ({
  songId: c.songId, kind: 'wikimedia-commons', role: 'transcription-source (not offered for playback)', commonsTitle: c.commonsTitle,
  descriptionUrl: c.descriptionUrl, fileUrl: c.fileUrl, license: 'CC0-1.0', licenceTemplate: c.licence.template, author: c.author, authorUrl: c.authorUrl,
  uploadedAt: c.uploadedAt, pageRevisionId: c.pageRevisionId, file: c.file, bytes: c.bytes, sha256: c.sha256, sha1: c.sha1,
  lilypondFile: c.lilypondFile, lilypondBytes: c.lilypondBytes, lilypondSha256: c.lilypondSha256, retrievedAt: c.retrievedAt,
}));
const scanSources = scans.map(s => ({
  songId: s.songId, kind: 'internet-archive-scan', role: 'transcription-source (not offered for playback)', recordUrl: s.scan.recordUrl, fileUrl: s.scan.pdfUrl,
  licenceName: s.scan.licenceName, licenceUrl: s.scan.licenceUrl, printEdition: s.scan.printEdition, digitisedFrom: s.scan.digitisedFrom,
  file: s.scan.file, bytes: s.scan.bytes, sha256: s.scan.sha256, sha1: s.scan.sha1, sha1Source: s.scan.sha1Source,
  reviewNotes: { file: s.review.file, bytes: s.review.bytes, sha256: s.review.sha256 }, retrievedAt: s.retrievedAt,
}));
const ndlScanSources = ndlItems.map(s => ({
  songId: s.songId, kind: 'ndl-scan', role: 'transcription-source (not offered for playback)', recordUrl: s.ndl.itemUrl, pid: s.ndl.pid, doi: s.ndl.doi,
  bibliographicUrl: s.ndl.bibliographicUrl, callNumber: s.ndl.callNumber, printEdition: s.ndl.printEdition, rights: s.ndl.rights,
  reuseTerms: { url: s.reuseTerms.url, statement: s.reuseTerms.statement, creditRequest: s.reuseTerms.creditRequest },
  records: s.ndl.records, frames: s.ndl.frames,
  reviewNotes: { file: s.review.file, bytes: s.review.bytes, sha256: s.review.sha256 }, retrievedAt: s.retrievedAt,
}));
writeJson('content/licensing-manifest.json', {
  schemaVersion: 1, contentDate: retrieved,
  policy: [
    'Only public-domain works and files lawfully published under Creative Commons licences are bundled. Each file below records where it came from and under which licence.',
    'No copyrighted melody, MIDI, sheet music, lyric or artwork is bundled. Copyrighted catalogue entries have no entry in this manifest.',
    'The bundle preserves each reviewed edition byte-for-byte. MIDI melody extracts record both the original and practice hashes and the exact changes.',
    'Nothing here was scraped from an unauthorised site. User-imported files are never part of this manifest.',
  ],
  files: manifestFiles, derivationSources: sources, transcriptionSources, scanSources: [...scanSources, ...ndlScanSources],
  contentClasses: {
    description: 'Every bundled arrangement belongs to exactly one class, recorded on its provenance. User-imported files and research-only material are never part of this manifest.',
    public_domain: manifestFiles.filter(f => (f.provenance as Loose).class === 'public_domain').length,
    licensed: manifestFiles.filter(f => (f.provenance as Loose).class === 'licensed').length,
    original_keyflow: manifestFiles.filter(f => (f.provenance as Loose).class === 'original_keyflow').length,
    user_imported: 0,
    research_only: 0,
  },
});
writeJson('content/scores.json', scores);

credits.sort();
writeFileSync(join(root, 'content/CREDITS.md'), `# Content credits

Generated by \`tools/content/build.ts\` from \`content/licensing-manifest.json\`. Do not edit by hand.

## Files that require attribution (Creative Commons)

${(manifestFiles.filter(f => (f.license as { attributionRequired: boolean }).attributionRequired) as { attribution: string; license: { spdx: string } }[])
    .map(f => `- ${f.attribution} (${f.license.spdx})`).join('\n')}

## Public-domain files (attribution not required, given as courtesy)

${(manifestFiles.filter(f => (f.kind === 'full-score' || f.kind === 'midi-melody') && !(f.license as { attributionRequired: boolean }).attributionRequired) as { attribution: string }[])
    .map(f => `- ${f.attribution}`).join('\n')}

## KeyFlow simplified arrangements of public-domain works

${(manifestFiles.filter(f => f.kind === 'simplified') as { attribution: string; arrangementId: string }[])
    .map(f => `- \`${f.arrangementId}\`: ${f.attribution}`).join('\n')}

## Conversions of CC0 sources (courtesy credit)

${(manifestFiles.filter(f => f.kind === 'transcription' && (f.source as { kind: string }).kind === 'wikimedia-commons') as { attribution: string; arrangementId: string }[])
    .map(f => `- \`${f.arrangementId}\`: ${f.attribution}`).join('\n')}

## KeyFlow transcriptions of public-domain prints (no licence applied)

${(manifestFiles.filter(f => f.kind === 'transcription' && ['internet-archive-scan', 'ndl-scan'].includes((f.source as { kind: string }).kind)) as { attribution: string; arrangementId: string }[])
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
    const kind = manifestById.get(a.id)?.source?.kind;
    const source = a.rightsStatus === 'original' && a.kind === 'transcription'
      ? `KeyFlow transcription of a PD print (${kind === 'ndl-scan' ? 'National Diet Library scan' : 'Internet Archive scan'})`
      : a.rightsStatus === 'original' ? 'KeyFlow (from PD/CC0)' : a.kind === 'transcription' ? `Commons, ${a.license}`
        : kind === 'noctave' ? `Noctave, ${a.license}` : kind === 'open-score-library' ? `Open Score Library, ${a.license}`
          : kind === 'keynata-commons' ? 'Keynata Commons, CC0 (machine-composed guide)' : kind === 'tagore-swaralipi' ? 'Swaralipi Corpus, CC BY 4.0 (melody)'
            : kind === 'commons-midi' ? 'Commons, PD-self (live MIDI)' : a.license === 'LicenseRef-Public-Domain' ? 'Mutopia, PD' : `Mutopia, ${a.license}`;
    tables.push(`| ${cell(s.title)} | ${cell(s.composer)} | \`${a.id}\` | ${a.level} | ${hand[a.handMode]} | ${a.handsStatus} | ${a.measureCount} | ${a.tempo} | ${source} |`);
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
