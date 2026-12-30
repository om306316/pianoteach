import { router } from 'expo-router';
import { AudioLines, ChevronRight, CirclePlay, Flame, FolderInput, Piano, Play, Timer, type LucideIcon } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { academyWorld } from '@/academy/content';
import { pendingTask } from '@/academy/progress';
import { type LibraryPiece, type PracticeSession } from '@/contracts';
import { AppText, BrandMark, Button, Card, Phraseprint, PressTarget, ProgressRing, Reveal, useTheme } from '@/design';
import { measureGrid, tempoMap } from '@/engine/timeline';
import { findArrangement, homeShelves, newlyAdded, shelfSongs } from '@/repertoire';
import { studio, useDevice, useStudio } from '@/runtime';
import { openLesson, useCourse } from '@/screens/academy';
import { levels, measureLabel, timeLabel } from '@/screens/model';
import { DeviceLink, openSong, practice, SongRow, sourceLabel, usePath } from '@/screens/pieces';
import {
  filedHere, importFor, openShelf, RecommendationShelf, Shelf, useContinueLearning, useImports, useLibraryPieces, useOnDevice, useRecommendations,
} from '@/screens/repertoire';
import { Caption, ErrorNotice, Meter, Page, SectionHeader, ui, useAction, useActivity, useRail, useSplit } from '@/screens/ui';

const rails = homeShelves.map(shelf => ({ ...shelf, songs: shelfSongs(shelf) }));
const fresh = newlyAdded();

function Academy() {
  const { colors } = useTheme();
  const path = useCourse();
  const lesson = path.current;
  if (!lesson) return <Button label="Review Academy" variant="secondary" onPress={() => router.navigate('/learn')} />;
  const world = academyWorld(lesson.world)!;
  const action = path.recent ? 'Continue Academy' : 'Start Academy';
  return (
    <PressTarget accessibilityLabel={`${action}: ${lesson.title}`} accessibilityHint={lesson.description}
      onPress={() => openLesson(lesson.id, pendingTask(lesson, path))}
      style={[ui.row, { padding: 16, borderRadius: 18, backgroundColor: colors.selection }]}>
      <View style={[ui.grow, ui.label]}>
        <AppText variant="meta" color={colors.cyan}>{action} · World {world.order} · {world.title}</AppText>
        <AppText variant="heading">{lesson.title}</AppText>
        <Caption>{lesson.estimatedMinutes} min · {path.stars} lesson stars · {path.earned.xp} XP</Caption>
      </View>
      <ChevronRight size={20} color={colors.primarySoft} />
    </PressTarget>
  );
}

function Repertoire() {
  const { colors } = useTheme();
  const { latest } = usePath();
  const continuing = useContinueLearning();
  const recommendations = useRecommendations(6);
  const imports = useImports();
  const [showAll, setShowAll] = useState(false);
  const mine = useMemo(() => [...imports].sort((a, b) =>
    (latest.get(b.id)?.updatedAt ?? 0) - (latest.get(a.id)?.updatedAt ?? 0)), [imports, latest]);
  const filed = useMemo(() => new Map(rails.map(rail => [rail.id, imports.filter(song => filedHere(song, rail.link))])), [imports]);
  return (
    <View style={ui.sections}>
      {continuing.songs.length ? (
        <Shelf title="Continue Learning" subtitle="Return to your music or try the next arrangement"
          songs={continuing.songs} reasons={continuing.reasons} />
      ) : (
        <SectionHeader title="Continue Learning" subtitle="Practise a catalogue song to see your next step here." />
      )}
      <RecommendationShelf items={recommendations} />
      {rails.map(rail => (
        <Shelf key={rail.id} testID={`home-shelf-${rail.id}`} title={rail.title} subtitle={rail.subtitle} songs={rail.songs} own={filed.get(rail.id)}
          onSeeAll={() => openShelf(rail.link)} />
      ))}
      <Shelf title="Recently Added" subtitle={`Catalogue update ${fresh.version} · ${fresh.date}`} songs={fresh.songs}
        onSeeAll={() => openShelf('recently-added')} />
      <View style={ui.group}>
        <SectionHeader title="My Imported Songs" subtitle="Arrangements you brought for personal practice. They stay on this device." />
        {(showAll ? mine : mine.slice(0, 4)).map(song => <SongRow key={song.id} song={song} session={latest.get(song.id)} />)}
        {!mine.length && <Caption>Bring a MIDI, MusicXML or PDF arrangement for private practice.</Caption>}
        <View style={ui.wrap}>
          <Button label={mine.length ? 'Import another song' : 'Import a song'} variant="secondary"
            icon={<FolderInput size={18} color={colors.text} />} onPress={() => importFor()} />
          {mine.length > 4 && <Button label={showAll ? 'Show fewer imports' : 'See all imports'} variant="ghost"
            onPress={() => mine.length > 40 ? router.push({ pathname: '/library', params: { source: 'imported' } }) : setShowAll(!showAll)} />}
        </View>
      </View>
    </View>
  );
}

function Today({ elapsed, streak }: { elapsed: number; streak: number }) {
  const { colors } = useTheme();
  const goal = useStudio(s => s.preferences.dailyMinutes);
  const progress = elapsed / (goal * 60_000);
  return (
    <View style={[ui.wrap, styles.between]}>
      <View style={[ui.row, styles.summary]}>
        {elapsed > 0 ? (
          <ProgressRing label="Daily practice goal" value={progress} size={44} stroke={4} color={progress >= 1 ? colors.success : colors.cyan}>
            <Timer size={18} color={progress >= 1 ? colors.success : colors.cyan} />
          </ProgressRing>
        ) : <Timer size={22} color={colors.cyan} />}
        <View style={[ui.label, styles.shrink]}>
          <Caption>{!elapsed ? 'Daily practice goal' : progress >= 1 ? 'Goal reached' : 'Practice today'}</Caption>
          <AppText variant="heading" style={ui.numbers}>
            {elapsed > 0 && `${timeLabel(elapsed)} / `}{goal} min
          </AppText>
        </View>
      </View>
      {streak ? (
        <View style={[ui.row, styles.shrink]}>
          <Flame color={colors.amber} size={20} />
          <View style={[ui.label, styles.shrink]}>
            <Caption>Streak</Caption>
            <AppText variant="heading" style={ui.numbers}>{streak} {streak === 1 ? 'day' : 'days'}</AppText>
          </View>
        </View>
      ) : (
        <View style={[ui.row, styles.shrink]}>
          <Flame size={22} color={colors.amber} />
          <View style={[ui.label, styles.shrink]}>
            <Caption>Streak</Caption>
            <AppText variant="label">Play to start</AppText>
          </View>
        </View>
      )}
    </View>
  );
}

function NextPiece({ song, checkpoint, first }: { song: LibraryPiece; checkpoint?: PracticeSession; first: boolean }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { run, busy, error } = useAction();
  const connected = useDevice(s => !!s.status.connected);
  const source = useStudio(s => s.preferences.source);
  const spacious = width >= 600 && fontScale < 1.3;
  const section = useMemo(() => {
    if ('sha256' in song) return `Measure ${checkpoint?.measure ?? 1} · ${timeLabel(song.durationMs)} full piece`;
    const bars = measureGrid(song);
    const map = tempoMap(song, checkpoint?.selection?.tempo);
    const from = checkpoint?.measure ?? 1;
    const end = checkpoint?.selection?.toMeasure ?? bars.length - 1;
    const ms = map.millisecondsAt(bars[end]) - map.millisecondsAt(bars[from - 1]);
    const bar = measureLabel(song, from);
    const measures = from === end ? `Measure ${bar}` : `Measures ${bar}–${measureLabel(song, end)}`;
    return ms > 0 ? `${measures} · ${timeLabel(ms)} at tempo` : measures;
  }, [song, checkpoint]);
  return (
    <Card tone="hero" style={{ padding: 0, gap: 0 }}>
      <Phraseprint song={'sha256' in song ? undefined : song} variant="hero" />
      <View style={[ui.stack, { padding: spacious ? 24 : 16, paddingTop: 8 }]}>
        <View style={ui.group}>
          <View style={[ui.wrap, styles.between]}>
            <AppText variant="meta" color={colors.cyan}>
              {checkpoint ? 'Pick up where you left off' : first ? 'Your first phrase' : 'Up next'}
            </AppText>
            <Caption>{section}</Caption>
          </View>
          <AppText variant={spacious ? 'hero' : 'display'} accessibilityRole="header">{song.title}</AppText>
          <AppText color={colors.secondary}>{song.metadata.objective ?? song.composer ?? sourceLabel(song)}</AppText>
        </View>
        {checkpoint && (
          <View style={ui.row}>
            <View style={ui.grow}><Meter label="Phrase progress" value={checkpoint.progress} /></View>
            <AppText variant="meta" color={colors.primarySoft} style={ui.numbers}>{Math.round(checkpoint.progress * 100)}%</AppText>
          </View>
        )}
        <Button
          label={checkpoint ? 'Continue' : first ? 'Start first lesson' : 'Start lesson'}
          style={spacious && styles.widePlay}
          icon={<Play color={colors.bg} size={19} fill={colors.bg} />}
          onPress={() => practice(song.id, checkpoint ? { resume: '1' } : { mode: 'wait' })}
        />
        {source === 'midi' && !connected && (
          <View style={ui.group}>
            <Caption color={colors.amber}>No MIDI keyboard connected.</Caption>
            <View style={ui.wrap}>
              <Button label="Connect keyboard" variant="secondary" style={{ backgroundColor: colors.elevated }}
                onPress={() => router.push('/devices')} />
              <Button label="Use Touch" variant="ghost" busy={busy}
                onPress={() => run(() => studio.preferences({ source: 'touch' }))} />
            </View>
            <ErrorNotice error={error} />
          </View>
        )}
      </View>
    </Card>
  );
}

function Shortcut({ label, name, icon: Icon, ink, inline, onPress }: {
  label: string; name: string; icon: LucideIcon; ink: string; inline: boolean; onPress: () => void;
}) {
  return (
    <PressTarget accessibilityLabel={name} onPress={onPress}
      style={[ui.group, styles.shortcut, inline && styles.inlineShortcut]}>
      <View style={[ui.icon, { backgroundColor: `${ink}1E` }]}>
        <Icon size={23} strokeWidth={1.85} color={ink} />
      </View>
      <AppText variant={inline ? 'label' : 'caption'} style={styles.shrink}>{label}</AppText>
    </PressTarget>
  );
}

export default function Home() {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const rail = useRail();
  const split = useSplit(true);
  const inline = split || width < 320 * fontScale;
  const songs = useLibraryPieces();
  const recommended = useStudio(s => s.recommended);
  const prefs = useStudio(s => s.preferences);
  const { latest } = usePath();
  const stats = useActivity();
  const onDevice = useOnDevice();
  const recent = songs.filter(song => {
    const found = findArrangement(song.id);
    return latest.has(song.id) && song.metadata.recognition !== 'review' && (!found || onDevice(found.arrangement));
  })
    .sort((a, b) => latest.get(b.id)!.updatedAt - latest.get(a.id)!.updatedAt);
  const unfinished = recent.find(song => !latest.get(song.id)?.completed);
  const current = unfinished ?? recommended;
  const level = levels[recommended?.metadata.difficulty ?? prefs.experience];
  const different = current?.id !== recommended?.id;
  const tip = recommended?.metadata.explanation?.match(/^.*?[.!?](?:\s|$)/)?.[0].trim();
  const cue = different ? recommended?.title : tip ?? recommended?.metadata.objective;
  const suggestion = recommended && (
    <PressTarget accessibilityLabel="Explore lesson" accessibilityHint={cue} onPress={() => openSong(recommended.id)}
      style={[ui.group, { borderLeftWidth: 3, borderLeftColor: colors.indigo, paddingLeft: 14 }]}>
      <View style={[ui.wrap, styles.between]}>
        <AppText variant="meta" color={colors.violetText}>{different ? 'RECOMMENDED LESSON' : 'PLAYING TIP'}</AppText>
        <View style={ui.row}>
          <Caption>Explore lesson</Caption>
          <ChevronRight color={colors.violetText} size={16} />
        </View>
      </View>
      <AppText variant="heading">{cue}</AppText>
    </PressTarget>
  );
  return (
    <Page tab wide={split}>
      <View style={ui.wrap}>
        <View style={[ui.row, ui.cell, { flexBasis: 152 * fontScale }]}>
          {!rail && <BrandMark size={38} />}
          <View style={ui.grow}>
            <AppText variant="title">KeyFlow</AppText>
            <Caption>{level} · {prefs.goal}</Caption>
          </View>
        </View>
        <DeviceLink />
      </View>
      <View style={[ui.sections, split && styles.split]}>
        <Reveal style={[ui.stack, split && styles.feature]}>
          {current && <NextPiece song={current} checkpoint={unfinished && latest.get(unfinished.id)} first={!recent.length} />}
          <Academy />
          <Today elapsed={stats.todayMs} streak={stats.streak} />
        </Reveal>
        <Reveal delay={70} style={[ui.sections, split && styles.aside]}>
          <View style={ui.stack}>
            <SectionHeader title="Quick practice" />
            {different && suggestion}
            <View style={ui.wrap}>
              {recommended && (
                <>
                  <Shortcut inline={inline} label="Practice" name="Wait for Me" icon={CirclePlay} ink={colors.primary}
                    onPress={() => practice(recommended.id, { mode: 'wait' })} />
                  <Shortcut inline={inline} label="Listen" name="Hear demo" icon={AudioLines} ink={colors.cyan}
                    onPress={() => practice(recommended.id, { mode: 'demo' })} />
                </>
              )}
              <Shortcut inline={inline} label="Import" name="Import your music" icon={FolderInput} ink={colors.amber} onPress={() => router.push('/import')} />
              <Shortcut inline={inline} label="Connect" name="Choose instrument" icon={Piano} ink={colors.blue} onPress={() => router.push('/devices')} />
            </View>
          </View>
          {!different && suggestion}
          {!!recent.length && (
            <View style={ui.group}>
              <SectionHeader title="Recently played" />
              {recent.slice(0, 3).map(song => <SongRow key={song.id} song={song} session={latest.get(song.id)} />)}
            </View>
          )}
          {stats.total.attempts ? (
            <Button label="See progress" variant="ghost" onPress={() => router.navigate('/progress')} />
          ) : (
            <Button label="Browse learning path" variant="ghost" onPress={() => router.navigate('/learn')} />
          )}
        </Reveal>
      </View>
      <Reveal delay={120}>
        <Repertoire />
      </Reveal>
    </Page>
  );
}

const styles = StyleSheet.create({
  between: { justifyContent: 'space-between' },
  shrink: { flexShrink: 1 },
  summary: { flexShrink: 1, gap: 12 },
  split: { flexDirection: 'row', gap: 32 },
  feature: { flex: 3, minWidth: 0 },
  aside: { flex: 2, minWidth: 0 },
  widePlay: { alignSelf: 'flex-start', minWidth: 216, paddingHorizontal: 32 },
  shortcut: { flexGrow: 1, flexBasis: '20%', alignItems: 'center', paddingVertical: 4, borderRadius: 20 },
  inlineShortcut: { flexBasis: '45%', flexDirection: 'row', gap: 12 },
});
