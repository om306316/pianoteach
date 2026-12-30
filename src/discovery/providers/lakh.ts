import { z } from 'zod';
import { MAX_BYTES } from '../../music/common';
import { keywords, normalize } from '../query';
import type { MidiSearchProvider, MidiSearchResult } from '../types';
import { baseResult, encodePath, indexCache, plain, shapeError } from './common';

// The "clean" Lakh MIDI Dataset (Colin Raffel, colinraffel.com/projects/lmd/), mirrored on GitHub as Artist/Title.mid
// and pinned to a reviewed commit. The dataset is CC BY 4.0; individual song rights are not stated, and the
// repository's software licence is not one. Do not infer a licence for the compositions or recordings.
const OWNER = 'imsparsh', REPO = 'Lakh-MIDI-Dataset-Clean', REF = '10c79f6fa87a56e8a3ebe7e6ac2d97caf307b138';
const treeUrl = `https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${REF}?recursive=1`;
const rawRoot = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${REF}/`;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const LIMIT = 40;
export const lakhRights = [
  'From the Lakh MIDI Dataset (Colin Raffel), shared as a dataset under CC BY 4.0. Credit it when sharing.',
  'No licence is stated for this individual song. The dataset licence may not cover the composition or recording; use only if you have permission.',
];

const tree = z.object({ truncated: z.boolean(), tree: z.array(z.object({
  path: z.string().max(1024), type: z.string(), size: z.number().optional(), sha: z.string().regex(/^[a-f0-9]{40}$/),
}).loose()) }).loose();

export interface Song { path: string; artist: string; title: string; size: number; sha: string; text: string }

const words = (value: string) => plain(value.replace(/_+/g, ' '), 200);

// Keep only what search needs: two-level Artist/Title paths of MIDI files within the import limit.
export function compactTree(value: unknown): Song[] {
  const parsed = tree.safeParse(value);
  if (!parsed.success || parsed.data.truncated) shapeError('Lakh MIDI');
  const songs = parsed.data.tree.flatMap(entry => {
    const parts = entry.path.split('/');
    if (entry.type !== 'blob' || parts.length !== 2 || !/\.midi?$/i.test(parts[1]) || parts.some(part => !part || part === '.' || part === '..')) return [];
    if (!entry.size || entry.size > MAX_BYTES) return [];
    const artist = words(parts[0]);
    const title = words(parts[1].replace(/\.midi?$/i, '').replace(/\.\d{1,3}$/, ''));
    return [{ path: entry.path, artist, title, size: entry.size, sha: entry.sha, text: ` ${normalize(`${title} ${artist}`)} ` }];
  });
  if (!songs.length) shapeError('Lakh MIDI');
  return songs;
}

const trees = indexCache<Song[]>(24 * 60 * 60_000);

export const lakh: MidiSearchProvider = {
  id: 'lakh', name: 'Lakh MIDI', hosts: ['api.github.com', 'raw.githubusercontent.com'], spacingMs: 2000, pagination: 'none',
  paths: [new RegExp(`^${escape(treeUrl)}$`), new RegExp(`^${escape(rawRoot)}[^?#]+\\.midi?$`, 'i')],
  async search(_, { signal, http, plan }) {
    // The full tree is about 4.7 MiB, above the 4 MiB bound used for small repositories, so it gets its own limit.
    const songs = await trees(REF, async () => compactTree(
      await http.json(treeUrl, { signal, accept: 'application/vnd.github+json', maxBytes: 6 * 1024 * 1024 })), signal);
    const sets = [plan.phrase, plan.title, ...plan.variants].map(keywords).filter(set => set.length);
    const found = songs.filter(song => sets.some(set => set.every(word => song.text.includes(` ${word} `))));
    return found.slice(0, LIMIT).map(song => baseResult({
      id: `lakh:${song.path}`, providerId: 'lakh', providerName: 'Lakh MIDI', title: song.title, artist: song.artist,
      fileName: song.path.split('/')[1], fileSizeBytes: song.size,
      sourcePageUrl: `https://github.com/${OWNER}/${REPO}/blob/${REF}/${encodePath(song.path)}`,
      directDownloadUrl: `${rawRoot}${encodePath(song.path)}`,
      downloadable: true, previewAvailable: true, accessMethod: 'documented_api', metadataConfidence: 'medium',
      usageRestrictions: lakhRights, attribution: `Lakh MIDI Dataset (Colin Raffel) · ${song.artist} · ${song.title} · ${OWNER}/${REPO}`,
      checksums: { gitBlob: song.sha },
    }) satisfies MidiSearchResult);
  },
  async getDownloadInfo(result) {
    const path = result.id.slice('lakh:'.length);
    const parts = path.split('/');
    if (!result.id.startsWith('lakh:') || parts.length !== 2 || parts.some(part => !part || part === '.' || part === '..') || !/\.midi?$/i.test(path)) return null;
    const url = `${rawRoot}${encodePath(path)}`;
    if (url !== result.directDownloadUrl) return null;
    return { url, fileName: parts[1], expectedBytes: result.fileSizeBytes, checksums: result.checksums };
  },
};
