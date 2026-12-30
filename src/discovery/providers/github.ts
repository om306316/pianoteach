import { z } from 'zod';
import { MAX_BYTES } from '../../music/common';
import { keywords, normalize } from '../query';
import type { MidiSearchProvider, MidiSearchResult } from '../types';
import { baseResult, encodePath, indexCache, shapeError } from './common';

// Public repositories whose own licence covers the MIDI files, pinned to a reviewed commit.
// Software licences or README claims alone are not enough to add a repository here.
interface Repository {
  owner: string; repo: string; ref: string; licence: string; restrictions: string[];
  arrangement: string; folders: Record<string, { title: string; composer: string }>;
}
export const repositories: readonly Repository[] = [{
  owner: 'craftonautJP', repo: 'imperfect-piano-performances', ref: '39477ee7dd2fe256c0c5547ff95f8083717b52ee',
  licence: 'CC0 1.0', arrangement: 'Practice take · recorded piano performance',
  restrictions: ['README dedicates these performances to the public domain (CC0 1.0); the LICENSE file is the Unlicense.'],
  folders: {
    '01_Chopin_Waltz-No19-Aminor-Op-posth': { title: 'Waltz No. 19 in A minor, Op. posth.', composer: 'Frédéric Chopin' },
    '02_Chopin_Prelude-No7-Amajor': { title: 'Prelude No. 7 in A major', composer: 'Frédéric Chopin' },
  },
}];

const tree = z.object({ truncated: z.boolean(), tree: z.array(z.object({
  path: z.string().max(1024), type: z.string(), size: z.number().optional(), sha: z.string().regex(/^[a-f0-9]{40}$/),
})) });
const trees = indexCache<z.infer<typeof tree>>(24 * 60 * 60_000);
const treeUrl = (source: Repository) => `https://api.github.com/repos/${source.owner}/${source.repo}/git/trees/${source.ref}?recursive=1`;
const rawUrl = (source: Repository, path: string) => `https://raw.githubusercontent.com/${source.owner}/${source.repo}/${source.ref}/${encodePath(path)}`;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// Only the reviewed repositories at their pinned commits, never a branch name or another repository.
const paths = repositories.flatMap(source => [
  new RegExp(`^${escape(treeUrl(source))}$`),
  new RegExp(`^${escape(`https://raw.githubusercontent.com/${source.owner}/${source.repo}/${source.ref}/`)}[^?#]+\\.midi?$`, 'i'),
]);

function pinnedFile(result: MidiSearchResult) {
  const match = /^github:([^/]+)\/([^/]+)\/(.+)$/.exec(result.id);
  const source = match && repositories.find(repo => repo.owner === match[1] && repo.repo === match[2]);
  if (!match || !source || !/\.midi?$/i.test(match[3]) || match[3].split('/').some(part => !part || part === '.' || part === '..')) return;
  const url = rawUrl(source, match[3]);
  return url === result.directDownloadUrl ? { source, url } : undefined;
}

export const github: MidiSearchProvider = {
  id: 'github', name: 'GitHub', hosts: ['api.github.com', 'raw.githubusercontent.com'], paths, spacingMs: 2000, pagination: 'none',
  async search(_, { signal, http, plan }) {
    const wanted = new Set([...keywords(plan.phrase), ...plan.people.flatMap(keywords), ...plan.aliases.flatMap(keywords)]);
    const results: MidiSearchResult[] = [];
    for (const source of repositories) {
      const key = `${source.owner}/${source.repo}@${source.ref}`;
      const listing = await trees(key, async () => {
        const parsed = tree.safeParse(await http.json(treeUrl(source), { signal, accept: 'application/vnd.github+json', maxBytes: 4 * 1024 * 1024 }));
        if (!parsed.success || parsed.data.truncated) shapeError('GitHub');
        return parsed.data;
      }, signal);
      for (const file of listing.tree) {
        if (file.type !== 'blob' || !/\.midi?$/i.test(file.path) || (file.size ?? 0) > MAX_BYTES) continue;
        const parts = file.path.split('/');
        if (parts.some(part => !part || part === '.' || part === '..')) continue;
        const folder = source.folders[parts[0]];
        const take = parts.at(-1)!.replace(/\.midi?$/i, '');
        const title = folder ? `${folder.title} — take ${take.split('_').pop()}` : take;
        const text = normalize(`${file.path} ${folder?.title ?? ''} ${folder?.composer ?? ''}`);
        if (![...wanted].some(word => ` ${text} `.includes(` ${word} `))) continue;
        results.push(baseResult({
          id: `github:${source.owner}/${source.repo}/${file.path}`, providerId: 'github', providerName: 'GitHub', title,
          composer: folder?.composer, context: `${source.owner}/${source.repo}`, fileName: parts.at(-1), fileSizeBytes: file.size,
          sourcePageUrl: `https://github.com/${source.owner}/${source.repo}/blob/${source.ref}/${encodePath(file.path)}`,
          directDownloadUrl: rawUrl(source, file.path),
          downloadable: true, previewAvailable: true, accessMethod: 'documented_api', metadataConfidence: 'high',
          licence: source.licence, usageRestrictions: source.restrictions, arrangement: source.arrangement,
          attribution: `${source.owner}/${source.repo} · ${file.path} · ${source.licence}`,
          checksums: { gitBlob: file.sha }, categories: ['classical'],
        }));
      }
    }
    return results;
  },
  async getDownloadInfo(result) {
    const pinned = pinnedFile(result);
    if (!pinned) return null;
    return { url: pinned.url, fileName: result.fileName ?? `${result.title}.mid`, expectedBytes: result.fileSizeBytes, checksums: result.checksums };
  },
};
