import { z } from 'zod';
import { checkDownloadUrl, type UrlRule } from '../policy';
import {
  evidenceSchema, expectedSchema, httpsUrlSchema, licenceSchema, rightsClassSchema, webUrlSchema, type Candidate,
} from '../types';
import { byTitle, queryMatches } from './common';

// A specific HTTPS file the owner has written permission to download, with the evidence of
// that permission and pinned bytes. Not a wildcard, a site or a collection.
export const authorizedEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,80}$/),
  title: z.string().min(1),
  composer: z.string().min(1).nullable(),
  arranger: z.string().min(1).nullable(),
  downloadUrl: httpsUrlSchema,
  sourceUrl: webUrlSchema.nullable(),
  licence: licenceSchema,
  attribution: z.string().min(1).nullable(),
  rightsClass: rightsClassSchema.exclude(['user_imported', 'unclassified']),
  authorization: z.object({
    grantedBy: z.string().min(1),
    recordedBy: z.string().min(1),
    recordedAt: z.string().min(4),
    scope: z.string().min(1),
    evidence: z.array(evidenceSchema).min(1),
  }),
  expected: expectedSchema.refine(e => e.sha256 || e.sha1 || e.gitBlobSha1,
    'An authorized entry must pin the bytes with sha256, sha1 or gitBlobSha1'),
}).superRefine((entry, ctx) => {
  try {
    checkDownloadUrl(entry.downloadUrl, [{ kind: 'exact', url: entry.downloadUrl }]);
  } catch (error) {
    ctx.addIssue({ code: 'custom', message: (error as Error).message, path: ['downloadUrl'] });
  }
});
export type AuthorizedEntry = z.infer<typeof authorizedEntrySchema>;

export const authorizedRules = (candidate: Candidate): UrlRule[] =>
  candidate.downloadUrl ? [{ kind: 'exact', url: candidate.downloadUrl }] : [];

export function authorizedCandidate(entry: AuthorizedEntry): Candidate {
  const { authorization } = entry;
  return {
    id: `authorized:${entry.id}`,
    adapter: 'authorized',
    kind: 'file',
    title: entry.title,
    composer: entry.composer,
    arranger: entry.arranger,
    sourceUrl: entry.sourceUrl,
    downloadUrl: entry.downloadUrl,
    format: 'midi',
    licence: entry.licence,
    attribution: entry.attribution,
    rightsClass: entry.rightsClass,
    verification: {
      status: 'owner-authorized',
      evidence: authorization.evidence,
      notes: [`Granted by ${authorization.grantedBy} for ${authorization.scope}; recorded by ${authorization.recordedBy} on ${authorization.recordedAt}.`],
    },
    expected: entry.expected,
    authority: { download: true, basis: `Authorized entry ${entry.id} (${authorization.grantedBy})` },
  };
}

export function discoverAuthorized(entries: readonly unknown[], query?: string): Candidate[] {
  return entries.map(e => authorizedCandidate(authorizedEntrySchema.parse(e)))
    .filter(c => queryMatches(query, c.title, c.composer, c.arranger, c.id)).sort(byTitle);
}
