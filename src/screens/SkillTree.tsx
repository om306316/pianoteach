import { Check, ChevronRight, Crown, LockKeyhole, Music2, Trophy } from 'lucide-react-native';
import { View, useWindowDimensions } from 'react-native';

import {
  academyChallenges, academyExercise, academyLesson, academyWorlds, type AcademyWorld,
} from '@/academy/content';
import type { CourseProgress } from '@/academy/progress';
import { AppText, PressTarget, useTheme } from '@/design';
import { lockReason, openLesson, Stars } from './academy';
import { Caption, Columns, Meter, SectionHeader, ui } from './ui';

function Branch({ split, join }: { split: boolean; join?: boolean }) {
  const { colors } = useTheme();
  const line = { width: 2, height: 10, backgroundColor: colors.indigo };
  return (
    <View style={{ alignItems: 'center', flexDirection: join ? 'column-reverse' : 'column' }}>
      <View style={line} />
      {split && <View style={{ width: '50%', flexDirection: 'row', justifyContent: 'space-between',
        borderTopWidth: 2, borderColor: colors.indigo }}><View style={line} /><View style={line} /></View>}
    </View>
  );
}

export function SkillTree({ path, onSelect }: { path: CourseProgress; onSelect: (world: string) => void }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const depths = new Map<string, number>();
  const rows: AcademyWorld[][] = [];
  for (const world of academyWorlds()) {
    const depth = Math.max(-1, ...world.prerequisites.map(id => depths.get(id)!)) + 1;
    depths.set(world.id, depth);
    (rows[depth] ??= []).push(world);
  }
  return (
    <View>
      <SectionHeader title="Skill tree" subtitle="Choose a world to explore its levels. Branches can be played in either order. Finish each boss to move on." />
      {rows.map((worlds, i) => {
        const parallel = worlds.length > 1;
        const split = parallel && width >= 380 * fontScale;
        return (
          <View key={i}>
            <Branch split={split} />
            {parallel && !split && <Caption color={colors.cyan}>Parallel paths · play both in either order</Caption>}
            <View style={{ flexDirection: split ? 'row' : 'column', gap: 10 }}>
              {worlds.map(w => {
                const locked = !path.available.has(w.lessons[0]);
                const progress = w.lessons.filter(id => path.passed.has(id)).length / w.lessons.length;
                const mastered = w.lessons.every(id => path.best.get(academyLesson(id)!.assessment)?.stars === 3);
                const state = locked ? 'Locked' : mastered ? 'Mastered' : progress === 1 ? 'Complete' : 'Available';
                const color = locked ? colors.muted : mastered ? colors.amber : progress === 1 ? colors.success : colors.cyan;
                const Icon = locked ? LockKeyhole : mastered ? Crown : progress === 1 ? Check : Music2;
                const active = w.id === path.current?.world;
                return (
                  <PressTarget key={w.id} accessibilityLabel={`World ${w.order}: ${w.title}. ${state}. ${Math.round(progress * 100)}%`}
                    accessibilityHint={locked ? lockReason(academyLesson(w.lessons[0])!, path) : w.goal}
                    onPress={() => onSelect(w.id)}
                    style={[split && ui.grow, ui.group, { padding: 14, borderRadius: 14, borderWidth: 1,
                      borderColor: active ? colors.primary : colors.divider, backgroundColor: active ? colors.selection : colors.surface }]}>
                    <View style={ui.wrap}>
                      <Icon size={18} color={color} />
                      <AppText variant="meta" color={color} style={{ flexShrink: 1 }}>{w.order} · {state} · {Math.round(progress * 100)}%</AppText>
                    </View>
                    <AppText variant="heading">{w.title}</AppText>
                    <Meter value={progress} color={color} label={`${w.title} progress`} />
                  </PressTarget>
                );
              })}
            </View>
            {i < rows.length - 1 && <Branch split={split} join />}
          </View>
        );
      })}
    </View>
  );
}

export function WorldSkills({ world, path }: { world: AcademyWorld; path: CourseProgress }) {
  const { colors } = useTheme();
  return (
    <View style={ui.stack}>
      <SectionHeader title="Skill milestones" subtitle="Each assessment adds its best stars to the skills it covers. Choose a skill to see a lesson." />
      {world.skills.map(id => {
        const { skill, lessons, stars } = path.skills.get(id)!;
        const local = lessons.filter(l => l.world === world.id);
        const next = local.find(l => !path.passed.has(l.id)) ??
          local.find(l => path.best.get(l.assessment)?.stars !== 3) ?? local[0];
        const total = lessons.length * 3;
        const label = stars === total ? 'Mastered' : `${stars} / ${total} stars`;
        return (
          <PressTarget key={id} accessibilityLabel={`${skill.name}. ${label}. Open ${next.title}`}
            accessibilityHint={skill.description} onPress={() => openLesson(next.id)} style={ui.group}>
            <View style={ui.wrap}>
              <AppText variant="label" style={ui.cell}>{skill.name}</AppText>
              <Caption color={colors.primarySoft}>{label}</Caption>
              <ChevronRight color={colors.violetText} size={18} />
            </View>
            <Meter value={stars / total} label={`${skill.name} stars`} />
            <Caption>{skill.description}</Caption>
          </PressTarget>
        );
      })}
      <Caption>These are course results across all worlds, not measurements of fingering, pedal technique or expression.</Caption>
    </View>
  );
}

function Challenge({ id, title, description, boss, path }: {
  id: string; title: string; description: string; boss?: boolean; path: CourseProgress;
}) {
  const { colors } = useTheme();
  const lesson = academyLesson(academyExercise(id)!.lesson)!;
  const locked = !path.available.has(lesson.id);
  const best = path.best.get(id);
  const earned = path.earned.records.has(id);
  const state = locked ? 'Locked' : earned ? 'Earned' : best ? 'Retry for a star' : 'Available';
  const color = locked ? colors.muted : earned ? colors.success : colors.amber;
  const Icon = locked ? LockKeyhole : boss ? Crown : Trophy;
  return (
    <PressTarget accessibilityLabel={`${title}. ${state}`} accessibilityHint={locked ? lockReason(lesson, path) : description}
      onPress={() => openLesson(lesson.id, id)} style={[ui.group, { padding: 16, borderRadius: 16, backgroundColor: colors.surface }]}>
      <View style={ui.row}>
        <Icon size={18} color={color} />
        <AppText variant="meta" color={color} style={ui.grow}>{state}</AppText>
        <ChevronRight color={color} size={18} />
      </View>
      <AppText variant="heading">{title}</AppText>
      <Caption>{description}</Caption>
      {best && <Stars count={best.stars} />}
    </PressTarget>
  );
}

export function Challenges({ path }: { path: CourseProgress }) {
  return (
    <Columns tab first={(
      <View style={ui.stack}>
        <SectionHeader title="Playing challenges" subtitle={`${path.earned.challenges.size} of ${academyChallenges().length} earned · Meet the goal and earn a star.`} />
        {academyChallenges().map(c => <Challenge key={c.id} id={c.exercise} title={c.title} description={c.description} path={path} />)}
      </View>
    )} second={(
      <View style={ui.stack}>
        <SectionHeader title="World bosses" subtitle="Put your skills together at the end of each world." />
        {academyWorlds().map(w => {
          const lesson = academyLesson(w.boss!)!;
          return <Challenge key={w.id} id={lesson.assessment} title={lesson.title} description={lesson.description} boss path={path} />;
        })}
      </View>
    )} />
  );
}
