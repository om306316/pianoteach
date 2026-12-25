import { Canvas, Circle, Group, LinearGradient, Path, Rect, RoundedRect } from '@shopify/react-native-skia';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, AppState, Pressable, ScrollView, StyleSheet, Text, View,
  useWindowDimensions, type GestureResponderEvent,
} from 'react-native';
import { noteName, type Hand } from '../contracts/music';
import { AppText, useTheme } from '../design';
import { hitKey, TouchNotes, type KeyLabels, type OnKey, type PianoGeometry, type PianoKey } from './piano';

interface KeyboardProps {
  geometry: PianoGeometry;
  labels: KeyLabels;
  targets: readonly { midiNote: number; hand?: Hand }[];
  active: readonly number[];
  matched: readonly number[];
  wrong: readonly number[];
  waiting: boolean;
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
              style={[styles.accessibleKey, { backgroundColor: down ? colors.teal : colors.raised }]}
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

const KeyFaces = memo(function KeyFaces({
  geometry, labels, targets, active, matched, wrong, waiting,
}: Omit<KeyboardProps, 'onKey'>) {
  const { colors, motion, name } = useTheme();
  const { fontScale } = useWindowDimensions();
  const depth = motion === 'full' && name === 'midnight';
  const keys = [...geometry.whites, ...geometry.blacks];
  function face(key: PianoKey) {
    const { pitch, black, height, width, center } = key;
    const expected = targets.find(n => n.midiNote === pitch);
    const down = active.includes(pitch);
    const error = wrong.includes(pitch);
    const correct = matched.includes(pitch);
    const tint = expected?.hand === 'left' ? colors.violet : expected?.hand === 'right' ? colors.teal : colors.secondary;
    const accent = error ? colors.coral : expected ? tint : colors.teal;
    const ink = black ? colors.text : colors.bg;
    const gap = Math.min(0.65, width * 0.055);
    const x = key.x + gap;
    const w = width - gap * 2;
    const radius = Math.min(3, w * 0.18);
    const lip = depth ? Math.min(height * 0.09, down ? 2 : black ? 6 : 5) : 0;
    const h = height - lip;
    const mark = Math.min(7, w * 0.34, h * 0.1);
    const y = (black ? 0.40 : 0.71) * h;
    const edge = Math.max(1, mark * 0.34);
    const symbol = error
      ? `M${center - mark} ${y - mark}l${2 * mark} ${2 * mark}M${center + mark} ${y - mark}l${-2 * mark} ${2 * mark}`
      : `M${center - mark} ${y}l${mark * 0.7} ${mark * 0.7}l${mark * 1.4} ${-mark * 1.5}`;
    return (
      <Group key={pitch}>
        {depth && black && <RoundedRect x={x - 1} y={3} width={w + 2} height={height} r={radius} color="#080B1655" />}
        {depth && <RoundedRect x={x} y={0} width={w} height={height} r={radius} color={black ? '#03050D' : '#8695AE'} />}
        <RoundedRect x={x} y={0} width={w} height={h} r={radius} color={black ? '#192133' : '#F4F6FB'}>
          {depth && (
            <LinearGradient
              start={{ x, y: 0 }} end={{ x, y: h }}
              colors={black ? ['#080D1B', '#303A4D', '#0D1220'] : ['#C9D3E5', '#F4F6FB', '#DFE6F1']}
            />
          )}
        </RoundedRect>
        {down && <RoundedRect x={x} y={0} width={w} height={h} r={radius} color={accent} opacity={black ? 0.39 : 0.55} />}
        {black && depth && <Rect x={x + w * 0.12} y={h - 2} width={w * 0.76} height={1} color="#FFFFFF45" />}
        {expected && (
          <Group>
            <Path
              path={`M${x + w * 0.13} ${h * 0.9}v${h * 0.07}h${w * 0.74}v${-h * 0.07}`}
              color={ink} style="stroke" strokeWidth={Math.min(2.4, w * 0.18)}
            />
            <Rect x={x} y={h - 2} width={w} height={2} color={waiting && !correct ? colors.amber : tint} />
          </Group>
        )}
        {down && <Circle cx={center} cy={y} r={mark} color={ink} />}
        {(error || correct) && (
          <Group>
            <Path path={symbol} style="stroke" strokeWidth={edge + 2} strokeCap="round" color={colors.bg} />
            <Path path={symbol} style="stroke" strokeWidth={edge} strokeCap="round" color={error ? colors.coral : tint} />
          </Group>
        )}
        {pitch === 60 && labels !== 'off' && <Rect x={center - w * 0.22} y={h * 0.655} width={w * 0.44} height={2} color={colors.bg} />}
      </Group>
    );
  }
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      <Canvas colorSpace="srgb" style={StyleSheet.absoluteFill}>
        <Rect x={0} y={0} width={geometry.width} height={geometry.height} color={colors.bg} />
        {keys.map(face)}
      </Canvas>
      {labels !== 'off' && keys.map(key => {
        if (labels === 'octaves' && key.pitch % 12 !== 0) return null;
        const label = noteName(key.pitch);
        if (key.width < (label.length * 7 + 2) * fontScale || key.height < (key.black ? 52 : 88) * fontScale) return null;
        const large = geometry.width >= 720 && key.width >= (label.length * 9 + 3) * fontScale &&
          key.height >= (key.black ? 68 : 116) * fontScale;
        return (
          <Text
            key={key.pitch}
            numberOfLines={1}
            style={[styles.keyLabel, large && { fontSize: 14, lineHeight: 18 }, {
              left: key.x, width: key.width, top: key.height - 11 - (large ? 18 : 14) * fontScale,
              color: key.black ? colors.text : colors.bg,
            }]}
          >
            {label}
          </Text>
        );
      })}
    </View>
  );
}, (a, b) => (
  a.geometry === b.geometry && a.labels === b.labels && a.waiting === b.waiting &&
  a.targets.length === b.targets.length &&
  a.targets.every((n, i) => n.midiNote === b.targets[i].midiNote && n.hand === b.targets[i].hand) &&
  a.active.join() === b.active.join() && a.matched.join() === b.matched.join() && a.wrong.join() === b.wrong.join()
));

const styles = StyleSheet.create({
  keys: { flex: 1, overflow: 'hidden' },
  keyLabel: {
    position: 'absolute', fontSize: 11, lineHeight: 14, fontWeight: '700',
    textAlign: 'center', includeFontPadding: false,
  },
  accessibleKey: { minWidth: 48, minHeight: 48, padding: 8, alignItems: 'center', justifyContent: 'center' },
});
