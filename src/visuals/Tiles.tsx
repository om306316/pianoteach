import {
  Canvas, createPicture, Group, LinearGradient, matchFont, Path, Picture, RadialGradient, Rect, select, Skia,
  type SkPath, type SkRect,
} from '@shopify/react-native-skia';
import { memo, useMemo, type PropsWithChildren } from 'react';
import { StyleSheet } from 'react-native';
import { useAnimatedReaction, useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { nativeAudio } from '../../modules/keyflow-audio/src/native';
import type { LessonEvent } from '../contracts';
import { selectedVoices } from '../contracts/lesson';
import { useTheme } from '../design';
import { ConcertBackground } from './ConcertBackground';
import { Impacts } from './Impacts';
import { NoteLight, pressure, useFluidFilm, usePitchLights } from './Materials';
import { stageLight } from './lighting';
import type { PanProjection, PianoCamera, PianoGeometry } from './piano';
import { drawRoll, inkCache, prepareInk, type InkPage } from './rollInk';
import { concertInk, recordingStart, rollIndex, runwayScale, runwayWindow, strideMs, type ConcertScene, type RollIndex } from './scene';
import { notchPath, railNotches, rollKeys, tileLayout, type TileNotches } from './tileShape';
import type { Timeline } from './timeline';
import { handColor, type Strike } from './useStrike';

interface TilesProps {
  geometry: PianoGeometry;
  camera?: PianoCamera;
  projection?: PanProjection;
  timeline: Timeline;
  height: number;
  voices?: RollIndex;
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
  contact?: ConcertScene;
}

function recordCount(count: number) {
  nativeAudio?.recordTileWindow?.(count);
}

// The score origin never changes when the UI thread turns a page.
function NoteTrack({ children, positionMs, pixelsPerMs }: PropsWithChildren<
  Pick<TilesProps, 'positionMs'> & { pixelsPerMs: number }
>) {
  const shift = useDerivedValue(() => [{ translateY: positionMs.get() * pixelsPerMs }]);
  return <Group transform={shift}>{children}</Group>;
}

function masksFor(notches: TileNotches, clips?: Record<string, SkRect>, fixed?: Record<string, SkPath>) {
  'worklet';
  const paths: Record<string, SkPath> = {};
  for (const id of Object.keys(notches)) {
    const cuts = notches[id];
    if (fixed && clips && cuts.every(({ pitch, body }) => {
      const clip = clips[pitch];
      return clip.x <= body.x && clip.x + clip.width >= body.x + body.width;
    })) {
      paths[id] = fixed[id];
      continue;
    }
    const path = Skia.Path.MakeFromSVGString(notchPath(cuts, clips));
    if (!path) throw new Error('Invalid key shoulder path');
    paths[id] = path;
  }
  return paths;
}

// Cache the score-space contours. Playback only translates them; a pan
// recomputes the exposed outline at the moving edge, not every material.
function useMasks(notches: TileNotches, apertures?: PanProjection['clips']) {
  const fixed = useMemo(() => masksFor(notches), [notches]);
  const live = useDerivedValue(() => apertures ? masksFor(notches, apertures.get(), fixed) : fixed);
  return { live, at: (id: string) => fixed[id] && (apertures ? select(live, id) : fixed[id]) };
}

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
  geometry, camera, projection, timeline, height, voices: demo, playhead, positionMs, muted, learnClock, current,
  waiting, matched, sustain, strike, scene, contact = scene,
}: TilesProps) {
  const { colors, motion, name } = useTheme();
  const depth = motion === 'full' && name === 'midnight';
  const settings = scene?.settings;
  const low = settings?.quality === 'low';
  const rail = settings ? concertInk(settings, 'right') : colors.primary;
  const font = useMemo(() => matchFont({ fontFamily: 'sans-serif', fontWeight: 'bold', fontSize: 21 }), []);
  const { width } = geometry;
  const panelWidth = projection?.width ?? width;
  const clip = (pitch: number) => projection && select(projection.clips, String(pitch));
  const style = settings?.style;
  const { pixelsPerMs, line } = runwayScale(height);
  const index = useMemo(() => demo ?? rollIndex(timeline), [timeline, demo]);
  const keys = useMemo(() => rollKeys(geometry), [geometry]);
  const start = useDerivedValue(() => recordingStart(positionMs.get(), height));
  const page = useDerivedValue(() => {
    const window = runwayWindow(start.get(), height, 1);
    const layout = tileLayout(index, keys, height, window, style);
    const y = -window.endMs * pixelsPerMs - height;
    const rect = { x: 0, y, width, height: 2 * height - window.startMs * pixelsPerMs - y };
    const animatedTop = -(window.startMs + strideMs(height)) * pixelsPerMs - 3;
    return { rect, layout, animatedTop, fixed: masksFor(layout.notches) };
  });
  const apertures = projection?.clips;
  const masks = useDerivedValue(() => {
    const { fixed, layout } = page.get();
    return apertures ? masksFor(layout.notches, apertures.get(), fixed) : fixed;
  });
  const diagnostic = !!demo && !!nativeAudio?.recordTileWindow;
  useAnimatedReaction(() => diagnostic ? page.get().layout.projected.length : -1, (count, previous) => {
    if (count >= 0 && count !== previous) scheduleOnRN(recordCount, count);
  });
  const focus = useMemo(() => current?.notes.flatMap(selectedVoices).map(note => note.id) ?? [], [current]);
  const missed = useMemo(() => [...muted ?? []], [muted]);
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
    const radius = Math.min(62, key.width * (0.7 + force * 0.9));
    return [{ pitch, center, tileWidth, radius, tint: playingInk(pitch), opacity: select(levels, String(pitch)) }];
  });
  const clock = !low && style !== 'classic' && settings?.texture && settings.intensity ? scene?.sceneMs : undefined;
  const fluid = style === 'fluid' ? settings?.fluid ?? 0 : 0;
  const film = useFluidFilm(style === 'fluid' && settings?.gradient === 'material' ? clock : undefined, fluid);
  const amplitude = (settings?.intensity ?? 0) * (style === 'fluid' ? fluid * 0.005 : 0.32);
  const pace = style === 'plasma' ? 290 : style === 'golden' ? 535 : 940;
  const shimmer = useDerivedValue(() => clock ? Math.sin(clock.get() / pace) * amplitude : 0);
  const energy = scene?.hold;
  const holdScale = useDerivedValue(() => [{ scaleY: 0.45 + 0.55 * (energy?.get() ?? 0) }]);
  const fade = strike?.fade;
  const glow = useDerivedValue(() => fade?.get() ?? 0);
  const rise = useDerivedValue(() => [{ translateY: -12 * (1 - glow.get()) }]);
  const shakeWidth = Math.min(1.5, geometry.whiteWidth * 0.025);
  const shake = motion === 'full' && strike?.error ? glow : undefined;
  const accepted = !contact && motion === 'full' ? strike?.accepted : undefined;
  const held = scene?.held;
  const markers = useMemo(() => {
    const pitches = [...(current?.notes ?? []), ...(accepted?.notes ?? [])].map(note => note.midiNote);
    return railNotches([...pitches, ...held ?? []].flatMap(pitch => geometry.byPitch.get(pitch) ?? []), line);
  }, [geometry, current, accepted, held, line]);
  const guides = useMasks(markers, apertures);
  const errorKey = scene && strike?.error?.pitch !== undefined ? geometry.byPitch.get(strike.error.pitch) : undefined;
  const flow = !!clock;
  const cache = useDerivedValue(() => inkCache(font, colors, depth, settings, flow));
  const ink = useDerivedValue(() =>
    prepareInk(page.get().layout, cache.get(), focus, missed, matched, waiting));
  const sheet = useDerivedValue<InkPage>(() => ({
    rect: page.get().rect, tiles: ink.get(), colors, font, concert: !!settings, masks: masks.get(), clips: apertures?.get(),
    animatedTop: page.get().animatedTop,
  }));
  const light = useDerivedValue(() => {
    const frame = sheet.get();
    return createPicture(canvas => drawRoll(canvas, frame, 'light'), frame.rect);
  });
  const material = useDerivedValue(() => {
    const frame = sheet.get();
    const flow = shimmer.get();
    const uniforms = film?.uniforms.get();
    return createPicture(canvas => {
      const shader = uniforms && film?.source.makeShader([uniforms.seconds, uniforms.amount]);
      drawRoll(canvas, frame, 'body', flow, shader);
      shader?.dispose();
    }, frame.rect);
  });
  const lettering = useDerivedValue(() => {
    const frame = sheet.get();
    const strength = shake?.get() ?? 0;
    const dx = shakeWidth * strength * Math.sin(strength * Math.PI * 4);
    const hold = sustain?.get();
    return createPicture(canvas => drawRoll(canvas, frame, 'label', 0, undefined, hold, dx), frame.rect);
  });
  return (
    <Canvas opaque pointerEvents="none" colorSpace="srgb" style={StyleSheet.absoluteFill}>
      {depth ? (
        <ConcertBackground width={panelWidth} height={height} playhead={playhead} scene={scene} learnClock={learnClock} />
      ) : (
        <Rect x={0} y={0} width={panelWidth} height={height} color={colors.bg} />
      )}
      <Group matrix={camera?.roll} clip={{ x: 0, y: 0, width: panelWidth, height }}>
      <Group matrix={projection?.matrix}>
      <Group matrix={projection && geometry.toColumns}>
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
          <Group key={pitch} clip={clip(pitch)} origin={{ x: key.center, y: line }} transform={holdScale}>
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
        <Group key={pitch} clip={clip(pitch)}>
          <Rect x={center - radius} y={line - radius} width={radius * 2} height={radius} opacity={opacity}>
            <RadialGradient c={{ x: center, y: line }} r={radius}
              colors={['#FFFFFF', `${tint}AC`, `${tint}00`]} positions={[0, 0.25, 1]} />
          </Rect>
        </Group>
      ))}
      <Impacts width={width} height={height} scene={contact} masks={masks}>
      <Group clip={{ x: 0, y: 0, width, height: line }}>
      <NoteTrack positionMs={positionMs} pixelsPerMs={pixelsPerMs}>
        <Picture picture={light} />
        <Picture picture={material} />
        <Picture picture={lettering} />
      </NoteTrack>
      </Group>
      </Impacts>
      </Group>
      </Group>
      <ContactRail scene={scene} line={line} width={panelWidth} tint={rail} depth={depth} />
      <Group matrix={projection?.matrix}>
      <Group matrix={projection && geometry.toColumns}>
      {lanes?.map(({ pitch, center, tileWidth, tint }) => (
        <Group key={pitch} clip={clip(pitch)}>
          <Group clip={guides.at(String(pitch))} invertClip>
            <Path path={`M${center - tileWidth / 2} ${line - 5}v5h${tileWidth}v-5`}
              color={tint} style="stroke" strokeWidth={Math.min(tileWidth * 0.06, waiting ? 3 : 2)} strokeCap="round" />
          </Group>
        </Group>
      ))}
      {lights.map(({ pitch, center, tileWidth, tint, opacity }) => (
        <Group key={pitch} opacity={opacity} clip={clip(pitch)}>
          <Rect x={center - tileWidth / 2} y={line - 1.5} width={tileWidth} height={3.5}
            clip={guides.at(String(pitch))} invertClip>
            <LinearGradient start={{ x: center - tileWidth / 2, y: line }} end={{ x: center + tileWidth / 2, y: line }}
              colors={[`${tint}00`, tint, '#FFFFFF', tint, `${tint}00`]} positions={[0, 0.35, 0.5, 0.65, 1]} />
          </Rect>
        </Group>
      ))}
      {errorKey && (
        <Group opacity={fade} clip={clip(errorKey.pitch)}>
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
              <Group key={note.id} clip={clip(key.pitch)}>
                <Group clip={guides.at(String(key.pitch))} invertClip>
                  <Rect x={center - tileWidth / 2} y={line - 8} width={tileWidth} height={9} color={colors.primarySoft} />
                </Group>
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
      </Group>
      </Group>
      </Group>
    </Canvas>
  );
}, (a, b) => (
  a.geometry === b.geometry && a.camera === b.camera && a.projection === b.projection && a.timeline === b.timeline && a.height === b.height &&
  a.voices === b.voices &&
  a.playhead === b.playhead && a.current === b.current &&
  a.positionMs === b.positionMs && a.muted === b.muted &&
  a.waiting === b.waiting && a.sustain === b.sustain && a.strike === b.strike &&
  a.scene === b.scene && a.contact === b.contact && a.learnClock === b.learnClock && a.matched.join() === b.matched.join()
));
