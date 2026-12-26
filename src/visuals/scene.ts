import type { SharedValue } from 'react-native-reanimated';
import type { Effect, Hand, PracticeDecision, Preferences, SongNote, VisualizerPreferences } from '../contracts';
import { selectedEffect } from '../contracts/visualizer';
import { handPalette } from '../design/palette';
import type { PracticeTransport } from '../practice/transport';
import { impactWindow } from './effects/particles';
import type { PianoGeometry, PianoKey } from './piano';
import type { Timeline } from './timeline';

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
  durationBeats?: number;
}

export interface ConcertScene {
  settings: VisualizerPreferences;
  effect: Effect;
  sceneMs: SharedValue<number>;
  bursts: SharedValue<readonly Burst[]>;
  commitImpacts: () => void;
  impact: SharedValue<number>;
  hold: SharedValue<number>;
  moving: boolean;
  consumed: ReadonlySet<string>;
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

export function finalImpactMs(settings: VisualizerPreferences | undefined, ageMs: number) {
  if (!settings?.intensity || selectedEffect(settings) === 'none') return 0;
  return Math.max(0, impactWindow(settings).lifetimeMs - Math.max(0, ageMs));
}

// Refresh the visible slice every two beats, at most one viewport of travel.
export const runwayStride = 2;

export function runwayScale(height: number) {
  const span = Math.max(2, Math.min(8, Math.round(height / 50)));
  return { span, pixels: height / span, line: height - 2 };
}

// Use the same unrounded key centre and duration for the live body and its detached surface.
export function tileBounds(
  note: SongNote, key: PianoKey, height: number, startBeat: number, style?: VisualizerPreferences['style'],
): TileBounds {
  const { pixels, line } = runwayScale(height);
  const bottom = line - (note.startBeat - startBeat) * pixels;
  const y = Math.max(-2 * height, line - (note.startBeat + note.durationBeats - startBeat) * pixels);
  const h = Math.max(0.5, bottom - y);
  const width = key.tileWidth;
  const cut = style === 'crystal' || style === 'golden';
  const radius = style === 'stardust' || style === 'fluid' ? 0.47 : style === 'golden' ? 0.16 :
    style === 'crystal' ? 0.39 : style === 'plasma' ? 0.08 : style === 'classic' ? 0.18 : 0.32;
  const r = Math.min(width * radius, h / 2, style ? 12 : 5);
  return { x: key.center - width / 2, y, width, height: h, r, cut };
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

type Accepted = Extract<PracticeDecision, { kind: 'accepted' }>;
type PendingBurst = Omit<Burst, 'atMs'> & { clockMs: number };
const maxGroups = 24;
const maxTiles = 128;

export function decisionWindow(transport?: Pick<PracticeTransport, 'subscribeDecisions' | 'decisionsSince'>) {
  let recent: readonly Accepted[] = [];
  let tails = new Map<string, number>();
  let cursor = 0;
  let frame = { recent, consumed: new Set<string>() };

  function receive(batch: readonly PracticeDecision[]) {
    let changed = false;
    for (const decision of batch) {
      if (decision.seq <= cursor) continue;
      cursor = decision.seq;
      if (decision.kind !== 'accepted') continue;
      // A long note can still be in timeline.sounding after its particles have expired.
      if (recent.at(-1)?.iteration !== decision.iteration) tails = new Map();
      for (const [id, end] of tails) if (end <= Math.floor(decision.beat)) tails.delete(id);
      for (const note of decision.event.notes) {
        tails.set(note.id, decision.event.startBeat + note.durationBeats);
      }
      recent = [...recent.slice(1 - maxGroups), decision];
      changed = true;
    }
    if (changed) frame = { recent, consumed: new Set(tails.keys()) };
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

export function projectImpacts(
  decisions: readonly Accepted[], timeline: Timeline, geometry: PianoGeometry,
  height: number, settings: VisualizerPreferences,
) {
  const pending: PendingBurst[] = [];
  const attacks = new Map<number, Attack>();
  const { pixels, line } = runwayScale(height);
  let count = 0;
  for (let i = decisions.length - 1; i >= 0 && count < maxTiles; i--) {
    const { hits, beat, seq, event, clockMs } = decisions[i];
    const tiles: ImpactTile[] = [];
    for (const hit of hits) {
      const note = timeline.byId.get(hit.note.id);
      if (!note) continue;
      if (!attacks.has(hit.actual)) {
        attacks.set(hit.actual, { velocity: hit.velocity, seq, hand: note.hand, durationBeats: note.durationBeats });
      }
      const key = geometry.byPitch.get(note.midiNote);
      if (!key || height <= 2) continue;
      // Late strict proofs may arrive after the whole tail crossed the rail. Reuse the
      // surface as it met the key, not the next note or an arbitrary fixed-size bar.
      const projection = beat >= event.startBeat + note.durationBeats ? event.startBeat : Math.max(event.startBeat, beat);
      const base = Math.floor(projection);
      const bounds = tileBounds(note, key, height, base, settings.style);
      const top = bounds.y + (projection - base) * pixels;
      const y = Math.max(0, top);
      const h = Math.min(line, top + bounds.height) - y;
      if (h <= 0) continue;
      tiles.push({
        ...bounds, y, height: h, r: Math.min(h / 2, bounds.r), id: note.id, pitch: note.midiNote,
        velocity: hit.velocity, seed: (seq * 131 + note.midiNote) % 65521 + 1,
        rgb: rgb(concertInk(settings, note.hand)),
      });
    }
    // Drop a whole older chord rather than detach only some of its visible keys.
    if (count + tiles.length > maxTiles) break;
    count += tiles.length;
    if (tiles.length) pending.unshift({ seq, tiles, clockMs });
  }
  return { pending, attacks };
}

// Only elapsed intervals cross from the audio clock into the display clock.
export function startBursts(pending: readonly PendingBurst[], through: number, now: number): readonly Burst[] {
  'worklet';
  const next: Burst[] = [];
  if (!pending.length) return next;
  const newest = pending[pending.length - 1].clockMs;
  for (const item of pending) {
    if (item.seq > through) {
      next.push({ seq: item.seq, tiles: item.tiles, atMs: now - Math.max(0, newest - item.clockMs) });
    }
  }
  return next;
}

// Preserve the opening sweep when the display stalls. Below 15 fps slow the
// effect by up to half, and don't skip a whole dissolve in one callback.
export function sweepStep(elapsed: number, age: number, dissolveMs: number, remaining: number) {
  'worklet';
  if (age >= dissolveMs + 100 || remaining <= 0) return elapsed;
  const stride = Math.min(dissolveMs / 2, Math.max(1000 / 15, elapsed / 2));
  return Math.max(elapsed - remaining, Math.min(elapsed, stride));
}

export function keepBursts(active: readonly Burst[], incoming: readonly Burst[], now: number, lifetime: number) {
  'worklet';
  if (!incoming.length && (!active.length || now - active[0].atMs < lifetime)) return active;
  const groups = incoming.length ? [...active, ...incoming] : active;
  let count = 0;
  let first = groups.length;
  while (first > 0 && groups.length - first < maxGroups) {
    const group = groups[first - 1];
    if (now - group.atMs >= lifetime || count + group.tiles.length > maxTiles) break;
    count += group.tiles.length;
    first--;
  }
  return groups.slice(first);
}

export function impactEnergy(group: Burst | undefined, now: number) {
  'worklet';
  if (!group || now - group.atMs >= 650) return 0;
  let velocity = 0;
  for (const tile of group.tiles) velocity = Math.max(velocity, tile.velocity);
  const strength = Math.min(1, 0.2 + velocity / 190 + 0.07 * (group.tiles.length - 1));
  return strength * Math.pow(1 - Math.max(0, now - group.atMs) / 650, 2);
}
