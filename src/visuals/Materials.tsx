import { Group, LinearGradient, Path, Rect, RoundedRect } from '@shopify/react-native-skia';
import { memo, useMemo } from 'react';
import { useDerivedValue, type DerivedValue } from 'react-native-reanimated';
import type { VisualizerPreferences } from '../contracts';
import type { ConcertScene, TileBounds } from './scene';

export function pressure(velocity?: number) {
  return velocity === undefined ? 0.65 : Math.max(0, Math.min(1, velocity / 127));
}

const dark: Record<string, number> = Object.fromEntries(Array.from({ length: 128 }, (_, i) => [i, 0]));

// One grouped Skia value per canvas. A recorded velocity is not a live light:
// only its own burst can flash, and only a physically held pitch can stay lit.
export function usePitchLights(scene?: ConcertScene) {
  const settings = scene?.settings;
  const brightness = settings?.lighting ? Math.sqrt(settings.glow * settings.intensity) / 100 : 0;
  const attacks = brightness ? scene?.attacks : undefined;
  const held = brightness ? scene?.held : undefined;
  const voices = useMemo(() => {
    if (!attacks || !held) return [];
    const pitches = new Set([...attacks.keys(), ...held]);
    return [...pitches].map(pitch => {
      const attack = attacks.get(pitch);
      return { pitch, seq: attack?.seq, force: pressure(attack?.velocity), down: held.includes(pitch) };
    });
  }, [attacks, held]);
  const clock = attacks?.size ? scene?.sceneMs : undefined;
  const bursts = attacks?.size ? scene?.bursts : undefined;
  const hold = held?.length ? scene?.hold : undefined;
  const decay = settings?.quality === 'low' ? 260 : 460;
  const sustain = useDerivedValue(() => {
    if (!hold) return dark;
    const energy = brightness * (0.24 + hold.get() * 0.52);
    const next = { ...dark };
    for (const voice of voices) {
      if (voice.down) next[voice.pitch] = energy * (0.38 + 0.62 * voice.force);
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
}

interface MaterialProps extends Surface {
  past: boolean;
  flow: DerivedValue<{ translateY: number }[]>;
}

// Paint light behind the whole chord so a neighbouring semitone's label stays clear.
export const NoteWake = memo(function NoteWake({ bounds, settings, tint, active }: Surface) {
  const { x, y, width: w, height: h, r } = bounds;
  const low = settings.quality === 'low';
  const halo = !low && settings.lighting && settings.style !== 'classic' && (active || settings.quality === 'high');
  const shine = settings.glow * settings.intensity / 10000;
  const trail = Math.min(32, w * 1.6, h * 0.62) * settings.trail / 100;
  if ((!active && low) || (!trail && !halo)) return null;
  return (
    <Group>
      {halo && shine > 0 && h > r * 2 && (
        <Rect x={x - w / 2} y={y + r} width={2 * w} height={h - r * 2} opacity={shine * (active ? 0.56 : 0.2)}>
          <LinearGradient start={{ x: x - w / 2, y }} end={{ x: x + 1.5 * w, y }}
            colors={[`${tint}00`, tint, tint, `${tint}00`]} positions={[0, 0.32, 0.68, 1]} />
        </Rect>
      )}
      {trail > 0 && (
        <Rect x={x + r / 2} y={y - trail} width={w - r} height={trail} opacity={active ? 1 : 0.52}>
          <LinearGradient start={{ x, y: y - trail }} end={{ x, y }}
            colors={[`${tint}00`, `${tint}60`]} />
        </Rect>
      )}
    </Group>
  );
});

function finish({ bounds, settings, tint, flow }: MaterialProps) {
  const { x, y, width: w, height: h } = bounds;
  const start = { x, y };
  const end = { x: x + w, y };
  switch (settings.style) {
    case 'stardust':
      return <LinearGradient start={start} end={end}
        colors={[`${tint}A0`, '#E4FFFF', tint, `${tint}DE`, tint, '#C0FBFF']}
        positions={[0, 0.09, 0.23, 0.68, 0.9, 1]} />;
    case 'golden':
      return <LinearGradient start={start} end={end}
        colors={['#FFF5CB', tint, '#482211', '#180E15', '#35170F', tint, '#FFEFBA']}
        positions={[0, 0.075, 0.16, 0.46, 0.84, 0.93, 1]} />;
    case 'crystal':
      return <LinearGradient start={start} end={{ x: x + w, y: y + Math.min(64, h) }}
        colors={[tint, '#E9F9FF', tint, '#C6E8FF', tint]} positions={[0, 0.17, 0.54, 0.81, 1]} mode="mirror" />;
    case 'aurora':
      return <LinearGradient start={start} end={{ x: x + w * 0.65, y: y + Math.min(h, 46) }}
        colors={[tint, '#89FFDF', tint, '#B7A2FF', tint]} mode="mirror"
        transform={settings.quality === 'low' ? undefined : flow} />;
    case 'plasma':
      return <LinearGradient start={start} end={end}
        colors={[tint, '#F3FFFF', '#252458', '#10112D', '#281B56', '#F1FAFF', tint]}
        positions={[0, 0.055, 0.15, 0.5, 0.85, 0.945, 1]} />;
    case 'classic':
      return null;
  }
}

function facets({ bounds, settings, tint }: MaterialProps) {
  const { x, y, width: w, height: h, r } = bounds;
  const inset = Math.min(1.6, w * 0.085, h * 0.09);
  const left = x + inset;
  const right = x + w - inset;
  const top = y + inset;
  const bottom = y + h - inset;
  const bevel = Math.min(w * 0.58, h * 0.28);
  switch (settings.style) {
    case 'stardust':
      return (
        <Group>
          <Path path={`M${left} ${y + r}Q${left} ${top} ${x + r} ${top}H${x + w - r}
            M${left} ${y + r}V${y + h - r} M${x + r} ${bottom}H${x + w - r}`}
            color="#EEFFFF" opacity={0.85} style="stroke" strokeWidth={inset} />
          {h >= 46 && w >= 11 && (
            <Path path={`M${x + w * 0.7} ${top + 2}v7m-3 -3.5h6`}
              color="#FFFFFF" style="stroke" strokeWidth={inset} strokeCap="round" />
          )}
        </Group>
      );
    case 'golden':
      return <Path path={`M${left} ${y + r}Q${left} ${top} ${x + r} ${top}H${x + w - r}Q${right} ${top} ${right} ${y + r}
        M${left} ${y + h - r}Q${left} ${bottom} ${x + r} ${bottom}H${x + w - r}Q${right} ${bottom} ${right} ${y + h - r}`}
        color={tint} style="stroke" strokeWidth={inset * 1.8} />;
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
        color="#FFFFFF" opacity={0.23} style="stroke" strokeWidth={inset * 2} />;
    case 'plasma':
      return <Path path={`M${left} ${y + r}l${inset} ${h * 0.16}l${-inset} ${h * 0.09}V${y + h - r}
        M${right} ${y + h - r}l${-inset} ${-h * 0.18}l${inset} ${-h * 0.12}V${y + r}
        M${x + r} ${top}L${x + w * 0.48} ${top + inset}L${x + w - r} ${top}`}
        color={tint} style="stroke" strokeWidth={inset} strokeJoin="round" />;
    case 'classic':
      return null;
  }
}

export const NoteMaterial = memo(function NoteMaterial(props: MaterialProps) {
  const { bounds, settings, tint, active, past } = props;
  const { width: w, height: h } = bounds;
  const detailed = settings.quality !== 'low' && settings.style !== 'classic';
  return (
    <Group>
      <RoundedRect {...bounds} color={tint} opacity={active ? 1 : past ? 0.37 : 0.93}>
        {finish(props)}
      </RoundedRect>
      {detailed && !past && h >= 7 && w >= 5 && facets(props)}
    </Group>
  );
});
