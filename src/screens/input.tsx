import { useFocusEffect } from 'expo-router';
import { Mic, RefreshCw, Square } from 'lucide-react-native';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, View } from 'react-native';

import { noteName, type InputEvent, type InputSource, type MidiDevice } from '@/contracts';
import { AppText, Button, useTheme } from '@/design';
import { hardware, useDevice, useStudio } from '@/runtime';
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
      unsubscribe?.();
      listener.remove();
      latest.current.onLeave();
    };
  }, [available, source]));
}

const transport: Record<MidiDevice['transport'], string> = {
  usb: 'USB MIDI', bluetooth: 'Bluetooth MIDI', virtual: 'Virtual MIDI', other: 'MIDI',
};

export function MidiPorts() {
  const { colors } = useTheme();
  const available = useDevice(s => s.available);
  const status = useDevice(s => s.status);
  const devices = useDevice(s => s.devices);
  const { busy, run, error } = useAction();
  const [opening, setOpening] = useState<string>();
  const refresh = useCallback(() => run(() => hardware.refresh()), [run]);
  useFocusEffect(useCallback(() => { if (available) void refresh(); }, [available, refresh]));
  if (!available) return <Caption color={colors.amber}>MIDI unavailable. Use the KeyFlow Android development build or choose Touch.</Caption>;
  return (
    <View style={ui.stack}>
      {status.connected ? (
        <>
          <AppText variant="heading" color={colors.teal} accessibilityLiveRegion="polite">
            Connected · {status.connected.name}{status.port !== undefined && ` · Port ${status.port}`}
          </AppText>
          <Button label="Disconnect" disabled={busy} variant="secondary" onPress={() => run(() => hardware.disconnect())} />
        </>
      ) : (
        <AppText variant="label" accessibilityLiveRegion="polite">
          {opening ? `Opening ${opening}…` : busy ? 'Checking MIDI devices…' : 'No MIDI keyboard connected'}
        </AppText>
      )}
      <Caption>USB MIDI: use a data cable and USB host adapter. Bluetooth MIDI: pair and expose the instrument to Android MIDI first. Pairing alone may not open a port.</Caption>
      {devices.map(device => (
        <View key={device.id} style={ui.group}>
          <AppText variant="heading">{device.name}</AppText>
          <Caption>{transport[device.transport]} · Incoming notes use the keyboard’s output port.</Caption>
          {device.ports.length ? device.ports.map(port => {
            const selected = status.connected?.id === device.id && status.port === port.number;
            const name = `Port ${port.number}${port.name ? ` · ${port.name}` : ''}`;
            return (
              <Button
                key={port.number} label={selected ? `${name} · Connected` : `Connect ${name}`}
                accessibilityLabel={`${device.name}, ${name}${selected ? ', connected' : ', connect'}`}
                variant="secondary" disabled={busy || selected}
                onPress={() => run(async () => {
                  setOpening(`${device.name} · ${name}`);
                  try { await hardware.connect(device.id, port.number); } finally { setOpening(undefined); }
                })}
              />
            );
          }) : <Caption color={colors.amber}>No output port is exposed by this device.</Caption>}
        </View>
      ))}
      {!devices.length && !busy && <Caption>No MIDI devices found. Connect your keyboard and refresh.</Caption>}
      <ErrorNotice error={error ?? status.error ?? null} />
      <Button label="Refresh devices" variant="secondary" disabled={busy} icon={<RefreshCw color={colors.text} size={18} />} onPress={refresh} />
    </View>
  );
}

export function MicrophoneTest() {
  const { colors } = useTheme();
  const listening = useDevice(s => s.status.microphone);
  const available = useDevice(s => s.available);
  const detail = useDevice(s => s.status.error);
  const { busy, run, error, setError } = useAction();
  const requested = useRef(false);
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
      requested.current = true;
      try {
        if (!await hardware.startMicrophone()) {
          requested.current = false;
          return;
        }
        if (!requested.current) await hardware.stopMicrophone();
      } catch (reason) {
        requested.current = false;
        throw reason;
      }
    });
  }
  return (
    <View style={ui.group}>
      <AppText color={listening ? colors.teal : colors.text} accessibilityLiveRegion="polite" variant="heading">
        {listening ? 'Listening · Single notes only' : 'Microphone off'}
      </AppText>
      <Caption>Play one clear note at a time in a quiet room. No chords. Testing uses Android microphone permission. Sound is analyzed on this device, not saved or uploaded.</Caption>
      {!available ? <Caption color={colors.amber}>Microphone unavailable in this build. Choose Touch.</Caption> : (
        <Button
          label={listening ? 'Stop listening' : 'Test microphone'} onPress={toggle} busy={busy}
          variant={listening ? 'danger' : 'secondary'}
          icon={listening ? <Square color={colors.bg} size={18} /> : <Mic color={colors.text} size={18} />}
        />
      )}
      <ErrorNotice error={error ?? detail ?? null} />
      {(error || detail) && (
        <Button label="Android app permissions" variant="ghost" onPress={() => run(() => Linking.openSettings())} />
      )}
    </View>
  );
}

export function NotePads({ pitches, held, onEvent, latch = false }: {
  pitches: readonly number[]; held: readonly number[]; onEvent: (event: InputEvent) => void; latch?: boolean;
}) {
  const { colors } = useTheme();
  const sound = useStudio(s => s.preferences.sound);
  const available = useDevice(s => s.available);
  const listening = useDevice(s => s.status.microphone);
  const sounding = useRef(new Set<number>());
  const sequence = useRef(0);
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    const notes = sounding.current;
    function release() {
      for (const note of notes) {
        try { hardware.stop(note); } catch (reason) { setError(messageOf(reason)); }
      }
      notes.clear();
    }
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') release(); });
    return () => { listener.remove(); release(); };
  }, []));
  function send(pitch: number, down: boolean) {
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
  return (
    <View style={ui.group}>
      <View style={[ui.wrap, { gap: 4 }]}>
        {pitches.map(pitch => {
          const active = held.includes(pitch);
          const name = noteName(pitch);
          const dark = name.includes('#');
          return (
            <Pressable
              key={pitch} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected: active }}
              onPressIn={latch ? undefined : () => send(pitch, true)}
              onPressOut={latch ? undefined : () => send(pitch, false)}
              onPress={latch ? () => send(pitch, !active) : undefined}
              style={{
                minWidth: 48, minHeight: 74, flexGrow: 1, justifyContent: 'flex-end', alignItems: 'center',
                paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.outline,
                backgroundColor: active ? colors.teal : dark ? colors.bg : colors.text,
              }}
            >
              <AppText variant="label" color={dark && !active ? colors.text : colors.bg}>{name}</AppText>
            </Pressable>
          );
        })}
      </View>
      <ErrorNotice error={error} />
    </View>
  );
}
