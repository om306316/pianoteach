import { router } from 'expo-router';
import { FolderInput, Heart, Search, SlidersHorizontal } from 'lucide-react-native';
import { useDeferredValue, useMemo, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';

import { type Difficulty, type Song } from '@/contracts';
import { AppText, Button, Chip, Phraseprint, Reveal, useTheme } from '@/design';
import {
  availabilityLabels, catalogue, collections, durationBands, filterCatalogue, findArrangement, hasVersionCriteria, inShelf, isRecentlyAdded,
  levelLabel, libraryShelves, linkedSongId, shelfSongs, tempoBands, versionMatches, type AvailabilityFilter, type DurationFilter, type LibraryQuery,
  type TempoFilter, type VersionQuery,
} from '@/repertoire';
import { useStudio } from '@/runtime';
import { levels, sources } from '@/screens/model';
import { isLesson, SongRow, usePath } from '@/screens/pieces';
import {
  CatalogueRow, CategoryTile, isUserImport, localVersion, openShelf, Shelf, useContinueLearning, useLinkedImports, useOnDevice,
  usePlayableCatalogue,
} from '@/screens/repertoire';
import { Caption, Choices, Field, Heading, Page, Section, SectionHeader, ui, useSplit } from '@/screens/ui';

const origins = { any: 'All sources', lessons: 'KeyFlow lessons', repertoire: 'KeyFlow repertoire', imported: 'Imported', ...sources };
const difficulty = { any: 'All levels', ...levels };
const arrangementLevels: Record<string, string> = {
  any: 'Any arrangement level',
  ...Object.fromEntries(catalogue.levels.map(({ difficulty, level }) => [difficulty, `Level ${level} · ${levelLabel(level)}`])),
};
const parts = { any: 'All hands', one: 'One hand', both: 'Two hands', left: 'Left', right: 'Right' };
const progress = { any: 'All pieces', recent: 'Recently played', active: 'In progress', finished: 'Finished', new: 'Not started' };
const genres: Record<string, string> = { any: 'All genres', ...Object.fromEntries(libraryShelves.map(shelf => [shelf.id, shelf.title])) };
const lengths = { any: 'Any length', ...durationBands };
const speeds = { any: 'Any tempo', ...tempoBands };
const availabilities = { any: 'Any availability', ...availabilityLabels };
const scores = { any: 'Any score', engraved: 'Edition notation' };
const additions = { any: 'Any time', recent: 'Recently added' };
const categories = libraryShelves.map(shelf => ({ ...shelf, songs: shelfSongs(shelf) })).filter(shelf => shelf.songs.length);
const page = 12;
const month = 30 * 24 * 60 * 60 * 1000;

function origin(song: Song) {
  return isLesson(song) ? 'lessons' : findArrangement(song.id) ? 'repertoire' : song.sourceType;
}

// The catalogue song a saved piece belongs to: its arrangement's song, or the song a valid linked import names.
function catalogueId(song: Song) {
  return findArrangement(song.id)?.song.id ?? linkedSongId(song);
}

function recentlyAdded(song: Song, now: number) {
  if (findArrangement(song.id)) return isRecentlyAdded(catalogueId(song));
  const recorded = song.metadata.provenance?.recordedAt;
  return isUserImport(song) && !!recorded && now - recorded <= month;
}

export default function Library() {
  const { colors } = useTheme();
  const { latest, locked } = usePath();
  const split = useSplit(true);
  const songs = useStudio(s => s.songs);
  const favorites = useStudio(s => s.favorites);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [source, setSource] = useState<keyof typeof origins>('any');
  const [level, setLevel] = useState<Difficulty | 'any'>('any');
  const [arrangementLevel, setArrangementLevel] = useState('any');
  const [hand, setHand] = useState<keyof typeof parts>('any');
  const [status, setStatus] = useState<keyof typeof progress>('any');
  const [genre, setGenre] = useState('any');
  const [length, setLength] = useState<DurationFilter | 'any'>('any');
  const [speed, setSpeed] = useState<TempoFilter | 'any'>('any');
  const [availability, setAvailability] = useState<AvailabilityFilter | 'any'>('any');
  const [score, setScore] = useState<keyof typeof scores>('any');
  const [added, setAdded] = useState<keyof typeof additions>('any');
  const [shown, setShown] = useState({ key: '', count: page });
  const [now] = useState(Date.now);
  const onDevice = useOnDevice();
  const playable = usePlayableCatalogue();
  const continuing = useContinueLearning();
  const search = useDeferredValue(query.trim().toLocaleLowerCase());
  const suggestions = useMemo(() => {
    const terms = new Set<string>();
    for (const song of songs) {
      if (!isLesson(song) && song.composer) terms.add(song.composer);
    }
    for (const song of songs) {
      const skill = song.metadata.skills?.[0];
      if (skill) terms.add(skill);
      if (terms.size >= 4) break;
    }
    return [...terms].slice(0, 4);
  }, [songs]);
  const versionQuery = useMemo<VersionQuery>(() => ({
    level: catalogue.levels.find(item => item.difficulty === arrangementLevel)?.level,
    difficulty: level === 'any' ? undefined : level, hand: hand === 'any' ? undefined : hand,
    duration: length === 'any' ? undefined : length, tempo: speed === 'any' ? undefined : speed, engraved: score === 'engraved',
  }), [arrangementLevel, hand, length, level, score, speed]);
  const filtered = useMemo(() => {
    const favoriteSet = new Set(favorites);
    const versioned = hasVersionCriteria(versionQuery);
    const matching = songs.filter((song: Song) => {
      if (favoritesOnly && !favoriteSet.has(song.id)) return false;
      const found = findArrangement(song.id);
      if (found && !onDevice(found.arrangement)) return false;
      const session = latest.get(song.id);
      if (status === 'new' && session) return false;
      if (status === 'recent' && !session) return false;
      if (status === 'active' && (!session || (session.completed && session.fullSong !== false))) return false;
      if (status === 'finished' && (!session?.completed || session.fullSong === false)) return false;
      if (source === 'imported' ? !isUserImport(song)
        : source !== 'any' && source !== origin(song)) return false;
      // Saved pieces are already playable; "Needs import" lists only catalogue songs.
      if (availability === 'import') return false;
      if (availability === 'now' && song.metadata.recognition === 'review') return false;
      if (genre !== 'any' && !inShelf(catalogueId(song), genre)) return false;
      if (added === 'recent' && !recentlyAdded(song, now)) return false;
      if (search && ![song.title, song.composer, ...(song.metadata.skills ?? [])]
        .some(s => s?.toLocaleLowerCase().includes(search))) return false;
      return !versioned || versionMatches(localVersion(song), versionQuery);
    });
    if (status === 'recent') matching.sort((a, b) => latest.get(b.id)!.updatedAt - latest.get(a.id)!.updatedAt);
    return matching;
  }, [added, availability, favorites, favoritesOnly, genre, latest, now, onDevice, search, songs, source, status, versionQuery]);
  const count = [level, arrangementLevel, hand, source, status, genre, length, speed, availability, score, added]
    .filter(value => value !== 'any').length;
  const linked = useLinkedImports();
  const importVersions = useMemo(() => new Map([...linked].map(([id, own]) => [id, own.map(localVersion)])), [linked]);
  // The catalogue answers the same query as saved pieces. Practice status and non-catalogue sources are about saved pieces only.
  const catalogueQuery = useMemo<LibraryQuery | undefined>(() => {
    const narrowed = !!search || favoritesOnly || source === 'repertoire' || genre !== 'any' || added !== 'any'
      || availability !== 'any' || hasVersionCriteria(versionQuery);
    if (!narrowed || status !== 'any' || (source !== 'any' && source !== 'repertoire')) return undefined;
    return {
      ...versionQuery, text: search, shelf: genre === 'any' ? undefined : genre, recent: added === 'recent',
      availability: availability === 'any' ? undefined : availability, favorites: favoritesOnly ? new Set(favorites) : undefined,
    };
  }, [added, availability, favorites, favoritesOnly, genre, search, source, status, versionQuery]);
  const catalogueMatches = useMemo(() => catalogueQuery ? filterCatalogue(catalogueQuery, {
    onDevice: id => { const found = findArrangement(id); return !!found && onDevice(found.arrangement); },
    imports: source === 'repertoire' ? undefined : id => importVersions.get(id) ?? [],
  }) : [], [catalogueQuery, importVersions, onDevice, source]);
  const pageKey = JSON.stringify(catalogueQuery ? { ...catalogueQuery, favorites: catalogueQuery.favorites && [...catalogueQuery.favorites] } : null);
  const visible = shown.key === pageKey ? shown.count : page;
  const browsing = !search && !favoritesOnly && !showFilters && count === 0;
  const starter = browsing && (
    playable.songs.length ? (
      <Shelf title="Playable now" testID="playable-catalogue" publishedOnly songs={playable.songs}
        subtitle={`${playable.songs.length} song${playable.songs.length === 1 ? '' : 's'} · ${playable.count} ${
          playable.count === 1 ? 'arrangement' : 'arrangements'} ready offline · KeyFlow repertoire`}
        onSeeAll={() => { setSource('repertoire'); setAvailability('now'); }} />
    ) : (
      <SectionHeader title="Playable now" subtitle={playable.checking ? 'Checking scores on this device…'
        : 'No catalogue scores are ready offline. Browse a category for availability or import your own music.'} />
    )
  );
  function clear() {
    setQuery('');
    setSource('any');
    setLevel('any');
    setArrangementLevel('any');
    setHand('any');
    setStatus('any');
    setGenre('any');
    setLength('any');
    setSpeed('any');
    setAvailability('any');
    setScore('any');
    setAdded('any');
    setFavoritesOnly(false);
  }
  const results = (
    <View style={ui.group}>
      {split && starter}
      {catalogueMatches.length > 0 && (
        <>
          <SectionHeader title={favoritesOnly ? 'Saved catalogue songs' : 'In the KeyFlow catalogue'}
            subtitle={`${catalogueMatches.length} matching ${catalogueMatches.length === 1 ? 'song' : 'songs'}${
              catalogueMatches.length > visible ? ` · showing ${visible}` : ''}`} />
          {catalogueMatches.slice(0, visible).map(song => (
            <CatalogueRow key={song.id} song={song} imports={source === 'repertoire' ? undefined : linked.get(song.id)} latest={latest}
              criteria={hasVersionCriteria(versionQuery) ? versionQuery : undefined} />
          ))}
          {catalogueMatches.length > visible && (
            <Button label={`Show ${Math.min(page * 2, catalogueMatches.length - visible)} more`} variant="secondary"
              accessibilityLabel={`Show more catalogue songs, ${catalogueMatches.length - visible} not shown`}
              onPress={() => setShown({ key: pageKey, count: visible + page * 2 })} />
          )}
        </>
      )}
      {browsing && <SectionHeader title="Lessons and saved pieces" />}
      {(!!filtered.length || !catalogueMatches.length) && (
        <Caption>{filtered.length} {filtered.length === 1 ? 'piece' : 'pieces'} · Saved on this device</Caption>
      )}
    </View>
  );
  const filters = (
    <View style={[ui.stack, { paddingBottom: 12 }]}>
      <Heading
        title="Library" action={(
          <Button label="Import" icon={<FolderInput color={colors.bg} size={19} />} onPress={() => router.push('/import')} />
        )}
      />
      {!split && starter}
      <View style={ui.group}>
        <Field label="Search" placeholder="Title or composer" leading={<Search size={20} color={colors.secondary} />}
          autoCorrect={false} returnKeyType="search" value={query} onChangeText={setQuery}
          onFocus={() => setSearching(true)} onBlur={() => setSearching(false)} />
        {searching && !query && suggestions.length > 0 && (
          <View style={ui.wrap}>
            <Caption>Try</Caption>
            {suggestions.map(term => (
              <Button key={term} label={term} accessibilityLabel={`Search for ${term}`} variant="ghost"
                style={{ maxWidth: 220 }} onPress={() => setQuery(term)} />
            ))}
          </View>
        )}
      </View>
      <View style={ui.wrap}>
        <Chip label={showFilters ? 'Hide filters' : count ? `Filters (${count})` : 'Filters'}
          icon={<SlidersHorizontal size={17} color={colors.primarySoft} />}
          selected={showFilters} onPress={() => setShowFilters(!showFilters)} />
        <Chip label="My Favourites" selected={favoritesOnly} onPress={() => setFavoritesOnly(!favoritesOnly)}
          icon={<Heart size={17} color={colors.coral} fill={favoritesOnly ? colors.coral : 'none'} />} />
        {(favoritesOnly || !!query || count > 0) && <Button label="Clear" variant="ghost" onPress={clear} />}
        {!showFilters && (
          <View style={ui.wrap}>
            <Chip label="Recently played" selected={status === 'recent'} onPress={() => setStatus(status === 'recent' ? 'any' : 'recent')} />
            <Chip label="My Imported Songs" selected={source === 'imported'} onPress={() => setSource(source === 'imported' ? 'any' : 'imported')} />
            <Chip label="Lessons" selected={source === 'lessons'} onPress={() => setSource(source === 'lessons' ? 'any' : 'lessons')} />
            <Chip label="Recently Added" selected={added === 'recent'} onPress={() => setAdded(added === 'recent' ? 'any' : 'recent')} />
          </View>
        )}
      </View>
      {showFilters ? (
        <Section>
          <Choices label="Genre" value={genre} options={genres} onChange={setGenre} />
          <Choices label="Arrangement level" value={arrangementLevel} options={arrangementLevels} onChange={setArrangementLevel} />
          <Choices label="Difficulty" value={level} options={difficulty} onChange={setLevel} />
          <Choices label="Available hands" value={hand} options={parts} onChange={setHand} />
          <Caption>
            One hand and Two hands describe the arrangement. Left and Right also include separate practice parts
            of two-hand scores. Unmarked hands never count as a one-hand arrangement.
          </Caption>
          <Choices label="Length" value={length} options={lengths} onChange={setLength} />
          <Choices label="Tempo" value={speed} options={speeds} onChange={setSpeed} />
          <Choices label="Availability" value={availability} options={availabilities} onChange={setAvailability} />
          <Caption>Playable now means on this device or your own linked import. Songs that need a download or an import are not included.</Caption>
          <Choices label="Sheet music" value={score} options={scores} onChange={setScore} />
          <Caption>Every piece shows a score. Edition notation keeps the published staves, voices and rests; others are drawn from the notes.</Caption>
          <Choices label="Added" value={added} options={additions} onChange={setAdded} />
          <Choices label="Practice status" value={status} options={progress} onChange={setStatus} />
          <Choices label="Source" value={source} options={origins} onChange={setSource} />
          <Button label={`Show ${filtered.length + catalogueMatches.length} results`} variant="secondary" onPress={() => setShowFilters(false)} />
        </Section>
      ) : count - (status === 'recent' ? 1 : 0) - (source === 'lessons' || source === 'imported' ? 1 : 0) - (added === 'recent' ? 1 : 0) > 0 && (
        <View style={ui.wrap}>
          {status !== 'any' && status !== 'recent' && <Chip label={`${progress[status]} ×`} selected onPress={() => setStatus('any')} />}
          {source !== 'any' && !['lessons', 'imported'].includes(source) && (
            <Chip label={`${origins[source]} ×`} selected onPress={() => setSource('any')} />
          )}
          {genre !== 'any' && <Chip label={`${genres[genre]} ×`} selected onPress={() => setGenre('any')} />}
          {level !== 'any' && <Chip label={`${difficulty[level]} ×`} selected onPress={() => setLevel('any')} />}
          {arrangementLevel !== 'any' && (
            <Chip label={`${arrangementLevels[arrangementLevel]} ×`} selected onPress={() => setArrangementLevel('any')} />
          )}
          {hand !== 'any' && <Chip label={`${parts[hand]} ×`} selected onPress={() => setHand('any')} />}
          {length !== 'any' && <Chip label={`${lengths[length]} ×`} selected onPress={() => setLength('any')} />}
          {speed !== 'any' && <Chip label={`${speeds[speed]} ×`} selected onPress={() => setSpeed('any')} />}
          {availability !== 'any' && <Chip label={`${availabilities[availability]} ×`} selected onPress={() => setAvailability('any')} />}
          {score !== 'any' && <Chip label={`${scores[score]} ×`} selected onPress={() => setScore('any')} />}
        </View>
      )}
      {browsing && (
        <View style={ui.group}>
          <Shelf title="Continue Learning" songs={continuing.songs} reasons={continuing.reasons} />
          <SectionHeader title="Browse the repertoire" subtitle="Anime, romantic, cinematic, classical, pop and Bollywood" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingRight: 16 }}>
            {categories.map(shelf => (
              <CategoryTile key={shelf.id} id={shelf.id} title={shelf.title} motif={shelf.motif} songs={shelf.songs} />
            ))}
          </ScrollView>
          <SectionHeader title="Collections" />
          <View style={ui.wrap}>
            {collections.map(item => (
              <Button key={item.id} label={item.title} variant="secondary" onPress={() => openShelf(item.id)} />
            ))}
          </View>
        </View>
      )}
    </View>
  );
  return (
    <Page tab list wide={split}>
      <View style={[ui.grow, split && { flexDirection: 'row', justifyContent: 'center', gap: 32 }]}>
        {split && (
          <ScrollView style={[ui.grow, { maxWidth: 420 }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {filters}
          </ScrollView>
        )}
        <FlatList
          style={[ui.grow, { maxWidth: 680 }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: 32 }} data={filtered} keyExtractor={song => song.id}
          initialNumToRender={7}
          ItemSeparatorComponent={() => <View style={{ marginLeft: 80, height: 1, backgroundColor: colors.divider }} />}
          renderItem={({ item }) => (
            <SongRow song={item} session={latest.get(item.id)} locked={locked.has(item.id)}
              featured={split && filtered.length === 1} />
          )}
          ListHeaderComponent={split ? results : <>{filters}{results}</>}
          ListEmptyComponent={catalogueMatches.length ? undefined : (
            <Reveal style={[ui.stack, { alignItems: 'center', paddingVertical: 24 }]}>
              {favoritesOnly ? <Heart color={colors.violetText} size={44} /> : <Phraseprint size={88} />}
              <AppText variant="title">{songs.length ? 'No matching music' : 'No pieces yet'}</AppText>
              <Caption>{favoritesOnly && !favorites.length ? 'Tap the heart on a piece to keep it here.'
                : source === 'imported' && !songs.some(isUserImport) ? 'Import a score or recording to see it here.'
                  : status === 'recent' && !latest.size ? 'Start a lesson to build your recent list.'
                    : songs.length ? 'Try another title, skill or composer.' : 'Import your own music to get started.'}</Caption>
              {songs.length > 0 && <Button label="Clear all filters" variant="secondary" onPress={clear} />}
            </Reveal>
          )}
        />
      </View>
    </Page>
  );
}
