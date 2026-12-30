import { z } from 'zod';
import { keywords, normalize } from '../query';
import type { MidiSearchProvider, MidiSearchResult } from '../types';
import { baseResult, encodePath, indexCache, licenceTerms, plain, shapeError } from './common';

// MAESTRO v3.0.0: recorded Piano-e-Competition performances, published by Google Magenta under CC BY-NC-SA 4.0
// (magenta.tensorflow.org/datasets/maestro). This Hugging Face copy is pinned to a reviewed commit; each file is
// served directly as audio/midi by the documented raw/ route, so only the selected performance is fetched.
const ROOT = 'https://huggingface.co/datasets/ddPn08/maestro-v3.0.0/raw/67e586b1dcf5925c94a6729fcd5eb7f23d504fac/';
const indexUrl = `${ROOT}maestro-v3.0.0.json`;
const fileName = /^\d{4}\/[A-Za-z0-9_.-]{1,200}\.midi$/;
const escaped = ROOT.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const LICENCE = licenceTerms('https://creativecommons.org/licenses/by-nc-sa/4.0/');
const LIMIT = 40;

const column = <T extends z.ZodType>(value: T) => z.record(z.string(), value);
const table = z.object({
  canonical_composer: column(z.string().max(200)), canonical_title: column(z.string().max(300)),
  year: column(z.number().int()), midi_filename: column(z.string().max(260)), duration: column(z.number()),
}).loose();

export interface Performance { title: string; composer: string; year: number; file: string; seconds: number; text: string }

export function parseIndex(value: unknown): Performance[] {
  const parsed = table.safeParse(value);
  if (!parsed.success) shapeError('MAESTRO');
  const columns = parsed.data;
  const rows = Object.keys(columns.midi_filename).flatMap(key => {
    const file = columns.midi_filename[key];
    const title = plain(columns.canonical_title[key] ?? '', 300);
    const composer = plain(columns.canonical_composer[key] ?? '', 200);
    if (!fileName.test(file) || !title) return [];
    return [{ title, composer, year: columns.year[key], file, seconds: columns.duration[key], text: ` ${normalize(`${title} ${composer}`)} ` }];
  });
  if (!rows.length) shapeError('MAESTRO');
  return rows;
}

const indexes = indexCache<Performance[]>(24 * 60 * 60_000);

export const maestro: MidiSearchProvider = {
  id: 'maestro', name: 'MAESTRO', hosts: ['huggingface.co'], spacingMs: 1500, pagination: 'none',
  paths: [new RegExp(`^${escaped}maestro-v3\\.0\\.0\\.json$`), new RegExp(`^${escaped}\\d{4}/[A-Za-z0-9_.-]{1,200}\\.midi$`)],
  async search(_, { signal, http, plan }) {
    const rows = await indexes('index', async () => parseIndex(await http.json(indexUrl, { signal, maxBytes: 1024 * 1024 })), signal);
    const sets = [plan.phrase, plan.title, ...plan.variants].map(keywords).filter(words => words.length);
    const found = rows.filter(row => sets.some(words => words.every(word => row.text.includes(` ${word} `))));
    return found.slice(0, LIMIT).map(row => baseResult({
      id: `maestro:${row.file}`, providerId: 'maestro', providerName: 'MAESTRO', title: row.title, composer: row.composer,
      context: `Piano-e-Competition ${row.year}`, fileName: row.file.split('/')[1],
      durationMs: Number.isFinite(row.seconds) && row.seconds > 0 ? Math.round(row.seconds * 1000) : undefined,
      sourcePageUrl: 'https://magenta.tensorflow.org/datasets/maestro', directDownloadUrl: `${ROOT}${encodePath(row.file)}`,
      downloadable: true, previewAvailable: true, accessMethod: 'documented_api', metadataConfidence: 'high',
      licence: LICENCE.licence, usageRestrictions: LICENCE.restrictions, arrangement: 'Recorded piano performance',
      attribution: `MAESTRO v3.0.0 (Google Magenta) · ${row.composer} · ${row.title} · ${row.year}`, categories: ['classical'],
    }) satisfies MidiSearchResult);
  },
  async getDownloadInfo(result) {
    const file = result.id.slice('maestro:'.length);
    if (!result.id.startsWith('maestro:') || !fileName.test(file) || result.directDownloadUrl !== `${ROOT}${encodePath(file)}`) return null;
    return { url: result.directDownloadUrl, fileName: file.split('/')[1] };
  },
};
