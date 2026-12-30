import { router, useFocusEffect } from 'expo-router';
import { Check, ChevronRight, Crown, LockKeyhole, Play, Route } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { academyLesson, academyLessons, academyWorld, academyWorlds, type AcademyLesson } from '@/academy/content';
import { pendingTask, type CourseProgress } from '@/academy/progress';
import { type Song } from '@/contracts';
import { AppText, Button, Card, Chip, motionTokens, PressTarget, ProgressRing, Reveal, useTheme } from '@/design';
import { curriculum } from '@/engine';
import { tempoMap } from '@/engine/timeline';
import { useStudio } from '@/runtime';
import { lockReason, openLesson, skillsFor, Stars, useCourse } from '@/screens/academy';
import { describeSong, levels, timeLabel } from '@/screens/model';
import { FocusPractice, openSong, PieceHeading, practice, usePath } from '@/screens/pieces';
import { useImports } from '@/screens/repertoire';
import { Challenges, SkillTree, WorldSkills } from '@/screens/SkillTree';
import { Caption, Columns, Heading, Meter, Page, SectionHeader, ui } from '@/screens/ui';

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

function QuickStudies({ onAcademy }: { onAcademy: () => void }) {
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
      <Heading title="Quick studies" subtitle={`${count} of ${curriculum.length} original studies complete`} action={(
        <ProgressRing value={count / curriculum.length} label="Completed lessons" size={56} stroke={5}>
          {count ? <Check size={20} color={colors.primary} /> : <Route size={20} color={colors.secondary} />}
        </ProgressRing>
      )} />
      <Button label="Back to Academy" variant="secondary" onPress={onAcademy} />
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

function Level({ lesson, path }: { lesson: AcademyLesson; path: CourseProgress }) {
  const { colors } = useTheme();
  const current = path.current?.id === lesson.id;
  const locked = !path.available.has(lesson.id);
  const done = path.passed.has(lesson.id);
  const best = path.best.get(lesson.assessment);
  const boss = lesson.kind === 'boss';
  const status = locked ? 'Locked' : done ? best?.stars === 3 ? 'Mastered' : 'Complete' : current ? 'Up next' : 'Available';
  const color = locked ? colors.muted : done ? colors.success : boss ? colors.amber : colors.cyan;
  const Icon = locked ? LockKeyhole : boss ? Crown : done ? Check : Play;
  const label = boss ? 'Boss' : `Level ${lesson.order}`;
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ alignItems: 'center' }}>
        <View style={[ui.icon, { borderWidth: 1, borderColor: color, backgroundColor: `${color}16`, borderRadius: 24 }]}>
          <Icon size={19} color={color} />
        </View>
        {!boss && <View style={{ width: 2, flex: 1, backgroundColor: done ? colors.success : colors.divider }} />}
      </View>
      <View style={[ui.grow, { paddingBottom: 14 }]}>
        <PressTarget accessibilityLabel={`${label}: ${lesson.title}. ${status}${best ? `. ${best.stars} of 3 stars` : ''}`}
          accessibilityHint={locked ? lockReason(lesson, path) : lesson.description}
          onPress={() => openLesson(lesson.id)}
          style={[ui.group, { padding: 14, borderRadius: 14, backgroundColor: current ? colors.selection : colors.surface }]}>
          <View style={ui.row}>
            <AppText variant="meta" color={color} style={ui.grow}>{label} · {status} · {lesson.estimatedMinutes} min</AppText>
            <ChevronRight size={18} color={color} />
          </View>
          <AppText variant="heading" color={locked ? colors.secondary : colors.text}>{lesson.title}</AppText>
          {best ? <Stars count={best.stars} /> : <Caption>{locked ? skillsFor(lesson.skills) : lesson.description}</Caption>}
        </PressTarget>
      </View>
    </View>
  );
}

function Academy({ onStudies }: { onStudies: () => void }) {
  const { colors } = useTheme();
  const imports = useImports();
  const path = useCourse();
  const [view, setView] = useState<'Levels' | 'Skill tree' | 'Challenges'>('Levels');
  const [selected, setSelected] = useState<string>();
  const worlds = academyWorlds();
  const { current, passed } = path;
  const world = academyWorld(selected ?? current?.world ?? worlds.at(-1)!.id)!;
  const count = world.lessons.filter(id => passed.has(id)).length;
  const focus = current?.world === world.id ? current : academyLessons(world.id).find(l => path.available.has(l.id) && !passed.has(l.id));
  const task = focus && pendingTask(focus, path);
  const total = academyLessons().length;
  return (
    <Page key={view} tab wide={view !== 'Skill tree'}>
      <Heading title="Learning path" subtitle={`KeyFlow Academy · ${passed.size} of ${total} lessons complete`} action={(
        <ProgressRing value={passed.size / total} label="Academy progress" size={56} stroke={5}>
          <Route size={20} color={colors.primary} />
        </ProgressRing>
      )} />
      <View style={ui.group}>
        <AppText variant="label" color={colors.violetText}>{path.earned.xp} XP · {path.stars} of {3 * total} lesson stars</AppText>
        <View style={ui.wrap}>
          {(['Levels', 'Skill tree', 'Challenges'] as const).map(name =>
            <Chip key={name} label={name} selected={view === name} onPress={() => setView(name)} />)}
          <Button label="Quick studies" variant="ghost" onPress={onStudies} />
          {!!imports.length && <Button label="Learn an imported song" variant="secondary"
            onPress={() => router.navigate({ pathname: '/library', params: { source: 'imported' } })} />}
        </View>
      </View>
      {view === 'Skill tree' ? <SkillTree path={path} onSelect={id => { setSelected(id); setView('Levels'); }} />
        : view === 'Challenges' ? <Challenges path={path} /> : (
          <Columns tab first={(
            <Reveal style={ui.stack}>
              <Card tone="hero" style={ui.stack}>
                <Caption color={colors.cyan}>World {world.order} of {worlds.length} · {world.title}</Caption>
                {focus ? (
                  <>
                    <AppText variant="display">{focus.title}</AppText>
                    <AppText>{focus.description}</AppText>
                    <Button icon={<Play size={18} color={colors.bg} fill={colors.bg} />}
                      label={task ? 'Continue lesson' : 'Start lesson'} onPress={() => openLesson(focus.id, task)} />
                  </>
                ) : (
                  <>
                    <AppText variant="title">{!current ? 'Academy complete' : count === world.lessons.length ? 'World complete' : 'World locked'}</AppText>
                    <AppText>{count ? 'Revisit a level to improve your best performance.' : lockReason(academyLesson(world.lessons[0])!, path)}</AppText>
                    {current && <Button label={`Continue: ${current.title}`} onPress={() => {
                      setSelected(undefined);
                      openLesson(current.id, pendingTask(current, path));
                    }} />}
                  </>
                )}
              </Card>
              <SectionHeader title={`${count} / ${world.lessons.length} levels complete`} subtitle={world.goal} />
              <Meter value={count / world.lessons.length} label={`${world.title} progress`} animated />
              <Caption>Pass the assessment to unlock the next level. The crown marks the boss challenge.</Caption>
              <View>{world.lessons.map(id => <Level key={id} lesson={academyLesson(id)!} path={path} />)}</View>
            </Reveal>
          )} second={<WorldSkills world={world} path={path} />} />
        )}
    </Page>
  );
}

export default function Learn() {
  const [studies, setStudies] = useState(false);
  return studies ? <QuickStudies onAcademy={() => setStudies(false)} /> : <Academy onStudies={() => setStudies(true)} />;
}
