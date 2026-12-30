/// <reference types="jest" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import Devices from '../../app/devices';
import { preferencesSchema } from '../contracts';
import { hardware, studio, useDevice, useStudio } from '../runtime';
import { InputPiano } from './InputKeys';
import { MidiPorts } from './input';

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => 'Icon' }));
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: React.EffectCallback) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('@shopify/react-native-skia', () => jest.requireActual('../../tests/skia'));
jest.mock('../dev/diagnostics', () => ({ usbTools: null }));
jest.mock('../runtime', () => ({
  useDevice: jest.requireActual('zustand').create(() => ({ status: { microphone: false }, devices: [], available: true })),
  useStudio: jest.requireActual('zustand').create(() => ({})),
  hardware: {
    nowMs: () => Date.now(), play: jest.fn(), stop: jest.fn(), click: jest.fn(), refresh: jest.fn(), connect: jest.fn(),
    listen: jest.fn(), microphoneSignal: jest.fn(), startMicrophone: jest.fn(),
  },
  studio: { preferences: jest.fn() },
}));

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const diagnostics = 'Developer tools · Input diagnostics';

beforeEach(() => {
  jest.clearAllMocks();
  useStudio.setState({ preferences: preferencesSchema.parse({ source: 'touch', sound: 'app', latencyMs: 10 }) });
  useDevice.setState({ status: { microphone: false }, devices: [], available: true });
});
afterEach(() => { jest.useRealTimers(); });

test('the separate input check keeps sharp and natural hit areas over their unprojected caps', async () => {
  const send = jest.fn();
  const ui = await render(<InputPiano low={60} high={71} held={[]} onKey={send} />);
  await fireEvent.layout(ui.getByTestId('input-piano'), { width: 560, height: 160 });
  for (const [pitch, left, width] of [['C4', 0, 80], ['C#4', 56, 48], ['D4', 80, 80]] as const) {
    expect(button(pitch)).toHaveStyle({ left, width });
    expect(ui.getByText(pitch, { includeHiddenElements: true })).toHaveStyle({ left, width });
  }
  await fireEvent(button('C#4'), 'pressIn');
  await fireEvent(button('C#4'), 'pressOut');
  expect(send.mock.calls).toEqual([[61, true], [61, false]]);
});

test('a sharp plays once, and an accessible held key releases on resize without shifting the octave', async () => {
  const original = { window: Dimensions.get('window'), screen: Dimensions.get('screen') };
  const ui = await render(<Devices />);
  try {
    expect(button('Touch')).toBeSelected();
    await fireEvent(button('C#4'), 'pressIn');
    expect(button('C#4')).toBeSelected();
    expect(ui.getByText('C#4 · Pressed')).toBeVisible();
    expect(hardware.play).toHaveBeenCalledWith(61, 88, 0);
    await fireEvent(button('C#4'), 'pressOut');
    await fireEvent.press(button('C#4'), { nativeEvent: { identifier: 0 } });
    expect(hardware.play).toHaveBeenCalledTimes(1);
    expect(ui.getByText('C#4 · Released')).toBeVisible();
    await fireEvent(button('C4'), 'press', { nativeEvent: {} });
    expect(button('Increase Test octave')).toBeDisabled();
    await act(() => Dimensions.set({ window: { width: 360, height: 780, scale: 2, fontScale: 1.8 } }));
    expect(hardware.stop).toHaveBeenLastCalledWith(60);
    expect(ui.getByText('C4 · Released')).toBeVisible();
    await press('Increase Test octave');
    expect(button('C5')).toBeEnabled();
  } finally {
    await ui.unmount();
    Dimensions.set(original);
  }
});

test('the calibration sheet has a single C4 and applies a measured zero only after confirmation', async () => {
  jest.useFakeTimers();
  await render(<Devices />);
  await press('Start calibration');
  await act(async () => { await jest.advanceTimersByTimeAsync(1600); });
  for (let beat = 1; beat <= 6; beat++) {
    expect(screen.getByText(`Play · ${beat} of 6`)).toBeVisible();
    await fireEvent(button('C4'), 'pressIn');
    await fireEvent(button('C4'), 'pressOut');
    await act(async () => { await jest.advanceTimersByTimeAsync(800); });
  }
  expect(studio.preferences).not.toHaveBeenCalled();
  await press('Use measured offset · 0 ms');
  expect(studio.preferences).toHaveBeenCalledWith({ latencyMs: 0 });
});

test('reconnecting uses a currently advertised port, never a stale ID with the same device name', async () => {
  const keyboard = { id: 'old', name: 'Stage', transport: 'usb' as const, ports: [{ number: 0, name: 'Keys' }] };
  useDevice.setState({ status: { microphone: false, connected: keyboard, port: 0 }, devices: [keyboard] });
  await render(<MidiPorts />);
  await act(() => useDevice.setState({ status: { microphone: false }, devices: [] }));
  expect(screen.getByText(/Disconnected\./)).toBeVisible();
  await act(() => useDevice.setState({ devices: [{ ...keyboard, id: 'new' }] }));
  expect(hardware.connect).not.toHaveBeenCalled();
  await press('Stage, Port 0 · Keys, connect');
  expect(hardware.connect).toHaveBeenCalledWith('new', 0);
  expect(screen.getByText('No MIDI keyboard connected')).toBeVisible();
});

test('collapsed developer tools reuse the MIDI trace, exclude releases and reset receipt timings', async () => {
  jest.useFakeTimers({ now: 1000 });
  const connected = { id: '1', name: 'Stage', transport: 'usb' as const, ports: [{ number: 0, name: 'Keys' }] };
  useStudio.setState({ preferences: preferencesSchema.parse({ source: 'midi' }) });
  useDevice.setState({ status: { microphone: false, connected, port: 0 }, devices: [connected] });
  await render(<Devices />);
  const [receive] = jest.mocked(hardware.listen).mock.calls[0];
  await act(async () => {
    const e = { id: 'e', source: 'midi', midiNote: 64, noteName: 'E4', confidence: 1, eventType: 'note_on' } as const;
    receive({ ...e, timestampMs: 880, velocity: 77 });
    receive({ ...e, id: 'c', midiNote: 60, noteName: 'C4', timestampMs: 960, velocity: 92 });
    receive({ ...e, id: 'off', timestampMs: 980, velocity: 0, eventType: 'note_off' });
    await jest.advanceTimersByTimeAsync(20);
  });
  expect(screen.queryByText(/p95|Attack velocity|Tested pitches/)).toBeNull();
  await press(diagnostics);
  expect(screen.getByText('Attack velocity: 92')).toBeVisible();
  expect(screen.getByText('Tested pitches: C4 · E4')).toBeVisible();
  expect(screen.getByText(/median 80 ms · p95 120 ms · 2 attacks/)).toBeVisible();
  await press('Reset');
  expect(screen.getByText(/Event age: not measured/)).toBeVisible();
  expect(hardware.listen).toHaveBeenCalledTimes(1);
  expect(hardware.play).not.toHaveBeenCalled();
});

test('expanding microphone diagnostics shares live readings without restarting or polling twice', async () => {
  jest.useFakeTimers();
  const sample = { sampleRate: 16000, state: 'quiet' as const, levelDb: -65, peakDb: -51, attacks: 0 };
  jest.mocked(hardware.microphoneSignal).mockResolvedValueOnce(sample)
    .mockResolvedValueOnce({ ...sample, state: 'signal', levelDb: -24, peakDb: 0, attacks: 2 });
  useStudio.setState({ preferences: preferencesSchema.parse({ source: 'microphone' }) });
  useDevice.setState({ status: { microphone: true } });
  await render(<Devices />);
  const listeners = jest.mocked(hardware.listen).mock.calls.length;
  expect(screen.queryByText(/dBFS/)).toBeNull();
  await press(diagnostics);
  expect(screen.getByText(/16000 Hz · Level -65 dBFS · Peak -51 dBFS · 0 attacks/)).toBeVisible();
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  expect(screen.getByText(/Level -24 dBFS · Peak 0 dBFS · 2 attacks/)).toBeVisible();
  await press(diagnostics);
  expect(screen.queryByText(/dBFS/)).toBeNull();
  expect(hardware.listen).toHaveBeenCalledTimes(listeners);
  expect(hardware.microphoneSignal).toHaveBeenCalledTimes(2);
  expect(hardware.startMicrophone).not.toHaveBeenCalled();
});
