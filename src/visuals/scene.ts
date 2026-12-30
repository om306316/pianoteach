import type { SharedValue } from 'react-native-reanimated';
import type { Effect, Hand, PracticeDecision, Preferences, VisualizerPreferences } from '../contracts';
import { selectedVoices } from '../contracts/lesson';
import { defaultVisualizer, selectedEffect } from '../contracts/visualizer';
import { handPalette, neutralInk } from '../design/palette';
import { upperBound } from '../engine/timeline';
import type { KeyStroke, KeyTracks, PracticeTransport } from '../practice/transport';
import { impactWindow } from './effects/particles';
import { liftMs, type PianoGeometry, type PianoKey } from './piano';
import type { DisplayNote, Timeline } from './timeline';

export interface TileBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  r: number;
  cut?: boolean;
}

export interface ImpactTile extends TileBounds {
  id: string;
  pitch: number;
  velocity: number;
  seed: number;
  rgb: readonly [number, number, number];
  startMs: number;
  durationMs: number;
  releasedAtMs?: number;
}

export interface Burst {
  seq: number;
  atMs: number;
  tiles: readonly ImpactTile[];
}

interface Attack {
  velocity: number;
  seq: number;
  hand?: Hand;
  durationMs?: number;
}

export interface ConcertScene {
  settings: VisualizerPreferences;
  effect: Effect;
  sceneMs: SharedValue<number>;
  positionMs: SharedValue<number>;
  bursts: SharedValue<readonly Burst[]>;
  impact: SharedValue<number>;
  hold: SharedValue<number>;
  moving: boolean;
  admitted: ReadonlyMap<string, number>;
  attacks: ReadonlyMap<number, Attack>;
  held: readonly number[];
  resonating?: readonly number[];
}

export interface KeyTravel {
  tracks: SharedValue<KeyTracks>;
  clock: SharedValue<number>;
  rate: number;
}

export function concertSettings(
  settings: VisualizerPreferences | undefined, motion: Preferences['motion'], theme: Preferences['theme'],
) {
  return settings?.mode === 'concert' && motion === 'full' && theme === 'midnight' ? settings : undefined;
}

// Learn keeps its plain silhouettes, palette and quiet sky. Only the small
// strip touching the keys borrows the Concert renderer.
export function learnContact(settings: VisualizerPreferences = defaultVisualizer): VisualizerPreferences | undefined {
  if (!settings.intensity || selectedEffect(settings) === 'none') return;
  return {
    ...defaultVisualizer, left: 'violet', right: 'cyan', style: 'classic', quality: settings.quality,
    intensity: Math.min(68, settings.intensity), particles: Math.min(19, settings.particles),
    glow: Math.min(55, settings.glow), lifetimeMs: 360, trail: 24, lighting: settings.lighting,
  };
}

export function concertInk(settings: VisualizerPreferences, hand?: Hand) {
  if (settings.tileInk !== 'hands') return handPalette[settings.tileInk];
  return hand ? handPalette[settings[hand]] : neutralInk;
}

export function finalImpactMs(settings: VisualizerPreferences | undefined, remainingMs: number) {
  const spray = settings?.mode === 'concert' && settings.intensity && selectedEffect(settings) !== 'none';
  return Math.max(0, remainingMs + (spray ? impactWindow(settings).lifeMs : 0));
}

export function remainingContactMs(
  transport: PracticeTransport, settings?: VisualizerPreferences, range?: readonly [number, number],
) {
  const { beat, elapsedMs } = transport.snapshot();
  const { millisecondsAt } = transport.lesson;
  const gate = transport.confirmedGate;
  const position = Math.min(millisecondsAt(beat), gate ? gate.positionMs + elapsedMs - gate.elapsedMs : Infinity);
  let end = -Infinity;
  for (const [pitch, release] of transport.contactEnds) {
    if (!range || (pitch >= range[0] && pitch <= range[1])) end = Math.max(end, release);
  }
  if (end === -Infinity) return 0;
  const remaining = millisecondsAt(end) - position;
  let levers = transport.demo ? remaining + liftMs : 0;
  for (const [pitch, line] of Object.entries(transport.keyTracks)) {
    if (range && (+pitch < range[0] || +pitch > range[1])) continue;
    for (const note of line) {
      if (note.retireMs !== undefined) levers = Math.max(levers, note.retireMs - elapsedMs + liftMs);
    }
  }
  return Math.max(finalImpactMs(settings, remaining), levers);
}

// The recording stride is in beats, but the viewing distance is in milliseconds.
export const runwayStride = 2;

export function runwayScale(height: number) {
  const spanMs = 600 * Math.max(2, Math.min(8, Math.round(height / 50)));
  return { spanMs, pixelsPerMs: height / spanMs, line: height - 2 };
}

export function tileBounds(
  note: Pick<DisplayNote, 'startMs' | 'durationMs' | 'lane'>, key: PianoKey, height: number, originMs: number,
  style?: VisualizerPreferences['style'],
): TileBounds {
  const { pixelsPerMs, line } = runwayScale(height);
  const bottom = line - (note.startMs - originMs) * pixelsPerMs;
  const h = note.durationMs * pixelsPerMs;
  const slot = key.tileWidth / (note.lane?.count ?? 1);
  const gap = note.lane ? Math.min(1.5, slot * 0.14) : 0;
  const width = slot - gap;
  const x = key.center - key.tileWidth / 2 + (note.lane?.index ?? 0) * slot + gap / 2;
  const cut = style === 'crystal' || style === 'golden';
  const radius = style === 'stardust' || style === 'fluid' ? 0.47 : style === 'golden' ? 0.16 :
    style === 'crystal' ? 0.39 : style === 'plasma' ? 0.08 : style === 'classic' ? 0.18 : 0.32;
  const r = Math.min(width * radius, h / 2, style ? 12 : 5);
  return { x, y: bottom - h, width, height: h, r, cut };
}

export function contactAt(tile: ImpactTile, positionMs: number) {
  'worklet';
  const elapsed = positionMs - tile.startMs;
  const progress = Math.max(0, Math.min(1, elapsed / tile.durationMs));
  const line = tile.y + tile.height;
  const visibleHeight = (1 - progress) * tile.height;
  // The reactive band sits inside the surviving material; it never trims the body.
  const band = Math.min(4, tile.height * 0.16, tile.height * progress, visibleHeight * 0.4);
  return { progress, line, visibleHeight, top: line - visibleHeight, band, touching: elapsed >= 0 && progress < 1 };
}

export function tileContour(bounds: TileBounds, inset = 0) {
  const { x, y, width, height, r, cut } = bounds;
  const left = x + inset, right = x + width - inset, top = y + inset, bottom = y + height - inset;
  const d = Math.max(0, r - inset);
  return `M${left + d} ${top}H${right - d}${cut ? 'L' : `Q${right} ${top} `}${right} ${top + d}
    V${bottom - d}${cut ? 'L' : `Q${right} ${bottom} `}${right - d} ${bottom}
    H${left + d}${cut ? 'L' : `Q${left} ${bottom} `}${left} ${bottom - d}
    V${top + d}${cut ? 'L' : `Q${left} ${top} `}${left + d} ${top}Z`;
}

export type Accepted = Extract<PracticeDecision, { kind: 'accepted' }>;
export type PendingBurst = Omit<Burst, 'atMs'> & { admitMs: number };
const maxGroups = 24;
const maxTiles = 128;

export function decisionWindow(
  transport?: Pick<PracticeTransport, 'subscribeDecisions' | 'decisionsSince' | 'snapshot'>,
  seekCount = transport?.snapshot().seekCount,
) {
  let recent: readonly Accepted[] = [];
  const misses = new Map<string, number>();
  let iteration = 0;
  let cursor = 0;
  let frame = { recent, muted: new Set<string>(), iteration };

  function receive(batch: readonly PracticeDecision[]) {
    if (transport?.snapshot().seekCount !== seekCount) return false;
    let changed = false;
    for (const decision of batch) {
      if (decision.seq <= cursor) continue;
      cursor = decision.seq;
      if (decision.kind !== 'accepted' && decision.kind !== 'missed' &&
        !(decision.kind === 'muted' && (decision.reason === 'short' || decision.reason === 'long'))) continue;
      if (iteration !== decision.iteration) {
        misses.clear();
        recent = [];
        iteration = decision.iteration;
      }
      for (const [id, end] of misses) if (end <= decision.event.startBeat) misses.delete(id);
      if (decision.kind === 'accepted') {
        for (const { note } of decision.hits) for (const voice of selectedVoices(note)) misses.delete(voice.id);
        const next = [...recent, decision];
        if (next.length > maxGroups) {
          const spent = next.findIndex(d => d.hits.every(({ note }) => note.startBeat + note.durationBeats <= decision.beat));
          next.splice(Math.max(0, spent), 1);
        }
        recent = next;
      } else {
        for (const target of decision.event.notes) {
          for (const note of selectedVoices(target)) misses.set(note.id, note.startBeat + note.durationBeats);
        }
      }
      changed = true;
    }
    if (changed) frame = { recent, muted: new Set(misses.keys()), iteration };
    return changed;
  }
  if (transport) receive(transport.decisionsSince(0));
  return {
    initialSeq: cursor,
    read: () => frame,
    subscribe(notify: () => void) {
      if (!transport) return () => {};
      const unsubscribe = transport.subscribeDecisions(batch => {
        if (receive(batch)) notify();
      });
      if (receive(transport.decisionsSince(cursor))) notify();
      return unsubscribe;
    },
  };
}

function rgb(hex: string): ImpactTile['rgb'] {
  const color = Number.parseInt(hex.slice(1), 16);
  return [(color >>> 16) / 255, ((color >>> 8) & 255) / 255, (color & 255) / 255];
}

function impactTile(
  note: DisplayNote, key: PianoKey, height: number, settings: VisualizerPreferences, velocity: number, seq: number,
): ImpactTile {
  return {
    ...tileBounds(note, key, height, note.startMs, settings.style), id: note.id, pitch: note.midiNote,
    startMs: note.startMs, durationMs: note.durationMs, velocity,
    seed: (Math.round(seq * 131) + note.midiNote + (note.lane?.index ?? 0) * 128) % 65521 + 1,
    rgb: rgb(concertInk(settings, note.hand)),
  };
}

// A Demo is not an accepted attempt. Prepare just this window of the same
// selected voices as NoteTrack, including any lever still returning at its start.
export function projectDemo(
  timeline: Timeline, firstBeat: number, windowBeat: number, rate: number,
  geometry: PianoGeometry, height: number, settings?: VisualizerPreferences,
) {
  const { time } = timeline;
  const start = time.beatAt(time.millisecondsAt(windowBeat) - liftMs * rate);
  const end = time.beatAt(time.millisecondsAt(windowBeat + runwayStride + 1) + runwayScale(height).spanMs);
  const tracks: Record<number, KeyStroke[]> = {};
  const edges: number[] = [];
  const pending: { seq: number; admitMs: number; tiles: ImpactTile[] }[] = [];
  const admitted = new Map<string, number>();
  for (const note of timeline.sounding(start, end)) {
    if (note.startBeat < firstBeat) continue;
    const key = geometry.byPitch.get(note.midiNote);
    if (!key) continue;
    const { id, startMs, durationMs, velocity = 80, midiNote } = note;
    const endMs = startMs + durationMs;
    (tracks[midiNote] ??= []).push({ id, velocity, startMs, endMs });
    edges.push(startMs, endMs);
    if (!settings?.intensity || height <= 2) continue;
    // Score onsets are ordered and unique per chord; zero is the unplayed cursor.
    const seq = startMs + 1;
    let group = pending.at(-1);
    if (group?.seq !== seq) {
      group = { seq, admitMs: startMs, tiles: [] };
      pending.push(group);
    }
    group.tiles.push(impactTile(note, key, height, settings, velocity, seq));
    admitted.set(id, seq);
  }
  // A clock sample between written edges doesn't change any pitch's light.
  // Include releases: a shorter overlapping attack can uncover an older one.
  edges.sort((a, b) => a - b);
  const changeAt = (position: number) => edges[upperBound(edges, position, ms => ms) - 1] ?? -Infinity;
  return { tracks, pending, admitted, changeAt };
}

export function demoAttacks(tracks: KeyTracks, timeline: Timeline, position: number) {
  const attacks = new Map<number, Attack>();
  for (const line of Object.values(tracks)) {
    for (const key of line) {
      if (key.startMs > position) break;
      if (key.endMs !== undefined && key.endMs <= position) continue;
      const note = timeline.byId.get(key.id)!;
      attacks.set(note.midiNote, {
        seq: key.startMs + 1, velocity: key.velocity, hand: note.hand, durationMs: note.durationMs,
      });
    }
  }
  return attacks;
}

export function attackMap(decisions: readonly Accepted[], timeline: Timeline): Pick<ConcertScene, 'attacks' | 'admitted'> {
  const attacks = new Map<number, Attack>();
  const admitted = new Map<string, number>();
  for (const { hits, seq } of decisions) {
    for (const hit of hits) {
      const note = timeline.byId.get(hit.note.id);
      if (!note) continue;
      for (const voice of selectedVoices(hit.note)) admitted.set(voice.id, seq);
      attacks.set(hit.actual, { velocity: hit.velocity, seq, hand: note.hand, durationMs: note.durationMs });
    }
  }
  return { attacks, admitted };
}

// A display stall can fill either queue before the first draw. Reserve room
// for whole chords still crossing the rail, then the newest airborne tails.
function limitBursts<T extends Pick<Burst, 'seq' | 'tiles'>>(
  groups: readonly T[], positionMs: number, first = 0, end = groups.length,
): readonly T[] {
  'worklet';
  if (end - first <= maxGroups) {
    let size = 0;
    for (let i = first; i < end; i++) size += groups[i].tiles.length;
    if (size <= maxTiles) return first === 0 && end === groups.length ? groups : groups.slice(first, end);
  }
  const kept: T[] = [];
  let count = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = end - 1; i >= first && kept.length < maxGroups && count < maxTiles; i--) {
      const group = groups[i];
      if (count + group.tiles.length > maxTiles) continue;
      const sounding = group.tiles.some(t => t.releasedAtMs === undefined && t.startMs + t.durationMs > positionMs);
      if (sounding !== (pass === 0)) continue;
      kept.push(group);
      count += group.tiles.length;
    }
  }
  return kept.sort((a, b) => a.seq - b.seq);
}

export function projectImpacts(
  decisions: readonly Accepted[], timeline: Timeline, geometry: PianoGeometry,
  height: number, settings: VisualizerPreferences, queued: readonly PendingBurst[] = [],
) {
  const pending = [...queued];
  groups: for (const { hits, beat, seq, event } of decisions) {
    const admitMs = timeline.time.millisecondsAt(Math.max(event.startBeat, beat));
    const tiles: ImpactTile[] = [];
    for (const hit of hits) {
      const key = geometry.byPitch.get(hit.note.midiNote);
      if (!key || height <= 2) continue;
      for (const voice of selectedVoices(hit.note)) {
        const note = timeline.byId.get(voice.id);
        // A late Continuous proof cannot resurrect a spent tile over a repeated pitch.
        if (!note || admitMs >= note.startMs + note.durationMs) continue;
        if (tiles.length === maxTiles) continue groups;
        tiles.push(impactTile(note, key, height, settings, hit.velocity, seq));
      }
    }
    if (tiles.length) pending.push({ seq, tiles, admitMs });
  }
  const position = timeline.time.millisecondsAt(decisions.at(-1)?.beat ?? 0);
  return { ...attackMap(decisions, timeline), pending: limitBursts(pending, position) };
}

function firstAfter(pending: readonly PendingBurst[], field: 'seq' | 'admitMs', value: number) {
  'worklet';
  let low = 0, high = pending.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (pending[mid][field] <= value) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function startBursts(
  pending: readonly PendingBurst[], through: number, now: number, positionMs: number, rate: number,
  until = Infinity,
): readonly Burst[] {
  'worklet';
  const first = firstAfter(pending, 'seq', through);
  const end = firstAfter(pending, 'seq', until);
  return limitBursts(pending, positionMs, first, end).map(item => ({
    seq: item.seq, tiles: item.tiles, atMs: now + (item.admitMs - positionMs) / rate,
  }));
}

export function dueSequence(pending: readonly PendingBurst[], positionMs: number) {
  'worklet';
  const end = firstAfter(pending, 'admitMs', positionMs);
  return end ? pending[end - 1].seq : 0;
}

// Stamp the last crossing once per lane. Already emitted sparks can finish
// even when the next Wait gate stops the music on that exact frame.
export function keepBursts(
  active: readonly Burst[], incoming: readonly Burst[], now: number, positionMs: number, rate: number, lifetime: number,
  reachedAt = now,
): readonly Burst[] {
  'worklet';
  const groups = incoming.length ? [...active, ...incoming] : active;
  let updated: Burst[] | undefined;
  let count = 0;
  for (let i = groups.length - 1; i >= 0; i--) {
    const group = groups[i];
    let tiles: ImpactTile[] | undefined;
    let live = false;
    for (let j = 0; j < group.tiles.length; j++) {
      const tile = group.tiles[j];
      let end = tile.releasedAtMs;
      const past = positionMs - (tile.startMs + tile.durationMs);
      if (end === undefined && past >= 0) {
        end = reachedAt - past / rate;
        tiles ??= group.tiles.slice();
        tiles[j] = { ...tile, releasedAtMs: end };
      }
      if (end === undefined || now - end < lifetime) live = true;
    }
    if (!live) {
      updated ??= groups.slice();
      updated.splice(i, 1);
      continue;
    }
    count += group.tiles.length;
    if (tiles) {
      updated ??= groups.slice();
      updated[i] = { ...group, tiles };
    }
  }
  const kept = updated ?? groups;
  return kept.length > maxGroups || count > maxTiles ? limitBursts(kept, positionMs) : kept;
}

export function impactEnergy(group: Burst | undefined, now: number) {
  'worklet';
  if (!group || now < group.atMs || now - group.atMs >= 650) return 0;
  let velocity = 0;
  for (const tile of group.tiles) velocity = Math.max(velocity, tile.velocity);
  const strength = Math.min(1, 0.2 + velocity / 190 + 0.07 * (group.tiles.length - 1));
  return strength * Math.pow(1 - Math.max(0, now - group.atMs) / 650, 2);
}
