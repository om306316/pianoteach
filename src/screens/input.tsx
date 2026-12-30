import { useFocusEffect } from 'expo-router';
import { Bluetooth, Cable, CircleCheck, Mic, MicOff, Piano, RefreshCw, Square, Touchpad } from 'lucide-react-native';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Linking, PermissionsAndroid, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  noteName, type InputEvent, type InputSource, type MicrophoneSignal, type MidiDevice, type PairedBluetoothDevice,
} from '@/contracts';
import { AppText, Button, ChoiceCard, motionTokens, useTheme } from '@/design';
import { hardware, useDevice, useStudio } from '@/runtime';
import { diagnostic } from '@/runtime/errors';
import { InputPiano, NoteButton } from './InputKeys';
import { appendLevel, levelHistorySize } from './inputModel';
import { inputs } from './model';
import { Caption, ErrorNotice, messageOf, ui, useAction } from './ui';

// Touch-only checks can run without the native module. Their taps and cues
// must use the same clock and never mix with physical device timestamps.
export function checkTime(available: boolean) {
  return available ? hardware.nowMs() : performance.now();
}

export function useInputListener(source: InputSource, onEvent: (event: InputEvent) => void, onLeave: () => void) {
  const latest = useRef({ onEvent, onLeave });
  const available = useDevice(s => s.available);
  useLayoutEffect(() => { latest.current = { onEvent, onLeave }; });
  useFocusEffect(useCallback(() => {
    let active = AppState.currentState !== 'background';
    const unsubscribe = source === 'touch' || !available ? undefined : hardware.listen(event => {
      if (active && source === event.source) latest.current.onEvent(event);
    });
    const listener = AppState.addEventListener('change', state => {
      active = state === 'active';
      if (!active) latest.current.onLeave();
    });
    return () => {
      active = false;
      unsubscribe?.();
      listener.remove();
      latest.current.onLeave();
    };
  }, [available, source]));
}

const instruments = [
  { id: 'midi', label: 'MIDI keyboard', description: 'USB or paired Bluetooth', icon: Piano },
  { id: 'microphone', label: 'Microphone', description: 'Single notes on a piano', icon: Mic },
  { id: 'touch', label: 'Touch keyboard', description: 'Play directly on this screen', icon: Touchpad },
] as const;

export function InstrumentChoices({ value, onChange, disabled, horizontal = false }: {
  value: InputSource; onChange: (source: InputSource) => void; disabled?: boolean; horizontal?: boolean;
}) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const across = horizontal && width - left - right >= 760 * Math.max(1, fontScale);
  const status = useDevice(s => s.status);
  const available = useDevice(s => s.available);
  const availability = {
    midi: !available ? 'Unavailable' : status.connected ? 'Connected' : 'Not connected',
    microphone: !available ? 'Unavailable' : status.microphone ? 'Listening' : 'Not listening',
    touch: 'Ready to play',
  };
  return (
    <View style={across ? { flexDirection: 'row', gap: 24 } : ui.label}>
      {instruments.map(({ id, icon: Icon, ...option }) => (
        <ChoiceCard
          key={id} {...option} accessibilityLabel={inputs[id]} status={availability[id]} selected={value === id}
          icon={<Icon size={24} color={value === id ? colors.primary : colors.secondary} />}
          onPress={() => onChange(id)} disabled={disabled} style={across && ui.grow}
        />
      ))}
    </View>
  );
}

const transport: Record<MidiDevice['transport'], string> = {
  usb: 'USB MIDI', bluetooth: 'Bluetooth MIDI', virtual: 'Virtual MIDI', other: 'MIDI',
};

export function MidiPorts() {
  const { colors } = useTheme();
  const available = useDevice(s => s.available);
  const status = useDevice(s => s.status);
  const devices = useDevice(s => s.devices);
  const { busy, run, error, setError } = useAction();
  const [opening, setOpening] = useState<{ name: string; paired: boolean }>();
  const [paired, setPaired] = useState<PairedBluetoothDevice[]>();
  const [previous, setPrevious] = useState<{ id: string; port?: number }>();
  const pending = useRef<{ id: string; port?: number } | null>(null);
  const refresh = useCallback(() => run(() => hardware.refresh()), [run]);
  const cancel = useCallback(() => {
    const request = pending.current;
    if (!request) return;
    pending.current = null;
    // The quick check replaces the picker on connection, before inventory refresh can finish.
    const { connected, port } = useDevice.getState().status;
    if (request.port === undefined ? connected?.transport === 'bluetooth'
      : connected?.id === request.id && port === request.port) return;
    void hardware.disconnect().catch(cause => setError(messageOf(cause)));
  }, [setError]);
  useFocusEffect(useCallback(() => {
    if (!available) return;
    const unsubscribe = useDevice.subscribe((next, before) => {
      if (!next.status.connected && before.status.connected) {
        setPrevious({ id: before.status.connected.id, port: before.status.port });
      }
    });
    void refresh();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') setPaired(undefined);
    });
    return () => { unsubscribe(); listener.remove(); cancel(); };
  }, [available, cancel, refresh]));
  function connect(name: string, id: string, port?: number) {
    void run(async () => {
      pending.current = { id, port };
      setOpening({ name, paired: port === undefined });
      try {
        if (port === undefined) await hardware.connectBluetooth(id);
        else await hardware.connect(id, port);
        setPaired(undefined);
      } finally {
        pending.current = null;
        setOpening(undefined);
      }
    });
  }
  if (!available) return <Caption color={colors.amber}>MIDI is unavailable here. Choose Touch to play on this screen.</Caption>;
  const connected = status.connected;
  return (
    <View style={ui.stack}>
      <View style={ui.row}>
        {connected && !opening ? <CircleCheck color={colors.primary} size={22} /> : <Cable color={colors.blue} size={22} />}
        <AppText variant="heading" style={ui.grow} color={connected && !opening ? colors.primary : colors.text}
          accessibilityLiveRegion="polite">
          {opening ? `Opening ${opening.name}…` : connected
            ? `Connected · ${connected.name}${status.port !== undefined ? ` · Port ${status.port}` : ''}`
            : busy ? 'Checking MIDI devices…' : 'No MIDI keyboard connected'}
        </AppText>
      </View>
      <ErrorNotice error={error ?? status.error ?? null} />
      {error && <Button label="Android app permissions" variant="ghost" onPress={() => run(() => Linking.openSettings())} />}
      {connected && !opening && (
        <Button label="Disconnect" disabled={busy} variant="secondary" onPress={() => run(() => hardware.disconnect())} />
      )}
      {opening && (
        <View style={ui.group}>
          {opening.paired && <Caption color={colors.amber}>Play a key within 20 seconds to confirm Bluetooth MIDI input.</Caption>}
          <Button label="Cancel connection" variant="secondary" onPress={cancel} />
        </View>
      )}
      {!connected && !opening && (
        <Caption>{previous ? 'Disconnected. Choose an available port below to reconnect.'
          : 'Use a USB data cable and host adapter, or choose a paired Bluetooth keyboard.'}</Caption>
      )}
      {devices.map(device => (
        <View key={device.id} style={ui.group}>
          <AppText variant="label">{device.name}</AppText>
          <Caption>{transport[device.transport]} · Select the keyboard’s output port.</Caption>
          {device.ports.length ? device.ports.map(port => {
            const selected = connected?.id === device.id && status.port === port.number;
            const reconnect = !connected && previous?.id === device.id && previous.port === port.number;
            const name = `Port ${port.number}${port.name ? ` · ${port.name}` : ''}`;
            return (
              <Button
                key={port.number} label={selected ? `${name} · Connected` : `${reconnect ? 'Reconnect' : 'Connect'} ${name}`}
                accessibilityLabel={`${device.name}, ${name}${selected ? ', connected' : ', connect'}`}
                variant="secondary" disabled={busy || selected}
                onPress={() => connect(`${device.name} · ${name}`, device.id, port.number)}
              />
            );
          }) : <Caption color={colors.amber}>No output port is exposed by this device.</Caption>}
        </View>
      ))}
      {!devices.length && !connected && !busy && !error && !status.error && (
        <Caption>No MIDI devices found. Connect your keyboard and refresh.</Caption>
      )}
      <Button label="Refresh devices" variant={connected || devices.length ? 'ghost' : 'primary'} disabled={busy}
        icon={<RefreshCw color={connected || devices.length ? colors.primarySoft : colors.bg} size={18} />} onPress={refresh} />
      {!connected && (
        <View style={ui.group}>
          <View style={ui.row}>
            <Bluetooth size={20} color={colors.blue} />
            <AppText variant="heading" style={ui.grow}>Bluetooth MIDI</AppText>
          </View>
          <Caption>Pair in Android first. If the port is missing, check paired devices. A paired name alone doesn’t confirm MIDI.</Caption>
          <Button label="Check paired Bluetooth devices" variant="secondary" disabled={busy} onPress={() => run(async () => {
            setPaired(undefined);
            setPaired(await hardware.pairedBluetoothDevices());
          })} />
          {paired?.length === 0 && <Caption>No other paired low-energy devices found.</Caption>}
          {paired?.map(item => (
            <Button key={item.id} label={`Open paired ${item.name}`} disabled={busy} onPress={() => connect(item.name, item.id)} />
          ))}
        </View>
      )}
      <Caption>MIDI sends notes, not audio. Listen to your keyboard or use app sound.</Caption>
    </View>
  );
}

function LevelHistory({ levels }: { levels: readonly number[] }) {
  const { colors, motion } = useTheme();
  const latest = levels[levels.length - 1] ?? 0;
  const live = useSharedValue(latest);
  useEffect(() => {
    live.set(motion === 'full' && latest > 0 ? withTiming(latest, { duration: motionTokens.normal }) : latest);
  }, [latest, live, motion]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: live.get() }] }));
  return (
    <View importantForAccessibility="no-hide-descendants" style={{
      backgroundColor: colors.backdrop, borderRadius: 12, padding: 12, height: 80,
      flexDirection: 'row', alignItems: 'stretch', gap: 4,
    }}>
      <View style={{ position: 'absolute', left: 12, right: 12, top: 40, height: 1, backgroundColor: colors.divider }} />
      {Array.from({ length: levelHistorySize - 1 }, (_, index) => (
        <View key={index} style={{
          flex: 1, borderRadius: 8, backgroundColor: colors.primarySoft,
          transform: [{ scaleY: levels[levels.length - levelHistorySize + index] ?? 0 }],
        }} />
      ))}
      <Animated.View style={[{ flex: 1, borderRadius: 8, backgroundColor: colors.primary }, style]} />
    </View>
  );
}

type SignalObserver = { onSignal?: (signal?: MicrophoneSignal) => void };

function SignalMonitor({ received, onSignal }: { received: boolean } & SignalObserver) {
  const { colors } = useTheme();
  const [{ signal, levels }, setReading] = useState<{ signal?: MicrophoneSignal; levels: number[] }>({ levels: [] });
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const sample = await hardware.microphoneSignal();
        if (!active) return;
        onSignal?.(sample);
        if (!sample) {
          setError('No microphone readings available. Stop listening and try again.');
          return;
        }
        setReading(previous => ({ signal: sample, levels: appendLevel(previous.levels, sample) }));
        timer = setTimeout(read, 400);
      } catch (reason) {
        if (!active) return;
        onSignal?.();
        diagnostic('Checking microphone signal', reason);
        setError('Cannot read the microphone level. Stop listening and retry.');
      }
    }
    void read();
    return () => { active = false; clearTimeout(timer); onSignal?.(); };
  }, [onSignal]));
  if (error) return <ErrorNotice error={error} />;
  if (!signal || signal.state === 'waiting') return <Caption>Waiting for audio frames…</Caption>;
  if (signal.state === 'stalled') return <ErrorNotice error="Audio frames stopped. Restart listening." />;
  const hint = signal.state === 'silent' ? 'No sound in the audio frames. Check Android microphone privacy and the input route.'
    : signal.state === 'quiet' ? 'Signal too quiet. Move closer and play a clear note.'
      : !signal.attacks ? 'Sound received, no stable note yet. Hold one note without the pedal.'
        : !received ? 'Pitch detected, waiting for a note event. Play again or restart listening.'
          : 'Single notes detected.';
  return (
    <View style={ui.group}>
      {levels.length > 0 && <LevelHistory levels={levels} />}
      <AppText variant="caption" color={colors.secondary} accessibilityLiveRegion="polite">{hint}</AppText>
    </View>
  );
}

export function MicrophoneTest({ onSignal }: SignalObserver = {}) {
  const { colors } = useTheme();
  const listening = useDevice(s => s.status.microphone);
  const available = useDevice(s => s.available);
  const detail = useDevice(s => s.status.error);
  const { busy, run, error, setError } = useAction();
  const requested = useRef(false);
  const [received, setReceived] = useState(false);
  const [granted, setGranted] = useState<boolean>();
  useFocusEffect(useCallback(() => {
    if (!available || listening || busy) return;
    let active = true;
    async function check() {
      try {
        const allowed = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
        if (active) setGranted(allowed);
      } catch (reason) {
        diagnostic('Checking microphone permission', reason);
        if (active) setGranted(undefined);
      }
    }
    void check();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
    return () => { active = false; listener.remove(); };
  }, [available, busy, listening]));
  // Attach before opening AudioRecord, including between onboarding checks.
  useInputListener('microphone', event => {
    if (requested.current && event.eventType === 'note_on' && event.velocity > 0) setReceived(true);
  }, () => setReceived(false));
  useFocusEffect(useCallback(() => {
    function stop() {
      if (!requested.current) return;
      requested.current = false;
      void hardware.stopMicrophone().catch(reason => setError(messageOf(reason)));
    }
    const listener = AppState.addEventListener('change', state => { if (state === 'background') stop(); });
    return () => { listener.remove(); stop(); };
  }, [setError]));
  function toggle() {
    void run(async () => {
      if (listening) {
        await hardware.stopMicrophone();
        requested.current = false;
        return;
      }
      setReceived(false);
      requested.current = true;
      try {
        if (!await hardware.startMicrophone()) {
          requested.current = false;
          setError('Listening was interrupted. Tap Test microphone again to start.');
          return;
        }
        if (!requested.current) await hardware.stopMicrophone();
      } catch (reason) {
        requested.current = false;
        throw reason;
      }
    });
  }
  if (!available) return <Caption color={colors.amber}>Microphone unavailable. Choose Touch to play on this screen.</Caption>;
  return (
    <View style={ui.stack}>
      <View style={ui.row}>
        {listening ? <Mic color={colors.primary} size={22} /> : <MicOff color={colors.secondary} size={22} />}
        <View style={[ui.grow, ui.label]}>
          <AppText color={listening ? colors.primary : colors.text} accessibilityLiveRegion="polite" variant="heading">
            {listening ? 'Listening · Single notes only' : 'Microphone off'}
          </AppText>
          <Caption>{listening || granted ? 'Microphone permission granted' : granted === false
            ? 'Microphone permission needed' : 'Android checks permission when you test.'}</Caption>
        </View>
      </View>
      <Button
        label={listening ? 'Stop listening' : 'Test microphone'} onPress={toggle} busy={busy}
        variant={listening ? 'danger' : 'primary'} style={listening && { alignSelf: 'flex-start' }}
        icon={listening ? <Square color={colors.bg} size={18} /> : <Mic color={colors.bg} size={18} />}
      />
      <ErrorNotice error={error ?? detail ?? null} />
      {(error || detail) && (
        <Button label="Android app permissions" variant="ghost" onPress={() => run(() => Linking.openSettings())} />
      )}
      {listening && <SignalMonitor received={received} onSignal={onSignal} />}
      <Caption>Play one clear note at a time. Use MIDI for chords. Sound is analyzed on this device, not saved or uploaded.</Caption>
    </View>
  );
}

export function NotePads({ pitches, held, onEvent, latch = false, piano = false }: {
  pitches: readonly number[]; held: readonly number[]; onEvent: (event: InputEvent) => void; latch?: boolean; piano?: boolean;
}) {
  const sound = useStudio(s => s.preferences.sound);
  const available = useDevice(s => s.available);
  const listening = useDevice(s => s.status.microphone);
  const { width, height, fontScale } = useWindowDimensions();
  const pressed = useRef(new Set<number>());
  const sounding = useRef(new Set<number>());
  const sequence = useRef(0);
  const [error, setError] = useState<string | null>(null);
  function send(pitch: number, down: boolean) {
    if (down) {
      if (pressed.current.has(pitch)) return;
      pressed.current.add(pitch);
    } else if (!pressed.current.delete(pitch)) return;
    const event: InputEvent = {
      eventType: down ? 'note_on' : 'note_off', source: 'touch', midiNote: pitch, noteName: noteName(pitch),
      timestampMs: checkTime(available),
      velocity: down ? 88 : 0, confidence: 1, id: `pad:${++sequence.current}`,
    };
    try {
      if (down && available && !listening && sound === 'app') {
        hardware.play(pitch, event.velocity, 0);
        sounding.current.add(pitch);
      } else if (!down && sounding.current.delete(pitch)) hardware.stop(pitch);
    } catch (reason) {
      setError(messageOf(reason));
    }
    onEvent(event);
  }
  const latest = useRef(send);
  useLayoutEffect(() => { latest.current = send; });
  const release = useCallback(() => {
    for (const pitch of pressed.current) latest.current(pitch, false);
  }, []);
  useLayoutEffect(() => release, [release, width, height, fontScale]);
  useFocusEffect(useCallback(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') release(); });
    const blur = AppState.addEventListener('blur', release);
    return () => { listener.remove(); blur.remove(); release(); };
  }, [release]));
  return (
    <View style={ui.group}>
      {piano && pitches.length > 1 ? (
        <InputPiano low={pitches[0]} high={pitches[pitches.length - 1]} held={held} onKey={send} />
      ) : (
        <View style={[ui.wrap, { gap: 4 }]}>
          {pitches.map(pitch => (
            <NoteButton key={pitch} pitch={pitch} active={held.includes(pitch)} latch={latch} onKey={send} />
          ))}
        </View>
      )}
      <ErrorNotice error={error} />
    </View>
  );
}
