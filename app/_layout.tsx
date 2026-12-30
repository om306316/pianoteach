import { Stack } from 'expo-router';
import { useWindowDimensions } from 'react-native';

import { useTheme } from '@/design';
import { StudioProvider } from '@/runtime';

function Routes() {
  const { colors, motion } = useTheme();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  return (
    <Stack screenOptions={{
      headerShown: false, animation: motion === 'full' ? 'fade' : 'none',
      statusBarHidden: landscape, navigationBarHidden: landscape,
      contentStyle: { backgroundColor: colors.bg },
    }} />
  );
}

export default function Layout() {
  return <StudioProvider><Routes /></StudioProvider>;
}
