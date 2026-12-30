import type { Difficulty } from '../contracts/music';
import { handOptions } from './arrangements';
import { catalogue, matchesSearch, type CatalogueArrangement, type CatalogueSong } from './catalogue';
import { libraryShelves, newlyAdded, shelfOrder, shelfSongs } from './shelves';

export type HandFilter = 'left' | 'right' | 'one' | 'both';
export type DurationFilter = 'short' | 'medium' | 'long';
export type TempoFilter = 'slow' | 'moderate' | 'fast';
export type AvailabilityFilter = 'now' | 'import';

export const durationBands: Record<DurationFilter, string> = { short: 'Under 1 min', medium: '1–3 min', long: 'Over 3 min' };
export const tempoBands: Record<TempoFilter, string> = { slow: 'Under 80 BPM', moderate: '80–120 BPM', fast: 'Over 120 BPM' };
export const availabilityLabels: Record<AvailabilityFilter, string> = { now: 'Playable now', import: 'Needs import' };

export function durationBand(ms: number): DurationFilter {
  return ms < 60_000 ? 'short' : ms <= 180_000 ? 'medium' : 'long';
}

export function tempoBand(bpm: number): TempoFilter {
  return bpm < 80 ? 'slow' : bpm <= 120 ? 'moderate' : 'fast';
}

// One way to play a song: a catalogue arrangement, a saved piece, or the learner's linked import.
export interface Version {
  difficulty?: Difficulty;
  level?: number;
  // Practice splits are distinct from the number of hands the arrangement calls for.
  hands: ReadonlySet<'left' | 'right'>;
  oneHand: boolean;
  twoHands: boolean;
  durationMs: number;
  tempo: number;
  // Original notation (staves, voices, rests) rather than a score drawn from MIDI notes.
  engraved: boolean;
  // Practisable without a network: bundled, verified in the cache, or saved locally.
  onDevice: boolean;
}

export function arrangementVersion(arrangement: CatalogueArrangement, onDevice: boolean): Version {
  const options = handOptions(arrangement);
  const hands = new Set<'left' | 'right'>();
  if (arrangement.handsStatus !== 'unknown') {
    if (arrangement.handMode === 'right_hand' || options.includes('right')) hands.add('right');
    if (arrangement.handMode === 'left_hand' || options.includes('left')) hands.add('left');
  }
  return {
    difficulty: arrangement.legacyDifficulty, level: arrangement.level, hands,
    oneHand: arrangement.handsStatus !== 'unknown' && arrangement.handMode !== 'both_hands',
    twoHands: arrangement.handMode === 'both_hands',
    durationMs: arrangement.durationMs, tempo: arrangement.tempo, engraved: arrangement.sourceFormat === 'musicxml', onDevice,
  };
}

export interface VersionQuery {
  difficulty?: Difficulty;
  level?: number;
  hand?: HandFilter;
  duration?: DurationFilter;
  tempo?: TempoFilter;
  engraved?: boolean;
  availability?: AvailabilityFilter;
}

export interface LibraryQuery extends VersionQuery {
  text?: string;
  shelf?: string;
  recent?: boolean;
  favorites?: ReadonlySet<string>;
}

export function hasVersionCriteria(query: VersionQuery) {
  return !!(query.difficulty || query.level || query.hand || query.duration || query.tempo || query.engraved || query.availability === 'now');
}

// Every criterion must hold for the same version: an easy right-hand melody and a long full score are not one piece.
export function versionMatches(version: Version, query: VersionQuery) {
  if (query.difficulty && version.difficulty !== query.difficulty) return false;
  if (query.level !== undefined && version.level !== query.level) return false;
  if (query.hand === 'one' && !version.oneHand) return false;
  if (query.hand === 'both' && !version.twoHands) return false;
  if ((query.hand === 'left' || query.hand === 'right') && !version.hands.has(query.hand)) return false;
  if (query.duration && durationBand(version.durationMs) !== query.duration) return false;
  if (query.tempo && tempoBand(version.tempo) !== query.tempo) return false;
  if (query.engraved && !version.engraved) return false;
  if (query.availability === 'now' && !version.onDevice) return false;
  return true;
}

const shelfMembers = new Map(libraryShelves.map(shelf => [shelf.id, new Set(shelfSongs(shelf).map(song => song.id))]));

export function inShelf(songId: string | undefined, shelf: string) {
  return !!songId && !!shelfMembers.get(shelf)?.has(songId);
}

let recentIds: ReadonlySet<string> | undefined;
export function isRecentlyAdded(songId: string | undefined) {
  recentIds ??= new Set(newlyAdded().songs.map(song => song.id));
  return !!songId && recentIds.has(songId);
}

export interface CatalogueContext {
  onDevice: (arrangementId: string) => boolean;
  // Versions from the learner's own imports linked to a catalogue song. They stay local and are always on the device.
  imports?: (songId: string) => readonly Version[];
}

// Catalogue songs for a library query, playable first. Songs that need an import are never reported as playable.
export function filterCatalogue(query: LibraryQuery, context: CatalogueContext, songs: readonly CatalogueSong[] = catalogue.songs) {
  const text = query.text?.trim() ?? '';
  const versioned = hasVersionCriteria(query);
  return shelfOrder(songs.filter(song => {
    if (!song.discoverable) return false;
    if (query.favorites && !query.favorites.has(song.id)) return false;
    if (query.shelf && !inShelf(song.id, query.shelf)) return false;
    if (query.recent && !isRecentlyAdded(song.id)) return false;
    if (text && !matchesSearch(song, text)) return false;
    const own = context.imports?.(song.id) ?? [];
    if (query.availability === 'import' && (song.arrangements.length || own.length)) return false;
    if (!versioned) return true;
    const versions = [...song.arrangements.map(item => arrangementVersion(item, context.onDevice(item.id))), ...own];
    return versions.some(version => versionMatches(version, query));
  }));
}
