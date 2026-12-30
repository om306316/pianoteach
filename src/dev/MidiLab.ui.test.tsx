/// <reference types="jest" />
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { requireOptionalNativeModule } from 'expo';
import { AppState, Dimensions } from 'react-native';
import { audio } from '../../modules/keyflow-audio';
import { parsePackets, replayPort, type Command } from '../../tests/midi/replay';
import { noteTrack, rollCommands } from '../../tests/skia';
import { noteName, type InputEvent } from '../contracts';
import { DesignProvider } from '../design';
import { useDevice } from '../runtime';
import DeveloperTools from './MidiLab';
import type { DebugMidi } from './packets';

jest.mock('expo', () => {
  const expo = jest.requireActual('expo');
  const lab = { startSimulation: jest.fn(), sendSimulation: jest.fn(), stopSimulation: jest.fn() };
  return { ...expo, requireOptionalNativeModule: (name: string) =>
    name === 'KeyflowAudio' ? lab : expo.requireOptionalNativeModule(name) };
});
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo/virtual/env', () => ({ env: { EXPO_PUBLIC_KEYFLOW_HOSTED_STUDY: '' } }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('../../tests/skia'));
jest.mock('../visuals/effects/draw', () => ({ ...jest.requireActual('../visuals/effects/draw'), compileMask: () => null }));
jest.mock('../../modules/keyflow-audio', () => ({
  audioAvailable: true,
  audio: {
    nowMs: jest.fn(), status: jest.fn(), devices: jest.fn(), onInput: jest.fn(),
    play: jest.fn(), stop: jest.fn(), silence: jest.fn(),
  },
}));
jest.mock('../runtime', () => jest.requireActual('../runtime/hardware'));

const lab = jest.mocked(requireOptionalNativeModule<DebugMidi>('KeyflowAudio')!);
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  useDevice.setState({ status: { microphone: false }, devices: [] });
  jest.mocked(audio.onInput).mockImplementation(() => jest.fn());
  jest.mocked(audio.nowMs).mockReturnValue(1000);
  jest.mocked(audio.devices).mockResolvedValue([]);
  jest.mocked(audio.status).mockResolvedValue({ microphone: false });
  lab.startSimulation.mockImplementation(async simulation => {
    jest.mocked(audio.status).mockResolvedValue({ microphone: false, simulation });
  });
  lab.sendSimulation.mockResolvedValue(undefined);
  lab.stopSimulation.mockImplementation(async () => {
    jest.mocked(audio.status).mockResolvedValue({ microphone: false });
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('debug controls subscribe before connecting, fall back visibly and never grade the act of sending bytes', async () => {
  lab.startSimulation.mockRejectedValueOnce(new Error('No virtual port'));
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const ui = await render(<DeveloperTools />);
  await press('Developer tools');
  await press('Connect simulator');
  expect(jest.mocked(audio.onInput).mock.invocationCallOrder[0]).toBeLessThan(lab.startSimulation.mock.invocationCallOrder[0]);
  expect(lab.startSimulation.mock.calls).toEqual([['virtual'], ['fake']]);
  expect(lab.stopSimulation.mock.invocationCallOrder[0]).toBeLessThan(lab.startSimulation.mock.invocationCallOrder[1]);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('Virtual MIDI unavailable'));
  expect(screen.getByText(/Android ports were not tested/)).toBeTruthy();
  expect(useDevice.getState().status).toEqual({ microphone: false, simulation: 'fake' });
  expect(screen.queryByText('Start silent study')).toBeNull();
  expect(screen.queryByText('Key travel study')).toBeNull();
  expect(screen.queryByText('Study scene')).toBeNull();
  await press('Run full sequence');
  await advance(3000);
  expect(lab.sendSimulation.mock.calls.map(([bytes]) => bytes)).toEqual(
    [60, 62, 64, 67].flatMap(n => [[144, n, 100], [128, n, 0]]),
  );
  expect(screen.getByLabelText(/0\/4 · WAITING_FOR_INPUT/)).toBeTruthy();
  // An input notification, not a button press, can move the production lesson.
  const [log, receive] = jest.mocked(audio.onInput).mock.calls;
  const event = {
    source: 'midi', id: 'received', timestampMs: 1000, eventType: 'note_on',
    midiNote: 60, noteName: 'C4', channel: 0, confidence: 1, velocity: 100,
  } as const;
  await act(() => { log[0](event); receive[0](event); });
  await advance(32);
  expect(screen.getByLabelText(/1\/4 · /)).toBeTruthy();
  await press('Expand event history');
  expect(screen.getByText(/Fake MIDI NOTE_ON C4 60 v100 ch1/)).toBeTruthy();
  await press('Clear event history');
  expect(screen.queryByText(/Fake MIDI NOTE_ON/)).toBeNull();
  await press('Disconnect simulator');
  expect(useDevice.getState().status.simulation).toBeUndefined();
  expect(screen.getByLabelText(/1\/4 · PAUSED/)).toBeTruthy();
  await ui.unmount();
  for (const off of jest.mocked(audio.onInput).mock.results) expect(off.value).toHaveBeenCalledTimes(1);
});

test('the hosted silent study times out a partial chord and only accepts received, held attacks', async () => {
  jest.replaceProperty(jest.requireMock('expo/virtual/env').env, 'EXPO_PUBLIC_KEYFLOW_HOSTED_STUDY', '1');
  const start = jest.now();
  jest.mocked(audio.nowMs).mockImplementation(() => 1000 + jest.now() - start);
  const listeners = new Set<(event: InputEvent) => void>();
  jest.mocked(audio.onInput).mockImplementation(listener => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  });
  const ui = await render(<DeveloperTools />);
  await press('Developer tools');
  await press('Fake MIDI');
  await press('Connect simulator');
  await press('Start silent study');
  expect(screen.getByText('Ungraded · strict holds · Stardust · medium')).toBeVisible();
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 872, height: 604 });
  expect(screen.getByLabelText(/^Measure 1\. Play Right C4 E4 G4\. Keyboard /)).toBeVisible();
  let sequence = 0;
  const deliver = (packet: number[]) => {
    for (let i = 0; i < packet.length; i += 3) {
      const midiNote = packet[i + 1];
      const event = {
        id: String(++sequence), source: 'midi', channel: 0, confidence: 1, midiNote, noteName: noteName(midiNote),
        eventType: packet[i] === 144 ? 'note_on' : 'note_off', timestampMs: audio.nowMs(), velocity: packet[i + 2],
      } as const;
      for (const listener of listeners) listener(event);
    }
  };
  await press('Partial chord');
  await advance(32);
  expect(screen.getByText(/Study events 0\/1/)).toBeVisible();
  await act(() => deliver([144, 60, 100]));
  lab.sendSimulation.mockImplementation(async packet => deliver(packet));
  await advance(800);
  expect(screen.getByText(/Accepted none · timeouts 1/)).toBeVisible();
  await press('Play C E G');
  await advance(700);
  expect(screen.getByText(/Accepted none · timeouts 1/)).toBeVisible();
  expect(screen.getByLabelText(/^Measure 1\. Hold Right C4 E4 G4\. Keyboard /)).toBeVisible();
  await advance(1100);
  expect(screen.getByText(/Accepted 3 · timeouts 1/)).toBeVisible();
  expect(screen.getByLabelText(/^Measure 1\. Play Right C4\. Keyboard /)).toBeVisible();
  await press('Sustain C4');
  await advance(1400);
  expect(screen.getByLabelText(/^Measure 1\. Hold Right C4\. Keyboard /)).toBeVisible();
  await advance(1400);
  expect(screen.getByText(/Accepted 3\+1 · timeouts 1/)).toBeVisible();
  expect(screen.getByLabelText(/2\/3 · WAITING_FOR_INPUT/)).toBeVisible();
  await press('Burst 100');
  await advance(96);
  expect(screen.getByText(/Study events 110\/110 · duplicate IDs 0 · mismatches 0 · held 0/)).toBeVisible();
  await press('Key travel study');
  expect(screen.getByText('Ungraded · Cinematic Concert · medium')).toBeVisible();
  for (const [i, label] of ['Hold C4', 'Hold C#4'].entries()) {
    await press(label);
    await advance(2450);
    expect(screen.getByText(/mismatches 0 · held 1/)).toBeVisible();
    expect(screen.getByLabelText(i ? /Play Right D4\./ : /Play Right C sharp 4\./)).toBeVisible();
    await advance(400);
    expect(screen.getByText(/mismatches 0 · held 0/)).toBeVisible();
    await advance(3000);
    expect(screen.getByLabelText(`Key travel · 60 BPM · ${i + 1}/3 · WAITING_FOR_INPUT`)).toBeVisible();
    expect(screen.getByTestId('tile-runway')).toBeVisible();
  }
  expect(screen.getByText(/Accepted 1\+1 · timeouts 0/)).toBeVisible();
  expect(audio.play).not.toHaveBeenCalled();
  await ui.unmount();
  expect(listeners.size).toBe(0);
});

test('an explicit lab look follows the silent study and can change at the same ungraded target', async () => {
  jest.replaceProperty(jest.requireMock('expo/virtual/env').env, 'EXPO_PUBLIC_KEYFLOW_HOSTED_STUDY', '1');
  const ui = await render(<DeveloperTools />);
  await press('Developer tools');
  await press('Fake MIDI');
  await press('Connect simulator');
  await press('Fluid Flow');
  await press('Low');
  await press('Key travel study');
  expect(screen.getByText('Ungraded · Fluid Flow · low')).toBeVisible();
  await press('High');
  await press('Golden Performance');
  expect(screen.getByText('Ungraded · Golden Performance · high')).toBeVisible();
  expect(screen.getByLabelText('Key travel · 60 BPM · 0/3 · WAITING_FOR_INPUT')).toBeVisible();
  expect(screen.getByText(/Study events 0\/0/)).toBeVisible();
  await press('Start silent study');
  expect(screen.getByText('Ungraded · strict holds · Golden Performance · high')).toBeVisible();
  expect(lab.sendSimulation).not.toHaveBeenCalled();
  expect(audio.play).not.toHaveBeenCalled();
  await ui.unmount();
});

test('the monitor separates sent bytes from received events and keeps logging while collapsed', async () => {
  const ui = await render(<DeveloperTools />);
  await press('Developer tools');
  await press('Fake MIDI');
  await press('Connect simulator');
  await press('Send C4');
  await advance(256);
  await press('Expand event history');
  expect(screen.getByText('No input received yet')).toBeVisible();
  await press('Sent bytes');
  expect(screen.getByText(/0:01\.000 Fake MIDI · 3 bytes\s+90 3C 64/)).toBeVisible();
  expect(screen.getByText(/0:01\.000 Fake MIDI · 3 bytes\s+80 3C 00/)).toBeVisible();
  await press('Received events');
  const receive = jest.mocked(audio.onInput).mock.calls[0][0];
  const event = { source: 'midi', midiNote: 62, noteName: 'D4', channel: 0, confidence: 1 } as const;
  receive({ ...event, id: 'down', eventType: 'note_on', timestampMs: 61_025, velocity: 97 });
  await advance(32);
  expect(screen.getByText('1:01.025 Fake MIDI NOTE_ON D4 62 v97 ch1')).toBeVisible();
  await press('Collapse event history');
  receive({ ...event, id: 'up', eventType: 'note_off', timestampMs: 61_245, velocity: 0 });
  await advance(32);
  expect(screen.queryByText(/Fake MIDI NOTE_/)).toBeNull();
  await press('Expand event history');
  const lines = screen.getAllByText(/Fake MIDI NOTE_/);
  expect(lines[0]).toHaveTextContent('1:01.245 Fake MIDI NOTE_OFF D4 62 v0 ch1');
  expect(lines[1]).toHaveTextContent('1:01.025 Fake MIDI NOTE_ON D4 62 v97 ch1');
  await press('Clear event history');
  expect(screen.queryByText(/Fake MIDI NOTE_/)).toBeNull();
  await press('Sent bytes');
  expect(screen.getByText('No packets sent yet')).toBeVisible();
  await ui.unmount();
});

test('retracting the inspector preserves the live session and counts all input, not only retained rows', async () => {
  const previous = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
  await act(() => Dimensions.set({ window: { width: 1280, height: 800, scale: 1, fontScale: 1 } }));
  const ui = await render(<DeveloperTools />);
  try {
    await press('Developer tools');
    await press('Fake MIDI');
    await press('Connect simulator');
    await press('Start validation');
    await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 924, height: 560 });
    expect(ui.getByTestId('lab-inspector')).toHaveStyle({ width: 356 });
    await press('Increase Velocity');
    await press('Collapse MIDI inspector');
    expect(ui.queryByTestId('lab-commands')).toBeNull();
    await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 1280, height: 560 });
    expect(ui.getByLabelText(/^Measure 1\. Play Right C4\. Keyboard G3–D5/)).toBeVisible();
    const [log, receive] = jest.mocked(audio.onInput).mock.calls;
    const note = { source: 'midi', midiNote: 60, noteName: 'C4', channel: 0, confidence: 1,
      id: 'proof', eventType: 'note_on', timestampMs: 1000, velocity: 101 } as const;
    await act(() => {
      for (let i = 0; i < 100; i++) log[0]({ ...note, id: `packet-${i}` });
      receive[0](note);
    });
    await advance(50);
    expect(ui.getByLabelText('100 events received, 0 packets sent. C4 · v101')).toBeVisible();
    await press('Learn');
    await act(() => Dimensions.set({ window: { width: 420, height: 800, scale: 1, fontScale: 1 } }));
    expect(ui.getByLabelText('100 events received, 0 packets sent. C4 · v101')).toBeVisible();
    await press('Expand MIDI inspector');
    expect(ui.getByLabelText(/1\/4 · /)).toBeVisible();
    expect(ui.getByText('101')).toBeVisible();
    await press('Expand event history');
    expect(ui.getAllByText(/Fake MIDI NOTE_ON/)).toHaveLength(80);
    await press('Clear event history');
    expect(ui.getByLabelText('0 events received, 0 packets sent. No input')).toBeVisible();
    expect(lab.stopSimulation).not.toHaveBeenCalled();
    expect(audio.onInput).toHaveBeenCalledTimes(2);
  } finally {
    await ui.unmount();
    Dimensions.set(previous);
  }
});

test('Velocity stays outside the scrolling commands and changes the MIDI bytes across a resize', async () => {
  const previous = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
  const ui = await render(<DeveloperTools />);
  try {
    await press('Developer tools');
    await press('Fake MIDI');
    await press('Connect simulator');
    for (const [width, height, direction, fontScale] of [[436, 966, 'column', 1], [1280, 800, 'row', 1], [800, 1280, 'row', 1],
      [960, 600, 'row', 1], [420, 800, 'column', 1], [320, 568, 'column', 2], [568, 320, 'row', 2]] as const) {
      await act(() => Dimensions.set({ window: { width, height, scale: 2, fontScale } }));
      expect(ui.getByTestId('lab-layout')).toHaveStyle({ flexDirection: direction });
      expect(within(ui.getByTestId('lab-commands')).queryByTestId('lab-velocity')).toBeNull();
      const controls = within(ui.getByTestId('lab-velocity'));
      await fireEvent.press(controls.getByRole('button', { name: 'Increase Velocity' }));
      await press('Send note-on');
      expect(lab.sendSimulation).toHaveBeenLastCalledWith([144, 60, 101]);
      await press('Send note-off');
      await fireEvent.press(controls.getByRole('button', { name: 'Decrease Velocity' }));
      expect(controls.getByText('100')).toBeVisible();
    }
  } finally {
    await ui.unmount();
    Dimensions.set(previous);
  }
});

test('backgrounding cancels a pending sequence and closes the simulated route', async () => {
  const subscription = jest.spyOn(AppState, 'addEventListener');
  const ui = await render(<DeveloperTools />);
  await press('Developer tools');
  await press('Fake MIDI');
  await press('Connect simulator');
  await press('Run full sequence');
  expect(lab.sendSimulation).toHaveBeenCalledTimes(1);
  await act(async () => {
    for (const [name, notify] of subscription.mock.calls) if (name === 'change') notify('background');
  });
  await advance(3500);
  expect(lab.sendSimulation).toHaveBeenCalledTimes(1);
  expect(lab.stopSimulation).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Disconnected')).toBeTruthy();
  await ui.unmount();
});

test('a real port blocks simulated ingress and is never disconnected by the lab', async () => {
  useDevice.setState({ status: { microphone: false, connected: { name: 'Instrument', transport: 'usb', id: '7', ports: [] } } });
  const ui = await render(<DeveloperTools />);
  await press('Developer tools');
  expect(screen.getByText('Physical MIDI: Instrument')).toBeTruthy();
  await press('Connect simulator');
  expect(screen.getByText(/Disconnect the input in Devices/)).toBeTruthy();
  await ui.unmount();
  expect(lab.startSimulation).not.toHaveBeenCalled();
  expect(lab.stopSimulation).not.toHaveBeenCalled();
});

const withJvm = process.env.KEYFLOW_JVM_READY === '1' ? test : test.skip;
withJvm('Fake MIDI buttons through the Kotlin parser and production bridge drive the rendered Wait gates', async () => {
  const host = replayPort();
  jest.mocked(audio.onInput).mockImplementation(host.port.onInput);
  jest.mocked(audio.nowMs).mockImplementation(host.port.nowMs);
  const sent: Command[] = [];
  const start = jest.now();
  lab.sendSimulation.mockImplementation(async packet => {
    sent.push({ at: jest.now() - start, packet });
  });
  const ui = await render(<DesignProvider motion="low"><DeveloperTools /></DesignProvider>);
  await press('Developer tools');
  await press('Fake MIDI');
  await press('Connect simulator');
  await press('Start validation');
  await fireEvent.layout(ui.getByTestId('practice-stage'), { width: 800, height: 450 });
  const phrase = ['C4', 'D4', 'E4', 'G4'];
  for (const button of ['Send wrong note', ...phrase.map(pitch => `Send ${pitch}`)]) {
    await press(button);
    await advance(750);
  }
  expect(ui.getByLabelText(/0\/4 · WAITING_FOR_INPUT/)).toBeTruthy();
  await press('Expand event history');
  // Return the actual wire transcript as native notifications, not as effects of pressing buttons.
  const batches = parsePackets(sent);
  expect(batches).toHaveLength(10);
  const lights = () => ui.getByTestId('piano-keys').queryAll(node => node.type === 'SkCircle');
  for (const [i, pitch] of ['D4', ...phrase].entries()) {
    const attack = batches[2 * i];
    const target = Math.max(0, i - 1);
    host.at(attack[0].timestampMs);
    await advance(32);
    expect(ui.getByText(`Play R ${phrase[target]}`)).toBeTruthy();
    const runway = ui.getByTestId('tile-runway');
    const track = noteTrack(runway);
    const shift = track.props.transform.get()[0].translateY;
    const rail = runway.queryAll(n => n.type === 'SkRect' && n.props.height === 2)[0].props.y;
    const tiles = rollCommands(track).bodies.filter(tile => tile.y + shift < rail - 1e-6);
    expect(tiles).toHaveLength(4 - target);
    await act(() => host.send(attack));
    if (i === 0) expect(ui.getByText('Played D4 · try R C4')).toBeTruthy();
    if (i < 4) expect(lights()).toHaveLength(1);
    await act(() => host.send(batches[2 * i + 1]));
    await advance(32);
    expect(lights()).toHaveLength(0);
    expect(ui.getByLabelText(new RegExp(`${i}/4 · `))).toBeTruthy();
    expect(ui.getAllByText(new RegExp(`Fake MIDI NOTE_OFF ${pitch} `))).toHaveLength(i === 2 ? 2 : 1);
  }
  expect(ui.getByLabelText(/4\/4 · COMPLETED/)).toBeTruthy();
  expect(ui.queryByTestId('tile-runway')).toBeNull();
  await ui.unmount();
  expect(host.listeners()).toBe(0);
});
