import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { noteName, type InputEvent, type InputSource } from '@/contracts';
import { AppText, Button, Card, useTheme } from '@/design';
import { usbTools } from '@/dev/diagnostics';
import { hardware, studio, useDevice, useStudio } from '@/runtime';
import { checkTime, MicrophoneTest, MidiPorts, NotePads, useInputListener } from '@/screens/input';
import { delaySummary, emptyTrace, estimateOffset, observe } from '@/screens/inputModel';
import { inputs } from '@/screens/model';
import { back, Caption, Choices, Columns, ErrorNotice, Heading, messageOf, Page, Stepper, ui, useAction } from '@/screens/ui';
import { Keyboard } from '@/visuals/Keyboard';
import { pianoGeometry } from '@/visuals/piano';

const UsbChecks = usbTools?.UsbChecks;

function readTrace(trace: ReturnType<typeof emptyTrace>) {
  return {
    held: [...new Set(trace.keys.values())].sort((a, b) => a - b),
    tested: [...trace.tested].sort((a, b) => a - b),
    delay: delaySummary(trace.ages), sampleCount: trace.ages.length, velocity: trace.velocity,
    peak: trace.peak, last: trace.last,
    pedal: !trace.pedalSeen ? 'Not tested' : trace.pedals.size ? 'Down' : 'Up',
  };
}

function lastEvent(event: InputEvent | null) {
  if (!event) return 'Waiting for a note';
  if (event.eventType === 'pedal') return event.down ? 'Pedal down' : 'Pedal up';
  const down = event.eventType === 'note_on' && event.velocity > 0;
  return `${event.noteName} · ${down ? 'Pressed' : 'Released'}`;
}

function InputStrip({ held, tested }: { held: number[]; tested: number[] }) {
  const [width, setWidth] = useState(0);
  const low = Math.min(36, ...tested);
  const high = Math.max(96, ...tested);
  const geometry = useMemo(() => pianoGeometry([low, high], width, 96), [width, low, high]);
  return (
    <View style={ui.label}>
      <View style={{ height: 96 }} onLayout={e => setWidth(e.nativeEvent.layout.width)} pointerEvents="none">
        {width > 0 && (
          <Keyboard
            geometry={geometry} labels="octaves" active={held} targets={[]} matched={[]} wrong={[]} waiting={false}
          />
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Caption>{noteName(geometry.low)}</Caption>
        <Caption>Live keys</Caption>
        <Caption>{noteName(geometry.high)}</Caption>
      </View>
    </View>
  );
}

function Diagnostics({ source }: { source: InputSource }) {
  const { colors } = useTheme();
  const sound = useStudio(s => s.preferences.sound);
  const offset = useStudio(s => s.preferences.latencyMs);
  const available = useDevice(s => s.available);
  const canClick = useDevice(s => s.available && !s.status.microphone);
  const { busy, run, error, setError } = useAction();
  const trace = useRef(emptyTrace());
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
    trace.current = emptyTrace();
    setData(readTrace(trace.current));
    setEstimate(undefined);
  }
  function onEvent(event: InputEvent) {
    observe(trace.current, event, source === 'touch' ? event.timestampMs : hardware.nowMs());
    setData(readTrace(trace.current));
    if (interval.current !== null && event.eventType === 'note_on' && event.velocity > 0 && taps.current.length < 64) {
      taps.current.push(event.timestampMs);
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
  const names = data.held.map(noteName).join(' · ');
  return (
    <View style={ui.stack}>
      <Card>
        <View style={ui.row}>
          <AppText variant="title" style={ui.grow}>Input test</AppText>
          <Button variant="ghost" label="Reset" onPress={reset} />
        </View>
        <AppText variant="heading" color={colors.teal} accessibilityLiveRegion="polite">{lastEvent(data.last)}</AppText>
        {source !== 'touch' && <InputStrip held={data.held} tested={data.tested} />}
        <AppText>Held: {names || 'None'}</AppText>
        <Caption>{data.tested.length} distinct notes · {data.peak} simultaneous at most</Caption>
        {!!data.tested.length && <Caption>{data.tested.map(noteName).join(' · ')}</Caption>}
        {source === 'midi' && (
          <AppText variant="label">Attack velocity: {data.velocity ?? 'Not tested'} · Pedal: {data.pedal}</AppText>
        )}
        {source === 'microphone' && data.last && data.last.eventType !== 'pedal' && (
          <Caption>Pitch confidence: {Math.round(data.last.confidence * 100)}% · Signal estimate, not a grade</Caption>
        )}
        {source !== 'touch' && (
          <Caption>
            {data.delay ? `Event age · median ${data.delay.median} ms · p95 ${data.delay.p95} ms · ${data.sampleCount} attacks` : 'Event age: not measured'}
            {'\n'}From the input timestamp to this listener, not total instrument latency.
          </Caption>
        )}
        {source === 'touch' && !beat && (
          <>
            <Stepper label="Test octave" min={2} max={7} value={octave} onChange={setOctave} disabled={!!data.held.length} />
            <NotePads
              held={data.held} onEvent={onEvent}
              pitches={Array.from({ length: octave === 7 ? 1 : 12 }, (_, i) => (octave + 1) * 12 + i)}
            />
          </>
        )}
      </Card>
      <Card>
        <AppText variant="heading">Timing calibration</AppText>
        <Caption>Watch two counts. Play one short note on each of the next six beats. This estimates your combined timing offset, including your reaction. It applies to every input.</Caption>
        {beat ? (
          <>
            <View style={[ui.wrap, { justifyContent: 'center' }]}>
              {Array.from({ length: 8 }, (_, i) => (
                <View key={i} style={{
                  width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: colors.outline,
                  backgroundColor: beat === i + 1 ? colors.teal : colors.bg,
                }} />
              ))}
            </View>
            <AppText variant="title" accessibilityLiveRegion="polite">{beat <= 2 ? `Ready · ${beat}` : `Play · ${beat - 2} of 6`}</AppText>
            {source === 'touch' && <NotePads pitches={[60]} held={data.held} onEvent={onEvent} />}
            <Button label="Cancel calibration" variant="secondary" onPress={stop} />
          </>
        ) : (
          <>
            <Button label="Start calibration" variant="secondary" onPress={calibrate} disabled={busy || !!data.held.length} />
            {estimate === null && <Caption color={colors.amber}>Not enough clear taps. Play once per beat and try again.</Caption>}
            {typeof estimate === 'number' && (
              <Button label={`Use measured offset · ${estimate} ms`} onPress={() => save(estimate)} busy={busy} />
            )}
            <Stepper label="Saved offset" value={offset} suffix=" ms" onChange={save} min={-500} max={500} step={5} disabled={busy} />
            <Caption>Positive values compensate for late attacks. Negative values compensate for early ones.</Caption>
            {!!offset && <Button label="Reset to 0 ms" variant="ghost" onPress={() => save(0)} disabled={busy} />}
          </>
        )}
        <ErrorNotice error={error} />
      </Card>
    </View>
  );
}

export default function Devices() {
  const source = useStudio(s => s.preferences.source);
  const status = useDevice(s => s.status);
  const { busy, run, error } = useAction();
  const active = source === 'touch' || (source === 'midi' ? !!status.connected : status.microphone);
  const key = source === 'midi' ? `${status.connected?.id}:${status.port}` : source;
  return (
    <Page wide>
      <Heading title="Instruments" onBack={back} subtitle="Choose the input used for practice." />
      <Columns first={(
        <Card>
          <Choices
            label="Practice input" options={inputs} value={source} disabled={busy}
            onChange={next => run(async () => {
              if (source === next) return;
              if (status.microphone) await hardware.stopMicrophone();
              await studio.preferences({ source: next });
            })}
          />
          <ErrorNotice error={error} />
          {UsbChecks && source === 'midi' && status.connected?.transport === 'usb' && !status.microphone && !status.simulation && (
            <UsbChecks />
          )}
          {source === 'midi' ? <MidiPorts /> : source === 'microphone' ? <MicrophoneTest />
            : <Caption>Play the on-screen keys. Touch does not connect a physical keyboard.</Caption>}
          {source !== 'midi' && status.connected && (
            <Caption>Also connected: {status.connected.name}. MIDI is not the selected practice input.</Caption>
          )}
        </Card>
      )} second={active ? <Diagnostics key={key} source={source} /> : (
        <Card>
          <AppText variant="heading">Input test</AppText>
          <Caption>{source === 'midi' ? 'Open a MIDI port' : 'Start a microphone test'} to check notes and calibrate timing.</Caption>
        </Card>
      )} />
    </Page>
  );
}
