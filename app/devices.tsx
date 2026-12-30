import { RotateCcw, Timer } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Modal, View } from 'react-native';

import { noteName, type InputEvent, type InputSource } from '@/contracts';
import { AppText, Button, Card, Reveal, useTheme } from '@/design';
import { usbTools } from '@/dev/diagnostics';
import { hardware, studio, useDevice, useStudio } from '@/runtime';
import type { SignalMonitor } from '@/screens/InputDiagnostics';
import { InputPiano } from '@/screens/InputKeys';
import { checkTime, InstrumentChoices, MicrophoneTest, MidiPorts, NotePads, useInputListener } from '@/screens/input';
import { emptyTrace, estimateOffset, observe } from '@/screens/inputModel';
import { inputs } from '@/screens/model';
import {
  back, Caption, Columns, ErrorNotice, Heading, messageOf, Page, SectionHeader, Stepper, ui, useAction, useSplit,
} from '@/screens/ui';

const UsbChecks = usbTools?.UsbChecks;
// Keep the diagnostics module out of the student bundle.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const debug: typeof import('@/screens/InputDiagnostics') | null = __DEV__ ? require('@/screens/InputDiagnostics') : null;
const InputDiagnostics = debug?.InputDiagnostics;

function readTrace(trace: ReturnType<typeof emptyTrace>) {
  return {
    held: [...new Set(trace.keys.values())].sort((a, b) => a - b),
    low: Math.min(36, ...trace.tested), high: Math.max(96, ...trace.tested),
    tested: trace.tested.size, peak: trace.peak, last: trace.lastNote,
    diagnostics: debug?.snapshot(trace),
    pedal: !trace.pedalSeen ? 'Not tested' : trace.pedals.size ? 'Down' : 'Up',
  };
}

function InputTest({ source, monitor }: { source: InputSource; monitor?: SignalMonitor }) {
  const { colors } = useTheme();
  const sound = useStudio(s => s.preferences.sound);
  const offset = useStudio(s => s.preferences.latencyMs);
  const available = useDevice(s => s.available);
  const canClick = useDevice(s => s.available && !s.status.microphone);
  const { busy, run, error, setError } = useAction();
  const trace = useRef(emptyTrace());
  const repaint = useRef<number | null>(null);
  const [data, setData] = useState(() => readTrace(emptyTrace()));
  const [octave, setOctave] = useState(4);
  const [beat, setBeat] = useState(0);
  const [estimate, setEstimate] = useState<number | null>();
  const interval = useRef<ReturnType<typeof setInterval> | null>(null);
  const beats = useRef<number[]>([]);
  const taps = useRef<number[]>([]);
  function stop() {
    if (interval.current !== null) clearInterval(interval.current);
    interval.current = null;
    setBeat(0);
  }
  function reset() {
    stop();
    if (repaint.current !== null) cancelAnimationFrame(repaint.current);
    repaint.current = null;
    trace.current = emptyTrace();
    setData(readTrace(trace.current));
    setEstimate(undefined);
  }
  function onEvent(event: InputEvent) {
    const receipt = __DEV__ && event.source !== 'touch' && event.eventType === 'note_on' && event.velocity > 0
      ? hardware.nowMs() : undefined;
    observe(trace.current, event, receipt);
    if (interval.current !== null && event.eventType === 'note_on' && event.velocity > 0 && taps.current.length < 64) {
      taps.current.push(event.timestampMs);
    }
    // Keep every calibration timestamp, but paint a batch of MIDI events just once.
    if (source !== 'midi') setData(readTrace(trace.current));
    else if (repaint.current === null) {
      repaint.current = requestAnimationFrame(() => {
        repaint.current = null;
        setData(readTrace(trace.current));
      });
    }
  }
  useInputListener(source, onEvent, reset);
  function calibrate() {
    reset();
    setError(null);
    taps.current = [];
    beats.current = [];
    function pulse() {
      if (beats.current.length === 8) {
        stop();
        setEstimate(estimateOffset(beats.current, taps.current));
        return;
      }
      try {
        beats.current.push(checkTime(available));
        setBeat(beats.current.length);
        if (canClick && source !== 'microphone' && sound !== 'silent') hardware.click(beats.current.length === 3);
      } catch (reason) {
        stop();
        setError(messageOf(reason));
      }
    }
    interval.current = setInterval(pulse, 800);
    pulse();
  }
  const save = (latencyMs: number) => run(async () => {
    await studio.preferences({ latencyMs });
    setEstimate(undefined);
  });
  const touch = source === 'touch';
  const held = data.held.length > 0;
  const last = data.last ? `${data.last.noteName} · ${data.held.includes(data.last.midiNote) ? 'Pressed' : 'Released'}`
    : 'Waiting for a note';
  const test = (
    <Card tone="hero">
      <SectionHeader title="Input test" subtitle={`${inputs[source]} · Not graded`} action={(
        <Button variant="ghost" label="Reset" disabled={touch && held} onPress={reset}
          icon={<RotateCcw color={colors.primarySoft} size={16} />} />
      )} />
      {touch ? (
        <>
          <Caption>Play the on-screen keys. Touch does not connect a physical keyboard.</Caption>
          <NotePads piano held={data.held} onEvent={onEvent}
            pitches={Array.from({ length: octave === 7 ? 1 : 12 }, (_, i) => (octave + 1) * 12 + i)} />
        </>
      ) : <InputPiano low={data.low} high={data.high} held={data.held} />}
      <View style={ui.label}>
        <AppText variant="title" accessibilityRole="text" color={held ? colors.cyan : colors.text}
          accessibilityLiveRegion="polite">{last}</AppText>
        <Caption>{source === 'microphone' ? 'Current pitch' : 'Held'}: {data.held.map(noteName).join(' · ') || 'None'}</Caption>
        {source === 'microphone' && data.last && (
          <Caption>Pitch confidence: {Math.round(data.last.confidence * 100)}% · Signal estimate, not a grade</Caption>
        )}
        {source === 'midi' && (
          <Caption>{data.tested} distinct notes · Up to {data.peak} together · Pedal: {data.pedal}</Caption>
        )}
      </View>
      {touch && <Stepper label="Test octave" min={2} max={7} value={octave} onChange={setOctave} disabled={held} />}
      {InputDiagnostics && monitor && data.diagnostics && (
        <InputDiagnostics source={source} trace={data.diagnostics} monitor={monitor} />
      )}
    </Card>
  );
  const calibration = (
    <View style={ui.stack}>
      <View style={ui.row}>
        <Timer size={22} color={colors.blue} />
        <AppText variant="title" style={ui.grow}>Timing calibration</AppText>
      </View>
      <Caption>Watch two counts, then play one short note on each of six beats. The estimate includes your reaction time and applies to every input.</Caption>
      <Button label="Start calibration" variant="secondary" onPress={calibrate} disabled={busy || held} />
      {estimate === null && (
        <AppText variant="caption" accessibilityLiveRegion="polite" color={colors.amber}>
          Not enough clear taps. Play once per beat and try again.
        </AppText>
      )}
      {typeof estimate === 'number' && (
        <Button label={`Use measured offset · ${estimate} ms`} onPress={() => save(estimate)} busy={busy} />
      )}
      <Stepper label="Saved offset" value={offset} suffix=" ms" onChange={save} min={-500} max={500} step={5} disabled={busy} />
      <Caption>Positive values compensate for late attacks. Negative values compensate for early ones.</Caption>
      {!!offset && <Button label="Reset to 0 ms" variant="ghost" onPress={() => save(0)} disabled={busy} />}
      <ErrorNotice error={error} />
    </View>
  );
  return (
    <>
      <View importantForAccessibility={beat ? 'no-hide-descendants' : 'auto'} style={ui.sections}>
        {touch ? <Columns first={test} second={calibration} /> : <>{test}{calibration}</>}
      </View>
      {beat > 0 && (
        <Modal visible onRequestClose={stop}>
          <Page>
            <Heading title="Timing calibration" subtitle={inputs[source]} onBack={stop} />
            <Card tone="hero">
              <AppText variant="display" accessibilityLiveRegion="polite" style={ui.numbers}
                color={beat <= 2 ? colors.amber : colors.primary}>
                {beat <= 2 ? `Ready · ${beat}` : `Play · ${beat - 2} of 6`}
              </AppText>
              <View style={ui.row}>
                {Array.from({ length: 8 }, (_, i) => (
                  <View key={i} style={{
                    flex: 1, height: 12, borderRadius: 6,
                    backgroundColor: beat !== i + 1 ? colors.bg : i < 2 ? colors.amber : colors.primary,
                  }} />
                ))}
              </View>
              {touch ? <NotePads pitches={[60]} held={data.held} onEvent={onEvent} /> : <Caption>{last}</Caption>}
            </Card>
            <Button label="Cancel calibration" variant="secondary" onPress={stop} />
          </Page>
        </Modal>
      )}
    </>
  );
}

export default function Devices() {
  const split = useSplit();
  const [monitor] = useState(() => debug?.createSignalMonitor());
  const source = useStudio(s => s.preferences.source);
  const status = useDevice(s => s.status);
  const { busy, run, error } = useAction();
  const active = source === 'touch' || (source === 'midi' ? !!status.connected : status.microphone);
  const key = source === 'midi' ? `${status.connected?.id}:${status.port}` : source;
  function choose(next: InputSource) {
    if (source === next) return;
    void run(async () => {
      if (status.microphone) await hardware.stopMicrophone();
      await studio.preferences({ source: next });
    });
  }
  const test = active ? <InputTest key={key} source={source} monitor={monitor} /> : (
    <View style={ui.group}>
      <SectionHeader title="Input test" />
      <Caption>{source === 'midi' ? 'Open a MIDI port' : 'Start a microphone test'} to check notes and calibrate timing.</Caption>
    </View>
  );
  return (
    <Page wide={split}>
      <Heading title="Instruments" onBack={back} />
      <Reveal style={ui.stack}>
        <AppText variant="display" accessibilityRole="header">How would you like to play?</AppText>
        <InstrumentChoices value={source} onChange={choose} disabled={busy} horizontal={split} />
        <ErrorNotice error={error} />
        {source !== 'midi' && status.connected && (
          <Caption>Also connected: {status.connected.name}. MIDI is not the selected practice input.</Caption>
        )}
      </Reveal>
      {source === 'touch' ? test : (
        <Columns first={(
          <>
            {source === 'midi' ? <MidiPorts /> : <MicrophoneTest onSignal={monitor?.update} />}
            {UsbChecks && source === 'midi' && status.connected?.transport === 'usb' && !status.microphone && !status.simulation && (
              <UsbChecks />
            )}
          </>
        )} second={test} />
      )}
    </Page>
  );
}
