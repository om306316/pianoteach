import { createHash, randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { songSchema, type Song } from '../../../src/contracts/music';
import { hashes, validateMidiBytes } from './download';
import { assertStagingDir, statIfExists } from './policy';
import { DIFFICULTY_BASIS, processMidi } from './process';
import {
  MANIFEST_VERSION, manifestSchema, sourceRecordSchema, type Manifest, type RightsClass, type SourceRecord, type VerificationStatus,
} from './types';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const DEFAULT_STAGING = join(REPO_ROOT, '.keyflow-local', 'midi');

export class StoreError extends Error {
  constructor(readonly code: 'unplayable' | 'corrupt-store' | 'outdated-manifest' | 'locked' | 'not-staged', message: string) {
    super(message);
    this.name = 'StoreError';
  }
}

// Least to most restrictive.
const RESTRICTION: RightsClass[] = [
  'public_domain', 'creative_commons', 'other_licensed', 'user_imported', 'unclassified', 'research_only',
];
const STRENGTH: Record<VerificationStatus, number> = {
  'publisher-locked': 5, 'owner-authorized': 4, 'publisher-stated': 3, 'mirror-claim': 1, 'user-supplied': 1, unverified: 0,
};

// Key-order independent JSON, for comparing records.
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter(k => (value as Record<string, unknown>)[k] !== undefined).sort()
      .map(k => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

// The terms a source grants: its class, licence identity and conditions.
function terms(s: SourceRecord): string {
  const id = s.licence.spdx ?? s.licence.name ?? 'no licence stated';
  const conditions = [...new Set(s.licence.conditions)].sort();
  return `${id}${conditions.length ? ` [${conditions.join(', ')}]` : ''}`;
}

// The strongest evidence decides; within it the most restrictive class wins and every
// condition of that tier applies. A weaker alias (mirror claim, user import) can neither
// loosen nor overwrite a publisher or owner record. Every disagreement, including different
// terms within one class, is listed for owner review and never resolved permissively.
export function effectiveRights(sources: readonly SourceRecord[]): Manifest['rights'] {
  const top = Math.max(...sources.map(s => STRENGTH[s.verification.status]));
  const strongest = sources.filter(s => STRENGTH[s.verification.status] === top);
  const effectiveClass = strongest.map(s => s.rightsClass)
    .reduce((a, b) => (RESTRICTION.indexOf(b) > RESTRICTION.indexOf(a) ? b : a));
  const classes = RESTRICTION.filter(c => sources.some(s => s.rightsClass === c));
  const conflicts: string[] = [];
  if (classes.length > 1) {
    conflicts.push(`Rights classes differ: ${classes.map(c =>
      `${c} (${[...new Set(sources.filter(s => s.rightsClass === c).map(s => s.candidateId))].join(', ')})`).join(' vs ')}.`);
  }
  for (const c of classes) {
    const byTerms = new Map<string, Set<string>>();
    for (const s of sources.filter(x => x.rightsClass === c)) {
      byTerms.set(terms(s), (byTerms.get(terms(s)) ?? new Set()).add(s.candidateId));
    }
    if (byTerms.size > 1) {
      conflicts.push(`Different ${c} terms: ${[...byTerms].map(([t, ids]) => `${t} (${[...ids].join(', ')})`).join(' vs ')}.`);
    }
  }
  return {
    effectiveClass,
    basis: [...new Set(strongest.map(s => s.candidateId))],
    conflict: conflicts.length > 0,
    conflicts,
    classes,
    conditions: [...new Set(strongest.flatMap(s => s.licence.conditions))].sort(),
  };
}

// Retrieval details (time, HTTP metadata, final URL, matched hashes) vary between identical
// fetches; everything else about a source is evidence. Repeating the same evidence is
// idempotent, while any different claim, licence, condition or decision is kept as its own record.
function materialKey(source: SourceRecord): string {
  const { retrievedAt: _t, http: _h, finalUrl: _f, integrity: _i, ...evidence } = source;
  return canonicalJson(evidence);
}

export interface StagePaths {
  dir: string;
  original: string;
  processed: string;
  analysis: string;
  manifest: string;
}

export interface StageResult {
  status: 'staged' | 'alias-added' | 'already-recorded';
  manifest: Manifest;
  paths: StagePaths;
}

export interface StageOptions {
  root?: string;
  maxBytes?: number;
  // Test hook: throw here to prove that a failed commit leaves nothing behind.
  beforeCommit?: (step: 'original' | 'processed' | 'analysis' | 'manifest') => void;
}

const ADMISSION_NEXT = 'Staging grants nothing. Admission needs an owner decision recorded in content/sources ' +
  '(a lock or rights record), the licensing register and the release rule in docs/CONTENT_LICENSING_REGISTER.md.';

export function stagePaths(dir: string, sha256: string): StagePaths {
  return {
    dir,
    original: join(dir, 'original', `${sha256}.mid`),
    processed: join(dir, 'processed', `${sha256}.song.json`),
    analysis: join(dir, 'analysis', `${sha256}.json`),
    manifest: join(dir, 'manifest', `${sha256}.json`),
  };
}

function writeAtomic(path: string, data: string | Uint8Array) {
  const temp = `${path}.tmp-${process.pid}-${randomUUID()}`;
  writeFileSync(temp, data, { flag: 'wx' });
  try {
    renameSync(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

function withLock<T>(dir: string, body: () => T): T {
  const lock = join(dir, '.lock');
  let fd: number;
  try {
    fd = openSync(lock, 'wx');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new StoreError('locked', `Another staging run holds ${lock}. Remove it only if no run is active.`);
    }
    throw error;
  }
  try {
    return body();
  } finally {
    closeSync(fd);
    rmSync(lock, { force: true });
  }
}

export function readManifest(path: string): Manifest {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new StoreError('not-staged', `No manifest at ${path}.`);
    if (error instanceof SyntaxError) throw new StoreError('corrupt-store', `${path} is not valid JSON: ${error.message}`);
    throw error;
  }
  const version = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (version !== MANIFEST_VERSION) {
    throw new StoreError('outdated-manifest', `${path} uses manifest schema ${String(version)}; this tool reads ` +
      `${MANIFEST_VERSION}. Stage the original again into a fresh directory.`);
  }
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new StoreError('corrupt-store', `${path} does not match the manifest schema at ${issue.path.join('.') || '(root)'}: ${issue.message}`);
  }
  return parsed.data;
}

function readStaged(path: string, what: string): Buffer {
  try {
    return readFileSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new StoreError('corrupt-store', `The staged ${what} is missing: ${path}`);
    throw error;
  }
}

function checkOriginal(path: string, sha256: string) {
  if (hashes(readStaged(path, 'original MIDI')).sha256 !== sha256) {
    throw new StoreError('corrupt-store', `${path} no longer matches its SHA-256; it was not overwritten.`);
  }
}

const sha256Of = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

export interface StagedFiles {
  original: Uint8Array;
  song: Song;
  songJson: string;
  analysisJson: string;
}

// A staged record is trusted only while every file still matches its manifest: the original
// bytes, the processed Song and the analysis as written, under the paths the manifest names.
// Re-parsing the original is never a substitute for the staged files.
export function verifyStaged(paths: StagePaths, sha256: string, manifest: Manifest): StagedFiles {
  const fail = (message: string): never => { throw new StoreError('corrupt-store', message); };
  if (manifest.sha256 !== sha256) fail(`${paths.manifest} records SHA-256 ${manifest.sha256}, not ${sha256}.`);
  const expectedPaths = {
    original: `original/${sha256}.mid`, processed: `processed/${sha256}.song.json`, analysis: `analysis/${sha256}.json`,
  };
  const recorded = { original: manifest.original.path, processed: manifest.processed.path, analysis: manifest.processed.analysis.path };
  for (const key of ['original', 'processed', 'analysis'] as const) {
    if (recorded[key] !== expectedPaths[key]) fail(`${paths.manifest} names ${key} ${recorded[key]}, not ${expectedPaths[key]}.`);
  }
  const original = readStaged(paths.original, 'original MIDI');
  const digest = hashes(original);
  if (digest.sha256 !== sha256 || digest.sha1 !== manifest.sha1 || digest.gitBlobSha1 !== manifest.gitBlobSha1 ||
    original.byteLength !== manifest.bytes) {
    fail(`${paths.original} no longer matches the manifest hashes and size.`);
  }
  const songBytes = readStaged(paths.processed, 'processed Song');
  if (sha256Of(songBytes) !== manifest.processed.sha256) fail(`${paths.processed} changed since staging (SHA-256 differs from the manifest).`);
  const songJson = songBytes.toString('utf8');
  let song: Song;
  try {
    song = songSchema.parse(JSON.parse(songJson));
  } catch (error) {
    return fail(`${paths.processed} is not a valid Song: ${(error as Error).message}`);
  }
  if (song.id !== manifest.processed.songId) fail(`${paths.processed} holds Song ${song.id}, not ${manifest.processed.songId}.`);
  const analysisBytes = readStaged(paths.analysis, 'analysis');
  if (sha256Of(analysisBytes) !== manifest.processed.analysis.sha256) {
    fail(`${paths.analysis} changed since staging (SHA-256 differs from the manifest).`);
  }
  return { original, song, songJson, analysisJson: analysisBytes.toString('utf8') };
}

export function loadStaged(outDir: string, sha256: string, root = REPO_ROOT): StagedFiles & { manifest: Manifest; paths: StagePaths } {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new StoreError('not-staged', `Not a SHA-256: ${sha256}`);
  const paths = stagePaths(assertStagingDir(outDir, root), sha256);
  const manifest = readManifest(paths.manifest);
  return { manifest, paths, ...verifyStaged(paths, sha256, manifest) };
}

function stagingDirs(dir: string, root: string) {
  for (const sub of ['original', 'processed', 'analysis', 'manifest']) {
    const path = join(dir, sub);
    mkdirSync(path, { recursive: true });
    assertStagingDir(path, root);
  }
}

export function stageMidi(outDir: string, bytes: Uint8Array, source: SourceRecord, options: StageOptions = {}): StageResult {
  const root = options.root ?? REPO_ROOT;
  const dir = assertStagingDir(outDir, root);
  const smf = validateMidiBytes(bytes, options.maxBytes);
  sourceRecordSchema.parse(source);
  const digest = hashes(bytes);
  const paths = stagePaths(dir, digest.sha256);
  stagingDirs(dir, root);

  return withLock(dir, () => {
    if (statIfExists(paths.manifest)) {
      const manifest = readManifest(paths.manifest);
      verifyStaged(paths, digest.sha256, manifest);
      const key = materialKey(source);
      if (manifest.sources.some(s => materialKey(s) === key)) return { status: 'already-recorded', manifest, paths };
      const sources = [...manifest.sources, source];
      const next = manifestSchema.parse({ ...manifest, sources, rights: effectiveRights(sources) });
      writeAtomic(paths.manifest, `${JSON.stringify(next, null, 2)}\n`);
      return { status: 'alias-added', manifest: next, paths };
    }

    let processed;
    try {
      processed = processMidi(bytes, digest.sha256, { fileName: source.fileName, title: source.title, composer: source.composer });
    } catch (error) {
      throw new StoreError('unplayable', `KeyFlow's MIDI parser rejected the file: ${(error as Error).message}`);
    }
    const { song, analysis } = processed;
    const playableTrackCount = song.tracks.filter(t => t.notes.length > 0).length;
    if (!playableTrackCount) throw new StoreError('unplayable', 'The parsed Song has no notes.');
    const manifest = manifestSchema.parse({
      schemaVersion: MANIFEST_VERSION,
      ...digest,
      bytes: bytes.byteLength,
      original: {
        path: `original/${digest.sha256}.mid`,
        smf: { format: smf.format, tracks: smf.tracks, ticksPerQuarterNote: smf.ticksPerQuarterNote ?? 0 },
      },
      processed: {
        path: `processed/${digest.sha256}.song.json`,
        sha256: processed.sha256,
        parser: 'src/music parseMusicFile',
        songId: song.id,
        title: song.title,
        noteCount: song.tracks.reduce((n, t) => n + t.notes.length, 0),
        trackCount: song.tracks.length,
        playableTrackCount,
        tempo: song.tempo,
        durationTicks: song.metadata.midi?.durationTicks ?? 0,
        warnings: song.metadata.warnings ?? [],
        analysis: {
          path: `analysis/${digest.sha256}.json`,
          sha256: processed.analysisSha256,
          analyzer: 'src/music analyzeMidi',
          difficultyEstimate: analysis.difficulty,
          difficultyBasis: DIFFICULTY_BASIS,
          tracks: analysis.tracks,
        },
      },
      sources: [source],
      rights: effectiveRights([source]),
      admission: { status: 'staged-not-admitted', redistribution: 'not-determined', next: ADMISSION_NEXT },
    });

    const created: string[] = [];
    try {
      options.beforeCommit?.('original');
      if (statIfExists(paths.original)) {
        checkOriginal(paths.original, digest.sha256);
      } else {
        writeAtomic(paths.original, bytes);
        created.push(paths.original);
      }
      options.beforeCommit?.('processed');
      writeAtomic(paths.processed, processed.json);
      created.push(paths.processed);
      options.beforeCommit?.('analysis');
      writeAtomic(paths.analysis, processed.analysisJson);
      created.push(paths.analysis);
      options.beforeCommit?.('manifest');
      writeAtomic(paths.manifest, `${JSON.stringify(manifest, null, 2)}\n`);
    } catch (error) {
      for (const path of created) rmSync(path, { force: true });
      throw error;
    }
    return { status: 'staged', manifest, paths };
  });
}

export function listManifests(outDir: string, root = REPO_ROOT): Manifest[] {
  const dir = join(assertStagingDir(outDir, root), 'manifest');
  if (!statIfExists(dir)) return [];
  return readdirSync(dir).filter(name => /^[0-9a-f]{64}\.json$/.test(name)).sort()
    .map(name => readManifest(join(dir, name)));
}
