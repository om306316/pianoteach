import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { z } from 'zod';
import { createAudioPort, type NativeAudio } from '../../modules/keyflow-audio/src/bridge';
import { pianoEventSchema } from '../../src/contracts';
import type { Packet } from '../../src/dev/packets';

const midi = { source: z.literal('midi'), channel: z.int().min(0).max(15) };
const drain = z.array(z.discriminatedUnion('eventType', [
  pianoEventSchema.omit({ id: true, noteName: true }).extend(midi),
  z.object({ ...midi, eventType: z.literal('pedal'), timestampMs: z.number().nonnegative(), down: z.boolean() }),
]));

export type Command = { at: number; packet: Packet } | 'connect' | 'disconnect';
export type Batch = ReturnType<NativeAudio['readInput']>;

// Run a complete wire transcript in one JVM, retaining packet boundaries and parser state.
export function parsePackets(commands: Command[]): Batch[] {
  const transcript = commands.map(c => typeof c === 'string' ? c : `${c.at} ${c.packet.join(' ')}`);
  const output = execFileSync(process.execPath, [join('tools', 'testing', 'native.mjs'), 'midi'], {
    input: `${transcript.join('\n')}\n`, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true,
  }).trim().split(/\r?\n/);
  assert.equal(output.length, commands.length, 'Expected one production drain per input packet');
  return output.map(line => drain.parse(JSON.parse(line)));
}

// Only the Expo notification and the clock are host-controlled. Payloads come from Kotlin.
export function replayPort() {
  const signals = new EventEmitter();
  let clock = 0;
  let pending: Batch = [];
  const unsupported = async (): Promise<never> => { throw new Error('JVM playback has no Android device'); };
  const port = createAudioPort({
    nowMs: () => clock,
    status: async () => ({ microphone: false, simulation: 'fake' }),
    readInput() {
      const batch = pending;
      pending = [];
      return batch;
    },
    addListener(name, listener) {
      signals.on(name, listener);
      return { remove: () => signals.off(name, listener) };
    },
    devices: async () => [], connect: unsupported, disconnect: unsupported,
    pairedBluetoothDevices: unsupported, connectBluetooth: unsupported,
    startMicrophone: unsupported, stopMicrophone: unsupported,
    play() {}, silence() {}, stop() {}, click() {},
  });
  return {
    port,
    at(ms: number) { clock = ms; },
    send(batch: Batch) {
      if (!batch.length) return;
      clock = Math.max(clock, batch[batch.length - 1].timestampMs);
      pending = batch;
      signals.emit('onInputReady');
      assert.equal(pending.length, 0, 'Packet arrived with no active consumer');
    },
    listeners: () => signals.listenerCount('onInputReady'),
  };
}
