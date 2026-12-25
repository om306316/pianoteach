import { router } from 'expo-router';
import { FolderInput } from 'lucide-react-native';
import { useDeferredValue, useMemo, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';

import { type Difficulty, type Song } from '@/contracts';
import { AppText, Button, Card, Chip, useTheme } from '@/design';
import { useStudio } from '@/runtime';
import { describeSong, levels, sources } from '@/screens/model';
import { isLesson, SongRow, usePath } from '@/screens/pieces';
import { Caption, Choices, Field, Heading, Page, ui, useSplit } from '@/screens/ui';

const origins = { any: 'All sources', lessons: 'KeyFlow lessons', ...sources };
const difficulty = { any: 'All levels', ...levels };
const parts = { any: 'All hands', left: 'Left', right: 'Right', both: 'Both' };
const progress = { any: 'All pieces', recent: 'Recently played', active: 'In progress', finished: 'Finished', new: 'Not started' };

export default function Library() {
  const { colors } = useTheme();
  const { latest, locked } = usePath();
  const split = useSplit(true);
  const songs = useStudio(s => s.songs);
  const favorites = useStudio(s => s.favorites);
  const [query, setQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [source, setSource] = useState<keyof typeof origins>('any');
  const [level, setLevel] = useState<Difficulty | 'any'>('any');
  const [hand, setHand] = useState<keyof typeof parts>('any');
  const [status, setStatus] = useState<keyof typeof progress>('any');
  const search = useDeferredValue(query.trim().toLocaleLowerCase());
  const filtered = useMemo(() => {
    const favoriteSet = new Set(favorites);
    const matching = songs.filter((song: Song) => {
      if (favoritesOnly && !favoriteSet.has(song.id)) return false;
      const session = latest.get(song.id);
      if (status === 'new' && session) return false;
      if (status === 'recent' && !session) return false;
      if (status === 'active' && (!session || (session.completed && session.fullSong !== false))) return false;
      if (status === 'finished' && (!session?.completed || session.fullSong === false)) return false;
      if (source !== 'any' && source !== (isLesson(song) ? 'lessons' : song.sourceType)) return false;
      if (level !== 'any' && level !== song.metadata.difficulty) return false;
      if (search && ![song.title, song.composer].some(s => s?.toLocaleLowerCase().includes(search))) return false;
      if (hand === 'any') return true;
      const { hands } = describeSong(song);
      return hand === 'both' ? hands.size === 2 : hands.has(hand);
    });
    if (status === 'recent') matching.sort((a, b) => latest.get(b.id)!.updatedAt - latest.get(a.id)!.updatedAt);
    return matching;
  }, [favorites, favoritesOnly, hand, latest, level, search, songs, source, status]);
  const count = [level, hand, source, status].filter(value => value !== 'any').length;
  function clear() {
    setQuery('');
    setSource('any');
    setLevel('any');
    setHand('any');
    setStatus('any');
    setFavoritesOnly(false);
  }
  const filters = (
    <View style={[ui.stack, { paddingBottom: 12 }]}>
      <Heading
        title="Library" action={(
          <Button label="Import" icon={<FolderInput color={colors.bg} size={19} />} onPress={() => router.push('/import')} />
        )}
      />
      <Field label="Search" placeholder="Title or composer" autoCorrect={false} value={query} onChangeText={setQuery} />
      <View style={ui.wrap}>
        <Chip label="Favorites" selected={favoritesOnly} onPress={() => setFavoritesOnly(!favoritesOnly)} />
        <Chip label={showFilters ? 'Hide filters' : count ? `Filters (${count})` : 'Filters'}
          selected={showFilters} onPress={() => setShowFilters(!showFilters)} />
        {(favoritesOnly || !!query || count > 0) && <Button label="Clear" variant="ghost" onPress={clear} />}
      </View>
      {showFilters ? (
        <Card>
          <Choices label="Practice status" value={status} options={progress} onChange={setStatus} />
          <Choices label="Source" value={source} options={origins} onChange={setSource} />
          <Choices label="Difficulty" value={level} options={difficulty} onChange={setLevel} />
          <Choices label="Available hands" value={hand} options={parts} onChange={setHand} />
          <Caption>When hands are unmarked, pitches below C4 count as left hand and C4 or higher as right.</Caption>
          <Button label={`Show ${filtered.length} results`} variant="secondary" onPress={() => setShowFilters(false)} />
        </Card>
      ) : count > 0 && (
        <View style={ui.wrap}>
          {status !== 'any' && <Chip label={`${progress[status]} ×`} selected onPress={() => setStatus('any')} />}
          {source !== 'any' && <Chip label={`${origins[source]} ×`} selected onPress={() => setSource('any')} />}
          {level !== 'any' && <Chip label={`${difficulty[level]} ×`} selected onPress={() => setLevel('any')} />}
          {hand !== 'any' && <Chip label={`${parts[hand]} ×`} selected onPress={() => setHand('any')} />}
        </View>
      )}
      <Caption>{filtered.length} {filtered.length === 1 ? 'piece' : 'pieces'} · Saved on this device</Caption>
    </View>
  );
  return (
    <Page tab list wide={split}>
      <View style={[ui.grow, split && { flexDirection: 'row', gap: 24 }]}>
        {split && (
          <ScrollView style={[ui.grow, { maxWidth: 420 }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {filters}
          </ScrollView>
        )}
        <FlatList
          style={ui.grow} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: 32 }} data={filtered} keyExtractor={song => song.id}
          renderItem={({ item }) => <SongRow song={item} session={latest.get(item.id)} locked={locked.has(item.id)} />}
          ListHeaderComponent={split ? undefined : filters}
          ListEmptyComponent={(
            <Card>
              <AppText variant="heading">{songs.length ? 'No matching music' : 'No pieces yet'}</AppText>
              <Caption>{songs.length ? 'Try another title or remove some filters.' : 'Import your own music to get started.'}</Caption>
              {songs.length > 0 && <Button label="Clear all filters" variant="secondary" onPress={clear} />}
            </Card>
          )}
        />
      </View>
    </Page>
  );
}
