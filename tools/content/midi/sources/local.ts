import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { MAX_BYTES } from '../../../../src/music/common';
import { hashes } from '../download';
import { PolicyError } from '../policy';
import type { Candidate } from '../types';
import { byTitle, queryMatches } from './common';

export interface LocalOptions {
  researchOnly?: boolean;
  query?: string;
  maxFiles?: number;
  maxDepth?: number;
}

const MIDI = /\.midi?$/i;

function readRegular(path: string): Uint8Array {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) throw new PolicyError(`Symbolic links are not imported: ${path}`);
  if (!stat.isFile()) throw new PolicyError(`Not a regular file: ${path}`);
  if (stat.size > MAX_BYTES) throw new PolicyError(`${path} is larger than ${MAX_BYTES} bytes.`);
  return readFileSync(path);
}

// A user's own file: private, never redistributable from this record. Research datasets are
// separated so they can never be mistaken for playable library content.
export function localCandidate(path: string, options: LocalOptions = {}): Candidate {
  const absolute = resolve(path);
  if (!MIDI.test(absolute)) throw new PolicyError(`Only .mid or .midi files can be imported: ${path}`);
  const bytes = readRegular(absolute);
  const { sha256 } = hashes(bytes);
  const name = basename(absolute);
  return {
    id: `local:${sha256}`,
    adapter: 'local',
    kind: 'file',
    title: name.replace(MIDI, '').trim() || 'Untitled',
    composer: null,
    arranger: null,
    sourceUrl: null,
    downloadUrl: null,
    localPath: absolute,
    format: 'midi',
    licence: {
      status: 'unknown', scope: 'none', spdx: null, name: null, url: null, statedBy: 'the importing user',
      conditions: options.researchOnly ? ['research-only'] : ['personal-use'],
    },
    attribution: null,
    rightsClass: options.researchOnly ? 'research_only' : 'user_imported',
    verification: {
      status: 'user-supplied',
      evidence: [{ kind: 'local-file', sha256, note: `Imported from ${name}.` }],
      notes: ['A local file carries no publisher evidence. It stays private to this machine.'],
    },
    expected: { sha256, bytes: bytes.byteLength },
    authority: { download: false, basis: options.researchOnly ? 'Local research-only file: imported, not downloaded' : 'Local user file: imported, not downloaded' },
  };
}

export function discoverLocal(path: string, options: LocalOptions = {}): Candidate[] {
  const root = resolve(path);
  const stat = lstatSync(root);
  if (stat.isSymbolicLink()) throw new PolicyError(`Symbolic links are not imported: ${root}`);
  if (stat.isFile()) return [localCandidate(root, options)].filter(c => queryMatches(options.query, c.title));
  const maxFiles = options.maxFiles ?? 500;
  const maxDepth = options.maxDepth ?? 4;
  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= maxFiles) return;
      if (entry.isSymbolicLink()) continue;
      const child = join(dir, entry.name);
      if (entry.isDirectory() && depth < maxDepth) walk(child, depth + 1);
      else if (entry.isFile() && MIDI.test(entry.name) && queryMatches(options.query, entry.name.replace(/[_-]/g, ' '))) found.push(child);
    }
  };
  walk(root, 0);
  return found.map(p => localCandidate(p, options)).sort(byTitle);
}

// Re-reads at import time and checks the bytes still match what discovery saw.
export function readLocalCandidate(candidate: Candidate): Uint8Array {
  if (candidate.adapter !== 'local' || !candidate.localPath) throw new PolicyError(`${candidate.id} is not a local file.`);
  const bytes = readRegular(candidate.localPath);
  if (hashes(bytes).sha256 !== candidate.expected?.sha256) throw new PolicyError(`${candidate.localPath} changed since discovery.`);
  return bytes;
}
