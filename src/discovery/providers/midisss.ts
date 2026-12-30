import { z } from 'zod';
import type { MidiSearchProvider, MidiSearchResult } from '../types';
import { baseResult, categories, enc, plain, shapeError } from './common';

const BASE = 'https://midisss.com';
const rows = z.array(z.object({
  id: z.coerce.number().int().positive(),
  name: z.string().max(1024),
  notes: z.string().max(8192).nullish(),
  average_rating: z.coerce.number().min(0).max(5).nullish(),
}));

// Documented at https://midisss.com/api_explain.php. Terms (https://midisss.com/terms.php, checked 2026-12-28).
export const usage = [
  'MIDIsss terms: “for personal and educational use only.”',
  'No commercial use unless the original creator explicitly permits it.',
  'User upload. MIDIsss does not verify uploaders’ rights.',
];

function result(row: z.infer<typeof rows>[number]): MidiSearchResult {
  const title = plain(row.name, 200) || `MIDI #${row.id}`;
  const notes = plain(row.notes ?? '', 400) || undefined;
  return baseResult({
    id: `midisss:${row.id}`, providerId: 'midisss', providerName: 'MIDIsss', title, description: notes,
    sourcePageUrl: `${BASE}/play.php?id=${row.id}`,
    directDownloadUrl: `${BASE}/api.php?action=get_midi&id=${row.id}`,
    downloadable: true, previewAvailable: true, accessMethod: 'documented_api', metadataConfidence: 'medium',
    licence: 'MIDIsss terms: personal and educational use', attribution: `MIDIsss user upload #${row.id}`, usageRestrictions: usage,
    rating: row.average_rating ?? undefined,
    arrangement: notes && /\bpiano\b/i.test(notes) ? 'Piano' : undefined,
    categories: categories(title, notes),
  });
}

export const midisss: MidiSearchProvider = {
  id: 'midisss', name: 'MIDIsss', hosts: ['midisss.com'], spacingMs: 1500, pagination: 'none',
  paths: [/^https:\/\/midisss\.com\/api\.php\?action=search&q=[^&#]+$/, /^https:\/\/midisss\.com\/api\.php\?action=get_midi&id=\d{1,9}$/],
  async search(_, { signal, http, plan }) {
    const found = new Map<number, MidiSearchResult>();
    // Two documented searches at most: the full phrase, then the most useful variant. Matches names, albums and notes.
    for (const variant of plan.variants.slice(0, 2)) {
      const parsed = rows.safeParse(await http.json(`${BASE}/api.php?action=search&q=${enc(variant)}`, { signal, maxBytes: 512 * 1024 }));
      if (!parsed.success) shapeError('MIDIsss');
      for (const row of parsed.data.slice(0, 60)) if (!found.has(row.id)) found.set(row.id, result(row));
      if (found.size >= 30) break;
    }
    return [...found.values()];
  },
  async getDownloadInfo(item) {
    const id = /^midisss:(\d+)$/.exec(item.id)?.[1];
    if (!id) return null;
    return { url: `${BASE}/api.php?action=get_midi&id=${id}`, fileName: `${item.title}.mid` };
  },
};
