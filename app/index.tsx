import { Redirect } from 'expo-router';
import { View } from 'react-native';

import { AppText, BrandMark, Button, Screen, useTheme } from '@/design';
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
      <BrandMark size={84} />
      <AppText variant="display">KeyFlow</AppText>
      {error ? (
        <View style={{ gap: 12 }}>
          <AppText>Could not open your library.</AppText>
          <ErrorNotice error={retry.error ?? error} />
          <Button label="Retry" busy={retry.busy} onPress={() => retry.run(() => studio.reload())} />
        </View>
      ) : <AppText variant="caption" color={colors.secondary}>Opening your library…</AppText>}
    </Screen>
  );
}
