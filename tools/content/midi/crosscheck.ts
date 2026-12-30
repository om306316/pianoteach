import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Song } from '../../../src/contracts/music';
import { projectMidi } from '../../../src/music';
import { REPO_ROOT } from './store';

// Host-side audit of KeyFlow's MIDI reader against an independent Mido reading of the same
// bytes. The production TypeScript parser stays the only conversion KeyFlow plays.
export const MIDO_SCRIPT = join(REPO_ROOT, 'tools', 'content', 'midi', 'mido_dump.py');
export const PINNED_MIDO = '1.3.3';
const MS_TOLERANCE = 1e-3;

export function midoPython(explicit?: string, root = REPO_ROOT): string | null {
  const options = [
    explicit,
    process.env.KEYFLOW_MIDO_PYTHON,
    join(root, '.keyflow-local', 'midi-venv', 'Scripts', 'python.exe'),
    join(root, '.keyflow-local', 'midi-venv', 'bin', 'python'),
  ];
  return options.find((path): path is string => !!path && existsSync(path)) ?? null;
}

const id = z.string();
const int = z.int();
const event = z.object({ trackId: id, tick: int });
const channelEvent = event.extend({ channel: int });
export const midoDumpSchema = z.object({
  schemaVersion: z.literal(1),
  tool: z.object({ name: z.literal('mido'), version: z.string(), python: z.string() }),
  sha256: z.string(),
  bytes: int,
  format: int,
  ticksPerQuarterNote: int,
  trackCount: int,
  durationTicks: int,
  durationMs: z.number(),
  midoLengthMs: z.number().nullable(),
  tracks: z.array(z.object({
    id, name: z.string().nullable(), instrument: z.string().nullable(), endTick: int, channels: z.array(int),
  })),
  tempos: z.array(event.extend({ microsecondsPerQuarter: int })),
  timeSignatures: z.array(event.extend({
    numerator: int, denominator: int, clocksPerClick: int, thirtySecondsPerQuarter: int,
  })),
  keySignatures: z.array(event.extend({ fifths: int, mode: z.enum(['major', 'minor']) })),
  markers: z.array(event.extend({ kind: z.enum(['marker', 'cue']), text: z.string() })),
  programChanges: z.array(channelEvent.extend({ program: int })),
  controlChanges: z.array(channelEvent.extend({ controller: int, value: int })),
  pitchBends: z.array(channelEvent.extend({ value: int })),
  notes: z.array(z.object({
    trackId: id, channel: int, midiNote: int, velocity: int, startTick: int, endTick: int,
    releaseVelocity: int, program: int, programExplicit: z.boolean(), startMs: z.number(), endMs: z.number(),
  })),
  dropped: z.object({ zeroLength: int, unreleased: int, unmatchedReleases: int }),
});
export type MidoDump = z.infer<typeof midoDumpSchema>;

export function runMido(path: string, python: string | null = midoPython()): MidoDump {
  if (!python) {
    throw new Error('Mido is not installed. Create .keyflow-local/midi-venv from tools/content/midi/requirements.txt ' +
      'or set KEYFLOW_MIDO_PYTHON (docs/MIDI_SOURCES.md).');
  }
  const result = spawnSync(python, [MIDO_SCRIPT, path], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, timeout: 120_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || `Mido exited with ${result.status}`);
  return midoDumpSchema.parse(JSON.parse(result.stdout));
}

export interface CrossCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface CrossCheckReport {
  ok: boolean;
  sha256: string;
  mido: { version: string; python: string; pinned: boolean };
  counts: { keyflowNotes: number; midoNotes: number; tracks: number };
  checks: CrossCheck[];
}

// Key order independent, so field order in either reader cannot cause a false mismatch.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter(k => (value as Record<string, unknown>)[k] !== undefined).sort()
      .map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function sequence(name: string, keyflow: readonly unknown[], mido: readonly unknown[]): CrossCheck {
  const length = Math.max(keyflow.length, mido.length);
  for (let i = 0; i < length; i++) {
    const a = canonical(keyflow[i]);
    const b = canonical(mido[i]);
    if (a !== b) return { name, ok: false, detail: `First difference at ${i}: KeyFlow ${a ?? 'none'} / Mido ${b ?? 'none'}` };
  }
  return { name, ok: true, detail: `${length} identical` };
}

const near = (a: number, b: number) => Math.abs(a - b) <= MS_TOLERANCE;

export function compareMido(song: Song, dump: MidoDump): CrossCheckReport {
  const checks: CrossCheck[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
  const source = song.metadata.midi;
  const mido = { version: dump.tool.version, python: dump.tool.python, pinned: dump.tool.version === PINNED_MIDO };
  add('mido.version', mido.pinned, `Mido ${dump.tool.version} (pinned ${PINNED_MIDO}), Python ${dump.tool.python}`);
  if (!source) {
    add('source-evidence', false, 'The Song has no metadata.midi; parse it with the production MIDI reader.');
    return { ok: false, sha256: dump.sha256, mido, counts: { keyflowNotes: 0, midoNotes: dump.notes.length, tracks: 0 }, checks };
  }
  for (const key of ['sha256', 'format', 'ticksPerQuarterNote', 'trackCount', 'durationTicks'] as const) {
    add(`header.${key}`, source[key] === dump[key], `KeyFlow ${source[key]} / Mido ${dump[key]}`);
  }
  checks.push(sequence('tracks', source.tracks.map(t => ({
    id: t.id, name: t.name ?? null, instrument: t.instrument ?? null, endTick: t.endTick, channels: t.channels,
  })), dump.tracks));
  for (const key of ['tempos', 'timeSignatures', 'keySignatures', 'markers', 'programChanges', 'controlChanges', 'pitchBends'] as const) {
    checks.push(sequence(key, source[key], dump[key]));
  }

  const order = new Map(source.tracks.map((t, i) => [t.id, i]));
  const byId = new Map(song.tracks.flatMap(t => t.notes.map(n => [n.id, n] as const)));
  const projection = projectMidi(song);
  const sortKey = (n: { trackId: string; startTick: number; endTick: number; channel: number; midiNote: number }) =>
    [order.get(n.trackId) ?? -1, n.startTick, n.endTick, n.channel, n.midiNote];
  const compareKeys = (a: number[], b: number[]) => a.reduce((d, v, i) => d || v - b[i], 0);
  const keyflowNotes = projection.notes.map(n => ({
    trackId: n.trackId, channel: n.channel, midiNote: n.midiNote, velocity: n.velocity, startTick: n.startTick,
    endTick: n.endTick, releaseVelocity: byId.get(n.id)?.releaseVelocity, program: n.program,
    programExplicit: byId.get(n.id)?.programExplicit, startMs: n.startMs, endMs: n.endMs,
  })).sort((a, b) => compareKeys(sortKey(a), sortKey(b)));
  const midoNotes = [...dump.notes].sort((a, b) => compareKeys(sortKey(a), sortKey(b)));
  const strip = ({ startMs: _s, endMs: _e, ...rest }: { startMs: number; endMs: number }) => rest;
  const ticks = sequence('notes.ticks', keyflowNotes.map(strip), midoNotes.map(strip));
  checks.push({ ...ticks, detail: `KeyFlow ${keyflowNotes.length} / Mido ${midoNotes.length}: ${ticks.detail}` });
  const timing = keyflowNotes.findIndex((n, i) => !midoNotes[i] || !near(n.startMs, midoNotes[i].startMs) || !near(n.endMs, midoNotes[i].endMs));
  add('notes.milliseconds', timing < 0 && keyflowNotes.length === midoNotes.length, timing < 0
    ? `All within ${MS_TOLERANCE} ms (KeyFlow projectMidi tempo map vs mido.tick2second)`
    : `Note ${timing}: KeyFlow ${keyflowNotes[timing].startMs}-${keyflowNotes[timing].endMs} ms / Mido ${midoNotes[timing]?.startMs}-${midoNotes[timing]?.endMs} ms`);
  add('duration.ms', near(projection.durationMs, dump.durationMs), `KeyFlow ${projection.durationMs} / Mido ${dump.durationMs}`);
  if (dump.midoLengthMs !== null) {
    add('duration.mido-length', near(projection.durationMs, dump.midoLengthMs), `KeyFlow ${projection.durationMs} / MidiFile.length ${dump.midoLengthMs}`);
  }
  const warnings = song.metadata.warnings ?? [];
  const warned = (count: number, text: string, name: string) =>
    add(name, (count > 0) === warnings.includes(text), `Mido ${count}; KeyFlow ${warnings.includes(text) ? 'warns' : 'silent'}: "${text}"`);
  add('notes.same-tick', dump.dropped.zeroLength === 0, `Mido omitted ${dump.dropped.zeroLength} same-tick pairs`);
  warned(dump.dropped.unreleased, 'Omitted MIDI notes without a matching release.', 'dropped.unreleased');
  warned(dump.dropped.unmatchedReleases, 'Ignored MIDI releases without a matching press.', 'dropped.unmatched-release');
  return {
    ok: checks.every(c => c.ok),
    sha256: dump.sha256,
    mido,
    counts: { keyflowNotes: keyflowNotes.length, midoNotes: midoNotes.length, tracks: source.trackCount },
    checks,
  };
}
