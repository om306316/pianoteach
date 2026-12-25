import { AppState, PermissionsAndroid } from 'react-native';
import { create } from 'zustand';
import type { DeviceStatus, MidiDevice } from '@/contracts';
import { audio, audioAvailable } from '../../modules/keyflow-audio';
import { diagnostic, displayError } from './errors';

interface DeviceState {
  status: DeviceStatus;
  devices: MidiDevice[];
  available: boolean;
}

const unavailable = 'Native audio is unavailable. Install a KeyFlow Android build with the audio module.';
export const useDevice = create<DeviceState>(() => ({
  status: { microphone: false, error: audioAvailable ? undefined : unavailable },
  devices: [],
  available: audioAvailable,
}));

let generation = 0;
let captureRequest = 0;

function reportFailure(cause: unknown) {
  diagnostic('Input status', cause);
  useDevice.setState({
    status: { microphone: false, error: 'Could not verify the input. Refresh Devices to reconnect.' },
    devices: [],
  });
}

async function refresh(status?: DeviceStatus) {
  if (!audioAvailable) throw new Error(unavailable);
  const request = ++generation;
  let state: DeviceStatus;
  try {
    state = status ?? await audio.status();
  } catch (cause) {
    if (request !== generation) return;
    throw cause;
  }
  if (request !== generation) return;
  useDevice.setState({ status: state });
  try {
    const devices = await audio.devices();
    if (request === generation) useDevice.setState({ devices });
  } catch (cause) {
    if (request !== generation) return;
    diagnostic('MIDI inventory', cause);
    useDevice.setState({
      status: { ...state, error: state.error ?? 'MIDI discovery unavailable. Try refreshing Devices.' },
      devices: [],
    });
  }
}

export function watchHardware() {
  if (!audioAvailable) return;
  const unsubscribe = audio.onStatus(status => {
    void refresh(status).catch(reportFailure);
  });
  void refresh().catch(reportFailure);
  const lifecycle = AppState.addEventListener('change', state => {
    if (state === 'active') {
      void refresh().catch(reportFailure);
    } else {
      captureRequest++;
      audio.silence();
      void audio.stopMicrophone().catch(reportFailure);
    }
  });
  return () => {
    generation++;
    captureRequest++;
    unsubscribe();
    lifecycle.remove();
    audio.silence();
    void audio.stopMicrophone().catch(reportFailure);
    void audio.disconnect().catch(reportFailure);
  };
}

export const hardware = {
  refresh: () => refresh(),
  async connect(id: string, port: number) {
    captureRequest++;
    await audio.stopMicrophone();
    await audio.connect(id, port);
    await refresh();
  },
  async disconnect() {
    await audio.disconnect();
    await refresh();
  },
  async startMicrophone() {
    if (!audioAvailable) throw new Error(unavailable);
    const request = ++captureRequest;
    const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    if (!await PermissionsAndroid.check(permission)) {
      if (request !== captureRequest) return false;
      const result = await PermissionsAndroid.request(permission, {
        title: 'Listen for piano notes',
        message: 'KeyFlow detects one note at a time on this phone. No recording is saved or uploaded.',
        buttonPositive: 'Continue',
        buttonNegative: 'Not now',
      });
      if (request !== captureRequest) return false;
      if (result !== PermissionsAndroid.RESULTS.GRANTED) {
        throw new Error(result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
          ? 'Enable microphone access in Android app settings or choose another input.'
          : 'Microphone access was not granted. Choose MIDI or Touch to play without listening.');
      }
    }
    if (request !== captureRequest) return false;
    if (AppState.currentState === 'background') throw new Error('Return to KeyFlow to start listening.');
    audio.silence();
    await audio.startMicrophone();
    if (request !== captureRequest) return false;
    try {
      await refresh();
      if (request !== captureRequest) return false;
      if (!useDevice.getState().status.microphone) throw new Error('Microphone is not active.');
      return true;
    } catch (cause) {
      if (request !== captureRequest) return false;
      diagnostic('Confirming microphone startup', cause);
      try {
        await hardware.stopMicrophone();
      } catch (error) {
        throw displayError(error, 'Could not confirm microphone shutdown. Check Devices and Android permissions.');
      }
      throw new Error('Could not verify microphone startup. Check Devices and try again.');
    }
  },
  async stopMicrophone() {
    captureRequest++;
    await audio.stopMicrophone();
    await refresh();
  },
  listen: (callback: Parameters<typeof audio.onInput>[0]) => audio.onInput(callback),
  nowMs: () => audio.nowMs(),
  play: (note: number, velocity: number, durationMs: number) => audio.play(note, velocity, durationMs),
  stop: (note: number) => audio.stop(note),
  silence: () => audio.silence(),
  click: (accent: boolean) => audio.click(accent),
};
