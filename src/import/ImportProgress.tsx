import { Clock3 } from 'lucide-react-native';
import { ActivityIndicator, View, useWindowDimensions } from 'react-native';
import { AppText, useTheme } from '../design';
import { Caption, Meter, ui } from '../screens/ui';

const steps = ['Choose', 'Prepare', 'Review', 'Save'] as const;

export function ImportSteps({ current }: { current: typeof steps[number] }) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const position = steps.indexOf(current);
  return (
    <View accessible accessibilityLabel={`Import step ${position + 1} of ${steps.length}: ${current}`} style={ui.wrap}>
      {steps.map((step, i) => (
        <View key={step} style={[ui.label, { flexGrow: 1, flexBasis: 56 * fontScale }]}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: i <= position ? colors.teal : colors.divider }} />
          <AppText variant="meta" color={i === position ? colors.tealSoft : colors.secondary}>{step}</AppText>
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
        {motion === 'full' ? <ActivityIndicator color={colors.teal} /> : <Clock3 size={20} color={colors.teal} />}
        <AppText variant="label" accessibilityLiveRegion="polite" style={ui.grow}>{stage}</AppText>
      </View>
      {progress && (
        <>
          <Meter label={progress.label} value={progress.completed / progress.total} />
          <Caption>{progress.completed} of {progress.total} {progress.label}</Caption>
        </>
      )}
    </View>
  );
}
