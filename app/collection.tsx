import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Button, Chip, CoverArt, useTheme } from '@/design';
import { catalogue, findShelf, shelfSongs, type ShelfSpec } from '@/repertoire';
import { usePath } from '@/screens/pieces';
import { importFor, playableNow, SongCard, useLinkedImports, useOnDevice } from '@/screens/repertoire';
import { back, Caption, Heading, Page, ui } from '@/screens/ui';

function Collection({ shelf }: { shelf: ShelfSpec }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const { latest } = usePath();
  const linked = useLinkedImports();
  const onDevice = useOnDevice();
  const all = useMemo(() => shelfSongs(shelf), [shelf]);
  const sections = useMemo(() => catalogue.bollywoodSections
    .filter(section => all.some(song => song.bollywoodSections.includes(section.id))), [all]);
  const [section, setSection] = useState<string | null>(null);
  const [playableOnly, setPlayableOnly] = useState(false);
  // On this device or the learner's linked import; an arrangement that still needs a download is not "now".
  const now = (song: (typeof all)[number]) => playableNow(song, onDevice, linked.get(song.id)?.length);
  const songs = all.filter(song => (!section || song.bollywoodSections.includes(section)) && (!playableOnly || now(song)));
  const playable = all.filter(song => song.arrangements.length).length;
  const ready = all.filter(now).length;
  const available = Math.max(1, Math.min(width - left - right - (width >= 600 ? 48 : 40), 1200));
  const columns = Math.max(1, Math.min(6, Math.floor((available + 14) / (150 * Math.max(1, fontScale) + 14))));
  const card = Math.floor((available - (columns - 1) * 14) / columns);
  const header = (
    <View style={[ui.stack, { paddingBottom: 12 }]}>
      <Heading title={shelf.title} onBack={back} />
      <View style={[ui.row, { gap: 16 }]}>
        <CoverArt motif={shelf.motif} seed={shelf.id} size={96} />
        <View style={[ui.grow, ui.label]}>
          <AppText color={colors.secondary}>{shelf.subtitle}</AppText>
          <AppText variant="label" color={ready ? colors.cyan : colors.amber}>
            {all.length} {all.length === 1 ? 'song' : 'songs'} · {ready || playable ? `${ready} playable now` : 'Import to play'}
          </AppText>
        </View>
      </View>
      {playable < all.length && (
        <Caption>
          Import your own arrangement to practise titles with no local score.
        </Caption>
      )}
      <View style={ui.wrap}>
        {(playableOnly || (ready > 0 && ready < all.length)) && (
          <Chip label="Playable now" selected={playableOnly} onPress={() => setPlayableOnly(!playableOnly)} />
        )}
        {sections.map(item => (
          <Chip key={item.id} label={item.label} selected={section === item.id}
            onPress={() => setSection(section === item.id ? null : item.id)} />
        ))}
      </View>
    </View>
  );
  return (
    <Page list wide>
      <FlatList
        key={columns} numColumns={columns} data={songs} keyExtractor={song => song.id}
        initialNumToRender={columns * 3} windowSize={7} style={ui.grow}
        columnWrapperStyle={columns > 1 ? { gap: 14 } : undefined}
        contentContainerStyle={{ gap: 18, paddingBottom: 32 }}
        ListHeaderComponent={header}
        renderItem={({ item }) => <SongCard song={item} width={card} imports={linked.get(item.id)} latest={latest} />}
        ListEmptyComponent={(
          <View style={[ui.stack, { alignItems: 'center', paddingVertical: 24 }]}>
            <AppText variant="title">Nothing here yet</AppText>
            <Caption>New arrangements arrive with catalogue updates. You can import your own arrangement now.</Caption>
            <Button label="Import an arrangement" variant="secondary" onPress={() => importFor()} />
          </View>
        )}
      />
    </Page>
  );
}

export default function CollectionScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const shelf = findShelf(typeof id === 'string' ? id : undefined);
  if (!shelf) {
    return (
      <Page>
        <Heading title="Collection not found" onBack={back} />
        <Caption>This collection is not available, or the link is incomplete.</Caption>
        <Button label="Open library" onPress={() => router.dismissTo('/library')} />
      </Page>
    );
  }
  return <Collection key={shelf.id} shelf={shelf} />;
}
