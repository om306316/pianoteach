import { ChevronRight } from 'lucide-react-native';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { exerciseMeasure } from '@/academy/attempts';
import { academyExercises, academyLesson, type AcademyExercise, type AcademySource } from '@/academy/content';
import { AppText, Button, PressTarget, useTheme } from '@/design';
import { statedHandMode } from '@/import/provenance';
import { eligibleProvenance, findArrangement, levelAndHands, partSkill } from '@/repertoire';
import { useStudio } from '@/runtime';
import { lockReason, openLesson, useCourse } from './academy';
import { openSong } from './pieces';
import { useScoreCheck } from './repertoire';
import { Caption, ui } from './ui';

type Edition = Extract<AcademySource, { kind: 'arrangement' }>;

function range(id: string, { from, to }: Edition) {
  const first = exerciseMeasure(id, 1);
  const bars = from === to ? `Measure ${first}` : `Measures ${first}–${exerciseMeasure(id, to - from + 1)}`;
  return first === '0' ? `${bars} (including pickup)` : bars;
}

interface ScoreProps {
  children?: ReactNode;
  disabled?: boolean;
  onOpen?: (edition: string) => void;
}

function SourceEdition({ id, source, children, disabled, onOpen = openSong }: ScoreProps & { id: string; source: Edition }) {
  const { colors } = useTheme();
  const check = useScoreCheck(source.arrangement);
  const found = findArrangement(source.arrangement);
  if (!found || check?.state !== 'bundled') {
    return <Caption color={colors.amber}>{found && !check ? 'Checking the lesson score…'
      : check?.error ?? 'The edition for this exercise is unavailable on this device.'}</Caption>;
  }
  const { song, arrangement } = found;
  return (
    <>
      {children}
      <View style={ui.label}>
        <Caption color={colors.violetText}>{range(id, source)} · {arrangement.title} · {levelAndHands(arrangement)}</Caption>
        <Button variant="ghost" label={`Open full edition: ${song.title}`} disabled={disabled}
          accessibilityHint="Set up a separate Library run. Your exercise does not count as a song pass."
          onPress={() => onOpen(arrangement.id)} />
      </View>
    </>
  );
}

export function LessonScore({ exercise, ...props }: ScoreProps & { exercise: AcademyExercise }) {
  return exercise.source.kind === 'arrangement' ? <SourceEdition id={exercise.id} source={exercise.source} {...props} /> : props.children;
}

export function AcademyLinks({ id }: { id: string }) {
  const { colors } = useTheme();
  const path = useCourse();
  const check = useScoreCheck(id);
  const edition = findArrangement(id)?.arrangement;
  const own = useStudio(s => edition ? undefined : s.songs.find(song => song.id === id));
  const [expanded, setExpanded] = useState(false);
  const hand = useMemo(() => edition ? edition.handsStatus !== 'unknown' ? edition.handMode : undefined
    : own && eligibleProvenance(own) ? statedHandMode(own) : undefined, [edition, own]);
  if (edition && check?.state !== 'bundled' && check?.state !== 'cached') return null;

  // One entry per lesson, starting with the first unearned task for this exact edition.
  const tasks = new Map<string, AcademyExercise>();
  if (edition && check?.state === 'bundled') {
    for (const task of academyExercises()) {
      if (task.source.kind !== 'arrangement' || task.source.arrangement !== id) continue;
      const previous = tasks.get(task.lesson);
      if (!previous || path.earned.records.has(previous.id)) tasks.set(task.lesson, task);
    }
  }
  const lessons = [...tasks.keys()].map(key => academyLesson(key)!);
  const tag = partSkill(hand);
  const skill = tag && path.skills.get(tag);
  if (!lessons.length && skill) {
    const next = skill.lessons.find(l => !path.passed.has(l.id)) ?? skill.lessons[0];
    if (next) lessons.push(next);
  }
  if (!lessons.length) return null;
  const priority = (key: string) => !path.available.has(key) ? 2 : path.passed.has(key) ? 1 : 0;
  lessons.sort((a, b) => priority(a.id) - priority(b.id));
  return (
    <View style={ui.group}>
      {(expanded ? lessons : lessons.slice(0, 1)).map(lesson => {
        const task = tasks.get(lesson.id);
        const locked = !path.available.has(lesson.id);
        const status = locked ? 'Locked' : path.passed.has(lesson.id) ? 'Review' : 'Available';
        const detail = task?.source.kind === 'arrangement' && edition
          ? `This edition · ${range(task.id, task.source)} · ${task.practice.hand === 'both' ? 'both hands' : `${task.practice.hand} hand`}`
          : `${skill?.skill.name} · Skill practice on a different score`;
        return (
          <PressTarget key={lesson.id} accessibilityLabel={`Academy: ${lesson.title}. ${status}`}
            accessibilityHint={locked ? lockReason(lesson, path) : detail} onPress={() => openLesson(lesson.id, task?.id)}
            style={[ui.row, { padding: 14, borderRadius: 16, backgroundColor: colors.selection }]}>
            <View style={[ui.grow, ui.label]}>
              <AppText variant="meta" color={colors.violetText}>Academy · {status}</AppText>
              <AppText variant="heading">{lesson.title}</AppText>
              <Caption>{detail}</Caption>
            </View>
            <ChevronRight size={18} color={colors.primarySoft} />
          </PressTarget>
        );
      })}
      {lessons.length > 1 && <Button label={expanded ? 'Show fewer lessons' : `All ${lessons.length} lessons for this edition`}
        variant="ghost" onPress={() => setExpanded(!expanded)} />}
    </View>
  );
}
