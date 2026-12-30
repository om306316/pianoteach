#!/usr/bin/env node
// Downloads the Wikimedia Commons files listed in content/sources/commons-picks.json and records their provenance.
// Only files whose Commons licence is CC0 are accepted. For each pick it stores
//   - the original file (for example the engraved PDF), checked against the SHA-1 Commons reports, and
//   - the LilyPond source the author published on the file page, byte for byte as returned by the Commons API,
// and writes content/sources/commons-lock.json. Requests are sequential and identified.
//
//   node tools/content/fetch-commons.mjs            fetch picks missing from the lock
//   node tools/content/fetch-commons.mjs --force    re-download everything
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const picksPath = join(root, 'content', 'sources', 'commons-picks.json');
const lockPath = join(root, 'content', 'sources', 'commons-lock.json');
const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'KeyFlow-content-audit/1.0 (rights-verified public-domain starter set; repository om306316/pianoteach)';
const force = process.argv.includes('--force');

const sha = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function json(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function bytes(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

function write(relative, data) {
  const path = join(root, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

const picks = JSON.parse(readFileSync(picksPath, 'utf8')).picks;
const lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')) : { files: {} };

for (const pick of picks) {
  if (lock.files[pick.songId] && !force) {
    console.log(`skip ${pick.songId}`);
    continue;
  }
  const query = new URLSearchParams({
    action: 'query', titles: pick.title, prop: 'imageinfo|revisions', iiprop: 'url|sha1|size|timestamp|user|extmetadata',
    rvprop: 'ids|timestamp|content', rvslots: 'main', format: 'json', formatversion: '2',
  });
  const page = (await json(`${API}?${query}`)).query.pages[0];
  const info = page.imageinfo?.[0];
  const revision = page.revisions?.[0];
  if (!info || !revision) throw new Error(`${pick.title}: no file information`);

  const licence = info.extmetadata?.LicenseShortName?.value;
  if (licence !== 'CC0') throw new Error(`${pick.title}: Commons licence is "${licence}", only CC0 is accepted`);
  const wikitext = revision.slots.main.content;
  if (!/\{\{\s*self\s*\|\s*cc-zero\s*\}\}/i.test(wikitext)) throw new Error(`${pick.title}: no {{self|cc-zero}} licence template`);
  if (!/\|\s*source\s*=\s*\{\{own\}\}/i.test(wikitext)) throw new Error(`${pick.title}: not marked as the uploader's own work`);
  const lily = wikitext.match(/<syntaxhighlight[^>]*>\n([\s\S]*?)<\/syntaxhighlight>/)?.[1];
  if (!lily) throw new Error(`${pick.title}: no LilyPond source on the file page`);

  await sleep(1500);
  const file = await bytes(info.url);
  if (sha('sha1', file) !== info.sha1) throw new Error(`${pick.title}: downloaded file does not match the SHA-1 Commons reports`);
  const lilyBytes = new TextEncoder().encode(lily);
  write(pick.file, file);
  write(pick.lilypondFile, lilyBytes);

  lock.files[pick.songId] = {
    songId: pick.songId,
    commonsTitle: page.title,
    descriptionUrl: `https://commons.wikimedia.org/wiki/${encodeURI(page.title.replace(/ /g, '_'))}`,
    fileUrl: info.url.split('?')[0],
    licence: { name: licence, url: info.extmetadata.LicenseUrl.value, template: 'self|cc-zero' },
    author: pick.author,
    authorUrl: `https://commons.wikimedia.org/wiki/User:${pick.author}`,
    uploader: info.user,
    uploadedAt: info.timestamp,
    pageRevisionId: revision.revid,
    pageRevisionAt: revision.timestamp,
    retrievedAt: new Date().toISOString().slice(0, 10),
    file: pick.file,
    bytes: file.length,
    sha256: sha('sha256', file),
    sha1: info.sha1,
    lilypondFile: pick.lilypondFile,
    lilypondBytes: lilyBytes.length,
    lilypondSha256: sha('sha256', lilyBytes),
  };
  console.log(`fetched ${pick.songId}: ${file.length} bytes, licence ${licence}`);
}

write('content/sources/commons-lock.json', `${JSON.stringify(lock, null, 1)}\n`);
