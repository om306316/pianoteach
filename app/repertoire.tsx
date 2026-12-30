import { router, useLocalSearchParams } from 'expo-router';
import { ExternalLink, FolderInput, Play } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Linking, View, useWindowDimensions } from 'react-native';

import { AppText, Button, CoverArt, PressTarget, Reveal, useTheme } from '@/design';
import {
  categoryLabel, findCatalogueSong, ladderState, licence, motifFor, rightsLabels, sourceLink, type CatalogueSong,
} from '@/repertoire';
import { useStudio } from '@/runtime';
import { Favorite, openSong, SongRow } from '@/screens/pieces';
import { ArrangementRow, byline, importFor, levelSpan, useLinkedImports, useOnDevice, useSongStatus } from '@/screens/repertoire';
import { back, Caption, Columns, Heading, Page, Section, SectionHeader, ui } from '@/screens/ui';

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

function Details({ song }: { song: CatalogueSong }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const sessions = useStudio(s => s.sessions);
  const ladder = useMemo(() => ladderState(song, sessions), [song, sessions]);
  const onDevice = useOnDevice();
  const imports = useLinkedImports().get(song.id) ?? [];
  const status = useSongStatus(song, imports.length);
  const playable = song.arrangements.length > 0;
  // Resume the earliest started rung that is not yet passed, otherwise start the next rung of the ladder.
  const target = ladder.open ?? ladder.next;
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
              {imports.map(own => <SongRow key={own.id} song={own} />)}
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
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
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
  return <Details key={song.id} song={song} />;
}
