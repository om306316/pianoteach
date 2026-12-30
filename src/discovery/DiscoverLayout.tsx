import { ArrowUpLeft, Clock3, Search, X } from 'lucide-react-native';
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { TextInput } from 'react-native-paper';
import { AppText, Button, Card, Chip, CoverArt, PressTarget, useTheme } from '../design';
import { availabilityLabels, collections, filterCatalogue, findArrangement, findShelf, type AvailabilityFilter } from '../repertoire';
import { useStudio } from '../runtime';
import { CatalogueRow, localVersion, openShelf, useLinkedImports, useOnDevice } from '../screens/repertoire';
import { Caption, Choices, Columns, ErrorNotice, Field, Heading, Page, SectionHeader, ui, useSplit } from '../screens/ui';

const examples = [
  'Orange — Your Lie in April', "Harry Potter — Hedwig's Theme", 'River Flows in You',
  'Merry-Go-Round of Life', 'Canon in D',
];
const genres = {
  anime: 'Anime', classical: 'Classical', romantic: 'Romantic Piano', pop: 'Modern Pop',
  bollywood: 'Bollywood', cinematic: 'Cinematic', games: 'Video Game Music',
};

export function CatalogueMatches({ term }: { term: string }) {
  const linked = useLinkedImports();
  const onDevice = useOnDevice();
  const search = useDeferredValue(term.trim());
  const [limit, setLimit] = useState(0);
  const [availability, setAvailability] = useState<AvailabilityFilter | 'any'>('any');
  const songs = useMemo(() => filterCatalogue({
    text: search, availability: availability === 'any' ? undefined : availability,
  }, {
    onDevice: id => onDevice(findArrangement(id)!.arrangement),
    imports: id => linked.get(id)?.map(localVersion) ?? [],
  }), [availability, linked, onDevice, search]);
  if (!songs.length && availability === 'any') return null;
  return (
    <View style={ui.group}>
      <Button variant="secondary" label={limit ? 'Hide catalogue' : `KeyFlow catalogue (${songs.length})`}
        onPress={() => { setLimit(limit ? 0 : 8); setAvailability('any'); }} />
      {limit > 0 && <Choices label="Catalogue availability" options={{ any: 'Any availability', ...availabilityLabels }}
        value={availability} onChange={setAvailability} />}
      {!songs.length && <Caption>No catalogue matches for this filter.</Caption>}
      {songs.slice(0, limit).map(song => <CatalogueRow key={song.id} song={song} imports={linked.get(song.id)} />)}
      {limit > 0 && limit < songs.length && <Button variant="ghost" label="More catalogue songs" onPress={() => setLimit(limit + 16)} />}
    </View>
  );
}

export function Suggestions({ change, clearHistory, disabled }: {
  change: (term: string) => void; clearHistory: () => void; disabled: boolean;
}) {
  const { colors } = useTheme();
  const history = useStudio(s => s.recentSearches);
  return (
    <>
      {!!history?.length && (
        <View style={ui.group}>
          <SectionHeader title="Recent searches" action={<Button label="Clear history" variant="ghost" disabled={disabled}
            onPress={clearHistory} />} />
          <View style={ui.wrap}>
            {history.map(query => <Chip key={query} label={query} accessibilityLabel={`Recent search: ${query}`}
              icon={<Clock3 color={colors.primarySoft} size={16} />} disabled={disabled} onPress={() => change(query)} />)}
          </View>
        </View>
      )}
      <Columns tab first={(
        <View style={ui.label}>
          <SectionHeader title="Popular Searches" />
          {examples.map((query, index) => (
            <PressTarget key={query} accessibilityLabel={`Try ${query}`} style={ui.row} disabled={disabled} onPress={() => change(query)}>
              <AppText variant="meta" color={colors.violetText}>0{index + 1}</AppText>
              <AppText style={ui.grow} variant="label">{query}</AppText>
              <ArrowUpLeft color={colors.muted} size={18} />
            </PressTarget>
          ))}
        </View>
      )} second={(
        <View style={ui.group}>
          <SectionHeader title="Explore Genres" />
          <View style={ui.wrap}>
            {Object.entries(genres).map(([id, title]) => (
              <PressTarget key={id} accessibilityLabel={title} onPress={() => openShelf(id)}
                style={[ui.cell, ui.row, { flexBasis: 162, padding: 8, borderRadius: 16, backgroundColor: colors.surface }]}>
                <CoverArt seed={id} motif={findShelf(id)!.motif} size={42} />
                <AppText style={ui.grow} variant="label">{title}</AppText>
              </PressTarget>
            ))}
          </View>
          <View style={ui.wrap}>
            {collections.map(shelf => <Button key={shelf.id} label={shelf.title} variant="ghost" onPress={() => openShelf(shelf.id)} />)}
          </View>
        </View>
      )} />
    </>
  );
}

export function DiscoverLayout({ term, change, submit, cancel, disabled, error, children }: {
  term: string; change: (value: string) => void; submit: () => void; cancel?: () => void;
  disabled: boolean; error: string | null; children: ReactNode;
}) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const split = useSplit(true);
  const wrap = width / fontScale < 480;
  const input = (
    <Field label="Song, show or composer" hideLabel placeholder="Search songs, anime, movies or artists..."
      value={term} onChangeText={change} maxLength={150} editable={!disabled && !cancel}
      multiline={wrap} submitBehavior="submit" autoCorrect={false}
      style={{ fontSize: split ? 20 : 16, height: wrap ? 24 + 44 * fontScale : 64 }}
      right={term && !disabled && !cancel ? <TextInput.Icon icon={() => <X color={colors.secondary} size={20} />}
        accessibilityLabel="Clear search" onPress={() => change('')} /> : undefined}
      returnKeyType="search" onSubmitEditing={submit} leading={<Search color={colors.primarySoft} size={22} />} />
  );
  return (
    <Page tab wide={split}>
      <Heading title="Discover" />
      <Card tone="hero" style={{ gap: 10, padding: 14 }}>
        <View style={split ? ui.row : ui.group}>
          <View style={split && ui.grow}>{input}</View>
          {cancel ? <Button label="Cancel search" onPress={cancel} variant="secondary" />
            : <Button label="Search online" disabled={!term.trim() || disabled} onPress={submit} />}
        </View>
        <Caption>Search sends your query to public services. Files are checked only when you choose one.</Caption>
        <ErrorNotice error={error} />
      </Card>
      {children}
    </Page>
  );
}
