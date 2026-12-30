import { Canvas, Circle, Group, LinearGradient, Path, RadialGradient, Rect, RoundedRect, select } from '@shopify/react-native-skia';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, AppState, Pressable, ScrollView, StyleSheet, Text, View,
  useWindowDimensions, type GestureResponderEvent,
} from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';
import { noteName, type Hand } from '../contracts/music';
import { AppText, useTheme } from '../design';
import type { KeyStrokes } from '../practice/transport';
import { chordSpan } from './effects/particles';
import { Cabinet, keyModel, KeySurface } from './KeyModel';
import { pressure, usePitchLights } from './Materials';
import { stageLight } from './lighting';
import {
  hitKey, keyProfile, labelFrame, lightReach, projectedKey, TouchNotes, type KeyLabels, type OnKey,
  type PanProjection, type PianoCamera, type PianoGeometry, type PianoKey,
} from './piano';
import { concertInk, type ConcertScene, type KeyTravel } from './scene';
import { handColor, type Strike } from './useStrike';

interface KeyboardProps {
  geometry: PianoGeometry;
  camera?: PianoCamera;
  projection?: PanProjection;
  onTouching?: (down: boolean) => void;
  strokes?: KeyStrokes;
  travel?: KeyTravel;
  labels: KeyLabels;
  targets: readonly { midiNote: number; hand?: Hand }[];
  active: readonly number[];
  matched: readonly number[];
  wrong: readonly number[];
  waiting: boolean;
  strike?: Strike;
  scene?: ConcertScene;
  paused?: boolean;
  onKey?: OnKey;
}

function useScreenReader() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let listening = true;
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setEnabled);
    AccessibilityInfo.isScreenReaderEnabled().then(value => {
      if (listening) setEnabled(value);
    });
    return () => {
      listening = false;
      subscription.remove();
    };
  }, []);
  return enabled;
}

export function Keyboard({ onKey, paused, onTouching, ...props }: KeyboardProps) {
  const { geometry, projection, camera } = props;
  const width = projection?.width ?? geometry.width;
  const { colors } = useTheme();
  const screenReader = useScreenReader();
  const [owner] = useState(() => new TouchNotes());
  const [pressed, setPressed] = useState(owner.pressed);
  const fingerMap = useRef<((x: number, y: number) => number | null) | undefined>(undefined);
  const callback = useRef(onKey);
  const touching = useRef(onTouching);
  const enabled = !!onKey;
  const emit = useCallback<OnKey>((pitch, down) => callback.current?.(pitch, down), []);
  const cancel = useCallback(() => {
    if (!owner.touching) return;
    owner.change('cancel', [], emit);
    fingerMap.current = undefined;
    touching.current?.(false);
    setPressed(owner.pressed);
  }, [owner, emit]);
  useLayoutEffect(() => {
    callback.current = onKey;
    touching.current = onTouching;
  }, [onKey, onTouching]);
  useLayoutEffect(() => {
    if (!enabled) return;
    const blur = AppState.addEventListener('blur', cancel);
    const state = AppState.addEventListener('change', value => {
      if (value !== 'active') cancel();
    });
    return () => {
      blur.remove();
      state.remove();
      cancel();
    };
  }, [cancel, enabled, width, geometry.height, screenReader, paused]);

  const touch = (kind: 'start' | 'move' | 'end', { nativeEvent }: GestureResponderEvent) => {
    if (!onKey) return;
    if (kind === 'start' && !owner.touching) {
      // Pin the inverse at first contact. A new camera command cannot turn
      // a stationary finger into a glissando or break a strict hold.
      onTouching?.(true);
      const panel = projection && { width, matrix: projection.matrix.get() };
      fingerMap.current = (x, y) => hitKey(geometry, x, y, camera, panel);
    }
    const changed = nativeEvent.changedTouches?.length ? nativeEvent.changedTouches : [nativeEvent];
    owner.change(kind, changed.map(t => ({
      id: t.identifier,
      pitch: kind === 'end' ? null : fingerMap.current?.(t.locationX, t.locationY) ?? null,
    })), emit);
    if (!owner.touching) {
      fingerMap.current = undefined;
      onTouching?.(false);
    }
    setPressed(owner.pressed);
  };
  if (screenReader && onKey) {
    // The horizontal button list can reach a split chord even when the
    // camera is pinned by its first press. Never scroll a release out of existence.
    const pitches = new Set([...geometry.byPitch.keys(), ...props.targets.map(n => n.midiNote), ...pressed]);
    return (
      <ScrollView horizontal testID="piano-accessible" contentContainerStyle={{ gap: 8 }}>
        {[...pitches].sort((a, b) => a - b).map(pitch => {
          const down = pressed.has(pitch);
          return (
            <Pressable
              key={pitch}
              accessibilityRole="button"
              accessibilityLabel={`${down ? 'Release' : 'Play'} ${noteName(pitch)}`}
              accessibilityState={{ selected: down }}
              style={[styles.accessibleKey, { backgroundColor: down ? colors.primary : colors.raised }]}
              onPress={() => {
                owner.change(down ? 'end' : 'start', [{ id: pitch, pitch }], emit);
                onTouching?.(owner.touching);
                setPressed(owner.pressed);
              }}
            >
              <AppText variant="label" color={down ? colors.bg : colors.text}>{noteName(pitch)}</AppText>
            </Pressable>
          );
        })}
      </ScrollView>
    );
  }
  return (
    <View
      testID="piano-keys"
      accessible accessibilityLabel="Piano keyboard"
      style={styles.keys}
      pointerEvents={enabled ? 'auto' : 'none'}
      onStartShouldSetResponder={() => enabled}
      onResponderTerminationRequest={() => false}
      onResponderTerminate={cancel}
      onTouchStart={e => touch('start', e)}
      onTouchMove={e => touch('move', e)}
      onTouchEnd={e => touch('end', e)}
      onTouchCancel={cancel}
    >
      <KeyFaces {...props} touches={enabled ? pressed : undefined} />
    </View>
  );
}

const noSweep = { opacity: 0, transform: [{ translateX: 0 }] };

function MovingLabel({ cap, top, height, camera, toColumns, projection, children }: {
  cap: PianoKey; top: number; height: number; camera?: PianoCamera;
  toColumns: PianoGeometry['toColumns']; projection: PanProjection; children: React.ReactNode;
}) {
  const { matrix, clips } = projection;
  const placement = useAnimatedStyle(() => {
    const pose = matrix.get();
    const key = projectedKey(cap, toColumns, pose);
    const limit = clips.get()[cap.pitch].width * toColumns[0] * pose[0];
    const width = Math.min(key.width, limit);
    const frame = labelFrame({ ...key, x: key.center - width / 2, width }, top, height, camera);
    return {
      left: frame.left, top: frame.top, width: frame.width, height,
      overflow: width < key.width || width < cap.width - 1e-6 ? 'hidden' : 'visible',
      opacity: Math.min(1, Math.max(0, key.width / cap.width * 4 - 2.5)),
    };
  });
  return <Animated.View style={[styles.movingLabel, placement]}>{children}</Animated.View>;
}

function ChordLight({ scene, height }: { scene: ConcertScene; height: number }) {
  const { sceneMs, bursts, settings } = scene;
  const { gain, rim } = stageLight(settings);
  const amount = settings.intensity * settings.glow * gain / 10000;
  const pulse = useDerivedValue(() => {
    const live = bursts.get();
    const chord = live[live.length - 1];
    const t = chord ? (sceneMs.get() - chord.atMs) / 440 : 1;
    if (!chord || chord.tiles.length < 2 || t < 0 || t >= 1) return noSweep;
    const { left, right, voices } = chordSpan(chord.tiles, true);
    const travel = (right - left) * (1 - (1 - t) ** 2);
    const opacity = amount * Math.min(1, Math.max(0, voices - 1)) * Math.sin(Math.PI * t);
    return { opacity, transform: [{ translateX: left + travel }] };
  });
  return (
    <Group transform={select(pulse, 'transform')}>
      <Group transform={[{ scaleX: height * 0.51 }, { scaleY: height * 0.36 }]}>
        <Rect x={-1} y={0} width={2} height={1} opacity={select(pulse, 'opacity')}>
          <RadialGradient c={{ x: 0, y: 0 }} r={1}
            colors={['#FFFFFF', `${rim}75`, `${rim}00`]} positions={[0, 0.31, 1]} />
        </Rect>
      </Group>
    </Group>
  );
}

const KeyFaces = memo(function KeyFaces({
  geometry, camera, projection, strokes, travel, labels, targets, active, matched, wrong, waiting, strike, scene, touches,
}: Omit<KeyboardProps, 'onKey' | 'paused'> & { touches?: ReadonlySet<number> }) {
  const { colors, motion, name } = useTheme();
  const { fontScale } = useWindowDimensions();
  const depth = motion === 'full' && name === 'midnight';
  const settings = scene?.settings;
  const lighting = stageLight(settings);
  const quality = settings?.quality ?? 'medium';
  const detailed = settings && quality !== 'low';
  const framed = !!camera;
  const panelWidth = projection?.width ?? geometry.width;
  const models = useMemo(() => depth ? {
    white: keyModel(geometry.whites[0], framed, quality, lighting),
    black: geometry.blacks.length ? keyModel(geometry.blacks[0], framed, quality, lighting) : null,
  } : null, [depth, geometry, framed, quality, lighting]);
  const { voices, levels } = usePitchLights(scene);
  const keys = [...geometry.whites, ...geometry.blacks];
  function labelFor(key: PianoKey, expected: boolean) {
    if (labels === 'off' || (labels === 'octaves' && key.pitch % 12 !== 0 && !expected)) return;
    const name = noteName(key.pitch);
    const stacked = key.black && key.width < Math.max(24, 21 * fontScale);
    const lines = stacked ? 2 : 1;
    const label = stacked ? `${name.slice(0, 2)}\n${name.slice(2)}` : name;
    const letters = stacked ? 2 : name.length;
    const size = Math.min(panelWidth >= 700 ? 18 : 15,
      Math.floor((key.width * (camera?.keys[0] ?? 1) - 2) / (letters * 0.64 * fontScale)));
    if (size < 10 || key.height < (key.black ? 48 : 82) * fontScale) return;
    const lineHeight = size + (stacked ? 2 : 4);
    const height = lines * lineHeight * fontScale;
    const { rest } = keyProfile(key, depth, framed);
    const top = depth ? Math.max(key.black ? 0 : geometry.height * 0.62, rest - height - 5) : key.height - 11 - height;
    return { label, lines, fontSize: size, lineHeight, top, height, frame: labelFrame(key, top, height, camera) };
  }
  const faces = keys.map(key => {
    const expected = targets.find(n => n.midiNote === key.pitch);
    return { key, expected, label: labelFor(key, !!expected) };
  });
  function face({ key, expected, label }: (typeof faces)[number]) {
    const { pitch, black, height, center } = key;
    const held = !!scene?.held.includes(pitch);
    const touched = touches?.has(pitch);
    const down = !!touched || active.includes(pitch) || held;
    const error = wrong.includes(pitch);
    const partial = matched.includes(pitch);
    const attack = scene?.attacks.get(pitch);
    const stroke = strokes?.get(pitch);
    const model = black ? models?.black : models?.white;
    const tint = settings ? concertInk(settings, expected?.hand) : handColor(colors, expected?.hand);
    const marker = partial ? colors.blue : waiting ? colors.amber : tint;
    const miss = motion === 'full' && strike?.error?.pitch === pitch;
    const hit = motion === 'full' && !error && !strike?.error && strike?.accepted?.notes.some(n => n.midiNote === pitch);
    const inkColor = settings ? concertInk(settings, attack?.hand ?? expected?.hand) : expected ? tint : colors.primary;
    const accent = error || miss ? colors.coral : partial ? colors.blue : inkColor;
    const velocity = stroke?.velocity ?? (strike?.attack?.pitch === pitch ? strike.attack.velocity :
      error || miss ? undefined : attack?.velocity);
    const light = voices.length > 0 && (held || !!attack || scene?.resonating?.includes(pitch)) && !error && !miss &&
      !(strike?.error && strike.error.pitch === undefined);
    const ink = black ? colors.text : colors.bg;
    const { x, w, r: radius, rest: h } = keyProfile(key, depth, framed);
    const tight = !black && depth && !!label && label.top - geometry.height * 0.62 < 9;
    const top = black || tight ? 0 : geometry.blacks[0]?.height ?? 0;
    const room = Math.max(1, (label?.top ?? h * 0.92) - top);
    const ring = Math.min(7, w * (tight ? 0.14 : 0.32), room * 0.35);
    const mark = down ? ring * 0.6 : ring;
    const y = top + room / 2;
    const edge = Math.max(1, mark * 0.34);
    const ringInk = black || !depth ? ink : '#353168';
    const reflection = Math.max(1, h - 1);
    const gleam = w * (black ? 0.18 : 0.12);
    const symbol = error || miss
      ? `M${center - mark} ${y - mark}l${2 * mark} ${2 * mark}M${center + mark} ${y - mark}l${-2 * mark} ${2 * mark}`
      : `M${center - mark} ${y}l${mark * 0.7} ${mark * 0.7}l${mark * 1.4} ${-mark * 1.5}`;
    return (
      <Group key={pitch} clip={black && projection ? select(projection.clips, String(pitch)) : undefined}>
        {model ? <KeySurface key={height} pianoKey={key} model={model} travel={touched ? undefined : travel} down={down} velocity={velocity}
          tint={accent} still={settings?.intensity === 0} /> :
          <RoundedRect x={x} y={0} width={w} height={h} r={radius} color={black ? '#192133' : '#F4F6FB'} />}
        {expected && (
          <Group>
            {depth ? (
              <RoundedRect x={x} y={0} width={w} height={h} r={radius}>
                <LinearGradient start={{ x, y: 0 }} end={{ x, y: h }}
                  colors={[`${tint}A0`, `${tint}25`, `${marker}55`]} />
              </RoundedRect>
            ) : <Rect x={x} y={0} width={w} height={h} color={marker} opacity={0.28} />}
            <Rect x={x + radius} y={h - 2.5} width={w - 2 * radius} height={2.5} color={marker} />
            <Path path={`M${x + w * 0.14} ${h - 5}v3h${w * 0.72}v-3`}
              color={ink} style="stroke" strokeWidth={Math.min(2, w * 0.16)} />
          </Group>
        )}
        {down && !model && <RoundedRect x={x} y={0} width={w} height={h} r={radius} color={accent} opacity={black ? 0.43 : 0.56} />}
        {light && (
          <Group opacity={select(levels, String(pitch))}>
            <RoundedRect x={x} y={0} width={w} height={reflection} r={radius}>
              <LinearGradient start={{ x, y: 0 }} end={{ x, y: reflection }}
                colors={['#FFFFFF', inkColor, `${inkColor}88`, `${inkColor}20`, `${inkColor}00`]}
                positions={[0, 0.045, 0.14 + 0.32 * pressure(velocity), 0.73, 1]} />
            </RoundedRect>
            {detailed && (
              <Path path={`M${center - gleam} 0h${gleam * 2}L${center} ${reflection}Z`}>
                <LinearGradient start={{ x, y: 0 }} end={{ x, y: reflection }}
                  colors={['#FFFFFF', `${inkColor}70`, `${inkColor}00`]} />
              </Path>
            )}
          </Group>
        )}
        {(miss || (hit && !scene)) && (
          <Group opacity={strike?.fade}>
            <Rect x={x} y={0} width={w} height={h} color={miss ? colors.coral : colors.primary} opacity={scene ? 0.42 : 0.75} />
          </Group>
        )}
        {down && <Circle cx={center} cy={y} r={ring} color={ringInk}
          style="stroke" strokeWidth={Math.max(1, ring * 0.27)} />}
        {partial && !error && (
          <Path path={`M${center - mark * 0.55} ${y}h${mark * 1.1}`} color={down ? ringInk : colors.blue}
            style="stroke" strokeWidth={edge} strokeCap="round" />
        )}
        {(error || miss || hit) && (
          <Group opacity={error ? 1 : strike?.fade}>
            <Path path={symbol} style="stroke" strokeWidth={edge + 2} strokeCap="round" color={down && !black ? ringInk : colors.bg} />
            <Path path={symbol} style="stroke" strokeWidth={edge} strokeCap="round" color={error || miss ? colors.coral : colors.primary} />
          </Group>
        )}
        {pitch === 60 && labels !== 'off' && !down && !expected && (
          <Rect x={center - w * 0.22} y={h * 0.655} width={w * 0.44} height={2} color={colors.bg} />
        )}
      </Group>
    );
  }
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      <Canvas opaque colorSpace="srgb" style={StyleSheet.absoluteFill}>
        <Rect x={0} y={0} width={panelWidth} height={geometry.height} color={colors.bg} />
        {camera && <Cabinet geometry={{ width: panelWidth, height: geometry.height }} camera={camera} light={lighting} />}
        <Group matrix={camera?.keys} clip={{ x: 0, y: 0, width: panelWidth, height: geometry.height }}>
        <Group matrix={projection?.matrix}>
        <Group matrix={projection && geometry.toColumns}>
        {faces.slice(0, geometry.whites.length).map(face)}
        {faces.slice(geometry.whites.length).map(face)}
        {detailed && voices.map(({ pitch, force }) => {
          const key = geometry.byPitch.get(pitch);
          if (!key || wrong.includes(pitch) || (strike?.error && (strike.error.pitch === undefined || strike.error.pitch === pitch))) return null;
          const tint = concertInk(settings, scene?.attacks.get(pitch)?.hand ?? targets.find(n => n.midiNote === pitch)?.hand);
          const radius = Math.min(58, key.width * (lightReach - 0.52 * (1 - force)), key.height * 0.45);
          return (
            <Group key={pitch} clip={projection && select(projection.clips, String(pitch))}>
              <Rect x={key.center - radius} y={0} width={2 * radius} height={radius} opacity={select(levels, String(pitch))}>
                <RadialGradient c={{ x: key.center, y: 0 }} r={radius}
                  colors={['#FFFFFF', tint, `${tint}66`, `${tint}00`]} positions={[0, 0.085, 0.35, 1]} />
              </Rect>
              <Group transform={[{ translateX: key.center }, { scaleX: radius }, { scaleY: geometry.height * 0.87 }]}>
                <Rect x={-1} y={0} width={2} height={1} opacity={select(levels, String(pitch))}>
                  <RadialGradient c={{ x: 0, y: 0 }} r={1}
                    colors={[`${tint}80`, `${lighting.rim}4D`, `${tint}00`]} positions={[0, 0.42, 1]} />
                </Rect>
              </Group>
            </Group>
          );
        })}
        {scene && detailed && voices.length > 1 && <ChordLight scene={scene} height={geometry.height} />}
        </Group>
        </Group>
        {camera && <Rect x={0} y={0} width={panelWidth} height={1.3} color="#54192E" />}
        </Group>
      </Canvas>
      {faces.map(({ key, expected, label }) => {
        if (!label) return null;
        const text = (
          <Text
            key={key.pitch}
            numberOfLines={label.lines}
            style={[styles.keyLabel, projection ? { width: '100%', minWidth: label.frame.width } : [styles.fixedLabel, label.frame], {
              fontSize: label.fontSize, lineHeight: label.lineHeight,
              color: key.black && !expected ? colors.text : colors.bg,
            }, expected && { backgroundColor: matched.includes(key.pitch) ? colors.blue : colors.amber, borderRadius: 4 }]}
          >
            {label.label}
          </Text>
        );
        return projection ? (
          <MovingLabel key={key.pitch} cap={key} camera={camera} top={label.top} height={label.height}
            toColumns={geometry.toColumns} projection={projection}>{text}</MovingLabel>
        ) : text;
      })}
    </View>
  );
}, (a, b) => (
  a.geometry === b.geometry && a.camera === b.camera && a.projection === b.projection && a.strokes === b.strokes && a.travel === b.travel &&
  a.labels === b.labels && a.waiting === b.waiting && a.strike === b.strike &&
  a.scene === b.scene && a.touches === b.touches && a.targets.length === b.targets.length &&
  a.targets.every((n, i) => n.midiNote === b.targets[i].midiNote && n.hand === b.targets[i].hand) &&
  a.active.join() === b.active.join() && a.matched.join() === b.matched.join() && a.wrong.join() === b.wrong.join()
));

const styles = StyleSheet.create({
  keys: { flex: 1, overflow: 'hidden' },
  keyLabel: { fontWeight: '700', textAlign: 'center', includeFontPadding: false },
  fixedLabel: { position: 'absolute' },
  movingLabel: { position: 'absolute', alignItems: 'center' },
  accessibleKey: { minWidth: 48, minHeight: 48, padding: 8, alignItems: 'center', justifyContent: 'center' },
});
