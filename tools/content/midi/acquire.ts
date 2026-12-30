import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { DownloadError, downloadMidi, type DownloadOptions, type Downloaded } from './download';
import type { UrlRule } from './policy';
import { authorizedRules } from './sources/authorized';
import { COMMONS_RULES } from './sources/commons';
import { candidatePrefix, githubRules, githubSourceSchema } from './sources/github';
import { readLocalCandidate } from './sources/local';
import { MUTOPIA_RULES } from './sources/mutopia';
import { REPO_ROOT, stageMidi, type StageResult } from './store';
import {
  approvalsFileSchema, candidateListSchema, type Approval, type Candidate, type Expected, type SourceRecord,
} from './types';

export const registrySchema = z.object({
  schemaVersion: z.literal(1),
  note: z.string().optional(),
  github: z.array(githubSourceSchema),
  authorized: z.array(z.unknown()),
});
export type Registry = z.infer<typeof registrySchema>;

export const REGISTRY_PATH = join('tools', 'content', 'midi', 'registry.json');

export function loadRegistry(root = REPO_ROOT): Registry {
  return registrySchema.parse(JSON.parse(readFileSync(join(root, REGISTRY_PATH), 'utf8')));
}

export class AcquireError extends Error {
  constructor(readonly code: 'not-downloadable' | 'no-approval' | 'approval-mismatch' | 'expected-conflict' |
    'unpinned' | 'unknown-source' | 'invalid-input', message: string) {
    super(message);
    this.name = 'AcquireError';
  }
}

export function loadApprovals(path: string): Approval[] {
  const { approvals } = approvalsFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  const ids = new Set<string>();
  for (const a of approvals) {
    if (ids.has(a.candidateId)) throw new AcquireError('invalid-input', `Duplicate approval for ${a.candidateId}.`);
    ids.add(a.candidateId);
  }
  return approvals;
}

// A saved discovery list is a record of leads. Whatever authority it claims is discarded; only
// the lock, the registry's authorized entries or an approval can grant a download.
export function loadCandidates(path: string): Candidate[] {
  return candidateListSchema.parse(JSON.parse(readFileSync(path, 'utf8'))).candidates
    .map(c => ({ ...c, authority: { download: false, basis: 'Read from a candidates file: needs an explicit approval.' } }));
}

export function rulesFor(candidate: Candidate, registry: Registry): UrlRule[] {
  switch (candidate.adapter) {
    case 'mutopia': return MUTOPIA_RULES;
    case 'commons': return COMMONS_RULES;
    case 'authorized': return authorizedRules(candidate);
    case 'github': {
      const source = registry.github.find(s => candidate.id.startsWith(candidatePrefix(s)));
      if (!source) throw new AcquireError('unknown-source', `${candidate.id} is not from a GitHub source pinned in ${REGISTRY_PATH}.`);
      return githubRules(source);
    }
    case 'local': return [];
  }
}

export function mergeExpected(...sets: (Expected | undefined)[]): Expected {
  const merged: Expected = {};
  for (const set of sets) {
    for (const key of ['sha256', 'sha1', 'gitBlobSha1', 'bytes'] as const) {
      const value = set?.[key];
      if (value === undefined) continue;
      if (merged[key] !== undefined && merged[key] !== value) {
        throw new AcquireError('expected-conflict', `Pinned ${key} differs: ${merged[key]} versus ${value}.`);
      }
      (merged as Record<string, unknown>)[key] = value;
    }
  }
  return merged;
}

export function resolveAuthority(candidate: Candidate, approvals: readonly Approval[]): { approval: Approval | null; basis: string } {
  if (candidate.kind !== 'file' || !candidate.downloadUrl) {
    throw new AcquireError('not-downloadable', `${candidate.id} has no direct download. ${candidate.authority.basis}`);
  }
  if (candidate.authority.download) return { approval: null, basis: candidate.authority.basis };
  const approval = approvals.find(a => a.candidateId === candidate.id);
  if (!approval) throw new AcquireError('no-approval', `${candidate.id} is a lead without download authority. ${candidate.authority.basis}`);
  if (approval.downloadUrl !== candidate.downloadUrl) {
    throw new AcquireError('approval-mismatch', `The approval names ${approval.downloadUrl}, not ${candidate.downloadUrl}.`);
  }
  return {
    approval,
    basis: approval.basis === 'owner-decision'
      ? `Owner decision by ${approval.approvedBy} on ${approval.approvedAt} (${approval.decision})`
      : `Verification-test approval by ${approval.approvedBy} on ${approval.approvedAt} (${approval.decision}; ` +
        'not an owner decision or permission)',
  };
}

export function sourceRecord(candidate: Candidate, details: {
  approval: Approval | null; basis: string; fileName: string; retrievedAt: string; http: SourceRecord['http'];
  finalUrl: string | null; expected: Expected; matched: string[];
}): SourceRecord {
  // Only an owner decision replaces the discovery claim. A verification-test approval leaves the
  // claim, class and verification status exactly as discovered and says why it was downloaded.
  const owner = details.approval?.basis === 'owner-decision' ? details.approval : null;
  const test = details.approval?.basis === 'verification-test' ? details.approval : null;
  const claimed = `Discovery recorded ${candidate.licence.status} licence "${candidate.licence.name ?? 'none'}" ` +
    `(${candidate.licence.scope}; ${candidate.licence.statedBy}) as ${candidate.rightsClass}.`;
  const verification = owner ? {
    status: 'owner-authorized' as const,
    evidence: [...owner.evidence, ...candidate.verification.evidence],
    notes: [claimed, ...candidate.verification.notes],
  } : test ? {
    status: candidate.verification.status,
    evidence: [...candidate.verification.evidence,
      ...test.evidence.map(e => ({ ...e, note: `[verification test, not an owner decision] ${e.note}` }))],
    notes: [`Downloaded only to test the tooling (${test.purpose}); no owner decision or permission was recorded.`,
      ...candidate.verification.notes],
  } : candidate.verification;
  return {
    candidateId: candidate.id,
    adapter: candidate.adapter,
    title: candidate.title,
    composer: candidate.composer,
    arranger: candidate.arranger,
    sourceUrl: candidate.sourceUrl,
    downloadUrl: candidate.downloadUrl,
    finalUrl: details.finalUrl,
    fileName: details.fileName,
    retrievedAt: details.retrievedAt,
    http: details.http,
    licence: owner ? owner.licence : candidate.licence,
    attribution: owner ? owner.attribution : candidate.attribution,
    rightsClass: owner ? owner.rightsClass : candidate.rightsClass,
    verification,
    authority: details.basis,
    integrity: { expected: details.expected, matched: details.matched },
  };
}

export interface AcquireOptions extends Omit<DownloadOptions, 'rules' | 'expected'> {
  registry: Registry;
  approvals?: readonly Approval[];
  outDir: string;
  root?: string;
}

export async function acquire(candidate: Candidate, options: AcquireOptions): Promise<StageResult & { download: Downloaded }> {
  if (candidate.adapter === 'local') throw new AcquireError('not-downloadable', 'Local files are imported, not downloaded.');
  const { registry, approvals = [], outDir, root, ...download } = options;
  const { approval, basis } = resolveAuthority(candidate, approvals);
  const expected = mergeExpected(candidate.expected, approval?.expected);
  if (!expected.sha256 && !expected.sha1 && !expected.gitBlobSha1) {
    throw new AcquireError('unpinned', `${candidate.id} has no pinned hash; add one to the approval.`);
  }
  const result = await downloadMidi(candidate.downloadUrl!, { ...download, rules: rulesFor(candidate, registry), expected });
  if (download.signal?.aborted) {
    const cancelled = new DownloadError('cancelled', 'cancelled', 'Cancelled after download; nothing was staged.');
    cancelled.attempts = result.attempts;
    throw cancelled;
  }
  const fileName = decodeURIComponent(new URL(result.finalUrl).pathname.split('/').pop() ?? '') || `${result.sha256}.mid`;
  const record = sourceRecord(candidate, {
    approval, basis, fileName, retrievedAt: result.retrievedAt, finalUrl: result.finalUrl, expected, matched: result.matched,
    http: {
      status: result.status, contentType: result.contentType, etag: result.etag, lastModified: result.lastModified,
      redirects: result.redirects, attempts: result.attempts,
    },
  });
  return { ...stageMidi(outDir, result.bytes, record, { root, maxBytes: options.maxBytes }), download: result };
}

export function importLocal(candidate: Candidate, options: { outDir: string; root?: string; now?: () => Date }): StageResult {
  const bytes = readLocalCandidate(candidate);
  const record = sourceRecord(candidate, {
    approval: null, basis: candidate.authority.basis, fileName: basename(candidate.localPath!),
    retrievedAt: (options.now ?? (() => new Date()))().toISOString(), http: null, finalUrl: null,
    expected: candidate.expected ?? {}, matched: ['sha256', 'bytes'],
  });
  return stageMidi(options.outDir, bytes, record, { root: options.root });
}
