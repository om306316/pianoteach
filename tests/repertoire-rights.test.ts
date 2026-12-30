import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { onlineCoverage, onlineTargets, type Recheck } from '../tools/content/lib/online';
import { releaseStatus, UI_COMMAND, type ReleaseStatus } from '../tools/content/lib/release';
import { renderReport, type PracticeReport } from '../tools/content/lib/report';
import { auditRights, licencePolicy, loadContentSet, SOURCE_HOLDS, spdxFromText, type ContentSet, type Register } from '../tools/content/lib/rights';

const set = loadContentSet();
const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'));
const register = read<Register>('content/qa/rights-register.json');
const practice = read<PracticeReport>('content/qa/practice-report.json');
const committedStatus = read<ReleaseStatus>('content/qa/release-status.json');
const online = existsSync('content/qa/online-recheck.json') ? read<Recheck>('content/qa/online-recheck.json') : undefined;
const audit = auditRights(set, register);
const arrangements: any[] = set.catalogue.songs.flatMap((s: any) => s.arrangements);
const bundledIds: string[] = arrangements.filter(a => a.id in set.scores).map(a => a.id).sort();

test('every catalogue arrangement passes the rights and provenance audit', () => {
  assert.deepEqual(audit.failures, []);
  assert.ok(audit.register.arrangements.length > 0);
  assert.ok(audit.register.arrangements.every(e => e.verification === 'verified' && e.evidence.length >= 2));
});

test('bundled means present in scores.json, and only bundled arrangements count as played', () => {
  assert.equal(audit.register.totals.bundled, bundledIds.length);
  assert.equal(audit.register.totals.prepared, arrangements.length - bundledIds.length);
  assert.deepEqual(practice.arrangements.map(a => a.id).sort(), bundledIds, 'run `npx tsx tools/content/qa.ts` after changing content');
  const failed = practice.arrangements.filter(a => !a.passed || a.failures.length);
  assert.deepEqual(failed.map(a => a.id), []);
  for (const e of audit.register.arrangements.filter(x => x.delivery === 'prepared')) {
    assert.ok(!practice.arrangements.some(a => a.id === e.arrangementId), `${e.arrangementId} is prepared but reported as played`);
  }
});

test('the committed register, practice report, release status and document are current', () => {
  assert.deepEqual(register, audit.register, 'run `npx tsx tools/content/qa.ts`');
  const coverage = onlineCoverage(set, online);
  const status = releaseStatus({ failures: audit.failures, register: audit.register, practice, coverage, ui: committedStatus.checks.find(c => c.id === 'ui')?.ok
    ? { ran: true, ok: true, command: UI_COMMAND, summary: committedStatus.checks.find(c => c.id === 'ui')!.detail.replace(`${UI_COMMAND}: `, '') }
    : { ran: false, ok: false, command: UI_COMMAND, summary: 'not run' } });
  assert.deepEqual(committedStatus, status, 'run `npx tsx tools/content/qa.ts`');
  assert.equal(readFileSync('content/qa/QA_REPORT.md', 'utf8'), renderReport(audit.register, practice, online, coverage, status), 'run `npx tsx tools/content/qa.ts`');
  assert.deepEqual(coverage.failed, [], 'an online re-check of a current lock failed');
  if (process.env.KEYFLOW_QA_RELEASE === '1') {
    const open = status.checks.filter(c => !c.ok).map(c => `${c.label}: ${c.detail}`);
    assert.deepEqual(open, [], 'release evidence needs every check: run `npx tsx tools/content/qa.ts --online --release`');
  }
});

test('release status needs every check, never practice alone', () => {
  const coverage = onlineCoverage(set, online);
  const perfectPractice: PracticeReport = { ...practice, provisional: false, loader: 'src/repertoire/arrangements.ts', renderer: 'score time', productionPath: true };
  const allOnline = { ...coverage, current: coverage.targets, missing: [], stale: [], failed: [], unsupported: [], ok: true };
  const ui = { ran: true, ok: true, command: UI_COMMAND, summary: '3 passed, 3 total' };
  const ready = releaseStatus({ failures: [], register: audit.register, practice: perfectPractice, coverage: allOnline, ui });
  assert.equal(ready.ready, audit.failures.length === 0 && practice.totals.failed === 0 && audit.register.totals.withProvenance === audit.register.totals.arrangements);
  const notReady = (label: string, change: Partial<Parameters<typeof releaseStatus>[0]>, id: string) => {
    const s = releaseStatus({ failures: [], register: audit.register, practice: perfectPractice, coverage: allOnline, ui, ...change });
    assert.equal(s.ready, false, label);
    assert.equal(s.checks.find(c => c.id === id)?.ok, false, label);
  };
  notReady('rights failure with perfect practice', { failures: ['x: licence refused'] }, 'rights');
  notReady('stale online re-check', { coverage: { ...allOnline, current: allOnline.current - 1, stale: ['mutopia:1'], ok: false } }, 'online');
  notReady('source without a verifier', { coverage: { ...allOnline, unsupported: ['unverified:x'], ok: false } }, 'online');
  notReady('stand-in loader', { practice: { ...perfectPractice, provisional: true } }, 'loader');
  notReady('legacy renderer', { practice: { ...perfectPractice, renderer: 'legacy beats' } }, 'renderer');
  notReady('mounted tests not run', { ui: { ran: false, ok: false, command: UI_COMMAND, summary: 'not run' } }, 'ui');
});

test('an online result counts only for the lock it checked', t => {
  const targets = onlineTargets(set);
  if (!targets.length) return t.skip('no locked sources');
  const fresh: Recheck = {
    schemaVersion: 2, note: '', checkedOn: '2026-12-26', userAgent: '', totals: { checked: targets.length, ok: targets.length, failed: 0 },
    entries: targets.map(x => ({ kind: x.kind, id: x.id, songId: x.songId, role: x.role, file: x.file, lock: x.lock, method: '', bytesMatch: true, publisherHashMatches: null,
      sourceMatches: null, statedLicence: null, spdx: null, expectedSpdx: x.expectedSpdx, pageShowsLicence: true, ok: x.supported })),
  };
  assert.equal(onlineCoverage(set, fresh).current, targets.filter(x => x.supported).length);
  const changed = structuredClone(set);
  const piece = Object.values(changed.mutopia)[0];
  piece.sha256 = '0'.repeat(64);
  const after = onlineCoverage(changed, fresh);
  assert.deepEqual(after.stale, [`mutopia:${piece.mutopiaId}`]);
  assert.equal(after.ok, false);
  assert.equal(onlineCoverage(set, { ...fresh, schemaVersion: 1 } as unknown as Recheck).current, 0, 'results without lock keys never count');
  const unknown = structuredClone(set);
  const record = unknown.manifest.files.find((f: any) => f.source);
  record.source.kind = 'ndl';
  const blocked = onlineCoverage(unknown, fresh);
  assert.ok(blocked.unsupported.includes(`unverified:${record.arrangementId}`) && !blocked.ok, 'a source kind without an online verifier fails closed');
  for (const piece of Object.values(set.noctave)) assert.ok(targets.some(x => x.id === `noctave:${piece.slug}` && x.lock.includes(piece.rootSha256)), piece.arrangementId);
});

test('copyrighted and unverified works carry metadata only and ask for an import', () => {
  const restricted = set.catalogue.songs.filter((s: any) => ['copyrighted', 'unverified'].includes(s.copyright.status));
  assert.ok(restricted.length > 0);
  for (const song of restricted) {
    assert.equal(song.arrangements.length, 0, song.id);
    assert.equal(song.contentStatus, 'user_import_required', song.id);
    assert.equal(song.artwork, null, song.id);
    assert.ok(!('lyrics' in song), song.id);
    assert.ok(!set.manifest.files.some((f: any) => f.songId === song.id), song.id);
  }
});

test('licence text maps to SPDX and to what KeyFlow may do', () => {
  assert.equal(spdxFromText('Public Domain'), 'LicenseRef-Public-Domain');
  assert.equal(spdxFromText('Creative Commons Attribution 3.0'), 'CC-BY-3.0');
  assert.equal(spdxFromText('Creative Commons Attribution-ShareAlike 2.5'), 'CC-BY-SA-2.5');
  assert.equal(spdxFromText('Creative Commons Attribution-NonCommercial-ShareAlike 4.0'), 'CC-BY-NC-SA-4.0');
  assert.equal(spdxFromText('CC0'), 'CC0-1.0');
  assert.equal(spdxFromText('Creative Commons Attribution 4.0 International'), 'CC-BY-4.0');
  assert.equal(spdxFromText('Creative Commons Attribution-ShareAlike 3.0 Germany'), null, 'ported licences are not recognised');
  assert.equal(spdxFromText('All rights reserved'), null);
  assert.equal(spdxFromText(''), undefined);
  const actions = (spdx: string | null) => { const p = licencePolicy(spdx); return [p.commercialUse, p.redistribution, p.modification]; };
  assert.deepEqual(actions('CC0-1.0'), ['allowed', 'allowed', 'allowed']);
  assert.deepEqual(actions('CC-BY-4.0'), ['allowed_with_conditions', 'allowed_with_conditions', 'allowed_with_conditions']);
  assert.deepEqual([...actions('CC-BY-SA-4.0'), licencePolicy('CC-BY-SA-4.0').shareAlike], ['allowed_with_conditions', 'allowed_with_conditions', 'allowed_with_conditions', true]);
  assert.deepEqual(actions(null), ['owner_decision', 'owner_decision', 'owner_decision'], 'no licence applied grants nothing');
  // Only cc_licence is a licence; a designation, a dedication and "no licence" are kept apart.
  assert.deepEqual(['LicenseRef-Public-Domain', 'CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0', 'CC-BY-SA-2.5', null].map(s => [licencePolicy(s).basis, licencePolicy(s).ship]), [
    ['pd_designation', 'allowed'], ['cc0_dedication', 'allowed'], ['cc_licence', 'allowed_with_conditions'], ['cc_licence', 'allowed_with_conditions'],
    ['cc_licence', 'allowed_with_conditions'], ['owner_decision', 'owner_decision']]);
  for (const spdx of ['CC-BY-NC-4.0', 'CC-BY-ND-4.0', 'CC-BY-2.0', 'CC-BY-SA-2.0', 'CC-BY-9.9', 'CC-BY-SA-3.0-DE', 'CC0-2.0', 'LicenseRef-Proprietary', 'MIT']) {
    const p = licencePolicy(spdx);
    assert.deepEqual([p.basis, p.ship, p.commercialUse, p.redistribution, p.modification], ['unsupported', 'refused', 'not_allowed', 'not_allowed', 'not_allowed'], spdx);
  }
  for (const url of ['https://github.com/lucasnfe/adl-piano-midi/raw/master/midi/Pop/x.mid', 'https://github.com/cheriell/ClassicalPianoMIDI-dataset/blob/main/midis/x.mid',
    'https://github.com/nightingale-ai/midi-data', 'https://raw.githubusercontent.com/jkleinne/PianoSheets/master/x.pdf', 'https://github.com/qiao/openpiano/raw/main/public/music/classics/001.mid',
    'https://github.com/LaDoger/music-library/raw/main/files/scores/pachelbel_canon_d.mid', 'https://musescore.com/user/1/scores/2', 'https://www.musicnotes.com/sheetmusic/mtd.asp?ppn=MN0']) {
    assert.ok(SOURCE_HOLDS.some(r => r.pattern.test(url)), url);
  }
  for (const url of ['https://musicnotesdir.com/piece/canon-in-d-easy-piano/', 'https://www.mutopiaproject.org/ftp/BachJS/BWV846/wtk1-prelude1/wtk1-prelude1.mid']) {
    assert.ok(!SOURCE_HOLDS.some(r => r.pattern.test(url)), url);
  }
});

function mutate(change: (copy: ContentSet) => void) {
  const copy = structuredClone(set);
  change(copy);
  return auditRights(copy, register);
}

const fileOf = (copy: ContentSet, predicate: (f: any) => boolean) => copy.manifest.files.find(predicate);

test('the audit rejects restricted, unverifiable or mislabelled content', () => {
  const cases: [string, (copy: ContentSet) => void, RegExp][] = [
    ['software terms instead of the Tagore music grant', c => {
      fileOf(c, f => f.source?.kind === 'tagore-swaralipi').source.license = 'MIT';
    }, /music terms or original bytes differ/],
    ['substituted guide MIDI', c => {
      fileOf(c, f => f.source?.kind === 'keynata-commons').source.sha256 = '0'.repeat(64);
    }, /music terms or original bytes differ/],
    ['backing instead of the published guide', c => {
      const f = fileOf(c, x => x.source?.kind === 'keynata-commons');
      f.source.fileUrl = f.source.fileUrl.replace('_guide.mid', '_karaoke.mid');
    }, /music terms or original bytes differ/],
    ['uncredited source modification', c => {
      fileOf(c, f => f.source?.kind === 'tagore-swaralipi').derivation.method = 'Unmodified';
    }, /credit or change notice/],
    ['a non-commercial licence', c => { fileOf(c, f => f.rightsStatus === 'licensed').license.spdx = 'CC-BY-NC-SA-4.0'; }, /CC-BY-NC-SA-4.0 is refused/],
    ['a research-dataset source', c => { fileOf(c, f => f.source?.kind === 'mutopia-project').source.fileUrl = 'https://github.com/lucasnfe/adl-piano-midi/raw/master/midi/x.mid'; }, /not a source for bundled files/],
    ['a source off the allow-list', c => { fileOf(c, f => f.source?.kind === 'mutopia-project').source.kind = 'web-download'; }, /allow-list/],
    ['a library source with no source-specific check yet', c => { fileOf(c, f => f.source?.kind === 'mutopia-project').source.kind = 'ndl'; }, /source kind ndl is not on the allow-list/],
    ['a MuseScore upload, even under a supported licence', c => {
      const f = fileOf(c, x => x.license.spdx === 'CC-BY-3.0');
      Object.assign(f.license, { spdx: 'CC-BY-4.0', name: 'Creative Commons Attribution 4.0 International', url: 'https://creativecommons.org/licenses/by/4.0/' });
      f.source.fileUrl = 'https://musescore.com/user/1/scores/2';
    }, /User-upload and commercial sheet or MIDI sites/],
    ['a licence the piece header does not state', c => { fileOf(c, f => f.license.spdx === 'CC-BY-SA-2.5').license.spdx = 'CC-BY-SA-4.0'; }, /header says/],
    ['a copyrighted song with notes', c => {
      const song = c.catalogue.songs.find((s: any) => s.copyright.status === 'copyrighted');
      const donor = c.catalogue.songs.find((s: any) => s.arrangements.length);
      song.arrangements = [donor.arrangements[0]];
    }, /must require a user import/],
    ['a reserved id prefix', c => {
      const a = c.catalogue.songs.find((s: any) => s.arrangements.length).arrangements[0];
      fileOf(c, f => f.arrangementId === a.id).arrangementId = `import:${a.id}`;
      c.scores[`import:${a.id}`] = c.scores[a.id];
      delete c.scores[a.id];
      a.id = `import:${a.id}`;
    }, /reserved prefix/],
    ['a KeyFlow original derived from a share-alike file', c => { fileOf(c, f => f.rightsStatus === 'original' && !f.source).derivation.from.license = 'CC-BY-SA-4.0'; }, /public-domain sources/],
    ['a manifest permission that contradicts the licence', c => { fileOf(c, f => f.rightsStatus === 'licensed').commercialUse = 'allowed'; }, /contradicts/],
    ['a composer still in copyright', c => { fileOf(c, f => f.rightsStatus === 'public_domain').composer = { name: 'Someone', diedYear: 1990 }; }, /life \+ 70 has not expired/],
    ['an old publication date overriding a known recent death', c => {
      const f = fileOf(c, x => x.rightsStatus === 'public_domain' && x.source?.kind === 'mutopia-project');
      f.composer = { name: 'Someone', diedYear: 1980 };
      f.compositionStatus = { status: 'public_domain', basis: 'First published in 1833' };
      c.catalogue.songs.find((s: any) => s.id === f.songId).year = 1833;
    }, /does not override a known death year/],
    ['an unknown death year with only a publication date', c => {
      const f = fileOf(c, x => x.rightsStatus === 'public_domain' && x.source?.kind === 'mutopia-project');
      f.composer = { name: 'Someone' };
      f.compositionStatus = { status: 'public_domain', basis: 'First published in 1833' };
      c.catalogue.songs.find((s: any) => s.id === f.songId).year = 1833;
    }, /publication age alone is not accepted/],
    ['an unsupported licence version', c => {
      const f = fileOf(c, x => x.license.spdx === 'CC-BY-3.0');
      Object.assign(f.license, { spdx: 'CC-BY-2.0', name: 'Creative Commons Attribution 2.0', url: 'https://creativecommons.org/licenses/by/2.0/' });
    }, /CC-BY-2.0 is refused/],
    ['a ported licence', c => {
      const f = fileOf(c, x => x.license.spdx === 'CC-BY-SA-3.0');
      Object.assign(f.license, { spdx: 'CC-BY-SA-3.0-DE', name: 'Creative Commons Attribution-ShareAlike 3.0 Germany', url: 'https://creativecommons.org/licenses/by-sa/3.0/de/' });
    }, /CC-BY-SA-3.0-DE is refused/],
    ['a licence URL for another version', c => { fileOf(c, x => x.license.spdx === 'CC-BY-3.0').license.url = 'https://creativecommons.org/licenses/by/4.0/'; }, /does not state CC-BY-3.0/],
    ['a licence name for another licence', c => { fileOf(c, x => x.license.spdx === 'CC-BY-3.0').license.name = 'Creative Commons Attribution-ShareAlike 3.0'; }, /does not state CC-BY-3.0/],
    ['a BY file without its share-alike flag false', c => { fileOf(c, x => x.license.spdx === 'CC-BY-3.0').license.shareAlike = true; }, /licence flags/],
    ['a file with no licence that names a licence URL', c => { fileOf(c, x => x.license.spdx === null).license.url = 'https://creativecommons.org/publicdomain/zero/1.0/'; }, /no licence names a licence URL/],
    ['a public-domain designation from a source other than Mutopia', c => { fileOf(c, x => x.license.spdx === 'LicenseRef-Public-Domain').source.kind = 'open-score-library'; }, /accepted only from mutopia-project/],
    ['an id moved to another song', c => {
      const song = c.catalogue.songs.find((s: any) => s.arrangements.length);
      const other = c.catalogue.songs.find((s: any) => s.arrangements.length && s !== song);
      const a = song.arrangements.pop();
      other.arrangements.push(a);
      fileOf(c, f => f.arrangementId === a.id).songId = other.id;
      a.songId = other.id;
    }, /moved from/],
  ];
  for (const [label, change, expected] of cases) {
    const { failures } = mutate(change);
    assert.ok(failures.some(f => expected.test(f)), `${label} was not rejected: ${failures.slice(0, 3).join(' | ')}`);
  }
});

test('the audit rejects Open Score Library, Noctave, Commons, Internet Archive and NDL records it cannot verify', t => {
  const ndl = (c: ContentSet) => {
    const f = c.manifest.files.find((x: any) => x.source?.kind === 'ndl-scan');
    return f && { f, item: c.ndl.find(i => i.arrangementId === f.arrangementId), song: c.catalogue.songs.find((s: any) => s.id === f.songId),
      a: c.catalogue.songs.flatMap((s: any) => s.arrangements).find((x: any) => x.id === f.arrangementId), record: c.manifest.scanSources.find((x: any) => x.kind === 'ndl-scan') };
  };
  const scanned = (c: ContentSet) => c.manifest.files.find((f: any) => f.source?.kind === 'internet-archive-scan');
  const noctave = (c: ContentSet, spdx: string) => {
    const f = c.manifest.files.find((x: any) => x.source?.kind === 'noctave' && x.license.spdx === spdx);
    return f && { f, lock: c.noctave[f.arrangementId], a: c.catalogue.songs.flatMap((s: any) => s.arrangements).find((x: any) => x.id === f.arrangementId) };
  };
  const controls: [string, (c: ContentSet) => boolean, RegExp][] = [
    ['an Open Score Library page that no longer states CC0', c => { const p = Object.values(c.osl)[0]; if (p) p.pageLicense = 'All rights reserved'; return !!p; }, /do not both state CC0/],
    ['an Open Score Library file that differs from its lock', c => { const p = Object.values(c.osl)[0]; if (p) p.sha256 = '0'.repeat(64); return !!p; }, /lock hash or URLs differ/],
    ['a Commons file without a CC0 template', c => { const l = Object.values(c.commons)[0]; if (l) l.licence.template = 'self|cc-by-nc-4.0'; return !!l; }, /does not support/],
    ['a Commons performance uploaded by someone else', c => { c.performances[0].source.uploader = 'Another user'; return true; }, /performer, uploader or PD-self/],
    ['a generic PD tag instead of the performer release', c => { c.performances[0].source.licenceTemplate = 'PD'; return true; }, /performer, uploader or PD-self/],
    ['a different recording by the same performer', c => { c.performances[0].sha256 = '0'.repeat(64); return true; }, /original Commons MIDI/],
    ['a scan the library did not mark public domain', c => { const s = c.manifest.scanSources?.find((x: any) => /archive\.org/.test(x.recordUrl)); if (s) s.licenceUrl = 'https://creativecommons.org/licenses/by-nc/4.0/'; return !!s && !!scanned(c); }, /not marked Public Domain Mark/],
    ['a scan whose SHA-1 is not the Internet Archive\'s', c => { const s = c.manifest.scanSources?.find((x: any) => /archive\.org/.test(x.recordUrl)); if (s) s.sha1 = '0'.repeat(40); return !!s && !!scanned(c); }, /SHA-1 the Internet Archive reports|differs from the locked scan/],
    ['a CC0 file that claims attribution is required', c => { const f = fileOf(c, x => x.license.spdx === 'CC0-1.0'); if (f) f.license.attributionRequired = true; return !!f; }, /licence flags/],
    ['a Noctave CC BY attribution without the exact credit', c => { const n = noctave(c, 'CC-BY-4.0'); if (n) n.f.attribution = n.f.attribution.replace(n.f.source.credit, 'Noctave'); return !!n; }, /exact credit/],
    ['a Noctave file whose root score differs from the lock', c => { const n = noctave(c, 'CC0-1.0'); if (n) n.lock.rootSha256 = '0'.repeat(64); return !!n; }, /does not unzip to the locked root score/],
    ['a Noctave page that states another licence', c => { const n = noctave(c, 'CC0-1.0'); if (n) n.f.source.pageLicense = n.lock.pageLicense = 'These files are under the CC BY-SA 4.0 licence'; return !!n; }, /does not state CC0 1\.0/],
    ['a Noctave CC BY edition built on a share-alike upstream', c => { const n = noctave(c, 'CC-BY-4.0'); if (n) n.f.source.upstream.license = 'CC-BY-SA-4.0'; return !!n; }, /does not allow a CC-BY-4.0 edition/],
    ['a Noctave CC0 edition built on an attribution upstream', c => { const n = noctave(c, 'CC0-1.0'); if (n) n.f.source.upstream = { kind: 'mutopia-project', license: 'CC-BY-4.0' }; return !!n; }, /does not allow a CC0-1.0 edition/],
    ['a Noctave edition under a licence the check does not support', c => { const n = noctave(c, 'CC0-1.0'); if (n) Object.assign(n.f.license, { spdx: 'CC-BY-SA-4.0' }); return !!n; }, /only under CC0 1\.0 or CC BY 4\.0/],
    ['a Noctave page served over HTTP', c => { const n = noctave(c, 'CC-BY-4.0'); if (n) n.f.source.pageUrl = n.f.source.pageUrl.replace('https:', 'http:'); return !!n; }, /source URLs are not on Noctave/],
    ['a Noctave edition whose scope is not in the catalogue', c => { const n = noctave(c, 'CC0-1.0'); if (n) delete n.a.scope; return !!n; }, /scope is not stated/],
    ['Noctave content without the recorded legal notice', c => { c.noctaveLegal = null; return !!noctave(c, 'CC0-1.0'); }, /legal notice/],
    ['a compressed MusicXML file without its .mxl name', c => { const n = noctave(c, 'CC0-1.0'); if (n) n.a.scoreFile.path = n.f.file = n.a.scoreFile.path.replace(/\.mxl$/, '.musicxml'); return !!n; }, /disagree on compressed MusicXML/],
    ['an NDL frame whose locked hash differs', c => { const n = ndl(c); if (n) n.item.ndl.frames[0].sha256 = '0'.repeat(64); return !!n; }, /differs from its locked size and SHA-256/],
    ['an NDL canvas QA has not reviewed', c => { const n = ndl(c); if (n) n.item.ndl.frames[1].canvas = 24; return !!n; }, /have not been reviewed by QA/],
    ['another NDL item', c => { const n = ndl(c); if (n) n.f.source.recordUrl = n.record.recordUrl = 'https://dl.ndl.go.jp/info:ndljp/pid/1234567'; return !!n; }, /not in content\/sources\/ndl-transcriptions\.json|have not been reviewed/],
    ['an NDL rights summary that is not PDM', c => { const n = ndl(c); if (n) n.f.source.ndlRights.oaiRights = 'In Copyright'; return !!n; }, /rights summary differs/],
    ['an NDL transcription without the library credit', c => { const n = ndl(c); if (n) n.f.restrictions = n.f.restrictions.filter((r: string) => !/Credit the National Diet Library/.test(r)); return !!n; }, /NDL credit/],
    ['an NDL transcription that claims a licence', c => { const n = ndl(c); if (n) n.f.derivation.from.license = 'CC0-1.0'; return !!n; }, /claim no licence/],
    ['a forced major key on the catalogue', c => { const n = ndl(c); if (n) n.a.keySignature = 'C major'; return !!n; }, /adds a tempo or key/],
    ['an added catalogue tempo mark', c => { const n = ndl(c); if (n) n.a.sourceTempo = 120; return !!n; }, /adds a tempo or key/],
    ['a traditional song placed in an anime collection', c => { const n = ndl(c); if (n) n.song.collections = [...n.song.collections, 'anime-and-japanese-soundtracks']; return !!n; }, /anime, game or film collection/],
    ['a traditional song given a medium', c => { const n = ndl(c); if (n) n.song.medium = 'game'; return !!n; }, /given a medium/],
    ['an NDL PDM read as worldwide clearance', c => { const n = ndl(c); if (n) n.f.provenance.underlyingSource.sourcePermissions.clearance = 'worldwide'; return !!n; }, /not a worldwide clearance/],
    ['a scan transcription that claims a licence of its own', c => { const f = scanned(c); if (f) f.derivation.from.license = 'CC0-1.0'; return !!f; }, /claim no licence/],
  ];
  let ran = 0;
  for (const [label, change, expected] of controls) {
    const copy = structuredClone(set);
    if (!change(copy)) continue;
    ran++;
    const { failures } = auditRights(copy, register);
    assert.ok(failures.some(f => expected.test(f)), `${label} was not rejected: ${failures.slice(0, 3).join(' | ')}`);
  }
  if (!ran) t.skip('this content set has no Open Score Library, Noctave, Commons, Internet Archive or NDL records');
});

test('provenance records must agree with the licence, the catalogue and the source', t => {
  if (!set.manifest.files.some((f: any) => f.provenance)) return t.skip('this content set predates provenance records');
  const prov = (c: ContentSet, predicate: (f: any) => boolean) => fileOf(c, f => f.provenance && predicate(f)).provenance;
  const controls: [string, (c: ContentSet) => boolean, RegExp][] = [
    ['a KeyFlow original that claims commercial use is allowed', c => { prov(c, f => f.rightsStatus === 'original').permissions.commercialUse = 'allowed'; return true; }, /provenance commercialUse "allowed" contradicts no licence \(owner_decision\)/],
    ['a KeyFlow original that claims redistribution is allowed', c => { prov(c, f => f.rightsStatus === 'original').permissions.redistribution = 'allowed_with_conditions'; return true; }, /provenance redistribution/],
    ['share-alike modification without conditions', c => { prov(c, f => /SA/.test(f.license.spdx ?? '')).permissions.modification = 'allowed'; return true; }, /provenance modification/],
    ['a catalogue source URL that is not the origin', c => {
      const a = c.catalogue.songs.flatMap((s: any) => s.arrangements).find((x: any) => x.sourceUrl);
      if (a) a.sourceUrl = 'https://example.org/elsewhere';
      return !!a;
    }, /differs from provenance originUrl/],
    ['a provenance class that disagrees with the licence', c => { prov(c, f => f.rightsStatus === 'licensed').class = 'public_domain'; return true; }, /provenance class/],
    ['a missing provenance record', c => { delete fileOf(c, f => f.provenance).provenance; return true; }, /provenance record missing/],
    ['a Public Domain Mark used as a licence basis', c => { prov(c, f => f.rightsStatus === 'original').permissions.basis = 'public-domain-mark'; return true; }, /not a licence/],
    ['a scan recorded as worldwide clearance', c => {
      const f = fileOf(c, x => x.source?.kind === 'internet-archive-scan' && x.provenance?.underlyingSource);
      if (f) f.provenance.underlyingSource.sourcePermissions.clearance = 'worldwide';
      return !!f;
    }, /not a worldwide clearance/],
  ];
  for (const [label, change, expected] of controls) {
    const copy = structuredClone(set);
    if (!change(copy)) continue;
    const { failures } = auditRights(copy, register);
    assert.ok(failures.some(f => expected.test(f)), `${label} was not rejected: ${failures.slice(0, 3).join(' | ')}`);
  }
});

test('a prepared remote arrangement is audited but not counted as bundled or played', () => {
  const id = bundledIds[0];
  const prepared = mutate(c => { delete c.scores[id]; });
  assert.deepEqual(prepared.failures, []);
  assert.equal(prepared.register.totals.prepared, audit.register.totals.prepared + 1);
  assert.equal(prepared.register.arrangements.find(e => e.arrangementId === id)?.delivery, 'prepared');
  const incomplete = mutate(c => {
    delete c.scores[id];
    const a = c.catalogue.songs.flatMap((s: any) => s.arrangements).find((x: any) => x.id === id);
    a.scoreFile = { ...a.scoreFile, sha256: undefined, path: '../outside.mid' };
  });
  assert.ok(incomplete.failures.some(f => /not a SHA-256/.test(f)) && incomplete.failures.some(f => /relative content path/.test(f)));
});
