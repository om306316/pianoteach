import type { AudioPort, DeviceStatus, InputEvent, PedalEvent, PianoNoteEvent } from '../../../src/contracts/input';
import { noteName } from '../../../src/contracts/music';

type RawInput = Omit<PedalEvent, 'id'>
  | (Omit<PianoNoteEvent, 'id' | 'noteName' | 'source'> & { source: 'midi' | 'microphone' });

type Events = {
  onInputReady: () => void;
  onStatus: (status: DeviceStatus) => void;
};

type Subscription = { remove(): void };

export interface NativeAudio extends Omit<AudioPort, 'onInput' | 'onStatus'> {
  addListener<K extends keyof Events>(name: K, listener: Events[K]): Subscription;
  readInput(): RawInput[];
}

function midiValue(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 127) {
    throw new RangeError('Expected a MIDI value from 0 to 127.');
  }
  return value;
}

export function createAudioPort(native: NativeAudio | null): AudioPort {
  function linked() {
    if (!native) throw new Error('KeyFlow audio is unavailable. Install the Android development build.');
    return native;
  }

  const listeners = new Set<{ receive: (event: InputEvent) => void }>();
  let inputSubscription: Subscription | undefined;
  let sequence = 0;

  function drain() {
    for (const raw of linked().readInput()) {
      const id = `${raw.source}:${raw.timestampMs}:${++sequence}`;
      const event: InputEvent = raw.eventType === 'pedal'
        ? { ...raw, id }
        : { ...raw, id, noteName: noteName(raw.midiNote) };
      for (const listener of listeners) listener.receive(event);
    }
  }

  return {
    nowMs: () => linked().nowMs(),
    async devices() { return linked().devices(); },
    async pairedBluetoothDevices() { return linked().pairedBluetoothDevices(); },
    async connectBluetooth(id) {
      if (!id) throw new RangeError('Select a paired Bluetooth device.');
      await linked().connectBluetooth(id);
    },
    async connect(id, port) {
      if (!id || !Number.isInteger(port) || port < 0) throw new RangeError('Select a MIDI output port.');
      await linked().connect(id, port);
    },
    async disconnect() { await native?.disconnect(); },
    async status() { return linked().status(); },
    async startMicrophone() { await linked().startMicrophone(); },
    async stopMicrophone() { await native?.stopMicrophone(); },
    onInput(receive) {
      inputSubscription ??= linked().addListener('onInputReady', drain);
      const listener = { receive };
      listeners.add(listener);
      return () => {
        if (!listeners.delete(listener) || listeners.size) return;
        inputSubscription?.remove();
        inputSubscription = undefined;
      };
    },
    onStatus(listener) {
      const subscription = linked().addListener('onStatus', listener);
      return () => subscription.remove();
    },
    play(note, velocity, durationMs) {
      if (!Number.isFinite(durationMs) || durationMs < 0) throw new RangeError('Invalid note duration.');
      linked().play(midiValue(note), midiValue(velocity), durationMs);
    },
    stop(note) { native?.stop(midiValue(note)); },
    playBacking(note, velocity, durationMs) {
      if (!Number.isFinite(durationMs) || durationMs <= 0) throw new RangeError('Invalid accompaniment duration.');
      linked().playBacking(midiValue(note), midiValue(velocity), durationMs);
    },
    stopBacking() { native?.stopBacking(); },
    click(accent) { linked().click(accent); },
    silence() { native?.silence(); },
  };
}
