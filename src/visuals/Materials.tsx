import { Circle, Group, LinearGradient, Path, Points, RadialGradient, RoundedRect, Shader, Skia } from '@shopify/react-native-skia';
import { memo, useMemo } from 'react';
import { useDerivedValue, type DerivedValue, type SharedValue } from 'react-native-reanimated';
import type { VisualizerPreferences } from '../contracts';
import { handPalette } from '../design/palette';
import { fluidFilm } from './effects/fluidShader';
import { stageLight } from './lighting';
import { tileContour, type ConcertScene, type TileBounds } from './scene';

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

interface Surface {
  bounds: TileBounds;
  settings: VisualizerPreferences;
  tint: string;
  active: boolean;
  flow?: DerivedValue<{ translateY: number }[]>;
}

interface MaterialProps extends Surface {
  past: boolean;
  film?: ReturnType<typeof useFluidFilm>;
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
export const NoteWake = memo(function NoteWake({ bounds, settings, tint, active, flow }: Surface) {
  const { x, y, width: w, height: h } = bounds;
  const low = settings.quality === 'low';
  const halo = !low && settings.style !== 'classic' && (active || settings.quality === 'high');
  const shine = settings.glow * settings.intensity / 10000;
  const trail = Math.min(32, w * 1.6, h * 0.62) * settings.trail / 100;
  const flecks = useMemo(() => {
    if (!flow || trail < 5 || settings.style === 'classic' || !settings.particles) return [];
    const n = Math.ceil((settings.style === 'stardust' ? 12 : 6) * settings.particles / 100);
    return Array.from({ length: n }, (_, i) => ({
      x: x + w * (0.08 + 0.84 * ((i * 0.618 + x * 0.1) % 1)),
      y: y - trail * (0.1 + 0.9 * (i / n)),
    }));
  }, [flow, trail, settings.style, settings.particles, x, y, w]);
  if ((!active && low) || (!trail && !halo)) return null;
  return (
    <Group>
      {halo && shine > 0 && (
        <NoteLight x={x + w / 2} y={y + h / 2} width={w * 1.24} height={h * 0.59 + w * 0.72}
          tint={tint} opacity={shine * (active ? 0.56 : 0.2)} />
      )}
      {trail > 0 && (
        <NoteLight x={x + w / 2} y={y} width={w * 0.51} height={trail}
          tint={tint} opacity={active ? 0.4 : 0.22} />
      )}
      {flecks.length > 0 && (
        <Points points={flecks} strokeWidth={active ? 1.45 : 1} strokeCap="round" opacity={active ? 0.8 : 0.52}>
          <LinearGradient start={{ x, y: y - trail }} end={{ x, y }} mode="mirror" transform={flow}
            colors={[`${tint}00`, tint, '#FFFFFF', `${tint}22`]} />
        </Points>
      )}
    </Group>
  );
});

function finish({ bounds, settings, tint, flow }: MaterialProps) {
  const { x, y, width: w, height: h } = bounds;
  const start = { x, y };
  const end = { x: x + w, y };
  if (settings.gradient === 'solid') return null;
  if (settings.gradient === 'duet') {
    const other = tint === handPalette[settings.left] ? settings.right : settings.left;
    return <LinearGradient start={start} end={{ x: x + w, y: y + Math.min(h, 92) }} mode="mirror" transform={flow}
      colors={[handPalette[other], tint, tint, '#E5EDFF', tint]} positions={[0, 0.34, 0.74, 0.86, 1]} />;
  }
  switch (settings.style) {
    case 'stardust':
      return <LinearGradient start={start} end={end}
        colors={[tint, '#F0FFFF', tint, tint, tint, '#C0FBFF']}
        positions={[0, 0.09, 0.23, 0.68, 0.9, 1]} />;
    case 'golden':
      return <LinearGradient start={start} end={end}
        colors={['#FFF5CB', tint, '#482211', '#180E15', '#35170F', tint, '#FFEFBA']}
        positions={[0, 0.075, 0.16, 0.46, 0.84, 0.93, 1]} />;
    case 'crystal':
      return <LinearGradient start={start} end={{ x: x + w, y: y + Math.min(64, h) }}
        colors={[tint, '#E9F9FF', tint, '#C6E8FF', tint]} positions={[0, 0.17, 0.54, 0.81, 1]}
        mode="mirror" transform={flow} />;
    case 'aurora':
      return <LinearGradient start={start} end={{ x: x + w * 0.65, y: y + Math.min(h, 46) }}
        colors={[tint, '#A4E9FF', tint, '#BC9EFF', tint]} mode="mirror" transform={flow} />;
    case 'fluid':
      return <LinearGradient start={start} end={{ x: x - w * 0.44, y: y + Math.min(h, 36) }}
        colors={['#68F2EC', tint, '#A0B9FF', '#A5FCFF', tint]} mode="mirror" transform={flow} />;
    case 'plasma':
      return <LinearGradient start={start} end={end}
        colors={[tint, '#F3FFFF', '#252458', '#10112D', '#281B56', '#F1FAFF', tint]}
        positions={[0, 0.055, 0.15, 0.5, 0.85, 0.945, 1]} />;
    case 'classic':
      return null;
  }
}

function facets({ bounds, settings, tint, flow, film }: MaterialProps) {
  const { x, y, width: w, height: h, r } = bounds;
  const inset = Math.min(1.6, w * 0.085, h * 0.09);
  const left = x + inset;
  const right = x + w - inset;
  const top = y + inset;
  const bottom = y + h - inset;
  const bevel = Math.min(w * 0.58, h * 0.28);
  const streak = (colors: string[]) => (
    <LinearGradient start={{ x, y }} end={{ x: x + w * 0.54, y: y + Math.min(25, h) }}
      mode="mirror" colors={colors} transform={flow} />
  );
  switch (settings.style) {
    case 'golden':
      return <Path path={`M${left} ${y + r}L${x + r} ${top}H${x + w - r}L${right} ${y + r}V${bottom - r}
        L${x + w - r} ${bottom}H${x + r}L${left} ${y + h - r}Z`}
        style="stroke" strokeWidth={inset * 1.4}>{streak([tint, '#FFFBDE', '#FFA439', tint])}</Path>;
    case 'crystal':
      return (
        <Group>
          <Path path={`M${x + r} ${top}H${x + w - r}L${right} ${y + r}L${left} ${y + bevel}Z
            M${x + w - r} ${bottom}H${x + r}L${left} ${y + h - r}L${right} ${y + h - bevel}Z`}
            color="#FFFFFF" opacity={0.6} />
          <Path path={`M${left} ${y + bevel}L${x + w - r} ${top}L${right} ${y + h - bevel}L${x + r} ${bottom}Z`}
            color={tint} opacity={0.7} style="stroke" strokeWidth={inset} />
        </Group>
      );
    case 'aurora':
      return <Path path={`M${left} ${y + r}C${right} ${y + h * 0.3} ${left} ${y + h * 0.7} ${right} ${y + h - r}`}
        opacity={0.75} style="stroke" strokeWidth={inset * 2}>
        {streak(['#E2EEFF00', '#FFFFFF', '#E9DDFF11', '#B9EAFF'])}
      </Path>;
    case 'fluid':
      return (
        <Group clip={tileContour(bounds)}>
          {film && <Path path={tileContour(bounds)}><Shader source={film.source} uniforms={film.uniforms} /></Path>}
          <Path path={`M${left} ${top}Q${right + w * 0.5} ${y + h * 0.3} ${x + w / 2} ${y + h * 0.5}
            T${right} ${bottom}M${right} ${top}Q${left} ${y + h * 0.4} ${right} ${bottom}`}
            style="stroke" strokeWidth={inset * 1.7}>{streak(['#53FFFF00', '#FFFFFFD0', '#83FBFD00', '#DDFBFF'])}</Path>
        </Group>
      );
    case 'plasma':
      return <Path path={`M${left} ${y + r}l${inset} ${h * 0.16}l${-inset} ${h * 0.09}V${y + h - r}
        M${right} ${y + h - r}l${-inset} ${-h * 0.18}l${inset} ${-h * 0.12}V${y + r}
        M${x + r} ${top}L${x + w * 0.48} ${top + inset}L${x + w - r} ${top}`}
        style="stroke" strokeWidth={inset * 1.45} strokeJoin="round">
        {streak([tint, '#F3F4FF', '#634FFF', '#FFFFFC', tint])}
      </Path>;
    case 'stardust':
      return <Points strokeCap="round" strokeWidth={Math.min(1.75, inset * 1.5)}
        points={Array.from({ length: 16 }, (_, i) => ({
          x: x + w * (0.12 + ((i + 2) * 0.75487 % 1) * 0.76),
          y: y + h * (0.07 + (i * 0.56984 % 1) * 0.86),
        }))}>{streak(['#FFFFFF00', '#FFFFFF', '#FFFFFF11'])}</Points>;
    case 'classic':
      return null;
  }
}

export const NoteMaterial = memo(function NoteMaterial(props: MaterialProps) {
  const { bounds, settings, tint, active, past } = props;
  const { x, y, width: w, height: h, r, cut } = bounds;
  const detailed = settings.quality !== 'low' && settings.style !== 'classic';
  const inset = Math.min(0.75, w * 0.05, h * 0.06);
  return (
    <Group clip={cut ? tileContour(bounds) : undefined}>
      <RoundedRect x={x} y={y} width={w} height={h} r={cut ? 0 : r} color={tint}>
        {finish(props)}
      </RoundedRect>
      {detailed && !past && settings.texture && h >= 7 && w >= 5 && facets(props)}
      {settings.outline && !past && (
        <Path path={tileContour(bounds, inset)} style="stroke" strokeWidth={inset * 1.75} opacity={active ? 0.94 : 0.72}>
          <LinearGradient start={{ x, y }} end={{ x: x + w, y: y + Math.min(40, h) }} mode="mirror"
            colors={['#FFFFFF', `${tint}A6`, '#EDF7FF', tint]} />
        </Path>
      )}
    </Group>
  );
});
