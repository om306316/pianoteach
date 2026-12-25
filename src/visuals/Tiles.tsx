import { Canvas, Group, LinearGradient, Path, Rect, RoundedRect } from '@shopify/react-native-skia';
import { memo } from 'react';
import { StyleSheet } from 'react-native';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '../design';
import type { PianoGeometry } from './piano';
import { between, type Timeline } from './timeline';

interface TilesProps {
  geometry: PianoGeometry;
  timeline: Timeline;
  height: number;
  startBeat: number;
  playhead: SharedValue<number>;
}

export const Tiles = memo(function Tiles({
  geometry, timeline, height, startBeat, playhead,
}: TilesProps) {
  const { colors, motion, name } = useTheme();
  const depth = motion === 'full' && name === 'midnight';
  const { width } = geometry;
  const span = Math.max(2, Math.min(8, Math.round(height / 50)));
  const endBeat = startBeat + span + 2;
  const pixels = height / span;
  const strike = height - 2;
  const y = (beat: number) => strike - (beat - startBeat) * pixels;
  const shift = useDerivedValue(() => [{ translateY: (playhead.get() - startBeat) * pixels }]);
  return (
    <Canvas pointerEvents="none" colorSpace="srgb" style={StyleSheet.absoluteFill}>
      <Rect x={0} y={0} width={width} height={height} color={colors.bg}>
        {depth && (
          <LinearGradient start={{ x: 0, y: 0 }} end={{ x: 0, y: height }} colors={[colors.bg, colors.surface]} />
        )}
      </Rect>
      {geometry.whites.map(key => (
        <Rect
          key={key.pitch} x={key.x} y={0} width={1} height={height}
          color={colors.divider} opacity={key.pitch % 12 === 0 ? 0.85 : 0.24}
        />
      ))}
      <Group transform={shift}>
        {Array.from({ length: span + 2 }, (_, i) => (
          <Rect key={i} x={0} y={y(startBeat + i)} width={width} height={1} color={colors.divider} opacity={0.5} />
        ))}
        {between(timeline.measures, startBeat, endBeat).map(measure => (
          <Rect key={`m${measure.measure}`} x={0} y={y(measure.startBeat)} width={width} height={1.5} color={colors.outline} />
        ))}
        {timeline.sounding(startBeat, endBeat).map(note => {
          const key = geometry.byPitch.get(note.midiNote);
          if (!key) return null;
          const w = key.tileWidth;
          const x = key.center - w / 2;
          const bottom = y(note.startBeat);
          const top = Math.max(-2 * height, y(note.startBeat + note.durationBeats));
          const h = Math.max(0.5, bottom - top);
          const r = Math.min(w * 0.32, h / 2, 5);
          const color = note.hand === 'left' ? colors.violet : note.hand === 'right' ? colors.teal : colors.secondary;
          const side = note.hand === 'left' ? x : x + w;
          const notch = Math.min(5, w * 0.38, h * 0.25);
          return (
            <Group key={note.id}>
              <RoundedRect x={x} y={top} width={w} height={h} r={r} color={color}>
                {depth && (
                  <LinearGradient
                    start={{ x, y: top }} end={{ x, y: top + h }}
                    colors={[`${color}8C`, color, color]}
                  />
                )}
              </RoundedRect>
              {depth && h >= 4 && <Rect x={x + r / 2} y={top + h - 2} width={w - r} height={1} color="#FFFFFFB0" />}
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
        <Rect x={0} y={strike - 18} width={width} height={18}>
          <LinearGradient
            start={{ x: 0, y: strike - 18 }} end={{ x: 0, y: strike }}
            colors={['#55E6C100', '#55E6C13D']}
          />
        </Rect>
      )}
      <Rect x={0} y={strike} width={width} height={2} color={colors.teal} />
    </Canvas>
  );
});
