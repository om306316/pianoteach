import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { Component, useEffect, useState, type PropsWithChildren } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AppText, Button, DesignProvider, Screen } from '@/design';
import { studio, useStudio } from './studio';
import { watchHardware } from './hardware';
import { diagnostic } from './errors';
import { progressSync } from './progressSync';

function Recovery({ message, retry }: { message: string; retry: () => void }) {
  const [error, setError] = useState('');
  return (
    <Screen>
      <AppText variant="title">Reopen KeyFlow</AppText>
      <AppText>{message}</AppText>
      <Button label="Try again" onPress={retry} />
      <AppText>Restoring a backup replaces the local library. Only select your own KeyFlow backup.</AppText>
      <Button variant="secondary" label="Choose backup to restore" onPress={() => {
        void studio.restore().then(retry, cause => {
          diagnostic('Restore', cause);
          setError('Restore did not finish. Check your backup and try again.');
        });
      }} />
      {error ? <AppText accessibilityRole="alert">{error}</AppText> : null}
    </Screen>
  );
}

class Boundary extends Component<PropsWithChildren, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    diagnostic('Display error', error);
  }

  render() {
    return this.state.failed
      ? <Recovery message="This screen could not open." retry={() => this.setState({ failed: false })} />
      : this.props.children;
  }
}

export function StudioProvider({ children }: PropsWithChildren) {
  const [client] = useState(() => new QueryClient({ defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
    mutations: { retry: false },
  } }));
  const theme = useStudio(s => s.preferences.theme);
  const motion = useStudio(s => s.preferences.motion);
  const haptics = useStudio(s => s.preferences.haptics);
  const error = useStudio(s => s.error);
  useEffect(() => {
    void studio.boot();
    const stopHardware = watchHardware();
    return () => {
      progressSync.stop();
      stopHardware?.();
    };
  }, []);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={client}>
        <DesignProvider theme={theme} motion={motion} haptics={haptics}>
          <StatusBar style="light" />
          <Boundary>
            {error ? <Recovery message={error} retry={() => void studio.boot()} /> : children}
          </Boundary>
        </DesignProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
