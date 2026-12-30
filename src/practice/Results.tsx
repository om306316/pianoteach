import { ChartNoAxesColumn, Play, RotateCcw, Sparkle } from 'lucide-react-native';
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import {
  academyChallenges, academyExercise, academyLesson, assessAttempt, lessonPassed, starsFor, type ResolvedExercise,
} from '@/academy/content';
import { lessonTasks, type CourseProgress } from '@/academy/progress';
import { noteName, type LessonSnapshot, type Mistake, type SkillMetrics, type Song } from '@/contracts';
import { AppText, Button, motionTokens, Phraseprint, ProgressRing, Reveal, useTheme } from '@/design';
import { timingSpread } from '@/engine/feedback';
import { goal, skillsFor, Stars, useCourse } from '@/screens/academy';
import { LessonScore } from '@/screens/AcademySongs';
import { attempts, measureLabel, timeLabel } from '@/screens/model';
import { SkillBar } from '@/screens/pieces';
import { Caption, Columns, Heading, Page, Section, SectionHeader, ui } from '@/screens/ui';
import { modes } from './Controls';
import type { PlayOptions, Run } from './session';

interface Props {
  song: Song;
  run: Run;
  snapshot: LessonSnapshot;
  diagnostic: boolean;
  busy: boolean;
  onBack: () => void;
  onRestart: (options: PlayOptions) => void;
  onProgress: () => void;
  onCourse?: (destination: 'path' | { lesson: string } | { exercise: string } | { edition: string }) => void;
  children?: ReactNode;
}

const Digits = Animated.createAnimatedComponent(TextInput);

function Score({ accuracy, celebrate }: { accuracy: number; celebrate: boolean }) {
  const { colors, motion, type } = useTheme();
  const { fontScale, width } = useWindowDimensions();
  const reveal = useSharedValue(motion === 'full' ? 0 : 1);
  useEffect(() => {
    reveal.set(motion === 'full' ? withTiming(1, { duration: motionTokens.celebration }) : 1);
  }, [motion, reveal]);
  // Keep the count-up on the UI thread. TalkBack gets the final value immediately, just once.
  const digits = useAnimatedProps(() => {
    const text = `${Math.round(reveal.get() * accuracy)}%`;
    return { text, defaultValue: text };
  });
  const sparks = useAnimatedStyle(() => ({
    opacity: Math.sin(reveal.get() * Math.PI),
    transform: [{ scale: 0.8 + reveal.get() * 0.45 }],
  }));
  const label = `${Math.round(accuracy)}% accuracy`;
  const size = Math.round(136 * Math.max(1, fontScale));
  if (fontScale > 1.5 || width < 320) {
    return (
      <AppText variant="display" color={colors.primary} style={ui.numbers}
        accessibilityRole="progressbar" accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(accuracy) }}>
        {label}
      </AppText>
    );
  }
  return (
    <View>
      <ProgressRing size={size} stroke={8} value={accuracy / 100} label={label} color={celebrate ? colors.success : colors.primary}>
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ alignItems: 'center' }}>
          {motion === 'full' ? (
            <Digits
              editable={false} focusable={false} underlineColorAndroid="transparent" animatedProps={digits}
              style={[type.hero, ui.numbers, styles.score, { width: size - 20, color: colors.text }]}
            />
          ) : <AppText variant="hero" style={ui.numbers}>{Math.round(accuracy)}%</AppText>}
          <AppText variant="meta" color={colors.primarySoft}>note accuracy</AppText>
        </View>
      </ProgressRing>
      {celebrate && motion === 'full' && (
        <Animated.View pointerEvents="none" importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, sparks]}>
          <Sparkle color={colors.amber} fill={colors.amber} size={16} style={{ position: 'absolute', right: 0 }} />
          <Sparkle color={colors.primarySoft} size={12} style={{ position: 'absolute', left: 0, bottom: 8 }} />
          <Sparkle color={colors.violetText} size={10} style={{ position: 'absolute', left: 8, top: 4 }} />
        </Animated.View>
      )}
    </View>
  );
}

function focusMistake(mistakes: Mistake[]) {
  // Late but accepted notes in Wait for Me shouldn't displace a missed pitch or chord.
  const notes = mistakes.filter(m => m.kind !== 'timing');
  const bars = new Map<number, Mistake[]>();
  for (const mistake of notes.length ? notes : mistakes) {
    const group = bars.get(mistake.measure) ?? [];
    group.push(mistake);
    bars.set(mistake.measure, group);
  }
  return [...bars.values()].sort((a, b) => b.length - a.length)[0]?.[0];
}

function guidance(mistake: Mistake) {
  const target = mistake.expected.map(noteName).join(' · ') || 'the target';
  switch (mistake.kind) {
    case 'chord': return `Prepare ${target} and press the keys together.`;
    case 'hold': return `Hold ${target} through its full length.`;
    case 'overhold': return `Release ${target} sooner. Clear the pedal as the note ends.`;
    case 'miss': return `Find ${target} before its beat arrives.`;
    case 'octave': return `Use middle C to check the octave of ${target}.`;
    case 'extra': return `Play only ${target}. Let the other fingers rest.`;
    case 'timing': return `${target} was ${(mistake.deviationMs ?? 0) < 0 ? 'early' : 'late'}. Count the pulse out loud and land on the beat.`;
    case 'pitch': return mistake.actual === undefined ? `Locate ${target} before playing.`
      : `Aim for ${target} instead of ${noteName(mistake.actual)}.`;
  }
}

function Part({ label, hits, absent, color }: {
  label: string; hits: SkillMetrics['left']; absent: boolean; color?: string;
}) {
  if (!absent || hits.attempts) return <SkillBar label={label} hits={hits} color={color} />;
  return (
    <View style={ui.wrap}>
      <AppText variant="label" style={ui.cell}>{label}</AppText>
      <Caption>Not applicable</Caption>
    </View>
  );
}

function Breakdown({ snapshot, run }: Pick<Props, 'snapshot' | 'run'>) {
  const { colors } = useTheme();
  const { metrics: m } = snapshot;
  const { hand, mode } = run.options;
  const assigned = m.left.attempts + m.right.attempts;
  const spread = timingSpread(m);
  // Completed lessons grade every assigned target and every chord, including misses.
  const covered = snapshot.index > 0 && assigned >= snapshot.index && assigned === attempts(m) - m.extras;
  return (
    <Reveal delay={motionTokens.fast} style={ui.stack}>
      <SectionHeader title="Session breakdown" />
      <SkillBar label="Note accuracy" hits={{ correct: m.correct, attempts: attempts(m) }} />
      <Part label="Left hand" hits={m.left} absent={covered || hand === 'right'} color={colors.violet} />
      <Part label="Right hand" hits={m.right} absent={covered || hand === 'left'} />
      <Part label="Chords" hits={m.chords} absent={covered || hand === 'melody'} color={colors.blue} />
      <SkillBar label="Timing" hits={m.timing} color={colors.blue} />
      {spread !== undefined && (
        <Caption>Timing consistency · {Math.round(spread)} ms spread. A smaller spread means a steadier pulse.</Caption>
      )}
      <Caption>
        {mode === 'wait' ? 'Wait for Me accepts late notes. Timing shows how often you played on the beat.'
          : 'Timing measures played notes against the beat. Missed notes count toward note accuracy.'}
      </Caption>
      {m.earlyReleases > 0 && (
        <Caption color={colors.amber}>
          {m.earlyReleases} early {m.earlyReleases === 1 ? 'release' : 'releases'} · Hold each note for its full length.
        </Caption>
      )}
      {!!m.observations?.overholds && (
        <Caption color={colors.amber}>Held too long · {m.observations.overholds}. Lift on the written release.</Caption>
      )}
    </Reveal>
  );
}

function Award({ earned, id }: { earned: CourseProgress['earned']; id: string }) {
  const { colors } = useTheme();
  const gain = earned.gains.get(id);
  if (gain === undefined) return null;
  return (
    <AppText variant="label" color={colors.violetText} accessibilityLiveRegion="polite">
      {gain ? `+${gain} XP` : 'Best score kept · no new XP'} · {earned.xp} XP total
    </AppText>
  );
}

function SongResult({ song, run, snapshot }: Pick<Props, 'song' | 'run' | 'snapshot'>) {
  const { earned } = useCourse();
  const record = earned.records.get(song.id);
  if (!record || !earned.gains.has(run.id)) return null;
  return (
    <View style={ui.group}>
      <Stars count={starsFor(snapshot.metrics.accuracy)} />
      <Award earned={earned} id={run.id} />
      <Caption>Personal best · {Math.round(record.accuracy)}% on the full score</Caption>
    </View>
  );
}

function AcademyResult({ resolved, run, busy, onCourse }: Pick<Props, 'run' | 'busy' | 'onCourse'> & { resolved: ResolvedExercise }) {
  const { colors } = useTheme();
  const path = useCourse();
  const { exercise } = resolved;
  const lesson = academyLesson(exercise.lesson)!;
  const result = path.results.get(run.id);
  if (!result) return <Caption>Waiting for this attempt to be saved.</Caption>;
  const assessment = lesson.assessment === exercise.id;
  const passed = assessment ? lessonPassed(lesson, result) : result.passed;
  const challenge = academyChallenges().find(c => c.exercise === exercise.id);
  const tasks = lessonTasks(lesson);
  const next = academyExercise(tasks[tasks.indexOf(exercise.id) + 1]);
  const best = path.best.get(exercise.id);
  return (
    <Section>
      <View style={ui.wrap}>
        <AppText variant="heading">{passed ? assessment ? 'Lesson complete' : 'Exercise complete' : 'Try again'}</AppText>
        <Stars count={result.stars} />
      </View>
      <Award earned={path.earned} id={run.id} />
      {best && <Caption>Personal best · {Math.round(best.accuracy)}% on a passing attempt</Caption>}
      <View style={ui.label}>
        {result.results.map(({ criterion, met }, i) => (
          <Caption key={i} color={met ? colors.success : colors.amber}>{met ? 'Met' : 'Focus'} · {goal(criterion)}</Caption>
        ))}
      </View>
      {passed && result.stars > 0 && challenge && <AppText color={colors.cyan}>Challenge complete · {challenge.title}</AppText>}
      {assessment && passed && result.stars > 0 && (
        <View style={ui.group}>
          <AppText variant="label" color={colors.cyan}>{skillsFor(exercise.skills)}</AppText>
          {lesson.completion.learned.map(t => <Caption key={t}>{t}</Caption>)}
          <AppText>{lesson.completion.next}</AppText>
        </View>
      )}
      {(!passed || !result.stars) && (
        <View style={ui.group}>
          {passed && <Caption color={colors.amber}>Completed without a star. Reach 60% to earn the first one.</Caption>}
          {assessment && !passed && lesson.mastery && <Caption>This challenge needs {lesson.mastery} stars.</Caption>}
          <AppText>{assessment ? lesson.completion.practiseMore : exercise.hints[0]}</AppText>
        </View>
      )}
      {passed && assessment && path.current && <Button label={`Next lesson: ${path.current.title}`} disabled={busy}
        onPress={() => onCourse?.({ lesson: path.current!.id })} />}
      {passed && !assessment && next && <Button label={`Next: ${next.title}`} disabled={busy}
        onPress={() => onCourse?.({ exercise: next.id })} />}
      {passed && <LessonScore exercise={exercise} disabled={busy} onOpen={edition => onCourse?.({ edition })} />}
      <Button label="Back to Academy" variant="secondary" disabled={busy} onPress={() => onCourse?.('path')} />
    </Section>
  );
}

export function Results({ song, run, snapshot, diagnostic, busy, onBack, onRestart, onProgress, onCourse, children }: Props) {
  const { colors } = useTheme();
  const { options } = run;
  const { metrics, elapsedMs } = snapshot;
  const course = run.study === 'graded' ? run.academy : undefined;
  if (options.mode === 'demo') {
    const lesson = course && academyLesson(course.exercise.lesson);
    const guided = lesson?.demo.exercise === song.id && lesson.guided[0].exercise;
    return (
      <Page>
        <Heading title="Demo complete" subtitle={song.title} onBack={onBack} />
        <Reveal style={ui.stack}>
          <Phraseprint song={song} size={120} />
          <AppText variant="display">Your turn</AppText>
          <Caption>Listen only · no score or practice time recorded.</Caption>
        </Reveal>
        {children}
        <Button label={guided ? 'Start guided practice' : 'Practice this part'} busy={busy} icon={<Play color={colors.bg} size={18} />}
          onPress={() => course ? onCourse?.({ exercise: guided || song.id }) : onRestart({ ...options, mode: 'wait' })} />
      </Page>
    );
  }

  const issue = focusMistake(metrics.mistakes);
  const measured = attempts(metrics) > 0;
  const grade = course && assessAttempt(course, snapshot);
  const success = grade ? grade.passed && grade.stars > 0 : measured && metrics.accuracy >= 85 && !diagnostic;
  const headline = diagnostic ? 'USB check · Not saved' : run.study === 'rehearsal' ? 'Free practice · Not saved' : !measured ? 'No scored notes'
    : grade ? success ? 'Goal reached' : 'Keep practising'
    : metrics.correct === attempts(metrics) ? 'Every note matched!' : success ? 'Nicely played!' : 'One step at a time';
  return (
    <Page wide>
      <Heading title="Practice complete" subtitle={song.title} onBack={onBack} action={<Phraseprint song={song} size={48} />} />
      <Columns first={(
        <>
          <Reveal style={ui.stack}>
            <View style={[ui.wrap, styles.summary]}>
              {measured && <Score accuracy={metrics.accuracy} celebrate={success} />}
              <View style={[ui.cell, ui.group]}>
                <Caption color={colors.primarySoft}>{modes[options.mode]} · {timeLabel(elapsedMs)}</Caption>
                <AppText variant="display">{headline}</AppText>
              </View>
            </View>
            {measured ? (
              <AppText variant="label" style={ui.numbers}>
                {metrics.correct} correct · {metrics.wrong} wrong · {metrics.missed} missed · {metrics.extras} extra
              </AppText>
            ) : <Caption>Accuracy · Not measured</Caption>}
          </Reveal>
          <View style={ui.stack}>
            {children}
            {course && <AcademyResult resolved={course} run={run} busy={busy} onCourse={onCourse} />}
            {!diagnostic && !run.study && <SongResult song={song} run={run} snapshot={snapshot} />}
            <Button label="Play again" disabled={busy} icon={<RotateCcw color={colors.bg} size={18} />}
              onPress={() => onRestart(options)} />
            {issue && (
              <Reveal delay={motionTokens.fast}>
                <Section>
                  <View style={ui.label}>
                    <AppText variant="heading" color={colors.amber}>
                      {issue.kind === 'timing' ? 'Timing to revisit' : 'Notes to revisit'}
                    </AppText>
                    {issue.kind === 'timing' && metrics.timing.attempts > 0 && (
                      <Caption>On the beat · {metrics.timing.correct} of {metrics.timing.attempts} {metrics.timing.attempts === 1 ? 'attack' : 'attacks'}</Caption>
                    )}
                  </View>
                  <AppText>{guidance(issue)}</AppText>
                  {run.study !== 'graded' && (
                    <Button label={`Repeat measure ${measureLabel(song, issue.measure)}`} variant="secondary" disabled={busy}
                      onPress={() => onRestart({ ...options, mode: 'wait', fromMeasure: issue.measure, toMeasure: issue.measure })} />
                  )}
                </Section>
              </Reveal>
            )}
            {!diagnostic && <Button label="View progress" variant="ghost" disabled={busy}
              icon={<ChartNoAxesColumn color={colors.primarySoft} size={18} />} onPress={onProgress} />}
          </View>
        </>
      )} second={<Breakdown snapshot={snapshot} run={run} />} />
    </Page>
  );
}

const styles = StyleSheet.create({
  score: { fontFamily: 'Manrope', padding: 0, textAlign: 'center' },
  summary: { justifyContent: 'center', gap: 16 },
});
