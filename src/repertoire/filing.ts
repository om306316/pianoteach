import type { Song } from '../contracts';
import { linkedSongId, suggestCatalogueSong, type CatalogueSong } from './catalogue';
import { findShelf, libraryShelves, shelfSongs, type ShelfSpec } from './shelves';

// Genre categories a learner can choose for their own music. Beginner and Advanced are derived from levels.
export const fileableShelves: readonly ShelfSpec[] = libraryShelves.filter(shelf => shelf.id !== 'beginner' && shelf.id !== 'advanced');
const fileable = new Set(fileableShelves.map(shelf => shelf.id));
const order = new Map(fileableShelves.map((shelf, i) => [shelf.id, i]));
// Curated collections that a Home rail or Library button opens for a category.
const aliases: Record<string, readonly string[]> = { 'classical-essentials': ['classical'], 'anime-and-game-music': ['anime', 'games'] };
const members = new Map<string, ReadonlySet<string>>();

function catalogueIn(shelfId: string) {
  let found = members.get(shelfId);
  if (!found) {
    const shelf = findShelf(shelfId);
    found = new Set(shelf ? shelfSongs(shelf).map(song => song.id) : []);
    members.set(shelfId, found);
  }
  return found;
}

export function filedShelves(song: Pick<Song, 'metadata'>): string[] {
  return [...new Set(song.metadata.libraryShelves ?? [])].filter(id => fileable.has(id))
    .sort((a, b) => order.get(a)! - order.get(b)!);
}

export function withFiledShelves(song: Song, ids: readonly string[]): Song {
  const libraryShelves = filedShelves({ metadata: { libraryShelves: [...ids] } });
  const metadata: Song['metadata'] = { ...song.metadata, libraryShelves };
  if (!libraryShelves.length) delete metadata.libraryShelves;
  return { ...song, metadata };
}

export function privateShelvesFor(shelfId: string): readonly string[] {
  return aliases[shelfId] ?? (fileable.has(shelfId) ? [shelfId] : []);
}

// Personal packs have separate file cards even when several versions share a catalogue title.
export function filedIn<T extends Pick<Song, 'metadata'>>(songs: readonly T[], shelfId: string): T[] {
  const wanted = privateShelvesFor(shelfId);
  if (!wanted.length) return [];
  return songs.filter(song => {
    if (!filedShelves(song).some(id => wanted.includes(id))) return false;
    if (song.metadata.privateMatch) return true;
    const linked = linkedSongId(song);
    return !linked || !catalogueIn(shelfId).has(linked);
  });
}

// A likely category from the file name or title. The learner still chooses it.
export function suggestedFiling(song: Pick<Song, 'title' | 'metadata'>): { song: CatalogueSong; shelves: string[] } | undefined {
  const match = suggestCatalogueSong(song.metadata.sourceFileName ?? song.title);
  if (!match) return undefined;
  const shelves = fileableShelves.filter(shelf => catalogueIn(shelf.id).has(match.id)).map(shelf => shelf.id);
  return shelves.length ? { song: match, shelves } : undefined;
}
