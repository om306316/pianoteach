import { router, useLocalSearchParams } from 'expo-router';
import { ChevronRight, Play } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { exerciseIndex, exerciseMeasure } from '@/academy/attempts';
import {
  academyChallenges, academyExercise, academyLesson, academyWorld, exerciseOptions, type AcademyLesson,
} from '@/academy/content';
import { pendingTask, type CourseProgress } from '@/academy/progress';
import { AppText, Button, Card, Chip, Reveal, useTheme } from '@/design';
import { modes } from '@/practice/Controls';
import { useStudio } from '@/runtime';
import { goal, lockReason, openLesson, skillsFor, Stars, useCourse } from '@/screens/academy';
import { LessonScore } from '@/screens/AcademySongs';
import { bpm } from '@/screens/model';
import { practice } from '@/screens/pieces';
import { back, Caption, Columns, Heading, Meter, Page, SectionHeader, ui } from '@/screens/ui';

const sections = ['Discover', 'Demo', 'Guided', 'Practice', 'Assessment'] as const;
type Step = typeof sections[number];

function Exercise({ id, path, prompt, hint, assessment }: {
  id: string; path: CourseProgress; prompt?: string; hint?: string; assessment?: boolean;
}) {
  const { colors } = useTheme();
  const source = useStudio(s => s.preferences.source);
  const [help, setHelp] = useState(false);
  const exercise = academyExercise(id)!;
  const info = exerciseIndex.get(id)!;
  const options = exerciseOptions(exercise);
  const last = path.latest.get(id);
  const best = path.best.get(id);
  const resume = last && !last.completed;
  const challenge = academyChallenges().find(c => c.exercise === id);
  const part = options.hand === 'both' ? 'All written notes' : `${options.hand} hand`;
  const incompatible = source === 'microphone' && !info.microphone;
  return (
    <Card tone={assessment ? 'hero' : 'surface'} style={ui.stack}>
      <View style={ui.group}>
        <Caption color={colors.cyan}>{challenge ? `Challenge · ${challenge.title}` : `${info.targets} ${info.targets === 1 ? 'key' : 'keys'} to play`}</Caption>
        <AppText variant="title">{exercise.title}</AppText>
        <AppText>{prompt ?? exercise.prompt}</AppText>
        {prompt && prompt !== exercise.prompt && <Caption>{exercise.prompt}</Caption>}
        {challenge && <Caption>{challenge.description}</Caption>}
        <Caption>{modes[options.mode]} · {part} · {bpm(info.tempo)} BPM · {options.countInBeats} count-in beats</Caption>
        {'backing' in info && <Caption>To hear the {info.backing} hand, use Touch or MIDI. In Practice controls → Playback, choose App piano and turn on Hear other hand. Only your part is scored.</Caption>}
        {options.strictHold && <Caption color={colors.amber}>Hold each key for at least its written length.</Caption>}
        {options.assessRelease && <Caption color={colors.amber}>Release on time. Both short and overlong holds count as mistakes. Clear the pedal.</Caption>}
        {exercise.input && <Caption>{exercise.input}</Caption>}
      </View>
      <View style={ui.label}>
        <AppText variant="label" color={colors.primarySoft}>Your goal</AppText>
        {exercise.criteria.map((c, i) => <Caption key={i}>{goal(c)}</Caption>)}
        {best && <View style={ui.wrap}><Stars count={best.stars} /><Caption>Best pass · {Math.round(best.accuracy)}%</Caption></View>}
        {last?.completed && !path.results.get(last.id)?.passed && <Caption color={colors.amber}>Try again · {Math.round(last.metrics.accuracy)}% last time</Caption>}
      </View>
      {help && <View style={ui.group}>{[...new Set([hint, ...exercise.hints])].map(t => t && <AppText key={t}>{t}</AppText>)}</View>}
      {resume && <Meter label="Exercise progress" value={last.progress} />}
      <LessonScore exercise={exercise}>
        {incompatible ? (
          <>
            <Caption color={colors.amber}>This exercise needs Touch or MIDI. The microphone cannot verify chords, overlaps, pedal or exact releases.</Caption>
            <Button label="Choose input" onPress={() => router.push('/devices')} />
          </>
        ) : (
          <Button label={resume ? `Resume at measure ${exerciseMeasure(id, last.measure)}` : assessment ? 'Start assessment' : last ? 'Try again' : 'Play exercise'}
            accessibilityLabel={`${resume ? 'Resume' : assessment ? 'Start assessment' : 'Play'}: ${exercise.title}`}
            icon={<Play size={18} color={colors.bg} fill={colors.bg} />}
            onPress={() => practice(id, resume ? { resume: '1' } : {})} />
        )}
        <View style={ui.wrap}>
          <Button label={help ? 'Hide hints' : 'Show hints'} variant="secondary" onPress={() => setHelp(!help)} />
          <Button label="Hear it" variant="ghost" onPress={() => practice(id, { mode: 'demo' })} />
          <Button label="Free practice" variant="ghost" onPress={() => practice(id, { free: '1' })} />
          {resume && !incompatible && <Button label="New attempt" variant="ghost" onPress={() => practice(id)} />}
        </View>
      </LessonScore>
    </Card>
  );
}

function Lesson({ lesson, path, task }: { lesson: AcademyLesson; path: CourseProgress; task?: string }) {
  const { colors } = useTheme();
  const world = academyWorld(lesson.world)!;
  const locked = !path.available.has(lesson.id);
  const [step, setStep] = useState<Step>(() => {
    const id = task ?? pendingTask(lesson, path);
    return id === lesson.assessment ? 'Assessment' : id && lesson.practice.includes(id) ? 'Practice'
      : lesson.guided.some(g => g.exercise === id) ? 'Guided' : 'Discover';
  });
  const next = sections[sections.indexOf(step) + 1];
  const best = path.best.get(lesson.assessment);
  const { teach, demo } = lesson;
  return (
    <Page wide key={step}>
      <Heading title={lesson.title} onBack={back}
        subtitle={`${world.title} · ${lesson.kind === 'boss' ? 'Boss' : `Level ${lesson.order}`} · ${lesson.estimatedMinutes} min`}
        action={best && <Stars count={best.stars} />} />
      {locked ? (
        <Card style={ui.stack}>
          <AppText variant="title">Lesson locked</AppText>
          <AppText>{lesson.description}</AppText>
          <Caption>{lockReason(lesson, path)}</Caption>
          {path.current && <Button label={`Continue: ${path.current.title}`} onPress={() => openLesson(path.current!.id)} />}
        </Card>
      ) : (
        <>
          <View style={ui.wrap}>
            {sections.map((name, i) => <Chip key={name} label={`${i + 1} · ${name}`} selected={name === step} onPress={() => setStep(name)} />)}
          </View>
          <Reveal style={ui.sections}>
            {step === 'Discover' && <Columns first={(
              <>
                <Card tone="hero" style={ui.stack}>
                  <AppText variant="title">{teach.summary}</AppText>
                  <Caption color={colors.cyan}>{skillsFor(lesson.skills)}</Caption>
                  {lesson.objectives.map(t => <AppText key={t}>{t}</AppText>)}
                </Card>
                <SectionHeader title="Remember" />
                {teach.facts.map(t => <AppText key={t} color={colors.primarySoft}>{t}</AppText>)}
              </>
            )} second={<View style={ui.stack}>{teach.paragraphs.map(t => <AppText key={t}>{t}</AppText>)}</View>} />}
            {step === 'Demo' && (
              <Card tone="hero" style={ui.stack}>
                <SectionHeader title="Watch the keys" subtitle={demo.score ? 'Keyboard and sheet music' : 'Keyboard and falling notes'} />
                <AppText variant="title" color={colors.cyan}>{demo.keys.join(' · ')}</AppText>
                {demo.directions.map(t => <AppText key={t}>{t}</AppText>)}
                <LessonScore exercise={academyExercise(demo.exercise)!}>
                  <Button label="Watch demo" icon={<Play size={18} color={colors.bg} />} onPress={() => practice(demo.exercise, { mode: 'demo' })} />
                  <Caption>Press Play on the piano. This demonstration never counts as an attempt.</Caption>
                </LessonScore>
              </Card>
            )}
            {step === 'Guided' && lesson.guided.map(g => (
              <Exercise key={g.exercise} id={g.exercise} prompt={g.prompt} hint={g.hint} path={path} />
            ))}
            {step === 'Practice' && lesson.practice.map(id => <Exercise key={id} id={id} path={path} />)}
            {step === 'Assessment' && (
              <>
                <Caption>Meet every goal to finish. Stars start at 60%, 75% and 90% accuracy.
                  {lesson.mastery ? ` This challenge needs ${lesson.mastery} stars.` : ' You can retry to improve your best.'}</Caption>
                <Exercise id={lesson.assessment} path={path} assessment />
              </>
            )}
            {next && <Button label={`Next: ${next}`} variant={step === 'Discover' ? 'primary' : 'secondary'}
              icon={<ChevronRight color={step === 'Discover' ? colors.bg : colors.primarySoft} size={18} />} onPress={() => setStep(next)} />}
            {step !== 'Discover' && step !== 'Demo' && <Caption>Free practice lets you slow down or repeat bars. It never changes your score or saved attempt.</Caption>}
          </Reveal>
        </>
      )}
    </Page>
  );
}

export default function LessonPage() {
  const { id, exercise } = useLocalSearchParams();
  const path = useCourse();
  const lesson = typeof id === 'string' && academyLesson(id);
  if (!lesson) return <Page><Heading title="Lesson unavailable" onBack={back} /><Button label="Open Academy" onPress={() => router.dismissTo('/learn')} /></Page>;
  const task = typeof exercise === 'string' && lesson.exercises.includes(exercise) ? exercise : undefined;
  return <Lesson key={`${id}:${task}`} lesson={lesson} path={path} task={task} />;
}
