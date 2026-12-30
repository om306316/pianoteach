import type { SharedValue } from 'react-native-reanimated';
import type { Effect, Hand, PracticeDecision, Preferences, VisualizerPreferences } from '../contracts';
import { selectedEffect } from '../contracts/visualizer';
import { handPalette } from '../design/palette';
import type { PracticeTransport } from '../practice/transport';
import { impactWindow } from './effects/particles';
import type { PianoGeometry, PianoKey } from './piano';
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
}

export function concertSettings(
  settings: VisualizerPreferences | undefined, motion: Preferences['motion'], theme: Preferences['theme'],
) {
  return settings?.mode === 'concert' && motion === 'full' && theme === 'midnight' ? settings : undefined;
}

export function concertInk(settings: VisualizerPreferences, hand?: Hand) {
  if (settings.tileInk !== 'hands') return handPalette[settings.tileInk];
  return handPalette[hand === 'left' ? settings.left : settings.right];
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
  for (const [pitch, release] of transport.acceptedEnds) {
    if (!range || (pitch >= range[0] && pitch <= range[1])) end = Math.max(end, release);
  }
  return end === -Infinity ? 0 : finalImpactMs(settings, millisecondsAt(end) - position);
}

// The recording stride is in beats, but the viewing distance is in milliseconds.
export const runwayStride = 2;

export function runwayScale(height: number) {
  const spanMs = 600 * Math.max(2, Math.min(8, Math.round(height / 50)));
  return { spanMs, pixelsPerMs: height / spanMs, line: height - 2 };
}

export function tileBounds(
  note: Pick<DisplayNote, 'startMs' | 'durationMs'>, key: PianoKey, height: number, originMs: number,
  style?: VisualizerPreferences['style'],
): TileBounds {
  const { pixelsPerMs, line } = runwayScale(height);
  const bottom = line - (note.startMs - originMs) * pixelsPerMs;
  const h = note.durationMs * pixelsPerMs;
  const width = key.tileWidth;
  const cut = style === 'crystal' || style === 'golden';
  const radius = style === 'stardust' || style === 'fluid' ? 0.47 : style === 'golden' ? 0.16 :
    style === 'crystal' ? 0.39 : style === 'plasma' ? 0.08 : style === 'classic' ? 0.18 : 0.32;
  const r = Math.min(width * radius, h / 2, style ? 12 : 5);
  return { x: key.center - width / 2, y: bottom - h, width, height: h, r, cut };
}

export function contactAt(tile: ImpactTile, positionMs: number) {
  'worklet';
  const elapsed = positionMs - tile.startMs;
  const progress = Math.max(0, Math.min(1, elapsed / tile.durationMs));
  const line = tile.y + tile.height;
  const visibleHeight = (1 - progress) * tile.height;
  // Only a narrow cut at the moving material edge, never a minimum tile height.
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
        !(decision.kind === 'muted' && decision.reason === 'short')) continue;
      if (iteration !== decision.iteration) {
        misses.clear();
        recent = [];
        iteration = decision.iteration;
      }
      for (const [id, end] of misses) if (end <= decision.event.startBeat) misses.delete(id);
      if (decision.kind === 'accepted') {
        for (const { note } of decision.hits) misses.delete(note.id);
        recent = [...recent.slice(1 - maxGroups), decision];
      } else {
        for (const note of decision.event.notes) misses.set(note.id, note.startBeat + note.durationBeats);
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

export function attackMap(decisions: readonly Accepted[], timeline: Timeline): Pick<ConcertScene, 'attacks' | 'admitted'> {
  const attacks = new Map<number, Attack>();
  const admitted = new Map<string, number>();
  for (const { hits, seq } of decisions) {
    for (const hit of hits) {
      const note = timeline.byId.get(hit.note.id);
      if (!note) continue;
      admitted.set(note.id, seq);
      attacks.set(hit.actual, { velocity: hit.velocity, seq, hand: note.hand, durationMs: note.durationMs });
    }
  }
  return { attacks, admitted };
}

export function projectImpacts(
  decisions: readonly Accepted[], timeline: Timeline, geometry: PianoGeometry,
  height: number, settings: VisualizerPreferences,
) {
  const pending: PendingBurst[] = [];
  let count = 0;
  for (let i = decisions.length - 1; i >= 0 && count < maxTiles && pending.length < maxGroups; i--) {
    const { hits, beat, seq, event } = decisions[i];
    const admitMs = timeline.time.millisecondsAt(Math.max(event.startBeat, beat));
    const tiles: ImpactTile[] = [];
    for (const hit of hits) {
      const note = timeline.byId.get(hit.note.id);
      // A late Continuous proof cannot resurrect a spent tile over a repeated pitch.
      if (!note || admitMs >= note.startMs + note.durationMs) continue;
      const key = geometry.byPitch.get(note.midiNote);
      if (!key || height <= 2) continue;
      tiles.push({
        ...tileBounds(note, key, height, note.startMs, settings.style), id: note.id, pitch: note.midiNote,
        startMs: note.startMs, durationMs: note.durationMs,
        velocity: hit.velocity, seed: (seq * 131 + note.midiNote) % 65521 + 1,
        rgb: rgb(concertInk(settings, note.hand)),
      });
    }
    if (count + tiles.length > maxTiles) break;
    count += tiles.length;
    if (tiles.length) pending.unshift({ seq, tiles, admitMs });
  }
  return { ...attackMap(decisions, timeline), pending };
}

export function startBursts(
  pending: readonly PendingBurst[], through: number, now: number, positionMs: number, rate: number,
): readonly Burst[] {
  'worklet';
  const next: Burst[] = [];
  for (const item of pending) {
    if (item.seq > through) {
      next.push({ seq: item.seq, tiles: item.tiles, atMs: now + (item.admitMs - positionMs) / rate });
    }
  }
  return next;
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
  let count = 0, kept = 0;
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
    if (!live || kept >= maxGroups || count + group.tiles.length > maxTiles) {
      updated ??= groups.slice();
      updated.splice(i, 1);
    } else {
      if (tiles) {
        updated ??= groups.slice();
        updated[i] = { ...group, tiles };
      }
      kept++;
      count += group.tiles.length;
    }
  }
  return updated ?? groups;
}

export function impactEnergy(group: Burst | undefined, now: number) {
  'worklet';
  if (!group || now < group.atMs || now - group.atMs >= 650) return 0;
  let velocity = 0;
  for (const tile of group.tiles) velocity = Math.max(velocity, tile.velocity);
  const strength = Math.min(1, 0.2 + velocity / 190 + 0.07 * (group.tiles.length - 1));
  return strength * Math.pow(1 - Math.max(0, now - group.atMs) / 650, 2);
}
