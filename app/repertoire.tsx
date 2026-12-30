import { router, useLocalSearchParams } from 'expo-router';
import { AudioLines, ExternalLink, FolderInput, Play } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Linking, View, useWindowDimensions } from 'react-native';

import type { LibraryPiece } from '@/contracts';
import { AppText, Button, Chip, CoverArt, PressTarget, Reveal, useTheme } from '@/design';
import { libraryHands, primaryLabel } from '@/import/privateMidi';
import {
  categoryLabel, eligibleProvenance, findCatalogueSong, handOptions, ladderState, levelAndHands, licence, motifFor, rightsLabels, sourceLink,
  type CatalogueArrangement, type CatalogueSong,
} from '@/repertoire';
import { useStudio } from '@/runtime';
import { AcademyLinks } from '@/screens/AcademySongs';
import { Favorite, openSong, practice, SongRow, usePath } from '@/screens/pieces';
import { bpm, timeLabel } from '@/screens/model';
import { ArrangementRow, byline, importFor, levelSpan, localVersion, useLibrarySong, useLinkedImports, useOnDevice, useSongStatus } from '@/screens/repertoire';
import { back, Caption, Choices, Columns, ErrorNotice, Heading, Page, Section, SectionHeader, ui } from '@/screens/ui';
import { ScoreView } from '@/visuals';

const copyrightNotes: Record<string, string> = {
  copyrighted: 'This song is under copyright, so KeyFlow does not include an arrangement of it.',
  public_domain_composition: 'The composition is in the public domain, but KeyFlow has not yet verified a piano edition it may include.',
  unverified: 'The rights for this song have not been verified, so KeyFlow does not include an arrangement of it.',
};

function Link({ label, url }: { label: string; url?: string }) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);
  if (!url) return <Caption>{label}</Caption>;
  const open = () => {
    setFailed(false);
    Linking.openURL(url).catch(() => setFailed(true));
  };
  return (
    <View style={ui.label}>
      <PressTarget accessibilityRole="link" accessibilityLabel={label} accessibilityHint="Opens in your browser"
        onPress={open} style={[ui.row, { minHeight: 32, alignSelf: 'flex-start' }]}>
        <AppText variant="caption" color={colors.primarySoft} style={{ flexShrink: 1 }}>{label}</AppText>
        <ExternalLink size={13} color={colors.primarySoft} />
      </PressTarget>
      {failed && (
        <AppText variant="caption" color={colors.coral} selectable>Could not open a browser. The address is {url}</AppText>
      )}
    </View>
  );
}

function Edition({ editions, imports, initial }: {
  editions: CatalogueArrangement[]; imports: LibraryPiece[]; initial?: string;
}) {
  const { colors } = useTheme();
  const mic = useStudio(s => s.preferences.source === 'microphone');
  const [choice, setChoice] = useState<string>();
  const [part, setPart] = useState<'both' | 'left' | 'right'>('both');
  const [previewId, setPreviewId] = useState<string>();
  const versions = [
    ...editions.map(item => ({
      id: item.id, title: item.title, detail: levelAndHands(item), duration: item.durationMs, tempo: item.tempo,
      separate: handOptions(item).includes('left'),
    })),
    ...imports.map(item => ({
      id: item.id, title: `My import: ${item.title}`, duration: localVersion(item).durationMs, tempo: item.tempo,
      separate: libraryHands(item) === 'both_hands',
      detail: [primaryLabel(item), levelAndHands({ level: eligibleProvenance(item)?.level, handMode: libraryHands(item) })]
        .filter(Boolean).join(' · '),
    })),
  ];
  const selected = versions.find(item => item.id === (choice ?? initial)) ?? versions[0];
  // Keep browsing cheap. Only load an actual score for an explicit preview (or on entering practice).
  const preview = !!previewId && previewId === selected?.id;
  const { song, loading, error } = useLibrarySong(preview ? previewId : undefined);
  if (!selected) return null;
  const tracks = song && (song.metadata.midi?.trackCount ?? song.tracks.length);
  const hand = selected.separate && part !== 'both' ? part : undefined;
  const setup = () => openSong(selected.id, hand);
  const start = (mode: 'demo' | 'wait') => practice(selected.id, hand ? { mode, hand } : { mode });
  return (
    <Section>
      <SectionHeader title="On this device" subtitle={versions.length > 1 ? 'Choose a version to play, learn or preview.' : undefined} />
      {versions.length > 1 ? (
        <View style={ui.wrap}>
          {versions.map(item => <Chip key={item.id} label={item.title} accessibilityLabel={`Choose ${item.title}`}
            selected={selected.id === item.id} onPress={() => { setChoice(item.id); setPart('both'); }} />)}
        </View>
      ) : <AppText variant="heading">{selected.title}</AppText>}
      <Caption color={colors.violetText}>{selected.detail}</Caption>
      <Caption>{timeLabel(selected.duration)} · {bpm(selected.tempo)} BPM{tracks && ` · ${tracks} ${tracks === 1 ? 'track' : 'tracks'}`}</Caption>
      <Button label={preview ? 'Hide score' : 'Preview score'} variant="ghost" onPress={() => setPreviewId(preview ? undefined : selected.id)} />
      {loading && <Caption>Opening the score…</Caption>}
      <ErrorNotice error={error} />
      {preview && song && (
        <>
          <ScoreView song={song} />
          <Caption>{song.sourceType === 'midi' ? 'Estimated from MIDI, not the published sheet music.'
            : song.sourceType === 'musicxml' ? 'Notation from this MusicXML edition.' : 'Based on your saved notes.'}</Caption>
        </>
      )}
      {!error && !loading && (
        <>
          {selected.separate && <Choices label="Play or learn" value={part}
            options={{ both: 'Both hands', right: 'Right', left: 'Left' }} onChange={setPart} />}
          <View style={ui.wrap}>
            <Button label="Play Song" variant="secondary" style={ui.cell} icon={<AudioLines size={18} color={colors.text} />}
              accessibilityHint="Hear an ungraded demo" onPress={() => start('demo')} />
            <Button label="Learn Song" style={ui.cell} accessibilityHint={mic ? 'Choose a microphone-safe part' : 'Start Wait for Me'}
              onPress={() => mic ? setup() : start('wait')} />
          </View>
          <Caption>Play is an ungraded demo. Learn starts Wait for Me{mic ? ' after you choose a part' : ''}.</Caption>
          <Button label="Set up practice" variant="ghost" onPress={setup} />
          <Caption>Choose hands, tracks, bars and tempo for this version. These settings are not separate arrangements.</Caption>
          <AcademyLinks key={selected.id} id={selected.id} />
        </>
      )}
    </Section>
  );
}

function Details({ song, edition }: { song: CatalogueSong; edition?: string }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const sessions = useStudio(s => s.sessions);
  const ladder = useMemo(() => ladderState(song, sessions), [song, sessions]);
  const onDevice = useOnDevice();
  const imports = useLinkedImports().get(song.id) ?? [];
  const { latest } = usePath();
  const status = useSongStatus(song, imports.length);
  const playable = song.arrangements.length > 0;
  // Resume the earliest started rung that is not yet passed, otherwise start the next rung of the ladder.
  const target = ladder.open ?? ladder.next;
  const editions = song.arrangements.filter(onDevice);
  const currentImport = imports.filter(item => latest.has(item.id) && !latest.get(item.id)?.completed)
    .sort((a, b) => latest.get(b.id)!.updatedAt - latest.get(a.id)!.updatedAt)[0];
  const preferImport = currentImport && (!target || !onDevice(target) ||
    [...ladder.latest.values()].every(run => run.updatedAt <= latest.get(currentImport.id)!.updatedAt));
  const resume = !!ladder.open && !ladder.latest.get(ladder.open.id)?.completed;
  const by = byline(song);
  const art = Math.min(220, Math.max(140, width * 0.34));
  const eyebrow = [categoryLabel(song.category), song.era, song.year].filter(Boolean).join(' · ');
  return (
    <Page wide>
      <Heading title="Song" onBack={back} action={<Favorite song={song} />} />
      <Columns first={(
        <>
          <Reveal style={[ui.wrap, { gap: 20 }]}>
            <View style={{ borderRadius: art * 0.22, boxShadow: '0 16px 32px #03041966' }}>
              <CoverArt motif={motifFor(song)} seed={song.id} size={art} variant="hero" />
            </View>
            <View style={[ui.cell, ui.group, { flexBasis: 220 }]}>
              <AppText variant="meta" color={colors.violetText}>{eyebrow.toUpperCase()}</AppText>
              <AppText variant="display" accessibilityRole="header">{song.title}</AppText>
              {!!by && <AppText color={colors.secondary}>{by}</AppText>}
              <AppText variant="label" color={status.tone === 'play' || imports.length ? colors.cyan : colors.amber}>
                {playable
                  ? `${status.label} · ${levelSpan(song)}`
                  : imports.length ? 'Playable from your imports' : 'Import an arrangement to play'}
              </AppText>
            </View>
          </Reveal>
          <Edition editions={editions} imports={imports} initial={edition ?? (preferImport ? currentImport.id : target?.id)} />
          {target && onDevice(target) && (
            <View style={ui.wrap}>
              <Button label={resume ? `Continue ${target.title}` : ladder.open ? `Practise ${target.title} again` : `Start ${target.title}`}
                style={ui.cell} icon={<Play size={18} color={colors.bg} fill={colors.bg} />}
                onPress={() => openSong(target.id)} />
            </View>
          )}
          {playable && (
            <View style={ui.stack}>
              <SectionHeader title="Learning path" subtitle={song.arrangements.length > 1
                ? 'Choose an arrangement below. Each step keeps its own progress.'
                : 'The arrangement KeyFlow can include for this song.'} />
              {song.arrangements.map((arrangement, i) => (
                <ArrangementRow key={arrangement.id} arrangement={arrangement} session={ladder.latest.get(arrangement.id)}
                  passedRun={ladder.passed.has(arrangement.id)} step={i + 1} />
              ))}
            </View>
          )}
          {!playable && (
            <Section>
              <AppText variant="title">No KeyFlow arrangement yet</AppText>
              <Caption>{copyrightNotes[song.copyright.status] ?? copyrightNotes.unverified}</Caption>
              {!!song.copyright.note && <Caption color={colors.muted}>{song.copyright.note}</Caption>}
              <Caption>
                If you own, bought or have permission to use a MIDI or MusicXML arrangement, import it for your own
                practice. KeyFlow saves your arrangement locally, not in the shared catalogue.
              </Caption>
            </Section>
          )}
        </>
      )} second={(
        <>
          {imports.length > 0 && (
            <View style={ui.group}>
              <SectionHeader title="Your arrangements" subtitle="Imported by you for personal practice. Kept on this device." />
              {imports.map(own => <SongRow key={own.id} song={own} session={latest.get(own.id)} />)}
            </View>
          )}
          <View style={ui.group}>
            <Button label={imports.length || playable ? 'Import another arrangement' : 'Import your arrangement'}
              variant={playable || imports.length ? 'secondary' : 'primary'}
              icon={<FolderInput size={18} color={playable || imports.length ? colors.text : colors.bg} />}
              onPress={() => importFor(song.id)} />
            <Caption>
              MIDI and MusicXML files are read on this device. For PDF sheet music, either pair MusicXML pages you exported
              from Audiveris on a computer, which stays offline, or choose to send pages to a recognition host you set up.
              Either way you review every page before saving.
            </Caption>
          </View>
          {playable && (
            <Section>
              <AppText variant="title">Credits and licences</AppText>
              {song.arrangements.map(arrangement => {
                const { name, url } = licence(arrangement);
                const source = sourceLink(arrangement);
                return (
                  <View key={arrangement.id} style={ui.label}>
                    <AppText variant="label">{arrangement.title}</AppText>
                    <Caption>{arrangement.attribution}</Caption>
                    <Caption color={colors.muted}>{rightsLabels[arrangement.rightsStatus] ?? arrangement.rightsStatus}</Caption>
                    <Link label={name} url={url} />
                    {source && <Link label={source.label} url={source.url} />}
                  </View>
                );
              })}
              {!!song.copyright.note && <Caption color={colors.muted}>{song.copyright.note}</Caption>}
            </Section>
          )}
        </>
      )} />
    </Page>
  );
}

export default function RepertoireSong() {
  const { id, edition } = useLocalSearchParams<{ id?: string | string[]; edition?: string | string[] }>();
  const song = findCatalogueSong(typeof id === 'string' ? id : undefined);
  if (!song) {
    return (
      <Page>
        <Heading title="Song not found" onBack={back} />
        <Caption>This song is not in the KeyFlow catalogue, or the link is incomplete.</Caption>
        <Button label="Open library" onPress={() => router.dismissTo('/library')} />
      </Page>
    );
  }
  return <Details key={song.id} song={song} edition={typeof edition === 'string' ? edition : undefined} />;
}
