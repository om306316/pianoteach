import { Check, ChevronRight, LockKeyhole, Play } from 'lucide-react-native';
import { View } from 'react-native';

import { type Song } from '@/contracts';
import { AppText, Button, Card, Phraseprint, PressTarget, ProgressRing, Reveal, useTheme } from '@/design';
import { curriculum } from '@/engine';
import { tempoMap } from '@/engine/timeline';
import { useStudio } from '@/runtime';
import { describeSong, levels, timeLabel } from '@/screens/model';
import { FocusPractice, openSong, practice, usePath } from '@/screens/pieces';
import { Caption, Columns, Heading, Page, ui } from '@/screens/ui';

const modules = [
  ['middle-c', 'Meet the keyboard'],
  ['rhythm', 'Pulse and reading'],
  ['hand-off', 'Playing together'],
  ['g-major', 'Scales and harmony'],
  ['syncopation', 'Rhythm in motion'],
  ['shading', 'Play with expression'],
] as const;

const stops = curriculum.map((song, index) => ({
  song, index, module: modules.find(([id]) => song.id === `keyflow-${id}`)?.[1],
  duration: timeLabel(tempoMap(song).millisecondsAt(describeSong(song).end)),
}));

function Stop({ song, index, duration, locked, done, current }: {
  song: Song; index: number; duration: string; locked: boolean; done: boolean; current: boolean;
}) {
  const { colors } = useTheme();
  const accent = current ? colors.teal : done ? colors.tealSoft : colors.secondary;
  const state = locked ? 'Locked' : done ? 'Complete' : 'Available';
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ alignItems: 'center' }}>
        <View style={{
          width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20,
          backgroundColor: current ? colors.teal : done ? colors.tealWash : colors.surface,
        }}>
          {locked ? <LockKeyhole size={16} color={accent} />
            : done ? <Check size={20} color={current ? colors.bg : accent} />
              : <AppText variant="label" color={current ? colors.bg : accent}>{index + 1}</AppText>}
        </View>
        {index < curriculum.length - 1 && (
          <View style={{ width: 2, flex: 1, backgroundColor: done ? colors.teal : colors.divider }} />
        )}
      </View>
      <View style={[ui.grow, { paddingBottom: 16 }]}>
        <PressTarget
          accessibilityLabel={`Lesson ${index + 1}: ${song.title}. ${state}`}
          accessibilityHint={locked ? `First, complete ${curriculum[index - 1].title}.` : song.metadata.objective}
          accessibilityState={{ disabled: locked }} disabled={locked} onPress={() => openSong(song.id)}
          style={[ui.label, { opacity: 1 }, current && { backgroundColor: colors.tealWash, borderRadius: 16, padding: 16 }]}
        >
          <AppText variant="meta" color={accent}>
            {current ? done ? 'Review' : 'Next for you' : state} · {duration} at tempo
          </AppText>
          <View style={ui.row}>
            <AppText style={ui.grow} color={locked ? colors.secondary : colors.text} variant="heading">{song.title}</AppText>
            {!locked && <ChevronRight size={18} color={accent} />}
          </View>
          <Caption color={current ? colors.tealSoft : colors.secondary}>
            {current || !locked ? song.metadata.objective : song.metadata.skills?.join(' · ')}
          </Caption>
        </PressTarget>
      </View>
    </View>
  );
}

export default function Learn() {
  const { colors } = useTheme();
  const { latest, completed, locked } = usePath();
  const recommended = useStudio(s => s.recommended);
  const count = curriculum.filter(song => completed.has(song.id)).length;
  const current = stops.findIndex(stop => stop.song.id === recommended?.id);
  const moduleTitle = stops.slice(0, current + 1).reverse().find(stop => stop.module)?.module;
  const resume = recommended && latest.get(recommended.id)?.completed === false;
  return (
    <Page tab wide>
      <Heading title="Learning path" subtitle={`${count} of ${curriculum.length} lessons complete`} action={(
        <ProgressRing value={count / curriculum.length} label="Completed lessons" size={56} stroke={5}>
          <Check size={20} color={count ? colors.teal : colors.muted} />
        </ProgressRing>
      )} />
      <Columns tab first={(
        <Reveal style={ui.stack}>
          {recommended && (
            <Card tone="hero">
              <View style={ui.row}>
                <View style={[ui.grow, ui.group]}>
                  <AppText variant="meta" color={colors.tealSoft}>
                    {recommended.metadata.difficulty && `${levels[recommended.metadata.difficulty]} · `}{moduleTitle}
                  </AppText>
                  <AppText variant="title">{recommended.title}</AppText>
                </View>
                <Phraseprint song={recommended} size={72} />
              </View>
              <AppText color={colors.text}>{recommended.metadata.objective}</AppText>
              <Button
                icon={<Play size={18} color={colors.bg} fill={colors.bg} />}
                label={resume ? 'Continue' : completed.has(recommended.id) ? 'Replay' : 'Start lesson'}
                onPress={() => practice(recommended.id, resume ? { resume: '1' } : { mode: 'wait' })}
              />
            </Card>
          )}
          <Caption>Finish a full lesson with at least 85% accuracy to unlock the next one. Practice sections at your own pace.</Caption>
          <FocusPractice lessonsOnly />
        </Reveal>
      )} second={(
        <Reveal delay={60}>
          {stops.map(({ song, index, duration, module }) => (
            <View key={song.id}>
              {module && <AppText variant="title" style={{ marginBottom: 16, marginTop: index ? 8 : 0 }}>{module}</AppText>}
              <Stop
                song={song} index={index} duration={duration} done={completed.has(song.id)}
                locked={locked.has(song.id)} current={index === current}
              />
            </View>
          ))}
        </Reveal>
      )} />
    </Page>
  );
}
