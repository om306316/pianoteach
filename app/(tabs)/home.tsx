import { router } from 'expo-router';
import { AudioLines, ChevronRight, CirclePlay, Flame, FolderInput, Piano, Play, Timer, type LucideIcon } from 'lucide-react-native';
import { useMemo } from 'react';
import { View, useWindowDimensions } from 'react-native';

import { type PracticeSession, type Song } from '@/contracts';
import { AppText, BrandMark, Button, Card, Phraseprint, PressTarget, ProgressRing, Reveal, useTheme } from '@/design';
import { measureGrid, tempoMap } from '@/engine/timeline';
import { studio, useDevice, useStudio } from '@/runtime';
import { levels, measureLabel, timeLabel } from '@/screens/model';
import { DeviceLink, openSong, practice, SongRow, sourceLabel, usePath } from '@/screens/pieces';
import { Caption, Columns, ErrorNotice, Meter, Page, SectionHeader, ui, useAction, useActivity, useRail } from '@/screens/ui';

function Today({ elapsed, streak }: { elapsed: number; streak: number }) {
  const { colors } = useTheme();
  const goal = useStudio(s => s.preferences.dailyMinutes);
  const progress = elapsed / (goal * 60_000);
  return (
    <View style={[ui.wrap, { gap: 16 }]}>
      <View style={[ui.row, ui.cell, { flexBasis: 176, gap: 12 }]}>
        <ProgressRing label="Daily practice goal" value={progress}>
          <Timer size={23} color={colors.teal} />
        </ProgressRing>
        <View style={[ui.grow, ui.label]}>
          <Caption>{progress >= 1 ? 'Goal reached' : 'Practice today'}</Caption>
          <AppText variant="heading" style={ui.numbers}>{timeLabel(elapsed)} / {goal} min</AppText>
        </View>
      </View>
      <View style={[ui.row, { flexShrink: 1 }]}>
        <Flame color={streak ? colors.amber : colors.muted} size={26} />
        <View style={[ui.label, { flexShrink: 1 }]}>
          <Caption>Streak</Caption>
          <AppText variant="heading">{streak} {streak === 1 ? 'day' : 'days'}</AppText>
        </View>
      </View>
    </View>
  );
}

function NextPiece({ song, checkpoint, first }: { song: Song; checkpoint?: PracticeSession; first: boolean }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { run, busy, error } = useAction();
  const connected = useDevice(s => !!s.status.connected);
  const source = useStudio(s => s.preferences.source);
  const compact = width < 380 || fontScale > 1.2;
  const section = useMemo(() => {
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
    <Card tone="hero">
      <AppText variant="label" color={colors.teal}>
        {checkpoint ? 'Pick up where you left off' : first ? 'Your first phrase' : 'Up next'}
      </AppText>
      <View style={[ui.row, { gap: 16 }, compact && { flexWrap: 'wrap-reverse' }]}>
        <View style={[ui.group, compact ? { flexBasis: '100%' } : ui.grow]}>
          <AppText variant="display" accessibilityRole="header">{song.title}</AppText>
          <Caption>{section}</Caption>
        </View>
        <Phraseprint song={song} size={compact ? 64 : width >= 600 ? 124 : 84} />
      </View>
      <AppText color={colors.text}>{song.metadata.objective ?? song.composer ?? sourceLabel(song)}</AppText>
      <View style={ui.row}>
        <View style={ui.grow}><Meter label="Phrase progress" value={checkpoint?.progress ?? 0} /></View>
        <AppText variant="meta" color={colors.tealSoft} style={ui.numbers}>{Math.round((checkpoint?.progress ?? 0) * 100)}%</AppText>
      </View>
      <Button
        label={checkpoint ? 'Continue' : first ? 'Start first lesson' : 'Start lesson'}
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
    </Card>
  );
}

function Shortcut({ label, name, icon: Icon, onPress }: {
  label: string; name: string; icon: LucideIcon; onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <PressTarget accessibilityLabel={name} onPress={onPress}
      style={[ui.group, { flexGrow: 1, flexBasis: 68, alignItems: 'center', borderRadius: 16, paddingVertical: 4 }]}>
      <View style={[ui.icon, { borderRadius: 18, backgroundColor: colors.raised }]}>
        <Icon size={22} strokeWidth={1.8} color={colors.tealSoft} />
      </View>
      <AppText variant="caption" style={{ textAlign: 'center' }}>{label}</AppText>
    </PressTarget>
  );
}

export default function Home() {
  const { colors } = useTheme();
  const rail = useRail();
  const songs = useStudio(s => s.songs);
  const recommended = useStudio(s => s.recommended);
  const prefs = useStudio(s => s.preferences);
  const { latest } = usePath();
  const stats = useActivity();
  const recent = songs.filter(song => latest.has(song.id) && song.metadata.recognition !== 'review')
    .sort((a, b) => latest.get(b.id)!.updatedAt - latest.get(a.id)!.updatedAt);
  const unfinished = recent.find(song => !latest.get(song.id)?.completed);
  const current = unfinished ?? recommended;
  const level = levels[recommended?.metadata.difficulty ?? prefs.experience];
  const tip = recommended?.metadata.explanation?.match(/^.*?[.!?](?:\s|$)/)?.[0].trim();
  return (
    <Page tab wide>
      <View style={ui.stack}>
        <View style={ui.row}>
          {!rail && <BrandMark size={32} />}
          <View style={ui.grow}>
            <AppText variant="heading">KeyFlow</AppText>
            <Caption color={colors.tealSoft}>{level} · {prefs.goal}</Caption>
          </View>
          <DeviceLink />
        </View>
        <AppText variant="hero" accessibilityRole="header">{recent.length ? 'Welcome back' : 'Ready to play?'}</AppText>
      </View>
      <Columns tab first={(
        <Reveal style={ui.sections}>
          {current && <NextPiece song={current} checkpoint={unfinished && latest.get(unfinished.id)} first={!recent.length} />}
          <Today elapsed={stats.todayMs} streak={stats.streak} />
        </Reveal>
      )} second={(
        <Reveal delay={70} style={ui.sections}>
          <View style={ui.group}>
            <SectionHeader title="Quick practice"
              subtitle={recommended && recommended.id !== current?.id ? recommended.title : 'Start fresh or listen first'} />
            <View style={[ui.wrap, { alignItems: 'flex-start', gap: 4 }]}>
              {recommended && (
                <>
                  <Shortcut label="Practice" name="Wait for Me" icon={CirclePlay}
                    onPress={() => practice(recommended.id, { mode: 'wait' })} />
                  <Shortcut label="Listen" name="Hear demo" icon={AudioLines}
                    onPress={() => practice(recommended.id, { mode: 'demo' })} />
                </>
              )}
              <Shortcut label="Import" name="Import your music" icon={FolderInput} onPress={() => router.push('/import')} />
              <Shortcut label="Connect" name="Choose instrument" icon={Piano} onPress={() => router.push('/devices')} />
            </View>
          </View>
          {recommended && (
            <PressTarget accessibilityLabel="Explore lesson" onPress={() => openSong(recommended.id)}
              style={[ui.row, { gap: 16, padding: 16, borderRadius: 16, backgroundColor: colors.surface }]}>
              <View style={[ui.grow, ui.group]}>
                <AppText variant="meta" color={colors.violetText}>
                  {recommended.id === current?.id ? 'PLAYING TIP' : 'RECOMMENDED LESSON'}
                </AppText>
                <AppText variant="heading">
                  {recommended.id === current?.id ? tip ?? recommended.metadata.objective : recommended.title}
                </AppText>
                <Caption>Explore lesson</Caption>
              </View>
              <ChevronRight color={colors.violetText} size={22} />
            </PressTarget>
          )}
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
      )} />
    </Page>
  );
}
