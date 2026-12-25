import { router } from 'expo-router';
import { AudioLines, CirclePlay, Flame, FolderInput, Play, Timer } from 'lucide-react-native';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { type Song } from '@/contracts';
import { AppText, BrandMark, Button, Card, useTheme } from '@/design';
import { studio, useDevice, useStudio } from '@/runtime';
import { measureLabel, timeLabel } from '@/screens/model';
import { DeviceLink, openSong, practice, SkillBar, SongRow, sourceLabel, usePath } from '@/screens/pieces';
import { Caption, Columns, ErrorNotice, Meter, Page, ui, useAction, useActivity } from '@/screens/ui';

function Today({ elapsed, streak }: { elapsed: number; streak: number }) {
  const { colors } = useTheme();
  const goal = useStudio(s => s.preferences.dailyMinutes);
  const progress = Math.min(elapsed / (goal * 60_000), 1);
  return (
    <View style={ui.wrap}>
      <View style={[ui.row, ui.cell, { flexBasis: 176 }]}>
        <View style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={52} height={52} style={{ position: 'absolute' }} accessible={false}>
            <Circle cx={26} cy={26} r={22} stroke={colors.divider} strokeWidth={5} fill="none" />
            {progress > 0 && <Circle
              cx={26} cy={26} r={22} stroke={colors.teal} strokeWidth={5} fill="none"
              strokeLinecap="round" strokeDasharray={[44 * Math.PI, 44 * Math.PI]}
              strokeDashoffset={44 * Math.PI * (1 - progress)} transform="rotate(-90 26 26)"
            />}
          </Svg>
          <Timer size={20} color={colors.teal} />
        </View>
        <View style={ui.grow}>
          <Caption>{progress >= 1 ? 'Goal reached' : 'Today'}</Caption>
          <AppText variant="label" style={ui.numbers}>{timeLabel(elapsed)} / {goal} min</AppText>
        </View>
      </View>
      <View style={[ui.row, { flexShrink: 1 }]}>
        <Flame color={streak ? colors.amber : colors.muted} size={23} />
        <View style={{ flexShrink: 1 }}>
          <Caption>Streak</Caption>
          <AppText variant="label">{streak} {streak === 1 ? 'day' : 'days'}</AppText>
        </View>
      </View>
    </View>
  );
}

function QuickPractice({ song }: { song: Song }) {
  const { colors } = useTheme();
  return (
    <View style={ui.group}>
      <AppText variant="title">Quick practice</AppText>
      <Caption>{song.title} · Start a fresh run</Caption>
      <View style={ui.wrap}>
        <Button
          label="Wait for Me" variant="secondary" style={ui.cell}
          icon={<CirclePlay size={18} color={colors.teal} />} onPress={() => practice(song.id, { mode: 'wait' })}
        />
        <Button
          label="Hear demo" variant="secondary" style={ui.cell}
          icon={<AudioLines size={18} color={colors.violetText} />} onPress={() => practice(song.id, { mode: 'demo' })}
        />
      </View>
    </View>
  );
}

export default function Home() {
  const { colors } = useTheme();
  const songs = useStudio(s => s.songs);
  const recommended = useStudio(s => s.recommended);
  const prefs = useStudio(s => s.preferences);
  const connected = useDevice(s => !!s.status.connected);
  const { latest } = usePath();
  const stats = useActivity();
  const { run, busy, error } = useAction();
  const recent = songs.filter(song => latest.has(song.id) && song.metadata.recognition !== 'review')
    .sort((a, b) => latest.get(b.id)!.updatedAt - latest.get(a.id)!.updatedAt);
  const unfinished = recent.find(song => !latest.get(song.id)?.completed);
  const current = unfinished ?? recommended;
  const checkpoint = unfinished && latest.get(unfinished.id);
  const needsMidi = prefs.source === 'midi' && !connected;
  return (
    <Page tab wide>
      <View style={ui.row}>
        <BrandMark size={36} />
        <AppText variant="title" style={ui.grow}>KeyFlow</AppText>
        <DeviceLink />
      </View>
      <Columns tab first={(
        <>
          {current && (
            <Card style={{ borderRadius: 24, borderTopColor: colors.teal, gap: 16, padding: 20 }}>
              <AppText variant="label" color={colors.teal}>
                {checkpoint ? 'Pick up where you left off' : recent.length ? 'Up next' : 'Your first phrase'}
              </AppText>
              <View style={ui.group}>
                <AppText variant="display" accessibilityRole="header">{current.title}</AppText>
                <Caption>{current.metadata.objective ?? current.composer ?? sourceLabel(current)}</Caption>
              </View>
              <Meter label="Phrase progress" value={checkpoint?.progress ?? 0} />
              {checkpoint && (
                <AppText variant="label" style={ui.numbers}>
                  Measure {measureLabel(current, checkpoint.measure)} · {Math.round(checkpoint.progress * 100)}%
                </AppText>
              )}
              <Button
                label={checkpoint ? 'Continue' : recent.length ? 'Start lesson' : 'Start first lesson'}
                icon={<Play color={colors.bg} size={19} fill={colors.bg} />}
                onPress={() => practice(current.id, checkpoint ? { resume: '1' } : { mode: 'wait' })}
              />
              {needsMidi && (
                <View style={ui.group}>
                  <Caption color={colors.amber}>No MIDI keyboard connected.</Caption>
                  <Button label="Connect keyboard" variant="secondary" onPress={() => router.push('/devices')} />
                  <Button label="Use Touch" variant="ghost" busy={busy}
                    onPress={() => run(() => studio.preferences({ source: 'touch' }))} />
                  <ErrorNotice error={error} />
                </View>
              )}
            </Card>
          )}
          <Today elapsed={stats.todayMs} streak={stats.streak} />
          {recommended && <QuickPractice song={recommended} />}
          <Button
            label="Import your music" variant="secondary" icon={<FolderInput color={colors.teal} size={20} />}
            onPress={() => router.push('/import')}
          />
        </>
      )} second={(
        <>
          {recommended && (
            <Card>
              <AppText variant="label" color={colors.violetText}>Recommended for you</AppText>
              <AppText variant="title">{recommended.title}</AppText>
              <AppText color={colors.secondary}>
                {recommended.metadata.explanation ?? recommended.metadata.objective ?? `Your path: ${prefs.goal}`}
              </AppText>
              <Button label="Explore lesson" variant="secondary" onPress={() => openSong(recommended.id)} />
            </Card>
          )}
          {!!recent.length && (
            <View>
              <AppText variant="title">Recently played</AppText>
              {recent.slice(0, 3).map(song => <SongRow key={song.id} song={song} session={latest.get(song.id)} />)}
            </View>
          )}
          <View style={ui.stack}>
            <AppText variant="title">Your skills</AppText>
            {stats.total.attempts ? (
              <>
                <SkillBar label="Note accuracy" hits={stats.total} />
                <SkillBar label="Steady rhythm · Continuous" hits={stats.timing} color={colors.violet} />
                <SkillBar label="Chords" hits={stats.chords} />
                <Button label="See progress" variant="ghost" onPress={() => router.navigate('/progress')} />
              </>
            ) : (
              <>
                <Caption>Your first attempts will show which notes and patterns to revisit.</Caption>
                <Button label="Browse learning path" variant="secondary" onPress={() => router.navigate('/learn')} />
              </>
            )}
          </View>
        </>
      )} />
    </Page>
  );
}
