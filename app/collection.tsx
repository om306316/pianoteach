import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { LibraryPiece } from '@/contracts';
import { AppText, Button, Chip, CoverArt, useTheme } from '@/design';
import { catalogue, findShelf, shelfSongs, type CatalogueSong, type ShelfSpec } from '@/repertoire';
import { usePath } from '@/screens/pieces';
import {
  ImportCard, importFor, playableNow, shelfCatalogue, SongCard, useFiledImports, useLinkedImports, useOnDevice,
} from '@/screens/repertoire';
import { back, Caption, Heading, Page, ui } from '@/screens/ui';

type Item = { own: LibraryPiece } | { song: CatalogueSong };

function Collection({ shelf }: { shelf: ShelfSpec }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const { latest } = usePath();
  const linked = useLinkedImports();
  const onDevice = useOnDevice();
  const titles = useMemo(() => shelfSongs(shelf), [shelf]);
  // The learner's own files filed here; always playable on this device and never counted twice.
  const own = useFiledImports(shelf.id);
  const all = useMemo(() => shelfCatalogue(titles, own, linked), [titles, own, linked]);
  const sections = useMemo(() => catalogue.bollywoodSections
    .filter(section => titles.some(song => song.bollywoodSections.includes(section.id))), [titles]);
  const [section, setSection] = useState<string | null>(null);
  const [playableOnly, setPlayableOnly] = useState(false);
  // On this device or the learner's linked import; an arrangement that still needs a download is not "now".
  const now = (song: (typeof all)[number]) => playableNow(song, onDevice, linked.get(song.id)?.length);
  const songs = (section ? titles : all).filter(song => (!section || song.bollywoodSections.includes(section)) && (!playableOnly || now(song)));
  const items: Item[] = [...section ? [] : own.map(song => ({ own: song })), ...songs.map(song => ({ song }))];
  const scored = all.filter(song => song.arrangements.length).length;
  const total = all.length + own.length;
  const playable = scored + own.length;
  const ready = all.filter(now).length + own.length;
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
            {total} {total === 1 ? 'song' : 'songs'} · {ready || playable ? `${ready} playable now` : 'Import to play'}
          </AppText>
        </View>
      </View>
      {own.length > 0 && (
        <Caption>
          Includes {own.length} of your files, kept private on this device.
        </Caption>
      )}
      {scored < all.length && (
        <Caption>
          Import your own arrangement to practise titles with no local score.
        </Caption>
      )}
      <View style={ui.wrap}>
        {(playableOnly || (ready > 0 && ready < total)) && (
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
        key={columns} numColumns={columns} data={items} keyExtractor={item => 'own' in item ? `own:${item.own.id}` : item.song.id}
        initialNumToRender={columns * 3} windowSize={7} style={ui.grow}
        columnWrapperStyle={columns > 1 ? { gap: 14 } : undefined}
        contentContainerStyle={{ gap: 18, paddingBottom: 32 }}
        ListHeaderComponent={header}
        renderItem={({ item }) => 'own' in item
          ? <ImportCard song={item.own} width={card} session={latest.get(item.own.id)} />
          : <SongCard song={item.song} width={card} imports={linked.get(item.song.id)} latest={latest} />}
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
