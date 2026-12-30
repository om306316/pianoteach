#!/usr/bin/env node
// Downloads the Mutopia Project pieces listed in content/sources/mutopia-picks.json.
// Mutopia publishes every piece under a free licence (Public Domain, CC BY or CC BY-SA)
// and invites downloading. Requests are sequential, rate limited and identified.
//
//   node tools/content/fetch-mutopia.mjs            fetch pieces missing from the lock
//   node tools/content/fetch-mutopia.mjs --force    re-download everything
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const picksPath = join(root, 'content', 'sources', 'mutopia-picks.json');
const lockPath = join(root, 'content', 'sources', 'mutopia-lock.json');
const FTP = 'https://www.mutopiaproject.org/ftp/';
const INFO = 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=';
const UA = 'KeyFlow-content-audit/1.0 (rights-verified public-domain starter set; repository om306316/pianoteach)';
const force = process.argv.includes('--force');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

function header(source) {
  const block = source.match(/\\header\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? '';
  const out = {};
  for (const m of block.matchAll(/^\s*([A-Za-z]+)\s*=\s*"((?:[^"\\]|\\.)*)"/gm)) {
    if (m[1] !== 'footer' && m[1] !== 'tagline') out[m[1]] = m[2];
  }
  return out;
}

function partial(source) {
  const m = source.match(/\\partial\s+(\d+)(\.*)(?:\s*\*\s*(\d+))?/);
  if (!m) return undefined;
  let beats = 4 / Number(m[1]);
  let add = beats;
  for (let i = 0; i < m[2].length; i++) { add /= 2; beats += add; }
  return beats * Number(m[3] ?? 1);
}

function licenseKey(text) {
  if (/public domain/i.test(text)) return 'publicdomain';
  if (/attribution-sharealike/i.test(text)) return 'ccasa';
  if (/attribution/i.test(text)) return 'cca';
  return undefined;
}

function write(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
}

const picks = JSON.parse(readFileSync(picksPath, 'utf8')).picks;
const lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')) : { schemaVersion: 1, pieces: {} };
const today = new Date().toISOString().slice(0, 10);
const failures = [];

for (const pick of picks) {
  const key = String(pick.mutopiaId);
  const dest = pick.role === 'playable'
    ? `content/arrangements/${pick.songId}/${pick.songId}--score.mid`
    : `content/sources/raw/${pick.songId}.mutopia-${pick.mutopiaId}.mid`;
  if (!force && lock.pieces[key] && existsSync(join(root, dest))) continue;
  try {
    const base = FTP + pick.ftpPath;
    let mid;
    let lySource;
    let midUrl;
    let lyUrl;
    if (pick.zip) {
      const dir = FTP + pick.ftpPath.split('/').slice(0, -1).join('/') + '/';
      midUrl = dir + pick.zip.midZip;
      lyUrl = dir + pick.zip.lyZip;
      mid = unzipSync(await get(midUrl))[pick.zip.midEntry];
      await sleep(1200);
      lySource = new TextDecoder().decode(unzipSync(await get(lyUrl))[pick.zip.lyEntry]);
      midUrl += `#${pick.zip.midEntry}`;
      lyUrl += `#${pick.zip.lyEntry}`;
    } else {
      midUrl = `${base}.mid`;
      lyUrl = `${base}.ly`;
      mid = await get(midUrl);
      await sleep(1200);
      try {
        lySource = new TextDecoder().decode(await get(lyUrl));
      } catch {
        // Some pieces use a different .ly file name; the piece page links the real one.
        await sleep(1200);
        const page = new TextDecoder().decode(await get(INFO + pick.mutopiaId));
        const link = page.match(/href="(https:\/\/www\.mutopiaproject\.org\/ftp\/[^"]+?\.ly)"/)?.[1];
        if (link) {
          lyUrl = link;
          await sleep(1200);
          lySource = new TextDecoder().decode(await get(lyUrl));
        } else {
          // Multi-file scores publish their LilyPond sources as a zip.
          const zipUrl = page.match(/href="(https:\/\/www\.mutopiaproject\.org\/ftp\/[^"]+?-lys\.zip)"/)?.[1];
          if (!zipUrl) throw new Error('no .ly source found on the piece page');
          await sleep(1200);
          const files = unzipSync(await get(zipUrl));
          const name = Object.keys(files).sort().find(n => /mutopiacomposer/.test(new TextDecoder().decode(files[n])));
          if (!name) throw new Error('no .ly with a Mutopia header in the zip');
          lySource = new TextDecoder().decode(files[name]);
          lyUrl = `${zipUrl}#${name}`;
        }
      }
    }
    if (!mid || String.fromCharCode(...mid.subarray(0, 4)) !== 'MThd') throw new Error('not a MIDI file');
    const meta = header(lySource);
    const lyBytes = new TextEncoder().encode(lySource);
    const key2 = licenseKey(meta.license ?? meta.mutopiacopyright ?? meta.copyright ?? '');
    if (key2 !== pick.licenseKey) throw new Error(`licence mismatch: listing ${pick.licenseKey}, ly "${meta.license ?? meta.mutopiacopyright ?? meta.copyright}"`);
    write(join(root, dest), mid);
    lock.pieces[key] = {
      mutopiaId: pick.mutopiaId, songId: pick.songId, role: pick.role,
      infoUrl: INFO + pick.mutopiaId, midUrl, lyUrl,
      retrievedAt: lock.pieces[key]?.retrievedAt ?? today,
      file: dest, bytes: mid.length, sha256: sha256(mid),
      ly: { bytes: lyBytes.length, sha256: sha256(lyBytes), partialBeats: partial(lySource),
        unfoldRepeats: /\\unfoldRepeats/.test(lySource), repeats: (lySource.match(/\\repeat\s+(?:volta|"volta")/g) ?? []).length },
      listing: { title: pick.title, opus: pick.opus, edition: pick.edition, licenseKey: pick.licenseKey },
      header: meta,
    };
    console.log('ok', pick.mutopiaId, pick.songId, mid.length);
  } catch (error) {
    failures.push({ pick: pick.mutopiaId, songId: pick.songId, error: String(error) });
    console.error('FAIL', pick.mutopiaId, pick.songId, String(error));
  }
  await sleep(1200);
}

lock.pieces = Object.fromEntries(Object.entries(lock.pieces).sort((a, b) => Number(a[0]) - Number(b[0])));
writeFileSync(lockPath, `${JSON.stringify(lock, null, 1)}\n`);
console.log(`done: ${Object.keys(lock.pieces).length} pieces locked, ${failures.length} failures`);
if (failures.length) process.exitCode = 1;
