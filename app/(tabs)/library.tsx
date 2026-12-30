import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ArrowDownUp, BookOpen, FolderInput, Heart, Play, Search, SlidersHorizontal } from 'lucide-react-native';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';

import { midiCategorySchema, type LibraryPiece, type MidiCategory, type PracticeSession } from '@/contracts';
import { AppText, Button, Card, Chip, CoverArt, Phraseprint, PressTarget, useTheme } from '@/design';
import { midiCategories } from '@/import/privateMidi';
import {
  arrangementVersion, catalogue, durationBands, findArrangement, findShelf, fold, inShelf, isRecentlyAdded,
  levelAndHands, levelLabel, libraryShelves, linkedSongId, motifFor, searchCatalogue, tempoBands, versionMatches,
  type CatalogueArrangement, type CatalogueSong, type Version, type VersionQuery,
} from '@/repertoire';
import { useStudio } from '@/runtime';
import { levels, sources, timeLabel } from '@/screens/model';
import { Favorite, isLesson, openSong, practice, usePath } from '@/screens/pieces';
import {
  filedHere, isUserImport, localVersion, openCatalogueSong, useLibraryPieces, useOnDevice, usePlayableCatalogue,
} from '@/screens/repertoire';
import { Caption, Choices, Columns, Field, Heading, Meter, Page, ui, useSplit } from '@/screens/ui';

const sections = { all: 'My Songs', active: 'Continue Learning', favourites: 'Favourites', added: 'Recently Added' };
const sorts = { default: 'Default', title: 'Title', artist: 'Composer', recent: 'Last played', length: 'Shortest first' };
const origins = { any: 'All sources', lessons: 'KeyFlow lessons', repertoire: 'KeyFlow repertoire', imported: 'Imported', ...sources };
const statuses = { any: 'All pieces', recent: 'Recently played', active: 'In progress', finished: 'Finished', new: 'Not started' };
const genres: Record<string, string> = { any: 'All genres', ...Object.fromEntries(libraryShelves.map(shelf => [shelf.id, shelf.title])) };
const arrangementLevels: Record<string, string> = {
  any: 'Any arrangement level',
  ...Object.fromEntries(catalogue.levels.map(({ level }) => [level, `Level ${level} · ${levelLabel(level)}`])),
};
const parts = { any: 'All hands', one: 'One hand', both: 'Two hands', left: 'Left', right: 'Right' };
const month = 30 * 24 * 60 * 60 * 1000;

type Entry = {
  id: string; title: string; artist?: string; version: Version; session?: PracticeSession; added: number;
  favoriteId: string;
} & ({ piece: LibraryPiece; edition?: never } | { song: CatalogueSong; edition: CatalogueArrangement });

function SongTile({ entry, locked }: { entry: Entry; locked: boolean }) {
  const { colors } = useTheme();
  const mic = useStudio(s => s.preferences.source === 'microphone');
  const { title, artist, version, session, edition } = entry;
  const id = edition?.id ?? entry.id;
  const resume = session && !session.completed;
  const detail = edition ? levelLabel(edition.level, edition.handMode)
    : version.difficulty ? levels[version.difficulty] : 'Unrated';
  const duration = timeLabel(version.durationMs);
  const status = locked ? 'Demo only' : !session ? undefined : resume ? `${Math.round(session.progress * 100)}%`
    : session.fullSong === false ? 'Section complete' : 'Finished';
  const by = artist || (isLesson(entry) ? 'KeyFlow' : 'Unknown composer');
  const label = [title, by, edition?.title, edition ? levelAndHands(edition) : detail, duration, status].filter(Boolean).join(', ');
  const open = () => edition ? openCatalogueSong(entry.id, edition.id) : openSong(id);
  const learn = () => {
    if (resume) practice(id, { resume: '1' });
    else if (mic) openSong(id);
    else practice(id, { mode: 'wait' });
  };
  return (
    <Card style={{ padding: 14, flex: 1, gap: 10 }}>
      <View style={ui.row}>
        <PressTarget accessibilityLabel={label} accessibilityHint="Open song details" onPress={open}
          style={[ui.grow, ui.row, { gap: 12 }]}>
          {edition ? <CoverArt motif={motifFor(entry.song)} seed={entry.id} size={64} />
            : 'sha256' in entry.piece
              ? <CoverArt motif={findShelf(entry.piece.metadata.libraryShelves?.[0])?.motif ?? 'leaf'} seed={id} size={64} />
              : <Phraseprint song={entry.piece} size={64} />}
          <View style={[ui.grow, ui.label]}>
            <AppText variant="heading" numberOfLines={2}>{title}</AppText>
            <AppText variant="caption" color={colors.secondary} numberOfLines={1}>{by}</AppText>
            <AppText variant="caption" color={colors.violetText}>{[detail, duration, status].filter(Boolean).join(' · ')}</AppText>
          </View>
        </PressTarget>
        <Favorite song={{ id: entry.favoriteId, title }} />
      </View>
      {edition && entry.song.arrangements.length > 1 && (
        <PressTarget accessibilityLabel={`Choose arrangement for ${title}`} onPress={open} style={{ minHeight: 36, justifyContent: 'center' }}>
          <AppText variant="caption" color={colors.primarySoft} numberOfLines={2}>{edition.title} · Change arrangement</AppText>
        </PressTarget>
      )}
      {resume && <Meter label={`${title} progress`} value={session.progress} />}
      <View style={[ui.wrap, { marginTop: 'auto' }]}>
        <Button label="Play" accessibilityLabel={`Play ${title}`} accessibilityHint="Listen without grading"
          icon={<Play color={colors.primarySoft} size={16} />} variant="secondary"
          style={ui.cell} onPress={() => practice(id, { mode: 'demo' })} />
        {!locked && <Button label={resume ? 'Resume' : 'Learn'} accessibilityLabel={`${resume ? 'Resume' : 'Learn'} ${title}`}
          icon={<BookOpen color={colors.bg} size={17} />} style={ui.cell} onPress={learn} />}
      </View>
    </Card>
  );
}

export default function Library() {
  const params = useLocalSearchParams<{ source?: string }>();
  const imported = params?.source === 'imported';
  const { colors } = useTheme();
  const { latest, locked } = usePath();
  const split = useSplit(true);
  const { width } = useWindowDimensions();
  const compact = width < 360;
  const songs = useLibraryPieces();
  const importing = useStudio(s => s.importingPrivate);
  const privateError = useStudio(s => s.privateError);
  const favorites = useStudio(s => s.favorites);
  const playable = usePlayableCatalogue();
  const onDevice = useOnDevice();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [section, setSection] = useState<keyof typeof sections>('all');
  const [panel, setPanel] = useState<'filters' | 'sort'>();
  const [sort, setSort] = useState<keyof typeof sorts>('default');
  const [source, setSource] = useState<keyof typeof origins>(imported ? 'imported' : 'any');
  const [status, setStatus] = useState<keyof typeof statuses>('any');
  const [genre, setGenre] = useState('any');
  const [primary, setPrimary] = useState<MidiCategory>();
  const [criteria, setCriteria] = useState<VersionQuery>({});
  const search = useDeferredValue(fold(query));
  const [now] = useState(Date.now);
  // Opened catalogue scores also live in studio.songs. Represent them only through their checked edition.
  const local = useMemo(() => songs.filter(song => !findArrangement(song.id) && song.metadata.recognition !== 'review')
    .map(piece => ({ piece, version: localVersion(piece), link: linkedSongId(piece),
      text: fold([piece.title, piece.composer ?? piece.metadata.provenance?.composer, ...piece.metadata.skills ?? []].filter(Boolean).join(' ')) })), [songs]);
  const counts = useMemo(() => {
    const counts = new Map<MidiCategory, number>();
    for (const { piece } of local) {
      const category = piece.metadata.primaryCategory;
      if (category) counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    return counts;
  }, [local]);
  const suggestions = useMemo(() => [...new Set(local.flatMap(({ piece }) =>
    isLesson(piece) ? piece.metadata.skills ?? [] : piece.composer ? [piece.composer] : []))].slice(0, 4), [local]);
  const filtered = useMemo(() => {
    const favoriteSet = new Set(favorites);
    const matches = search ? searchCatalogue(search) : [];
    const found = new Set(matches.map(song => song.id));
    const entries: Entry[] = [];
    const accepts = (session?: PracticeSession) => {
      const finished = session?.completed && session.fullSong !== false;
      if (section === 'active' && (!session || finished)) return false;
      if (status === 'new') return !session;
      if (status === 'active') return !!session && !finished;
      if (status === 'finished') return finished;
      return status === 'any' || !!session;
    };
    for (const { piece, version, link, text } of local) {
      if (source === 'imported' ? !isUserImport(piece)
        : source !== 'any' && source !== (isLesson(piece) ? 'lessons' : piece.sourceType)) continue;
      if (primary && piece.metadata.primaryCategory !== primary) continue;
      const favoriteId = link && !favoriteSet.has(piece.id) && favoriteSet.has(link) ? link : piece.id;
      if (section === 'favourites' && !favoriteSet.has(favoriteId)) continue;
      if (search && !text.includes(search) && !(link && found.has(link))) continue;
      if (genre !== 'any' && !inShelf(link, genre) && !filedHere(piece, genre)) continue;
      const added = piece.metadata.provenance?.recordedAt ?? 0;
      if (section === 'added' && (!added || now - added > month)) continue;
      const session = latest.get(piece.id);
      if (!accepts(session) || !versionMatches(version, criteria)) continue;
      entries.push({ id: piece.id, title: piece.title, artist: piece.composer ?? piece.metadata.provenance?.composer,
        piece, session, favoriteId, version, added });
    }
    entries.sort((a, b) => b.added - a.added);
    if (!primary && (source === 'any' || source === 'repertoire')) {
      const published: Entry[] = [];
      for (const song of search ? matches : playable.songs) {
        if (genre !== 'any' && !inShelf(song.id, genre)) continue;
        const fresh = isRecentlyAdded(song.id);
        if (section === 'added' && !fresh) continue;
        const options = song.arrangements.filter(item => onDevice(item) && accepts(latest.get(item.id))
          && (section !== 'favourites' || favoriteSet.has(song.id) || favoriteSet.has(item.id))
          && versionMatches(arrangementVersion(item, true), criteria));
        options.sort((a, b) => (latest.get(b.id)?.updatedAt ?? 0) - (latest.get(a.id)?.updatedAt ?? 0));
        const edition = options[0];
        if (!edition) continue;
        published.push({ song, edition, id: song.id, title: song.title, artist: song.composer ?? song.artist,
          version: arrangementVersion(edition, true), added: fresh ? 1 : 0, session: latest.get(edition.id),
          favoriteId: favoriteSet.has(edition.id) ? edition.id : song.id });
      }
      const firstStudy = entries.findIndex(entry => isLesson(entry));
      entries.splice(firstStudy < 0 ? entries.length : firstStudy, 0, ...published);
    }
    if (sort === 'title') entries.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === 'artist') entries.sort((a, b) => (a.artist ?? '').localeCompare(b.artist ?? '') || a.title.localeCompare(b.title));
    else if (sort === 'length') entries.sort((a, b) => a.version.durationMs - b.version.durationMs);
    else if (sort === 'recent' || section === 'active' || status === 'recent')
      entries.sort((a, b) => (b.session?.updatedAt ?? 0) - (a.session?.updatedAt ?? 0));
    return entries;
  }, [local, latest, playable.songs, onDevice, favorites, criteria, genre, now, primary, search, section, sort, source, status]);

  const count = Number(!!primary) + Number(status !== 'any') + Number(source !== 'any') + Number(genre !== 'any')
    + Object.values(criteria).filter(Boolean).length;
  const reset = useCallback((origin: keyof typeof origins) => {
    setQuery('');
    setSection('all');
    setSource(origin);
    setStatus('any');
    setGenre('any');
    setPrimary(undefined);
    setCriteria({});
    setPanel(undefined);
    setSort('default');
  }, []);
  // Consume Home/Learn's shortcut once; ordinary tab switches should leave filters alone.
  useFocusEffect(useCallback(() => {
    if (!imported) return;
    reset('imported');
    router.setParams({ source: undefined });
  }, [imported, reset]));
  const clear = () => reset('any');
  const tools = (
    <View style={ui.wrap}>
      <Chip label="Imported" accessibilityLabel="My Imported Songs" selected={source === 'imported'} style={{ paddingHorizontal: 10 }}
        onPress={() => setSource(source === 'imported' ? 'any' : 'imported')} />
      <Chip label={sort === 'default' ? 'Sort' : sorts[sort]} accessibilityLabel="Sort" selected={panel === 'sort'}
        icon={<ArrowDownUp color={colors.primarySoft} size={16} />} style={{ paddingHorizontal: 10 }}
        onPress={() => setPanel(panel === 'sort' ? undefined : 'sort')} />
      <Chip label={panel === 'filters' ? 'Hide filters' : count ? `Filters (${count})` : 'Filters'}
        icon={<SlidersHorizontal color={colors.primarySoft} size={16} />} selected={panel === 'filters'} style={{ paddingHorizontal: 10 }}
        onPress={() => setPanel(panel === 'filters' ? undefined : 'filters')} />
      {(!!query || count > 0 || sort !== 'default' || section !== 'all') && <Button label="Clear" variant="ghost" style={{ paddingHorizontal: 6 }} onPress={clear} />}
    </View>
  );
  const header = (
    <View style={[ui.group, { paddingBottom: 12 }]}>
      <Heading title="My Library" subtitle="Your piano collection." action={(
        <Button label="Import MIDI" icon={!compact && <FolderInput color={colors.bg} size={18} />}
          style={compact && { paddingHorizontal: 12 }} onPress={() => router.push('/import')} />
      )} />
      {importing && <Caption>Adding your private MIDI files. You can keep using KeyFlow.</Caption>}
      {!!privateError && <AppText accessibilityRole="alert" color={colors.amber}>{privateError}</AppText>}
      <View style={split ? ui.row : ui.group}>
        <View style={split && ui.grow}>
          <Field hideLabel label="Search" placeholder="Title or composer" leading={<Search size={20} color={colors.secondary} />}
            autoCorrect={false} returnKeyType="search" value={query} onChangeText={setQuery}
            onFocus={() => setSearching(true)} onBlur={() => setSearching(false)} />
        </View>
        {tools}
      </View>
      {searching && !query && <View style={ui.wrap}>
        {suggestions.map(term => <Button key={term} label={term} accessibilityLabel={`Search for ${term}`} variant="ghost"
          style={{ maxWidth: 220 }} onPress={() => setQuery(term)} />)}
      </View>}
      {panel === 'sort' && <Choices label="Sort by" value={sort} options={sorts} onChange={value => { setSort(value); setPanel(undefined); }} />}
      {panel === 'filters' && (
        <Card>
          {!!counts.size && <View style={ui.group}>
            <AppText variant="label">MIDI category</AppText>
            <View style={ui.wrap}>
              {midiCategorySchema.options.filter(id => counts.has(id)).map(id => {
                const files = counts.get(id)!;
                return <Chip key={id} label={`${midiCategories[id]} · ${files}`} selected={primary === id}
                  accessibilityLabel={`Browse ${midiCategories[id]} MIDI, ${files} ${files === 1 ? 'file' : 'files'}`}
                  onPress={() => setPrimary(primary === id ? undefined : id)} />;
              })}
            </View>
          </View>}
          <Columns tab first={(
            <>
              <Choices label="Genre" value={genre} options={genres} onChange={setGenre} />
              <Choices label="Practice status" value={status} options={statuses} onChange={setStatus} />
              <Choices label="Source" value={source} options={origins} onChange={setSource} />
            </>
          )} second={(
            <>
              <Choices label="Difficulty" value={criteria.difficulty ?? 'any'} options={{ any: 'All levels', ...levels }}
                onChange={value => setCriteria({ ...criteria, difficulty: value === 'any' ? undefined : value })} />
              <Choices label="Arrangement level" value={String(criteria.level ?? 'any')} options={arrangementLevels}
                onChange={value => setCriteria({ ...criteria, level: value === 'any' ? undefined : Number(value) })} />
              <Choices label="Available hands" value={criteria.hand ?? 'any'} options={parts}
                onChange={value => setCriteria({ ...criteria, hand: value === 'any' ? undefined : value })} />
              <Choices label="Length" value={criteria.duration ?? 'any'} options={{ any: 'Any length', ...durationBands }}
                onChange={value => setCriteria({ ...criteria, duration: value === 'any' ? undefined : value })} />
              <Choices label="Tempo" value={criteria.tempo ?? 'any'} options={{ any: 'Any tempo', ...tempoBands }}
                onChange={value => setCriteria({ ...criteria, tempo: value === 'any' ? undefined : value })} />
              <Chip label="Edition notation" selected={criteria.engraved} onPress={() => setCriteria({ ...criteria, engraved: !criteria.engraved })} />
            </>
          )} />
          <Button label={`Show ${filtered.length} results`} onPress={() => setPanel(undefined)} />
        </Card>
      )}
      <View style={[ui.wrap, { alignItems: 'stretch' }]}>
        {(Object.keys(sections) as (keyof typeof sections)[]).map(key => (
          <Chip key={key} selected={section === key} label={sections[key]}
            icon={key === 'favourites' ? <Heart color={colors.coral} size={16} /> : undefined}
            style={{ flexGrow: 1, flexBasis: split ? 120 : '45%', paddingHorizontal: 5 }}
            onPress={() => { setSection(key); setStatus('any'); setPanel(undefined); }} />
        ))}
      </View>
      <Caption>{filtered.length} {filtered.length === 1 ? 'piece' : 'pieces'} · Saved on this device</Caption>
    </View>
  );
  return (
    <Page tab list wide={split}>
      <FlatList
        key={split ? 'grid' : 'list'} testID={split ? 'library-grid' : 'library-list'} numColumns={split ? 2 : 1}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={ui.grow}
        contentContainerStyle={{ paddingBottom: 32 }} columnWrapperStyle={split ? { justifyContent: 'space-between' } : undefined}
        data={filtered} keyExtractor={item => item.id} initialNumToRender={6} windowSize={7}
        ListHeaderComponent={header} renderItem={({ item }) => (
          <View style={{ width: split ? '49.3%' : '100%', paddingBottom: 14 }}>
            <SongTile entry={item} locked={locked.has(item.id)} />
          </View>
        )}
        ListEmptyComponent={(
          <View style={[ui.stack, { alignItems: 'center', paddingVertical: 24 }]}>
            <Phraseprint size={72} />
            <AppText variant="title">{playable.checking ? 'Checking offline scores…' : 'No matching music'}</AppText>
            <Caption>{section === 'favourites' ? 'Tap a heart to keep a song here.' : section === 'active' ? 'Start learning a piece to see your progress here.'
              : 'Try another title, change your filters or import a piece.'}</Caption>
            <Button label="Clear all filters" variant="secondary" onPress={clear} />
          </View>
        )}
      />
    </Page>
  );
}
