import { requireOptionalNativeModule } from 'expo';
import { AudioLines, Minus, Plus, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Modal, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { audio } from '../../modules/keyflow-audio';
import { noteName, type DeviceStatus, type InputEvent } from '../contracts';
import { AppText, Button, PressTarget, useTheme } from '../design';
import { validationSong } from '../engine/validation';
import { PracticeTransport } from '../practice/transport';
import { hardware, useDevice } from '../runtime';
import { diagnostic } from '../runtime/errors';
import { Caption, Choices, ErrorNotice, IconAction, Meter, SectionHeader, Stepper, ui, useAction, useSplit } from '../screens/ui';
import { PracticeStage } from '../visuals';
import { createMidiHistory, MidiHistory } from './MidiHistory';
import { chord, note, rapid, sequence, type DebugMidi, type Packet, type Source } from './packets';

const lab = __DEV__ ? requireOptionalNativeModule<Partial<DebugMidi>>('KeyflowAudio') : null;
const song = validationSong();
const routes = { virtual: 'Android Virtual MIDI', fake: 'Fake MIDI' };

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

function Field({ transport, send, connected, channel, velocity }: {
  transport: PracticeTransport; send: (packet: Packet) => void;
  connected: boolean; channel: number; velocity: number;
}) {
  const { colors } = useTheme();
  const { height, fontScale } = useWindowDimensions();
  const frame = useSyncExternalStore(transport.subscribe, transport.snapshot);
  const compact = height < 480 || fontScale >= 1.5;
  const phase = `${frame.index}/${transport.lesson.events.length} · ${frame.phase}`;
  const status = `${song.title} · ${song.tempo} BPM · ${phase}`;
  return (
    <View style={ui.grow}>
      <AppText variant="caption" color={colors.secondary} accessibilityLabel={status}
        numberOfLines={compact ? 1 : 2} adjustsFontSizeToFit={compact} minimumFontScale={0.85}
        style={[ui.numbers, { paddingHorizontal: 12, paddingVertical: 4 }]}>
        {compact ? phase : status}
      </AppText>
      <PracticeStage song={song} events={transport.lesson.events} snapshot={frame} feedback={transport.feedback} view="tiles" labels="all"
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
        const ink = current ? colors.amber : i < index ? colors.teal : colors.text;
        return (
          <PressTarget key={id} accessibilityLabel={`Send ${noteName(midiNote)}`}
            accessibilityHint={`${current ? 'Next in sequence. ' : ''}Send MIDI note ${midiNote} and release it after 220 milliseconds.`}
            disabled={disabled} accessibilityState={{ disabled }} onPress={() => tap(midiNote)}
            style={{
              flexGrow: 1, flexBasis: 56 * fontScale, paddingVertical: 8, alignItems: 'center',
              backgroundColor: i < index ? colors.tealWash : colors.raised, borderRadius: radii.sm,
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
    <View testID="lab-velocity" style={[ui.row, {
      flexShrink: 0, paddingHorizontal: 12, paddingVertical: 4, backgroundColor: colors.raised,
    }]}>
      <View style={[ui.grow, ui.label]}>
        <View style={ui.wrap}>
          <AppText variant="label">Velocity</AppText>
          <AppText variant="heading" color={colors.tealSoft} style={ui.numbers} accessibilityLiveRegion="polite">{value}</AppText>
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
  const status = useDevice(s => s.status);
  const [route, setRoute] = useState<Source>('virtual');
  const [transport, setTransport] = useState(validation);
  const current = useRef(transport);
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
  const sourceColor = status.microphone ? colors.coral : status.simulation === 'fake' ? colors.amber
    : status.simulation === 'virtual' || status.connected?.transport === 'virtual' ? colors.violetText
    : status.connected ? colors.teal : colors.secondary;
  const fail = useCallback((reason: unknown) => {
    diagnostic('MIDI laboratory', reason);
    setError('Simulation stopped. Check the debug build and reconnect.');
  }, [setError]);

  const disconnect = useCallback(async () => {
    ++epoch.current;
    current.current.pause();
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
      history.received.push({ event, source: sourceName(useDevice.getState().status, event) });
    });
    const lifecycle = AppState.addEventListener('change', state => {
      if (state !== 'active') void disconnect().catch(fail);
    });
    const offStatus = useDevice.subscribe(({ status }) => {
      if (active.current && !status.simulation) {
        active.current = false;
        ++epoch.current;
        current.current.pause();
        if (status.error) setError(status.error);
      }
    });
    const timer = setInterval(() => {
      current.current.pulse();
      history.received.flush();
      history.sent.flush();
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
    await lab.sendSimulation([...packet]);
    history.sent.push({ time, source, packet });
  };
  function playKey(packet: Packet) {
    void send(packet).catch(cause => {
      fail(cause);
      void disconnect().catch(fail);
    });
  }
  function start() {
    current.current.pause();
    const next = validation();
    current.current = next;
    next.play({
      source: 'midi', sound: 'app', metronome: false,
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
  function tap(key: number) {
    playPackets([
      { packet: note(key, true, channel, velocity), delay: 220 },
      { packet: note(key, false, channel, 0), delay: 0 },
    ]);
  }
  const disabled = !connected || busy;
  const exit = () => void disconnect().then(close, fail);
  const commands = (
    <ScrollView testID="lab-commands" style={ui.grow} contentContainerStyle={[ui.sections, { padding: 16 }]}>
      <ErrorNotice error={error} />
      {!!notice && <Caption color={colors.amber}>{notice}</Caption>}
      {connected ? (
        <View style={ui.wrap}>
          <Button label="Start validation" style={ui.cell} disabled={busy} onPress={start} />
          <Button label="Disconnect simulator" style={ui.cell} variant="secondary" onPress={() => void disconnect().catch(fail)} />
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
      <View style={ui.group}>
        <SectionHeader title="Validation pads" subtitle="Only received notes advance the target. Nothing is written to Progress." />
        <ValidationPads transport={transport} disabled={disabled} tap={tap} />
        <View style={ui.wrap}>
          <Button label="Send wrong note" style={ui.cell} variant="secondary" disabled={disabled}
            onPress={() => tap(transport.snapshot().current?.notes[0].midiNote === 62 ? 60 : 62)} />
          <Button label="Send chord" style={ui.cell} variant="secondary" disabled={disabled} onPress={() => playPackets([
            { packet: chord(true, channel, velocity), delay: 300 }, { packet: chord(false, channel, 0), delay: 0 },
          ])} />
        </View>
        <Caption>Start validation to play the keyboard. Hold a key to send note-on and lift to release.</Caption>
      </View>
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
      <MidiHistory history={history} />
    </ScrollView>
  );
  return (
    <Modal visible onRequestClose={exit} animationType={motion === 'full' ? 'fade' : 'none'}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={[ui.row, { paddingHorizontal: 12, paddingVertical: compact ? 0 : 4, backgroundColor: colors.backdrop }]}>
          <AudioLines size={24} color={sourceColor} />
          <View style={[ui.grow, short && side && ui.row]}>
            <AppText variant="meta" color={colors.secondary} accessibilityLabel="Developer tools · not graded">
              {compact ? largeText ? 'MIDI LAB' : 'MIDI LAB · UNGRADED' : 'DEVELOPER TOOLS · NOT GRADED'}
            </AppText>
            <AppText variant={compact ? 'label' : 'heading'} color={sourceColor} style={short && side && ui.grow}
              accessibilityLabel={sourceName(status)} accessibilityLiveRegion="polite" numberOfLines={compact ? 1 : 2}>{sourceName(status)}</AppText>
          </View>
          <IconAction label="Close developer tools" icon={<X color={colors.text} />} onPress={exit} />
        </View>
        <View testID="lab-layout" style={[ui.grow, { flexDirection: side ? 'row' : 'column', gap: 8 }]}>
          <Field transport={transport} connected={connected} send={playKey} channel={channel} velocity={velocity} />
          <View style={[side ? { width: Math.min(400, Math.max(300, usable * 0.36)) } : { flex: compact ? 0.7 : 1 },
            { backgroundColor: colors.surface }]}>
            <Velocity value={velocity} onChange={setVelocity} />
            {commands}
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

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
