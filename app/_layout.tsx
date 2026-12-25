import { Stack } from 'expo-router';

import { useTheme } from '@/design';
import { StudioProvider } from '@/runtime';

function Routes() {
  const { colors, motion } = useTheme();
  return (
    <Stack screenOptions={{
      headerShown: false, animation: motion === 'full' ? 'fade' : 'none',
      contentStyle: { backgroundColor: colors.bg },
    }} />
  );
}

export default function Layout() {
  return <StudioProvider><Routes /></StudioProvider>;
}
