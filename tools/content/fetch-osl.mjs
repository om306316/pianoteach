#!/usr/bin/env node
// Downloads the Open Score Library (musicnotesdir.com) easy-piano arrangements listed in content/sources/osl-picks.json.
// Open Score Library writes and engraves these arrangements itself and releases them under CC0 1.0 (see https://musicnotesdir.com/about/).
// Only pieces whose page AND whose MusicXML header both state CC0 and name Open Score Library as the arranger are accepted;
// third-party editions that the site merely hosts (for example "domain-" pages mirroring other repositories) are refused.
// Requests are sequential, rate limited and identified.
//
//   node tools/content/fetch-osl.mjs            fetch picks missing from the lock
//   node tools/content/fetch-osl.mjs --force    re-download everything
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const picksPath = join(root, 'content', 'sources', 'osl-picks.json');
const lockPath = join(root, 'content', 'sources', 'osl-lock.json');
const SITE = 'https://musicnotesdir.com';
const UA = 'KeyFlow-content-audit/1.0 (rights-verified public-domain starter set; repository om306316/pianoteach)';
const force = process.argv.includes('--force');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const text = html => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, "'").replace(/\s+/g, ' ');

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

const picks = JSON.parse(readFileSync(picksPath, 'utf8')).picks;
const lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')) : { pieces: {} };

for (const pick of picks) {
  if (lock.pieces[pick.arrangementId] && !force) {
    console.log(`skip ${pick.arrangementId}`);
    continue;
  }
  if (pick.slug.startsWith('domain-')) throw new Error(`${pick.slug}: "domain-" pages mirror third-party repositories and are not Open Score Library arrangements`);
  const pageUrl = `${SITE}/piece/${pick.slug}/`;
  const html = new TextDecoder().decode(await get(pageUrl));
  const page = text(html);
  const link = html.match(/href="(\/files\/[^"]+\.musicxml\?rev=[0-9a-f]+)"/)?.[1];
  if (!link) throw new Error(`${pick.slug}: no MusicXML link with a revision on the page`);
  if (!/creativecommons\.org\/publicdomain\/zero\/1\.0\//.test(html)) throw new Error(`${pick.slug}: page does not link the CC0 1.0 deed`);
  const licenseLine = page.match(/License (CC0 [^.]*\.)/)?.[1];
  const sourceLine = page.match(/Source (.*?) About /)?.[1];
  const title = page.match(/Home › [^›]+› (.*?) \1 by /)?.[1] ?? html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1]?.replace(/<[^>]+>/g, '').trim();
  if (!licenseLine || !sourceLine || !title) throw new Error(`${pick.slug}: could not read the licence, source or title from the page`);
  if (!/arranged by Open Score Library|written out and arranged by Open Score Library/i.test(sourceLine)) {
    throw new Error(`${pick.slug}: page source is "${sourceLine}", not an Open Score Library arrangement`);
  }

  await sleep(1500);
  const bytes = await get(SITE + link);
  const xml = new TextDecoder().decode(bytes);
  const rights = xml.match(/<rights>([\s\S]*?)<\/rights>/)?.[1];
  const arranger = xml.match(/<creator type="arranger">([\s\S]*?)<\/creator>/)?.[1];
  const composerCredit = xml.match(/<creator type="composer">([\s\S]*?)<\/creator>/)?.[1];
  if (!rights || !/CC0 1\.0/.test(rights)) throw new Error(`${pick.slug}: MusicXML header does not state CC0 1.0`);
  if (arranger !== 'Open Score Library') throw new Error(`${pick.slug}: MusicXML arranger is "${arranger}"`);
  if (/musescore\.com|<source>/.test(xml)) throw new Error(`${pick.slug}: file points at a third-party source`);

  const file = pick.file;
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), bytes);
  lock.pieces[pick.arrangementId] = {
    arrangementId: pick.arrangementId, songId: pick.songId, slug: pick.slug, pageUrl, fileUrl: SITE + link,
    revision: link.match(/rev=([0-9a-f]+)/)[1], retrievedAt: new Date().toISOString().slice(0, 10),
    file, bytes: bytes.length, sha256: sha256(bytes), pageTitle: title.trim(), composerCredit, arranger,
    headerRights: rights, pageLicense: licenseLine, pageSource: sourceLine, licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  };
  console.log(`fetched ${pick.arrangementId}: ${bytes.length} bytes, ${licenseLine}`);
  await sleep(1500);
}

mkdirSync(dirname(lockPath), { recursive: true });
writeFileSync(lockPath, `${JSON.stringify(lock, null, 1)}\n`);
