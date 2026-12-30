import { router } from 'expo-router';
import { Star } from 'lucide-react-native';
import { useMemo } from 'react';
import { View } from 'react-native';
import {
  academyLesson, academySkills, prerequisiteLessons, type AcademyCriterion, type AcademyLesson,
} from '@/academy/content';
import { courseProgress, type CourseProgress } from '@/academy/progress';
import { AppText, useTheme } from '@/design';
import { useStudio } from '@/runtime';
import { ui } from './ui';

export function useCourse() {
  const sessions = useStudio(s => s.sessions);
  return useMemo(() => courseProgress(sessions), [sessions]);
}

export function openLesson(id: string, exercise?: string) {
  router.push({ pathname: '/lesson', params: { id, ...(exercise && { exercise }) } });
}

export function skillsFor(skills: readonly string[]) {
  return skills.map(id => academySkills().find(skill => skill.id === id)!.name).join(' · ');
}

export function lockReason(lesson: AcademyLesson, path: CourseProgress) {
  const needed = prerequisiteLessons(lesson).filter(id => !path.passed.has(id));
  return `First complete ${needed.map(id => academyLesson(id)!.title).join(' and ')}.`;
}

export function goal(criterion: AcademyCriterion) {
  switch (criterion.kind) {
    case 'allTargets': return 'Play every written key';
    case 'hits': return `Play at least ${Math.round(100 * criterion.min)}% of the keys correctly`;
    case 'accuracy': return `Reach ${criterion.min}% accuracy`;
    case 'maxMistakes': return criterion.max ? `Make at most ${criterion.max} mistakes` : 'Play without mistakes';
    case 'onTime': return `Land ${Math.round(100 * criterion.min)}% of the keys on time`;
    case 'chords': return `Play ${Math.round(100 * criterion.min)}% of chords together`;
    case 'hand': return `Reach ${Math.round(100 * criterion.min)}% with the ${criterion.hand} hand`;
  }
}

export function Stars({ count }: { count: number }) {
  const { colors } = useTheme();
  return (
    <View style={ui.row} accessible accessibilityLabel={`${count} of 3 stars`}>
      {[1, 2, 3].map(i => <Star key={i} size={19} color={i <= count ? colors.amber : colors.muted}
        fill={i <= count ? colors.amber : 'transparent'} />)}
      <AppText variant="label" color={colors.amber}>{count} / 3</AppText>
    </View>
  );
}
