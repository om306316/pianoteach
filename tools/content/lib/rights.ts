// QA rights and provenance audit. Independent of tools/content/build.ts: it re-derives each file's
// licence from the source's own header, maps licences to permissions, and rejects anything whose
// origin or terms cannot be shown. Bundled = present in content/scores.json; other catalogue
// arrangements are "prepared" (remote) and are audited but never counted as played.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { readJson, root, sha256 } from './derive';
import { PD_SELF, performances, type Performance } from './commonsMidi';
import { melodies } from './midiMelodies';

type Json = Record<string, any>;

// Same vocabulary as licensing-manifest.json provenance.permissions.
export type Permission = 'allowed' | 'allowed_with_conditions' | 'owner_decision' | 'not_allowed';
export type RightsClass = 'public_domain' | 'licensed' | 'original' | 'user_imported' | 'research_only';
// What actually stands behind a file. Only cc_licence is a licence; a designation or dedication is a
// statement by the edition's publisher, and owner_decision means no licence has been applied at all.
export type RightsBasis = 'pd_designation' | 'cc0_dedication' | 'cc_licence' | 'owner_decision' | 'unsupported';
// Whether KeyFlow may bundle the file: refused fails the audit; owner_decision is KeyFlow's own file.
export type ShipBasis = 'allowed' | 'allowed_with_conditions' | 'owner_decision' | 'refused';

export interface LicencePolicy {
  spdx: string | null;
  basis: RightsBasis;
  family: 'public-domain' | 'cc-by' | 'cc-by-sa' | 'restricted' | 'keyflow-original';
  rightsStatus: 'public_domain' | 'licensed' | 'original' | null;
  commercialUse: Permission;
  redistribution: Permission;
  modification: Permission;
  attributionRequired: boolean;
  shareAlike: boolean;
  conditions: string[];
  ship: ShipBasis;
  // Canonical manifest name and URL, and the only source kinds that may state this basis.
  name?: string;
  url?: string;
  sources?: readonly string[];
  note?: string;
}

const ATTRIBUTION = 'Attribution with a link to the licence wherever the file or an adaptation is shared';
const SHARE_ALIKE = 'Adaptations under the same or a compatible licence';
// The licence versions KeyFlow actually supports. Any other version, port or variant is refused.
export const SUPPORTED_LICENCES: Record<string, { basis: RightsBasis; name: string; url: string; shareAlike?: boolean; sources?: readonly string[] }> = {
  'LicenseRef-Public-Domain': { basis: 'pd_designation', name: 'Public Domain', url: 'https://www.mutopiaproject.org/legal.html', sources: ['mutopia-project'] },
  'CC0-1.0': { basis: 'cc0_dedication', name: 'CC0 1.0 Universal Public Domain Dedication', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  'CC-BY-3.0': { basis: 'cc_licence', name: 'Creative Commons Attribution 3.0', url: 'https://creativecommons.org/licenses/by/3.0/' },
  'CC-BY-4.0': { basis: 'cc_licence', name: 'Creative Commons Attribution 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  'CC-BY-SA-2.5': { basis: 'cc_licence', name: 'Creative Commons Attribution-ShareAlike 2.5', url: 'https://creativecommons.org/licenses/by-sa/2.5/', shareAlike: true },
  'CC-BY-SA-3.0': { basis: 'cc_licence', name: 'Creative Commons Attribution-ShareAlike 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0/', shareAlike: true },
  'CC-BY-SA-4.0': { basis: 'cc_licence', name: 'Creative Commons Attribution-ShareAlike 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/', shareAlike: true },
};

// What each rights basis lets KeyFlow do with a file it ships. Anything not supported is refused.
export function licencePolicy(spdx: string | null, source?: string): LicencePolicy {
  const all = (p: Permission) => ({ commercialUse: p, redistribution: p, modification: p });
  if (spdx === null) {
    return {
      spdx, basis: 'owner_decision', family: 'keyflow-original', rightsStatus: 'original', ...all('owner_decision'), attributionRequired: false, shareAlike: false,
      conditions: ['No licence has been applied; granting permissions to others is for the repository owner to decide'], ship: 'owner_decision',
      note: 'KeyFlow-authored file with no licence applied: commercial use, redistribution and modification are the repository owner\'s decision.',
    };
  }
  const known = source === 'commons-midi' && spdx === 'LicenseRef-Public-Domain'
    ? { ...SUPPORTED_LICENCES[spdx], url: PD_SELF, sources: ['commons-midi'] }
    : SUPPORTED_LICENCES[spdx];
  if (known?.basis === 'pd_designation' || known?.basis === 'cc0_dedication') {
    return {
      spdx, basis: known.basis, family: 'public-domain', rightsStatus: 'public_domain', ...all('allowed'), attributionRequired: false, shareAlike: false,
      conditions: [], ship: 'allowed', name: known.name, url: known.url, sources: known.sources,
      note: known.basis === 'pd_designation' ? 'The edition\'s publisher designates it public domain; a statement relied on, not a licence.' : undefined,
    };
  }
  if (known?.basis === 'cc_licence') {
    return {
      spdx, basis: 'cc_licence', family: known.shareAlike ? 'cc-by-sa' : 'cc-by', rightsStatus: 'licensed', ...all('allowed_with_conditions'),
      attributionRequired: true, shareAlike: !!known.shareAlike, conditions: known.shareAlike ? [ATTRIBUTION, SHARE_ALIKE] : [ATTRIBUTION],
      ship: 'allowed_with_conditions', name: known.name, url: known.url,
      note: known.shareAlike ? 'Shipped unmodified (aggregation). KeyFlow never derives arrangements from share-alike files; legal review of app aggregation is advisable.' : undefined,
    };
  }
  const nc = /-NC/.test(spdx);
  const nd = /-ND/.test(spdx);
  return {
    spdx, basis: 'unsupported', family: 'restricted', rightsStatus: null, ...all('not_allowed'), attributionRequired: /^CC-BY/.test(spdx), shareAlike: /-SA/.test(spdx),
    conditions: [], ship: 'refused',
    note: nc ? 'Non-commercial: KeyFlow cannot ship it in a distributed app.' : nd ? 'No-derivatives: hand-separated and tempo-changed practice would adapt it.'
      : `${spdx} is not a supported licence version (supported: ${Object.keys(SUPPORTED_LICENCES).join(', ')}).`,
  };
}

// The licence a source states in its own words, mapped to SPDX. Unrecognised text (including ported
// licences such as "3.0 Germany") maps to null.
export function spdxFromText(text: string | undefined): string | null | undefined {
  if (!text?.trim()) return undefined;
  if (/^\s*public\s+domain\s*$/i.test(text)) return 'LicenseRef-Public-Domain';
  if (/^\s*cc0\b|cc-zero|public domain dedication/i.test(text)) return 'CC0-1.0';
  const cc = /^\s*creative commons attribution(-|\s)?(non-?commercial)?(-|\s)?(share-?alike|no-?derivs|no-?derivatives)?\s*(\d\.\d)(\s+(international|unported|generic))?\s*$/i.exec(text);
  if (!cc) return null;
  const parts = ['CC-BY', cc[2] && 'NC', cc[4] && (/share/i.test(cc[4]) ? 'SA' : 'ND'), cc[5]].filter(Boolean);
  return parts.join('-');
}

const MUTOPIA_KEYS: Record<string, string> = { publicdomain: 'public-domain', cca: 'cc-by', ccasa: 'cc-by-sa' };

// Sources whose files may be bundled, how each is recognised, and which field names its page.
const ALLOWED_SOURCES: Record<string, { files: RegExp; pages: RegExp; page: string; repository: string }> = {
  'mutopia-project': { files: /^https:\/\/www\.mutopiaproject\.org\/ftp\//, pages: /^https:\/\/www\.mutopiaproject\.org\/cgibin\/piece-info\.cgi\?id=\d+$/, page: 'pieceInfoUrl', repository: 'Mutopia Project' },
  'wikimedia-commons': { files: /^https:\/\/upload\.wikimedia\.org\//, pages: /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/, page: 'descriptionUrl', repository: 'Wikimedia Commons' },
  'commons-midi': { files: /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/.+\.midi?$/, pages: /^https:\/\/commons\.wikimedia\.org\/wiki\/File:.+\.midi?$/, page: 'descriptionUrl', repository: 'Wikimedia Commons (live MIDI)' },
  'tagore-swaralipi': {
    files: /^https:\/\/raw\.githubusercontent\.com\/indranilbanerjee\/tagore-swaralipi\/[a-f0-9]{40}\/derived\/midi\/ekla-chalo-re\.mid$/,
    pages: /^https:\/\/github\.com\/indranilbanerjee\/tagore-swaralipi\/blob\/[a-f0-9]{40}\/data\/songs\/ekla-chalo-re\.json$/,
    page: 'pageUrl', repository: 'Swaralipi Corpus',
  },
  'keynata-commons': {
    files: /^https:\/\/raw\.githubusercontent\.com\/carf-coder\/keynata-commons\/[a-f0-9]{40}\/release\/tracks\/(karaoke_\d+)\/\1_guide\.mid$/,
    pages: /^https:\/\/github\.com\/carf-coder\/keynata-commons\/blob\/[a-f0-9]{40}\/release\/tracks\/karaoke_\d+\/metadata\.json$/,
    page: 'pageUrl', repository: 'Keynata Commons',
  },
  'open-score-library': { files: /^https:\/\/musicnotesdir\.com\/files\//, pages: /^https:\/\/musicnotesdir\.com\/piece\//, page: 'pageUrl', repository: 'Open Score Library (musicnotesdir.com)' },
  'internet-archive-scan': { files: /^https:\/\/archive\.org\/download\//, pages: /^https:\/\/archive\.org\/details\//, page: 'recordUrl', repository: 'Internet Archive (scan)' },
  'ndl-scan': { files: /^https:\/\/dl\.ndl\.go\.jp\/api\/iiif\/\d+\/manifest\.json$/, pages: /^https:\/\/dl\.ndl\.go\.jp\/info:ndljp\/pid\/\d+$/, page: 'recordUrl', repository: 'National Diet Library Digital Collections (scan)' },
  noctave: { files: /^https:\/\/noctavepiano\.com\/partitions\/([a-z0-9-]+)\/\1\.mxl$/, pages: /^https:\/\/noctavepiano\.com\/en\/sheet-music\/[a-z0-9-]+\/$/, page: 'pageUrl', repository: 'Noctave (noctavepiano.com)' },
};
const PUBLIC_DOMAIN = ['LicenseRef-Public-Domain', 'CC0-1.0'];
// NDL items QA has reviewed, with the IIIF canvases each transcription may rely on. A new item or frame is refused until reviewed here.
const NDL_ITEMS: Record<string, number[]> = { '857651': [22, 23] };
const NOT_FOR_TRADITIONAL = /anime|game|movie|film|cinema|soundtrack/i;
const PDM = /^https?:\/\/creativecommons\.org\/publicdomain\/mark\/1\.0\/?$/;
const sameUrl = (a: unknown, b: string | undefined) => typeof a === 'string' && !!b && a.replace(/\/?$/, '/') === b.replace(/\/?$/, '/');
const sha1 = (bytes: Uint8Array) => createHash('sha1').update(bytes).digest('hex');
function localFile(path: unknown): Uint8Array | undefined {
  if (typeof path !== 'string' || !/^content\//.test(path) || /(^|[\\/])\.\.([\\/]|$)/.test(path)) return undefined;
  const full = join(root, path);
  return existsSync(full) ? new Uint8Array(readFileSync(full)) : undefined;
}

// Sources that must never supply bundled files. Decisions follow the checked source register
// (docs/CONTENT_LICENSING_REGISTER.md), which holds the inventory and evidence; this list only
// enforces them. A URL match anywhere in a manifest record rejects it, and bundled files must in
// any case come from an allow-listed publisher above, so anything unlisted is also refused.
export const SOURCE_HOLDS = [
  { pattern: /github(usercontent)?\.com\/jkleinne\/PianoSheets/i, source: 'jkleinne/PianoSheets', url: 'https://github.com/jkleinne/PianoSheets/tree/58606f42cfa7e45936c7ebe132993b6f727ccb05', decision: 'Hold: no verified grant.' },
  { pattern: /github(usercontent)?\.com\/qiao\/openpiano/i, source: 'qiao/openpiano', url: 'https://github.com/qiao/openpiano/tree/e868211014a4e4963b6491fc2f164488f46d2d39', decision: 'Mirror: use verified publisher originals, not the mirror chain.' },
  { pattern: /github(usercontent)?\.com\/LaDoger\/music-library/i, source: 'LaDoger/music-library', url: 'https://github.com/LaDoger/music-library/tree/ecb8652209c437b82c4b4cbadddc20044dc82243', decision: 'No blanket approval: use the matched publisher editions, not the collection copies.' },
  { pattern: /adl-piano-midi/i, source: 'lucasnfe/adl-piano-midi', url: 'https://github.com/lucasnfe/adl-piano-midi/tree/bdb483614c25d64794c798a21adde9504eb09719', decision: 'Hold: citation is not permission.' },
  { pattern: /colinraffel\.com\/projects\/lmd|\/lmd_(full|matched|aligned)/i, source: 'Lakh MIDI dataset (via ADL)', url: 'https://colinraffel.com/projects/lmd/', decision: 'Hold: no commercial reuse or adaptation cleared.' },
  { pattern: /ClassicalPianoMIDI-dataset/i, source: 'cheriell/ClassicalPianoMIDI-dataset', url: 'https://github.com/cheriell/ClassicalPianoMIDI-dataset/tree/505aef5e7539ac56cdb4cbc72d08a98bfaf7a208', decision: 'No: this version is for study and research only.' },
  { pattern: /nightingale-ai\/|(^|[/.])mega\.nz([/:?#]|$)/i, source: 'nightingale-ai/midi-data', url: 'https://github.com/nightingale-ai/midi-data/tree/dc8778935091cd07e4dbe6edf24600adc234437e', decision: 'Hold: no verified grant.' },
  { pattern: /(^|[/.@])(musescore\.com|bitmidi\.com|freemidi\.org|onlinesequencer\.net|8notes\.com|musicnotes\.com|sheetmusicplus\.com|flat\.io|noteflight\.com)([/:?#]|$)/i, source: 'User-upload and commercial sheet or MIDI sites', url: null, decision: 'Not a source for bundled files. Users may import files they have the right to use.' },
] as const;

const FORBIDDEN_PREFIX = /^(keyflow-|drill:|import:)/i;
const MEDIA_TYPES = new Set(['audio/midi', 'audio/x-midi', 'application/vnd.recordare.musicxml+xml', 'application/vnd.recordare.musicxml']);

export interface ContentSet {
  catalogue: Json;
  manifest: Json;
  scores: Record<string, string>;
  mutopia: Record<string, Json>;
  commons: Record<string, Json>;
  performances: Performance[];
  osl: Record<string, Json>;
  noctave: Record<string, Json>;
  noctaveLegal: Json | null;
  ndl: Json[];
}

export function loadContentSet(): ContentSet {
  const optional = <T>(path: string, pick: (lock: any) => T, empty: T) => existsSync(join(root, path)) ? pick(readJson(path)) : empty;
  return {
    catalogue: readJson('content/catalogue.json'),
    manifest: readJson('content/licensing-manifest.json'),
    scores: readJson('content/scores.json'),
    mutopia: readJson<{ pieces: Record<string, Json> }>('content/sources/mutopia-lock.json').pieces,
    commons: optional('content/sources/commons-lock.json', lock => lock.files, {}),
    performances: structuredClone(performances),
    osl: optional('content/sources/osl-lock.json', lock => lock.pieces, {}),
    noctave: optional('content/sources/noctave-lock.json', lock => lock.pieces, {}),
    noctaveLegal: optional('content/sources/noctave-lock.json', lock => lock.legalNotice ?? null, null),
    ndl: optional('content/sources/ndl-transcriptions.json', lock => lock.items ?? [], [] as Json[]),
  };
}

export interface RegisterEntry {
  arrangementId: string;
  songId: string;
  work: string;
  category: string;
  composer: string;
  arrangement: string;
  level: number;
  arrangementAuthor: string;
  repository: string;
  originalUrl: string | null;
  sourcePage: string | null;
  format: 'MIDI' | 'MusicXML';
  delivery: 'bundled' | 'prepared';
  rightsClass: RightsClass;
  // Verified provenance (source, bytes, the source's own statement) is separate from the rights basis.
  rightsBasis: RightsBasis;
  ship: ShipBasis;
  licence: { spdx: string | null; name: string; url: string | null };
  attribution: string;
  attributionRequired: boolean;
  commercialUse: Permission;
  redistribution: Permission;
  modification: Permission;
  conditions: string[];
  composition: { basis: 'death-year' | 'traditional' | 'source-statement' | 'cc0-dedication' | 'unresolved'; detail: string };
  uncertainties: string[];
  sha256: string;
  bytes: number;
  verification: 'verified' | 'rejected';
  evidence: string[];
}

export interface Register {
  schemaVersion: 1;
  note: string;
  contentDate: string;
  totals: Json;
  arrangements: RegisterEntry[];
  catalogueOnly: { songs: number; byCategory: Record<string, Record<string, number>> };
  retired: { arrangementId: string; songId: string }[];
  warnings: string[];
}

const urls = (value: unknown): string[] => typeof value === 'string' ? (/^https?:\/\//.test(value) ? [value] : [])
  : Array.isArray(value) ? value.flatMap(urls) : value && typeof value === 'object' ? Object.values(value).flatMap(urls) : [];

export function auditRights(set: ContentSet, previous?: Pick<Register, 'arrangements' | 'retired'>) {
  const failures: string[] = [];
  const warnings: string[] = [];
  function fail<T>(ok: T, message: string): ok is Exclude<T, undefined | null | false | 0 | ''> {
    if (!ok) failures.push(message);
    return !!ok;
  }
  const songs: Json[] = set.catalogue.songs;
  const files: Json[] = set.manifest.files;
  const byId = new Map(files.map(f => [f.arrangementId, f]));
  const derivationSources: Json[] = [...set.manifest.derivationSources ?? [], ...set.manifest.transcriptionSources ?? []];
  const scans: Json[] = set.manifest.scanSources ?? [];
  const pieces = Object.values(set.mutopia);
  const contentYear = Number(String(set.manifest.contentDate ?? '').slice(0, 4)) || new Date().getFullYear();
  const bytesOf = (a: Json) => a.id in set.scores ? new Uint8Array(Buffer.from(set.scores[a.id], 'base64')) : localFile(a.scoreFile?.path);
  // Once the manifest carries provenance records, every file must have one.
  const provenanceRequired = 'contentClasses' in set.manifest || files.some(f => 'provenance' in f);
  const entries: RegisterEntry[] = [];

  const ids = songs.flatMap(s => s.arrangements.map((a: Json) => a.id as string));
  fail(new Set(ids).size === ids.length, 'ids: arrangement ids are not unique');
  for (const id of ids) {
    fail(id.length > 0 && id.length <= 180, `ids: ${id} is longer than 180 characters`);
    fail(!FORBIDDEN_PREFIX.test(id), `ids: ${id} uses a reserved prefix (keyflow-, drill:, import:)`);
  }
  for (const key of Object.keys(set.scores)) fail(ids.includes(key), `bundle: scores.json carries ${key}, which no catalogue arrangement describes`);
  for (const f of files) fail(ids.includes(f.arrangementId), `manifest: ${f.arrangementId} has no catalogue arrangement`);

  for (const song of songs) {
    const status = song.copyright?.status;
    if (status === 'copyrighted' || status === 'unverified') {
      fail(song.arrangements.length === 0 && song.contentStatus === 'user_import_required',
        `copyright: ${song.id} (${status}) offers ${song.arrangements.length} arrangements; it must require a user import`);
      fail(!files.some(f => f.songId === song.id), `copyright: ${song.id} (${status}) has a manifest record`);
    }
    for (const a of song.arrangements as Json[]) {
      const where = a.id;
      const f = byId.get(a.id);
      const delivery = a.id in set.scores ? 'bundled' : 'prepared';
      const evidence: string[] = [];
      const before = failures.length;
      if (!f) {
        fail(false, `${where}: no licensing-manifest record`);
        continue;
      }

      // File identity: what the catalogue promises is what the manifest licensed.
      const sf = a.scoreFile ?? {};
      fail(typeof sf.path === 'string' && sf.path.length > 0 && !sf.path.startsWith('/') && !/(^|[\\/])\.\.([\\/]|$)/.test(sf.path) && !/^[a-z]+:/i.test(sf.path),
        `${where}: scoreFile.path must be a relative content path`);
      fail(/^[0-9a-f]{64}$/.test(sf.sha256 ?? ''), `${where}: scoreFile.sha256 is not a SHA-256`);
      fail(Number.isInteger(sf.bytes) && sf.bytes > 0 && sf.bytes <= 8 * 1024 * 1024, `${where}: scoreFile.bytes must be 1 byte to 8 MiB`);
      fail(MEDIA_TYPES.has(sf.mediaType), `${where}: scoreFile.mediaType ${sf.mediaType} is not MIDI or MusicXML`);
      // The parser chooses unzip from the file name alone, so a compressed MusicXML file must keep its .mxl name and vice versa.
      fail((sf.mediaType === 'application/vnd.recordare.musicxml') === /\.mxl$/i.test(sf.path ?? ''), `${where}: scoreFile.path ${sf.path} and mediaType ${sf.mediaType} disagree on compressed MusicXML (.mxl)`);
      fail(f.sha256 === sf.sha256 && f.bytes === sf.bytes && f.file === sf.path && f.mediaType === sf.mediaType && f.songId === song.id,
        `${where}: manifest file identity differs from the catalogue`);
      if (delivery === 'bundled') {
        const bytes = new Uint8Array(Buffer.from(set.scores[a.id], 'base64'));
        fail(bytes.length === sf.bytes && sha256(bytes) === sf.sha256, `${where}: bundled bytes do not match the recorded SHA-256`);
        evidence.push('Bundled bytes match the recorded SHA-256');
      }

      // Rights basis: only supported licence versions, stated exactly (name, canonical URL, flags).
      const spdx: string | null = f.license?.spdx ?? null;
      const policy = licencePolicy(spdx, f.source?.kind);
      const uncertainties: string[] = [];
      fail(policy.ship !== 'refused', `${where}: ${spdx} is refused (${policy.note})`);
      fail(f.rightsStatus === policy.rightsStatus && a.rightsStatus === f.rightsStatus, `${where}: rights status ${f.rightsStatus} does not match licence ${spdx}`);
      if (policy.ship !== 'refused' && spdx !== null) {
        fail(spdxFromText(f.license?.name) === spdx && sameUrl(f.license?.url, policy.url), `${where}: licence name "${f.license?.name}" or URL ${f.license?.url} does not state ${spdx} (${policy.url})`);
      }
      if (spdx === null) fail(f.license?.url == null, `${where}: a file with no licence names a licence URL (${f.license?.url})`);
      fail(f.license?.attributionRequired === policy.attributionRequired && f.license?.shareAlike === policy.shareAlike,
        `${where}: licence flags (attribution ${f.license?.attributionRequired}, share-alike ${f.license?.shareAlike}) contradict ${spdx ?? 'no licence'}`);
      if (policy.sources) fail(policy.sources.includes(f.source?.kind), `${where}: a ${policy.basis} is accepted only from ${policy.sources.join(', ')}, not ${f.source?.kind ?? 'a file without a source'}`);
      fail(f.verification?.status === 'verified', `${where}: manifest verification is ${f.verification?.status}`);
      fail(typeof f.attribution === 'string' && f.attribution.trim().length > 20, `${where}: attribution text is missing`);
      for (const key of ['commercialUse', 'redistribution', 'modification'] as const) {
        if (key in f) fail(f[key] === policy[key], `${where}: manifest ${key} ${JSON.stringify(f[key])} contradicts ${spdx} (${policy[key]})`);
      }
      const format = /midi/.test(sf.mediaType) ? 'MIDI' : 'MusicXML';
      const conditions = [...policy.conditions];

      // Provenance (the brief's section 6 record) must agree with the file and with this policy.
      const pv = f.provenance;
      if (provenanceRequired && fail(pv && typeof pv === 'object', `${where}: provenance record missing`)) {
        const classes: Record<string, string> = { public_domain: 'public_domain', licensed: 'licensed', original: 'original_keyflow' };
        const expected = classes[policy.rightsStatus ?? ''] ?? '(ineligible)';
        fail(pv.class === expected && a.rightsClass === pv.class, `${where}: provenance class ${pv.class} / catalogue ${a.rightsClass}, licence ${spdx} means ${expected}`);
        fail(typeof pv.originUrl === 'string' && pv.originUrl === a.sourceUrl, `${where}: catalogue sourceUrl ${a.sourceUrl} differs from provenance originUrl ${pv.originUrl}`);
        fail(Object.values(ALLOWED_SOURCES).some(s => s.pages.test(pv.originUrl ?? '')), `${where}: provenance originUrl ${pv.originUrl} is not an allow-listed source page`);
        fail(!f.source || pv.fileUrl === f.source.fileUrl, `${where}: provenance fileUrl ${pv.fileUrl} differs from the source file ${f.source?.fileUrl}`);
        fail((pv.licence?.spdx ?? null) === spdx && a.license === spdx && a.licenseName === f.license?.name && (a.licenseUrl ?? null) === (f.license?.url ?? null),
          `${where}: provenance or catalogue licence differs from the manifest licence ${spdx}`);
        fail(pv.format === format, `${where}: provenance format ${pv.format} is not ${format}`);
        fail(pv.attribution === f.attribution && a.attribution === f.attribution, `${where}: attribution differs between catalogue, manifest and provenance`);
        fail(String(pv.originalWork?.title ?? '').trim() && String(pv.originalWork?.composer ?? '').trim() && String(pv.arrangementAuthor?.name ?? '').trim(),
          `${where}: provenance lacks the original work, composer or arrangement author`);
        fail(pv.verification?.status === 'verified' && pv.verification?.bundledSha256 === sf.sha256, `${where}: provenance verification is not "verified" for these bytes`);
        const p = pv.permissions ?? {};
        for (const key of ['commercialUse', 'redistribution', 'modification'] as const) {
          fail(p[key] === policy[key], `${where}: provenance ${key} "${p[key]}" contradicts ${spdx ?? 'no licence'} (${policy[key]})`);
        }
        fail(p.attributionRequired === policy.attributionRequired && p.shareAlike === policy.shareAlike, `${where}: provenance attribution or share-alike flag contradicts ${spdx}`);
        fail(Array.isArray(p.conditions) && (policy.commercialUse === 'allowed' || p.conditions.length > 0), `${where}: conditional permissions list no conditions`);
        fail(p.basis !== 'public-domain-mark', `${where}: a Public Domain Mark is not a licence and cannot be the basis of KeyFlow's permissions`);
        // A library's Public Domain Mark describes its copy of a print; it is never a worldwide clearance.
        const sp = pv.underlyingSource?.sourcePermissions;
        if (sp?.basis === 'public-domain-mark' || f.source?.kind === 'internet-archive-scan' || f.source?.kind === 'ndl-scan') {
          fail(sp?.basis === 'public-domain-mark' && sp.clearance === 'not_independently_established' && sp.commercialUse !== 'allowed'
            && sp.conditions?.some((c: string) => /not a worldwide/i.test(c)),
          `${where}: the scan's Public Domain Mark must be recorded as the library's statement, not a worldwide clearance`);
          conditions.push('Underlying print: the digitising library\'s Public Domain Mark, not a worldwide clearance');
          uncertainties.push('The underlying print rests on the digitising library\'s Public Domain Mark for its copy; status outside that library\'s jurisdiction was not independently established');
        }
      }
      const composer = f.composer ?? {};
      const traditional = composer.traditional === true || /^traditional/i.test(composer.name ?? '');
      const died = typeof composer.diedYear === 'number' ? composer.diedYear : null;
      const melody = melodies.find(p => p.arrangementId === a.id);
      let composition: RegisterEntry['composition'];
      if (died !== null) {
        // A known death year decides. An old publication date never overrides it.
        fail(died <= contentYear - 71, `${where}: the composer died in ${died}; life + 70 has not expired, and a publication date does not override a known death year`);
        composition = {
          basis: 'death-year', detail: died <= contentYear - 101 ? `Composer died ${died}: life + 70 and life + 100 terms have expired`
            : `Composer died ${died}: life + 70 has expired; not yet where the term is life + 100 (until ${died + 101})`,
        };
      } else if (traditional) {
        composition = { basis: 'traditional', detail: 'Traditional melody; the edition or arrangement is assessed separately' };
      } else if (melody?.source.kind === 'keynata-commons' && f.source?.kind === melody.source.kind && spdx === 'CC0-1.0'
        && melody.songId === song.id && composer.name === melody.source.author && f.source.termsSha256 === melody.source.termsSha256) {
        composition = { basis: 'cc0-dedication', detail: `Keynata Commons dedicated the machine-composed track and MIDI to the public domain: ${melody.source.termsUrl}` };
      } else {
        // An unidentified historical composer: only documented, source-specific evidence (a locked library
        // scan whose record marks the print) is accepted, with its uncertainty. Publication age alone is not evidence.
        const scan = f.source?.kind === 'internet-archive-scan' ? scans.find(s => s.sha256 === f.source.scanSha256) : undefined;
        if (fail(scan && PDM.test(scan.licenceUrl ?? '') && typeof f.compositionStatus?.basis === 'string',
          `${where}: the composer's death year is unknown and no source-specific evidence is locked; publication age alone is not accepted`)) {
          composition = { basis: 'source-statement', detail: `Composer's death year unknown: relies on the digitising library's Public Domain Mark for its copy of the print (${scan?.recordUrl}), not on a term calculation` };
          uncertainties.push('The composer\'s death year is unknown; the composition\'s status was not independently established and is not a worldwide clearance');
        } else {
          composition = { basis: 'unresolved', detail: 'Composer\'s death year unknown and no source-specific evidence' };
        }
      }
      evidence.push(composition.detail);
      if (/not (been )?independently established/i.test(f.compositionStatus?.basis ?? '')) uncertainties.push(f.compositionStatus.basis);

      // Provenance: only allow-listed sources, never a held one.
      for (const url of urls(f)) {
        const hit = SOURCE_HOLDS.find(r => r.pattern.test(url));
        fail(!hit, `${where}: references ${hit?.source} (${url}), which is not a source for bundled files (${hit?.decision})`);
      }
      let author = '';
      let repository = '';
      let originalUrl: string | null = null;
      let sourcePage: string | null = null;
      if (f.source) {
        const allowed = ALLOWED_SOURCES[f.source.kind];
        if (fail(allowed, `${where}: source kind ${f.source.kind} is not on the allow-list (a new origin needs an ALLOWED_SOURCES entry and its own per-file lock check here; no blanket site licence is assumed)`)) {
          repository = allowed.repository;
          originalUrl = f.source.fileUrl;
          sourcePage = f.source[allowed.page] ?? null;
          fail(allowed.files.test(originalUrl ?? '') && allowed.pages.test(sourcePage ?? ''), `${where}: source URLs are not on ${allowed.repository}`);
          fail(typeof f.source.retrievedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(f.source.retrievedAt), `${where}: retrieval date missing`);
        }
        if (f.source.kind === 'mutopia-project') {
          const piece = pieces.find(p => p.mutopiaId === f.source.pieceId);
          if (fail(piece, `${where}: Mutopia piece ${f.source.pieceId} is not in the lock`)) {
            const stated = piece.header?.license || piece.header?.copyright || piece.header?.mutopiacopyright;
            const fromHeader = spdxFromText(stated);
            fail(fromHeader === spdx, `${where}: the piece's own header says "${stated}" (${fromHeader}), the manifest says ${spdx}`);
            fail(MUTOPIA_KEYS[piece.listing?.licenseKey] === policy.family, `${where}: Mutopia listing key ${piece.listing?.licenseKey} disagrees with ${spdx}`);
            fail(piece.sha256 === sf.sha256 && piece.midUrl === f.source.fileUrl, `${where}: lock hash or URL differs from the manifest`);
            evidence.push(`Piece header states "${stated}"; listing key "${piece.listing?.licenseKey}" agrees`, `Retrieved ${piece.retrievedAt} from ${piece.midUrl}`);
            const edition = f.source.edition && f.source.edition !== 'Unknown' ? f.source.edition : 'edition not stated';
            author = `${piece.header?.arranger ? `Arranged by ${piece.header.arranger}; ` : ''}typeset by ${f.source.maintainer ?? piece.header?.maintainer} (${edition})`;
          }
        } else if (f.source.kind === 'tagore-swaralipi' || f.source.kind === 'keynata-commons') {
          if (fail(melody, `${where}: no reviewed MIDI melody`)) {
            const src = melody.source;
            const raw = localFile(src.file);
            fail(Object.entries(src).every(([key, value]) => f.source[key] === value) && src.license === spdx
              && raw && raw.length === src.bytes && sha256(raw) === src.sha256 && pv?.originUrl === src.pageUrl,
            `${where}: MIDI source, music terms or original bytes differ from the reviewed lock`);
            fail(melody.songId === song.id && sf.path === melody.file && sf.sha256 === melody.sha256 && sf.mediaType === 'audio/midi'
              && a.kind === 'midi-melody' && a.derivedFrom?.sha256 === src.sha256 && a.derivedFrom?.sourceUrl === src.fileUrl
              && a.derivedFrom?.track === src.track && pv?.arrangementAuthor?.name === src.author
              && f.derivation?.method === melody.changes && f.attribution === melody.attribution && a.scope === melody.scope,
            `${where}: wrong melody edition, source track, credit or change notice`);
            fail(composer.name === song.composer && (src.kind === 'tagore-swaralipi'
              ? composer.name === 'Rabindranath Tagore' && died === 1941 && f.restrictions?.some((r: string) => /CC BY 4\.0/.test(r))
              : composition.basis === 'cc0-dedication'), `${where}: melody composition or music grant differs from the reviewed edition`);
            author = `${src.author}; KeyFlow right-hand edition`;
            evidence.push(`Original MIDI and track ${src.track} locked to ${src.revision}; ${src.license} for music data: ${src.termsUrl}`, melody.changes);
          }
        } else if (f.source.kind === 'commons-midi') {
          const pin = set.performances.find(p => p.arrangementId === a.id);
          if (fail(pin, `${where}: no reviewed Commons performance`)) {
            const src = pin.source;
            const original = bytesOf(a);
            fail(spdx === 'LicenseRef-Public-Domain' && src.licenceTemplate === 'PD-self' && Number.isInteger(src.pageRevisionId)
              && !!src.author && src.author === src.uploader && Object.entries(src).every(([k, v]) => f.source[k] === v)
              && f.attribution.includes(src.author) && pv?.arrangementAuthor?.name === src.author && pv.arrangementAuthor.role === 'performer',
            `${where}: performer, uploader or PD-self revision differs from the reviewed Commons file`);
            fail(pin.songId === song.id && pin.file === sf.path && sf.mediaType === 'audio/midi' && !f.derivation
              && pin.bytes === sf.bytes && pin.sha256 === sf.sha256 && pin.sha1 === f.source.fileSha1
              && original && sha1(original) === pin.sha1 && sha256(original) === pin.sha256,
            `${where}: original Commons MIDI does not match the performance lock`);
            const score = pieces.find(p => p.infoUrl === src.scoreUrl && p.songId === song.id);
            fail(score?.listing.licenseKey === 'publicdomain' && spdxFromText(score.header?.license) === spdx,
              `${where}: performance does not cite the locked public-domain score`);
            author = `${src.author} (live piano performance)`;
            evidence.push(`Commons revision ${src.pageRevisionId}: performer and uploader ${src.author}, PD-self; score ${src.scoreUrl}`,
              `Original MIDI matches publisher SHA-1 and reviewed SHA-256 (${src.retrievedAt})`);
          }
        } else if (f.source.kind === 'wikimedia-commons') {
          const lock = Object.values(set.commons).find(c => c.descriptionUrl === f.source.descriptionUrl);
          if (fail(lock, `${where}: Commons file ${f.source.commonsTitle} is not in the Commons lock`)) {
            fail(/cc-zero|cc0/i.test(lock.licence?.template ?? '') && spdxFromText(lock.licence?.name) === spdx && spdx === 'CC0-1.0',
              `${where}: Commons licence ${lock.licence?.name} (${lock.licence?.template}) does not support ${spdx}`);
            fail(lock.fileUrl === f.source.fileUrl && lock.sha256 === f.source.fileSha256 && lock.sha1 === f.source.fileSha1,
              `${where}: Commons lock file, SHA-256 or SHA-1 differs from the manifest`);
            const pdf = localFile(lock.file);
            fail(pdf && sha256(pdf) === lock.sha256 && sha1(pdf) === lock.sha1, `${where}: the retrieved Commons file does not match the SHA-1 Commons reports`);
            const from = f.derivation?.from;
            if (from) {
              const ly = localFile(from.file);
              fail(from.file === lock.lilypondFile && from.sha256 === lock.lilypondSha256 && ly && sha256(ly) === from.sha256 && from.license === 'CC0-1.0',
                `${where}: conversion source ${from.file} is not the author's locked CC0 LilyPond file`);
            }
            evidence.push(`Commons page licence template ${lock.licence?.template}; revision ${lock.pageRevisionId}`, `Retrieved file matches the SHA-1 Commons reports (${lock.retrievedAt})`);
          }
          author = `${f.source.author} (Wikimedia Commons engraving)${f.kind === 'transcription' ? '; converted note for note to MusicXML by KeyFlow' : ''}`;
        } else if (f.source.kind === 'open-score-library') {
          const lock = Object.values(set.osl).find(p => p.arrangementId === a.id);
          if (fail(lock, `${where}: Open Score Library piece is not in content/sources/osl-lock.json`)) {
            fail(spdx === 'CC0-1.0' && spdxFromText(lock.pageLicense) === 'CC0-1.0' && /\bCC0\b/.test(lock.headerRights ?? '') && /publicdomain\/zero\/1\.0/.test(lock.licenseUrl ?? ''),
              `${where}: page "${lock.pageLicense}" and header "${lock.headerRights}" do not both state CC0 1.0`);
            fail(lock.sha256 === sf.sha256 && lock.fileUrl === f.source.fileUrl && lock.pageUrl === f.source.pageUrl, `${where}: Open Score Library lock hash or URLs differ from the manifest`);
            const text = bytesOf(a) && new TextDecoder().decode(bytesOf(a)!);
            if (text) {
              fail(/<rights\b[^>]*>[^<]*\bCC0\b[^<]*<\/rights>/.test(text), `${where}: the MusicXML <rights> element does not state CC0`);
              fail(!/<source\b|musescore/i.test(text), `${where}: the file names a third-party source`);
            }
            evidence.push(`Page states "${lock.pageLicense}"; file header states CC0 1.0`, `Retrieved ${lock.retrievedAt} from ${lock.fileUrl}`);
          }
          author = `${f.source.arranger} (CC0 easy-piano arrangement, revision ${f.source.revision}; operator not individually named)`;
          warnings.push(`${where}: Open Score Library is a single-operator site; its CC0 statement is relied on (page and file header agree)`);
        } else if (f.source.kind === 'internet-archive-scan') {
          author = `KeyFlow reviewed transcription of the print: ${f.source.printEdition}`;
        } else if (f.source.kind === 'noctave') {
          // Noctave only: the shipped .mxl must be the locked file, and its own <rights> element, the recorded
          // page statement and the manifest must name the same supported licence (and, for CC BY, the same credit).
          const src = f.source;
          const lock = set.noctave[a.id];
          const label = ({ 'CC0-1.0': 'CC0 1.0', 'CC-BY-4.0': 'CC BY 4.0' } as Record<string, string>)[spdx ?? ''];
          fail(label, `${where}: Noctave editions are accepted only under CC0 1.0 or CC BY 4.0, not ${spdx}`);
          fail(set.noctaveLegal?.url === 'https://noctavepiano.com/en/legal-notice/' && /each keeps its licen[cs]e/i.test(set.noctaveLegal?.statement ?? '') && src.legalNoticeUrl === set.noctaveLegal?.url,
            `${where}: Noctave's legal notice keeping catalogue scores under their own licence is not recorded`);
          if (fail(lock, `${where}: Noctave edition is not in content/sources/noctave-lock.json`)) {
            fail(lock.sha256 === sf.sha256 && lock.bytes === sf.bytes && lock.file === sf.path && lock.fileUrl === src.fileUrl && lock.pageUrl === src.pageUrl && lock.license === spdx
              && lock.headerRights === src.headerRights && (lock.credit ?? null) === (src.credit ?? null) && lock.pageLicense === src.pageLicense,
            `${where}: Noctave lock hash, URLs, licence or statements differ from the manifest`);
            const slug = /\/partitions\/([a-z0-9-]+)\//.exec(src.fileUrl ?? '')?.[1];
            fail(slug && lock.slug === slug && src.pageUrl === `https://noctavepiano.com/en/sheet-music/${slug}/`, `${where}: Noctave page and file are not the same edition (${src.pageUrl}, ${src.fileUrl})`);
            let rights: string | undefined;
            try {
              const zip = unzipSync(bytesOf(a) ?? new Uint8Array());
              const rootFile = /full-path="([^"]+)"/.exec(strFromU8(zip['META-INF/container.xml'] ?? new Uint8Array()))?.[1];
              const score = rootFile === lock.rootFile && rootFile ? zip[rootFile] : undefined;
              const xml = score && sha256(score) === lock.rootSha256 ? strFromU8(score) : undefined;
              rights = xml && /<rights\b[^>]*>([\s\S]*?)<\/rights>/.exec(xml)?.[1].trim().replace(/&amp;/g, '&');
            } catch { /* reported below */ }
            fail(rights !== undefined, `${where}: the shipped .mxl does not unzip to the locked root score (${lock.rootFile}, SHA-256 ${lock.rootSha256})`);
            if (rights !== undefined && label) {
              fail(rights === lock.headerRights && rights.startsWith(`Noctave edition, ${label} (${policy.url})`), `${where}: the file's own <rights> "${rights.slice(0, 80)}" does not state ${label} as locked`);
              fail(new RegExp(`^These files are under (the )?${label.replace(/\./g, '\\.')}\\b`).test(lock.pageLicense ?? ''), `${where}: the recorded page statement "${lock.pageLicense}" does not state ${label}`);
            }
            if (spdx === 'CC-BY-4.0') {
              const credit: string = src.credit ?? '';
              fail(credit && rights?.includes(`Attribution: ${credit}.`) && lock.pageLicense.includes(`“${credit}”`) && f.attribution.includes(credit)
                && f.attribution.includes(src.pageUrl) && f.attribution.includes(policy.url!),
              `${where}: CC BY needs the exact credit in the file, on the page and in the attribution, with the edition and licence links`);
            } else fail(!src.credit, `${where}: a CC0 Noctave record carries a credit`);
            evidence.push(`Shipped .mxl unzips to the locked root score; its <rights> states ${label}`, `Page statement recorded ${lock.retrievedAt}: "${lock.pageLicense.slice(0, 60)}…"`);
          }
          const upstream = src.upstream;
          if (upstream?.license) {
            const up = licencePolicy(upstream.license);
            const compatible = spdx === 'CC0-1.0' ? ['pd_designation', 'cc0_dedication'].includes(up.basis) : up.ship !== 'refused' && !up.shareAlike;
            fail(compatible, `${where}: upstream ${upstream.kind} licence ${upstream.license} does not allow a ${spdx} edition`);
          }
          // Narrow: records only that Noctave names a user-uploaded MuseScore transcription as a reference. The
          // shipped file is Noctave's, under Noctave's own licence; nothing is taken from MuseScore.
          if (/musescore/i.test(`${upstream?.readWith ?? ''} ${src.headerRights ?? ''}`)) {
            uncertainties.push('Noctave states this edition was read against a user-uploaded MuseScore transcription; KeyFlow relies on Noctave\'s own licence for the shipped file and did not verify that upload');
          }
          fail(src.scope && a.scope === src.scope && f.restrictions?.some((r: string) => /never describe/i.test(r) && r.includes(src.scope)),
            `${where}: the edition's scope is not stated in the catalogue and the restrictions`);
          fail(f.restrictions?.some((r: string) => /only the MXL/i.test(r)), `${where}: restrictions do not say that only the MXL file is licensed`);
          author = `${src.arranger} (piano edition${upstream ? `, after ${upstream.kind === 'mutopia-project' ? `Mutopia Project ${upstream.pieceId} (${upstream.maintainer}, ${upstream.license})` : upstream.edition ?? upstream.kind}` : ''})`;
        }
      }

      if (policy.family === 'keyflow-original') {
        if (!f.source) repository = 'KeyFlow';
        const from = f.derivation?.from;
        const scan = from?.kind === 'internet-archive-scan' ? scans.find(s => s.sha256 === from.sha256) : undefined;
        if (scan) {
          // A transcription of a scanned print: the print carries the library's Public Domain Mark.
          const pdf = localFile(scan.file);
          fail(PDM.test(scan.licenceUrl ?? '') && /public domain mark 1\.0/i.test(scan.licenceName ?? '') && PDM.test(f.source?.scanLicenceUrl ?? ''),
            `${where}: the scanned print is not marked Public Domain Mark 1.0`);
          fail(f.source?.kind === 'internet-archive-scan' && f.source.fileUrl === scan.fileUrl && f.source.scanSha256 === scan.sha256 && f.source.scanSha1 === scan.sha1,
            `${where}: the transcription's source differs from the locked scan`);
          fail(pdf && sha256(pdf) === scan.sha256 && sha1(pdf) === scan.sha1, `${where}: the scan does not match the SHA-1 the Internet Archive reports`);
          const notes = f.derivation?.reviewNotes;
          const reviewed = notes && localFile(notes.file);
          fail(reviewed && sha256(reviewed) === notes.sha256, `${where}: review notes ${notes?.file} are missing or changed`);
          fail(from.file === scan.file && from.license === null, `${where}: derivation must name the locked scan and claim no licence of its own`);
          evidence.push(`Print marked "${scan.licenceName}" by the digitising library (its statement about its copy, not a licence)`, 'Locked scan bytes match the SHA-1 the Internet Archive reported at retrieval', 'Reviewed transcription; review notes hash recorded');
          sourcePage = f.source?.recordUrl ?? null;
          originalUrl = f.source?.fileUrl ?? null;
          repository = 'Internet Archive (scan) → KeyFlow transcription';
        } else if (from?.kind === 'ndl-scan') {
          // NDL only: a reviewed KeyFlow transcription of a print the National Diet Library marks PDM, checked against the
          // locked IIIF frames, IIIF manifest, item and OAI records of a reviewed PID. The PDM is the library's statement.
          const src = f.source ?? {};
          const item = set.ndl.find(i => i.arrangementId === a.id);
          const record = scans.find(x => x.kind === 'ndl-scan' && x.recordUrl === src.recordUrl);
          const pid = /^https:\/\/dl\.ndl\.go\.jp\/info:ndljp\/pid\/(\d+)$/.exec(src.recordUrl ?? '')?.[1] ?? '';
          if (fail(src.kind === 'ndl-scan' && item && record && pid, `${where}: NDL transcription is not in content/sources/ndl-transcriptions.json with a matching ndl-scan record`) && item && record) {
            const ndl = item.ndl ?? {};
            const frames: Json[] = ndl.frames ?? [];
            fail(NDL_ITEMS[pid] && JSON.stringify(frames.map(x => x.canvas)) === JSON.stringify(NDL_ITEMS[pid]),
              `${where}: NDL item ${pid} canvases ${frames.map(x => x.canvas).join(', ')} have not been reviewed by QA`);
            fail(ndl.pid === pid && src.pid === pid && record.pid === pid && ndl.itemUrl === src.recordUrl && src.fileUrl === ndl.records?.manifest?.url
              && src.fileUrl === `https://dl.ndl.go.jp/api/iiif/${pid}/manifest.json` && a.sourceUrl === src.recordUrl, `${where}: NDL PID or URLs differ between source, scan record, lock and catalogue`);
            fail(item.sha256 === sf.sha256 && item.bytes === sf.bytes && item.file === sf.path, `${where}: transcription hash differs from the NDL lock`);
            for (const r of [...frames, ...Object.values(ndl.records ?? {}) as Json[], item.review ?? {}]) {
              const b = localFile(r.file);
              fail(b && b.length === r.bytes && sha256(b) === r.sha256, `${where}: ${r.file} is missing or differs from its locked size and SHA-256`);
            }
            const key = (list: Json[] | undefined) => JSON.stringify((list ?? []).map(x => [x.url, x.sha256]));
            fail(key(src.frames) === key(frames) && key(from.frames) === key(frames) && key(record.frames) === key(frames) && key(a.derivedFrom?.frames) === key(frames)
              && a.derivedFrom?.scanUrl === src.recordUrl, `${where}: frames differ between the lock, the manifest record, the derivation and the catalogue`);
            const json = (path: string | undefined) => { try { return JSON.parse(new TextDecoder().decode(localFile(path))); } catch { return undefined; } };
            const iiif = json(ndl.records?.manifest?.file);
            fail(iiif?.['@id'] === ndl.records?.manifest?.url && iiif?.metadata?.find((m: Json) => m.label === 'Access Restrictions')?.value === 'PDM' && /National Diet Library/.test(iiif?.attribution ?? ''),
              `${where}: the locked IIIF manifest does not mark item ${pid} PDM`);
            const library = json(ndl.records?.item?.file)?.item;
            fail(library?.rights?.code === 'pdm' && library?.permission?.type === 'internet', `${where}: the locked NDL item record is not rights pdm with internet permission`);
            const contents: Json[] = library?.contentsBundles?.[0]?.contents ?? [];
            for (const frame of frames) {
              const jpg = localFile(frame.file);
              fail(jpg && jpg[0] === 0xff && jpg[1] === 0xd8 && jpg[2] === 0xff, `${where}: ${frame.file} is not a JPEG`);
              fail(frame.imageId === `R${String(frame.canvas).padStart(7, '0')}` && frame.url === `https://dl.ndl.go.jp/api/iiif/${pid}/${frame.imageId}/full/full/0/default.jpg`,
                `${where}: frame ${frame.url} is not canvas ${frame.canvas} of item ${pid}`);
              const canvas = iiif?.sequences?.[0]?.canvases?.[frame.canvas - 1];
              const image = canvas?.images?.[0]?.resource;
              fail(canvas?.label === String(frame.canvas) && image?.['@id'] === frame.url && image?.width === frame.width && image?.height === frame.height,
                `${where}: canvas ${frame.canvas} of the IIIF manifest is not ${frame.url} at ${frame.width}×${frame.height}`);
              const entry = contents.find(e => e.originalFileName === frame.itemContentFile);
              fail(entry && (entry.permission?.type ?? null) === null, `${where}: item content ${frame.itemContentFile} is missing or carries its own permission`);
            }
            const oai = localFile(ndl.records?.oai?.file);
            const oaiText = oai ? new TextDecoder().decode(oai) : '';
            fail(/<dcterms:rights>PDM<\/dcterms:rights>/.test(oaiText) && oaiText.includes(`info:ndljp/pid/${pid}`), `${where}: the locked OAI record does not say PDM for item ${pid}`);
            const rights = { itemRightsCode: 'pdm', itemPermissionType: 'internet', manifestAccessRestrictions: 'PDM', oaiRights: 'PDM' };
            fail(Object.entries(rights).every(([k, v]) => ndl.rights?.[k] === v && src.ndlRights?.[k] === v && record.rights?.[k] === v), `${where}: recorded NDL rights summary differs from pdm / internet / PDM`);
            fail(from.file === null && from.license === null && f.derivation?.reviewNotes?.sha256 === item.review?.sha256 && item.review?.status === 'verified melody transcription',
              `${where}: derivation must name the reviewed frames, claim no licence of its own and carry the locked review notes`);
            fail(f.restrictions?.some((r: string) => /Credit the National Diet Library/.test(r)) && f.restrictions?.some((r: string) => /not .*worldwide/i.test(r) || /worldwide copyright clearance/i.test(r))
              && f.attribution.includes(src.recordUrl) && /National Diet Library/.test(f.attribution), `${where}: the NDL credit, record link or not-a-clearance restriction is missing`);
            fail(!(song.collections ?? []).some((c: string) => NOT_FOR_TRADITIONAL.test(c)) && !('medium' in song), `${where}: ${song.id} is placed in an anime, game or film collection or given a medium`);
            fail(a.sourceTempo === null && a.keySignature === item.expected?.keySignature, `${where}: catalogue adds a tempo or key the print does not have`);
            if (src.scanClearanceNote) uncertainties.push(src.scanClearanceNote);
            conditions.push('Credit the National Diet Library as the source (NDL reuse terms)');
            evidence.push(`NDL item ${pid}: item record rights pdm / internet, IIIF manifest and OAI record say PDM (the library's statement about its print, not a licence)`,
              `IIIF canvases ${frames.map(x => x.canvas).join(' and ')} locked by size and SHA-256; reviewed transcription; review notes hash recorded`);
          }
          sourcePage = src.recordUrl ?? null;
          originalUrl = src.fileUrl ?? null;
          repository = 'National Diet Library (scan) → KeyFlow transcription';
        } else if (fail(from && PUBLIC_DOMAIN.includes(from.license), `${where}: KeyFlow arrangements may derive only from public-domain sources`)) {
          const src = derivationSources.find(d => d.file === from.file) ?? files.find(x => x.file === from.file);
          const srcLicence = src && (typeof src.license === 'string' ? src.license : src.license?.spdx);
          fail(src && src.sha256 === from.sha256 && srcLicence === from.license, `${where}: derivation source ${from.file} is not recorded with that hash and licence`);
          fail(existsSync(join(root, from.file)), `${where}: derivation source ${from.file} is missing`);
          if (from.kind === 'mutopia-project') {
            const sourceLock = pieces.find(p => p.mutopiaId === from.pieceId);
            const stated = sourceLock?.header?.license || sourceLock?.header?.copyright || sourceLock?.header?.mutopiacopyright;
            fail(spdxFromText(stated) === 'LicenseRef-Public-Domain', `${where}: derivation source header says "${stated}"`);
            evidence.push(`Derived mechanically from Mutopia piece ${from.pieceId} ("${stated}")`);
          } else if (from.kind === 'open-score-library') {
            const base = files.find(x => x.arrangementId === from.arrangementId);
            fail(base && base.file === from.file && base.license?.spdx === 'CC0-1.0', `${where}: derivation source ${from.arrangementId} is not a CC0 Open Score Library file in the manifest`);
            evidence.push(`Derived mechanically from the CC0 Open Score Library arrangement ${from.arrangementId}`);
          }
          sourcePage = from.pieceInfoUrl ?? from.pageUrl ?? null;
        }
        fail(f.restrictions?.some((r: string) => /never describe/i.test(r)), `${where}: a KeyFlow arrangement lacks the "never describe as authentic" restriction`);
        if (!author) author = `KeyFlow (${f.derivation?.method?.split(' (')[0] ?? 'mechanical derivation'})`;
      } else if (!f.source) {
        fail(false, `${where}: a file without a source must be a KeyFlow original`);
      }
      if (/not (been )?independently established/i.test(f.compositionStatus?.basis ?? '')) warnings.push(`${where}: rights caveat: ${f.compositionStatus.basis}`);
      if (policy.note && policy.family !== 'public-domain') warnings.push(`${where}: ${policy.note}`);
      for (const w of f.verification?.parserWarnings ?? []) warnings.push(`${where}: parser warning "${w}"`);

      const rejected = failures.length > before;
      entries.push({
        arrangementId: a.id, songId: song.id, work: song.title, category: song.category, composer: composer.name ?? song.composer ?? '',
        arrangement: a.title, level: a.level, arrangementAuthor: author, repository, originalUrl, sourcePage,
        format, delivery,
        rightsClass: (policy.rightsStatus ?? 'research_only') as RightsClass,
        rightsBasis: policy.basis, ship: policy.ship,
        licence: { spdx, name: f.license?.name ?? '', url: f.license?.url ?? null },
        attribution: f.attribution, attributionRequired: policy.attributionRequired,
        commercialUse: policy.commercialUse, redistribution: policy.redistribution, modification: policy.modification, conditions,
        composition, uncertainties: [...new Set(uncertainties)],
        sha256: sf.sha256, bytes: sf.bytes, verification: rejected ? 'rejected' : 'verified', evidence,
      });
    }
  }

  // Imports stay on the device; nothing in the manifest may claim to be one.
  for (const f of files) fail(!/import|user/i.test(f.source?.kind ?? '') && !/^import:/i.test(f.arrangementId), `${f.arrangementId}: a user import appears in the manifest`);
  if (!provenanceRequired) warnings.push('manifest: no provenance records (content predates the provenance schema); release QA requires them');

  // Arrangement ids are immutable: a registered id keeps its song, and a retired id is never reused.
  const retired = [...previous?.retired ?? []];
  for (const old of previous?.arrangements ?? []) {
    const now = entries.find(e => e.arrangementId === old.arrangementId);
    if (now) fail(now.songId === old.songId, `ids: ${old.arrangementId} moved from ${old.songId} to ${now.songId}`);
    else if (!retired.some(r => r.arrangementId === old.arrangementId)) {
      retired.push({ arrangementId: old.arrangementId, songId: old.songId });
      warnings.push(`ids: ${old.arrangementId} was removed and is now retired`);
    }
    if (now && now.sha256 !== old.sha256) warnings.push(`${old.arrangementId}: file changed under the same id`);
  }
  for (const r of retired) {
    const now = entries.find(e => e.arrangementId === r.arrangementId);
    fail(!now || now.songId === r.songId, `ids: retired ${r.arrangementId} was reused for ${now?.songId}`);
  }
  retired.sort((a, b) => a.arrangementId.localeCompare(b.arrangementId));
  entries.sort((a, b) => a.arrangementId.localeCompare(b.arrangementId));

  const count = <T extends string>(list: RegisterEntry[], key: (e: RegisterEntry) => T) =>
    list.reduce<Record<string, number>>((acc, e) => ({ ...acc, [key(e)]: (acc[key(e)] ?? 0) + 1 }), {});
  const verified = entries.filter(e => e.verification === 'verified');
  const catalogueOnly = songs.filter(s => s.arrangements.length === 0);
  const byCategory: Record<string, Record<string, number>> = {};
  for (const s of catalogueOnly) {
    const bucket = byCategory[s.category] ??= {};
    bucket[s.copyright?.status ?? 'unknown'] = (bucket[s.copyright?.status ?? 'unknown'] ?? 0) + 1;
  }
  const register: Register = {
    schemaVersion: 1,
    note: 'Generated by tools/content/qa.ts from content/catalogue.json, content/licensing-manifest.json, content/scores.json and the source locks. Do not edit.',
    contentDate: set.manifest.contentDate,
    totals: {
      songs: songs.length, playableSongs: songs.filter(s => s.arrangements.some((a: Json) => a.id in set.scores)).length,
      arrangements: entries.length, bundled: entries.filter(e => e.delivery === 'bundled').length, prepared: entries.filter(e => e.delivery === 'prepared').length,
      sourceVerified: verified.length, rejected: entries.length - verified.length,
      // Only cc_licence entries are licences. Designations, dedications and owner-decision originals are counted apart.
      byRightsBasis: count(entries, e => e.rightsBasis),
      conditionalLicencesVerified: verified.filter(e => e.rightsBasis === 'cc_licence').length,
      ownerDecisions: entries.filter(e => e.ship === 'owner_decision').length,
      withUncertainties: entries.filter(e => e.uncertainties.length).length,
      byRightsClass: { ...count(entries, e => e.rightsClass), user_imported: 0, research_only: 0 },
      byLicence: count(entries, e => e.licence.spdx ?? 'KeyFlow original (no licence applied)'),
      byRepository: count(entries, e => e.repository),
      attributionRequired: entries.filter(e => e.attributionRequired).length,
      catalogueOnlySongs: catalogueOnly.length,
      withProvenance: files.filter(f => f.provenance).length,
      heldSources: SOURCE_HOLDS.length,
    },
    arrangements: entries,
    catalogueOnly: { songs: catalogueOnly.length, byCategory },
    retired,
    warnings: [...new Set(warnings)].sort(),
  };
  return { register, failures, warnings };
}
