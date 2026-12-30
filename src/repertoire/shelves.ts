import { catalogue, type Catalogue, type CatalogueSong } from './catalogue';

type Selector =
  | { collection: string }
  | { category: string }
  | { genre: string }
  | { minLevel: number };

export type Motif = 'sakura' | 'rose' | 'tear' | 'wave' | 'column' | 'film' | 'lotus' | 'pixel' | 'sprout' | 'crown' | 'leaf';

export interface ShelfSpec {
  id: string;
  title: string;
  subtitle: string;
  motif: Motif;
  // The first selector with matches wins, except where a category explicitly includes both groups.
  from: Selector[];
}

const world: ShelfSpec = {
  id: 'world', title: 'World and Traditional', subtitle: 'Folk tunes, hymns and seasonal favourites', motif: 'leaf', from: [],
};
const piano: ShelfSpec = {
  id: 'piano', title: 'Piano Pieces and Studies', subtitle: 'Instrumentals and technique practice', motif: 'sprout', from: [],
};
const hasPrivatePack = require('../import/private-index.json').length > 0;

// IDs are app routes and stay stable; content ids are only selectors.
export const libraryShelves: readonly ShelfSpec[] = [
  { id: 'anime', title: 'Anime and Japanese Soundtracks', subtitle: 'Ghibli, Shinkai and anime openings', motif: 'sakura',
    from: [{ collection: 'anime-japanese' }, { collection: 'anime-and-japanese' }, { collection: 'anime-and-game-music' }] },
  { id: 'romantic', title: 'Romantic Piano', subtitle: 'Tender melodies and nocturnes', motif: 'rose',
    from: [{ collection: 'romantic-piano' }, { genre: 'romantic' }] },
  { id: 'emotional', title: 'Emotional Piano', subtitle: 'Einaudi, Yiruma, Tiersen and quiet reflections', motif: 'tear',
    from: [{ collection: 'emotional-piano' }, { genre: 'emotional' }] },
  { id: 'pop', title: 'Modern Pop', subtitle: 'Today’s songs at the piano', motif: 'wave',
    from: [{ collection: 'modern-pop' }, { category: 'modern_pop' }] },
  { id: 'classical', title: 'Classical Piano', subtitle: 'From Bach to Debussy', motif: 'column',
    from: [{ category: 'classical' }, { collection: 'classical-essentials' }] },
  { id: 'cinematic', title: 'Cinematic Soundtracks', subtitle: 'Themes from the big screen', motif: 'film',
    from: [{ collection: 'movie-soundtracks' }, { category: 'cinematic' }] },
  { id: 'bollywood', title: 'Bollywood Piano', subtitle: 'Hindi film songs and instrumentals', motif: 'lotus',
    from: [{ collection: 'bollywood-piano' }, { category: 'bollywood' }] },
  { id: 'games', title: 'Video Game Music', subtitle: 'Zelda, Final Fantasy and more', motif: 'pixel',
    from: [{ collection: 'video-game-music' }, { collection: 'video-games' }, { category: 'video_game' }] },
  ...(hasPrivatePack ? [world, piano] : []),
  { id: 'beginner', title: 'Beginner Favourites', subtitle: 'Gentle first pieces, one hand to two', motif: 'sprout',
    from: [{ collection: 'beginner-favourites' }] },
  { id: 'advanced', title: 'Advanced Piano Pieces', subtitle: 'Full scores for confident players', motif: 'crown',
    from: [{ collection: 'advanced-piano-pieces' }, { minLevel: 5 }] },
];

export const collections: readonly ShelfSpec[] = [
  { id: 'popular-piano-pieces', title: 'Popular Piano Pieces', subtitle: 'Familiar melodies across genres', motif: 'wave',
    from: [{ collection: 'popular-piano-pieces' }] },
  { id: 'classical-essentials', title: 'Classical Essentials', subtitle: 'A selection from the classical repertoire', motif: 'column',
    from: [{ collection: 'classical-essentials' }, { category: 'classical' }] },
  { id: 'anime-and-game-music', title: 'Anime and Game Music', subtitle: 'From film scores to game themes', motif: 'pixel',
    from: [{ collection: 'anime-and-game-music' }] },
];

function matches(song: CatalogueSong, selector: Selector) {
  if ('collection' in selector) return song.collections.includes(selector.collection);
  if ('category' in selector) return song.category === selector.category;
  if ('genre' in selector) return song.genres.includes(selector.genre);
  return song.arrangements.some(arrangement => arrangement.level >= selector.minLevel);
}

// Playable entries first, then the gentlest available arrangement, keeping the curated order otherwise.
export function shelfOrder(songs: readonly CatalogueSong[]) {
  return songs.map((song, index) => ({ song, index })).sort((a, b) =>
    Number(!a.song.arrangements.length) - Number(!b.song.arrangements.length) ||
    (a.song.arrangements[0]?.level ?? 9) - (b.song.arrangements[0]?.level ?? 9) || a.index - b.index,
  ).map(({ song }) => song);
}

export function shelfSongs(spec: ShelfSpec, source: Catalogue = catalogue): CatalogueSong[] {
  if (spec.id === 'recently-added') return newlyAdded(source).songs;
  const visible = source.songs.filter(song => song.discoverable);
  // Some Classical Essentials are primarily filed as romantic or emotional piano.
  if (spec.id === 'classical') return shelfOrder(visible.filter(song => spec.from.some(selector => matches(song, selector))));
  for (const selector of spec.from) {
    const found = visible.filter(song => matches(song, selector));
    if (found.length) return shelfOrder(found);
  }
  return [];
}

export function findShelf(id: string | undefined) {
  if (id === 'recently-added') return recentShelf;
  return libraryShelves.find(shelf => shelf.id === id) ?? collections.find(shelf => shelf.id === id);
}

const recentShelf: ShelfSpec = {
  id: 'recently-added', title: 'Recently Added', subtitle: 'New in the latest catalogue update', motif: 'sprout', from: [],
};

const shelf = (id: string) => findShelf(id)!;

// Home rails reuse the library selectors; `link` is the library category behind "See all".
export const homeShelves: readonly (ShelfSpec & { link: string })[] = [
  { ...shelf('anime'), title: 'Anime Favourites', link: 'anime' },
  { ...shelf('romantic'), link: 'romantic' },
  { ...shelf('emotional'), link: 'emotional' },
  { ...shelf('classical-essentials'), link: 'classical-essentials' },
  { ...shelf('cinematic'), link: 'cinematic' },
  { ...shelf('pop'), link: 'pop' },
  { ...shelf('bollywood'), link: 'bollywood' },
  { ...shelf('games'), link: 'games' },
  ...(hasPrivatePack ? [world, piano].map(s => ({ ...s, link: s.id })) : []),
];

// Newest catalogue release that has playable music. Entries without `addedIn` belong to the release they shipped in.
export function newlyAdded(source: Catalogue = catalogue) {
  const release = (song: CatalogueSong) => Math.max(song.addedIn ?? source.catalogueVersion,
    ...song.arrangements.map(arrangement => arrangement.addedIn ?? song.addedIn ?? source.catalogueVersion));
  const playable = source.songs.filter(song => song.discoverable && song.arrangements.length);
  const latest = Math.max(0, ...playable.map(release));
  return {
    version: latest,
    date: source.contentDate,
    songs: shelfOrder(playable.filter(song => release(song) === latest)),
  };
}

const categoryMotifs: Record<string, Motif> = {
  anime_game: 'sakura', anime_japanese: 'sakura', video_game: 'pixel', romantic_emotional: 'rose', romantic: 'rose',
  emotional: 'tear', modern_pop: 'wave', classical: 'column', cinematic: 'film', bollywood: 'lotus', traditional_folk: 'leaf',
};

export function motifFor(song: Pick<CatalogueSong, 'category' | 'genres' | 'collections'>): Motif {
  if (song.collections.includes('video-game-music') || song.category === 'video_game') return 'pixel';
  if (song.genres.includes('emotional') && song.category === 'romantic_emotional') return 'tear';
  return categoryMotifs[song.category] ?? 'leaf';
}

export function categoryLabel(id: string, source: Catalogue = catalogue) {
  return source.categories.find(category => category.id === id)?.label ?? id.replace(/_/g, ' ');
}
