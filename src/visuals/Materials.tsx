import { Circle, Group, RadialGradient, Skia } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { handPalette } from '../design/palette';
import { fluidFilm } from './effects/fluidShader';
import { stageLight } from './lighting';
import { haloRadius, trailLength, type ConcertScene, type TileBounds } from './scene';

export function pressure(velocity?: number) {
  return velocity === undefined ? 0.65 : Math.max(0, Math.min(1, velocity / 127));
}

const dark: Record<string, number> = Object.fromEntries(Array.from({ length: 128 }, (_, i) => [i, 0]));

// One grouped Skia value per canvas. A recorded velocity is not a live light:
// only its own burst can flash. Pedal-only resonance is dimmer than a held key.
export function usePitchLights(scene?: ConcertScene) {
  const settings = scene?.settings;
  const brightness = settings?.lighting ? stageLight(settings).gain * Math.sqrt(settings.glow * settings.intensity) / 100 : 0;
  const attacks = brightness ? scene?.attacks : undefined;
  const held = brightness ? scene?.held : undefined;
  const resonating = brightness ? scene?.resonating : undefined;
  const voices = useMemo(() => {
    if (!attacks || !held) return [];
    const pitches = new Set([...attacks.keys(), ...held, ...resonating ?? []]);
    return [...pitches].map(pitch => {
      const attack = attacks.get(pitch);
      return { pitch, seq: attack?.seq, force: pressure(attack?.velocity), down: held.includes(pitch),
        pedal: resonating?.includes(pitch) };
    });
  }, [attacks, held, resonating]);
  const clock = attacks?.size ? scene?.sceneMs : undefined;
  const bursts = attacks?.size ? scene?.bursts : undefined;
  const hold = held?.length || resonating?.length ? scene?.hold : undefined;
  const decay = settings?.quality === 'low' ? 260 : 460;
  const sustain = useDerivedValue(() => {
    if (!hold) return dark;
    const energy = brightness * (0.24 + hold.get() * 0.52);
    const next = { ...dark };
    for (const voice of voices) {
      if (voice.down) next[voice.pitch] = energy * (0.38 + 0.62 * voice.force);
      else if (voice.pedal) next[voice.pitch] = brightness * 0.14;
    }
    return next;
  });
  const levels = useDerivedValue(() => {
    const base = sustain.get();
    if (!clock || !bursts) return base;
    const now = clock.get();
    const live = bursts.get();
    if (!live.length || now - live[live.length - 1].atMs >= decay) return base;
    const pulses: Record<number, number> = {};
    for (const burst of live) {
      const age = now - burst.atMs;
      if (age < 0 || age >= decay) continue;
      pulses[burst.seq] = (1 - age / decay) ** 2;
    }
    const next = { ...base };
    for (const voice of voices) {
      const flash = voice.seq === undefined ? 0 : pulses[voice.seq] ?? 0;
      next[voice.pitch] = Math.max(base[voice.pitch], brightness * (0.38 + 0.62 * voice.force) * flash);
    }
    return next;
  });
  return { voices, levels };
}

export interface Surface {
  bounds: TileBounds;
  settings: ConcertScene['settings'];
  tint: string;
  active: boolean;
  past: boolean;
  flow: boolean;
}

export function useFluidFilm(clock: SharedValue<number> | undefined, strength: number) {
  const enabled = !!clock && strength > 0;
  const source = useMemo(() => {
    if (!enabled) return;
    try {
      const effect = Skia.RuntimeEffect.Make(fluidFilm);
      if (!effect || effect.getUniformFloatCount() !== 2) throw new Error('Invalid caustic RuntimeEffect');
      return effect;
    } catch (cause) {
      console.warn('[KeyFlow/Fluid] SkSL unavailable; using vector ribbons.', cause);
      return undefined;
    }
  }, [enabled]);
  const uniforms = useDerivedValue(() => ({ seconds: (clock?.get() ?? 0) / 1000, amount: strength / 100 }));
  return useMemo(() => source ? { source, uniforms } : undefined, [source, uniforms]);
}

export function NoteLight({ x, y, width, height, tint, opacity }: {
  x: number; y: number; width: number; height: number; tint: string; opacity: number;
}) {
  return (
    <Group transform={[{ translateX: x }, { translateY: y }, { scaleX: width }, { scaleY: height }]}>
      <Circle cx={0} cy={0} r={1} opacity={opacity}>
        <RadialGradient c={{ x: 0, y: 0 }} r={1} colors={[tint, `${tint}C0`, `${tint}40`, `${tint}00`]}
          positions={[0, 0.39, 0.7, 1]} />
      </Circle>
    </Group>
  );
}

// Paint light behind the whole chord so a neighbouring semitone's label stays clear.
export function wake({ bounds, settings, active, flow }: Surface) {
  'worklet';
  const { x, y, width: w, height: h } = bounds;
  const low = settings.quality === 'low';
  const halo = !low && settings.style !== 'classic' && (active || settings.quality === 'high');
  const shine = settings.glow * settings.intensity / 10000;
  const trail = trailLength(w, h) * settings.trail / 100;
  if ((!active && low) || (!trail && !halo)) return;
  const n = flow && trail >= 5 && settings.style !== 'classic'
    ? Math.ceil((settings.style === 'stardust' ? 12 : 6) * settings.particles / 100) : 0;
  return {
    halo: halo && shine > 0 ? haloRadius(w, h) : 0,
    opacity: shine * (active ? 0.56 : 0.2),
    trail,
    flecks: Array.from({ length: n }, (_, i) => ({
      x: x + w * (0.08 + 0.84 * ((i * 0.618 + x * 0.1) % 1)),
      y: y - trail * (0.1 + 0.9 * (i / n)),
    })),
  };
}

export interface Finish {
  start: { x: number; y: number };
  end: { x: number; y: number };
  colors: string[];
  positions?: number[];
  mirror?: boolean;
}

export function finish({ bounds, settings, tint }: Surface): Finish | undefined {
  'worklet';
  const { x, y, width: w, height: h } = bounds;
  const start = { x, y };
  const end = { x: x + w, y };
  if (settings.gradient === 'solid') return;
  if (settings.gradient === 'duet') {
    const other = tint === handPalette[settings.left] ? settings.right : settings.left;
    return { start, end: { x: x + w, y: y + Math.min(h, 92) }, mirror: true,
      colors: [handPalette[other], tint, tint, '#E5EDFF', tint], positions: [0, 0.34, 0.74, 0.86, 1] };
  }
  switch (settings.style) {
    case 'stardust':
      return { start, end, colors: [tint, '#F0FFFF', tint, tint, tint, '#C0FBFF'],
        positions: [0, 0.09, 0.23, 0.68, 0.9, 1] };
    case 'golden':
      return { start, end, colors: ['#FFF5CB', tint, '#482211', '#180E15', '#35170F', tint, '#FFEFBA'],
        positions: [0, 0.075, 0.16, 0.46, 0.84, 0.93, 1] };
    case 'crystal':
      return { start, end: { x: x + w, y: y + Math.min(64, h) }, mirror: true,
        colors: [tint, '#E9F9FF', tint, '#C6E8FF', tint], positions: [0, 0.17, 0.54, 0.81, 1] };
    case 'aurora':
      return { start, end: { x: x + w * 0.65, y: y + Math.min(h, 46) }, mirror: true,
        colors: [tint, '#A4E9FF', tint, '#BC9EFF', tint] };
    case 'fluid':
      return { start, end: { x: x - w * 0.44, y: y + Math.min(h, 36) }, mirror: true,
        colors: ['#68F2EC', tint, '#A0B9FF', '#A5FCFF', tint] };
    case 'plasma':
      return { start, end, colors: [tint, '#F3FFFF', '#252458', '#10112D', '#281B56', '#F1FAFF', tint],
        positions: [0, 0.055, 0.15, 0.5, 0.85, 0.945, 1] };
    case 'classic':
      return;
  }
}

export type Facet = {
  path?: string;
  points?: { x: number; y: number }[];
  color?: string;
  stroke?: number;
  opacity?: number;
  streak?: Finish;
  round?: boolean;
};

export function facets({ bounds, settings, tint, past }: Surface): Facet[] {
  'worklet';
  const { x, y, width: w, height: h, r } = bounds;
  if (settings.quality === 'low' || past || !settings.texture || h < 7 || w < 5) return [];
  const inset = Math.min(1.6, w * 0.085, h * 0.09);
  const left = x + inset;
  const right = x + w - inset;
  const top = y + inset;
  const bottom = y + h - inset;
  const bevel = Math.min(w * 0.58, h * 0.28);
  const streak = (colors: string[]) => ({
    start: { x, y }, end: { x: x + w * 0.54, y: y + Math.min(25, h) }, mirror: true, colors,
  });
  switch (settings.style) {
    case 'golden':
      return [{
        path: `M${left} ${y + r}L${x + r} ${top}H${x + w - r}L${right} ${y + r}V${bottom - r}
          L${x + w - r} ${bottom}H${x + r}L${left} ${y + h - r}Z`,
        stroke: inset * 1.4, streak: streak([tint, '#FFFBDE', '#FFA439', tint]),
      }];
    case 'crystal':
      return [{
        path: `M${x + r} ${top}H${x + w - r}L${right} ${y + r}L${left} ${y + bevel}Z
          M${x + w - r} ${bottom}H${x + r}L${left} ${y + h - r}L${right} ${y + h - bevel}Z`,
        color: '#FFFFFF', opacity: 0.6,
      }, {
        path: `M${left} ${y + bevel}L${x + w - r} ${top}L${right} ${y + h - bevel}L${x + r} ${bottom}Z`,
        color: tint, opacity: 0.7, stroke: inset,
      }];
    case 'aurora':
      return [{
        path: `M${left} ${y + r}C${right} ${y + h * 0.3} ${left} ${y + h * 0.7} ${right} ${y + h - r}`,
        opacity: 0.75, stroke: inset * 2, streak: streak(['#E2EEFF00', '#FFFFFF', '#E9DDFF11', '#B9EAFF']),
      }];
    case 'fluid':
      return [{
        path: `M${left} ${top}Q${right + w * 0.5} ${y + h * 0.3} ${x + w / 2} ${y + h * 0.5}
          T${right} ${bottom}M${right} ${top}Q${left} ${y + h * 0.4} ${right} ${bottom}`,
        stroke: inset * 1.7, streak: streak(['#53FFFF00', '#FFFFFFD0', '#83FBFD00', '#DDFBFF']),
      }];
    case 'plasma':
      return [{
        path: `M${left} ${y + r}l${inset} ${h * 0.16}l${-inset} ${h * 0.09}V${y + h - r}
          M${right} ${y + h - r}l${-inset} ${-h * 0.18}l${inset} ${-h * 0.12}V${y + r}
          M${x + r} ${top}L${x + w * 0.48} ${top + inset}L${x + w - r} ${top}`,
        stroke: inset * 1.45, round: true, streak: streak([tint, '#F3F4FF', '#634FFF', '#FFFFFC', tint]),
      }];
    case 'stardust':
      return [{
        stroke: Math.min(1.75, inset * 1.5),
        points: Array.from({ length: 16 }, (_, i) => ({
          x: x + w * (0.12 + ((i + 2) * 0.75487 % 1) * 0.76),
          y: y + h * (0.07 + (i * 0.56984 % 1) * 0.86),
        })),
        streak: streak(['#FFFFFF00', '#FFFFFF', '#FFFFFF11']),
      }];
    case 'classic':
      return [];
  }
}
