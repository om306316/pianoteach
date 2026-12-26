// Verifies the bundled repertoire content end to end. Used by verify.test.ts and verify.ts.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseMusicFile } from '../../../src/music';
import { analyze, assignHands, barLength, levelFromMetrics, loadModel, type HandAssignment } from './analyze';
import { derive, loadLock, parseFile, readJson, root, type LockPiece, type Recipe } from './derive';

type Json = Record<string, any>;

const DIFFICULTIES = ['very_easy', 'easy', 'beginner', 'intermediate', 'advanced', 'performance'];
const SIX_BRIEF_CATEGORIES = ['classical', 'romantic_emotional', 'cinematic', 'bollywood', 'modern_pop', 'anime_game'];
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export interface VerifyReport {
  checks: { name: string; failures: string[] }[];
  arrangements: Json[];
  totals: Json;
}

export function verifyAll(): VerifyReport {
  const checks = new Map<string, string[]>();
  const check = (name: string, ok: boolean, message: string) => {
    const list = checks.get(name) ?? checks.set(name, []).get(name)!;
    if (!ok) list.push(message);
  };

  const catalogue = readJson<Json>('content/catalogue.json');
  const manifest = readJson<Json>('content/licensing-manifest.json');
  const scores = readJson<Record<string, string>>('content/scores.json');
  const derivations = readJson<{ outputs: Json[] }>('content/sources/derivations-lock.json').outputs;
  const recipes = readJson<{ recipes: Recipe[] }>('content/sources/derivations.json').recipes;
  const seeds = readJson<Json>('content/sources/songs.public-domain.json');
  const lock = loadLock();
  const model = loadModel();
  const songs: Json[] = catalogue.songs;
  const arrangements: Json[] = songs.flatMap(s => s.arrangements);
  const files: Json[] = manifest.files;

  // Catalogue shape.
  const songIds = songs.map(s => s.id);
  check('catalogue: song ids are unique', new Set(songIds).size === songIds.length, 'duplicate song ids');
  const arrangementIds = arrangements.map(a => a.id);
  check('catalogue: arrangement ids are unique', new Set(arrangementIds).size === arrangementIds.length, 'duplicate arrangement ids');
  check('catalogue: 100 or more discoverable entries', songs.length >= 100 && songs.every(s => s.discoverable === true), `only ${songs.length} entries`);
  const categories = new Set(catalogue.categories.map((c: Json) => c.id));
  for (const c of SIX_BRIEF_CATEGORIES) {
    check('catalogue: every requested category has entries', songs.some(s => s.category === c), `no entries in ${c}`);
  }
  const sections = new Set(catalogue.bollywoodSections.map((c: Json) => c.id));
  for (const section of sections) {
    check('catalogue: every Bollywood sub-section has entries', songs.some(s => (s.bollywoodSections ?? []).includes(section)), `empty section ${section}`);
  }
  for (const s of songs) {
    const where = `song ${s.id}`;
    check('catalogue: categories, collections and sections are known', categories.has(s.category)
      && s.collections.every((c: string) => catalogue.collections.some((k: Json) => k.id === c))
      && (s.bollywoodSections ?? []).every((x: string) => sections.has(x)), where);
    check('catalogue: every Bollywood entry has a sub-section', s.category !== 'bollywood' || (s.bollywoodSections ?? []).length > 0, where);
    check('catalogue: sub-sections only on Bollywood entries', s.category === 'bollywood' || !s.bollywoodSections, where);
    check('catalogue: no artwork or lyrics are bundled', s.artwork === null && !('lyrics' in s), where);
    check('catalogue: song content status matches its arrangements',
      s.contentStatus === (s.arrangements.length ? 'available' : 'user_import_required'), where);
    check('catalogue: copyrighted and unverified works have no playable content',
      !['copyrighted', 'unverified'].includes(s.copyright.status) || s.arrangements.length === 0, where);
    check('catalogue: every copyrighted entry has search hints',
      s.copyright.status !== 'copyrighted' || (s.searchHints ?? []).length > 0, where);
    check('catalogue: entries have a title and a composer or artist', !!s.title && !!(s.composer || s.artist), where);
  }

  // Files on disk: nothing is bundled that the catalogue does not describe.
  const referenced = new Set(arrangements.map(a => a.contentUri));
  const arrangementsDir = join(root, 'content/arrangements');
  for (const dir of readdirSync(arrangementsDir, { withFileTypes: true })) {
    const song = songs.find(s => s.id === dir.name);
    check('files: every arrangements folder belongs to a playable song', !!song && song.arrangements.length > 0, `folder ${dir.name}`);
    for (const file of readdirSync(join(arrangementsDir, dir.name))) {
      check('files: every bundled file is described by the catalogue', referenced.has(`content/arrangements/${dir.name}/${file}`), `stray file ${dir.name}/${file}`);
    }
  }

  // Manifest and bundle.
  check('manifest: one record per arrangement', files.length === arrangements.length
    && new Set(files.map(f => f.arrangementId)).size === files.length, `${files.length} records for ${arrangements.length} arrangements`);
  check('scores.json: one entry per arrangement', Object.keys(scores).length === arrangements.length
    && arrangementIds.every(id => id in scores), 'scores.json keys differ from the catalogue');
  for (const a of arrangements) {
    const f = files.find(x => x.arrangementId === a.id);
    const where = `arrangement ${a.id}`;
    check('manifest: record matches the catalogue (path, size, hash)', !!f && f.file === a.contentUri && f.sha256 === a.scoreFile.sha256
      && f.bytes === a.scoreFile.bytes && f.songId === a.songId && f.rightsStatus === a.rightsStatus, where);
    if (!f) continue;
    check('manifest: licence, attribution and verification are present', !!f.license && 'spdx' in f.license && !!f.attribution
      && Array.isArray(f.restrictions) && f.verification?.status === 'verified' && !!f.composer?.name, where);
    const disk = existsSync(join(root, a.contentUri)) ? new Uint8Array(readFileSync(join(root, a.contentUri))) : undefined;
    check('files: bundled file exists and matches its recorded hash', !!disk && sha(disk) === a.scoreFile.sha256 && disk.length === a.scoreFile.bytes, where);
    const encoded = scores[a.id];
    const bytes = encoded === undefined ? undefined : new Uint8Array(Buffer.from(encoded, 'base64'));
    check('scores.json: base64 bytes equal the file and the recorded SHA-256',
      !!bytes && sha(bytes) === a.scoreFile.sha256 && bytes.length === a.scoreFile.bytes && Buffer.from(bytes).toString('base64') === encoded, where);

    // Rights.
    if (a.rightsStatus === 'public_domain') {
      check('rights: public-domain files are Mutopia public domain with a recorded source',
        f.license.spdx === 'LicenseRef-Public-Domain' && f.source?.kind === 'mutopia-project'
        && f.source.fileUrl.startsWith('https://www.mutopiaproject.org/') && !!f.source.edition && f.source.retrievedAt, where);
      const diedYear = f.composer.diedYear;
      check('rights: public-domain composers died long enough ago', typeof diedYear === 'number' && diedYear <= 1950, `${where} died ${diedYear}`);
    } else if (a.rightsStatus === 'licensed') {
      check('rights: licensed files are Creative Commons with attribution recorded',
        /^CC-BY(-SA)?-\d\.\d$/.test(f.license.spdx) && f.license.attributionRequired === true && f.license.shareAlike === /-SA-/.test(f.license.spdx)
        && f.license.url.startsWith('https://creativecommons.org/licenses/') && f.attribution.includes('Mutopia') && f.restrictions.length > 0, where);
    } else if (a.rightsStatus === 'original') {
      check('rights: original arrangements derive from public-domain sources only',
        a.kind === 'simplified' && f.derivation?.from?.license === 'LicenseRef-Public-Domain' && f.source === null
        && /public.domain/i.test(f.attribution) && f.restrictions.some((r: string) => /never describe/i.test(r)), where);
    } else check('rights: rights status is one of the allowed values', false, where);
    const lockEntry = Object.values(lock).find((p: LockPiece) => p.mutopiaId === (f.source?.pieceId ?? f.derivation?.from?.pieceId));
    check('rights: source is recorded in the Mutopia lock', !!lockEntry
      && (a.kind === 'simplified' || (lockEntry.sha256 === a.scoreFile.sha256 && lockEntry.file === a.contentUri)), where);
  }
  for (const src of manifest.derivationSources as Json[]) {
    const disk = existsSync(join(root, src.file)) ? new Uint8Array(readFileSync(join(root, src.file))) : undefined;
    check('rights: derivation sources exist, hash correctly and are public domain', !!disk && sha(disk) === src.sha256 && src.license === 'LicenseRef-Public-Domain', `source ${src.file}`);
  }

  // Derived arrangements regenerate byte for byte from their recipes.
  check('derived: every recipe has a bundled arrangement', recipes.every(r => arrangementIds.includes(r.id)) && derivations.length === recipes.length, 'recipe/arrangement mismatch');
  for (const out of derivations) {
    const piece = Object.values(lock).find(p => p.mutopiaId === out.sourceMutopiaId)!;
    const song = seeds.songs.find((s: Json) => s.id === out.songId);
    const bytes = new Uint8Array(readFileSync(join(root, piece.file)));
    const rebuilt = derive(out.recipe, parseFile(piece.file), piece, bytes, song.title, seeds.composers[song.composer].name);
    check('derived: recipes regenerate the bundled bytes exactly',
      sha(Buffer.from(rebuilt.xml)) === arrangements.find(a => a.id === out.id)?.scoreFile.sha256 && rebuilt.quantizationErrors === 0, out.id);
  }

  // Parse every bundled file through the app's own parser.
  const rows: Json[] = [];
  for (const a of arrangements) {
    const where = `arrangement ${a.id}`;
    const bytes = new Uint8Array(Buffer.from(scores[a.id] ?? '', 'base64'));
    let song;
    try {
      song = parseMusicFile({ id: a.id, name: basename(a.contentUri), bytes });
      check('parser: every bundled file loads', true, where);
    } catch (error) {
      check('parser: every bundled file loads', false, `${where}: ${(error as Error).message}`);
      continue;
    }
    const notes = song.tracks.flatMap(t => t.notes);
    check('parser: notes parse and the count matches the catalogue', notes.length > 0 && notes.length === a.metrics.noteCount, `${where}: ${notes.length} vs ${a.metrics.noteCount}`);
    check('parser: tempo parses and matches', song.tempo > 0 && Math.abs(song.tempo - a.tempo) < 0.01, `${where}: ${song.tempo} vs ${a.tempo}`);
    check('parser: time signature matches', `${song.timeSignature.numerator}/${song.timeSignature.denominator}` === a.timeSignature, where);
    check('parser: time-signature changes match', ((song.timeSignatureChanges?.length ?? 0) > 1) === a.timeSignatureChanges, where);
    check('parser: key signature matches', (song.keySignature ?? null) === a.keySignature, where);
    const expectedMeasures = a.sourceFormat === 'musicxml' || a.timeSignatureChanges
      ? a.appMeasureCount - (a.pickupBeats > 0 ? 1 : 0) : undefined;
    check('parser: measure count matches', song.totalMeasures === a.appMeasureCount
      && (expectedMeasures === undefined || a.measureCount === expectedMeasures), `${where}: ${song.totalMeasures}`);
    // A MIDI pickup shifts the app's synthetic bars by the pickup length; a shortened final bar absorbs it.
    check('parser: written bars differ from the app grid only by the pickup', a.pickupBeats > 0
      ? [0, 1].includes(a.appMeasureCount - a.measureCount) : a.appMeasureCount === a.measureCount, where);

    const hands: HandAssignment[] = assignHands(song);
    const metrics = analyze(song, hands, a.pickupBeats, model);
    check('parser: durations and pitches are valid', notes.every(n => n.durationBeats > 0 && n.startBeat >= 0 && Number.isFinite(n.startBeat)
      && n.midiNote >= 21 && n.midiNote <= 108), where);
    check('parser: note range matches the catalogue', metrics.pitchMin === a.noteRange.min && metrics.pitchMax === a.noteRange.max, where);
    check('parser: duration matches the catalogue', Math.abs(metrics.durationMs - a.durationMs) <= 1, `${where}: ${metrics.durationMs} vs ${a.durationMs}`);
    if (!a.timeSignatureChanges) {
      check('parser: bar arithmetic agrees with the measure count', metrics.measureCount === a.measureCount && barLength(song) > 0, `${where}: ${metrics.measureCount} vs ${a.measureCount}`);
    }

    // Sheet music and falling tiles agree: every note sits inside the measure it is assigned to.
    const grid = song.measures ?? [];
    const gridOk = grid.length === song.totalMeasures && grid.every((m, i) => m.measure === i + 1 && m.durationBeats > 0
      && (i === 0 || Math.abs(m.startBeat - (grid[i - 1].startBeat + grid[i - 1].durationBeats)) < 1e-4) && !m.meterMismatch);
    check('notation: measure grid is contiguous with no meter mismatch', gridOk, where);
    const misplaced = notes.filter(n => {
      const m = grid[n.measure - 1];
      return !m || n.startBeat < m.startBeat - 1e-4 || n.startBeat >= m.startBeat + m.durationBeats + 1e-4;
    }).length;
    check('notation: every note lies inside its measure (sheet and tiles agree)', misplaced === 0, `${where}: ${misplaced} notes`);
    if (a.sourceFormat === 'musicxml') {
      check('notation: pickup measure is declared', (song.pickupBeats ?? 0) === a.pickupBeats, `${where}: ${song.pickupBeats} vs ${a.pickupBeats}`);
    }

    // Hands.
    check('hands: assignment reproduces', JSON.stringify(hands) === JSON.stringify(a.handAssignment), where);
    const withHand = (h: string) => hands.filter(x => x.hand === h).length;
    const expectedMode = withHand('left') && !withHand('right') ? 'left_hand' : withHand('right') && !withHand('left') ? 'right_hand' : 'both_hands';
    check('hands: hand mode matches the assignment', a.handMode === expectedMode, where);
    if (a.handsStatus === 'unknown') {
      check('hands: unknown hands are declared, never guessed', hands.some(h => h.hand === 'unknown') && Object.keys(a.trackHands).length === 0, where);
    } else if (a.handsStatus === 'inferred') {
      const mean = (hand: string) => {
        const list = song.tracks.filter(t => hands.find(h => h.trackId === t.id)?.hand === hand).flatMap(t => t.notes);
        return list.reduce((s, n) => s + n.midiNote, 0) / Math.max(list.length, 1);
      };
      check('hands: inferred hands are confirmed by register (right at least 4 semitones above left)', mean('right') - mean('left') >= 4, where);
    }
    check('hands: derived arrangements name their hands explicitly', a.kind !== 'simplified' || (a.handsStatus === 'explicit'
      && hands.every(h => h.source === 'explicit')), where);

    // Levels.
    const m = a.metrics;
    const caps: Record<number, boolean> = {
      1: a.handMode === 'right_hand' && m.maxSimultaneous === 1 && m.pitchSpan <= 12 && a.tempo <= 80 && m.notesPerSecond <= 2.5,
      2: a.handMode !== 'both_hands' && m.maxSimultaneousPerHand === 1 && m.pitchSpan <= 24 && a.tempo <= 100 && m.notesPerSecond <= 4,
      3: a.kind === 'simplified' ? a.handMode === 'both_hands' && m.maxSimultaneousPerHand === 1 && m.handSpan <= 30 && m.notesPerSecond <= 5
        : m.maxSimultaneousPerHand <= 4,
    };
    check('levels: levels 1 to 3 respect their structural limits (one hand / single notes / range / tempo)', a.level > 3 || caps[a.level], `${where}: level ${a.level}`);
    check('levels: dense scores are never labelled below level 4', !(m.maxSimultaneousPerHand > 4 || m.maxSimultaneous > 8) || a.level >= 4, where);
    check('levels: level, difficulty and legacy difficulty agree', DIFFICULTIES[a.level - 1] === a.difficulty
      && a.legacyDifficulty === (a.level <= 3 ? 'beginner' : a.level === 4 ? 'intermediate' : 'advanced'), where);
    check('levels: curated level is within one step of the computed level', Math.abs(a.level - levelFromMetrics(metrics, a.handMode)) <= 1, `${where}: ${a.level} vs ${levelFromMetrics(metrics, a.handMode)}`);
    check('levels: metrics are reproducible', metrics.noteCount === m.noteCount && Math.abs(metrics.difficultyIndex - m.difficultyIndex) < 0.005, where);
    rows.push({
      id: a.id, level: a.level, handMode: a.handMode, handsStatus: a.handsStatus, notes: notes.length, measures: a.measureCount,
      pickupBeats: a.pickupBeats, tempo: a.tempo, timeSignature: a.timeSignature, durationMs: a.durationMs,
      difficultyIndex: m.difficultyIndex, parserWarnings: song.metadata.warnings ?? [],
    });
  }

  const report = [...checks.entries()].map(([name, failures]) => ({ name, failures }));
  return {
    checks: report, arrangements: rows,
    totals: {
      checks: report.length, failedChecks: report.filter(c => c.failures.length).length,
      failures: report.reduce((s, c) => s + c.failures.length, 0), arrangementsVerified: rows.length,
      songs: songs.length, playableSongs: songs.filter(s => s.arrangements.length).length,
    },
  };
}
