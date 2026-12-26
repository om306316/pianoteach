import { useFocusEffect } from 'expo-router';
import { Check, ChevronRight, LockKeyhole, Play, Route } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { type Song } from '@/contracts';
import { AppText, Button, motionTokens, PressTarget, ProgressRing, Reveal, useTheme } from '@/design';
import { curriculum } from '@/engine';
import { tempoMap } from '@/engine/timeline';
import { useStudio } from '@/runtime';
import { describeSong, levels, timeLabel } from '@/screens/model';
import { FocusPractice, openSong, PieceHeading, practice, usePath } from '@/screens/pieces';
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

function useLessonUnlock({ locked, completed }: ReturnType<typeof usePath>) {
  const ready = useStudio(s => s.ready);
  const observed = useRef<Set<string> | null>(null);
  const [unlocked, setUnlocked] = useState<string>();
  // Compare visible visits, not background checkpoints. Placement can change without earning a lesson.
  useFocusEffect(useCallback(() => {
    const before = observed.current;
    observed.current = ready ? locked : null;
    const earned = ready && before ? stops.find(({ song, index }) =>
      index > 0 && before.has(song.id) && !locked.has(song.id) && !completed.has(song.id)
        && completed.has(curriculum[index - 1].id)) : undefined;
    setUnlocked(earned?.song.id);
  }, [completed, locked, ready]));
  return unlocked;
}

function Stop({ song, index, duration, locked, done, current, unlocked }: {
  song: Song; index: number; duration: string; locked: boolean; done: boolean; current: boolean; unlocked: boolean;
}) {
  const { colors, motion } = useTheme();
  const accent = current ? colors.cyan : done ? colors.success : colors.muted;
  const state = locked ? 'Locked' : done ? 'Complete' : 'Available';
  const status = unlocked ? 'Just unlocked' : current ? done ? 'Review' : 'Next for you' : state;
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ alignItems: 'center' }}>
        <Animated.View key={unlocked ? 'new' : 'known'}
          entering={unlocked && motion === 'full' ? ZoomIn.duration(motionTokens.expressive) : undefined}
          style={{
            minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 40,
            paddingHorizontal: 8, paddingVertical: 4,
            backgroundColor: current ? colors.cyan : done ? `${colors.success}20` : colors.surface,
          }}>
          {locked ? <LockKeyhole size={16} color={accent} />
            : done ? <Check size={20} color={current ? colors.bg : accent} />
              : <AppText variant="label" color={current ? colors.bg : accent}>{index + 1}</AppText>}
        </Animated.View>
        {index < curriculum.length - 1 && (
          <View style={{ width: 2, flex: 1, backgroundColor: done ? colors.success : colors.divider }} />
        )}
      </View>
      <View style={[ui.grow, { paddingBottom: 16 }]}>
        <PressTarget
          accessibilityLabel={`Lesson ${index + 1}: ${song.title}. ${state}`}
          accessibilityHint={locked ? `First, complete ${curriculum[index - 1].title}.` : song.metadata.objective}
          accessibilityState={{ disabled: locked }} disabled={locked} onPress={() => openSong(song.id)}
          style={[ui.label, { opacity: 1 }, current && { borderRadius: 18, padding: 18, backgroundColor: colors.raised }]}
        >
          <AppText variant="meta" color={accent} accessibilityLiveRegion={unlocked ? 'polite' : 'none'}>
            {status} · {duration} at tempo
          </AppText>
          <View style={ui.row}>
            <AppText style={ui.grow} color={current ? colors.primarySoft : locked ? colors.secondary : colors.text}
              variant="heading">{song.title}</AppText>
            {!locked && <ChevronRight size={18} color={accent} />}
          </View>
          {!current && <Caption>{locked ? song.metadata.skills?.join(' · ') : song.metadata.objective}</Caption>}
        </PressTarget>
      </View>
    </View>
  );
}

export default function Learn() {
  const { colors } = useTheme();
  const path = usePath();
  const { latest, completed, locked } = path;
  const unlocked = useLessonUnlock(path);
  const recommended = useStudio(s => s.recommended);
  const count = curriculum.filter(song => completed.has(song.id)).length;
  const current = stops.findIndex(stop => stop.song.id === recommended?.id);
  const moduleTitle = stops.slice(0, current + 1).reverse().find(stop => stop.module)?.module;
  const resume = recommended && latest.get(recommended.id)?.completed === false;
  return (
    <Page tab wide>
      <Heading title="Learning path" subtitle={`${count} of ${curriculum.length} lessons complete`} action={(
        <ProgressRing value={count / curriculum.length} label="Completed lessons" size={56} stroke={5}>
          {count ? <Check size={20} color={colors.primary} /> : <Route size={20} color={colors.secondary} />}
        </ProgressRing>
      )} />
      <Columns tab first={(
        <Reveal style={ui.stack}>
          {recommended && (
            <>
              <PieceHeading song={recommended} eyebrow={[
                recommended.metadata.difficulty && levels[recommended.metadata.difficulty], moduleTitle,
              ].filter(Boolean).join(' · ')} />
              <AppText color={colors.text}>{recommended.metadata.objective}</AppText>
              <Button
                icon={<Play size={18} color={colors.bg} fill={colors.bg} />}
                label={resume ? 'Continue' : completed.has(recommended.id) ? 'Replay' : 'Start lesson'}
                onPress={() => practice(recommended.id, resume ? { resume: '1' } : { mode: 'wait' })}
              />
            </>
          )}
          <Caption>Finish a full lesson with at least 85% accuracy to unlock the next one. Practice sections at your own pace.</Caption>
          <FocusPractice lessonsOnly />
        </Reveal>
      )} second={(
        <Reveal delay={60}>
          {stops.map(({ song, index, duration, module }) => (
            <View key={song.id}>
              {module && (
                <View style={[ui.label, { marginBottom: 16, marginTop: index ? 16 : 0 }]}>
                  <AppText variant="meta" color={colors.primary}>CHAPTER {modules.findIndex(([, name]) => name === module) + 1}</AppText>
                  <AppText variant="title">{module}</AppText>
                </View>
              )}
              <Stop
                song={song} index={index} duration={duration} done={completed.has(song.id)}
                locked={locked.has(song.id)} current={index === current} unlocked={song.id === unlocked}
              />
            </View>
          ))}
        </Reveal>
      )} />
    </Page>
  );
}
