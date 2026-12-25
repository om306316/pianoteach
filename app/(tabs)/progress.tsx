import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, View, type ScrollViewInstance } from 'react-native';

import { AppText, Button, Card, useTheme } from '@/design';
import { useStudio } from '@/runtime';
import { levels, percent, timeLabel } from '@/screens/model';
import { FocusPractice, SkillBar, usePath } from '@/screens/pieces';
import { Caption, Choices, Columns, Heading, Page, ui, useActivity } from '@/screens/ui';

type Activity = ReturnType<typeof useActivity>;

function Week({ stats }: { stats: Activity }) {
  const { colors } = useTheme();
  const [metric, setMetric] = useState<'time' | 'notes'>('time');
  const [selected, setSelected] = useState<number>();
  const chart = useRef<ScrollViewInstance>(null);
  const { week, previousMs, weekMs } = stats;
  const current = week.find(d => d.date.getTime() === selected) ?? week[6];
  const maxTime = Math.max(...week.map(d => d.ms), 1);
  const difference = weekMs - previousMs;
  const dateLabel = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const dateDetail = (day: Activity['week'][number]) =>
    `${dateLabel(day.date)} · ${timeLabel(day.ms)} · ${day.hits.attempts} attempts · ${percent(day.hits)}`;
  return (
    <Card>
      <AppText variant="title">{timeLabel(weekMs)} in 7 days</AppText>
      <Caption>
        {dateLabel(week[0].date)} – {dateLabel(week[6].date)}
        {previousMs > 0 && (difference === 0 ? ' · Same as previous 7 days'
          : ` · ${timeLabel(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} than previous 7 days`)}
      </Caption>
      <Choices label="Last 7 days" options={{ time: 'Time', notes: 'Accuracy' }} value={metric} onChange={setMetric} />
      <Caption>{metric === 'time' ? `Daily high: ${timeLabel(Math.max(0, ...week.map(d => d.ms)))}` : 'Daily note accuracy · 0–100%'}</Caption>
      <ScrollView ref={chart} horizontal contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => chart.current?.scrollToEnd({ animated: false })}>
        {week.map(day => {
          const fraction = metric === 'time' ? day.ms / maxTime
            : day.hits.attempts ? day.hits.correct / day.hits.attempts : 0;
          const active = day === current;
          return (
            <Pressable
              key={day.date.getTime()} accessibilityRole="button" accessibilityLabel={dateDetail(day)}
              accessibilityState={{ selected: active }} onPress={() => setSelected(day.date.getTime())}
              style={{ alignItems: 'center', minWidth: 48, flexGrow: 1, paddingVertical: 8, gap: 8,
                backgroundColor: active ? colors.raised : 'transparent', borderRadius: 8 }}
            >
              <View style={{ height: 96, justifyContent: 'flex-end', borderBottomWidth: 1, borderColor: colors.outline }}>
                <View style={{ width: 18, height: fraction ? Math.max(2, 94 * fraction) : 0, borderRadius: 5,
                  backgroundColor: active ? colors.teal : colors.violet }} />
              </View>
              <Caption color={active ? colors.teal : colors.secondary}>
                {day.date.toLocaleDateString(undefined, { weekday: 'short' })}
              </Caption>
              <AppText variant="label" style={ui.numbers}>{day.date.getDate()}</AppText>
            </Pressable>
          );
        })}
      </ScrollView>
      <AppText variant="label" accessibilityLiveRegion="polite">{dateDetail(current)}</AppText>
      <Caption>Runs count toward the date of their latest saved checkpoint.</Caption>
    </Card>
  );
}

function Evidence({ stats }: { stats: Activity }) {
  const { colors } = useTheme();
  const [all, setAll] = useState(false);
  return (
    <>
      <Card style={{ gap: 16 }}>
        <AppText variant="title">Skills across all runs</AppText>
        <SkillBar label="Note accuracy" hits={stats.total} />
        <SkillBar label="Left hand" hits={stats.left} color={colors.violet} />
        <SkillBar label="Right hand" hits={stats.right} />
        <SkillBar label="Chords" hits={stats.chords} color={colors.amber} />
        <SkillBar label="Timing · Continuous" hits={stats.timing} />
        <SkillBar label="Timing · Wait for Me" hits={stats.waitTiming} color={colors.violet} />
        <Caption>Timing counts attacks within the beat window. Wait for Me still lets you finish a late note. Hand results describe the assigned parts, not finger tracking.</Caption>
      </Card>
      <Card>
        <AppText variant="title">Notes to revisit</AppText>
        {stats.pitches.length ? (
          <>
            <Caption>Correct attempts per target note, most errors first.</Caption>
            {(all ? stats.pitches : stats.pitches.slice(0, 5)).map(([pitch, hits]) => (
              <SkillBar key={pitch} label={pitch} hits={hits} color={colors.violet} />
            ))}
            {stats.pitches.length > 5 && <Button label={all ? 'Show fewer' : `See all ${stats.pitches.length} notes`}
              variant="ghost" onPress={() => setAll(!all)} />}
          </>
        ) : <Caption>Not measured. Detailed note history stays on the device where you played.</Caption>}
      </Card>
    </>
  );
}

function Milestones({ stats }: { stats: Activity }) {
  const { completed } = usePath();
  const songs = useStudio(s => s.songs);
  const level = useStudio(s => s.recommended?.metadata.difficulty);
  const learned = songs.filter(song => completed.has(song.id) && !song.metadata.skills?.includes('drill'));
  return (
    <Card>
      {level && <AppText variant="heading">Current lesson level · {levels[level]}</AppText>}
      <AppText variant="label">Songs learned · {learned.length}</AppText>
      <Caption>Lessons and pieces played in full with at least 85% accuracy. Sections and drills don’t count.</Caption>
      <AppText variant="label">Notes mastered · {stats.mastered.length}</AppText>
      <Caption>At least 90% correct over five or more attempts per note on this device.</Caption>
      {!!stats.mastered.length && <AppText>{stats.mastered.join(' · ')}</AppText>}
    </Card>
  );
}

export default function Progress() {
  const stats = useActivity();
  const runs = useStudio(s => s.sessions.length);
  return (
    <Page tab wide>
      <Heading title="Progress" subtitle={runs ? `${timeLabel(stats.duration)} practiced · ${stats.total.attempts} attempts · ${stats.streak}-day streak` : undefined} />
      {stats.duration || stats.total.attempts ? (
        <Columns tab first={<><Week stats={stats} /><Milestones stats={stats} /><FocusPractice /></>} second={<Evidence stats={stats} />} />
      ) : (
        <Card>
          <AppText variant="title">Your first notes start here</AppText>
          <Caption>Play a phrase to see your practice time, hand accuracy and rhythm. Listening to a demo does not count as practice.</Caption>
          <Button label="Choose a lesson" onPress={() => router.navigate('/learn')} />
        </Card>
      )}
    </Page>
  );
}
