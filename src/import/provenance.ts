import type { Provenance, Song } from '../contracts';
import { statedHandMode } from '../engine/timeline';
import { catalogue, findCatalogueSong, sourceLink } from '../repertoire/catalogue';

export { statedHandMode };

type Permission = Provenance['commercialUse'];

// Editable form state. Empty strings mean "not recorded" and are omitted from the saved record.
export interface RightsDraft {
  catalogueSongId?: string;
  arrangementTitle: string;
  level?: number;
  composer: string;
  arranger: string;
  sourceUrl: string;
  repository: string;
  license: string;
  attribution: string;
  rights: Provenance['rights'];
  commercialUse: Permission;
  redistribution: Permission;
  modification: Permission;
  personalUseAttested: boolean;
  discovery?: Provenance['discovery'];
}

export function rightsDraft(song: Song, catalogueSongId?: string): RightsDraft {
  const hash = song.sourceType === 'midi' ? song.metadata.midi?.sha256 : undefined;
  // Exact file matches can supply credits, never personal permission or a catalogue link.
  const matches = hash ? catalogue.songs.flatMap(entry => entry.arrangements
    .filter(a => a.sourceFormat === 'midi' && a.scoreFile.sha256 === hash)
    .map(arrangement => ({ entry, arrangement }))) : [];
  const match = matches.length === 1 ? matches[0] : undefined;
  const credit = match?.arrangement.attribution;
  return {
    catalogueSongId: findCatalogueSong(catalogueSongId)?.id,
    arrangementTitle: '',
    composer: song.composer ?? match?.entry.composer ?? '',
    arranger: '',
    sourceUrl: match ? sourceLink(match.arrangement)?.url ?? '' : '',
    repository: '',
    license: match?.arrangement.license ?? '',
    attribution: credit && credit.length <= 512 ? credit : '',
    rights: 'unknown',
    commercialUse: 'unknown',
    redistribution: 'unknown',
    modification: 'unknown',
    personalUseAttested: false,
  };
}

// Linking an import to a catalogue song shows it as a playable arrangement there, so that needs a stated right to use it.
export function rightsProblem(draft: RightsDraft): string | undefined {
  if (!draft.catalogueSongId) return undefined;
  if (draft.rights === 'unknown') return 'Choose how you may use this arrangement, or unlink it from the catalogue song.';
  if (!draft.personalUseAttested) return 'Confirm that you may use this arrangement for personal practice.';
  return undefined;
}

const optional = (value: string, max = 512) => value.trim().slice(0, max) || undefined;

export function provenanceOf(draft: RightsDraft, song: Song, format: Provenance['format'], now = Date.now()): Provenance {
  const entry = findCatalogueSong(draft.catalogueSongId);
  const attested = draft.personalUseAttested && draft.rights !== 'unknown';
  return {
    origin: 'user_import',
    catalogueSongId: entry?.id,
    arrangementTitle: optional(draft.arrangementTitle),
    level: entry ? draft.level : undefined,
    handMode: statedHandMode(song),
    originalWork: entry?.title ?? draft.discovery?.title,
    ...(draft.discovery && { discovery: draft.discovery }),
    composer: optional(draft.composer),
    arranger: optional(draft.arranger),
    sourceUrl: optional(draft.sourceUrl, 2048),
    repository: optional(draft.repository),
    format,
    license: optional(draft.license),
    attribution: optional(draft.attribution),
    rights: draft.rights,
    commercialUse: draft.commercialUse,
    redistribution: draft.redistribution,
    modification: draft.modification,
    personalUseAttested: attested,
    verification: attested ? 'user_attested' : 'unverified',
    recordedAt: Math.max(0, Math.round(now)),
  };
}

export function withProvenance(song: Song, provenance: Provenance): Song {
  return { ...song, metadata: { ...song.metadata, provenance } };
}
