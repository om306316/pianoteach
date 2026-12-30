/// <reference types="jest" />
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { act, cleanup, renderHook } from '@testing-library/react-native';
import type { EffectCallback } from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { audio } from '../modules/keyflow-audio';
import { preferencesSchema, type DeviceStatus, type InputSource, type MidiDevice } from '../src/contracts';
import { createCloud, openRepository } from '../src/data';
import { checkpoint } from '../src/data/fixtures';
import { openTestRepository } from '../src/data/testing';
import { curriculum } from '../src/engine';
import { lessonOptions, newRun, studyRun } from '../src/practice/session';
import { PracticeTransport } from '../src/practice/transport';
import { usePractice } from '../src/practice/usePractice';
import { findCatalogueSong } from '../src/repertoire';
import { hardware, useDevice, watchHardware } from '../src/runtime/hardware';
import { scoreStore } from '../src/runtime/repertoire';
import { progressSync, useProgressSync } from '../src/runtime/progressSync';
import { studio, useStudio } from '../src/runtime/studio';
import { key, referenceScore } from './reference-score';

// A mounted hook is focused; unmount runs the real focus cleanup. Navigation is tested separately.
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { useFocusEffect(effect: EffectCallback) { useEffect(() => effect(), [effect]); } };
});
jest.mock('../src/runtime/StudioProvider', () => ({}));
jest.mock('expo-file-system', () => ({
  Paths: { document: 'memory:' },
  Directory: jest.fn(() => ({ exists: true, list: () => [] })),
}));
jest.mock('../src/design', () => ({}));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated/src/initializers', () => jest.requireActual('react-native-reanimated/src/initializers.ts'));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated/mock') }));
jest.mock('lucide-react-native', () => ({}));
jest.mock('../src/data', () => ({ openRepository: jest.fn(), createCloud: jest.fn(() => null) }));
jest.mock('../modules/keyflow-audio', () => ({
  audioAvailable: true,
  audio: {
    startScore: jest.fn(jest.requireActual('./playback-clock').mountedClock),
    nowMs: jest.fn(), devices: jest.fn(), status: jest.fn(), onInput: jest.fn(), onStatus: jest.fn(),
    connect: jest.fn(), disconnect: jest.fn(), pairedBluetoothDevices: jest.fn(), connectBluetooth: jest.fn(),
    startMicrophone: jest.fn(), stopMicrophone: jest.fn(),
    silence: jest.fn(), play: jest.fn(), stop: jest.fn(), click: jest.fn(),
  },
}));

const epoch = 1700000000000;
const port = jest.mocked(audio);
const usb: MidiDevice = { id: 'keyboard', name: 'QA', transport: 'usb', ports: [{ number: 3, name: 'Keys' }] };
const signals = new EventEmitter();
const db = new DatabaseSync(':memory:');
let state: DeviceStatus;
let stopWatch: ReturnType<typeof watchHardware>;

beforeAll(async () => {
  const repo = await openTestRepository(db, curriculum.map(song => song.id));
  jest.mocked(openRepository).mockResolvedValue(repo);
  await studio.boot();
});

beforeEach(async () => {
  await studio.clear();
  jest.clearAllMocks();
  jest.useFakeTimers({ now: epoch });
  state = { microphone: false };
  useDevice.setState({ status: state, devices: [], available: true });
  port.nowMs.mockImplementation(() => jest.now() - epoch + 1000);
  port.devices.mockResolvedValue([usb]);
  port.status.mockImplementation(async () => state);
  port.connect.mockImplementation(async (_, number) => { state = { ...state, connected: usb, port: number }; });
  port.disconnect.mockImplementation(async () => { state = { microphone: state.microphone }; });
  port.startMicrophone.mockImplementation(async () => { state = { ...state, microphone: true }; });
  port.stopMicrophone.mockImplementation(async () => { state = { ...state, microphone: false }; });
  port.onInput.mockImplementation(listener => {
    signals.on('input', listener);
    return () => { signals.off('input', listener); };
  });
  port.onStatus.mockImplementation(listener => {
    signals.on('status', listener);
    return () => { signals.off('status', listener); };
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((name, listener) => {
    signals.on(name, listener);
    return { remove: () => { signals.off(name, listener); } };
  });
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
});

afterEach(async () => {
  await cleanup();
  progressSync.stop();
  progressSync.playing(false);
  stopWatch?.();
  stopWatch = undefined;
  await studio.reload();
  signals.removeAllListeners();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

afterAll(() => db.close());

test('only confirmed foreground sync retries interrupted transfers, coalesces eligible saves and stops on account change', async () => {
  const account = 'learner@example.invalid';
  const cloud = {
    email: jest.fn().mockResolvedValue(account), signIn: jest.fn(), signInWithGoogle: jest.fn(), signUp: jest.fn(), signOut: jest.fn(),
    forgetSignIn: jest.fn(), clear: jest.fn(), sync: jest.fn()
      .mockRejectedValueOnce(new Error('private-failure-marker')).mockResolvedValue(undefined),
  };
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const reload = jest.fn(studio.reload);
  const save = (updatedAt: number) => studio.saveSession(checkpoint({ songId: curriculum[0].id, updatedAt }));
  await save(1);
  signals.emit('change', 'active');
  await jest.advanceTimersByTimeAsync(60_000);
  expect(cloud.email).not.toHaveBeenCalled();
  progressSync.enable(cloud, account, reload);
  signals.emit('change', 'active');
  await jest.advanceTimersByTimeAsync(1);
  expect(useProgressSync.getState().status).toBe('retry');
  expect(reload).toHaveBeenCalledTimes(1);
  expect(log.mock.calls.flat().join(' ')).not.toContain('private-failure-marker');
  signals.emit('change', 'background');
  await jest.advanceTimersByTimeAsync(60_000);
  expect(cloud.sync).toHaveBeenCalledTimes(1);
  signals.emit('change', 'active');
  await jest.advanceTimersByTimeAsync(1);
  expect(cloud.sync).toHaveBeenCalledTimes(2);
  expect(useProgressSync.getState().status).toBe('synced');
  const privateSong = referenceScore();
  await studio.saveSong(privateSong);
  await studio.saveSession(checkpoint({ songId: privateSong.id, id: 'private-copy' }));
  await studio.saveSession(checkpoint({ songId: curriculum[0].id, id: 'loop', fullSong: false }));
  await jest.advanceTimersByTimeAsync(60_000);
  expect(cloud.sync).toHaveBeenCalledTimes(2);
  progressSync.playing(true);
  await save(2);
  await save(3);
  await jest.advanceTimersByTimeAsync(60_000);
  expect(cloud.sync).toHaveBeenCalledTimes(2);
  progressSync.playing(false);
  await jest.advanceTimersByTimeAsync(2_000);
  expect(cloud.sync).toHaveBeenCalledTimes(3);
  cloud.email.mockResolvedValue('different@example.invalid');
  await save(4);
  await jest.advanceTimersByTimeAsync(20_000);
  expect(useProgressSync.getState().status).toBe('accountChanged');
  expect(cloud.sync).toHaveBeenCalledTimes(3);
});

test('a failed opt-in transfer retries on the foreground timer and cancelling prevents its next network call', async () => {
  const account = 'learner@example.invalid';
  const cloud = {
    email: jest.fn().mockResolvedValue(account), signIn: jest.fn(), signInWithGoogle: jest.fn(), signUp: jest.fn(), signOut: jest.fn(),
    forgetSignIn: jest.fn(), clear: jest.fn(), sync: jest.fn().mockRejectedValue(new Error('offline')),
  };
  jest.spyOn(console, 'error').mockImplementation(() => {});
  progressSync.enable(cloud, account, studio.reload);
  signals.emit('change', 'active');
  await jest.advanceTimersByTimeAsync(4999);
  expect(cloud.sync).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(1);
  expect(cloud.sync).toHaveBeenCalledTimes(2);
  progressSync.stop();
  signals.emit('change', 'active');
  await jest.advanceTimersByTimeAsync(60_000);
  expect(cloud.sync).toHaveBeenCalledTimes(2);
  expect(useProgressSync.getState().status).toBe('off');
});

async function practice(source: InputSource, strictHold = false, params = {}) {
  const song = curriculum[0];
  const run = newRun('session', params, preferencesSchema.parse({ source, strictHold }));
  run.options.countInBeats = 0;
  const transport = new PracticeTransport(song, lessonOptions(run, 0), audio);
  const hook = await renderHook(() => usePractice(song, run, transport, source));
  return { ...hook, transport };
}

test('an assessed phrase is recoverable in SQLite after each decision without waiting for blur or a timer', async () => {
  const song = curriculum[0];
  const settings = { mode: 'wait' } as const;
  const run = studyRun('assessment', settings);
  const transport = new PracticeTransport(song, lessonOptions(run, 0), audio);
  const hook = await renderHook(() => usePractice(song, run, transport, 'touch'));
  await act(() => hook.result.current.play('silent', false));
  await act(async () => {
    jest.advanceTimersByTime(2 * 60000 / song.tempo + 1);
    transport.touch(61, true);
    transport.touch(61, false);
    transport.touch(60, true);
    await studio.reload();
  });
  expect(transport.running()).toBe(true);
  expect(useStudio.getState().sessions).toMatchObject([{
    id: 'assessment', index: 1, completed: false, metrics: { correct: 1, wrong: 1 },
  }]);
  const reopened = new DatabaseSync(':memory:');
  try {
    reopened.deserialize(db.serialize());
    const copy = await openTestRepository(reopened, curriculum.map(song => song.id));
    const [saved] = (await copy.load()).sessions;
    const next = new PracticeTransport(song, lessonOptions(studyRun('unused', settings, saved), 0), audio);
    expect(next.snapshot().current?.notes[0].midiNote).toBe(62);
    expect(next.snapshot().metrics.accuracy).toBe(50);
  } finally {
    reopened.close();
  }
  expect(port.play).not.toHaveBeenCalled();
  expect(createCloud).not.toHaveBeenCalled();
});

test('studio serializes rapid edits and can recover a failed boot without wiping the local library', async () => {
  const song = referenceScore();
  await Promise.all([
    studio.preferences({ dailyMinutes: 25 }),
    studio.preferences({ style: 'score' }),
    studio.saveSong(song),
    studio.favorite(song.id, true),
  ]);
  const original = db.prepare('SELECT value FROM preferences').get()!.value;
  const update = db.prepare('UPDATE preferences SET value = ?');
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  update.run(JSON.stringify({ goal: 'invalid-private-record', dailyMinutes: 0 }));
  try {
    await studio.boot();
    expect(useStudio.getState().ready).toBe(false);
    expect(useStudio.getState().error).toMatch(/not been reset/i);
    expect(JSON.stringify(log.mock.calls)).not.toContain('invalid-private-record');
  } finally {
    update.run(original);
  }
  await studio.boot();
  expect(useStudio.getState()).toMatchObject({
    ready: true, error: null, favorites: [song.id], preferences: { dailyMinutes: 25, style: 'score' },
  });
  expect(useStudio.getState().songs.filter(item => item.id === song.id)).toEqual([song]);
  expect(createCloud).not.toHaveBeenCalled();
  expect(PermissionsAndroid.request).not.toHaveBeenCalled();
});

test('an offline reset forgets the sign-in before erasing local data and never contacts the server', async () => {
  const cloud = {
    project: 'https://example.invalid', deviceSetup: false,
    email: jest.fn(), signIn: jest.fn(), signInWithGoogle: jest.fn(), signUp: jest.fn(), signOut: jest.fn(), sync: jest.fn(), clear: jest.fn(),
    forgetSignIn: jest.fn().mockRejectedValueOnce(new Error('Unlock the device')).mockResolvedValue(undefined),
  };
  jest.spyOn(studio, 'cloud').mockResolvedValue(cloud);
  await studio.preferences({ onboarded: true });
  await expect(studio.clear()).rejects.toThrow('Unlock the device');
  await studio.reload();
  expect(useStudio.getState().preferences.onboarded).toBe(true);
  await studio.clear();
  expect(useStudio.getState().preferences.onboarded).toBe(false);
  expect(cloud.forgetSignIn).toHaveBeenCalledTimes(2);
  expect(cloud.email).not.toHaveBeenCalled();
  expect(cloud.signOut).not.toHaveBeenCalled();
  expect(cloud.clear).not.toHaveBeenCalled();
});

test('erase clears the download cache and opened scores, including a concurrent open, and surfaces failures', async () => {
  const [first, second] = findCatalogueSong('ode-to-joy')!.arrangements;
  const clear = jest.spyOn(scoreStore, 'clear').mockRejectedValueOnce(new Error('Cannot remove score'));
  await studio.openArrangement(first.id);
  await studio.reload();
  expect(useStudio.getState().songs.some(item => item.id === first.id)).toBe(true);
  await expect(studio.clear()).rejects.toThrow('Cannot remove score');
  const revision = useStudio.getState().scoreRevision;
  await Promise.all([studio.openArrangement(second.id, { download: true }), studio.clear()]);
  expect(clear).toHaveBeenCalledTimes(2);
  expect(useStudio.getState().scoreRevision).toBeGreaterThan(revision);
  expect(useStudio.getState().songs.map(item => item.id)).toEqual(curriculum.map(item => item.id));
});

test('a failed SQLite skill write rolls back, shows a retry and does not leak diagnostics or duplicate a run', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const { result, transport } = await practice('touch');
  await act(() => result.current.play('app', false));
  db.exec(`CREATE TRIGGER reject_grade BEFORE INSERT ON skills
           BEGIN SELECT raise(ABORT, 'sensitive-marker'); END;`);
  try {
    await act(async () => {
      jest.advanceTimersByTime(64);
      transport.touch(60, true);
      expect(await result.current.pause()).toBe(false);
    });
    expect(result.current.saveError).toBe(true);
    expect(log.mock.calls.flat().join(' ')).not.toContain('sensitive-marker');
    await studio.reload();
    expect(useStudio.getState().sessions).toEqual([]);
  } finally {
    db.exec('DROP TRIGGER reject_grade');
  }
  await act(async () => { expect(await result.current.save()).toBe(true); });
  expect(result.current.saveError).toBe(false);
  await act(() => result.current.play('app', false));
  await act(async () => {
    jest.advanceTimersByTime(1000);
    transport.touch(62, true);
    await result.current.pause();
  });
  await studio.reload();
  expect(useStudio.getState().sessions).toMatchObject([{ id: 'session', index: 2, metrics: { correct: 2 } }]);
  expect(createCloud).not.toHaveBeenCalled();
});

test('loss of MIDI pauses and clears a strict hold; foregrounding never reconnects or resumes it', async () => {
  stopWatch = watchHardware();
  await hardware.connect(usb.id, 3);
  expect(port.connect).toHaveBeenCalledWith(usb.id, 3);
  const { result, transport } = await practice('midi', true);
  await act(() => result.current.play('app', true));
  await act(async () => {
    signals.emit('input', key(60, audio.nowMs()));
    jest.advanceTimersByTime(128);
    state = { microphone: false, error: 'Port removed' };
    signals.emit('status', state);
    await studio.reload();
  });
  expect(result.current.error).toBe('Port removed');
  expect(transport.phase()).toBe('PAUSED');
  expect(transport.snapshot().held).toEqual([]);
  expect(signals.listenerCount('input')).toBe(0);
  expect(useStudio.getState().sessions).toMatchObject([{ index: 0, metrics: { earlyReleases: 0, correct: 0 } }]);
  await act(async () => {
    signals.emit('change', 'background');
    signals.emit('change', 'active');
  });
  expect(port.connect).toHaveBeenCalledTimes(1);
  expect(result.current.active).toBe(false);
  await act(() => result.current.play('app', true));
  expect(result.current.error).toMatch(/connect/i);
  expect(PermissionsAndroid.check).not.toHaveBeenCalled();
});

test('Bluetooth pairing lookup is explicit, handles Nearby devices denial and cannot race disconnect', async () => {
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(36);
  stopWatch = watchHardware();
  await hardware.refresh();
  expect(PermissionsAndroid.check).not.toHaveBeenCalled();
  expect(port.pairedBluetoothDevices).not.toHaveBeenCalled();
  jest.mocked(PermissionsAndroid.check).mockResolvedValueOnce(false);
  await expect(hardware.pairedBluetoothDevices()).rejects.toThrow(/denied/);
  expect(PermissionsAndroid.request).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT, expect.any(Object));
  expect(port.pairedBluetoothDevices).not.toHaveBeenCalled();
  const candidate = { id: 'paired:1', name: 'Keyboard' };
  port.pairedBluetoothDevices.mockResolvedValue([candidate]);
  expect(await hardware.pairedBluetoothDevices()).toEqual([candidate]);
  expect(useDevice.getState().status.connected).toBeUndefined();
  const stopping = Promise.withResolvers<void>();
  port.stopMicrophone.mockReturnValueOnce(stopping.promise);
  const opening = hardware.connectBluetooth(candidate.id);
  await hardware.disconnect();
  stopping.resolve();
  await opening;
  expect(port.connectBluetooth).not.toHaveBeenCalled();
  expect(useDevice.getState().status.connected).toBeUndefined();
});

test('an interrupted first click releases MIDI and a retry has exactly one listener', async () => {
  await hardware.connect(usb.id, 3);
  const { result, transport } = await practice('midi');
  port.click.mockImplementationOnce(() => { throw new Error('Return to KeyFlow before starting audio.'); });
  await act(() => result.current.play('app', true));
  expect(result.current.error).toBeTruthy();
  expect(transport.running()).toBe(false);
  expect(signals.listenerCount('input')).toBe(0);
  await act(() => result.current.play('app', true));
  expect(signals.listenerCount('input')).toBe(1);
  await act(async () => { await result.current.pause(); });
  expect(signals.listenerCount('input')).toBe(0);
});

test('an output interruption during a MIDI attack pauses and preserves the earned event', async () => {
  await hardware.connect(usb.id, 3);
  const { result, transport } = await practice('midi');
  await act(() => result.current.play('app', false));
  port.play.mockImplementationOnce(() => { throw new Error('Return to KeyFlow before starting audio.'); });
  await act(async () => {
    jest.advanceTimersByTime(64);
    signals.emit('input', key(60, audio.nowMs()));
    await studio.reload();
  });
  expect(result.current.error).toBeTruthy();
  expect(transport.phase()).toBe('PAUSED');
  expect(transport.snapshot().held).toEqual([]);
  expect(signals.listenerCount('input')).toBe(0);
  expect(useStudio.getState().sessions).toMatchObject([{ index: 1, completed: false, metrics: { correct: 1 } }]);
});

test('an interrupted demo tick stops the clock, silences voices and never records a grade', async () => {
  const { result, transport } = await practice('touch', false, { mode: 'demo', tempo: '100' });
  port.startScore.mockReturnValueOnce({
    generation: 1,
    setClick() {},
    touch() {},
    sustainKey() {},
    releaseSustain() {},
    elapsedMs(stop) {
      if (!stop) throw new Error('Native output unavailable');
      port.silence();
      return 0;
    },
  });
  await act(() => result.current.play('app', false));
  expect(transport.running()).toBe(true);
  await act(async () => {
    jest.advanceTimersByTime(700);
    await studio.reload();
  });
  expect(result.current.error).toMatch(/interrupted/i);
  expect(port.silence).toHaveBeenCalled();
  expect(transport.phase()).toBe('PAUSED');
  expect(transport.snapshot().held).toEqual([]);
  expect(useStudio.getState().sessions).toHaveLength(0);
});

test('microphone denial and capture failure can be retried; app background stops listening and playback', async () => {
  stopWatch = watchHardware();
  const { result, transport } = await practice('microphone');
  expect(PermissionsAndroid.check).not.toHaveBeenCalled();
  jest.mocked(PermissionsAndroid.check).mockResolvedValueOnce(false);
  jest.mocked(PermissionsAndroid.request).mockResolvedValueOnce(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
  await act(() => result.current.play('app', true));
  expect(result.current.error).toMatch(/settings/i);
  expect(port.startMicrophone).not.toHaveBeenCalled();
  port.startMicrophone.mockRejectedValueOnce(new Error('Microphone unavailable'));
  await act(() => result.current.play('app', true));
  expect(result.current.error).toMatch(/unavailable/i);
  expect(signals.listenerCount('input')).toBe(0);
  await act(() => result.current.play('app', true));
  expect(result.current.active).toBe(true);
  expect(result.current.error).toBeNull();
  await act(async () => {
    jest.advanceTimersByTime(64);
    signals.emit('input', { ...key(60, audio.nowMs()), source: 'microphone' });
    signals.emit('change', 'background');
    await studio.reload();
  });
  expect(transport.phase()).toBe('PAUSED');
  expect(state.microphone).toBe(false);
  expect(signals.listenerCount('input')).toBe(0);
  expect(port.play).not.toHaveBeenCalled();
  expect(port.click).not.toHaveBeenCalled();
  expect(useStudio.getState().sessions[0].metrics.correct).toBe(1);
});

test('returning from an Android permission activity explains how to start listening without auto-resuming', async () => {
  stopWatch = watchHardware();
  const { result, transport } = await practice('microphone');
  jest.mocked(PermissionsAndroid.check).mockResolvedValueOnce(false);
  jest.mocked(PermissionsAndroid.request).mockImplementationOnce(async () => {
    signals.emit('change', 'background');
    signals.emit('change', 'active');
    return PermissionsAndroid.RESULTS.GRANTED;
  });
  await act(() => result.current.play('app', false));
  expect(port.startMicrophone).not.toHaveBeenCalled();
  expect(result.current.error).toMatch(/tap play/i);
  await act(() => result.current.play('app', false));
  expect(PermissionsAndroid.request).toHaveBeenCalledTimes(1);
  expect(port.startMicrophone).toHaveBeenCalledTimes(1);
  expect(result.current.error).toBeNull();
  await act(() => {
    signals.emit('input', { ...key(60, audio.nowMs()), source: 'microphone' });
  });
  expect(transport.snapshot().index).toBe(1);
});

test('a permission grant delivered after practice unmount must not start capture', async () => {
  const prompt = Promise.withResolvers<void>();
  const grant = Promise.withResolvers<typeof PermissionsAndroid.RESULTS.GRANTED>();
  jest.mocked(PermissionsAndroid.check).mockResolvedValueOnce(false);
  jest.mocked(PermissionsAndroid.request).mockImplementationOnce(() => {
    prompt.resolve();
    return grant.promise;
  });
  const { result, unmount } = await practice('microphone');
  let started: Promise<void>;
  await act(async () => {
    started = result.current.play('app', false);
    await prompt.promise;
  });
  await unmount();
  await act(async () => {
    grant.resolve(PermissionsAndroid.RESULTS.GRANTED);
    await started;
  });
  expect(port.startMicrophone).not.toHaveBeenCalled();
  expect(signals.listenerCount('input')).toBe(0);
});

test('failure to confirm microphone startup must stop capture even outside a lesson', async () => {
  port.status.mockRejectedValueOnce(new Error('Input status interrupted'));
  await expect(hardware.startMicrophone()).rejects.toThrow();
  expect(port.startMicrophone).toHaveBeenCalledTimes(1);
  expect(state.microphone).toBe(false);
});

test('a long wait at D4 still checkpoints the accepted C4 before any exit or background event', async () => {
  const { result, transport } = await practice('touch');
  await act(() => result.current.play('app', false));
  await act(async () => {
    jest.advanceTimersByTime(64);
    transport.touch(60, true);
    transport.touch(60, false);
    jest.advanceTimersByTime(13000);
    await studio.reload();
  });
  expect(transport.phase()).toBe('WAITING_FOR_INPUT');
  expect(useStudio.getState().sessions).toMatchObject([{ index: 1, completed: false, metrics: { correct: 1 } }]);
});

test('periodic saving must not persist a cursor beyond an unverified Continuous hold', async () => {
  const { result, transport } = await practice('touch', true, { mode: 'continuous', tempo: '20' });
  await act(() => result.current.play('app', false));
  await act(async () => {
    for (const pitch of [60, 62, 64]) {
      transport.touch(pitch, true);
      jest.advanceTimersByTime(3000);
      transport.touch(pitch, false);
    }
    // Start G4 100 ms late so the 12-second checkpoint falls inside its hold.
    jest.advanceTimersByTime(100);
    transport.touch(67, true);
    jest.advanceTimersByTime(2900);
    await studio.reload();
  });
  expect(transport.lesson.snapshot().holdProgress).toBeLessThan(1);
  expect(useStudio.getState().sessions.some(s => s.index > 3)).toBe(false);
});

test('an obsolete status read failure cannot overwrite a later connected port notification', async () => {
  const pending = Promise.withResolvers<DeviceStatus>();
  port.status.mockReturnValueOnce(pending.promise);
  stopWatch = watchHardware();
  state = { microphone: false, connected: usb, port: 3 };
  signals.emit('status', state);
  expect(useDevice.getState().status.connected).toEqual(usb);
  await act(async () => { pending.reject(new Error('obsolete status')); });
  expect(useDevice.getState().status.connected).toEqual(usb);
});
