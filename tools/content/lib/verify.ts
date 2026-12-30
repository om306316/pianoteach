// Verifies the bundled repertoire content end to end. Used by verify.test.ts and verify.ts.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { parseMusicFile } from '../../../src/music';
import { analyze, assignHands, barLength, levelFromMetrics, loadModel, type HandAssignment } from './analyze';
import { derive, loadLock, loadOslLock, mutopiaSource, oslSource, parseFile, readJson, root, type LockPiece, type Recipe } from './derive';
import { buildTranscription, type CommonsLock } from '../transcribe';
import { PD_SELF, performances } from './commonsMidi';
import { matchesMelody, melodies } from './midiMelodies';

type Json = Record<string, any>;

const DIFFICULTIES = ['very_easy', 'easy', 'beginner', 'intermediate', 'advanced', 'performance'];
const SIX_BRIEF_CATEGORIES = ['classical', 'romantic_emotional', 'cinematic', 'bollywood', 'modern_pop', 'anime_game'];
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

// What each permission basis must look like. A flag is plain "allowed" only when nothing conditions it; otherwise it is
// "allowed_with_conditions" and the conditions that apply are listed beside it.
const PERMISSION_RULES: Record<string, { flag: string; attributionRequired: boolean; shareAlike: boolean; conditions: RegExp[] }> = {
  'cc0': { flag: 'allowed', attributionRequired: false, shareAlike: false, conditions: [] },
  'public-domain': { flag: 'allowed', attributionRequired: false, shareAlike: false, conditions: [] },
  'cc-by': { flag: 'allowed_with_conditions', attributionRequired: true, shareAlike: false, conditions: [/^Give attribution/] },
  'cc-by-sa': { flag: 'allowed_with_conditions', attributionRequired: true, shareAlike: true, conditions: [/^Give attribution/, /same or a compatible licence/] },
  'public-domain-mark': { flag: 'allowed_with_conditions', attributionRequired: false, shareAlike: false, conditions: [/not a licence and not a worldwide copyright clearance/, /not independently established/] },
  'owner-decision': { flag: 'owner_decision', attributionRequired: false, shareAlike: false, conditions: [/repository owner/] },
};

export const permissionBasisFor = (spdx: string | null | undefined): string | undefined =>
  spdx === 'CC0-1.0' ? 'cc0' : spdx === 'LicenseRef-Public-Domain' ? 'public-domain'
    : /^CC-BY-SA-\d/.test(spdx ?? '') ? 'cc-by-sa' : /^CC-BY-\d/.test(spdx ?? '') ? 'cc-by' : undefined;

/** Problems with one permissions record, judged against the basis it should have. Empty when the flags and their conditions agree. */
export function permissionProblems(perm: Json | undefined, expectedBasis: string | undefined): string[] {
  const rule = expectedBasis ? PERMISSION_RULES[expectedBasis] : undefined;
  if (!perm || !rule) return [`no permission record or no rule for basis ${expectedBasis}`];
  const problems: string[] = [];
  const conditions: unknown = perm.conditions;
  if (perm.basis !== expectedBasis) problems.push(`basis ${perm.basis}, expected ${expectedBasis}`);
  for (const flag of ['commercialUse', 'redistribution', 'modification']) {
    if (perm[flag] !== rule.flag) problems.push(`${flag} is ${perm[flag]}, expected ${rule.flag}`);
  }
  if (perm.attributionRequired !== rule.attributionRequired) problems.push('attributionRequired disagrees with the basis');
  if (perm.shareAlike !== rule.shareAlike) problems.push('shareAlike disagrees with the basis');
  if (!Array.isArray(conditions) || !conditions.every(c => typeof c === 'string' && c.length > 0)) return [...problems, 'conditions is not a list of statements'];
  if ((conditions.length > 0) !== (rule.flag !== 'allowed')) problems.push(rule.flag === 'allowed' ? 'unconditional permission lists conditions' : 'conditional permission lists no conditions');
  for (const pattern of rule.conditions) if (!conditions.some(c => pattern.test(c as string))) problems.push(`missing condition ${pattern}`);
  if (expectedBasis === 'public-domain-mark' && perm.clearance !== 'not_independently_established') problems.push('Public Domain Mark is not scoped as a library statement');
  return problems;
}

const NOCTAVE_LICENCES: Record<string, { url: string; rightsStatus: string; header: string; page: RegExp; upstreams: string[] }> = {
  'CC0-1.0': { url: 'https://creativecommons.org/publicdomain/zero/1.0/', rightsStatus: 'public_domain', header: 'Noctave edition, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/).',
    page: /^These files are under CC0 1\.0/, upstreams: ['LicenseRef-Public-Domain', 'CC0-1.0'] },
  'CC-BY-4.0': { url: 'https://creativecommons.org/licenses/by/4.0/', rightsStatus: 'licensed', header: 'Noctave edition, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).',
    page: /^These files are under the CC BY 4\.0 licence/, upstreams: ['LicenseRef-Public-Domain', 'CC0-1.0', 'CC-BY-4.0'] },
};

/** Problems with one Noctave manifest record, judged against its lock entry. Empty when the page, file header, licence, credit and scope agree. */
export function noctaveProblems(f: Json, lockEntry: Json | undefined): string[] {
  const src = f.source ?? {};
  const rule = NOCTAVE_LICENCES[f.license?.spdx];
  if (src.kind !== 'noctave') return ['source is not a Noctave edition'];
  if (!rule) return [`unsupported licence ${f.license?.spdx}`];
  const problems: string[] = [];
  if (!lockEntry) problems.push('not in noctave-lock.json');
  else if (lockEntry.sha256 !== f.sha256 || lockEntry.file !== f.file || lockEntry.fileUrl !== src.fileUrl || lockEntry.license !== f.license.spdx
    || lockEntry.headerRights !== src.headerRights || (lockEntry.credit ?? null) !== (src.credit ?? null)) problems.push('record differs from the lock');
  if (!/^https:\/\/noctavepiano\.com\/en\/sheet-music\/[a-z0-9-]+\/$/.test(src.pageUrl ?? '')) problems.push('page URL is not an HTTPS Noctave piece page');
  if (!/^https:\/\/noctavepiano\.com\/partitions\/([a-z0-9-]+)\/\1\.mxl$/.test(src.fileUrl ?? '')) problems.push('file URL is not the HTTPS Noctave MXL of the piece');
  if (src.legalNoticeUrl !== 'https://noctavepiano.com/en/legal-notice/' || !src.legalNoticeUpdated) problems.push('legal notice not recorded');
  if (src.arranger !== 'Noctave') problems.push('arranger is not Noctave');
  if (f.license.url !== rule.url || src.licenseUrl !== rule.url || f.rightsStatus !== rule.rightsStatus) problems.push('licence URL or rights status disagrees with the licence');
  if (!src.headerRights?.startsWith(rule.header)) problems.push('file rights field does not state the licence');
  if (!rule.page.test(src.pageLicense ?? '')) problems.push('page does not state the licence');
  if (f.license.spdx === 'CC-BY-4.0') {
    const credit: string = src.credit ?? '';
    if (!credit) problems.push('CC BY credit missing');
    else {
      if (!src.headerRights.includes(`Attribution: ${credit}.`) || !src.pageLicense.includes(`crediting “${credit}”`)) problems.push('credit differs between page and file');
      if (!f.attribution.includes(credit) || !f.attribution.includes(src.pageUrl) || !f.attribution.includes(rule.url)) problems.push('attribution lacks the exact credit, the edition link or the licence link');
    }
    if (f.license.attributionRequired !== true || f.license.shareAlike !== false) problems.push('CC BY flags are wrong');
  } else if (src.credit) problems.push('a CC0 record carries a CC BY credit');
  if (src.upstream && !rule.upstreams.includes(src.upstream.license ?? 'LicenseRef-Public-Domain')) problems.push(`upstream licence ${src.upstream.license} does not allow ${f.license.spdx}`);
  if (!src.scope || !f.restrictions?.some((r: string) => /never describe/i.test(r) && r.includes(src.scope))) problems.push('scope is not stated in the restrictions');
  if (!f.restrictions?.some((r: string) => /app, artwork, recordings and page text are not/.test(r))) problems.push('restrictions do not exclude the protected app, art and text');
  if (!src.retrievedAt) problems.push('retrieval date missing');
  return problems;
}

const NDL_RECORD = /^https:\/\/dl\.ndl\.go\.jp\/info:ndljp\/pid\/(\d+)$/;

/** Problems with one National Diet Library transcription record: KeyFlow work on a PDM print, credited to the NDL, with the PDM scoped and no licence applied. */
export function ndlRecordProblems(f: Json, a: Json): string[] {
  const src = f.source ?? {};
  if (src.kind !== 'ndl-scan') return ['source is not a National Diet Library scan'];
  const problems: string[] = [];
  const pid = String(src.recordUrl ?? '').match(NDL_RECORD)?.[1];
  if (a.kind !== 'transcription' || a.rightsStatus !== 'original' || a.license !== null || f.license?.spdx !== null) problems.push('not an unlicensed KeyFlow transcription');
  if (!pid || pid !== src.pid) problems.push('record URL is not the HTTPS NDL Digital Collections item of the recorded PID');
  if (src.fileUrl !== `https://dl.ndl.go.jp/api/iiif/${pid}/manifest.json`) problems.push('file URL is not the IIIF manifest of the item');
  const frameUrl = new RegExp(`^https://dl\\.ndl\\.go\\.jp/api/iiif/${pid}/R\\d{7}/full/full/0/default\\.jpg$`);
  if (!Array.isArray(src.frames) || !src.frames.length || !src.frames.every((x: Json) => frameUrl.test(x.url) && /^[0-9a-f]{64}$/.test(x.sha256 ?? '')))
    problems.push('frames are not hashed IIIF images of the item');
  const r = src.ndlRights ?? {};
  if (r.itemRightsCode !== 'pdm' || r.itemPermissionType !== 'internet' || r.manifestAccessRestrictions !== 'PDM' || r.oaiRights !== 'PDM')
    problems.push('the NDL records do not all say PDM with internet access');
  if (!/not independently established/.test(src.scanClearanceNote ?? '')) problems.push('clearance note does not scope the PDM');
  if (!/^https:\/\/www\.ndl\.go\.jp\//.test(src.reuseTermsUrl ?? '') || !src.reuseTerms) problems.push('NDL reuse terms not recorded');
  const attribution: string = f.attribution ?? '';
  if (!attribution.includes('National Diet Library') || !attribution.includes(src.recordUrl) || !attribution.includes('not a published edition')
    || !attribution.includes('no licence has been applied')) problems.push('attribution does not credit the NDL item or says it is a published or licensed edition');
  const limits: string[] = f.restrictions ?? [];
  if (!limits.some(x => /never describe/i.test(x))) problems.push('no restriction against describing it as a published edition');
  if (!limits.some(x => /^Credit the National Diet Library/.test(x))) problems.push('the NDL credit request is not a usage condition');
  if (!limits.some(x => /worldwide copyright clearance/.test(x) && x.includes(src.scanClearanceNote))) problems.push('the PDM is not scoped in the restrictions');
  if (f.compositionStatus?.status !== 'public_domain' || !f.derivation?.reviewNotes?.status?.startsWith('verified')) problems.push('composition status or review status missing');
  if (!src.retrievedAt) problems.push('retrieval date missing');
  return problems;
}

/** Problems with one NDL scan source: every frame, record and review file equals its lock, and the library's own records mark the item PDM. */
export function ndlSourceProblems(src: Json, read: (file: string) => Uint8Array | undefined): string[] {
  const problems: string[] = [];
  const locked = [...(src.frames ?? []), ...Object.values(src.records ?? {}), src.reviewNotes].filter(Boolean) as Json[];
  for (const x of locked) {
    const b = read(x.file);
    if (!b || sha(b) !== x.sha256 || b.length !== x.bytes) problems.push(`${x.file} differs from its recorded hash or size`);
  }
  for (const fr of src.frames ?? []) {
    const b = read(fr.file);
    if (b && !(b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)) problems.push(`${fr.file} is not a JPEG`);
  }
  const text = (key: string) => {
    const b = src.records?.[key] ? read(src.records[key].file) : undefined;
    return b ? Buffer.from(b).toString('utf8') : '';
  };
  try {
    const item = JSON.parse(text('item') || '{}').item ?? {};
    if (item.rights?.code !== 'pdm' || item.permission?.type !== 'internet') problems.push('item record is not rights pdm with internet permission');
    const contents: Json[] = item.contentsBundles?.[0]?.contents ?? [];
    for (const fr of src.frames ?? []) {
      const c = contents.find(x => x.originalFileName === fr.itemContentFile);
      if (!c || c.permission?.type !== null) problems.push(`item record has no ${fr.itemContentFile} or overrides its permission`);
    }
    const manifest = JSON.parse(text('manifest') || '{}');
    if (manifest.metadata?.find((x: Json) => x.label === 'Access Restrictions')?.value !== 'PDM') problems.push('IIIF manifest is not marked PDM');
    if (!/National Diet Library/.test(manifest.attribution ?? '')) problems.push('IIIF manifest attribution is not the NDL');
    for (const fr of src.frames ?? []) {
      const res = manifest.sequences?.[0]?.canvases?.[fr.canvas - 1]?.images?.[0]?.resource ?? {};
      if (res['@id'] !== fr.url || res.width !== fr.width || res.height !== fr.height) problems.push(`IIIF canvas ${fr.canvas} is not ${fr.url} at ${fr.width}x${fr.height}`);
    }
  } catch {
    problems.push('item record or IIIF manifest is not valid JSON');
  }
  const oai = text('oai');
  if (!oai.includes('<dcterms:rights>PDM</dcterms:rights>') || !oai.includes(`info:ndljp/pid/${src.pid}`)) problems.push('OAI record is not marked PDM for the item');
  if (src.rights?.itemRightsCode !== 'pdm' || src.rights?.oaiRights !== 'PDM' || src.rights?.manifestAccessRestrictions !== 'PDM') problems.push('recorded rights disagree with the records');
  return problems;
}

const PITCH_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const beatsText = (x: number) => String(Math.round(x * 1000) / 1000);

/** Problems with a parsed NDL melody transcription against its reviewed bar table (pitch, duration and rests, bar by bar), meter, key, range and hand. */
export function ndlMelodyProblems(parsed: Json, expected: Json): string[] {
  const problems: string[] = [];
  const notes: Json[] = parsed.tracks.flatMap((t: Json) => t.notes);
  const grid: Json[] = parsed.measures ?? [];
  if (notes.length !== expected.noteEvents) problems.push(`${notes.length} notes, expected ${expected.noteEvents}`);
  if (parsed.totalMeasures !== expected.bars || grid.length !== expected.bars) problems.push(`${parsed.totalMeasures} bars, expected ${expected.bars}`);
  if (Math.abs(grid.reduce((s, m) => s + m.durationBeats, 0) - expected.totalQuarterBeats) > 1e-6) problems.push('total beats differ');
  if (`${parsed.timeSignature.numerator}/${parsed.timeSignature.denominator}` !== expected.timeSignature) problems.push('time signature differs');
  if ((parsed.keySignature ?? null) !== expected.keySignature) problems.push(`key ${parsed.keySignature}, expected ${expected.keySignature}`);
  if ((parsed.pickupBeats ?? 0) !== expected.pickupBeats) problems.push('pickup differs');
  if (Math.min(...notes.map(n => n.midiNote)) !== expected.range.min || Math.max(...notes.map(n => n.midiNote)) !== expected.range.max) problems.push('range differs');
  if (parsed.tracks.length !== 1 || !notes.every(n => n.hand === expected.hand && n.staff === 1)) problems.push(`not a single ${expected.hand}-hand staff`);
  const bars = grid.map(m => {
    const out: string[] = [];
    let at = m.startBeat;
    for (const n of notes.filter(x => x.measure === m.measure).sort((x, y) => x.startBeat - y.startBeat)) {
      if (n.startBeat > at + 1e-6) out.push(`r:${beatsText(n.startBeat - at)}`);
      out.push(`${PITCH_NAMES[n.midiNote % 12]}${Math.floor(n.midiNote / 12) - 1}:${beatsText(n.durationBeats)}`);
      at = n.startBeat + n.durationBeats;
    }
    if (at < m.startBeat + m.durationBeats - 1e-6) out.push(`r:${beatsText(m.startBeat + m.durationBeats - at)}`);
    return out.join(' ');
  });
  bars.forEach((bar, i) => { if (bar !== expected.melody?.[i]) problems.push(`bar ${i + 1} is "${bar}", the review has "${expected.melody?.[i]}"`); });
  if ((expected.melody ?? []).length !== bars.length) problems.push('the review table has a different number of bars');
  return problems;
}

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
  const oslLock = loadOslLock();
  const noctave = readJson<{ pieces: Record<string, Json>; legalNotice: Json }>('content/sources/noctave-lock.json');
  const commons = readJson<{ files: Record<string, CommonsLock> }>('content/sources/commons-lock.json').files;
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
    check('catalogue: song and arrangement ids are within 180 characters and carry no reserved prefix',
      [s.id, ...s.arrangements.map((a: Json) => a.id)].every((id: string) => id.length <= 180 && !/^(keyflow-|drill:|import:)/.test(id)), where);
    check('catalogue: credits use known roles and the composer, performer and artist fields agree with them',
      !s.credits || (s.credits.every((c: Json) => ['composer', 'lyricist', 'performer', 'arranger'].includes(c.role) && !!c.name)
        && (!s.composers || s.composer === s.composers.join(', ')) && (!s.performers || s.artist === s.performers.join(', '))), where);
    const medium: string[] = s.medium ?? [];
    check('catalogue: anime and game entries state their medium', s.category !== 'anime_game' || medium.length > 0, where);
    check('catalogue: anime and game collections follow the medium, and the legacy collection is their union',
      (!medium.includes('anime') || s.collections.includes('anime-japanese')) && (!medium.includes('game') || s.collections.includes('video-game-music'))
      && (s.collections.includes('anime-and-game-music') === (s.collections.includes('anime-japanese') || s.collections.includes('video-game-music')))
      && (s.genres.includes('anime') === medium.includes('anime')) && (s.genres.includes('game') === medium.includes('game')), where);
    check('catalogue: no search hint is also listed as a name to avoid matching', !(s.avoidMatching ?? []).some((h: string) => s.searchHints.includes(h)), where);
    check('catalogue: metadata sources say what they support and whether they are credit evidence or research only',
      (s.metadataSources ?? []).every((m: Json) => !!m.label && !!m.supports && ['credit-evidence', 'research-only'].includes(m.use)), where);
    const topLevel = Math.max(0, ...s.arrangements.map((a: Json) => a.level));
    check('catalogue: Advanced Piano Pieces holds exactly the songs with a level 5 or 6 arrangement', s.collections.includes('advanced-piano-pieces') === (topLevel >= 5), where);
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
  const classes = manifest.contentClasses;
  check('manifest: content classes add up to the bundled arrangements, and nothing user-imported or research-only is bundled',
    classes.public_domain + classes.licensed + classes.original_keyflow === files.length && classes.user_imported === 0 && classes.research_only === 0, 'class counts');
  const members = (id: string) => songs.filter(s => s.collections.includes(id));
  check('collections: romantic and emotional piano are distinct, non-empty collections',
    members('romantic-piano').length > 0 && members('emotional-piano').length > 0
    && members('romantic-piano').some(s => !s.collections.includes('emotional-piano')) && members('emotional-piano').some(s => !s.collections.includes('romantic-piano')), 'romantic/emotional');
  check('collections: anime and video game collections are distinct, and the legacy collection is their union',
    members('anime-japanese').some(s => !s.collections.includes('video-game-music')) && members('video-game-music').some(s => !s.collections.includes('anime-japanese'))
    && members('anime-and-game-music').length === new Set([...members('anime-japanese'), ...members('video-game-music')].map(s => s.id)).size, 'anime/game');
  check('collections: the agreed collection ids exist, the legacy collection is flagged and Advanced Piano Pieces is derived',
    ['anime-japanese', 'video-game-music', 'romantic-piano', 'emotional-piano', 'classical-essentials', 'movie-soundtracks', 'modern-pop', 'bollywood-piano', 'beginner-favourites', 'advanced-piano-pieces', 'anime-and-game-music']
      .every(id => catalogue.collections.some((c: Json) => c.id === id))
    && catalogue.collections.find((c: Json) => c.id === 'anime-and-game-music')?.legacy === true
    && catalogue.collections.find((c: Json) => c.id === 'advanced-piano-pieces')?.derived?.minLevel === 5, 'collection ids');

  // Metadata that was explicitly requested, pinned so it cannot regress.
  const song = (id: string): Json => songs.find(s => s.id === id) ?? {};
  const has = (id: string, ...parts: string[]) => parts.every(p => (song(id).searchHints ?? []).some((h: string) => h.includes(p)));
  const names = (id: string, key: string) => song(id)[key] ?? [];
  const requested: [string, boolean][] = [
    ['ten pop entries carry their credited writers', ['someone-like-you', 'another-love', 'perfect', 'all-of-me', 'fix-you', 'golden-hour', 'photograph', 'let-her-go', 'lovely', 'shallow'].every(id => names(id, 'composers').length > 0)
      && names('all-of-me', 'composers').join() === 'John Roger Stephens,Toby Gad' && names('photograph', 'composers').length === 4 && names('shallow', 'composers').includes('Stefani Germanotta')],
    ['lovely has the 13 Reasons Why album and screen association', song('lovely').album === '13 Reasons Why (Season 2)' && (song('lovely').appearsIn ?? []).some((x: Json) => x.title === '13 Reasons Why')],
    ['A Thousand Years has both writers and the romantic, emotional, pop and movie collections', names('a-thousand-years', 'composers').join() === 'Christina Perri,David Hodges'
      && ['romantic-piano', 'modern-pop', 'emotional-piano', 'movie-soundtracks'].every(c => song('a-thousand-years').collections?.includes(c))],
    ['Nuvole Bianche has the Insidious association and movie collection', has('nuvole-bianche', 'Insidious') && song('nuvole-bianche').collections?.includes('movie-soundtracks')],
    ['Experience is a movie soundtrack with Samba (2014) and keeps the 2013 album date', song('experience').collections?.includes('movie-soundtracks')
      && (song('experience').appearsIn ?? []).some((x: Json) => x.title === 'Samba' && x.year === 2014) && song('experience').year === 2013 && song('experience').yearKind === 'album-release'],
    ['Ballade pour Adeline separates composer, arranger and the 1977 album date', names('ballade-pour-adeline', 'composers').join() === 'Paul de Senneville'
      && (song('ballade-pour-adeline').credits ?? []).some((c: Json) => c.role === 'arranger' && c.name === 'Olivier Toussaint') && song('ballade-pour-adeline').year === 1977
      && song('ballade-pour-adeline').yearKind === 'album-release'],
    ['Mariage d\'Amour is searchable as Lettre à ma mère', has('mariage-damour', 'Lettre à ma mère') && song('mariage-damour').album === 'Lettre à ma mère'],
    ['both Yiruma songs are searchable as 이루마', has('river-flows-in-you', '이루마') && has('kiss-the-rain', '이루마')],
    ['Hedwig\'s Theme has the Sorcerer\'s Stone alias', has('hedwigs-theme', 'Sorcerer\'s Stone')],
    ['Phir Le Aya Dil distinguishes Rekha Bhardwaj (original) from Arijit Singh (Reprise)', names('phir-le-aya-dil', 'performers').join() === 'Rekha Bhardwaj,Arijit Singh'
      && (song('phir-le-aya-dil').credits ?? []).some((c: Json) => c.name === 'Rekha Bhardwaj' && /original/.test(c.version)) && (song('phir-le-aya-dil').credits ?? []).some((c: Json) => c.name === 'Arijit Singh' && /Reprise/.test(c.version))],
    ['Kabira (Encore) is excluded from matching', (song('kabira').avoidMatching ?? []).includes('Kabira (Encore)') && !has('kabira', 'Encore')],
    ['the six missing anime titles exist, are import-only and carry their composers', [['fairy-tail-main-theme', 'Yasuharu Takanashi'], ['mezase-pokemon-master', 'Hirokazu Tanaka'], ['pokemon-theme', 'John Siegler'],
      ['we-are-one-piece', 'Kohei Tanaka'], ['guren-no-yumiya', 'Revo'], ['gate-of-steiner', 'Takeshi Abo']].every(([id, c]) => song(id).contentStatus === 'user_import_required' && names(id, 'composers').includes(c))],
    ['the two Pokémon themes are separate songs with their own performers', names('mezase-pokemon-master', 'performers').join() === 'Rika Matsumoto' && names('pokemon-theme', 'performers').join() === 'Jason Paige'],
    ['Gate of Steiner is both anime and game', song('gate-of-steiner').collections?.includes('anime-japanese') && song('gate-of-steiner').collections?.includes('video-game-music')],
    ['Sparkle and Nandemonaiya credit Yojiro Noda, RADWIMPS, the anime and movie collections', ['your-name-sparkle', 'your-name-nandemonaiya'].every(id => names(id, 'composers').join() === 'Yojiro Noda'
      && names(id, 'performers').join() === 'RADWIMPS' && ['anime-japanese', 'movie-soundtracks'].every(c => song(id).collections?.includes(c)))],
    ['Aerith\'s Theme and Zanarkand carry their alternate titles', has('aeriths-theme', 'Aeris\'s Theme') && has('to-zanarkand', 'Zanarkand', 'ザナルカンドにて')],
    ['Sakura Sakura is Japanese folk with only the 1888 NDL melody, kept out of anime, game and screen collections', song('sakura-sakura').category === 'traditional_folk'
      && song('sakura-sakura').genres?.includes('japanese') && song('sakura-sakura').contentStatus === 'available'
      && (song('sakura-sakura').arrangements ?? []).map((a: Json) => a.id).join() === 'sakura-sakura--keyflow-1888-melody-rh'
      && !['anime-japanese', 'video-game-music', 'anime-and-game-music', 'movie-soundtracks'].some(c => song('sakura-sakura').collections?.includes(c))
      && !song('sakura-sakura').medium && has('sakura-sakura', 'さくら') && has('sakura-sakura', '櫻') && has('sakura-sakura', 'Sakura Sakura')],
  ];
  for (const [name, ok] of requested) check(`requested metadata: ${name}`, ok, name);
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
    const pv = f.provenance;
    const perm = pv?.permissions;
    const allowed = ['allowed', 'allowed_with_conditions', 'owner_decision'];
    check('provenance: original work, arrangement author, origin, format, licence, attribution, permissions, verification, evidence and usage limits are recorded',
      !!pv && !!pv.originalWork?.title && !!pv.originalWork?.composer && !!pv.arrangementAuthor?.name && !!pv.arrangementAuthor?.role && !!pv.originUrl && !!pv.repository
      && ['MIDI', 'MusicXML'].includes(pv.format) && pv.licence?.spdx === f.license.spdx && pv.licence?.name === f.license.name && pv.attribution === f.attribution
      && !!perm && allowed.includes(perm.commercialUse) && allowed.includes(perm.redistribution) && allowed.includes(perm.modification)
      && typeof perm.attributionRequired === 'boolean' && pv.verification?.status === 'verified' && pv.verification?.bundledSha256 === a.scoreFile.sha256
      && Array.isArray(pv.evidence) && pv.evidence.length > 0 && Array.isArray(pv.usageLimits), where);
    check('provenance: the rights class, permissions and licence agree with the rights status',
      pv?.class === (f.rightsStatus === 'original' ? 'original_keyflow' : f.rightsStatus === 'licensed' ? 'licensed' : 'public_domain')
      && (f.rightsStatus === 'original'
        ? f.license.spdx === null && !!pv?.underlyingSource?.sourcePermissions
        : perm?.attributionRequired === f.license.attributionRequired && perm?.shareAlike === f.license.shareAlike && !pv?.underlyingSource), where);
    const fileProblems = permissionProblems(perm, f.rightsStatus === 'original' ? 'owner-decision' : permissionBasisFor(f.license.spdx));
    check('provenance: permission flags carry their conditions (CC BY and BY-SA are conditional, KeyFlow originals are the owner\'s decision)',
      fileProblems.length === 0, `${where}: ${fileProblems.join('; ')}`);
    if (pv?.underlyingSource) {
      const fromScan = ['internet-archive-scan', 'ndl-scan'].includes(f.source?.kind);
      const sourceProblems = permissionProblems(pv.underlyingSource.sourcePermissions, fromScan ? 'public-domain-mark' : permissionBasisFor(f.derivation?.from?.license));
      check('provenance: the underlying source\'s permissions carry their conditions, and a scan\'s Public Domain Mark is not presented as a worldwide clearance',
        sourceProblems.length === 0 && (!fromScan || pv.underlyingSource.sourcePermissions.conditions.includes(f.source.scanClearanceNote))
        && (f.source?.kind !== 'ndl-scan' || pv.underlyingSource.sourcePermissions.conditions.some((c: string) => /^National Diet Library reuse terms/.test(c))), `${where}: ${sourceProblems.join('; ')}`);
    }
    check('provenance: the catalogue record carries the licence name, licence URL and rights class from the manifest',
      a.licenseName === f.license.name && a.licenseUrl === f.license.url && a.rightsClass === pv?.class, where);
    check('catalogue: every arrangement links its source page (sourceUrl equals the provenance origin URL)',
      typeof a.sourceUrl === 'string' && /^https:\/\/[^\s]+$/.test(a.sourceUrl) && a.sourceUrl === pv?.originUrl, where);
    const disk = existsSync(join(root, a.contentUri)) ? new Uint8Array(readFileSync(join(root, a.contentUri))) : undefined;
    check('files: bundled file exists and matches its recorded hash', !!disk && sha(disk) === a.scoreFile.sha256 && disk.length === a.scoreFile.bytes, where);
    check('files: scoreFile.path and contentUri name the same file inside the song\'s folder',
      a.scoreFile.path === a.contentUri && a.contentUri.startsWith(`content/arrangements/${a.songId}/`), where);
    const encoded = scores[a.id];
    const bytes = encoded === undefined ? undefined : new Uint8Array(Buffer.from(encoded, 'base64'));
    check('scores.json: base64 bytes equal the file and the recorded SHA-256',
      !!bytes && sha(bytes) === a.scoreFile.sha256 && bytes.length === a.scoreFile.bytes && Buffer.from(bytes).toString('base64') === encoded, where);

    // Rights.
    check('rights: arrangement kind is known', ['full-score', 'simplified', 'transcription', 'midi-melody'].includes(a.kind), where);
    if (a.kind === 'midi-melody') {
      const pin = melodies.find(p => p.arrangementId === a.id);
      check('rights: melody edition has the reviewed MIDI source, music terms, credit and change notice',
        !!pin && pin.songId === a.songId && pin.file === a.contentUri && f.kind === a.kind && a.sourceFormat === 'midi'
        && pin.sha256 === f.sha256 && a.derivedFrom?.sha256 === pin.source.sha256 && a.derivedFrom?.track === pin.source.track
        && Object.entries(pin.source).every(([k, v]) => f.source?.[k] === v) && pin.attribution === f.attribution
        && f.derivation?.method === pin.changes && f.license.spdx === pin.source.license && pin.scope === a.scope
        && (pin.source.kind === 'tagore-swaralipi' ? f.composer.diedYear === 1941 && a.rightsStatus === 'licensed'
          && f.license.attributionRequired && f.restrictions.length > 0 : a.rightsStatus === 'public_domain' && f.composer.name === pin.source.author), where);
    } else if (a.kind === 'transcription' && f.source?.kind === 'internet-archive-scan') {
      const src = f.source;
      check('rights: scan transcriptions are KeyFlow work on a public-domain print, with the scan, its mark and hashes recorded and no licence applied',
        a.rightsStatus === 'original' && a.license === null && f.license.spdx === null && src.scanLicenceUrl === 'https://creativecommons.org/publicdomain/mark/1.0/'
        && src.recordUrl.startsWith('https://archive.org/details/') && src.fileUrl.startsWith('https://archive.org/download/')
        && /^[0-9a-f]{64}$/.test(src.scanSha256 ?? '') && /^[0-9a-f]{40}$/.test(src.scanSha1 ?? '') && !!src.retrievedAt && !!src.printEdition
        && f.attribution.includes('Public Domain Mark') && f.attribution.includes('not a published edition')
        && f.restrictions.some((r: string) => /never describe/i.test(r)) && f.compositionStatus?.status === 'public_domain' && !!f.compositionStatus?.basis
          && f.derivation?.reviewNotes?.status?.startsWith('verified'), where);
    } else if (a.kind === 'transcription' && f.source?.kind === 'ndl-scan') {
      const problems = ndlRecordProblems(f, a);
      check('rights: National Diet Library transcriptions are unlicensed KeyFlow work on a PDM print, credit the NDL item and scope the PDM',
        problems.length === 0, `${where}: ${problems.join('; ')}`);
    } else if (a.kind === 'transcription') {
      const src = f.source ?? {};
      check('rights: CC0 conversions are public-domain dedications from Wikimedia Commons with the author, revision and hashes recorded',
        a.rightsStatus === 'public_domain' && f.license.spdx === 'CC0-1.0' && f.license.url === 'https://creativecommons.org/publicdomain/zero/1.0/'
        && src.kind === 'wikimedia-commons' && src.licenceTemplate === 'self|cc-zero' && !!src.author && Number.isInteger(src.pageRevisionId)
        && /^[0-9a-f]{64}$/.test(src.lilypondSha256 ?? '') && /^[0-9a-f]{64}$/.test(src.fileSha256 ?? '') && !!src.retrievedAt
        && src.fileUrl.startsWith('https://upload.wikimedia.org/') && src.descriptionUrl.startsWith('https://commons.wikimedia.org/')
        && f.derivation?.from?.kind === 'wikimedia-commons' && f.attribution.includes(src.author) && f.attribution.includes('CC0'), where);
      const own = Object.values(commons).find(c => c.lilypondFile === src.lilypondFile);
      check('rights: source is recorded in the Commons lock', !!own && own.lilypondSha256 === src.lilypondSha256 && own.sha256 === src.fileSha256
        && own.pageRevisionId === src.pageRevisionId && own.licence.name === 'CC0', where);
    } else if (f.source?.kind === 'commons-midi') {
      const pin = performances.find(p => p.arrangementId === a.id);
      const src = f.source;
      check('rights: live MIDI matches its reviewed Commons performance and the performer names the public-domain score',
        !!pin && a.kind === 'full-score' && a.sourceFormat === 'midi' && a.rightsStatus === 'public_domain'
        && f.license.spdx === 'LicenseRef-Public-Domain' && f.license.url === PD_SELF && src.licenceTemplate === 'PD-self'
        && !!src.author && src.author === src.uploader && f.attribution.includes(src.author)
        && pv?.arrangementAuthor?.role === 'performer' && pv.arrangementAuthor.name === src.author
        && pin.songId === a.songId && pin.file === a.contentUri && pin.bytes === a.scoreFile.bytes && pin.sha256 === a.scoreFile.sha256
        && !!bytes && pin.sha1 === createHash('sha1').update(bytes).digest('hex') && pin.sha1 === src.fileSha1
        && Object.entries(pin.source).every(([key, value]) => src[key] === value)
        && Object.values(lock).some(p => p.infoUrl === src.scoreUrl && p.songId === pin.songId && p.listing.licenseKey === 'publicdomain'), where);
    } else if (a.rightsStatus === 'public_domain' && f.source?.kind === 'open-score-library') {
      const src = f.source;
      const own = oslLock[a.id];
      check('rights: Open Score Library files are CC0 arrangements by the library itself, with page and header evidence, revision and hashes recorded',
        f.license.spdx === 'CC0-1.0' && f.license.url === 'https://creativecommons.org/publicdomain/zero/1.0/' && src.arranger === 'Open Score Library'
        && /^CC0/.test(src.pageLicense) && /[Aa]rranged by Open Score Library/.test(src.pageSource)
        && /^[0-9a-f]{12}$/.test(src.revision) && src.pageUrl.startsWith('https://musicnotesdir.com/piece/') && !src.pageUrl.includes('/piece/domain-')
        && src.fileUrl.startsWith('https://musicnotesdir.com/files/') && !!src.retrievedAt && f.restrictions.some((r: string) => /never describe/i.test(r)), where);
      check('rights: source is recorded in the Open Score Library lock', !!own && own.sha256 === a.scoreFile.sha256 && own.file === a.contentUri
        && own.revision === src.revision && own.fileUrl === src.fileUrl, where);
    } else if (f.source?.kind === 'noctave') {
      const problems = noctaveProblems(f, noctave.pieces[a.id]);
      check('rights: Noctave editions state the same licence (and CC BY credit) on the page and in the file, link the edition and licence, and say their scope',
        problems.length === 0, `${where}: ${problems.join('; ')}`);
      const diedYear = f.composer.diedYear;
      check('rights: public-domain composers died long enough ago', typeof diedYear === 'number' && diedYear <= 1950, `${where} died ${diedYear}`);
    } else if (a.rightsStatus === 'public_domain') {
      check('rights: public-domain files are Mutopia public domain with a recorded source',
        f.license.spdx === 'LicenseRef-Public-Domain' && f.source?.kind === 'mutopia-project'
        && f.source.fileUrl.startsWith('https://www.mutopiaproject.org/') && !!f.source.edition && f.source.retrievedAt, where);
      const diedYear = f.composer.diedYear;
      check('rights: public-domain composers died long enough ago', f.composer.traditional === true || (typeof diedYear === 'number' && diedYear <= 1950), `${where} died ${diedYear}`);
    } else if (a.rightsStatus === 'licensed') {
      check('rights: licensed files are Creative Commons with attribution recorded',
        /^CC-BY(-SA)?-\d\.\d$/.test(f.license.spdx) && f.license.attributionRequired === true && f.license.shareAlike === /-SA-/.test(f.license.spdx)
        && f.license.url.startsWith('https://creativecommons.org/licenses/') && f.attribution.includes('Mutopia') && f.restrictions.length > 0, where);
    } else if (a.rightsStatus === 'original') {
      const from = f.derivation?.from;
      check('rights: original arrangements derive from public-domain or CC0 sources only',
        a.kind === 'simplified' && ((from?.kind === 'mutopia-project' && from.license === 'LicenseRef-Public-Domain')
          || (from?.kind === 'open-score-library' && from.license === 'CC0-1.0')) && f.source === null
        && /public.domain/i.test(f.attribution) && f.restrictions.some((r: string) => /never describe/i.test(r)), where);
      check('rights: no licence is applied to KeyFlow-authored arrangements on the owner\'s behalf', f.license.spdx === null && a.license === null, where);
    } else check('rights: rights status is one of the allowed values', false, where);
    if (a.kind !== 'transcription' && a.kind !== 'midi-melody' && f.source?.kind !== 'commons-midi' && f.source?.kind !== 'open-score-library' && f.source?.kind !== 'noctave' && f.derivation?.from?.kind !== 'open-score-library') {
      const lockEntry = Object.values(lock).find((p: LockPiece) => p.mutopiaId === (f.source?.pieceId ?? f.derivation?.from?.pieceId));
      check('rights: source is recorded in the Mutopia lock', !!lockEntry
        && (a.kind === 'simplified' || (lockEntry.sha256 === a.scoreFile.sha256 && lockEntry.file === a.contentUri)), where);
    }
  }
  check('files: each reviewed MIDI melody has a matching arrangement',
    melodies.every(p => arrangements.some(a => a.id === p.arrangementId && a.kind === 'midi-melody')), 'missing melody edition');
  for (const src of manifest.derivationSources as Json[]) {
    const disk = existsSync(join(root, src.file)) ? new Uint8Array(readFileSync(join(root, src.file))) : undefined;
    check('rights: derivation sources exist, hash correctly and are public domain', !!disk && sha(disk) === src.sha256 && src.license === 'LicenseRef-Public-Domain', `source ${src.file}`);
  }
  for (const src of manifest.transcriptionSources as Json[]) {
    const read = (file: string) => existsSync(join(root, file)) ? new Uint8Array(readFileSync(join(root, file))) : undefined;
    const pdf = read(src.file);
    const ly = read(src.lilypondFile);
    check('rights: transcription sources exist, hash correctly and are CC0', !!pdf && !!ly && sha(pdf) === src.sha256 && sha(ly) === src.lilypondSha256
      && src.license === 'CC0-1.0' && createHash('sha1').update(pdf).digest('hex') === src.sha1, `source ${src.file}`);
  }

  // Conversions of CC0 LilyPond sources regenerate byte for byte, and their notes equal the source's notes.
  const transcriptions = readJson<{ outputs: Json[] }>('content/sources/transcriptions-lock.json').outputs;
  check('transcribed: every conversion has a bundled arrangement', transcriptions.every(t => arrangementIds.includes(t.id))
    && arrangements.filter(a => a.kind === 'transcription' && a.derivedFrom?.commonsFile).length === transcriptions.length, 'transcription/arrangement mismatch');
  for (const out of transcriptions) {
    const source = commons[out.source];
    const lilySource = readFileSync(join(root, source.lilypondFile), 'utf8');
    const rebuilt = buildTranscription(out.transcription, source);
    const a = arrangements.find(x => x.id === out.id);
    check('transcribed: conversions regenerate the bundled bytes exactly', sha(Buffer.from(rebuilt.xml)) === a?.scoreFile.sha256, out.id);
    check('transcribed: the LilyPond source parses without unsupported tokens', rebuilt.lily.notes.length > 0 && rebuilt.source === lilySource, out.id);
    const parsed = parseMusicFile({ id: out.id, name: basename(out.file), bytes: new Uint8Array(Buffer.from(scores[out.id], 'base64')) });
    const got = parsed.tracks.flatMap(t => t.notes).map(n => `${Math.round(n.startBeat * 24)}:${Math.round(n.durationBeats * 24)}:${n.midiNote}`);
    const want = rebuilt.lily.notes.map(n => `${Math.round(n.start * 24)}:${Math.round(n.duration * 24)}:${n.pitch}`);
    check('transcribed: parsed notes equal the notes written in the LilyPond source (pitch, start, duration)', JSON.stringify(got) === JSON.stringify(want), out.id);
    check('transcribed: every bar of the source sums to the time signature and the bar count matches', Number.isInteger(rebuilt.lily.bars)
      && parsed.totalMeasures === rebuilt.lily.bars && a?.measureCount === rebuilt.lily.bars && a?.timeSignature === `${rebuilt.lily.beats}/${rebuilt.lily.beatType}`, out.id);
    check('transcribed: tempo is the seed practice tempo and the source tempo is recorded', a?.tempo === out.transcription.tempo
      && a?.sourceTempo === rebuilt.lily.tempo, out.id);
  }

  // Reviewed transcriptions of public-domain prints are ingested byte for byte and checked against their review notes.
  const scanItems = readJson<{ items: Json[] }>('content/sources/scan-transcriptions.json').items;
  const ndlItems = readJson<{ items: Json[] }>('content/sources/ndl-transcriptions.json').items;
  const readOptional = (file: string) => existsSync(join(root, file)) ? new Uint8Array(readFileSync(join(root, file))) : undefined;
  for (const src of (manifest.scanSources as Json[]).filter(s => s.kind === 'ndl-scan')) {
    const problems = ndlSourceProblems(src, readOptional);
    check('rights: NDL scan sources (IIIF frames, manifest, item and OAI records, review notes) equal their lock, and the NDL records mark the item PDM',
      problems.length === 0, `source ${src.recordUrl}: ${problems.join('; ')}`);
  }
  check('scans: every NDL source is locked in ndl-transcriptions.json', ndlItems.length === (manifest.scanSources as Json[]).filter(s => s.kind === 'ndl-scan').length
    && ndlItems.every(t => (manifest.scanSources as Json[]).some(s => s.kind === 'ndl-scan' && s.songId === t.songId
      && JSON.stringify(s.frames) === JSON.stringify(t.ndl.frames) && JSON.stringify(s.records) === JSON.stringify(t.ndl.records))), 'NDL lock/manifest mismatch');
  for (const src of (manifest.scanSources as Json[]).filter(s => s.kind === 'internet-archive-scan')) {
    const read = (file: string) => existsSync(join(root, file)) ? new Uint8Array(readFileSync(join(root, file))) : undefined;
    const pdf = read(src.file);
    const notes = read(src.reviewNotes.file);
    check('rights: scan sources exist, hash correctly (SHA-256 and the SHA-1 the Internet Archive reports) and are marked Public Domain Mark 1.0',
      !!pdf && !!notes && sha(pdf) === src.sha256 && createHash('sha1').update(pdf).digest('hex') === src.sha1 && pdf.length === src.bytes
      && Buffer.from(pdf.subarray(0, 5)).toString('latin1') === '%PDF-' && sha(notes) === src.reviewNotes.sha256
      && src.licenceUrl === 'https://creativecommons.org/publicdomain/mark/1.0/', `source ${src.file}`);
  }
  check('scans: every reviewed transcription has a bundled arrangement', [...scanItems, ...ndlItems].every(t => arrangementIds.includes(t.arrangementId))
    && arrangements.filter(a => a.kind === 'transcription').length === transcriptions.length + scanItems.length + ndlItems.length, 'scan transcription/arrangement mismatch');
  check('scans: every scan source is an Internet Archive or NDL scan', (manifest.scanSources as Json[]).every(s => ['internet-archive-scan', 'ndl-scan'].includes(s.kind)), 'unknown scan source');
  for (const item of ndlItems) {
    const a = arrangements.find(x => x.id === item.arrangementId);
    const bytes = new Uint8Array(Buffer.from(scores[item.arrangementId] ?? '', 'base64'));
    const parsed = parseMusicFile({ id: item.arrangementId, name: basename(item.file), bytes });
    const warnings = parsed.metadata.warnings ?? [];
    const problems = ndlMelodyProblems(parsed, item.expected);
    check('scans: the NDL melody\'s bundled bytes equal the reviewed file', sha(bytes) === item.sha256 && bytes.length === item.bytes && a?.scoreFile.sha256 === item.sha256, item.arrangementId);
    check('scans: the NDL melody equals the reviewed bar table (pitches, durations, rests), meter, key, range and right hand, with no key forced',
      problems.length === 0 && a?.keySignature === item.expected.keySignature && a?.handMode === 'right_hand', `${item.arrangementId}: ${problems.join('; ')}`);
    check('scans: the NDL print gives no tempo, so 120 BPM is the practice fallback, no source tempo is claimed and that is the only parser warning',
      item.sourceTempo === null && a?.sourceTempo === null && a?.tempo === 120 && warnings.length === 1 && /^No opening tempo/.test(warnings[0]), item.arrangementId);
  }
  for (const item of scanItems) {
    const a = arrangements.find(x => x.id === item.arrangementId);
    const bytes = new Uint8Array(Buffer.from(scores[item.arrangementId] ?? '', 'base64'));
    const parsed = parseMusicFile({ id: item.arrangementId, name: basename(item.file), bytes });
    const noteList = parsed.tracks.flatMap(t => t.notes);
    const beats = (parsed.measures ?? []).reduce((sum, m) => sum + m.durationBeats, 0);
    const warnings = parsed.metadata.warnings ?? [];
    check('scans: the bundled bytes equal the reviewed file', sha(bytes) === item.sha256 && bytes.length === item.bytes && a?.scoreFile.sha256 === item.sha256, item.arrangementId);
    check('scans: note events, played bars, total beats, meter and pickup match the review', noteList.length === item.expected.noteEvents
      && parsed.totalMeasures === item.expected.playedBars && Math.abs(beats - item.expected.totalQuarterBeats) < 1e-6
      && `${parsed.timeSignature.numerator}/${parsed.timeSignature.denominator}` === item.expected.timeSignature && (parsed.pickupBeats ?? 0) === item.expected.pickupBeats
      && a?.appMeasureCount === item.expected.playedBars, item.arrangementId);
    check('scans: both staves are kept, the upper staff as right hand and the lower as left hand', noteList.every(n => (n.staff === 1 && n.hand === 'right') || (n.staff === 2 && n.hand === 'left'))
      && noteList.some(n => n.staff === 1) && noteList.some(n => n.staff === 2), item.arrangementId);
    check('scans: the print gives no tempo, so the default tempo is recorded as the practice tempo and no source tempo is claimed',
      item.sourceTempo === null && a?.sourceTempo === null && a?.tempo === 120 && warnings.some(w => /No opening tempo/.test(w)), item.arrangementId);
    check('scans: the only parser warnings are the two-staff hands and default-tempo notices',
      warnings.every(w => /^Hands are suggested from the two staves/.test(w) || /^No opening tempo/.test(w)), item.arrangementId);
  }

  // Derived arrangements regenerate byte for byte from their recipes.
  check('derived: every recipe has a bundled arrangement', recipes.every(r => arrangementIds.includes(r.id)) && derivations.length === recipes.length, 'recipe/arrangement mismatch');
  for (const out of derivations) {
    const song = seeds.songs.find((s: Json) => s.id === out.songId);
    const fromOsl = out.sourceKind === 'osl';
    const piece = fromOsl ? undefined : Object.values(lock).find(p => p.mutopiaId === out.sourceMutopiaId)!;
    const oslPiece = fromOsl ? oslLock[out.sourceArrangementId] : undefined;
    const file = (piece?.file ?? oslPiece?.file)!;
    const bytes = new Uint8Array(readFileSync(join(root, file)));
    const parsed = parseFile(file);
    const rebuilt = derive(out.recipe, parsed, piece ? mutopiaSource(piece) : oslSource(oslPiece!, parsed.pickupBeats ?? 0), bytes, song.title, seeds.composers[song.composer].name);
    check('derived: recipes regenerate the bundled bytes exactly',
      sha(Buffer.from(rebuilt.xml)) === arrangements.find(a => a.id === out.id)?.scoreFile.sha256 && rebuilt.quantizationErrors === 0, out.id);
    check('derived: the source of every recipe is recorded and unchanged', sha(bytes) === out.sourceSha256 && (!oslPiece || oslPiece.sha256 === out.sourceSha256), out.id);
  }
  for (const piece of Object.values(oslLock) as Json[]) {
    const disk = existsSync(join(root, piece.file)) ? new Uint8Array(readFileSync(join(root, piece.file))) : undefined;
    const xml = disk ? Buffer.from(disk).toString('utf8') : '';
    check('osl: files exist, hash correctly and state CC0 1.0 with Open Score Library as arranger and no third-party source',
      !!disk && sha(disk) === piece.sha256 && /<rights>[^<]*CC0 1\.0/.test(xml) && /<creator type="arranger">Open Score Library<\/creator>/.test(xml)
      && !/<source>|musescore\.com/.test(xml) && !piece.slug.startsWith('domain-') && /^CC0/.test(piece.pageLicense), `osl ${piece.arrangementId}`);
  }
  check('noctave: the legal notice that keeps catalogue scores under their own licence is recorded',
    noctave.legalNotice?.url === 'https://noctavepiano.com/en/legal-notice/' && /each keeps its license \(CC0, CC BY or CC BY-SA\)/.test(noctave.legalNotice?.statement ?? '')
    && /does not apply to the components and content under free licences/.test(noctave.legalNotice?.reservation ?? ''), 'legal notice');
  for (const piece of Object.values(noctave.pieces)) {
    const disk = existsSync(join(root, piece.file)) ? new Uint8Array(readFileSync(join(root, piece.file))) : undefined;
    let xml = '';
    let rootSha = '';
    try {
      const entries = disk ? unzipSync(disk) : {};
      const rootFile = strFromU8(entries['META-INF/container.xml'] ?? new Uint8Array()).match(/full-path="([^"]+)"/)?.[1];
      if (rootFile && rootFile === piece.rootFile && entries[rootFile]) {
        xml = strFromU8(entries[rootFile]);
        rootSha = sha(entries[rootFile]);
      }
    } catch { /* reported below */ }
    const rights = [...xml.matchAll(/<rights[^>]*>([\s\S]*?)<\/rights>/g)].map(m => m[1].trim().replace(/&amp;/g, '&'));
    check('noctave: MXL files exist, hash correctly (archive and score), and carry the recorded rights field, Noctave as arranger, bars, staves and tempo',
      !!disk && sha(disk) === piece.sha256 && disk.length === piece.bytes && rootSha === piece.rootSha256 && rights[0] === piece.headerRights
      && /<creator type="arranger">Noctave<\/creator>/.test(xml) && (xml.match(/<measure /g) ?? []).length === piece.measures
      && xml.includes(`<staves>${piece.staves}</staves>`) && xml.includes(`tempo="${piece.tempo}"`) && piece.fileUrl.startsWith('https://'), `noctave ${piece.arrangementId}`);
    check('noctave: every locked edition is offered in the catalogue', arrangements.some(a => a.id === piece.arrangementId && a.contentUri === piece.file), `noctave ${piece.arrangementId}`);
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
    if (a.kind === 'midi-melody') {
      const pin = melodies.find(p => p.arrangementId === a.id);
      check('parser: melody matches every original pitch, channel, attack, release, velocity and tempo',
        !!pin && existsSync(join(root, pin.source.file)) && matchesMelody(pin, song) && a.handMode === 'right_hand', where);
    }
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
    // The parser flags a final bar that is shorter than the meter. That is correct when the piece starts with a pickup
    // and the last bar completes it (pickup + last bar = one full bar), as engraved in the source.
    const completesPickup = (m: (typeof grid)[number], i: number) => {
      const used = Math.max(0, ...notes.filter(n => n.measure === m.measure).map(n => n.startBeat + n.durationBeats)) - m.startBeat;
      return i === grid.length - 1 && (song.pickupBeats ?? 0) > 0 && Math.abs((song.pickupBeats ?? 0) + used - barLength(song)) < 1e-4;
    };
    const gridOk = grid.length === song.totalMeasures && grid.every((m, i) => m.measure === i + 1 && m.durationBeats > 0
      && (i === 0 || Math.abs(m.startBeat - (grid[i - 1].startBeat + grid[i - 1].durationBeats)) < 1e-4) && (!m.meterMismatch || completesPickup(m, i)));
    check('notation: measure grid is contiguous with no meter mismatch', gridOk, where);
    const misplaced = notes.filter(n => {
      const m = grid[n.measure - 1];
      return !m || n.startBeat < m.startBeat - 1e-4 || n.startBeat >= m.startBeat + m.durationBeats + 1e-4;
    }).length;
    check('notation: every note lies inside its measure (sheet and tiles agree)', misplaced === 0, `${where}: ${misplaced} notes`);
    if (a.sourceFormat === 'musicxml') {
      check('notation: pickup measure is declared', (song.pickupBeats ?? 0) === a.pickupBeats, `${where}: ${song.pickupBeats} vs ${a.pickupBeats}`);
    }
    if (files.find(x => x.arrangementId === a.id)?.source?.kind === 'noctave') {
      check('notation: Noctave editions lose nothing on import (no untimed grace notes, unpitched or cue notes)',
        !(song.metadata.warnings ?? []).some(w => /Grace notes|Unpitched or cue/.test(w)), where);
    }

    // Hands.
    check('hands: assignment reproduces', JSON.stringify(hands) === JSON.stringify(a.handAssignment), where);
    const withHand = (h: string) => hands.filter(x => x.hand === h).length;
    const expectedMode = withHand('left') && !withHand('right') ? 'left_hand' : withHand('right') && !withHand('left') ? 'right_hand' : 'both_hands';
    check('hands: hand mode matches the assignment', a.handMode === expectedMode || hands.some(h => h.hand === 'both'), where);
    if (hands.some(h => h.hand === 'both')) {
      const staffMean = (s: number) => {
        const list = notes.filter(n => n.staff === s);
        return list.reduce((sum, n) => sum + n.midiNote, 0) / Math.max(list.length, 1);
      };
      check('hands: a two-staff piano part has an upper and a lower staff, confirmed by register (upper at least 4 semitones above lower)',
        notes.some(n => n.staff === 1) && notes.some(n => n.staff === 2) && staffMean(1) - staffMean(2) >= 4, where);
      check('hands: a two-staff piano part is catalogued as both hands', a.handMode === 'both_hands' && a.handsStatus === 'explicit', where);
    }
    if (a.handsStatus === 'unknown') {
      check('hands: unknown hands are declared, never guessed', hands.some(h => h.hand === 'unknown') && Object.keys(a.trackHands).length === 0, where);
    } else if (a.handsStatus === 'inferred') {
      const mean = (hand: string) => {
        const list = song.tracks.filter(t => hands.find(h => h.trackId === t.id)?.hand === hand).flatMap(t => t.notes);
        return list.reduce((s, n) => s + n.midiNote, 0) / Math.max(list.length, 1);
      };
      check('hands: inferred hands are confirmed by register (right at least 4 semitones above left)', mean('right') - mean('left') >= 4, where);
    }
    check('hands: converted and derived arrangements name their hands explicitly', a.kind === 'full-score' || (a.handsStatus === 'explicit'
      && hands.every(h => h.source === 'explicit' || (h.source === 'single-track' && h.hand === 'both'))), where);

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
