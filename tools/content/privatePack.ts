import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { unzipSync, zlibSync } from 'fflate';
import { z } from 'zod';
import { difficultySchema, midiCategorySchema, type MidiCategory, type PrivateMidi } from '../../src/contracts/music';
import { pianoPart, privateCard } from '../../src/import/privateMidi';
import { provenanceOf, rightsDraft } from '../../src/import/provenance';
import { finalizeScore } from '../../src/import/review';
import { analyzeMidi } from '../../src/music';
import { MAX_BYTES } from '../../src/music/common';
import { catalogue, findCatalogueSong, fold } from '../../src/repertoire/catalogue';
import { fileableShelves } from '../../src/repertoire/filing';
import { shelfSongs } from '../../src/repertoire/shelves';
import { root, sha256 } from './lib/derive';

const manifest = z.object({
  songs: z.array(z.object({
    file: z.string(), title: z.string(), category: z.string(), level: difficultySchema, genres: z.array(z.string()),
  })),
});
type Listing = z.infer<typeof manifest>['songs'][number];
const rules = z.record(z.string(), z.object({
  title: z.string().trim().min(1).optional(), shelves: z.array(z.string()).optional(),
  primaryCategory: midiCategorySchema.optional(), categorySuggested: z.boolean().optional(),
  match: z.string().optional(), review: z.boolean().optional(),
}).strict());
type Rule = z.infer<typeof rules>[string];
const genres: Record<string, string[]> = {
  classical: ['classical'], anime: ['anime'], games: ['games'], movies: ['cinematic'], 'tv-shows': ['cinematic'],
  artists: ['pop'], 'world-music-mix': ['world'], 'christmas-carols': ['world'],
};
const membership = fileableShelves.map(s => ({ id: s.id, songs: new Set(shelfSongs(s).map(item => item.id)) }));
const midiName = (file: string) => /\.midi?$/i.test(file);

export function cleanTitle(file: string) {
  return file.replace(/(?:\.(?:midi?|rtx))+$/i, '').replace(/(?:\s*\(\d+\)|__\d+_)$/, '')
    .replace(/_/g, ' ').replace(/\s+/g, ' ').replace(/\s*-\s*/g, ' - ').trim();
}

function classify(title: string, listing?: Listing) {
  if (listing?.category === 'Yiruma') return ['romantic', 'emotional'];
  if (listing) return listing.genres.flatMap(id => Object.hasOwn(genres, id) ? genres[id] : []);
  const key = fold(title);
  const matches = catalogue.songs.filter(s => fold(s.title) === key);
  if (matches.length === 1) return membership.filter(s => s.songs.has(matches[0].id)).map(s => s.id);
  if (/\b(anime|naruto|death note|ghibli)\b/.test(key)) return ['anime'];
  if (/\b(zelda|majora|minecraft|kingdom hearts)\b/.test(key)) return ['games'];
  if (/\b(bollywood|hindi|dilwale|aashiqui)\b/.test(key)) return ['bollywood'];
  if (/\b(interstellar|titanic|movie theme)\b/.test(key)) return ['cinematic'];
  if (/\b(mozart|beethoven|chopin|bach|sonata|sonatina|pachelbel|salieri)\b/.test(key)) return ['classical'];
  if (/\b(yiruma|einaudi)\b/.test(key)) return ['romantic', 'emotional'];
  return [];
}

const sourceCategories = new Map<string, MidiCategory>([
  ['Piano Scales', 'practice'], ['Charles-Louis Hanon', 'practice'],
  ['Scott Joplin', 'ragtime'], ['Ragtime', 'ragtime'],
  ['Christmas Carols', 'christmas'], ['Hymns & Gospel', 'hymns'],
  ['Irish & Celtic', 'folk'], ['Traditional & Folk', 'folk'], ["Children's Songs", 'children'],
  ['Tango', 'latin'], ['The Beatles', 'rock'], ['Yiruma', 'contemporary'],
]);

function primaryCategory(shelves: Set<string>, listing?: Listing): MidiCategory {
  const category = listing && sourceCategories.get(listing.category);
  if (category) return category;
  // A soundtrack is more specific than a mood. A game can also be on the anime shelf.
  for (const id of ['games', 'anime', 'cinematic', 'pop', 'bollywood', 'classical'] as const) {
    if (shelves.has(id)) return id;
  }
  return 'instrumental';
}

// Only reviewed, byte-specific local overrides may associate a file with a catalogue title.
export function reviewPrivateMidi(file: string, bytes: Uint8Array, rule: Rule, listing?: Listing) {
  const song = pianoPart(bytes, sha256(bytes), file);
  const title = rule.title ?? listing?.title ?? cleanTitle(file);
  const entry = findCatalogueSong(rule.match);
  if (rule.match && (rule.review || !entry?.discoverable || entry.contentStatus !== 'user_import_required')) {
    throw new Error('Invalid or ambiguous private match.');
  }
  const shelves = new Set(rule.shelves ?? classify(title, listing));
  if (entry) for (const s of membership) if (s.songs.has(entry.id)) shelves.add(s.id);
  const category = rule.primaryCategory ?? primaryCategory(shelves, listing);
  if (!shelves.size) shelves.add('piano');
  for (const id of shelves) if (id !== 'world' && id !== 'piano' && !membership.some(s => s.id === id)) throw new Error(`Unknown category: ${id}`);
  const { difficulty, metrics } = analyzeMidi(song);
  const warnings = song.metadata.warnings ?? [];
  if (metrics.pitchMin < 21) warnings.push(`MIDI ${metrics.pitchMin} is below an 88-key piano. Try a practice copy one octave up (+12).`);
  if (metrics.pitchMax > 108) warnings.push(`MIDI ${metrics.pitchMax} is above an 88-key piano. Try a practice copy one octave down (-12).`);
  if (!song.metadata.midi!.tempos.some(t => t.tick === 0)) warnings.push('No opening tempo in the file. KeyFlow starts at 120 BPM.');
  if (rule.review) warnings.push('Review the title: the catalogue match is ambiguous. This file is not linked.');
  song.metadata = {
    ...song.metadata, recognition: 'reviewed', warnings, libraryShelves: [...shelves], privateMatch: entry?.id,
    primaryCategory: category,
    categorySuggested: rule.categorySuggested ?? (rule.review || (!rule.primaryCategory && (category === 'instrumental' || (!listing && !rule.shelves)))),
    difficulty, difficultyReview: { estimate: difficulty, source: 'auto' },
    attribution: listing ? `${listing.category} · Source level: ${listing.level}` : undefined,
    provenance: provenanceOf(rightsDraft(song), song, 'midi', 0),
  };
  return privateCard(finalizeScore(song, title, song.tempo, false));
}

export function assertPrivatePaths() {
  const tracked = execFileSync('git', ['ls-files', '--', 'content-packs', '.keyflow-local'], { cwd: root, encoding: 'utf8' });
  if (tracked) throw new Error('Private files must not be tracked. Remove them from the Git index.');
  execFileSync('git', ['check-ignore', '-q', '--', 'content-packs/private-test/private-originals.json'], { cwd: root });
  for (const [name, expected] of [['private-index.json', '[]'], ['private-originals.json', '{}']]) {
    if (readFileSync(join(root, 'src', 'import', name), 'utf8').trim() !== expected) {
      throw new Error(`The default ${name} must be empty. Keep all personal data in content-packs.`);
    }
  }
}

const json = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

export function buildPrivatePack(downloads: string, overrides?: string) {
  assertPrivatePaths();
  const folder = join(downloads, 'tuneonmusic-midi');
  const manifestPath = join(folder, 'manifest.json');
  const listings = new Map((existsSync(manifestPath) ? manifest.parse(json(manifestPath)).songs : []).map(s => [s.file, s]));
  const reviewed = overrides ? rules.parse(json(overrides)) : {};
  const files = new Map<string, { file: string; bytes: Uint8Array; listing?: Listing }>();
  const duplicates: { file: string; kept: string }[] = [];
  const failed: { file: string; reason: string }[] = [];
  const pending: { file: string; status: 'pending parser fix'; reason: string }[] = [];
  function add(file: string, bytes: Uint8Array, listing?: Listing) {
    const hash = sha256(bytes);
    const saved = files.get(hash);
    if (saved) duplicates.push({ file, kept: saved.file });
    else files.set(hash, { file, bytes, listing });
  }
  function scan(path: string, library = false) {
    for (const file of readdirSync(path).filter(midiName).sort()) {
      const input = join(path, file);
      const stat = lstatSync(input);
      if (!stat.isFile() || stat.size > MAX_BYTES) failed.push({ file, reason: 'Not a regular MIDI of at most 8 MiB.' });
      else add(file, readFileSync(input), library ? listings.get(file) : undefined);
    }
  }
  if (existsSync(folder)) scan(folder, true);
  const archive = join(downloads, 'midi.zip');
  if (existsSync(archive)) {
    let total = 0;
    const entries = unzipSync(readFileSync(archive), { filter: f => {
      if (!midiName(f.name) || f.name.startsWith('__MACOSX/')) return false;
      if (f.originalSize > MAX_BYTES) {
        failed.push({ file: f.name, reason: 'MIDI exceeds 8 MiB.' });
        return false;
      }
      if ((total += f.originalSize) > 128 * 1024 * 1024) throw new Error('MIDI archive exceeds the 128 MiB extraction limit.');
      return true;
    } });
    for (const [name, bytes] of Object.entries(entries)) add(name.split(/[\\/]/).pop()!, bytes);
  }
  scan(downloads);

  const index: PrivateMidi[] = [];
  const originals: Record<string, string> = {};
  const shelves: Record<string, number> = {};
  const categories: Partial<Record<MidiCategory, number>> = {};
  const linked: Record<string, number> = {};
  for (const [hash, { file, bytes, listing }] of files) {
    try {
      const item = reviewPrivateMidi(file, bytes, reviewed[hash] ?? {}, listing);
      const category = midiCategorySchema.parse(item.metadata.primaryCategory);
      categories[category] = (categories[category] ?? 0) + 1;
      originals[hash] = Buffer.from(zlibSync(bytes)).toString('base64');
      index.push(item);
      for (const id of item.metadata.libraryShelves ?? []) shelves[id] = (shelves[id] ?? 0) + 1;
      const match = item.metadata.privateMatch;
      if (match) linked[match] = (linked[match] ?? 0) + 1;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (reason === 'MIDI tempo is outside the supported range.') pending.push({ file, status: 'pending parser fix', reason });
      else failed.push({ file, reason });
    }
  }
  if (!index.length) throw new Error(`No supported MIDI files found. ${failed[0]?.reason ?? ''}`);
  index.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const packs = join(root, 'content-packs');
  mkdirSync(packs, { recursive: true });
  if (!lstatSync(packs).isDirectory()) throw new Error('content-packs must be a local directory, not a link.');
  const pack = mkdtempSync(join(packs, 'private-'));
  const write = (name: string, value: unknown) => {
    const data = `${JSON.stringify(value)}\n`;
    writeFileSync(join(pack, name), data, { flag: 'wx' });
    return sha256(data);
  };
  const report = {
    unique: files.size, imported: index.length, duplicates, pending, failed, categories, shelves, linked,
    unfiled: index.filter(i => !i.metadata.libraryShelves?.length).map(i => i.title),
  };
  write('report.json', report);
  write('pack.json', {
    'private-index.json': write('private-index.json', index),
    'private-originals.json': write('private-originals.json', originals),
  });
  return { name: basename(pack), report };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('tools/content/privatePack.ts')) {
  if (!process.argv[2]) throw new Error('Pass the Downloads directory and an optional local rules JSON path.');
  const { name, report } = buildPrivatePack(process.argv[2], process.argv[3]);
  console.error(`${report.imported} of ${report.unique} unique files accepted; ${report.pending.length} pending parser fix, ${report.failed.length} failed. See content-packs/${name}/report.json.`);
  console.log(name);
}
