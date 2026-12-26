import { Canvas, Circle, createPicture, Group, LinearGradient, Path, Picture, RadialGradient, Rect, RoundedRect, select, Skia, TileMode } from '@shopify/react-native-skia';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, AppState, Pressable, ScrollView, StyleSheet, Text, View,
  useWindowDimensions, type GestureResponderEvent,
} from 'react-native';
import { useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { noteName, type Hand } from '../contracts/music';
import { AppText, motionTokens, useTheme } from '../design';
import { pressure, usePitchLights } from './Materials';
import { hitKey, TouchNotes, type KeyLabels, type OnKey, type PianoGeometry, type PianoKey } from './piano';
import { concertInk, type ConcertScene } from './scene';
import { handColor, type Strike } from './useStrike';

interface KeyboardProps {
  geometry: PianoGeometry;
  labels: KeyLabels;
  targets: readonly { midiNote: number; hand?: Hand }[];
  active: readonly number[];
  matched: readonly number[];
  wrong: readonly number[];
  waiting: boolean;
  strike?: Strike;
  scene?: ConcertScene;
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

export function Keyboard({ onKey, ...props }: KeyboardProps) {
  const { geometry } = props;
  const { colors } = useTheme();
  const screenReader = useScreenReader();
  const [owner] = useState(() => new TouchNotes());
  const [pressed, setPressed] = useState(owner.pressed);
  const callback = useRef(onKey);
  const enabled = !!onKey;
  const emit = useCallback<OnKey>((pitch, down) => callback.current?.(pitch, down), []);
  const cancel = useCallback(() => {
    owner.change('cancel', [], emit);
    setPressed(owner.pressed);
  }, [owner, emit]);
  useLayoutEffect(() => {
    callback.current = onKey;
  }, [onKey]);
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
  }, [cancel, enabled, geometry, screenReader]);

  const touch = (kind: 'start' | 'move' | 'end', { nativeEvent }: GestureResponderEvent) => {
    if (!onKey) return;
    const changed = nativeEvent.changedTouches?.length ? nativeEvent.changedTouches : [nativeEvent];
    owner.change(kind, changed.map(t => ({
      id: t.identifier,
      pitch: kind === 'end' ? null : hitKey(geometry, t.locationX, t.locationY),
    })), emit);
    setPressed(owner.pressed);
  };
  if (screenReader && onKey) {
    return (
      <ScrollView horizontal testID="piano-accessible" contentContainerStyle={{ gap: 8 }}>
        {[...geometry.byPitch.keys()].map(pitch => {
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
      <KeyFaces {...props} active={[...props.active, ...pressed]} />
    </View>
  );
}

function faceBounds({ x, width, height, black }: PianoKey, depth: boolean) {
  const gap = Math.min(0.65, width * 0.055);
  const w = width - 2 * gap;
  const r = Math.min(3, w * 0.18);
  const lip = depth ? Math.min(height * 0.09, black ? 7 : 6) : 0;
  return { x: x + gap, w, r, lip, rest: height - lip };
}

// Reuse the fixed material across input changes. Naturals and sharps need
// separate recordings so that black keys still cover lit white keys.
function keyBed(keys: readonly PianoKey[], width: number, bevel: boolean) {
  if (!keys.length) return null;
  const { black, height } = keys[0];
  const { w, r, rest } = faceBounds(keys[0], true);
  const shade = Math.min(4, w * 0.18);
  return createPicture(canvas => {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    const gradient = (x: number, y: number, endX: number, endY: number, colors: string[], stops: number[] | null = null) =>
      Skia.Shader.MakeLinearGradient({ x, y }, { x: endX, y: endY }, colors.map(c => Skia.Color(c)), stops, TileMode.Clamp);
    const shadow = black && gradient(-shade, 0, w + shade, 0,
      ['#07082300', '#07082375', '#070823AA', '#07082300'], [0, 0.19, 0.81, 1]);
    const lip = gradient(0, rest, 0, height,
      black ? ['#363650', '#0E0E24', '#040413'] : ['#CBD2E8', '#929AB4', '#636A86']);
    const face = gradient(0, 0, 0, rest,
      black ? ['#050612', '#17172D', '#2D3049', '#101224'] : ['#8D96B9', '#D1D9ED', '#FDFEFF', '#E9ECFA'],
      black ? [0, 0.32, 0.935, 1] : [0, 0.18, 0.76, 1]);
    const sides = bevel && rest > 2 * r && gradient(0, 0, w, 0, black
      ? ['#09101D95', '#B0D5FF48', '#09101D00', '#09101D00', '#FFFFFF25', '#050B17B0']
      : ['#405C8038', '#FFFFFF9C', '#FFFFFF00', '#FFFFFF00', '#ADC3DF32', '#31487366'],
    [0, 0.055, 0.19, 0.79, 0.94, 1]);
    for (const key of keys) {
      canvas.save();
      canvas.translate(faceBounds(key, true).x, 0);
      if (shadow) {
        paint.setShader(shadow);
        canvas.drawRect({ x: -shade, y: 1, width: w + shade * 2, height: height + shade }, paint);
      }
      paint.setShader(lip);
      canvas.drawRRect({ rect: { x: 0, y: 0, width: w, height }, rx: r, ry: r }, paint);
      paint.setShader(face);
      canvas.drawRRect({ rect: { x: 0, y: 0, width: w, height: rest }, rx: r, ry: r }, paint);
      if (sides) {
        paint.setShader(sides);
        canvas.drawRect({ x: 0, y: r, width: w, height: rest - 2 * r }, paint);
      }
      canvas.restore();
    }
    paint.dispose();
    for (const shader of [shadow, lip, face, sides]) if (shader) shader.dispose();
  }, { width, height: height + shade + 1 });
}

// Pivot at the rail: only the front edge of the Skia face travels, never the
// key's bounds, center, label or touch surface.
const KeySurface = memo(function KeySurface({ pianoKey, down, velocity, concert, tint, pulse, still }: {
  pianoKey: PianoKey; down: boolean; velocity?: number; concert: boolean; tint?: string;
  pulse: Strike; still: boolean;
}) {
  const { black } = pianoKey;
  const { x, w, r, lip, rest } = faceBounds(pianoKey, true);
  const edge = useSharedValue(rest);
  const pressed = useRef(false);
  const last = useRef(pulse);
  useLayoutEffect(() => {
    // The transport can publish a complete tap (or clear the last key) in one batch.
    const tap = !down && !pressed.current && pulse && pulse !== last.current;
    last.current = pulse;
    if (!tap && pressed.current === down && !(down && velocity !== undefined)) return;
    pressed.current = down;
    const force = pressure(velocity);
    const travel = concert ? 0.36 + 0.58 * force : 0.4 + 0.45 * force;
    const attackMs = concert ? 84 - 48 * force : motionTokens.fast * (1 - force * 0.5);
    const lowered = rest + lip * travel;
    if (still) edge.set(down ? lowered : rest);
    else if (tap) edge.set(withSequence(withTiming(lowered, { duration: attackMs }), withTiming(rest, { duration: motionTokens.fast })));
    else edge.set(withTiming(down ? lowered : rest, { duration: down ? attackMs : motionTokens.fast }));
  }, [down, velocity, edge, rest, lip, concert, pulse, still]);
  return (
    <Group>
      <Group clip={{ x, y: rest - r, width: w, height: r + lip }}>
        <RoundedRect x={x} y={0} width={w} height={edge} r={r} color={black ? '#101224' : '#E9ECFA'} />
      </Group>
      {tint && (
        <RoundedRect x={x} y={0} width={w} height={edge} r={r} color={tint}
          opacity={(black ? 0.18 : 0.3) + 0.17 * pressure(velocity)} />
      )}
      <Rect x={x + r} y={edge} width={w - 2 * r} height={0.85} color={black ? '#FFFFFF50' : '#FFFFFFCC'} />
    </Group>
  );
});

const KeyFaces = memo(function KeyFaces({
  geometry, labels, targets, active, matched, wrong, waiting, strike, scene,
}: Omit<KeyboardProps, 'onKey'>) {
  const { colors, motion, name } = useTheme();
  const { fontScale } = useWindowDimensions();
  const depth = motion === 'full' && name === 'midnight';
  const settings = scene?.settings;
  const detailed = !!settings && settings.quality !== 'low';
  const beds = useMemo(() => depth ? {
    white: keyBed(geometry.whites, geometry.width, detailed),
    black: keyBed(geometry.blacks, geometry.width, detailed),
  } : null, [depth, geometry, detailed]);
  const { voices, levels } = usePitchLights(scene);
  const keys = [...geometry.whites, ...geometry.blacks];
  function labelFor(key: PianoKey, expected: boolean) {
    if (labels === 'off' || (labels === 'octaves' && key.pitch % 12 !== 0 && !expected)) return;
    const name = noteName(key.pitch);
    const stacked = key.black && key.width < 24;
    const lines = stacked ? 2 : 1;
    const label = stacked ? `${name.slice(0, 2)}\n${name.slice(2)}` : name;
    const letters = stacked ? 2 : name.length;
    const size = Math.min(geometry.width >= 720 ? 14 : 12, Math.floor((key.width - 2) / (letters * 0.64 * fontScale)));
    if (size < 10 || key.height < (key.black ? 48 : 82) * fontScale) return;
    const lineHeight = size + (stacked ? 2 : 4);
    return { label, lines, fontSize: size, lineHeight, top: key.height - 11 - lines * lineHeight * fontScale };
  }
  const faces = keys.map(key => {
    const expected = targets.find(n => n.midiNote === key.pitch);
    return { key, expected, label: labelFor(key, !!expected) };
  });
  function face({ key, expected, label }: (typeof faces)[number]) {
    const { pitch, black, height, center } = key;
    const held = !!scene?.held.includes(pitch);
    const down = active.includes(pitch) || held;
    const error = wrong.includes(pitch);
    const partial = matched.includes(pitch);
    const attack = scene?.attacks.get(pitch);
    const tint = settings ? concertInk(settings, expected?.hand) : handColor(colors, expected?.hand);
    const marker = partial ? colors.blue : waiting ? colors.amber : tint;
    const miss = motion === 'full' && strike?.error?.pitch === pitch;
    const hit = motion === 'full' && !error && !strike?.error && strike?.accepted?.notes.some(n => n.midiNote === pitch);
    const inkColor = settings ? concertInk(settings, attack?.hand ?? expected?.hand) : expected ? tint : colors.primary;
    const accent = error || miss ? colors.coral : partial ? colors.blue : inkColor;
    const velocity = strike?.attack?.pitch === pitch ? strike.attack.velocity :
      error || miss ? undefined : attack?.velocity;
    const light = voices.length > 0 && (held || !!attack) && !error && !miss &&
      !(strike?.error && strike.error.pitch === undefined);
    const ink = black ? colors.text : colors.bg;
    const { x, w, r: radius, rest: h } = faceBounds(key, depth);
    const top = black ? 0 : geometry.blacks[0]?.height ?? 0;
    const room = Math.max(1, (label?.top ?? h * 0.92) - top);
    const ring = Math.min(7, w * 0.32, room * 0.35);
    const mark = down ? ring * 0.6 : ring;
    const y = top + room / 2;
    const edge = Math.max(1, mark * 0.34);
    const ringInk = black || !depth ? ink : '#353168';
    const reflection = Math.max(1, (label?.top ?? h * 0.92) - 2);
    const gleam = w * (black ? 0.18 : 0.12);
    const symbol = error || miss
      ? `M${center - mark} ${y - mark}l${2 * mark} ${2 * mark}M${center + mark} ${y - mark}l${-2 * mark} ${2 * mark}`
      : `M${center - mark} ${y}l${mark * 0.7} ${mark * 0.7}l${mark * 1.4} ${-mark * 1.5}`;
    return (
      <Group key={pitch}>
        {depth ? <KeySurface key={height} pianoKey={key} down={down} velocity={velocity}
          concert={!!scene} tint={scene && down ? accent : undefined}
          pulse={hit ? strike : undefined} still={settings?.intensity === 0} /> :
          <RoundedRect x={x} y={0} width={w} height={h} r={radius} color={black ? '#192133' : '#F4F6FB'} />}
        {expected && (
          <Group>
            <Rect x={x} y={0} width={w} height={h} color={marker} opacity={depth ? 1 : 0.28}>
              {depth && <LinearGradient start={{ x, y: 0 }} end={{ x, y: h }}
                colors={[`${tint}7A`, `${tint}15`, `${marker}83`]} />}
            </Rect>
            <Rect x={x} y={h - 4} width={w} height={4} color={marker} />
            <Path path={`M${x + w * 0.14} ${h - 7}v4h${w * 0.72}v-4`}
              color={ink} style="stroke" strokeWidth={Math.min(2, w * 0.16)} />
          </Group>
        )}
        {down && !scene && <RoundedRect x={x} y={0} width={w} height={h} r={radius} color={accent} opacity={black ? 0.43 : 0.56} />}
        {light && (
          <Group opacity={select(levels, String(pitch))}>
            <Rect x={x} y={0} width={w} height={reflection}>
              <LinearGradient start={{ x, y: 0 }} end={{ x, y: reflection }}
                colors={[inkColor, `${inkColor}B8`, `${inkColor}30`, inkColor]}
                positions={[0, 0.14 + 0.32 * pressure(velocity), 0.73, 1]} />
            </Rect>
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
        <Rect x={0} y={0} width={geometry.width} height={geometry.height} color={colors.bg} />
        {beds?.white && <Picture picture={beds.white} />}
        {faces.slice(0, geometry.whites.length).map(face)}
        {beds?.black && <Picture picture={beds.black} />}
        {faces.slice(geometry.whites.length).map(face)}
        {detailed && voices.map(({ pitch, force }) => {
          const key = geometry.byPitch.get(pitch);
          if (!key || wrong.includes(pitch) || (strike?.error && (strike.error.pitch === undefined || strike.error.pitch === pitch))) return null;
          const tint = concertInk(settings, scene?.attacks.get(pitch)?.hand ?? targets.find(n => n.midiNote === pitch)?.hand);
          const radius = Math.min(58, key.width * (1.08 + 0.52 * force), key.height * 0.45);
          return (
            <Rect key={pitch} x={key.center - radius} y={0} width={2 * radius} height={radius}
              opacity={select(levels, String(pitch))}>
              <RadialGradient c={{ x: key.center, y: 0 }} r={radius}
                colors={['#FFFFFF', tint, `${tint}66`, `${tint}00`]} positions={[0, 0.085, 0.35, 1]} />
            </Rect>
          );
        })}
      </Canvas>
      {faces.map(({ key, expected, label }) => {
        if (!label) return null;
        return (
          <Text
            key={key.pitch}
            numberOfLines={label.lines}
            style={[styles.keyLabel, {
              left: key.x, width: key.width, top: label.top, fontSize: label.fontSize, lineHeight: label.lineHeight,
              color: key.black && !expected ? colors.text : colors.bg,
            }, expected && { backgroundColor: matched.includes(key.pitch) ? colors.blue : colors.amber, borderRadius: 4 }]}
          >
            {label.label}
          </Text>
        );
      })}
    </View>
  );
}, (a, b) => (
  a.geometry === b.geometry && a.labels === b.labels && a.waiting === b.waiting && a.strike === b.strike &&
  a.scene === b.scene && a.targets.length === b.targets.length &&
  a.targets.every((n, i) => n.midiNote === b.targets[i].midiNote && n.hand === b.targets[i].hand) &&
  a.active.join() === b.active.join() && a.matched.join() === b.matched.join() && a.wrong.join() === b.wrong.join()
));

const styles = StyleSheet.create({
  keys: { flex: 1, overflow: 'hidden' },
  keyLabel: {
    position: 'absolute', fontWeight: '700',
    textAlign: 'center', includeFontPadding: false,
  },
  accessibleKey: { minWidth: 48, minHeight: 48, padding: 8, alignItems: 'center', justifyContent: 'center' },
});
