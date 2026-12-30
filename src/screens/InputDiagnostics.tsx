import { ChevronDown, ChevronUp, Terminal } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { createStore, useStore } from 'zustand';

import { noteName, type InputSource, type MicrophoneSignal } from '@/contracts';
import { AppText, PressTarget, useTheme } from '@/design';
import { delaySummary, type emptyTrace } from './inputModel';
import { Caption, ui } from './ui';

// The input test and microphone card are siblings. Share the card's existing
// reading with the expanded panel, without a second poll or screen-wide renders.
export function createSignalMonitor() {
  const store = createStore<{ signal?: MicrophoneSignal }>(() => ({}));
  return { store, update: (signal?: MicrophoneSignal) => store.setState({ signal }) };
}

export type SignalMonitor = ReturnType<typeof createSignalMonitor>;

export function snapshot(trace: ReturnType<typeof emptyTrace>) {
  return { tested: [...trace.tested], ages: [...trace.ages], velocity: trace.velocity };
}

function SignalDetails({ monitor }: { monitor: SignalMonitor }) {
  const signal = useStore(monitor.store, s => s.signal);
  if (!signal) return <Caption>No microphone reading available</Caption>;
  const db = (value?: number) => Number.isFinite(value) ? `${value} dBFS` : 'unavailable';
  return (
    <Caption>
      {`Sample rate: ${signal.sampleRate} Hz · Level ${db(signal.levelDb)} · Peak ${db(signal.peakDb)} · ${signal.attacks} attacks`}
    </Caption>
  );
}

export function InputDiagnostics({ source, trace, monitor }: {
  source: InputSource; trace: ReturnType<typeof snapshot>; monitor: SignalMonitor;
}) {
  const { colors, radii } = useTheme();
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronUp : ChevronDown;
  const delay = open ? delaySummary(trace.ages) : null;
  return (
    <View style={ui.group}>
      <PressTarget accessibilityLabel="Developer tools · Input diagnostics" accessibilityState={{ expanded: open }}
        onPress={() => setOpen(value => !value)}
        style={[ui.row, { borderRadius: radii.sm, paddingHorizontal: 12, backgroundColor: colors.backdrop }]}>
        <Terminal size={18} color={colors.primary} />
        <AppText variant="label" style={ui.grow}>Developer tools · Input diagnostics</AppText>
        <Chevron size={20} color={colors.secondary} />
      </PressTarget>
      {open && (
        <>
          <Caption>Tested pitches: {[...trace.tested].sort((a, b) => a - b).map(noteName).join(' · ') || 'None'}</Caption>
          {source === 'midi' && <Caption>Attack velocity: {trace.velocity ?? 'Not tested'}</Caption>}
          {source === 'microphone' && <SignalDetails monitor={monitor} />}
          {source !== 'touch' && (
            <Caption>
              {delay ? `Event age · median ${delay.median} ms · p95 ${delay.p95} ms · ${trace.ages.length} attacks`
                : 'Event age: not measured'}
              {'\n'}From the input timestamp to this listener, not total instrument latency.
            </Caption>
          )}
        </>
      )}
    </View>
  );
}
