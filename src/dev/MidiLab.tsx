import { requireOptionalNativeModule } from 'expo';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Modal, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { audio } from '../../modules/keyflow-audio';
import { noteName, type DeviceStatus, type InputEvent } from '../contracts';
import { Button, AppText, useTheme } from '../design';
import { validationSong } from '../engine/validation';
import { PracticeTransport } from '../practice/transport';
import { hardware, useDevice } from '../runtime';
import { diagnostic } from '../runtime/errors';
import { Caption, Choices, ErrorNotice, Stepper, ui, useAction, useSplit } from '../screens/ui';
import { PracticeStage } from '../visuals';
import { chord, note, rapid, sequence, type DebugMidi, type Packet, type Source } from './packets';

const lab = requireOptionalNativeModule<Partial<DebugMidi>>('KeyflowAudio');
const song = validationSong();
const routes = { virtual: 'Android Virtual MIDI', fake: 'Fake MIDI' };

function sourceName(status: DeviceStatus, input?: InputEvent) {
  if (input?.source === 'microphone' || (!input && status.microphone)) return 'Microphone';
  if (status.simulation) return routes[status.simulation];
  if (status.connected?.transport === 'virtual') return routes.virtual;
  if (status.connected) return `Physical MIDI: ${status.connected.name}`;
  return 'Disconnected';
}

function formatEvent(event: InputEvent) {
  const time = Math.floor(event.timestampMs);
  const stamp = `${Math.floor(time / 60_000)}:${String(Math.floor(time / 1000) % 60).padStart(2, '0')}.${String(time % 1000).padStart(3, '0')}`;
  const action = event.eventType === 'pedal' ? `CC64 ${event.down ? 'down' : 'up'}`
    : `${event.eventType.toUpperCase()} ${event.noteName} ${event.midiNote} v${event.velocity}`;
  return `${stamp} ${sourceName(useDevice.getState().status, event)} ${action}${event.channel === undefined ? '' : ` ch${event.channel + 1}`}`;
}

function validation() {
  return new PracticeTransport(song, { countInBeats: 0 }, audio);
}

function Field({ transport, send, connected, channel, velocity }: {
  transport: PracticeTransport; send: (packet: Packet) => void;
  connected: boolean; channel: number; velocity: number;
}) {
  const frame = useSyncExternalStore(transport.subscribe, transport.snapshot);
  return (
    <View style={ui.grow}>
      <Caption>{song.title} · {song.tempo} BPM · {frame.index}/4 · {frame.phase}</Caption>
      <PracticeStage song={song} events={transport.lesson.events} snapshot={frame} view="tiles" labels="all"
        onKey={connected ? (pitch, down) => send(note(pitch, down, channel, velocity)) : undefined} />
    </View>
  );
}

function Lab({ close }: { close: () => void }) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const side = useSplit() || (width >= 600 && height < 440);
  const status = useDevice(s => s.status);
  const [route, setRoute] = useState<Source>('virtual');
  const [transport, setTransport] = useState(validation);
  const current = useRef(transport);
  const [channel, setChannel] = useState(0);
  const [velocity, setVelocity] = useState(100);
  const [pitch, setPitch] = useState(60);
  const [gap, setGap] = useState(700);
  const [log, setLog] = useState<string[]>([]);
  const pending = useRef<string[]>([]);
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
      if (pending.current.length === 80) pending.current.shift();
      pending.current.push(formatEvent(event));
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
      if (pending.current.length) {
        const messages = pending.current.splice(0).reverse();
        setLog(lines => messages.concat(lines).slice(0, 80));
      }
    }, 32);
    return () => {
      clearInterval(timer);
      lifecycle.remove();
      offStatus();
      off();
      void disconnect().catch(fail);
    };
  }, [disconnect, fail, setError]);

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
    await lab.sendSimulation([...packet]);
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
        <ScrollView testID="lab-commands" style={ui.grow} contentContainerStyle={{ gap: 12, padding: 12 }}>
          <ErrorNotice error={error} />
          {!!notice && <Caption color={colors.amber}>{notice}</Caption>}
          {connected ? (
            <View style={ui.wrap}>
              <Button label="Start validation" disabled={busy} onPress={start} />
              <Button variant="secondary" label="Disconnect simulator" onPress={() => void disconnect().catch(fail)} />
            </View>
          ) : (
            <>
              <Choices label="Test input" value={route} options={routes} onChange={setRoute} disabled={busy} />
              <Button label="Connect simulator" busy={busy} onPress={() => run(connect)} />
            </>
          )}
          <View style={ui.wrap}>
            {[60, 62, 64, 67].map(n => <Button key={n} label={`Send ${noteName(n)}`} variant="secondary"
              disabled={disabled} onPress={() => tap(n)} />)}
            <Button label="Send wrong note" variant="secondary" disabled={disabled}
              onPress={() => tap(transport.snapshot().current?.notes[0].midiNote === 62 ? 60 : 62)} />
            <Button label="Send chord" variant="secondary" disabled={disabled} onPress={() => playPackets([
              { packet: chord(true, channel, velocity), delay: 300 }, { packet: chord(false, channel, 0), delay: 0 },
            ])} />
            <Button label="Run full sequence" disabled={disabled} onPress={() => playPackets(sequence(channel, velocity, gap), true)} />
            <Button label="Send rapid input" variant="secondary" disabled={disabled} onPress={() => playKey(rapid(channel, velocity))} />
          </View>
          <Caption>Hold a key below the tiles to send raw MIDI. Validation starts at C4. Nothing is written to Progress.</Caption>
          <Stepper label="Sequence spacing" suffix=" ms" step={50} min={50} max={3000} value={gap} onChange={setGap} />
          <Stepper label={`Pitch · ${noteName(pitch)}`} min={0} max={127} value={pitch} onChange={setPitch} />
          <Stepper label="Channel" min={1} max={16} value={channel + 1} onChange={n => setChannel(n - 1)} />
          <View style={ui.wrap}>
            <Button label="Send note-on" disabled={disabled} onPress={() => playKey(note(pitch, true, channel, velocity))} />
            <Button label="Send note-off" disabled={disabled} variant="secondary" onPress={() => playKey(note(pitch, false, channel, 0))} />
            <Button label="Velocity zero" disabled={disabled} variant="secondary" onPress={() => playKey(note(pitch, true, channel, 0))} />
            {[127, 0].map(value => <Button key={value} label={value ? 'Pedal down' : 'Pedal up'}
              disabled={disabled} variant="secondary" onPress={() => playKey([176 + channel, 64, value])} />)}
            <Button label="Pitch bend" disabled={disabled} variant="secondary" onPress={() => playKey([224 + channel, 0, 88, 0, 64])} />
          </View>
          <AppText variant="heading">Live input · newest first</AppText>
          <Caption>Monotonic minutes:seconds.ms · last 80 events. Pitch bend does not produce a note.</Caption>
          <Button label="Clear event history" variant="ghost" onPress={() => {
            pending.current = [];
            setLog([]);
          }} />
          {log.map((line, i) => <AppText key={i} variant="caption" style={ui.numbers}>{line}</AppText>)}
        </ScrollView>
  );
  return (
    <Modal visible onRequestClose={exit}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={[ui.row, { paddingHorizontal: 10 }]}>
          <View style={ui.grow}>
            <AppText variant="caption" color={colors.amber}>DEVELOPER TOOLS · NOT GRADED</AppText>
            <AppText variant="heading" color={sourceColor}
              accessibilityLiveRegion="polite">{sourceName(status)}</AppText>
          </View>
          <Button label="Close" accessibilityLabel="Close developer tools" variant="ghost" onPress={exit} />
        </View>
        <View testID="lab-layout" style={[ui.grow, { flexDirection: side ? 'row' : 'column', gap: 8 }]}>
          <Field transport={transport} connected={connected} send={playKey} channel={channel} velocity={velocity} />
          <View style={[side ? { width: Math.min(400, Math.max(288, width * 0.34)) } : ui.grow,
            { overflow: 'hidden', backgroundColor: colors.surface }]}>
            <View testID="lab-velocity" style={{ paddingHorizontal: 12, paddingVertical: 4, backgroundColor: colors.raised }}>
              <Stepper label="Velocity" min={1} max={127} value={velocity} onChange={setVelocity} />
            </View>
            {commands}
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export default function DeveloperTools() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button label="Developer tools" variant="secondary" onPress={() => setOpen(true)} />
      {open && <Lab close={() => setOpen(false)} />}
    </>
  );
}
