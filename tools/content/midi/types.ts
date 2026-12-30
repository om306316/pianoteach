import { z } from 'zod';

// Host-side staging records for MIDI discovery and download. These never enter the app bundle:
// admission to KeyFlow's catalogue still goes through content/sources locks, the licensing
// register and the release rule (docs/CONTENT_LICENSING_REGISTER.md).

export const RIGHTS_CLASSES = [
  'public_domain', 'creative_commons', 'other_licensed', 'user_imported', 'research_only', 'unclassified',
] as const;
export const rightsClassSchema = z.enum(RIGHTS_CLASSES);
export type RightsClass = z.infer<typeof rightsClassSchema>;

// Strongest evidence first. A mirror's own "verified" flag is a claim, never publisher evidence.
export const VERIFICATION_STATUSES = [
  'publisher-locked', 'owner-authorized', 'publisher-stated', 'mirror-claim', 'user-supplied', 'unverified',
] as const;
export const verificationStatusSchema = z.enum(VERIFICATION_STATUSES);
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;

export const ADAPTERS = ['mutopia', 'commons', 'github', 'authorized', 'local'] as const;
export const adapterSchema = z.enum(ADAPTERS);
export type AdapterId = z.infer<typeof adapterSchema>;

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
const hex40 = z.string().regex(/^[0-9a-f]{40}$/);
export const webUrlSchema = z.url({ protocol: /^https?$/ });
export const httpsUrlSchema = z.url({ protocol: /^https$/ });

export const licenceSchema = z.object({
  // stated: by the publisher or rights holder for this exact file. claimed: by a mirror,
  // index or collection default. unknown: nothing usable was stated.
  status: z.enum(['stated', 'claimed', 'unknown']),
  scope: z.enum(['file', 'collection', 'repository', 'none']),
  spdx: z.string().min(1).nullable(),
  name: z.string().min(1).nullable(),
  url: webUrlSchema.nullable(),
  statedBy: z.string().min(1),
  // Conditions travel with every permission, e.g. attribution, share-alike, change-notice.
  conditions: z.array(z.string().min(1)),
});
export type Licence = z.infer<typeof licenceSchema>;

export const evidenceSchema = z.object({
  kind: z.string().min(1),
  url: webUrlSchema.optional(),
  path: z.string().min(1).optional(),
  sha256: hex64.optional(),
  note: z.string().min(1),
});
export type Evidence = z.infer<typeof evidenceSchema>;

export const expectedSchema = z.object({
  sha256: hex64.optional(),
  sha1: hex40.optional(),
  gitBlobSha1: hex40.optional(),
  bytes: z.int().positive().optional(),
});
export type Expected = z.infer<typeof expectedSchema>;

export const candidateSchema = z.object({
  id: z.string().min(3).max(512),
  adapter: adapterSchema,
  // A collection lead names a group of files; it is never downloadable as such.
  kind: z.enum(['file', 'collection']),
  title: z.string().min(1),
  composer: z.string().min(1).nullable(),
  arranger: z.string().min(1).nullable(),
  sourceUrl: webUrlSchema.nullable(),
  downloadUrl: httpsUrlSchema.nullable(),
  localPath: z.string().min(1).optional(),
  format: z.enum(['midi', 'unknown']),
  licence: licenceSchema,
  attribution: z.string().min(1).nullable(),
  rightsClass: rightsClassSchema,
  verification: z.object({
    status: verificationStatusSchema,
    evidence: z.array(evidenceSchema),
    notes: z.array(z.string()),
  }),
  expected: expectedSchema.optional(),
  // Discovery never implies permission to download. Only a reviewed lock, an authorized entry
  // or an explicit approval grants it.
  authority: z.object({ download: z.boolean(), basis: z.string().min(1) }),
  related: z.array(z.string()).optional(),
});
export type Candidate = z.infer<typeof candidateSchema>;

export const candidateListSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string(),
  candidates: z.array(candidateSchema),
});

// Decisions to stage specific files. Approval is input only: downloading never writes, extends
// or revokes it, and a staged file is still not admitted or redistributable.
//
// basis "owner-decision": a human rights decision by the content owner; it may state the rights
// class and licence the source record carries (status owner-authorized).
// basis "verification-test": permission to exercise the tooling on pinned bytes. It is never an
// owner decision: the source record keeps the discovery claim and its verification status.
const approvalBase = {
  candidateId: z.string().min(3),
  downloadUrl: httpsUrlSchema,
  approvedBy: z.string().min(1),
  approvedAt: z.string().min(4),
  decision: z.literal('stage-for-review'),
  evidence: z.array(evidenceSchema).min(1),
  expected: expectedSchema.refine(e => e.sha256 || e.sha1 || e.gitBlobSha1,
    'An approval must pin the bytes with sha256, sha1 or gitBlobSha1'),
};
export const approvalSchema = z.discriminatedUnion('basis', [
  z.object({
    ...approvalBase,
    basis: z.literal('owner-decision'),
    rightsClass: rightsClassSchema,
    licence: licenceSchema,
    attribution: z.string().min(1).nullable(),
  }),
  z.object({ ...approvalBase, basis: z.literal('verification-test'), purpose: z.string().min(1) }),
]);
export type Approval = z.infer<typeof approvalSchema>;
export const approvalsFileSchema = z.object({ schemaVersion: z.literal(1), approvals: z.array(approvalSchema) });

export const sourceRecordSchema = z.object({
  candidateId: z.string().min(3),
  adapter: adapterSchema,
  title: z.string().min(1),
  composer: z.string().nullable(),
  arranger: z.string().nullable(),
  sourceUrl: webUrlSchema.nullable(),
  downloadUrl: httpsUrlSchema.nullable(),
  finalUrl: httpsUrlSchema.nullable(),
  fileName: z.string().min(1),
  retrievedAt: z.string(),
  http: z.object({
    status: z.int(),
    contentType: z.string().nullable(),
    etag: z.string().nullable(),
    lastModified: z.string().nullable(),
    redirects: z.array(httpsUrlSchema),
    attempts: z.int().positive(),
  }).nullable(),
  licence: licenceSchema,
  attribution: z.string().nullable(),
  rightsClass: rightsClassSchema,
  verification: z.object({
    status: verificationStatusSchema,
    evidence: z.array(evidenceSchema),
    notes: z.array(z.string()),
  }),
  authority: z.string().min(1),
  integrity: z.object({ expected: expectedSchema, matched: z.array(z.string()) }),
});
export type SourceRecord = z.infer<typeof sourceRecordSchema>;

// Version 2 adds playableTrackCount and rights.conflicts. Older local manifests are refused
// with a clear message rather than read with missing fields.
export const MANIFEST_VERSION = 2;
export const manifestSchema = z.object({
  schemaVersion: z.literal(MANIFEST_VERSION),
  sha256: hex64,
  sha1: hex40,
  gitBlobSha1: hex40,
  bytes: z.int().positive(),
  original: z.object({
    path: z.string(),
    smf: z.object({ format: z.int(), tracks: z.int(), ticksPerQuarterNote: z.int() }),
  }),
  processed: z.object({
    path: z.string(),
    sha256: hex64,
    parser: z.literal('src/music parseMusicFile'),
    songId: z.string(),
    title: z.string(),
    noteCount: z.int().nonnegative(),
    // Tracks of the processed Song, and those that actually carry notes.
    trackCount: z.int().positive(),
    playableTrackCount: z.int().positive(),
    tempo: z.number(),
    durationTicks: z.int().nonnegative(),
    warnings: z.array(z.string()),
    analysis: z.object({
      path: z.string(),
      sha256: hex64,
      analyzer: z.literal('src/music analyzeMidi'),
      difficultyEstimate: z.enum(['beginner', 'intermediate', 'advanced']),
      difficultyBasis: z.literal('automatic-estimate'),
      tracks: z.array(z.looseObject({
        trackId: z.string(),
        piano: z.string(),
        handSource: z.enum(['marked', 'estimated', 'unknown']),
        role: z.string(),
        evidence: z.array(z.string()),
      })),
    }),
  }),
  sources: z.array(sourceRecordSchema).min(1),
  rights: z.object({
    effectiveClass: rightsClassSchema,
    basis: z.array(z.string()).min(1),
    conflict: z.boolean(),
    // Each disagreement between sources, including different terms within one class.
    conflicts: z.array(z.string()),
    classes: z.array(rightsClassSchema).min(1),
    conditions: z.array(z.string()),
  }),
  admission: z.object({
    status: z.literal('staged-not-admitted'),
    redistribution: z.literal('not-determined'),
    next: z.string(),
  }),
});
export type Manifest = z.infer<typeof manifestSchema>;
