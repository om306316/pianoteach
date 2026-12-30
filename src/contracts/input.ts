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
export interface AudioPort {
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
  play(midiNote: number, velocity: number, durationMs: number): void;
  stop(midiNote: number): void;
  playBacking(midiNote: number, velocity: number, durationMs: number): void;
  stopBacking(): void;
  click(accent: boolean): void;
  silence(): void;
}
