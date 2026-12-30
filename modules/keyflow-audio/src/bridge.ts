import type { AudioPort, DeviceStatus, InputEvent, LivePedal, PedalEvent, PianoNoteEvent, PlaybackNote } from '../../../src/contracts/input';
import { noteName } from '../../../src/contracts/music';

type RawInput = Omit<PedalEvent, 'id'>
  | (Omit<PianoNoteEvent, 'id' | 'noteName' | 'source'> & { source: 'midi' | 'microphone' });

type Events = {
  onInputReady: () => void;
  onStatus: (status: DeviceStatus) => void;
};

type Subscription = { remove(): void };

export interface NativeAudio extends Omit<AudioPort, 'onInput' | 'onStatus' | 'startScore' | keyof LivePedal> {
  startScore(data: Float64Array, startMs: number, endMs: number, positionMs: number, loop: boolean,
    beats: Float64Array, metronome: boolean): number;
  scoreElapsedMs(generation: number, stop: boolean): number;
  setScoreClick(generation: number, enabled: boolean): void;
  scoreTouch(generation: number, midiNote: number, velocity: number): void;
  sustain(generation: number, midiNote: number | null): void;
  recordTileWindow?(bodies: number): void;
  addListener<K extends keyof Events>(name: K, listener: Events[K]): Subscription;
  readInput(): RawInput[];
}

export class PlaybackLimitError extends Error {}

export const SCORE_STRIDE = 6;
// Must match Synth. A damper can stay open much longer than a string vibrates.
const resonanceMs = 8000;

// A single copy before Play. The row index is the stable foreign key to
// PlaybackNote for this generation. Slot expiry is not a MIDI release.
function packScore(notes: readonly PlaybackNote[]) {
  if (!notes.length || notes.length > 100_000) {
    throw new PlaybackLimitError('App piano supports 1 to 100,000 notes. Choose a section within that range.');
  }
  const data = new Float64Array(notes.length * SCORE_STRIDE);
  const releases = notes.map((_, i) => i).sort((a, b) => notes[a].releaseMs - notes[b].releaseMs || a - b);
  const expiries = Float64Array.from(notes, n => n.startMs === n.releaseMs ? Infinity :
    Math.min(n.releaseMs + 65, n.endMs + resonanceMs)).sort();
  let spent = 0, occupied = 0;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const sameTick = n.startTick !== undefined && n.startTick === n.endTick;
    if (!(n.velocity > 0 && (n.endMs > n.startMs || (sameTick && n.endMs === n.startMs)) && n.releaseMs >= n.endMs)) {
      throw new PlaybackLimitError('Check the note durations and velocities before playing this score.');
    }
    // An instantaneous gate needs a slot for its edges but has no decay envelope.
    while (spent < i && expiries[spent] <= n.startMs) {
      spent++;
      occupied--;
    }
    if (occupied >= 256) {
      throw new PlaybackLimitError(`App piano supports 256 simultaneous voices including release tails. Note ${n.id} exceeds this limit. Choose fewer tracks or a smaller section.`);
    }
    if (n.releaseMs > n.startMs) occupied++;
    const row = i * SCORE_STRIDE;
    data[row] = midiValue(n.midiNote);
    data[row + 1] = midiValue(n.velocity);
    data[row + 2] = n.startMs;
    data[row + 3] = n.releaseMs;
    data[row + 4] = releases[i];
    data[row + 5] = n.endMs;
  }
  return data;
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

  // Generation zero is the live monitor. Null lifts the pedal, not the keys.
  const pedal = (generation: number): LivePedal => ({
    sustainKey: note => linked().sustain(generation, midiValue(note)),
    releaseSustain: () => native?.sustain(generation, null),
  });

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
    ...pedal(0),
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
    startScore({ notes, startMs, endMs, positionMs, loop, beats, metronome }) {
      const output = linked();
      const generation = output.startScore(packScore(notes), startMs, endMs, positionMs, loop, beats, metronome);
      if (!Number.isSafeInteger(generation) || generation < 1) throw new Error('Could not start piano playback.');
      return {
        generation,
        ...pedal(generation),
        setClick: enabled => output.setScoreClick(generation, enabled),
        touch: (note, velocity) => output.scoreTouch(generation, midiValue(note), midiValue(velocity)),
        elapsedMs(stop) {
          const elapsed = output.scoreElapsedMs(generation, stop);
          if (!Number.isFinite(elapsed) || elapsed < 0) throw new Error('Piano playback was interrupted.');
          return elapsed;
        },
      };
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
