#!/usr/bin/env node
// Downloads the Noctave piano editions listed in content/sources/noctave-picks.json (https://noctavepiano.com).
// Noctave's legal notice keeps each catalogue score file under its own free licence (CC0, CC BY or CC BY-SA), separate from the
// app, artwork and site text, which are never fetched or bundled. Only the MXL file is kept, byte for byte. A file is refused unless:
//   - the English piece page states the pick's licence (and, for CC BY, the exact credit) and says the edition was arranged for Noctave;
//   - the file's own <rights> field states the same licence (and credit) and names the edition as Noctave's;
//   - the file names Noctave as arranger, and its bar count, staves and tempo match the pick.
// Requests are HTTPS only, sequential, rate limited and identified.
//
//   node tools/content/fetch-noctave.mjs            fetch picks missing from the lock
//   node tools/content/fetch-noctave.mjs --force    re-download everything
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const picksPath = join(root, 'content', 'sources', 'noctave-picks.json');
const lockPath = join(root, 'content', 'sources', 'noctave-lock.json');
const SITE = 'https://noctavepiano.com';
const UA = 'KeyFlow-content-audit/1.0 (rights-verified public-domain starter set; repository om306316/pianoteach)';
const LICENCES = {
  'CC0-1.0': { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', page: /These files are under CC0 1\.0/ },
  'CC-BY-4.0': { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', page: /These files are under the CC BY 4\.0 licence/ },
};
const force = process.argv.includes('--force');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const decode = s => s.replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&rsquo;/g, '’').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"');
const text = html => decode(html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');

async function get(url) {
  if (!url.startsWith('https://')) throw new Error(`refusing a non-HTTPS request: ${url}`);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return { bytes: new Uint8Array(await res.arrayBuffer()), lastModified: res.headers.get('last-modified'), contentType: res.headers.get('content-type') };
}

const seed = JSON.parse(readFileSync(picksPath, 'utf8'));
const lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')) : { pieces: {} };

const notice = text(new TextDecoder().decode((await get(seed.legalNoticeUrl)).bytes));
const statement = notice.match(/The pieces in the catalog are public domain works\. (.*?listed in the app[^.]*\.)/)?.[1];
const reservation = notice.match(/(This reservation does not apply to the components and content under free licences[^.]*\.)/)?.[1];
if (!statement || !/each keeps its license \(CC0, CC BY or CC BY-SA\)/.test(statement) || !reservation) {
  throw new Error('the legal notice no longer keeps catalogue scores under their own free licences');
}
lock.legalNotice = { url: seed.legalNoticeUrl, lastUpdated: notice.match(/Last updated: ([^.]+)\./)?.[1] ?? null, statement, reservation,
  checkedAt: new Date().toISOString().slice(0, 10) };

for (const pick of seed.picks) {
  if (lock.pieces[pick.arrangementId] && !force) {
    console.log(`skip ${pick.arrangementId}`);
    continue;
  }
  const licence = LICENCES[pick.license];
  if (!licence) throw new Error(`${pick.slug}: unsupported licence ${pick.license}`);
  if (pick.license !== 'CC0-1.0' && !pick.credit) throw new Error(`${pick.slug}: a CC BY pick needs the exact credit`);
  await sleep(1500);
  const pageUrl = `${SITE}/en/sheet-music/${pick.slug}/`;
  const html = new TextDecoder().decode((await get(pageUrl)).bytes);
  const page = text(html);
  const section = page.match(/The score and its licence (.*?) Play it in Noctave/)?.[1];
  if (!section) throw new Error(`${pick.slug}: no licence section on the page`);
  if (!licence.page.test(section) || !html.includes(`href="${licence.url}"`)) throw new Error(`${pick.slug}: page does not state ${licence.name}`);
  if (pick.credit && (!section.includes(`crediting “${pick.credit}”`) || !section.includes(`Attribution ${pick.credit}`))) {
    throw new Error(`${pick.slug}: page credit differs from "${pick.credit}"`);
  }
  if (!/ Arrangement written for Noctave /.test(` ${section} `)) throw new Error(`${pick.slug}: page does not say the edition was arranged for Noctave`);
  const pageSource = section.match(/Source of the edition (.*?) Licence of the files/)?.[1];
  const pageChanges = section.match(/Noctave’s changes (.*?) Edition notes/)?.[1];
  const editionNotes = section.match(/From the catalogue licences of Noctave, in French\. (.*)$/)?.[1];
  if (!pageSource || !pageChanges || !editionNotes) throw new Error(`${pick.slug}: could not read the source, changes or edition notes`);

  await sleep(1500);
  const fileUrl = `${SITE}/partitions/${pick.slug}/${pick.slug}.mxl`;
  const { bytes, lastModified, contentType } = await get(fileUrl);
  const entries = unzipSync(bytes);
  const rootFile = strFromU8(entries['META-INF/container.xml'] ?? new Uint8Array()).match(/full-path="([^"]+)"/)?.[1];
  if (!rootFile || !entries[rootFile]) throw new Error(`${pick.slug}: archive has no root score`);
  const xml = strFromU8(entries[rootFile]);
  const all = re => [...xml.matchAll(re)].map(m => decode(m[1].trim()));
  const rights = all(/<rights[^>]*>([\s\S]*?)<\/rights>/g);
  const expectedRights = pick.license === 'CC0-1.0' ? `Noctave edition, CC0 1.0 (${licence.url}).`
    : `Noctave edition, CC BY 4.0 (${licence.url}). Attribution: ${pick.credit}.`;
  if (!rights[0]?.startsWith(expectedRights)) throw new Error(`${pick.slug}: file rights field is "${rights[0]}"`);
  const arranger = all(/<creator type="arranger">([\s\S]*?)<\/creator>/g)[0];
  if (arranger !== 'Noctave') throw new Error(`${pick.slug}: file arranger is "${arranger}"`);
  const measures = (xml.match(/<measure /g) ?? []).length;
  const staves = Number(all(/<staves>(\d+)<\/staves>/g)[0]);
  const tempo = Number(all(/<sound[^>]*tempo="([\d.]+)"/g)[0]);
  if (measures !== pick.expected.measures || staves !== pick.expected.staves || tempo !== pick.expected.tempo) {
    throw new Error(`${pick.slug}: ${measures} bars, ${staves} staves, tempo ${tempo}; expected ${JSON.stringify(pick.expected)}`);
  }

  mkdirSync(dirname(join(root, pick.file)), { recursive: true });
  writeFileSync(join(root, pick.file), bytes);
  lock.pieces[pick.arrangementId] = {
    arrangementId: pick.arrangementId, songId: pick.songId, slug: pick.slug, pageUrl, fileUrl, retrievedAt: new Date().toISOString().slice(0, 10),
    lastModified, contentType, file: pick.file, bytes: bytes.length, sha256: sha256(bytes),
    rootFile, rootBytes: entries[rootFile].length, rootSha256: sha256(entries[rootFile]),
    workTitle: all(/<work-title>([\s\S]*?)<\/work-title>/g)[0] ?? null, composerCredit: all(/<creator type="composer">([\s\S]*?)<\/creator>/g)[0] ?? null,
    arranger, encodingSoftware: all(/<software>([\s\S]*?)<\/software>/g)[0] ?? null, encodingDate: all(/<encoding-date>([\s\S]*?)<\/encoding-date>/g)[0] ?? null,
    headerRights: rights[0], headerRightsNote: rights[1] ?? null, license: pick.license, licenseUrl: licence.url, credit: pick.credit ?? null,
    pageLicense: section.match(/^(These files are under .*?(?:without any condition|and the licence)\.)/)?.[1] ?? null,
    pageSource, pageChanges, editionNotes, measures, staves, tempo,
  };
  console.log(`fetched ${pick.arrangementId}: ${bytes.length} bytes, ${licence.name}, ${measures} bars`);
}

mkdirSync(dirname(lockPath), { recursive: true });
writeFileSync(lockPath, `${JSON.stringify(lock, null, 1)}\n`);
