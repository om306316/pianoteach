import { Canvas, Group, LinearGradient, matchFont, Path, RadialGradient, Rect, RoundedRect, select, Text, type SkFont } from '@shopify/react-native-skia';
import { memo, useMemo, type PropsWithChildren } from 'react';
import { StyleSheet } from 'react-native';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import type { LessonEvent } from '../contracts';
import { noteName } from '../contracts/music';
import { useTheme } from '../design';
import { ConcertBackground } from './ConcertBackground';
import { Impacts } from './Impacts';
import { NoteLight, NoteMaterial, NoteWake, pressure, useFluidFilm, usePitchLights } from './Materials';
import { stageLight } from './lighting';
import type { PianoCamera, PianoGeometry, PianoKey } from './piano';
import { concertInk, contactAt, runwayScale, runwayStride, tileBounds, tileContour, type ConcertScene, type TileBounds } from './scene';
import type { Timeline } from './timeline';
import { handColor, type Strike } from './useStrike';

interface TilesProps {
  geometry: PianoGeometry;
  camera?: PianoCamera;
  timeline: Timeline;
  height: number;
  windowBeat: number;
  fixedBeat?: number;
  playhead: SharedValue<number>;
  positionMs: SharedValue<number>;
  muted?: ReadonlySet<string>;
  learnClock?: SharedValue<number>;
  current: LessonEvent | null;
  waiting: boolean;
  matched: readonly number[];
  sustain?: SharedValue<number>;
  strike?: Strike;
  scene?: ConcertScene;
}

// Key this inside Canvas: an outgoing Skia recording can still read its mapper
// while React prepares the next window. Never rebase that mapper under old tiles.
function NoteTrack({ children, originMs, positionMs, pixelsPerMs }: PropsWithChildren<
  Pick<TilesProps, 'positionMs'> & { originMs: number; pixelsPerMs: number }
>) {
  const shift = useDerivedValue(() => [{ translateY: (positionMs.get() - originMs) * pixelsPerMs }]);
  return <Group transform={shift}>{children}</Group>;
}

// The shared rail clips every note. Only a proven lane gives up the last
// few pixels of material to the irregular, luminous edge in the picture.
function ContactCut({ children, scene, seq, id, bounds }: PropsWithChildren<{
  scene: ConcertScene; seq?: number; id: string; bounds: TileBounds;
}>) {
  const { bursts, positionMs } = scene;
  const clip = useDerivedValue(() => {
    for (const group of bursts.get()) {
      if (seq !== undefined && group.seq !== seq) continue;
      for (const tile of group.tiles) {
        if (tile.id !== id) continue;
        const contact = contactAt(tile, positionMs.get());
        if (contact.touching || contact.progress === 1) return { ...bounds, height: contact.visibleHeight - contact.band };
      }
    }
    return bounds;
  });
  return <Group clip={clip}>{children}</Group>;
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

const sabers = { purple: '#BFA4FF', cyan: '#5FE5FF', gold: '#FFD174', white: '#FAFAFF' };

function ContactRail({ scene, line, width, tint, depth }: {
  scene?: ConcertScene; line: number; width: number; tint: string; depth: boolean;
}) {
  const settings = scene?.settings;
  const color = settings?.strikeLine ?? 'match';
  const gradient = color === 'gradient';
  const lamp = stageLight(settings);
  const ink = color === 'match' || color === 'gradient' ? tint : sabers[color];
  const live = depth && settings?.quality !== 'low';
  const light = settings ? lamp.gain * settings.glow * settings.intensity / 10000 : 0.52;
  const flash = live ? scene?.impact : undefined;
  const hold = live ? scene?.hold : undefined;
  const strength = useDerivedValue(() => light * Math.min(1, 0.42 + 0.5 * (flash?.get() ?? 0) + 0.15 * (hold?.get() ?? 0)));
  return (
    <Group>
      {live && light > 0 && (
        <Rect x={0} y={line - 19} width={width} height={19} opacity={strength}>
          <LinearGradient start={{ x: 0, y: line - 19 }} end={{ x: 0, y: line }}
            colors={[`${lamp.fill}00`, `${lamp.fill}20`, `${ink}72`, ink]} positions={[0, 0.6, 0.93, 1]} />
        </Rect>
      )}
      <Rect x={0} y={line} width={width} height={2} color={ink}>
        {gradient && settings && (
          <LinearGradient start={{ x: 0, y: line }} end={{ x: width, y: line }}
            colors={[lamp.fill, concertInk(settings, 'left'), '#FAFAFF', concertInk(settings, 'right'), lamp.rim]} />
        )}
      </Rect>
      {live && <Rect x={0} y={line} width={width} height={0.8} color="#FFFFFF" opacity={strength} />}
    </Group>
  );
}

export const Tiles = memo(function Tiles({
  geometry, camera, timeline, height, windowBeat, fixedBeat, playhead, positionMs, muted, learnClock, current, waiting, matched, sustain, strike, scene,
}: TilesProps) {
  const { colors, motion, name } = useTheme();
  const depth = motion === 'full' && name === 'midnight';
  const settings = scene?.settings;
  const low = settings?.quality === 'low';
  const rail = settings ? concertInk(settings) : colors.primary;
  const font = useMemo(() => matchFont({ fontFamily: 'sans-serif', fontWeight: 'bold', fontSize: 16 }), []);
  const { width } = geometry;
  const style = settings?.style;
  const { spanMs, pixelsPerMs, line } = runwayScale(height);
  const startBeat = fixedBeat ?? windowBeat;
  const originMs = timeline.time.millisecondsAt(startBeat);
  const endBeat = timeline.time.beatAt(timeline.time.millisecondsAt(startBeat + runwayStride + 1) + spanMs);
  const projected = useMemo(() => timeline.sounding(startBeat, endBeat).flatMap(note => {
    const key = geometry.byPitch.get(note.midiNote);
    return key ? [{ note, key, bounds: tileBounds(note, key, height, originMs, style) }] : [];
  }), [timeline, geometry, height, startBeat, endBeat, originMs, style]);
  const focus = useMemo(() => new Set(current?.notes.map(note => note.id)), [current]);
  const visible = useMemo(() => projected.map(({ note, key, bounds }) => {
    const active = focus.has(note.id);
    const past = !active && !!muted?.has(note.id);
    const color = past ? colors.secondary : settings ? concertInk(settings, note.hand) : handColor(colors, note.hand);
    return { note, key, bounds, color, active, past };
  }), [projected, muted, settings, colors, focus]);
  const lanes = current?.notes.flatMap(note => {
    const key = geometry.byPitch.get(note.midiNote);
    if (!key) return [];
    const hand = timeline.byId.get(note.id)?.hand;
    const ink = settings ? concertInk(settings, hand) : handColor(colors, hand);
    const tint = matched.includes(note.midiNote) ? colors.blue : waiting ? colors.amber : ink;
    return [{ ...key, tint, ink }];
  });
  const { voices, levels } = usePitchLights(scene);
  const playingInk = (pitch: number) => {
    const attack = scene?.attacks.get(pitch);
    if (settings && attack) return concertInk(settings, attack.hand);
    return lanes?.find(key => key.pitch === pitch)?.ink ?? (settings ? concertInk(settings) : colors.primary);
  };
  const lights = voices.flatMap(({ pitch, force }) => {
    const key = geometry.byPitch.get(pitch);
    if (!key || (strike?.error && (strike.error.pitch === undefined || strike.error.pitch === pitch))) return [];
    const { center, tileWidth } = key;
    const radius = Math.min(62, tileWidth * (1.2 + force * 1.3));
    return [{ pitch, center, tileWidth, radius, tint: playingInk(pitch), opacity: select(levels, String(pitch)) }];
  });
  const clock = !low && style !== 'classic' && settings?.texture && settings.intensity ? scene?.sceneMs : undefined;
  const fluid = style === 'fluid' ? settings?.fluid ?? 0 : 0;
  const film = useFluidFilm(style === 'fluid' && settings?.gradient === 'material' ? clock : undefined, fluid);
  const amplitude = (settings?.intensity ?? 0) * (style === 'fluid' ? fluid * 0.005 : 0.32);
  const pace = style === 'plasma' ? 290 : style === 'golden' ? 535 : 940;
  const shimmer = useDerivedValue(() => [{ translateY: clock ? Math.sin(clock.get() / pace) * amplitude : 0 }]);
  const flow = clock ? shimmer : undefined;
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
  const darkCore = settings?.gradient === 'material' && (style === 'golden' || style === 'plasma');
  return (
    <Canvas opaque pointerEvents="none" colorSpace="srgb" style={StyleSheet.absoluteFill}>
      {depth ? (
        <ConcertBackground width={width} height={height} playhead={playhead} scene={scene} learnClock={learnClock} />
      ) : (
        <Rect x={0} y={0} width={width} height={height} color={colors.bg} />
      )}
      <Group matrix={camera?.roll} clip={{ x: 0, y: 0, width, height }}>
      {scene && scene.held.map(pitch => {
        const key = geometry.byPitch.get(pitch);
        if (!key || strike?.error?.pitch === pitch) return null;
        const attack = scene.attacks.get(pitch);
        const velocity = strike?.attack?.pitch === pitch ? strike.attack.velocity : attack?.velocity;
        const tint = playingInk(pitch);
        const length = Math.min(height * 0.3, 86) * (0.5 + pressure(velocity) * 0.5) * scene.settings.trail / 100;
        const tail = Math.min(height * 0.4, (attack?.durationMs ?? 0) * pixelsPerMs);
        // A strict hold still has an opaque tile over its center.
        const w = key.tileWidth * (sustain && matched.includes(pitch) ? 1.4 : 0.44);
        return (
          <Group key={pitch} origin={{ x: key.center, y: line }} transform={holdScale}>
            {length > 0 && <NoteLight x={key.center} y={line} width={w} height={length} tint={tint} opacity={0.8} />}
            {tail > 0 && (
              <Path path={`M${key.center - key.tileWidth * 0.28} ${line}l${key.tileWidth * 0.21} ${-tail}
                h${key.tileWidth * 0.14}L${key.center + key.tileWidth * 0.28} ${line}Z`}>
                <LinearGradient start={{ x: key.center, y: line }} end={{ x: key.center, y: line - tail }}
                  colors={['#FFFFFF', tint, `${tint}66`, `${tint}00`]} positions={[0, 0.12, 0.52, 1]} />
              </Path>
            )}
          </Group>
        );
      })}
      {!low && lights.map(({ pitch, center, radius, tint, opacity }) => (
        <Rect key={pitch} x={center - radius} y={line - radius} width={radius * 2} height={radius} opacity={opacity}>
          <RadialGradient c={{ x: center, y: line }} r={radius}
            colors={['#FFFFFF', `${tint}AC`, `${tint}00`]} positions={[0, 0.25, 1]} />
        </Rect>
      ))}
      <Group clip={{ x: 0, y: 0, width, height: line }}>
      <NoteTrack key={`${originMs}:${pixelsPerMs}`} originMs={originMs} positionMs={positionMs} pixelsPerMs={pixelsPerMs}>
        {settings && visible.map(({ note, key, bounds, active, color, past }, i) => {
          const next = visible[i + 1];
          const linked = next?.note.startBeat === note.startBeat;
          const row = linked ? bounds.y + bounds.height - Math.min(4, bounds.height / 2, next.bounds.height / 2) : 0;
          return (
            <Group key={note.id}>
              {linked && (
                <Rect x={key.center} y={row} width={next.key.center - key.center} height={1.25} opacity={active ? 0.84 : 0.42}>
                  <LinearGradient start={{ x: key.center, y: row }} end={{ x: next.key.center, y: row }}
                    colors={[color, next.color]} />
                </Rect>
              )}
              {!past && <NoteWake bounds={bounds} settings={settings} tint={color} active={active} flow={flow} />}
            </Group>
          );
        })}
        {visible.map(({ note, key, bounds, color, active, past }) => {
          const { x, y: top, width: w, height: h, r } = bounds;
          const bottom = top + h;
          const partial = active && matched.includes(note.midiNote);
          const seq = scene?.admitted.get(note.id);
          const highlight = partial ? colors.blue : waiting ? colors.amber : colors.text;
          const trail = Math.min(22, h * 0.45);
          const edge = Math.min(1.5, w * 0.09, h * 0.09);
          const body = (
            <Group key={note.id}>
              {!settings && active && depth && (
                <NoteLight x={key.center} y={top} width={w * 0.52} height={trail} tint={color} opacity={0.34} />
              )}
              {!settings && depth && h >= 4 && (
                <Path
                  path={`M${x} ${top + r}v${h - r}h${w}v${r - h}`}
                  color={colors.bg} opacity={0.6} style="stroke" strokeWidth={edge * 3} strokeJoin="round"
                />
              )}
              {settings ? (
                <NoteMaterial bounds={bounds} settings={settings} tint={color} active={active} past={past} flow={flow} film={film} />
              ) : (
                <RoundedRect x={x} y={top} width={w} height={h} r={r} color={color} opacity={active ? 1 : past ? 0.37 : 0.86}>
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
                    path={tileContour(bounds, edge)}
                    color={highlight} style="stroke" strokeJoin="round" strokeWidth={edge * (darkCore ? 0.7 : 1.3)}
                  />
                  {partial && <Rect x={x + edge} y={top + edge} width={w - 2 * edge} height={2 * edge} color={colors.blue} />}
                </Group>
              )}
              <TileLabel pianoKey={key} bottom={bottom} height={h} font={font} color={past || darkCore ? colors.text : colors.bg} />
            </Group>
          );
          return scene && (active || seq !== undefined) && scene.effect !== 'none' && settings?.intensity
            ? <ContactCut key={note.id} scene={scene} seq={seq} id={note.id} bounds={bounds}>{body}</ContactCut>
            : body;
        })}
      </NoteTrack>
      </Group>
      <ContactRail scene={scene} line={line} width={width} tint={rail} depth={depth} />
      {lanes?.map(({ pitch, center, tileWidth, tint }) => (
        <Path key={pitch}
          path={`M${center - tileWidth / 2} ${line - 5}v5h${tileWidth}v-5`}
          color={tint} style="stroke" strokeWidth={waiting ? 3 : 2} strokeCap="round" />
      ))}
      {lights.map(({ pitch, center, tileWidth, tint, opacity }) => (
        <Group key={pitch} opacity={opacity}>
          <Rect x={center - tileWidth} y={line - 1.5} width={tileWidth * 2} height={3.5}>
            <LinearGradient start={{ x: center - tileWidth, y: line }} end={{ x: center + tileWidth, y: line }}
              colors={[`${tint}00`, tint, '#FFFFFF', tint, `${tint}00`]} positions={[0, 0.35, 0.5, 0.65, 1]} />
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
                <Rect x={center - tileWidth / 2} y={line - 8} width={tileWidth} height={9} color={colors.primarySoft} />
                <Group transform={rise}>
                  <Path
                    path={`M${center} ${line - 12}v-6 M${center - radius / 2} ${line - 9}l${-radius / 2} -4 M${center + radius / 2} ${line - 9}l${radius / 2} -4`}
                    color={colors.primarySoft} strokeCap="round" strokeWidth={2} style="stroke"
                  />
                </Group>
              </Group>
            );
          })}
        </Group>
      )}
      {scene && <Impacts width={width} height={height} scene={scene} />}
      </Group>
    </Canvas>
  );
}, (a, b) => (
  a.geometry === b.geometry && a.camera === b.camera && a.timeline === b.timeline && a.height === b.height &&
  a.windowBeat === b.windowBeat && a.fixedBeat === b.fixedBeat && a.playhead === b.playhead && a.current === b.current &&
  a.positionMs === b.positionMs && a.muted === b.muted &&
  a.waiting === b.waiting && a.sustain === b.sustain && a.strike === b.strike &&
  a.scene === b.scene && a.learnClock === b.learnClock && a.matched.join() === b.matched.join()
));
