import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { hashes } from '../download';
import { githubRawUrl, safeRelativePath, statIfExists, type UrlRule } from '../policy';
import { REPO_ROOT } from '../store';
import type { Candidate, Licence } from '../types';
import { byTitle, DiscoveryError, getJson, isWebUrl, LEAD_ONLY, normalize, queryMatches, type SourceContext } from './common';
import { readMutopiaLock, type MutopiaLockPiece } from './mutopia';

export const githubSourceSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  owner: z.string().regex(/^[A-Za-z0-9_.-]+$/),
  repo: z.string().regex(/^[A-Za-z0-9_.-]+$/),
  commit: z.string().regex(/^[0-9a-f]{40}$/, 'Pin a full commit SHA, not a branch'),
  format: z.enum(['ladoger-items', 'marmooo-collections', 'tactilegalactic-catalog']),
  register: z.string().optional(),
  repositoryLicence: z.object({ spdx: z.string().nullable(), note: z.string().min(1) }),
});
export type GithubSource = z.infer<typeof githubSourceSchema>;

export interface GithubOptions {
  query?: string;
  limit?: number;
  collection?: string;
  root?: string;
}

interface TreeEntry { path: string; type: string; sha: string; size?: number }
type Blobs = Map<string, { sha: string; size: number }>;

export const githubRules = (src: GithubSource): UrlRule[] =>
  [{ kind: 'github-raw', owner: src.owner, repo: src.repo, commit: src.commit }];
export const candidatePrefix = (src: GithubSource) => `github:${src.owner}/${src.repo}@${src.commit}:`;
const raw = (src: GithubSource, path: string) => githubRawUrl(src.owner, src.repo, src.commit, path);
const blobPage = (src: GithubSource, path: string) =>
  `https://github.com/${src.owner}/${src.repo}/blob/${src.commit}/${safeRelativePath(path).split('/').map(encodeURIComponent).join('/')}`;

export async function githubTree(src: GithubSource, ctx: SourceContext): Promise<{ blobs: Blobs; truncated: boolean }> {
  const headers: Record<string, string> = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
  if (ctx.githubToken) headers.authorization = `Bearer ${ctx.githubToken}`;
  const tree = await getJson<{ truncated: boolean; tree: TreeEntry[] }>(
    `https://api.github.com/repos/${src.owner}/${src.repo}/git/trees/${src.commit}?recursive=1`, ctx, headers);
  const blobs: Blobs = new Map();
  for (const entry of tree.tree) if (entry.type === 'blob') blobs.set(entry.path, { sha: entry.sha, size: entry.size ?? 0 });
  return { blobs, truncated: tree.truncated };
}

// Git blob hashes of already-locked publisher files, to recognise byte-identical mirror copies
// without downloading them.
export function lockedBlobs(root = REPO_ROOT): Map<string, { mutopiaId: number; file: string; sha256: string }> {
  const known = new Map<string, { mutopiaId: number; file: string; sha256: string }>();
  for (const piece of readMutopiaLock(root)) {
    const path = join(root, piece.file);
    if (statIfExists(path)) known.set(hashes(readFileSync(path)).gitBlobSha1, { mutopiaId: piece.mutopiaId, file: piece.file, sha256: piece.sha256 });
  }
  return known;
}

const claim = (name: string | null, scope: Licence['scope'], statedBy: string): Licence => ({
  status: name ? 'claimed' : 'unknown', scope, spdx: null, name, url: null, statedBy, conditions: [],
});

export interface LadogerItem {
  title?: string;
  composer?: string;
  catalog?: string;
  editable_source_url?: string;
  editable_license?: string;
  local_score_path?: string;
  verified?: string;
  licence_status?: string;
  added_by?: string;
}

export function ladogerCandidate(src: GithubSource, itemPath: string, item: LadogerItem, blobs: Blobs,
  known: ReturnType<typeof lockedBlobs>): Candidate | null {
  const midiPath = item.local_score_path;
  if (!midiPath || !/\.midi?$/i.test(midiPath)) return null;
  const path = safeRelativePath(midiPath);
  const blob = blobs.get(path);
  const notes = [
    'Title and composer are mirror metadata; take credits from the upstream edition, never a guessed arranger.',
    `Repository licence: ${src.repositoryLicence.note}`,
  ];
  const related: string[] = [];
  const upstream = item.editable_source_url?.match(/^https:\/\/www\.mutopiaproject\.org\/cgibin\/piece-info\.cgi\?id=(\d+)$/)?.[1];
  if (upstream) related.push(`mutopia:${upstream}`);
  const identical = blob && known.get(blob.sha);
  if (identical) {
    related.push(`mutopia:${identical.mutopiaId}`);
    notes.push(`Byte-identical (git blob ${blob.sha}) to ${identical.file}, locked Mutopia ${identical.mutopiaId}; prefer the publisher record.`);
  }
  if (!blob) notes.push(`${path} is not a blob at ${src.commit}.`);
  return {
    id: `${candidatePrefix(src)}${path}`,
    adapter: 'github',
    kind: 'file',
    title: item.title?.trim() || path.split('/').pop()!.replace(/\.midi?$/i, ''),
    composer: item.composer?.trim() || null,
    arranger: null,
    sourceUrl: isWebUrl(item.editable_source_url) ? item.editable_source_url : blobPage(src, itemPath),
    downloadUrl: blob ? raw(src, path) : null,
    format: 'midi',
    licence: claim(item.editable_license?.trim() || null, 'file', `${src.owner}/${src.repo} item JSON (mirror claim, not evidence)`),
    attribution: null,
    rightsClass: 'unclassified',
    verification: {
      status: 'mirror-claim',
      evidence: [{
        kind: 'mirror-item', url: blobPage(src, itemPath),
        note: `Mirror self-assessment: verified=${item.verified ?? 'n/a'}, licence_status=${item.licence_status ?? 'n/a'}, added_by=${item.added_by ?? 'n/a'}. Not evidence.`,
      }],
      notes,
    },
    ...(blob ? { expected: { gitBlobSha1: blob.sha, bytes: blob.size } } : {}),
    authority: { download: false, basis: LEAD_ONLY },
    ...(related.length ? { related: [...new Set(related)] } : {}),
  };
}

async function discoverLadoger(src: GithubSource, ctx: SourceContext, options: GithubOptions): Promise<Candidate[]> {
  const { blobs, truncated } = await githubTree(src, ctx);
  if (truncated) throw new Error(`The ${src.owner}/${src.repo} tree listing was truncated; narrow the source.`);
  const known = lockedBlobs(options.root);
  const items = [...blobs.keys()]
    .filter(p => /^data\/items\/[^/]+\.json$/.test(p) && queryMatches(options.query, p.slice('data/items/'.length).replace(/[_-]/g, ' ')))
    .sort().slice(0, options.limit ?? 10);
  const candidates: Candidate[] = [];
  for (const itemPath of items) {
    const item = await getJson<LadogerItem>(raw(src, itemPath), ctx);
    const candidate = ladogerCandidate(src, itemPath, item, blobs, known);
    if (candidate) candidates.push(candidate);
  }
  return candidates;
}

export interface MarmoooCollection { id: string; name?: string; status?: string; composer?: string; maintainer?: string; web?: string; license?: string }
export interface MarmoooRecord { title?: string; composer?: string; opus?: string; date?: string; file?: string }

function collectionLicence(src: GithubSource, c: MarmoooCollection): Licence {
  const text = c.license?.trim() || null;
  const isUrl = isWebUrl(text);
  return {
    ...claim(text, 'collection', `${src.owner}/${src.repo} docs/collections.json (collection default, not file-level permission)`),
    spdx: text && !isUrl && /^[A-Za-z0-9.+-]+$/.test(text) ? text : null,
    url: isUrl ? text : null,
  };
}

export function marmoooCollectionCandidates(src: GithubSource, collections: MarmoooCollection[], query?: string): Candidate[] {
  return collections.filter(c => /^[A-Za-z0-9_.-]+$/.test(c.id) && queryMatches(query, c.id, c.name, c.composer, c.maintainer))
    .map(c => ({
      id: `${candidatePrefix(src)}docs/${c.id}/`,
      adapter: 'github' as const,
      kind: 'collection' as const,
      title: c.name ?? c.id,
      composer: c.composer ?? null,
      arranger: null,
      sourceUrl: isWebUrl(c.web) ? c.web : null,
      downloadUrl: null,
      format: 'midi' as const,
      licence: collectionLicence(src, c),
      attribution: c.maintainer ? `Collection maintainer: ${c.maintainer}` : null,
      rightsClass: 'unclassified' as const,
      verification: {
        status: 'mirror-claim' as const,
        evidence: [{ kind: 'collection-index', url: blobPage(src, 'docs/collections.json'), note: `Collection status ${c.status ?? 'unknown'}.` }],
        notes: ['Search inside with --collection; verify each file against its upstream publisher before any approval.'],
      },
      authority: { download: false, basis: 'Collection lead: not a file and never downloadable as such.' },
    }));
}

export function marmoooFileCandidates(src: GithubSource, collection: MarmoooCollection, records: MarmoooRecord[],
  query?: string, limit = 10): Candidate[] {
  const index = blobPage(src, `docs/json/${collection.id}/en.json`);
  return records.filter(r => r.file && /\.midi?$/i.test(r.file) && queryMatches(query, r.title, r.composer, r.opus, r.file))
    .slice(0, limit)
    .map(r => {
      const path = safeRelativePath(`docs/${r.file}`);
      return {
        id: `${candidatePrefix(src)}${path}`,
        adapter: 'github' as const,
        kind: 'file' as const,
        title: [r.title, r.opus].filter(Boolean).join(', ') || path.split('/').pop()!,
        composer: r.composer ?? null,
        arranger: null,
        sourceUrl: isWebUrl(collection.web) ? collection.web : index,
        downloadUrl: raw(src, path),
        format: 'midi' as const,
        licence: collectionLicence(src, collection),
        attribution: null,
        rightsClass: 'unclassified' as const,
        verification: {
          status: 'mirror-claim' as const,
          evidence: [{ kind: 'dataset-record', url: index, note: `Collection ${collection.id}; licence field is the collection default.` }],
          notes: [
            'The dataset records no per-file licence, source edition or arranger; a dataset copy is not the publisher edition.',
            `Repository licence: ${src.repositoryLicence.note}`,
          ],
        },
        authority: { download: false, basis: LEAD_ONLY },
      };
    });
}

async function discoverMarmooo(src: GithubSource, ctx: SourceContext, options: GithubOptions): Promise<Candidate[]> {
  const collections = await getJson<MarmoooCollection[]>(raw(src, 'docs/collections.json'), ctx);
  if (!options.collection) return marmoooCollectionCandidates(src, collections, options.query);
  const collection = collections.find(c => c.id === options.collection);
  if (!collection || !/^[A-Za-z0-9_.-]+$/.test(collection.id)) throw new Error(`Unknown collection ${options.collection}`);
  const records = await getJson<MarmoooRecord[]>(raw(src, `docs/json/${collection.id}/en.json`), ctx);
  return marmoooFileCandidates(src, collection, records, options.query, options.limit);
}

export async function discoverGithub(src: GithubSource, ctx: SourceContext, options: GithubOptions = {}): Promise<Candidate[]> {
  const found = src.format === 'ladoger-items' ? await discoverLadoger(src, ctx, options)
    : src.format === 'tactilegalactic-catalog' ? await discoverTactile(src, ctx, options)
      : await discoverMarmooo(src, ctx, options);
  return found.sort(byTitle);
}

// tactilegalactic/public-domain-midi: catalog.json is an array of per-edition records with the
// repository's provenance claims. MIT covers only its packaging code; the music claims are
// recorded for manual verification and never become a rights decision or download authority.
export const tactileRecordSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,120}$/),
  title: z.string().min(1),
  composer: z.string(),
  categories: z.array(z.string().min(1)),
  description: z.string(),
  file: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*\.midi?$/, 'A basename within midi/'),
  provenance: z.looseObject({
    provider: z.string().min(1),
    sourceUrl: z.string(),
    downloadUrl: z.string(),
    retrievedAt: z.string(),
    contributor: z.string().min(1),
    license: z.string().min(1),
    licenseUrl: z.string(),
    licenseEvidence: z.string().min(1),
    licenseScope: z.string().min(1),
    changes: z.string(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    bytes: z.int().positive(),
    sourceEdition: z.string().optional(),
    creditedArranger: z.string().optional(),
    evidenceFile: z.string().optional(),
  }),
});
export type TactileRecord = z.infer<typeof tactileRecordSchema>;

function safePath(path: string): string | null {
  try {
    return safeRelativePath(path);
  } catch {
    return null;
  }
}

export function tactileCandidate(src: GithubSource, record: TactileRecord, locked: ReadonlyMap<string, MutopiaLockPiece>): Candidate {
  const p = record.provenance;
  const path = safeRelativePath(`midi/${record.file}`);
  const catalogPage = blobPage(src, 'catalog.json');
  const evidenceFile = p.evidenceFile ? safePath(p.evidenceFile) : null;
  const notes = [
    `Catalogue categories: ${record.categories.join(', ') || 'none'}. Categories and descriptions are labels; parse and review the MIDI before treating it as a piano arrangement.`,
    ...(record.categories.some(c => /piano/i.test(c)) ? [] : ['Not catalogued as piano; KeyFlow needs a piano arrangement.']),
    ...(/arrang|transcri|setting|edited/i.test(record.composer) ? ['The composer field also carries arrangement or edition credits; confirm them against the source edition.'] : []),
    ...(p.sourceEdition ? [`Source edition (claimed): ${p.sourceEdition}`] : []),
    `Changes (claimed): ${p.changes || 'not stated'}`,
    'Title, composer, contributor, licence, scope and hashes are this repository\'s claims for manual verification upstream.',
    `Repository licence: ${src.repositoryLicence.note}`,
  ];
  const related: string[] = [];
  const identical = locked.get(p.sha256);
  if (identical) {
    related.push(`mutopia:${identical.mutopiaId}`);
    notes.push(`The catalogue's SHA-256 equals locked ${identical.file} (Mutopia ${identical.mutopiaId}); prefer the publisher record.`);
  }
  const mutopiaId = p.sourceUrl.match(/^https:\/\/www\.mutopiaproject\.org\/cgibin\/piece-info\.cgi\?id=(\d+)$/)?.[1];
  if (mutopiaId) related.push(`mutopia:${mutopiaId}`);
  return {
    id: `${candidatePrefix(src)}${path}`,
    adapter: 'github',
    kind: 'file',
    title: record.title.trim(),
    composer: record.composer.trim() || null,
    arranger: p.creditedArranger?.trim() || null,
    sourceUrl: isWebUrl(p.sourceUrl) ? p.sourceUrl : catalogPage,
    downloadUrl: raw(src, path),
    format: 'midi',
    licence: {
      status: 'claimed', scope: 'file', spdx: p.license === 'CC0-1.0' ? 'CC0-1.0' : null, name: p.license,
      url: isWebUrl(p.licenseUrl) ? p.licenseUrl : null,
      statedBy: `${src.owner}/${src.repo} catalog.json (repository claim citing ${p.provider}; verify upstream)`,
      conditions: [],
    },
    attribution: `MIDI edition: ${p.contributor} (${p.provider}), as credited by ${src.owner}/${src.repo}`,
    rightsClass: 'unclassified',
    verification: {
      status: 'mirror-claim',
      evidence: [
        { kind: 'catalog-record', url: catalogPage, note: `Record ${record.id} from ${p.provider}, retrieved ${p.retrievedAt} per the catalogue. ${record.description}`.trim() },
        ...(isWebUrl(p.sourceUrl) ? [{ kind: 'upstream-page', url: p.sourceUrl, note: `Claimed scope: ${p.licenseScope}` }] : []),
        ...(isWebUrl(p.licenseUrl) ? [{ kind: 'upstream-licence', url: p.licenseUrl, note: `Claimed evidence: ${p.licenseEvidence}` }] : []),
        ...(isWebUrl(p.downloadUrl) ? [{ kind: 'upstream-download', url: p.downloadUrl, note: 'Where the catalogue says the bytes came from; not an approved download source.' }] : []),
        ...(evidenceFile ? [{ kind: 'evidence-file', url: blobPage(src, evidenceFile), note: 'The repository\'s evidence file for this source (claims).' }] : []),
      ],
      notes,
    },
    expected: { sha256: p.sha256, bytes: p.bytes },
    authority: { download: false, basis: LEAD_ONLY },
    ...(related.length ? { related: [...new Set(related)] } : {}),
  };
}

// Filters by category (--collection, case-insensitive) and query, then applies the limit to the
// sorted matches and says how many were left out.
export function tactileCandidates(src: GithubSource, data: unknown, options: GithubOptions & { notice?: (m: string) => void },
  locked: ReadonlyMap<string, MutopiaLockPiece>): Candidate[] {
  if (!Array.isArray(data)) throw new DiscoveryError(`${src.owner}/${src.repo} catalog.json is not a record array; the layout changed.`);
  const records: TactileRecord[] = [];
  for (const item of data) {
    const parsed = tactileRecordSchema.safeParse(item);
    if (parsed.success) records.push(parsed.data);
  }
  if (records.length < data.length) {
    options.notice?.(`${data.length - records.length} of ${data.length} catalogue records do not match the expected layout and were skipped.`);
  }
  let pool = records;
  if (options.collection) {
    const wanted = normalize(options.collection.trim());
    const categories = [...new Set(records.flatMap(r => r.categories))].sort();
    if (!categories.some(c => normalize(c) === wanted)) {
      throw new DiscoveryError(`Unknown category "${options.collection}". Categories: ${categories.join(', ')}.`);
    }
    pool = records.filter(r => r.categories.some(c => normalize(c) === wanted));
  }
  const matches = pool.filter(r => queryMatches(options.query, r.id, r.title, r.composer, r.description, r.file,
    r.provenance.provider, r.provenance.contributor, r.provenance.sourceEdition, r.provenance.creditedArranger, ...r.categories))
    .map(r => tactileCandidate(src, r, locked)).sort(byTitle);
  const limit = options.limit ?? 10;
  if (matches.length > limit) {
    options.notice?.(`Showing ${limit} of ${matches.length} matching ${src.owner}/${src.repo} records; narrow --query or --collection, or raise --limit.`);
  }
  return matches.slice(0, limit);
}

async function discoverTactile(src: GithubSource, ctx: SourceContext, options: GithubOptions): Promise<Candidate[]> {
  const data = await getJson<unknown>(raw(src, 'catalog.json'), ctx);
  const locked = new Map(readMutopiaLock(options.root).map(p => [p.sha256, p]));
  return tactileCandidates(src, data, { ...options, notice: ctx.notice }, locked);
}
