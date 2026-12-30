import { z } from 'zod';

export const sourceSchema = z.enum(['midi', 'microphone', 'touch']);
export type InputSource = z.infer<typeof sourceSchema>;
export const pianoEventSchema = z.object({
  id: z.string().min(1).max(180),
  midiNote: z.int().min(0).max(127),
  noteName: z.string().min(1).max(8),
  velocity: z.int().min(0).max(127),
  timestampMs: z.number().nonnegative(),
  durationMs: z.number().nonnegative().optional(),
  source: sourceSchema,
  eventType: z.enum(['note_on', 'note_off']),
  confidence: z.number().min(0).max(1),
  channel: z.int().min(0).max(15).optional(),
});
export type PianoNoteEvent = z.infer<typeof pianoEventSchema>;
export interface PedalEvent {
  eventType: 'pedal';
  id: string;
  source: 'midi';
  timestampMs: number;
  channel: number;
  down: boolean;
}
export type InputEvent = PianoNoteEvent | PedalEvent;
export interface MidiDevice {
  id: string;
  name: string;
  transport: 'usb' | 'bluetooth' | 'virtual' | 'other';
  ports: { number: number; name: string }[];
}
export type PairedBluetoothDevice = Pick<MidiDevice, 'id' | 'name'>;
export interface MicrophoneSignal {
  sampleRate: number;
  attacks: number;
  state: 'waiting' | 'stalled' | 'silent' | 'quiet' | 'signal';
  levelDb?: number;
  peakDb?: number;
}
export interface DeviceStatus {
  connected?: MidiDevice;
  simulation?: 'fake' | 'virtual';
  port?: number;
  microphone: boolean;
  microphoneSignal?: MicrophoneSignal;
  error?: string;
}

// One instance per selected source voice. endMs is key-up; releaseMs includes CC64.
export interface PlaybackNote {
  readonly id: string;
  readonly trackId: string;
  readonly channel?: number;
  readonly startTick?: number;
  readonly endTick?: number;
  readonly midiNote: number;
  readonly velocity: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly releaseMs: number;
}

export interface PlaybackScore {
  readonly notes: readonly PlaybackNote[];
  readonly startMs: number;
  readonly endMs: number;
  readonly positionMs: number;
  readonly loop: boolean;
  readonly metronome: boolean;
  /** Runs of evenly spaced clicks: first ms, period ms, count, first accent (−1 for count-in). */
  readonly beats: Float64Array;
}

export interface LivePedal {
  /** Move a released user key to the pedal, without changing any score gate. */
  sustainKey(midiNote: number): void;
  releaseSustain(): void;
}

export interface PlaybackClock extends LivePedal {
  readonly generation: number;
  setClick(enabled: boolean): void;
  touch(midiNote: number, velocity: number): void;
  // Played frames, not submitted frames. Stopping samples and cancels this generation only.
  elapsedMs(stop: boolean): number;
}

export interface AudioPort extends LivePedal {
  // All timestamps, including touch and transport ticks, use this native monotonic clock.
  nowMs(): number;
  devices(): Promise<MidiDevice[]>;
  pairedBluetoothDevices(): Promise<PairedBluetoothDevice[]>;
  connect(id: string, port: number): Promise<void>;
  connectBluetooth(id: string): Promise<void>;
  disconnect(): Promise<void>;
  status(): Promise<DeviceStatus>;
  startMicrophone(): Promise<void>;
  stopMicrophone(): Promise<void>;
  onInput(listener: (event: InputEvent) => void): () => void;
  onStatus(listener: (status: DeviceStatus) => void): () => void;
  startScore(score: PlaybackScore): PlaybackClock;
  play(midiNote: number, velocity: number, durationMs: number): void;
  stop(midiNote: number): void;
  playBacking(midiNote: number, velocity: number, durationMs: number): void;
  stopBacking(): void;
  click(accent: boolean): void;
  silence(): void;
}
