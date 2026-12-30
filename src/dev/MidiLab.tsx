import { requireOptionalNativeModule } from 'expo';
import { AudioLines, Minus, PanelRightClose, PanelRightOpen, Play, Plus, SlidersHorizontal, Unplug, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Modal, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { audio } from '../../modules/keyflow-audio';
import {
  looks, noteName, presets, selectLook, type DeviceStatus, type InputEvent, type LessonPhase,
  type Preset, type Song, type VisualizerPreferences,
} from '../contracts';
import { AppText, Button, Chip, PressTarget, useTheme } from '../design';
import { validationSong } from '../engine/validation';
import { qualities, VisualizerModes } from '../practice/VisualizerSettings';
import { PracticeTransport } from '../practice/transport';
import { hardware, useDevice } from '../runtime';
import { diagnostic } from '../runtime/errors';
import { Caption, Choices, ErrorNotice, IconAction, Meter, SectionHeader, Stepper, ui, useAction, useSplit } from '../screens/ui';
import { PracticeStage } from '../visuals';
import { createMidiHistory, MidiHistory, MidiMonitor } from './MidiHistory';
import { chord, note, rapid, sequence, type DebugMidi, type Packet, type Source } from './packets';

const lab = __DEV__ ? requireOptionalNativeModule<Partial<DebugMidi>>('KeyflowAudio') : null;
const song = validationSong();
const routes = { virtual: 'Android Virtual MIDI', fake: 'Fake MIDI' };
const phaseLabels: Record<LessonPhase, string> = {
  IDLE: 'Ready', COUNTDOWN: 'Count in', APPROACHING: 'Coming up', WAITING_FOR_INPUT: 'Listening',
  PARTIAL_CHORD: 'Chord', CORRECT: 'On target', WRONG_INPUT: 'Try again', RETRY: 'Retry', COMPLETED: 'Complete', PAUSED: 'Paused',
};
const studySong: Song = {
  ...song, id: 'silent-harmony-study', title: 'Silent harmony', tempo: 60,
  tracks: [{ ...song.tracks[0], notes: [
    ...[60, 64, 67].map(midiNote => ({ id: `triad-${midiNote}`, midiNote, measure: 1, startBeat: 0, durationBeats: 1 })),
    { id: 'sustain', midiNote: 60, measure: 1, startBeat: 1, durationBeats: 2 },
    { id: 'next', midiNote: 62, measure: 1, startBeat: 3, durationBeats: 1 },
  ] }],
};
const travelSong: Song = {
  ...studySong, id: 'key-travel-study', title: 'Key travel',
  tracks: [{ ...song.tracks[0], notes: [60, 61, 62].map((midiNote, startBeat) => ({
    id: `travel-${midiNote}`, midiNote, measure: 1, startBeat, durationBeats: 1,
  })) }],
};

// The transcript keeps 80 rows. Measure the complete synthetic burst before it is truncated,
// using the existing input observer and the evaluator's actual decisions, not button presses.
function observeStudy(transport: PracticeTransport, piece: Song) {
  const expected: number[] = [];
  const ids = new Set<string>();
  const ages: number[] = [];
  const accepted: number[] = [];
  let repeats = 0, mismatches = 0, timeouts = 0;
  let latest = '';
  let dirty = true;
  const off = transport.subscribeDecisions(batch => {
    for (const decision of batch) {
      if (decision.kind === 'muted' && decision.reason === 'timeout') timeouts++;
      if (decision.kind !== 'accepted') continue;
      if (accepted.length < 4) accepted.push(decision.hits.length);
      else mismatches++;
      // Bridge the guest's monotonic time to a wall-clock interval for the capture sampler.
      const attack = Math.max(...decision.hits.map(hit => hit.attackMs));
      const before = Date.now();
      const age = transport.nowMs() - attack;
      latest = `Last onset ${Math.floor(before - age)}–${Math.ceil(Date.now() + 1 - age)} ms · accepted in ${(decision.clockMs - attack).toFixed(1)} ms`;
    }
    dirty = true;
  });
  return {
    off,
    sending(packet: Packet) {
      for (let i = 0; i < packet.length; i += 3) {
        if (expected.length >= 128) { mismatches++; break; }
        expected.push((packet[i] << 16) | (packet[i + 1] << 8) | packet[i + 2]);
      }
      dirty = true;
    },
    receive(event: InputEvent) {
      dirty = true;
      if (ages.length >= 128 || event.source !== 'midi' || event.eventType === 'pedal') { mismatches++; return; }
      const status = (event.eventType === 'note_on' ? 0x90 : 0x80) | (event.channel ?? 0);
      if (expected[ages.length] !== ((status << 16) | (event.midiNote << 8) | event.velocity)) mismatches++;
      if (ids.has(event.id)) repeats++;
      ids.add(event.id);
      ages.push(transport.nowMs() - event.timestampMs);
    },
    read() {
      if (!dirty) return;
      dirty = false;
      const sorted = [...ages].sort((a, b) => a - b);
      const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1]?.toFixed(1) ?? '—';
      const lines = [
        `Study events ${ages.length}/${expected.length} · duplicate IDs ${repeats} · mismatches ${mismatches} · held ${transport.snapshot().held.length}`,
        `Accepted ${accepted.join('+') || 'none'} · timeouts ${timeouts} · receipt p50/p95 ${percentile(0.5)}/${percentile(0.95)} ms`,
        latest,
      ].filter(Boolean);
      return { piece, lines };
    },
  };
}

function sourceName(status: DeviceStatus, input?: InputEvent) {
  if (input?.source === 'microphone' || (!input && status.microphone)) return 'Microphone';
  if (status.simulation) return routes[status.simulation];
  if (status.connected?.transport === 'virtual') return routes.virtual;
  if (status.connected) return `Physical MIDI: ${status.connected.name}`;
  return 'Disconnected';
}

function validation() {
  return new PracticeTransport(song, { countInBeats: 0 }, audio);
}

function Field({ transport, send, connected, channel, velocity, piece, look }: {
  transport: PracticeTransport; send: (packet: Packet) => void;
  connected: boolean; channel: number; velocity: number; piece: Song; look?: VisualizerPreferences;
}) {
  const { colors } = useTheme();
  const { height, fontScale } = useWindowDimensions();
  const frame = useSyncExternalStore(transport.subscribe, transport.displaySnapshot);
  const compact = height < 480 || fontScale >= 1.5;
  const count = `${frame.index}/${transport.lesson.events.length}`;
  const status = `${piece.title} · ${piece.tempo} BPM · ${count} · ${frame.phase}`;
  return (
    <View style={ui.grow}>
      <View style={[ui.row, styles.piece]} accessible accessibilityLabel={status}>
        {!compact && <AppText variant="caption" numberOfLines={1} style={ui.grow} color={colors.secondary}>
          {piece === song ? 'Validation' : piece.title} · {piece.tempo} BPM
        </AppText>}
        <AppText variant="label" numberOfLines={1} color={colors.primarySoft} style={[ui.numbers, { flexShrink: 1 }]}>
          {count} · {phaseLabels[frame.phase]}
        </AppText>
      </View>
      <PracticeStage song={piece} events={transport.lesson.events} snapshot={frame} feedback={transport.feedback} view="tiles" labels="all"
        transport={transport} visualizer={look}
        onKey={connected ? (pitch, down) => send(note(pitch, down, channel, velocity)) : undefined} />
    </View>
  );
}

function ValidationPads({ transport, disabled, tap }: {
  transport: PracticeTransport; disabled: boolean; tap: (key: number) => void;
}) {
  const { colors, radii, name } = useTheme();
  const { fontScale } = useWindowDimensions();
  const index = useSyncExternalStore(transport.subscribe, () => transport.snapshot().index);
  return (
    <View style={ui.wrap}>
      {song.tracks[0].notes.map(({ midiNote, id }, i) => {
        const current = i === index;
        const ink = current ? colors.amber : i < index ? colors.primary : colors.text;
        return (
          <PressTarget key={id} accessibilityLabel={`Send ${noteName(midiNote)}`}
            accessibilityHint={`${current ? 'Next in sequence. ' : ''}Send MIDI note ${midiNote} and release it after 220 milliseconds.`}
            disabled={disabled} accessibilityState={{ disabled }} onPress={() => tap(midiNote)}
            style={{
              flexGrow: 1, flexBasis: 56 * fontScale, paddingVertical: 8, alignItems: 'center',
              backgroundColor: i < index ? colors.selection : colors.raised, borderRadius: radii.sm,
              borderWidth: 1, borderColor: current ? colors.amber : name === 'contrast' ? colors.outline : 'transparent',
            }}>
            <AppText variant="heading" color={ink}>{noteName(midiNote)}</AppText>
            <AppText variant="meta" style={ui.numbers} color={colors.secondary}>
              {current ? 'Next' : i < index ? 'Done' : midiNote}
            </AppText>
          </PressTarget>
        );
      })}
    </View>
  );
}

function Velocity({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const { colors } = useTheme();
  return (
    <View testID="lab-velocity" style={[ui.row, styles.velocity, { borderColor: colors.divider }]}>
      <View style={[ui.grow, ui.label]}>
        <View style={ui.wrap}>
          <AppText variant="label">Velocity</AppText>
          <AppText variant="heading" color={colors.primarySoft} style={ui.numbers} accessibilityLiveRegion="polite">{value}</AppText>
        </View>
        <Meter value={value / 127} label="Velocity relative to 127" />
      </View>
      <IconAction label="Decrease Velocity" icon={<Minus color={colors.text} />} disabled={value <= 1} onPress={() => onChange(value - 1)} />
      <IconAction label="Increase Velocity" icon={<Plus color={colors.text} />} disabled={value >= 127} onPress={() => onChange(value + 1)} />
    </View>
  );
}

function Lab({ close }: { close: () => void }) {
  const { colors, motion } = useTheme();
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const usable = width - insets.left - insets.right;
  const short = height - insets.top - insets.bottom < 480;
  const largeText = fontScale >= 1.5;
  const compact = short || (largeText && usable < 520);
  const side = useSplit() || (usable >= 500 && short) || (usable >= 840 && usable >= height);
  const wide = usable >= 850 * fontScale;
  const [expanded, setExpanded] = useState(true);
  const [mode, setMode] = useState<VisualizerPreferences['mode']>('concert');
  const ToggleIcon = !side ? SlidersHorizontal : expanded ? PanelRightClose : PanelRightOpen;
  const toggleLabel = expanded ? 'Collapse MIDI inspector' : 'Expand MIDI inspector';
  const status = useDevice(s => s.status);
  const [route, setRoute] = useState<Source>('virtual');
  const [transport, setTransport] = useState(validation);
  const current = useRef(transport);
  const observer = useRef<ReturnType<typeof observeStudy> | null>(null);
  const [study, setStudy] = useState<{ piece: Song; lines: string[] } | null>(null);
  const [channel, setChannel] = useState(0);
  const [velocity, setVelocity] = useState(100);
  const [pitch, setPitch] = useState(60);
  const [gap, setGap] = useState(700);
  const [history] = useState(createMidiHistory);
  const [notice, setNotice] = useState('');
  const { error, setError, busy, run } = useAction();
  const epoch = useRef(0);
  const active = useRef(false);
  const connecting = useRef(false);
  const connected = !!status.simulation;
  const hosted = __DEV__ && process.env.EXPO_PUBLIC_KEYFLOW_HOSTED_STUDY === '1';
  const allowStudy = hosted && status.simulation === 'fake' && !status.connected && !status.microphone;
  const [quality, setQuality] = useState<VisualizerPreferences['quality']>('medium');
  const [preset, setPreset] = useState<Preset>();
  const scene = preset ?? (study?.piece === studySong ? 'stardust' : study?.piece === travelSong ? 'cinematic' : 'aurora');
  const concert = !!study || mode === 'concert';
  const look = useMemo(() => concert ? selectLook(scene, quality) : undefined, [concert, scene, quality]);
  const sourceColor = status.microphone ? colors.coral : status.simulation === 'fake' ? colors.cyan
    : status.simulation === 'virtual' || status.connected?.transport === 'virtual' ? colors.violetText
    : status.connected ? colors.primary : colors.secondary;
  const fail = useCallback((reason: unknown) => {
    diagnostic('MIDI laboratory', reason);
    setError('Simulation stopped. Check the debug build and reconnect.');
  }, [setError]);

  const disconnect = useCallback(async () => {
    ++epoch.current;
    current.current.pause();
    observer.current?.off();
    observer.current = null;
    if (active.current || connecting.current || useDevice.getState().status.simulation) {
      active.current = connecting.current = false;
      audio.silence();
      await lab?.stopSimulation?.();
      await hardware.refresh();
    }
  }, []);

  useEffect(() => {
    if (!lab?.startSimulation || !lab.sendSimulation || !lab.stopSimulation) {
      setError('Use a debug Android build with the MIDI test service.');
      return;
    }
    const off = audio.onInput(event => {
      const status = useDevice.getState().status;
      if (status.simulation === 'fake') observer.current?.receive(event);
      history.received.push({ event, source: sourceName(status, event) });
    });
    const lifecycle = AppState.addEventListener('change', state => {
      if (state !== 'active') void disconnect().catch(fail);
    });
    const offStatus = useDevice.subscribe(({ status }) => {
      if (active.current && !status.simulation) {
        active.current = false;
        ++epoch.current;
        current.current.pause();
        observer.current?.off();
        observer.current = null;
        if (status.error) setError(status.error);
      }
    });
    const timer = setInterval(() => {
      current.current.pulse();
      history.received.flush();
      history.sent.flush();
      const summary = observer.current?.read();
      if (summary) setStudy(summary);
    }, 32);
    return () => {
      clearInterval(timer);
      lifecycle.remove();
      offStatus();
      off();
      void disconnect().catch(fail);
    };
  }, [disconnect, fail, history, setError]);

  async function connect() {
    if (!lab?.startSimulation) throw new Error('Install the debug Android build.');
    if (status.connected || status.microphone) throw new Error('Disconnect the input in Devices before simulating.');
    const ticket = ++epoch.current;
    connecting.current = true;
    setNotice('');
    try {
      try {
        await lab.startSimulation(route);
      } catch (cause) {
        if (route !== 'virtual' || epoch.current !== ticket) throw cause;
        diagnostic('Virtual MIDI unavailable', cause);
        await lab.stopSimulation?.();
        if (epoch.current !== ticket) return;
        await lab.startSimulation('fake');
        setNotice('Android Virtual MIDI unavailable. Using Fake MIDI; Android ports were not tested.');
      }
      if (epoch.current !== ticket) {
        await lab.stopSimulation?.();
        return;
      }
      await hardware.refresh();
      if (epoch.current !== ticket) return;
      if (!useDevice.getState().status.simulation) throw new Error('Test input did not open. Reconnect.');
      active.current = true;
      if (study) {
        current.current = validation();
        setTransport(current.current);
        setStudy(null);
      }
    } catch (cause) {
      await disconnect();
      throw cause;
    } finally {
      connecting.current = false;
    }
  }

  const send = async (packet: Packet) => {
    if (!active.current || !lab?.sendSimulation) throw new Error('Connect the simulator first.');
    const time = audio.nowMs();
    const source = sourceName(useDevice.getState().status);
    observer.current?.sending(packet);
    await lab.sendSimulation([...packet]);
    history.sent.push({ time, source, packet });
  };
  function playKey(packet: Packet) {
    void send(packet).catch(cause => {
      fail(cause);
      void disconnect().catch(fail);
    });
  }
  function start(piece = song) {
    const silent = piece !== song;
    if (silent && !allowStudy) return;
    current.current.pause();
    observer.current?.off();
    const next = silent ? new PracticeTransport(piece, { countInBeats: 0, strictHold: piece === studySong }, audio) : validation();
    observer.current = silent ? observeStudy(next, piece) : null;
    setStudy(observer.current?.read() ?? null);
    current.current = next;
    next.play({
      source: 'midi', sound: hosted ? 'silent' : 'app', metronome: false,
      onAudioError(cause) {
        fail(cause);
        void disconnect().catch(fail);
      },
    });
    setTransport(next);
  }
  function playPackets(packets: { packet: Packet; delay: number }[], restart = false) {
    void run(async () => {
      const ticket = epoch.current;
      if (restart) start();
      try {
        for (const { packet, delay } of packets) {
          if (ticket !== epoch.current) break;
          await send(packet);
          if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
        }
      } catch (cause) {
        await disconnect();
        throw cause;
      }
    });
  }
  function tap(key: number, duration = 220) {
    playPackets([
      { packet: note(key, true, channel, velocity), delay: duration },
      { packet: note(key, false, channel, 0), delay: 0 },
    ]);
  }
  const disabled = !connected || busy;
  const exit = () => void disconnect().then(close, fail);
  const notices = (
    <>
      <ErrorNotice error={error} />
      {!!notice && <Caption color={colors.amber}>{notice}</Caption>}
    </>
  );
  const studyControls = allowStudy && (
    <View style={ui.group}>
      <Choices label="Study quality" options={qualities} value={quality} onChange={setQuality} disabled={busy} />
      <AppText variant="label">Study scene</AppText>
      <View style={ui.wrap}>
        {presets.map(id => (
          <Chip key={id} label={looks[id].label} selected={concert && scene === id} disabled={busy}
            onPress={() => { setMode('concert'); setPreset(id); }} />
        ))}
      </View>
    </View>
  );
  const commands = (
    <ScrollView testID="lab-commands" style={ui.grow} contentContainerStyle={[ui.stack, styles.commands]}>
      {notices}
      {!wide && (compact || largeText) && <MidiMonitor history={history} />}
      {connected ? (
        <View style={ui.wrap}>
          <Button label="Start" accessibilityLabel="Start validation" icon={<Play size={18} color={colors.bg} />}
            style={ui.cell} disabled={busy} onPress={() => start()} />
          <Button label="Disconnect" accessibilityLabel="Disconnect simulator" icon={<Unplug size={18} color={colors.secondary} />}
            style={[ui.cell, { flexBasis: 160 * Math.max(1, fontScale) }]} variant="secondary"
            onPress={() => void disconnect().catch(fail)} />
        </View>
      ) : (
        <View style={ui.group}>
          <Choices label="Test input" value={route} options={routes} onChange={setRoute} disabled={busy} />
          <Button label="Connect simulator" busy={busy} onPress={() => run(connect)} />
          <Caption>{route === 'virtual'
            ? 'Opens an Android MIDI port. If unavailable, the test falls back to Fake MIDI.'
            : 'Sends bytes straight to the parser without testing Android MIDI ports.'}</Caption>
        </View>
      )}
      {allowStudy && <View style={ui.wrap}>
        <Button label="Start silent study" style={ui.cell} variant="secondary" disabled={busy} onPress={() => start(studySong)} />
        <Button label="Key travel study" style={ui.cell} variant="secondary" disabled={busy} onPress={() => start(travelSong)} />
      </View>}
      {allowStudy && study ? (
        <View style={ui.group}>
          {study.piece === travelSong ? <>
            <Caption>{`Ungraded · ${looks[scene].label} · ${quality}`}</Caption>
            <View style={ui.wrap}>
              {[60, 61].map(p => <Button key={p} label={`Hold ${noteName(p)}`} style={ui.cell}
                disabled={busy} onPress={() => tap(p, 2700)} />)}
            </View>
          </> : <>
          <Caption>{`Ungraded · strict holds · ${looks[scene].label} · ${quality}`}</Caption>
          <View style={ui.wrap}>
            <Button label="Partial chord" style={ui.cell} disabled={busy} onPress={() => playPackets([
              { packet: note(60, true, channel, velocity), delay: 650 },
              { packet: note(60, false, channel, 0), delay: 0 },
            ])} />
            <Button label="Play C E G" style={ui.cell} disabled={busy} onPress={() => playPackets([
              { packet: chord(true, channel, velocity), delay: 1700 },
              { packet: chord(false, channel, 0), delay: 0 },
            ])} />
            <Button label="Sustain C4" style={ui.cell} disabled={busy} onPress={() => playPackets([
              { packet: note(60, true, channel, velocity), delay: 2700 },
              { packet: note(60, false, channel, 0), delay: 0 },
            ])} />
            <Button label="Burst 100" style={ui.cell} disabled={busy} onPress={() => playKey(rapid(channel, velocity))} />
          </View>
          </>}
          {study.lines.map(line => <AppText key={line} variant="caption" color={colors.secondary} style={ui.numbers}
            accessibilityLabel={line}>{line}</AppText>)}
          {studyControls}
        </View>
      ) : <>
      <View style={ui.group}>
        <SectionHeader title="Validation pads" subtitle="Only received notes advance the phrase." />
        <ValidationPads transport={transport} disabled={disabled} tap={tap} />
        <View style={ui.wrap}>
          <Button label="Send wrong note" style={ui.cell} variant="secondary" disabled={disabled}
            onPress={() => tap(transport.snapshot().current?.notes[0].midiNote === 62 ? 60 : 62)} />
          <Button label="Send chord" style={ui.cell} variant="secondary" disabled={disabled} onPress={() => playPackets([
            { packet: chord(true, channel, velocity), delay: 300 }, { packet: chord(false, channel, 0), delay: 0 },
          ])} />
        </View>
        <Caption>Press Start, then hold a key to send note-on. Lift to release. Nothing is saved to Progress.</Caption>
      </View>
      {!wide && <VisualizerModes mode={mode} onChange={setMode} />}
      <MidiHistory history={history} />
      {studyControls}
      <View style={ui.group}>
        <AppText variant="heading">Sequence & burst</AppText>
        <Stepper label="Sequence spacing" suffix=" ms" step={50} min={50} max={3000} value={gap} onChange={setGap} />
        <View style={ui.wrap}>
          <Button label="Run full sequence" variant="secondary" style={ui.cell} disabled={disabled}
            accessibilityHint="Restart validation and send all four notes at this spacing."
            onPress={() => playPackets(sequence(channel, velocity, gap), true)} />
          <Button label="Send rapid input" variant="secondary" style={ui.cell} disabled={disabled}
            accessibilityHint="Send 50 note-on and note-off pairs in one packet."
            onPress={() => playKey(rapid(channel, velocity))} />
        </View>
      </View>
      <View style={ui.group}>
        <SectionHeader title="Manual notes" subtitle="Release on the same pitch and channel with note-off or a zero-velocity note-on." />
        <Stepper label="Channel" min={1} max={16} value={channel + 1} onChange={n => setChannel(n - 1)} />
        <Stepper label={`Pitch · ${noteName(pitch)}`} min={0} max={127} value={pitch} onChange={setPitch} />
        <View style={ui.wrap}>
          <Button label="Send note-on" disabled={disabled} style={ui.cell} variant="secondary"
            onPress={() => playKey(note(pitch, true, channel, velocity))} />
          <Button label="Send note-off" disabled={disabled} style={ui.cell} variant="secondary"
            onPress={() => playKey(note(pitch, false, channel, 0))} />
        </View>
        <Button label="Velocity zero" disabled={disabled} variant="ghost" onPress={() => playKey(note(pitch, true, channel, 0))} />
      </View>
      <View style={ui.group}>
        <AppText variant="heading">Pedal & bend</AppText>
        <View style={ui.wrap}>
          {[127, 0].map(value => <Button key={value} label={value ? 'Pedal down' : 'Pedal up'}
            disabled={disabled} style={ui.cell} variant="secondary" onPress={() => playKey([176 + channel, 64, value])} />)}
        </View>
        <Button label="Pitch bend" disabled={disabled} variant="ghost" onPress={() => playKey([224 + channel, 0, 88, 0, 64])} />
      </View>
      </>}
      {allowStudy && study && <MidiHistory history={history} />}
    </ScrollView>
  );
  return (
    <Modal visible onRequestClose={exit} animationType={motion === 'full' ? 'fade' : 'none'}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={[ui.row, styles.toolbar, { paddingVertical: compact ? 0 : 6, backgroundColor: colors.backdrop }]}>
          {!largeText && <View style={[styles.mark, { backgroundColor: colors.selection }]}>
            <AudioLines size={22} color={colors.primarySoft} />
          </View>}
          <View style={[ui.grow, short && side && ui.row]}>
            <AppText variant="meta" color={colors.secondary} accessibilityLabel="Developer tools · not graded">
              {compact && largeText ? 'MIDI LAB' : 'MIDI LAB · UNGRADED'}
            </AppText>
            <AppText variant={compact ? 'label' : 'heading'} color={sourceColor} style={short && side && ui.grow}
              accessibilityLabel={sourceName(status)} accessibilityLiveRegion="polite" numberOfLines={compact ? 1 : 2}>{sourceName(status)}</AppText>
          </View>
          {wide && !study && <View style={styles.modes}><VisualizerModes mode={mode} onChange={setMode} /></View>}
          {wide && <MidiMonitor history={history} />}
          {wide ? (
            <PressTarget accessibilityLabel={toggleLabel} accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}
              style={[ui.row, styles.inspectorAction, { backgroundColor: expanded ? colors.selection : colors.raised }]}>
              <ToggleIcon size={20} color={colors.primarySoft} />
              <AppText variant="label" color={colors.primarySoft}>Inspector</AppText>
            </PressTarget>
          ) : <IconAction label={toggleLabel} icon={<ToggleIcon color={colors.primarySoft} />} selected={expanded}
            onPress={() => setExpanded(!expanded)} />}
          <IconAction label="Close developer tools" icon={<X color={colors.text} />} onPress={exit} />
        </View>
        {!expanded && !wide && <MidiMonitor history={history} />}
        {!expanded && notices}
        <View testID="lab-layout" style={[ui.grow, { flexDirection: side ? 'row' : 'column' }]}>
          <Field transport={transport} piece={study?.piece ?? song} look={look}
            connected={connected && !study} send={playKey} channel={channel} velocity={velocity} />
          {expanded && <View testID="lab-inspector" style={[
            side ? { width: Math.min(356, usable * 0.47, Math.max(280, usable * 0.32)), borderTopLeftRadius: 24 }
              : { flex: compact ? 0.7 : 1, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
            { backgroundColor: colors.surface, overflow: 'hidden' },
          ]}>
            <Velocity value={velocity} onChange={setVelocity} />
            {!wide && !compact && !largeText && <MidiMonitor history={history} />}
            {commands}
          </View>}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  toolbar: { paddingHorizontal: 12 },
  mark: { width: 40, height: 40, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  modes: { width: 210 },
  inspectorAction: { paddingHorizontal: 14, borderRadius: 18 },
  velocity: { flexShrink: 0, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  commands: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 24 },
  piece: { paddingHorizontal: 16, paddingVertical: 5 },
});

export default function DeveloperTools() {
  const [open, setOpen] = useState(false);
  if (!__DEV__) return null;
  return (
    <>
      <Button label="Developer tools" variant="secondary" onPress={() => setOpen(true)} />
      {open && <Lab close={() => setOpen(false)} />}
    </>
  );
}
