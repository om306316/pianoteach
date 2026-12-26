import { Canvas, Group, LinearGradient, matchFont, Path, RadialGradient, Rect, RoundedRect, select, Text, type SkFont } from '@shopify/react-native-skia';
import { memo, useMemo, type PropsWithChildren } from 'react';
import { StyleSheet } from 'react-native';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import type { LessonEvent } from '../contracts';
import { noteName } from '../contracts/music';
import { useTheme } from '../design';
import { ConcertBackground } from './ConcertBackground';
import { Impacts } from './Impacts';
import { NoteMaterial, NoteWake, pressure, usePitchLights } from './Materials';
import type { PianoGeometry, PianoKey } from './piano';
import { concertInk, runwayScale, runwayStride, tileBounds, type ConcertScene } from './scene';
import { between, type Timeline } from './timeline';
import { handColor, type Strike } from './useStrike';

interface TilesProps {
  geometry: PianoGeometry;
  timeline: Timeline;
  height: number;
  windowBeat: number;
  fixedBeat?: number;
  playhead: SharedValue<number>;
  current: LessonEvent | null;
  waiting: boolean;
  matched: readonly number[];
  sustain?: SharedValue<number>;
  strike?: Strike;
  scene?: ConcertScene;
}

// Key this inside Canvas: an outgoing Skia recording can still read its mapper
// while React prepares the next window. Never rebase that mapper under old tiles.
function NoteTrack({ children, windowBeat, playhead, pixels, moving }: PropsWithChildren<
  Pick<TilesProps, 'windowBeat' | 'playhead'> & { pixels: number; moving: boolean }
>) {
  const shift = useDerivedValue(() => [{ translateY: (playhead.get() - windowBeat) * pixels }]);
  return <Group transform={moving ? shift : undefined}>{children}</Group>;
}

const TileLabel = memo(function TileLabel({ pianoKey, bottom, height, font, color }: {
  pianoKey: PianoKey; bottom: number; height: number; font: SkFont; color: string;
}) {
  const { center, tileWidth, pitch } = pianoKey;
  const name = noteName(pitch);
  const width = tileWidth - Math.min(5.5, tileWidth * 0.32);
  // Stack the octave on narrow lanes, but keep short notes on a single line.
  const split = pianoKey.black ? 2 : 1;
  const rows = height >= 23 && width < name.length * 5.75 ? [name.slice(0, split), name.slice(split)] : [name];
  const gap = rows.length > 1 ? 2 : 0;
  const rowHeight = Math.min(12, (height - Math.min(7, height * 0.38) - gap) / rows.length);
  const middle = bottom - Math.min(height / 2, 25);
  return rows.map((text, i) => {
    const bounds = font.measureText(text);
    const scaleY = Math.min(1, rowHeight / bounds.height, 1.8 * width / bounds.width);
    const scaleX = Math.min(scaleY, width / bounds.width);
    const translateY = middle + (i - (rows.length - 1) / 2) * (rowHeight + gap);
    return (
      <Text key={i} font={font} text={text} color={color}
        x={-bounds.x - bounds.width / 2} y={-bounds.y - bounds.height / 2}
        transform={[{ translateX: center }, { translateY }, { scaleX }, { scaleY }]} />
    );
  });
});

export const Tiles = memo(function Tiles({
  geometry, timeline, height, windowBeat, fixedBeat, playhead, current, waiting, matched, sustain, strike, scene,
}: TilesProps) {
  const { colors, motion, name } = useTheme();
  const depth = motion === 'full' && name === 'midnight';
  const settings = scene?.settings;
  const low = settings?.quality === 'low';
  const rail = settings ? concertInk(settings) : colors.teal;
  const font = useMemo(() => matchFont({ fontFamily: 'sans-serif', fontWeight: 'bold', fontSize: 16 }), []);
  const { width } = geometry;
  const { span, pixels, line } = runwayScale(height);
  // A stopped recording includes the exact gate position without waiting for a mapper update.
  const startBeat = fixedBeat ?? windowBeat;
  const rows = span + runwayStride + 1;
  const endBeat = startBeat + rows;
  const y = (beat: number) => line - (beat - startBeat) * pixels;
  const projected = useMemo(() => timeline.sounding(startBeat, endBeat).flatMap(note => {
    const key = geometry.byPitch.get(note.midiNote);
    return key ? [{ note, key, bounds: tileBounds(note, key, height, startBeat) }] : [];
  }), [timeline, geometry, height, startBeat, endBeat]);
  const focus = useMemo(() => new Set(current?.notes.map(note => note.id)), [current]);
  const consumed = scene?.consumed;
  const visible = useMemo(() => projected.flatMap(({ note, key, bounds }) => {
    if (consumed?.has(note.id)) return [];
    const color = settings ? concertInk(settings, note.hand) : handColor(colors, note.hand);
    const active = focus.has(note.id);
    const past = !!current && note.startBeat < current.startBeat;
    return [{ note, key, bounds, color, active, past }];
  }), [projected, consumed, settings, colors, focus, current]);
  const lanes = current?.notes.flatMap(note => {
    const key = geometry.byPitch.get(note.midiNote);
    if (!key || scene?.consumed.has(note.id)) return [];
    const hand = timeline.byId.get(note.id)?.hand;
    const ink = settings ? concertInk(settings, hand) : handColor(colors, hand);
    const tint = matched.includes(note.midiNote) ? colors.blue : waiting ? colors.amber : ink;
    return [{ ...key, tint, ink }];
  });
  const { voices, levels } = usePitchLights(scene);
  const playingInk = (pitch: number) => {
    const attack = scene?.attacks.get(pitch);
    if (settings && attack) return concertInk(settings, attack.hand);
    return lanes?.find(key => key.pitch === pitch)?.ink ?? (settings ? concertInk(settings) : colors.teal);
  };
  const lights = voices.flatMap(({ pitch, force }) => {
    const key = geometry.byPitch.get(pitch);
    if (!key || (strike?.error && (strike.error.pitch === undefined || strike.error.pitch === pitch))) return [];
    const { center, tileWidth } = key;
    const radius = Math.min(62, tileWidth * (1.2 + force * 1.3));
    return [{ pitch, center, tileWidth, radius, tint: playingInk(pitch), opacity: select(levels, String(pitch)) }];
  });
  const clock = !low && settings?.style === 'aurora' && settings.intensity ? scene?.sceneMs : undefined;
  const amplitude = (settings?.intensity ?? 0) * 0.22;
  const flow = useDerivedValue(() => [{ translateY: clock ? Math.sin(clock.get() / 940) * amplitude : 0 }]);
  const energy = scene?.hold;
  const holdScale = useDerivedValue(() => [{ scaleY: 0.45 + 0.55 * (energy?.get() ?? 0) }]);
  const fill = useDerivedValue(() => [{ scaleY: sustain?.get() ?? 0 }]);
  const fade = strike?.fade;
  const glow = useDerivedValue(() => fade?.get() ?? 0);
  const rise = useDerivedValue(() => [{ translateY: -12 * (1 - glow.get()) }]);
  const shakeWidth = Math.min(1.5, geometry.whiteWidth * 0.025);
  const shake = useDerivedValue(() => {
    const strength = glow.get();
    return [{ translateX: shakeWidth * strength * Math.sin(strength * Math.PI * 4) }];
  });
  const accepted = !scene && motion === 'full' ? strike?.accepted : undefined;
  const errorKey = scene && strike?.error?.pitch !== undefined ? geometry.byPitch.get(strike.error.pitch) : undefined;
  const darkCore = settings?.style === 'golden' || settings?.style === 'plasma';
  return (
    <Canvas opaque pointerEvents="none" colorSpace="srgb" style={StyleSheet.absoluteFill}>
      {scene ? <ConcertBackground width={width} height={height} playhead={playhead} scene={scene} /> : (
        <Rect x={0} y={0} width={width} height={height} color={colors.bg}>
          {depth && (
            <LinearGradient
              start={{ x: 0, y: 0 }} end={{ x: 0, y: height }}
              colors={[colors.backdrop, colors.surface, colors.bg]}
            />
          )}
        </Rect>
      )}
      {!scene && depth && (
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
          color={tint} opacity={depth && !low ? 1 : 0.09}>
          {depth && !low && (
            <LinearGradient start={{ x: center, y: 0 }} end={{ x: center, y: height }}
              colors={[`${tint}00`, `${tint}13`, `${tint}55`]} />
          )}
        </Rect>
      ))}
      {scene && scene.settings.trail > 0 && scene.held.map(pitch => {
        const key = geometry.byPitch.get(pitch);
        if (!key || strike?.error?.pitch === pitch) return null;
        const velocity = strike?.attack?.pitch === pitch ? strike.attack.velocity : scene.attacks.get(pitch)?.velocity;
        const tint = playingInk(pitch);
        const length = Math.min(height * 0.3, 86) * (0.5 + pressure(velocity) * 0.5) * scene.settings.trail / 100;
        // A strict hold still has an opaque tile over its center.
        const w = key.tileWidth * (sustain && matched.includes(pitch) ? 1.4 : 0.44);
        return (
          <Group key={pitch} origin={{ x: key.center, y: line }} transform={holdScale}>
            <Rect x={key.center - w / 2} y={line - length} width={w} height={length}>
              <LinearGradient start={{ x: key.center, y: line - length }} end={{ x: key.center, y: line }}
                colors={[`${tint}00`, `${tint}80`, tint]} />
            </Rect>
          </Group>
        );
      })}
      {!low && lights.map(({ pitch, center, radius, tint, opacity }) => (
        <Rect key={pitch} x={center - radius} y={line - radius} width={radius * 2} height={radius} opacity={opacity}>
          <RadialGradient c={{ x: center, y: line }} r={radius}
            colors={['#FFFFFF', `${tint}AC`, `${tint}00`]} positions={[0, 0.25, 1]} />
        </Rect>
      ))}
      <NoteTrack key={`${windowBeat}:${pixels}`} windowBeat={windowBeat} playhead={playhead}
        pixels={pixels} moving={fixedBeat === undefined}>
        {Array.from({ length: rows }, (_, i) => (
          <Rect key={i} x={0} y={y(Math.ceil(startBeat) + i)} width={width} height={1} color={colors.divider} opacity={0.5} />
        ))}
        {between(timeline.measures, startBeat, endBeat).map(measure => (
          <Rect key={`m${measure.measure}`} x={0} y={y(measure.startBeat)} width={width} height={1.5} color={colors.outline} />
        ))}
        {settings && visible.map(({ note, key, bounds, active, color, past }, i) => {
          const next = visible[i + 1];
          const linked = next?.note.startBeat === note.startBeat;
          const row = linked ? y(note.startBeat) - Math.min(4, bounds.height / 2, next.bounds.height / 2) : 0;
          return (
            <Group key={note.id}>
              {linked && (
                <Rect x={key.center} y={row} width={next.key.center - key.center} height={1.25} opacity={active ? 0.84 : 0.42}>
                  <LinearGradient start={{ x: key.center, y: row }} end={{ x: next.key.center, y: row }}
                    colors={[color, next.color]} />
                </Rect>
              )}
              {!past && <NoteWake bounds={bounds} settings={settings} tint={color} active={active} />}
            </Group>
          );
        })}
        {visible.map(({ note, key, bounds, color, active, past }) => {
          const { x, y: top, width: w, height: h, r } = bounds;
          const bottom = top + h;
          const partial = active && matched.includes(note.midiNote);
          const hit = accepted?.notes.some(n => n.id === note.id);
          const highlight = partial ? colors.blue : waiting ? colors.amber : colors.text;
          const trail = Math.min(22, h * 0.45);
          const edge = Math.min(1.5, w * 0.09, h * 0.09);
          return (
            <Group key={note.id}>
              {!settings && active && depth && (
                <Rect x={x + edge} y={top - trail} width={w - edge * 2} height={trail}>
                  <LinearGradient start={{ x, y: top - trail }} end={{ x, y: top }}
                    colors={[`${color}00`, `${color}60`]} />
                </Rect>
              )}
              {!settings && depth && h >= 4 && (
                <Path
                  path={`M${x} ${top + r}v${h - r}h${w}v${r - h}`}
                  color={colors.bg} opacity={0.6} style="stroke" strokeWidth={edge * 3} strokeJoin="round"
                />
              )}
              {settings ? (
                <NoteMaterial bounds={bounds} settings={settings} tint={color} active={active} past={past} flow={flow} />
              ) : (
                <RoundedRect {...bounds} color={color} opacity={active ? 1 : past ? 0.37 : 0.86}>
                  {depth && (
                    <LinearGradient start={{ x, y: top }} end={{ x, y: bottom }}
                      colors={[`${color}C0`, color, color, `${color}CE`]} positions={[0, 0.24, 0.86, 1]} />
                  )}
                </RoundedRect>
              )}
              {!settings && depth && h >= 4 && (
                <Path path={`M${x + edge} ${top + r}v${h - r - edge * 2}h${w - edge * 2}`}
                  color={colors.text} opacity={active ? 0.72 : 0.35} style="stroke" strokeWidth={edge} />
              )}
              {partial && sustain && (
                <Group origin={{ x: key.center, y: bottom }} transform={fill}>
                  {settings ? (
                    <Rect x={x} y={top} width={w} height={h}>
                      <LinearGradient start={{ x, y: top }} end={{ x: x + w, y: top }}
                        colors={[colors.blue, `${colors.blue}00`, `${colors.blue}00`, colors.blue]}
                        positions={[0, 0.23, 0.77, 1]} />
                    </Rect>
                  ) : <Rect x={x + w * 0.25} y={top} width={w * 0.5} height={h} color={colors.blue} />}
                </Group>
              )}
              {active && (
                <Group transform={strike?.error && motion === 'full' ? shake : undefined}>
                  <Path
                    path={`M${x + edge} ${top + edge}h${w - 2 * edge}v${h - 2 * edge}h${2 * edge - w}Z`}
                    color={highlight} style="stroke" strokeJoin="round" strokeWidth={edge * (darkCore ? 0.7 : 1.3)}
                  />
                  {partial && <Rect x={x + edge} y={top + edge} width={w - 2 * edge} height={2 * edge} color={colors.blue} />}
                </Group>
              )}
              {hit && (
                <Rect x={x + edge} y={top} width={w - edge * 2} height={h} color={colors.tealSoft} opacity={glow} />
              )}
              <TileLabel pianoKey={key} bottom={bottom} height={h} font={font} color={past || darkCore ? colors.text : colors.bg} />
            </Group>
          );
        })}
      </NoteTrack>
      {depth && (!settings || (settings.lighting && !low)) && (
        <Rect x={0} y={line - 22} width={width} height={22} opacity={settings ? settings.glow * settings.intensity / 10000 : 1}>
          <LinearGradient
            start={{ x: 0, y: line - 22 }} end={{ x: 0, y: line }}
            colors={[`${rail}00`, `${rail}38`]}
          />
        </Rect>
      )}
      <Rect x={0} y={line} width={width} height={2} color={rail} />
      {lanes?.map(({ pitch, center, tileWidth, tint }) => (
        <Path key={pitch}
          path={`M${center - tileWidth / 2} ${line - 5}v5h${tileWidth}v-5`}
          color={tint} style="stroke" strokeWidth={waiting ? 3 : 2} strokeCap="round" />
      ))}
      {lights.map(({ pitch, center, tileWidth, tint, opacity }) => (
        <Group key={pitch} opacity={opacity}>
          <Rect x={center - tileWidth} y={line - 2} width={tileWidth * 2} height={4}>
            <LinearGradient start={{ x: center - tileWidth, y: line }} end={{ x: center + tileWidth, y: line }}
              colors={[`${tint}00`, tint, '#FFFFFF', tint, `${tint}00`]} />
          </Rect>
        </Group>
      ))}
      {errorKey && (
        <Group opacity={fade}>
          <Rect x={errorKey.center - errorKey.tileWidth / 2} y={line - 3}
            width={errorKey.tileWidth} height={5} color={colors.coral} opacity={0.68} />
        </Group>
      )}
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
      {scene && <Impacts width={width} height={height} scene={scene} />}
    </Canvas>
  );
}, (a, b) => (
  a.geometry === b.geometry && a.timeline === b.timeline && a.height === b.height &&
  a.windowBeat === b.windowBeat && a.fixedBeat === b.fixedBeat && a.playhead === b.playhead && a.current === b.current &&
  a.waiting === b.waiting && a.sustain === b.sustain && a.strike === b.strike &&
  a.scene === b.scene && a.matched.join() === b.matched.join()
));
