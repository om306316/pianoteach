import { Redirect } from 'expo-router';
import { View } from 'react-native';

import { AppText, Button, LoadingSkeleton, motionTokens, Phraseprint, Reveal, Screen, useTheme } from '@/design';
import { studio, useStudio } from '@/runtime';
import { ErrorNotice, useAction } from '@/screens/ui';

export default function Launch() {
  const ready = useStudio(s => s.ready);
  const onboarded = useStudio(s => s.preferences.onboarded);
  const error = useStudio(s => s.error);
  const retry = useAction();
  const { colors } = useTheme();
  if (ready) return <Redirect href={onboarded ? '/home' : '/onboarding'} />;
  return (
    <Screen style={{ justifyContent: 'center', alignItems: 'center' }}>
      <Reveal style={{ alignItems: 'center', gap: 16 }}>
        <Phraseprint size={124} />
        <AppText variant="hero" accessibilityRole="header">KeyFlow</AppText>
      </Reveal>
      {error ? (
        <View style={{ gap: 12 }}>
          <AppText>Could not open your library.</AppText>
          <ErrorNotice error={retry.error ?? error} />
          <Button label="Retry" busy={retry.busy} onPress={() => retry.run(() => studio.reload())} />
        </View>
      ) : (
        <Reveal delay={motionTokens.fast} style={{ alignItems: 'center', gap: 8 }}>
          <LoadingSkeleton label="Opening your library" />
          <AppText variant="caption" color={colors.secondary}>Opening your library…</AppText>
        </Reveal>
      )}
    </Screen>
  );
}
