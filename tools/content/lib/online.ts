// Online provenance re-check: downloads every locked source again and compares the bytes with the
// locked SHA-256, plus what the publisher states today (Mutopia LilyPond header and listing, Open Score
// Library page and MusicXML <rights>, Noctave edition page, .mxl <rights> and legal notice, Commons and
// Internet Archive metadata APIs, NDL IIIF manifest and OAI record). Each result is keyed
// to the lock it checked, so a later lock change makes it stale instead of counting as re-verified.
// Sequential, rate limited and identified.
import { strFromU8, unzipSync } from 'fflate';
import { sha256 } from './derive';
import { spdxFromText, type ContentSet } from './rights';
import { retrievePerformance } from './commonsMidi';
import { melodies } from './midiMelodies';

const UA = 'KeyFlow-QA-provenance-recheck/1.0 (re-verifies bundled public-domain and CC files; repository om306316/pianoteach)';
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
type Json = Record<string, any>;

// What each source kind's re-check compares. Kinds not listed have no verifier and always fail.
export const METHODS: Record<string, string> = {
  'mutopia-project': 'Bytes: MIDI file and LilyPond source re-downloaded and hashed. Statement: licence in the LilyPond header and on the piece listing.',
  'open-score-library': 'Bytes: MusicXML re-downloaded and hashed. Statement: CC0 in the file\'s <rights> element and on the piece page.',
  'wikimedia-commons': 'Bytes: PDF re-downloaded and hashed. Publisher metadata: SHA-1 and licence reported by the Commons API. The LilyPond source has no public URL in the lock and is checked locally only.',
  'commons-midi': 'Original SMF, byte count and both hashes; matching Commons revision, performer, uploader, PD-self template and cited score.',
  'tagore-swaralipi': 'Pinned MIDI, notation metadata and data-specific CC BY 4.0 statement. The MIT grant for software is not used.',
  'keynata-commons': 'Pinned guide MIDI and publisher hash, track metadata and CC0 dedication for the music and MIDI.',
  'internet-archive-scan': 'Bytes: scan PDF re-downloaded and hashed. Publisher metadata: SHA-1 and licence URL reported by the Internet Archive metadata API (the library\'s Public Domain Mark, not a licence).',
  'ndl-scan': 'Bytes: both IIIF frames re-downloaded and hashed. Publisher metadata: the IIIF manifest (Access Restrictions PDM; each canvas still serves the locked frame URL and size) and the OAI record (dcterms:rights PDM), compared by field, not by bytes. The NDL item record has no recorded fetch URL and is checked locally only.',
  noctave: 'Bytes: .mxl re-downloaded and hashed; its root score hashed and its <rights> compared with the lock. Statement: the edition page shows the locked licence sentence (with the CC BY credit) and the licence link; the legal notice still keeps catalogue scores under their own licence.',
};

const pageText = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&rsquo;|&#8217;/g, '’').replace(/&ldquo;|&#8220;/g, '“')
  .replace(/&rdquo;|&#8221;/g, '”').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export interface OnlineTarget {
  kind: string;
  id: string;
  songId: string;
  role: string;
  file: string;
  // Every locked hash and URL the check relies on, plus the expected licence.
  lock: string;
  expectedSpdx: string | null;
  supported: boolean;
  ref: Json;
}

export interface RecheckEntry {
  kind: string;
  id: string;
  songId: string;
  role: string;
  file: string;
  lock: string;
  method: string;
  bytesMatch: boolean | null;
  publisherHashMatches: boolean | null;
  sourceMatches: boolean | null;
  statedLicence: string | null;
  spdx: string | null;
  expectedSpdx: string | null;
  pageShowsLicence: boolean | null;
  ok: boolean;
  error?: string;
}

export interface Recheck {
  schemaVersion: 2;
  note: string;
  checkedOn: string;
  userAgent: string;
  totals: { checked: number; ok: number; failed: number };
  entries: RecheckEntry[];
}

export interface OnlineCoverage {
  targets: number;
  current: number;
  missing: string[];
  stale: string[];
  failed: string[];
  unsupported: string[];
  checkedOn: string | null;
  ok: boolean;
}

function header(source: string) {
  const block = source.match(/\\header\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? '';
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/^\s*([A-Za-z]+)\s*=\s*"((?:[^"\\]|\\.)*)"/gm)) out[m[1]] = m[2];
  return out;
}

// The sources the current content depends on, each with the lock its re-check must match.
export function onlineTargets(set: ContentSet): OnlineTarget[] {
  const files: Json[] = set.manifest.files;
  const targets: OnlineTarget[] = [];
  for (const piece of Object.values(set.mutopia).sort((a, b) => a.mutopiaId - b.mutopiaId)) {
    const record = files.find(f => f.source?.kind === 'mutopia-project' && f.source.pieceId === piece.mutopiaId);
    const expectedSpdx = record ? record.license.spdx : 'LicenseRef-Public-Domain';
    targets.push({
      kind: 'mutopia-project', id: `mutopia:${piece.mutopiaId}`, songId: piece.songId, role: piece.role, file: piece.file, expectedSpdx, supported: true, ref: piece,
      lock: `sha256:${piece.sha256}@${piece.midUrl}|sha256:${piece.ly?.sha256}@${piece.lyUrl}|page:${piece.infoUrl}|licence:${expectedSpdx}`,
    });
  }
  for (const source of Object.values(set.commons)) {
    targets.push({
      kind: 'wikimedia-commons', id: `commons:${source.commonsTitle}`, songId: source.songId, role: 'transcription source', file: source.file, expectedSpdx: 'CC0-1.0', supported: true, ref: source,
      lock: `sha256:${source.sha256}@${source.fileUrl}|sha1:${source.sha1}@${source.commonsTitle}|licence:CC0-1.0`,
    });
  }
  for (const pin of set.performances) {
    targets.push({
      kind: 'commons-midi', id: `commons-midi:${pin.arrangementId}`, songId: pin.songId, role: 'bundled arrangement', file: pin.file,
      expectedSpdx: 'LicenseRef-Public-Domain', supported: true, ref: pin,
      lock: `sha256:${sha256(JSON.stringify(pin))}`,
    });
  }
  for (const pin of melodies) {
    targets.push({
      kind: pin.source.kind, id: `melody:${pin.songId}`, songId: pin.songId, role: 'source MIDI', file: pin.source.file,
      expectedSpdx: pin.source.license, supported: true, ref: pin.source, lock: `sha256:${sha256(JSON.stringify(pin.source))}`,
    });
  }
  for (const piece of Object.values(set.osl)) {
    targets.push({
      kind: 'open-score-library', id: `osl:${piece.slug}`, songId: piece.songId, role: 'bundled arrangement', file: piece.file, expectedSpdx: 'CC0-1.0', supported: true, ref: piece,
      lock: `sha256:${piece.sha256}@${piece.fileUrl}|page:${piece.pageUrl}|licence:CC0-1.0`,
    });
  }
  for (const scan of (set.manifest.scanSources ?? []).filter((x: Json) => /archive\.org\/details\//.test(x.recordUrl ?? ''))) {
    const identifier = /archive\.org\/details\/([^/?#]+)/.exec(scan.recordUrl)?.[1] ?? '';
    targets.push({
      kind: 'internet-archive-scan', id: `ia:${identifier}`, songId: scan.songId, role: 'transcription source (scan)', file: scan.file, expectedSpdx: 'Public Domain Mark 1.0', supported: true, ref: scan,
      lock: `sha256:${scan.sha256}@${scan.fileUrl}|sha1:${scan.sha1}@${identifier}|mark:${scan.licenceUrl}`,
    });
  }
  for (const item of set.ndl.filter(i => files.some(f => f.arrangementId === i.arrangementId && f.source?.kind === 'ndl-scan'))) {
    const ndl = item.ndl ?? {};
    targets.push({
      kind: 'ndl-scan', id: `ndl:${ndl.pid}`, songId: item.songId, role: 'transcription source (scan)', file: (ndl.frames ?? []).map((x: Json) => x.file).join(', '),
      expectedSpdx: 'Public Domain Mark (NDL)', supported: true, ref: ndl,
      lock: [...(ndl.frames ?? []).map((x: Json) => `sha256:${x.sha256}@${x.url}|canvas:${x.canvas}:${x.width}x${x.height}`), `manifest:${ndl.records?.manifest?.url}`, `oai:${ndl.records?.oai?.url}`, 'rights:PDM'].join('|'),
    });
  }
  const noctaveIds = new Set(files.filter(f => f.source?.kind === 'noctave').map(f => f.arrangementId));
  for (const piece of Object.values(set.noctave).filter(p => noctaveIds.has(p.arrangementId))) {
    targets.push({
      kind: 'noctave', id: `noctave:${piece.slug}`, songId: piece.songId, role: 'bundled arrangement', file: piece.file, expectedSpdx: piece.license, supported: true, ref: piece,
      lock: `sha256:${piece.sha256}@${piece.fileUrl}|root:${piece.rootFile}:${piece.rootSha256}|page:${piece.pageUrl}|licence:${piece.license}|credit:${piece.credit ?? ''}`,
    });
  }
  if (noctaveIds.size) {
    const legal = set.noctaveLegal ?? {};
    targets.push({
      kind: 'noctave', id: 'noctave:legal-notice', songId: '', role: 'publisher legal notice', file: '', expectedSpdx: null, supported: !!set.noctaveLegal, ref: legal,
      lock: `page:${legal.url}|updated:${legal.lastUpdated}|statement:${legal.statement}|reservation:${legal.reservation}`,
    });
  }
  // A source this tool cannot re-verify is listed so that it fails rather than being skipped.
  for (const f of files.filter(x => x.source && !(x.source.kind in METHODS))) {
    targets.push({
      kind: f.source.kind, id: `unverified:${f.arrangementId}`, songId: f.songId, role: 'bundled arrangement', file: f.file, expectedSpdx: f.license?.spdx ?? null,
      supported: false, ref: f, lock: `${f.source.kind}:sha256:${f.sha256}@${f.source.fileUrl}`,
    });
  }
  return targets;
}

// Which current sources have a passing re-check of exactly their current lock.
export function onlineCoverage(set: ContentSet, recheck: Recheck | undefined): OnlineCoverage {
  const targets = onlineTargets(set);
  const coverage: OnlineCoverage = { targets: targets.length, current: 0, missing: [], stale: [], failed: [], unsupported: [], checkedOn: recheck?.checkedOn ?? null, ok: false };
  for (const t of targets) {
    if (!t.supported) coverage.unsupported.push(t.id);
    const entry = recheck?.schemaVersion === 2 ? recheck.entries.find(e => e.id === t.id) : undefined;
    if (!entry) coverage.missing.push(t.id);
    else if (entry.lock !== t.lock) coverage.stale.push(t.id);
    else if (!entry.ok) coverage.failed.push(t.id);
    else coverage.current++;
  }
  coverage.ok = coverage.current === coverage.targets && !coverage.unsupported.length;
  return coverage;
}

export async function recheckOnline(set: ContentSet, log: (line: string) => void = () => {}): Promise<Recheck> {
  const cache = new Map<string, Uint8Array>();
  async function get(url: string) {
    if (cache.has(url)) return cache.get(url)!;
    await sleep(1200);
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    cache.set(url, bytes);
    return bytes;
  }
  async function member(url: string) {
    const [base, entry] = url.split('#');
    const bytes = await get(base);
    if (!entry) return bytes;
    const file = unzipSync(bytes)[entry];
    if (!file) throw new Error(`${entry} is not in ${base}`);
    return file;
  }
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

  const entries: RecheckEntry[] = [];
  for (const t of onlineTargets(set)) {
    const entry: RecheckEntry = {
      kind: t.kind, id: t.id, songId: t.songId, role: t.role, file: t.file, lock: t.lock, method: METHODS[t.kind] ?? 'none',
      bytesMatch: null, publisherHashMatches: null, sourceMatches: null, statedLicence: null, spdx: null, expectedSpdx: t.expectedSpdx, pageShowsLicence: null, ok: false,
    };
    const r = t.ref;
    try {
      if (!t.supported) {
        entry.error = `no online verifier for source kind "${t.kind}"; add a source-specific one to tools/content/lib/online.ts`;
      } else if (t.kind === 'mutopia-project') {
        entry.bytesMatch = sha256(await member(r.midUrl)) === r.sha256;
        const ly = text(await member(r.lyUrl));
        entry.sourceMatches = sha256(new TextEncoder().encode(ly)) === r.ly.sha256;
        const meta = header(ly);
        entry.statedLicence = meta.license || meta.copyright || meta.mutopiacopyright || null;
        entry.spdx = spdxFromText(entry.statedLicence ?? undefined) ?? null;
        const page = text(await get(r.infoUrl));
        const shown = t.expectedSpdx === 'LicenseRef-Public-Domain' ? /public\s+domain/i
          : new RegExp(`creativecommons\\.org/licenses/${t.expectedSpdx!.replace(/^CC-/, '').replace(/-(\d\.\d)$/, '/$1').toLowerCase()}`, 'i');
        entry.pageShowsLicence = shown.test(page);
        entry.ok = !!(entry.bytesMatch && entry.sourceMatches && entry.spdx === t.expectedSpdx && entry.pageShowsLicence);
      } else if (t.kind === 'tagore-swaralipi' || t.kind === 'keynata-commons') {
        const midi = await get(r.fileUrl);
        const metadata = await get(r.metadataUrl);
        const terms = await get(r.termsUrl);
        const info = JSON.parse(text(metadata));
        entry.bytesMatch = midi.length === r.bytes && sha256(midi) === r.sha256;
        entry.sourceMatches = sha256(metadata) === r.metadataSha256 && sha256(terms) === r.termsSha256;
        if (t.kind === 'tagore-swaralipi') {
          entry.sourceMatches &&= info.id === 'ekla-chalo-re' && info.taal?.matras === 6;
          entry.pageShowsLicence = /DATA \(data\/, derived\/,[^\n]+\n\s*Creative Commons Attribution 4\.0 International/.test(text(terms));
          entry.spdx = entry.pageShowsLicence ? 'CC-BY-4.0' : null;
        } else {
          entry.publisherHashMatches = info.files?.some((f: Json) => f.role === 'guide' && f.format === 'midi'
            && f.sha256 === r.sha256 && f.bytes === r.bytes && r.fileUrl.endsWith(`/${f.name}`)) ?? false;
          entry.pageShowsLicence = info.license?.generated_content === 'CC0-1.0' && /MIDI files and metadata in this release are\s+dedicated to the public domain under CC0 1\.0/.test(text(terms));
          entry.spdx = entry.pageShowsLicence ? 'CC0-1.0' : null;
        }
        entry.statedLicence = entry.spdx;
        entry.ok = entry.bytesMatch && entry.sourceMatches && entry.publisherHashMatches !== false && entry.spdx === t.expectedSpdx;
      } else if (t.kind === 'commons-midi') {
        const pin = set.performances.find(p => p.arrangementId === r.arrangementId)!;
        const download = await retrievePerformance(pin, { userAgent: UA });
        entry.bytesMatch = download.sha256 === pin.sha256;
        entry.publisherHashMatches = download.sha1 === pin.sha1;
        entry.statedLicence = pin.source.licenceTemplate;
        entry.spdx = 'LicenseRef-Public-Domain';
        entry.sourceMatches = entry.pageShowsLicence = true;
        entry.ok = entry.bytesMatch && entry.publisherHashMatches;
      } else if (t.kind === 'wikimedia-commons') {
        entry.bytesMatch = sha256(await get(r.fileUrl)) === r.sha256;
        const api = `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=sha1%7Cextmetadata&titles=${encodeURIComponent(r.commonsTitle)}`;
        const info = JSON.parse(text(await get(api)));
        const meta = (Object.values(info.query.pages)[0] as Json).imageinfo?.[0];
        entry.publisherHashMatches = meta?.sha1 === r.sha1;
        entry.statedLicence = meta?.extmetadata?.LicenseShortName?.value ?? null;
        entry.spdx = spdxFromText(entry.statedLicence ?? undefined) ?? null;
        entry.pageShowsLicence = entry.spdx === 'CC0-1.0';
        entry.ok = !!(entry.bytesMatch && entry.publisherHashMatches && entry.pageShowsLicence);
      } else if (t.kind === 'open-score-library') {
        const bytes = await get(r.fileUrl);
        entry.bytesMatch = sha256(bytes) === r.sha256;
        entry.statedLicence = /<rights\b[^>]*>([^<]*)<\/rights>/.exec(text(bytes))?.[1]?.trim() ?? null;
        entry.spdx = /\bCC0\b/.test(entry.statedLicence ?? '') ? 'CC0-1.0' : null;
        const page = text(await get(r.pageUrl));
        entry.pageShowsLicence = /\bCC0\b/.test(page) && /publicdomain\/zero\/1\.0/.test(page);
        entry.ok = !!(entry.bytesMatch && entry.spdx === 'CC0-1.0' && entry.pageShowsLicence);
      } else if (t.kind === 'ndl-scan') {
        const frames: Json[] = r.frames ?? [];
        const hashes = [];
        for (const frame of frames) hashes.push(sha256(await get(frame.url)) === frame.sha256);
        entry.bytesMatch = frames.length > 0 && hashes.every(Boolean);
        const iiif = JSON.parse(text(await get(r.records.manifest.url)));
        const access = iiif.metadata?.find((m: Json) => m.label === 'Access Restrictions')?.value ?? null;
        entry.sourceMatches = frames.every(frame => {
          const image = iiif.sequences?.[0]?.canvases?.[frame.canvas - 1]?.images?.[0]?.resource;
          return image?.['@id'] === frame.url && image?.width === frame.width && image?.height === frame.height;
        });
        const oai = text(await get(r.records.oai.url));
        const oaiRights = /<dcterms:rights>([^<]*)<\/dcterms:rights>/.exec(oai)?.[1] ?? null;
        entry.statedLicence = `manifest Access Restrictions ${access}; OAI dcterms:rights ${oaiRights}`;
        entry.spdx = access === 'PDM' && oaiRights === 'PDM' && oai.includes(`info:ndljp/pid/${r.pid}`) ? 'Public Domain Mark (NDL)' : null;
        entry.pageShowsLicence = entry.spdx !== null;
        entry.ok = !!(entry.bytesMatch && entry.sourceMatches && entry.spdx === t.expectedSpdx);
      } else if (t.kind === 'noctave' && t.id === 'noctave:legal-notice') {
        const page = pageText(text(await get(r.url)));
        entry.statedLicence = r.lastUpdated;
        entry.pageShowsLicence = page.includes(pageText(r.statement)) && page.includes(pageText(r.reservation)) && page.includes(r.lastUpdated);
        entry.ok = !!entry.pageShowsLicence;
      } else if (t.kind === 'noctave') {
        const bytes = await get(r.fileUrl);
        entry.bytesMatch = sha256(bytes) === r.sha256;
        const zip = unzipSync(bytes);
        const rootFile = /full-path="([^"]+)"/.exec(strFromU8(zip['META-INF/container.xml'] ?? new Uint8Array()))?.[1];
        const score = rootFile === r.rootFile && rootFile ? zip[rootFile] : undefined;
        entry.sourceMatches = !!score && sha256(score) === r.rootSha256;
        entry.statedLicence = score ? /<rights\b[^>]*>([\s\S]*?)<\/rights>/.exec(strFromU8(score))?.[1]?.trim().replace(/&amp;/g, '&') ?? null : null;
        entry.spdx = entry.statedLicence === r.headerRights ? r.license : null;
        const html = text(await get(r.pageUrl));
        const page = pageText(html);
        entry.pageShowsLicence = page.includes(pageText(r.pageLicense)) && html.includes(r.licenseUrl) && (!r.credit || page.includes(r.credit));
        entry.ok = !!(entry.bytesMatch && entry.sourceMatches && entry.spdx === t.expectedSpdx && entry.pageShowsLicence);
      } else if (t.kind === 'internet-archive-scan') {
        const identifier = t.id.slice(3);
        const name = decodeURIComponent(r.fileUrl.split('/').pop() ?? '');
        entry.bytesMatch = sha256(await get(r.fileUrl)) === r.sha256;
        const meta = JSON.parse(text(await get(`https://archive.org/metadata/${identifier}`)));
        entry.publisherHashMatches = meta.files?.some((f: Json) => f.name === name && f.sha1 === r.sha1) ?? false;
        entry.statedLicence = meta.metadata?.licenseurl ?? null;
        entry.spdx = /publicdomain\/mark\/1\.0/.test(entry.statedLicence ?? '') ? 'Public Domain Mark 1.0' : null;
        entry.pageShowsLicence = entry.spdx !== null;
        entry.ok = !!(entry.bytesMatch && entry.publisherHashMatches && entry.pageShowsLicence);
      }
    } catch (error) {
      entry.error = (error as Error).message;
    }
    entry.ok = !!entry.ok;
    entries.push(entry);
    log(`${entry.ok ? 'ok  ' : 'FAIL'} ${entry.id} ${entry.songId}${entry.ok ? '' : ` ${JSON.stringify({ ...entry, kind: undefined, file: undefined, lock: undefined, method: undefined })}`}`);
  }

  const ok = entries.filter(e => e.ok).length;
  return {
    schemaVersion: 2,
    note: 'Generated by `npx tsx tools/content/qa.ts --online`. Each entry records the lock it checked; it counts only while that lock is unchanged.',
    checkedOn: new Date().toISOString().slice(0, 10), userAgent: UA,
    totals: { checked: entries.length, ok, failed: entries.length - ok }, entries,
  };
}

