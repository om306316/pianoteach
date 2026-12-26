import { Clock3 } from 'lucide-react-native';
import { ActivityIndicator, View, useWindowDimensions } from 'react-native';
import Animated, { StretchInX } from 'react-native-reanimated';
import { AppText, motionTokens, useTheme } from '../design';
import { Caption, Meter, ui } from '../screens/ui';

const steps = ['Choose', 'Prepare', 'Review', 'Save'] as const;

export function ImportSteps({ current }: { current: typeof steps[number] }) {
  const { colors, motion } = useTheme();
  const { fontScale } = useWindowDimensions();
  const position = steps.indexOf(current);
  return (
    <View accessible accessibilityLabel={`Import step ${position + 1} of ${steps.length}: ${current}`}
      accessibilityLiveRegion="polite" style={ui.wrap}>
      {steps.map((step, i) => (
        <View key={step} style={[ui.label, { flexGrow: 1, flexBasis: 56 * fontScale }]}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.divider }}>
            {i <= position && (
              <Animated.View entering={i === position && motion === 'full' ? StretchInX.duration(motionTokens.normal) : undefined}
                style={{ height: 4, borderRadius: 2, transformOrigin: 'left', backgroundColor: colors.primary }} />
            )}
          </View>
          <AppText variant="meta" color={i === position ? colors.primarySoft : colors.secondary}>{step}</AppText>
        </View>
      ))}
    </View>
  );
}

export function Processing({ stage, progress }: {
  stage: string; progress?: { completed: number; total: number; label: string };
}) {
  const { colors, motion } = useTheme();
  return (
    <View style={ui.group}>
      <View style={ui.row}>
        {motion === 'full' ? <ActivityIndicator color={colors.primary} /> : <Clock3 size={20} color={colors.primary} />}
        <AppText variant="label" accessibilityLiveRegion="polite" style={ui.grow}>{stage}</AppText>
      </View>
      {progress && (
        <>
          <Meter animated label={progress.label} value={progress.completed / progress.total} />
          <Caption>{progress.completed} of {progress.total} {progress.label}</Caption>
        </>
      )}
    </View>
  );
}
