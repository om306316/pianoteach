import { Canvas, Group, LinearGradient, Path, Rect, RoundedRect } from '@shopify/react-native-skia';
import { memo, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import type { LessonEvent } from '../contracts';
import { useTheme } from '../design';
import type { PianoGeometry } from './piano';
import { between, type Timeline } from './timeline';
import { handColor, type Strike } from './useStrike';

interface TilesProps {
  geometry: PianoGeometry;
  timeline: Timeline;
  height: number;
  startBeat: number;
  playhead: SharedValue<number>;
  current: LessonEvent | null;
  waiting: boolean;
  matched: readonly number[];
  sustain?: SharedValue<number>;
  strike?: Strike;
}

export const Tiles = memo(function Tiles({
  geometry, timeline, height, startBeat, playhead, current, waiting, matched, sustain, strike,
}: TilesProps) {
  const { colors, motion, name } = useTheme();
  const depth = motion === 'full' && name === 'midnight';
  const { width } = geometry;
  const span = Math.max(2, Math.min(8, Math.round(height / 50)));
  const endBeat = startBeat + span + 2;
  const pixels = height / span;
  const line = height - 2;
  const y = (beat: number) => line - (beat - startBeat) * pixels;
  const visible = useMemo(() => timeline.sounding(startBeat, endBeat), [timeline, startBeat, endBeat]);
  const focus = useMemo(() => new Set(current?.notes.map(note => note.id)), [current]);
  const lanes = current?.notes.flatMap(note => {
    const key = geometry.byPitch.get(note.midiNote);
    if (!key) return [];
    const hand = timeline.byId.get(note.id)?.hand;
    const tint = matched.includes(note.midiNote) ? colors.blue : waiting ? colors.amber : handColor(colors, hand);
    return [{ ...key, tint }];
  });
  const shift = useDerivedValue(() => [{ translateY: (playhead.get() - startBeat) * pixels }]);
  const fill = useDerivedValue(() => [{ scaleY: sustain?.get() ?? 0 }]);
  const fade = strike?.fade;
  const glow = useDerivedValue(() => fade?.get() ?? 0);
  const rise = useDerivedValue(() => [{ translateY: -12 * (1 - glow.get()) }]);
  const shakeWidth = Math.min(1.5, geometry.whiteWidth * 0.025);
  const shake = useDerivedValue(() => {
    const strength = glow.get();
    return [{ translateX: shakeWidth * strength * Math.sin(strength * Math.PI * 4) }];
  });
  const accepted = motion === 'full' ? strike?.accepted : undefined;
  return (
    <Canvas pointerEvents="none" colorSpace="srgb" style={StyleSheet.absoluteFill}>
      <Rect x={0} y={0} width={width} height={height} color={colors.bg}>
        {depth && (
          <LinearGradient
            start={{ x: 0, y: 0 }} end={{ x: 0, y: height }}
            colors={[colors.backdrop, colors.surface, colors.bg]}
          />
        )}
      </Rect>
      {depth && (
        <Group>
          {/* Only the outer floor recedes. Pitch rails and note centers remain vertical. */}
          {[0.08, 0.18, 0.28].map(inset => (
            <Path
              key={inset}
              path={`M0 0H${width * inset}L0 ${height}Z M${width} 0H${width * (1 - inset)}L${width} ${height}Z`}
              color={colors.blue} opacity={0.035}
            />
          ))}
        </Group>
      )}
      {geometry.whites.map(key => (
        <Rect
          key={key.pitch} x={key.x} y={0} width={1} height={height}
          color={colors.divider} opacity={key.pitch % 12 === 0 ? 0.85 : 0.24}
        />
      ))}
      {lanes?.map(({ pitch, center, tileWidth, tint }) => (
        <Rect key={pitch} x={center - tileWidth / 2} y={0} width={tileWidth} height={height}
          color={tint} opacity={depth ? 1 : 0.09}>
          {depth && (
            <LinearGradient start={{ x: center, y: 0 }} end={{ x: center, y: height }}
              colors={[`${tint}00`, `${tint}13`, `${tint}55`]} />
          )}
        </Rect>
      ))}
      <Group transform={shift}>
        {Array.from({ length: span + 2 }, (_, i) => (
          <Rect key={i} x={0} y={y(startBeat + i)} width={width} height={1} color={colors.divider} opacity={0.5} />
        ))}
        {between(timeline.measures, startBeat, endBeat).map(measure => (
          <Rect key={`m${measure.measure}`} x={0} y={y(measure.startBeat)} width={width} height={1.5} color={colors.outline} />
        ))}
        {visible.map(note => {
          const key = geometry.byPitch.get(note.midiNote);
          if (!key) return null;
          const w = key.tileWidth;
          const x = key.center - w / 2;
          const bottom = y(note.startBeat);
          const top = Math.max(-2 * height, y(note.startBeat + note.durationBeats));
          const h = Math.max(0.5, bottom - top);
          const r = Math.min(w * 0.32, h / 2, 5);
          const color = handColor(colors, note.hand);
          const active = focus.has(note.id);
          const partial = active && matched.includes(note.midiNote);
          const hit = accepted?.notes.some(n => n.id === note.id);
          const highlight = partial ? colors.blue : waiting ? colors.amber : colors.text;
          const trail = Math.min(22, h * 0.45);
          const edge = Math.min(1.5, w * 0.12, h * 0.18);
          const side = note.hand === 'left' ? x : x + w;
          const notch = Math.min(5, w * 0.38, h * 0.25);
          return (
            <Group key={note.id}>
              {active && depth && (
                <Rect x={x + edge} y={top - trail} width={w - edge * 2} height={trail}>
                  <LinearGradient start={{ x, y: top - trail }} end={{ x, y: top }}
                    colors={[`${color}00`, `${color}60`]} />
                </Rect>
              )}
              {depth && h >= 4 && (
                <Path
                  path={`M${x} ${top + r}v${h - r}h${w}v${r - h}`}
                  color={colors.bg} opacity={0.6} style="stroke" strokeWidth={edge * 3} strokeJoin="round"
                />
              )}
              <RoundedRect x={x} y={top} width={w} height={h} r={r} color={color}
                opacity={active ? 1 : current && note.startBeat < current.startBeat ? 0.37 : 0.64}>
                {depth && (
                  <LinearGradient
                    start={{ x, y: top }} end={{ x, y: top + h }}
                    colors={[`${color}85`, color, color, `${color}A8`]} positions={[0, 0.44, 0.92, 1]}
                  />
                )}
              </RoundedRect>
              {depth && h >= 4 && (
                <Path path={`M${x + edge} ${top + r}v${h - r - edge * 2}h${w - edge * 2}`}
                  color={colors.text} opacity={active ? 0.72 : 0.35} style="stroke" strokeWidth={edge} />
              )}
              {partial && sustain && (
                <Group origin={{ x: key.center, y: bottom }} transform={fill}>
                  <Rect x={x + w * 0.25} y={top} width={w * 0.5} height={h} color={colors.blue} />
                </Group>
              )}
              {active && (
                <Group transform={strike?.error && motion === 'full' ? shake : undefined}>
                  <Path
                    path={`M${x + edge} ${top + edge}h${w - 2 * edge}v${h - 2 * edge}h${2 * edge - w}Z`}
                    color={highlight} style="stroke" strokeJoin="round" strokeWidth={edge * 1.3}
                  />
                  {partial && (
                    <Path path={`M${key.center} ${bottom - h * 0.25}v${-h * 0.5}`}
                      color={colors.bg} style="stroke" strokeWidth={edge * 2} strokeCap="round" />
                  )}
                </Group>
              )}
              {hit && (
                <Rect x={x + edge} y={top} width={w - edge * 2} height={h} color={colors.tealSoft} opacity={glow} />
              )}
              {note.hand && (
                <Path
                  path={`M${side} ${top + h - 3 * notch}l${note.hand === 'left' ? notch : -notch} ${notch}L${side} ${top + h - notch}Z`}
                  color={colors.bg}
                />
              )}
            </Group>
          );
        })}
      </Group>
      {depth && (
        <Rect x={0} y={line - 22} width={width} height={22}>
          <LinearGradient
            start={{ x: 0, y: line - 22 }} end={{ x: 0, y: line }}
            colors={[`${colors.teal}00`, `${colors.teal}38`]}
          />
        </Rect>
      )}
      <Rect x={0} y={line} width={width} height={2} color={colors.teal} />
      {lanes?.map(({ pitch, center, tileWidth, tint }) => (
        <Path key={pitch}
          path={`M${center - tileWidth / 2} ${line - 5}v5h${tileWidth}v-5`}
          color={tint} style="stroke" strokeWidth={waiting ? 3 : 2} strokeCap="round" />
      ))}
      {accepted && (
        <Group opacity={glow}>
          {accepted.notes.map(note => {
            const key = geometry.byPitch.get(note.midiNote);
            if (!key) return null;
            const { center, tileWidth } = key;
            const radius = Math.min(10, tileWidth * 0.48);
            return (
              <Group key={note.id}>
                <Rect x={center - tileWidth / 2} y={line - 8} width={tileWidth} height={9} color={colors.tealSoft} />
                <Group transform={rise}>
                  <Path
                    path={`M${center} ${line - 12}v-6 M${center - radius / 2} ${line - 9}l${-radius / 2} -4 M${center + radius / 2} ${line - 9}l${radius / 2} -4`}
                    color={colors.tealSoft} strokeCap="round" strokeWidth={2} style="stroke"
                  />
                </Group>
              </Group>
            );
          })}
        </Group>
      )}
    </Canvas>
  );
}, (a, b) => (
  a.geometry === b.geometry && a.timeline === b.timeline && a.height === b.height &&
  a.startBeat === b.startBeat && a.playhead === b.playhead && a.current === b.current &&
  a.waiting === b.waiting && a.sustain === b.sustain && a.strike === b.strike && a.matched.join() === b.matched.join()
));
