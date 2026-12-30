import { router } from 'expo-router';
import { Check, ChevronRight, Trophy } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { AppText, Button, Card, Chip, motionTokens, Phraseprint, PressTarget, Reveal, useTheme } from '@/design';
import { useStudio } from '@/runtime';
import { ProfileAccount } from '@/screens/Account';
import { useCourse } from '@/screens/academy';
import { attempts, levels, masteredSkill, percent, timeLabel } from '@/screens/model';
import { FocusPractice, openSong, SkillBar, usePath } from '@/screens/pieces';
import { useLibraryPieces } from '@/screens/repertoire';
import { Caption, Columns, Meter, Page, ProfileHeader, Section, SectionHeader, ui, useActivity } from '@/screens/ui';

type Activity = ReturnType<typeof useActivity>;
type Range = keyof Activity['periods'];
type Period = Activity['periods'][Range];
type Bar = Period['bars'][number];
const skills = {
  left: 'Left hand', right: 'Right hand', chords: 'Chords',
  timing: 'Timing · Continuous', waitTiming: 'Timing · Wait for Me',
};
const skillKeys = Object.keys(skills) as (keyof typeof skills)[];

function dateLabel(date: Date) {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function detail({ date, end, ms, hits }: Bar) {
  const range = date.getTime() === end.getTime() ? dateLabel(date) : `${dateLabel(date)} – ${dateLabel(end)}`;
  if (!ms && !hits.attempts) return `${range} · No saved practice`;
  return `${range} · ${timeLabel(ms)} · ${hits.attempts} ${hits.attempts === 1 ? 'attempt' : 'attempts'} · ${percent(hits)}`;
}

function change(current: Bar['hits'], previous: Bar['hits']) {
  if (!current.attempts || !previous.attempts) return null;
  const delta = 100 * (current.correct / current.attempts - previous.correct / previous.attempts);
  if (delta === 0) return 'No change';
  const points = Math.round(Math.abs(delta));
  return `${points || '<1'} ${points <= 1 ? 'point' : 'points'} ${delta > 0 ? 'higher' : 'lower'}`;
}

function timeChange({ current, previous }: Period) {
  if (!previous.duration && !previous.total.attempts) return null;
  const difference = current.duration - previous.duration;
  return difference ? `${timeLabel(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'}` : 'No change';
}

function TrendBar({ bar, fraction, selected, onPress }: {
  bar: Bar; fraction?: number; selected: boolean; onPress: () => void;
}) {
  const { colors, motion } = useTheme();
  const fill = useSharedValue(motion === 'full' ? 0 : fraction ?? 0);
  useEffect(() => {
    const next = fraction ?? 0;
    fill.set(motion === 'full' ? withTiming(next, { duration: motionTokens.expressive }) : next);
  }, [fill, fraction, motion]);
  const level = useAnimatedStyle(() => ({ transform: [{ scaleY: fill.get() }] }));
  const single = bar.date.getTime() === bar.end.getTime();
  const ink = selected ? colors.cyan : colors.primary;
  return (
    <PressTarget accessibilityLabel={detail(bar)} accessibilityState={{ selected }} onPress={onPress}
      style={[styles.column, selected && { backgroundColor: colors.surface }]}>
      <View style={[styles.track, { backgroundColor: colors.raised }]}>
        {fraction === undefined ? <View style={[styles.dash, { backgroundColor: colors.secondary }]} />
          : fraction === 0 ? <View style={[styles.dot, { backgroundColor: ink }]} />
            : <Animated.View style={[styles.fill, { backgroundColor: ink }, level]} />}
      </View>
      <AppText variant="meta" color={selected ? colors.primarySoft : colors.secondary}>
        {single ? bar.date.toLocaleDateString(undefined, { weekday: 'short' }) : dateLabel(bar.date)}
      </AppText>
      <AppText variant="label" style={ui.numbers}>
        {single ? bar.date.getDate() : dateLabel(bar.end)}
      </AppText>
    </PressTarget>
  );
}

function Trends({ period, onRange }: { period: Period; onRange: (range: Range) => void }) {
  const { colors } = useTheme();
  const [accuracy, setAccuracy] = useState(false);
  const [selected, setSelected] = useState<number>();
  const chart = useRef<ScrollViewInstance>(null);
  const { current, previous, bars, span } = period;
  const daily = span === 7;
  const maximum = Math.max(...bars.map(d => d.ms));
  const hasData = !!(current.total.attempts || (!accuracy && current.duration));
  const comparison = accuracy ? change(current.total, previous.total) : timeChange(period);
  const latest = [...bars].reverse().find(d => d.hits.attempts || (!accuracy && d.ms));
  const chosen = bars.find(d => d.date.getTime() === selected) ?? latest;
  const scale = accuracy ? `${daily ? 'Daily' : '5-day'} note accuracy · 0–100%`
    : `${daily ? 'Daily' : '5-day'} high: ${timeLabel(maximum)}`;
  return (
    <Card tone="hero" style={{ padding: 16 }}>
      <View style={ui.wrap}>
        <View style={[ui.cell, ui.label]}>
          <AppText variant="title">Last {span} days</AppText>
          <Caption>{dateLabel(bars[0].date)} – {dateLabel(bars[bars.length - 1].end)}</Caption>
        </View>
        <View style={ui.wrap}>
          <Chip label="Week" selected={daily} onPress={() => { setSelected(undefined); onRange('week'); }} />
          <Chip label="Month" selected={!daily} onPress={() => { setSelected(undefined); onRange('month'); }} />
        </View>
      </View>
      <View style={ui.wrap}>
        <AppText variant={hasData ? 'hero' : 'title'} color={colors.primarySoft} style={[ui.numbers, { flexGrow: 1, flexShrink: 1 }]}>
          {accuracy ? percent(current.total) : timeLabel(current.duration)}
        </AppText>
        <View style={ui.wrap}>
          <Chip label="Time" selected={!accuracy} onPress={() => setAccuracy(false)} />
          <Chip label="Accuracy" selected={accuracy} onPress={() => setAccuracy(true)} />
        </View>
      </View>
      {hasData && chosen ? (
        <>
          <View style={ui.label}>
            {comparison && <AppText variant="label">{comparison} vs previous {span} days</AppText>}
            <View style={ui.wrap}>
              <Caption>{scale}</Caption>
              {accuracy && <Caption>● zero · — not measured</Caption>}
            </View>
          </View>
          <ScrollView ref={chart} horizontal contentContainerStyle={{ flexGrow: 1 }}
            keyboardShouldPersistTaps="handled" onContentSizeChange={() => chart.current?.scrollToEnd({ animated: false })}>
            {bars.map(day => {
              const fraction = accuracy ? (day.hits.attempts ? day.hits.correct / day.hits.attempts : undefined)
                : day.ms ? day.ms / maximum : day.hits.attempts ? 0 : undefined;
              return (
                <TrendBar key={day.date.getTime()} bar={day} fraction={fraction}
                  selected={chosen === day} onPress={() => setSelected(day.date.getTime())} />
              );
            })}
          </ScrollView>
          <View style={ui.label}>
            <AppText variant="label" accessibilityLiveRegion="polite">{detail(chosen)}</AppText>
            <Caption>Runs count toward the date of their latest saved checkpoint.</Caption>
          </View>
        </>
      ) : (
        <Caption>{current.duration ? 'Play a scored note to measure accuracy.'
          : `No practice saved in the last ${span} days. Try a lesson to start a new trend.`}</Caption>
      )}
    </Card>
  );
}

function Evidence({ stats, period }: { stats: Activity; period: Period }) {
  const { colors } = useTheme();
  const { current, previous, span } = period;
  return (
    <Reveal delay={motionTokens.fast} style={ui.stack}>
      <SectionHeader title="Skills across all runs" />
      <SkillBar label="Note accuracy" hits={stats.total} />
      {skillKeys.map(skill => {
        const difference = change(current[skill], previous[skill]);
        return (
          <View key={skill} style={ui.label}>
            <SkillBar label={skills[skill]} hits={stats[skill]} color={skill === 'left' ? colors.violet
              : skill === 'right' ? colors.cyan : colors.blue} />
            {difference && (
              <Caption>Last {span} days · {percent(current[skill])} · {difference.toLowerCase()} vs previous {span} days</Caption>
            )}
          </View>
        );
      })}
      {stats.unknownTiming.attempts > 0 && (
        <SkillBar label="Timing · Mode not recorded" hits={stats.unknownTiming} color={colors.blue} />
      )}
      <Caption>Hands reflect the assigned parts, not finger tracking. Timing measures attacks within the beat window. Wait for Me still accepts late notes.</Caption>
    </Reveal>
  );
}

function Notes({ stats }: { stats: Activity }) {
  const { colors } = useTheme();
  const [all, setAll] = useState(false);
  const revisit = stats.pitches.filter(([, hits]) => hits.correct < hits.attempts).slice(0, 5);
  return (
    <View style={ui.stack}>
      <SectionHeader title={revisit.length && !all ? 'Notes to revisit' : 'Note history'} />
      {stats.pitches.length ? (
        <>
          <Caption>{revisit.length ? 'Correct attempts per target note, most errors first.'
            : 'Every recorded target note matched on this device.'}</Caption>
          {(all ? stats.pitches : revisit).map(([pitch, hits]) => (
            <SkillBar key={pitch} label={pitch} hits={hits} color={colors.violet} animated={false} />
          ))}
          {stats.pitches.length > revisit.length && (
            <Button label={all ? 'Show fewer' : `See all ${stats.pitches.length} notes`}
              variant="ghost" onPress={() => setAll(!all)} />
          )}
        </>
      ) : <Caption>Not measured. Detailed note history stays on the device where you played.</Caption>}
    </View>
  );
}

function Achievements({ stats }: { stats: Activity }) {
  const { colors } = useTheme();
  const { earned, skills, passed, stars, bosses } = useCourse();
  const mastered = [...skills.values()].filter(s => s.stars && s.stars === s.lessons.length * 3);
  const badges = [
    { name: 'First star', goal: 'Earn a lesson star', won: stars > 0 },
    { name: 'Steady pulse', goal: 'Land at least four keys and 85% on time', won: [...earned.records.values()].some(r => r.rhythm) },
    { name: 'On stage', goal: 'Earn a star on a full song', won: earned.songs > 0 },
    { name: 'World champion', goal: 'Earn a star on a boss', won: bosses > 0 },
    { name: 'Triple challenge', goal: 'Earn three playing challenges', won: earned.challenges.size >= 3 },
    { name: 'Skill master', goal: 'Collect every star for one skill', won: mastered.length > 0 },
  ];
  return (
    <Card style={ui.stack}>
      <View style={ui.group}>
        <AppText variant="title">{stats.practiceDays >= 3 ? `Weekly goal reached · ${stats.practiceDays} days` : `Weekly goal · ${stats.practiceDays} / 3 days`}</AppText>
        <Meter label="Weekly practice goal" value={stats.practiceDays / 3} color={colors.cyan} animated />
        <Caption>Play a correct note on three different days in the last seven. Today’s practice can keep yesterday’s streak going.</Caption>
      </View>
      <SectionHeader title={`${earned.xp} XP`} subtitle={`${passed.size} ${passed.size === 1 ? 'lesson' : 'lessons'} complete · ${stars} lesson stars · ${earned.challenges.size} playing ${earned.challenges.size === 1 ? 'challenge' : 'challenges'} earned`} />
      <Caption>A star earns XP for finishing, correct notes and rhythm. Only a new best can add more on a replay. Sections and practice copies don’t earn XP.</Caption>
      <AppText variant="heading">Achievements · {badges.filter(b => b.won).length} / {badges.length}</AppText>
      {badges.map(({ name, goal, won }) => (
        <View key={name} style={ui.row}>
          {won ? <Check color={colors.success} size={20} /> : <Trophy color={colors.muted} size={20} />}
          <View style={[ui.grow, ui.label]}>
            <AppText variant="label" color={won ? colors.success : colors.text}>{name} · {won ? 'Earned' : 'Next goal'}</AppText>
            <Caption>{goal}</Caption>
          </View>
        </View>
      ))}
      {!!mastered.length && <Caption>Academy skills mastered · {mastered.map(s => s.skill.name).join(' · ')}</Caption>}
      <Button label="Open Academy" variant="secondary" onPress={() => router.navigate('/learn')} />
    </Card>
  );
}

function Milestones({ stats }: { stats: Activity }) {
  const { colors } = useTheme();
  const { completed } = usePath();
  const sessions = useStudio(s => s.sessions);
  const songs = useLibraryPieces();
  const next = useStudio(s => s.recommended);
  const level = next?.metadata.difficulty;
  const pieces = songs.filter(song => !song.metadata.skills?.includes('drill'));
  const finished = new Set(sessions.filter(s => s.completed && s.fullSong !== false && attempts(s.metrics)).map(s => s.songId));
  const learned = pieces.filter(song => completed.has(song.id)).length;
  const mastered = skillKeys.filter(key => masteredSkill(stats[key]));
  return (
    <Section>
      <View style={ui.row}>
        <Trophy size={20} color={colors.amber} />
        <AppText variant="title" style={ui.grow}>Milestones</AppText>
      </View>
      <View style={ui.label}>
        <AppText variant="label">Songs completed · {pieces.filter(song => finished.has(song.id)).length}</AppText>
        <AppText variant="label">Songs learned · {learned}</AppText>
        <Caption>Play a full piece with at least 85% accuracy to learn it. Sections and drills don’t count.</Caption>
      </View>
      <View style={ui.label}>
        <AppText variant="label">Skills mastered · {skillKeys.some(key => stats[key].attempts) ? mastered.length : 'Not measured'}</AppText>
        {!!mastered.length && <Caption color={colors.primarySoft}>{mastered.map(key => skills[key]).join(' · ')}</Caption>}
        <AppText variant="label">Notes mastered · {stats.pitches.length ? stats.mastered.length : 'Not measured'}</AppText>
        {!!stats.mastered.length && <Caption color={colors.primarySoft}>{stats.mastered.join(' · ')}</Caption>}
        <Caption>At least 90% correct over five or more attempts per skill or local note.</Caption>
      </View>
      {next && (
        <PressTarget accessibilityLabel={`Explore lesson: ${next.title}`} onPress={() => openSong(next.id)}
          style={[ui.row, { gap: 12, paddingVertical: 8 }]}>
          <Phraseprint song={next} size={56} />
          <View style={[ui.grow, ui.label]}>
            {level && <Caption>Current lesson level · {levels[level]}</Caption>}
            <AppText variant="label">{next.title}</AppText>
          </View>
          <ChevronRight color={colors.primary} size={18} />
        </PressTarget>
      )}
    </Section>
  );
}

export default function Progress() {
  const stats = useActivity();
  const [range, setRange] = useState<Range>('week');
  const period = stats.periods[range];
  const populated = !!(stats.duration || stats.total.attempts);
  return (
    <Page tab wide={populated}>
      <ProfileHeader subtitle={populated ? `${timeLabel(stats.duration)} practiced · ${stats.total.attempts} attempts · ${stats.streak}-day streak` : undefined} />
      <ProfileAccount />
      {populated ? (
        <>
          <Columns tab first={<Trends period={period} onRange={setRange} />} second={<Evidence period={period} stats={stats} />} />
          <Columns tab first={<Achievements stats={stats} />} second={<><Milestones stats={stats} /><FocusPractice /><Notes stats={stats} /></>} />
        </>
      ) : (
        <Reveal style={ui.stack}>
          <Phraseprint size={124} />
          <AppText variant="display">Your first notes start here</AppText>
          <Caption>Play a phrase to see practice time, hand accuracy and rhythm. Listening to a demo doesn’t count as practice.</Caption>
          <Button label="Choose a lesson" onPress={() => router.navigate('/learn')} />
        </Reveal>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  column: { flexGrow: 1, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 4, borderRadius: 12, gap: 4 },
  track: { height: 112, width: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'flex-end', marginBottom: 4 },
  fill: { ...StyleSheet.absoluteFill, borderRadius: 10, transformOrigin: 'bottom' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dash: { width: 12, height: 3, borderRadius: 2, marginBottom: 4 },
});
