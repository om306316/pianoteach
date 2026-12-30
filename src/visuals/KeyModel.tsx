import {
  createPicture, Group, LinearGradient, Path, Picture, Rect, RoundedRect, select, Skia, TileMode,
} from '@shopify/react-native-skia';
import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Easing, useDerivedValue, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import type { VisualizerPreferences } from '../contracts';
import type { PracticeTransport } from '../practice/transport';
import { pressure } from './Materials';
import type { stageLight } from './lighting';
import { frontTrim, keyProfile, type PianoCamera, type PianoGeometry, type PianoKey } from './piano';

type Light = ReturnType<typeof stageLight>;

// Record one ivory and one ebony mould per layout. Each instance has a fixed
// socket and an independently hinged cap; the cast shadow sits below both.
export function keyModel(key: PianoKey, framed: boolean, quality: VisualizerPreferences['quality'], light: Light) {
  const { black } = key;
  const { w, r, bottom, rest, lip } = keyProfile(key, true, framed);
  const shoulder = Math.min(w * (black ? 0.1 : 0.015), black ? 2.5 : 0.45);
  const detailed = quality !== 'low';
  const reach = Math.min(lip * 0.7, w * 0.43) * (detailed ? 1 : 0.6);
  const gradient = (x: number, y: number, endX: number, endY: number, colors: string[], stops?: number[]) =>
    Skia.Shader.MakeLinearGradient({ x, y }, { x: endX, y: endY }, colors.map(c => Skia.Color(c)), stops ?? null, TileMode.Clamp);
  const shadow = black && createPicture(canvas => {
    const paint = Skia.Paint();
    // Join the side and nose falloffs with quarter-circles. All five patches
    // share the same distance ramp, without stacked outlines or a blur layer.
    const radius = r + reach;
    const offset = reach * 0.1;
    const y = bottom - r + offset;
    const stops = [0, r / radius, (r + reach * 0.34) / radius, (r + reach * 0.7) / radius, 1];
    const colors = ['#05091BB0', '#05091BA0', '#08112954', '#10163412', '#10163400'].map(c => Skia.Color(c));
    for (const side of [-1, 1]) {
      const x = (side < 0 ? r : w - r) + offset;
      const left = side < 0 ? x - radius : x;
      const flank = Skia.Shader.MakeLinearGradient({ x, y }, { x: x + side * radius, y }, colors, stops, TileMode.Clamp);
      const corner = Skia.Shader.MakeRadialGradient({ x, y }, radius, colors, stops, TileMode.Clamp);
      paint.setShader(flank);
      canvas.drawRect({ x: left, y: 0, width: radius, height: y }, paint);
      paint.setShader(corner);
      canvas.drawRect({ x: left, y, width: radius, height: radius }, paint);
      flank.dispose();
      corner.dispose();
    }
    const front = Skia.Shader.MakeLinearGradient({ x: 0, y }, { x: 0, y: y + radius }, colors, stops, TileMode.Clamp);
    paint.setShader(front);
    canvas.drawRect({ x: r + offset, y, width: w - 2 * r, height: radius }, paint);
    front.dispose();
    paint.dispose();
  }, { x: -reach, y: 0, width: w + 2.2 * reach, height: bottom + reach * 1.2 });

  const socket = createPicture(canvas => {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    const sides = gradient(0, 0, w, 0, black
      ? ['#06080F', '#343643', '#11121C', '#090A11', '#020307']
      : ['#777C89', '#C5C7D3', '#E0E1E7', '#A5A8B0', '#6E7181'], [0, 0.06, 0.18, 0.85, 1]);
    paint.setShader(sides);
    canvas.drawRRect({ rect: { x: 0, y: 0, width: w, height: bottom }, rx: r, ry: r }, paint);
    const wall = gradient(0, rest, 0, bottom, black
      ? ['#4B4C57', '#22242C', '#0E0F16', '#07080F', '#010207']
      : ['#F1F0EA', '#CCCAC6', '#AFAFB2', '#93959E', '#5F6270'], [0, 0.13, 0.38, 0.9, 1]);
    const builder = Skia.PathBuilder.Make();
    const face = builder.moveTo(shoulder, rest - r).lineTo(w - shoulder, rest - r)
      .lineTo(w, bottom - r).quadTo(w, bottom, w - r, bottom).lineTo(r, bottom)
      .quadTo(0, bottom, 0, bottom - r).close().detach();
    paint.setShader(wall);
    canvas.drawPath(face, paint);
    if (detailed) {
      const polish = gradient(0, rest, w, rest, ['#00020D33', '#FFFFFF1D', '#FFFFFF00', '#00021412', '#02030A56'],
        [0, 0.09, 0.25, 0.9, 1]);
      paint.setShader(polish);
      canvas.drawPath(face, paint);
      polish.dispose();
    }
    face.dispose();
    builder.dispose();
    paint.dispose();
    wall.dispose();
    sides.dispose();
  }, { width: w, height: bottom });

  const cap = createPicture(canvas => {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    const top = { rect: { x: shoulder, y: 0, width: w - 2 * shoulder, height: rest }, rx: r, ry: r };
    const surface = gradient(0, 0, 0, rest, black
      ? ['#030408', '#121318', '#25272E', '#34353B', '#1B1C22', '#23242B', '#575B64']
      : ['#6C7080', '#B7BDCB', '#E3E5EB', '#FAFAF7', '#F3F2ED', '#FFFFFC', '#E2E2E2'],
    [0, 0.087, 0.29, 0.62, 0.92, 0.98, 1]);
    paint.setShader(surface);
    canvas.drawRRect(top, paint);
    const bevel = gradient(shoulder, 0, w - shoulder, 0, black
      ? ['#080A15', '#EAF4FF66', '#FFFFFF0A', '#00000000', '#E0E3FF42', '#050610']
      : ['#565767A3', '#FFFFFFC0', '#FFFFFF08', '#00000000', '#FFFFFFB8', '#393E577A'],
    [0, 0.05, 0.14, 0.86, 0.965, 1]);
    paint.setShader(bevel);
    canvas.drawRRect(top, paint);
    if (detailed) {
      const sheen = gradient(0, 0, -w * 0.32, rest, [
        `${light.fill}42`, `${light.rim}16`, '#FFFFFF00', '#FFFFFF19', '#FFFFFF00', `${light.rim}10`,
      ], [0, 0.19, 0.48, 0.57, 0.64, 1]);
      paint.setShader(sheen);
      canvas.drawRRect(top, paint);
      sheen.dispose();
      if (quality === 'high') {
        const glint = gradient(0, rest - lip * 0.22, 0, rest, ['#FFFFFF00', '#FFFFFF03', '#FFFFFF66', '#FFFFFF00'],
          [0, 0.42, 0.83, 1]);
        paint.setShader(glint);
        canvas.drawRRect(top, paint);
        glint.dispose();
      }
    }
    paint.dispose();
    surface.dispose();
    bevel.dispose();
  }, { width: w, height: rest });
  return { shadow, socket, cap, shoulder, rest, lip, w, r };
}

type MoveKey = (down: boolean, velocity?: number, pulse?: boolean) => void;

// Canvas reconciles on a separate root. Move the *current* recording on
// physical edges, without waiting for a new cue, tile window or emitter.
export function useKeyTravel(transport?: PracticeTransport) {
  const [levers] = useState(() => new Map<number, MoveKey>());
  useLayoutEffect(() => {
    if (!transport) return;
    let previous = transport.snapshot().pressed ?? transport.snapshot().held;
    return transport.subscribe(() => {
      const frame = transport.snapshot();
      const pressed = frame.pressed ?? frame.held;
      for (const pitch of previous) {
        if (!pressed.includes(pitch)) levers.get(pitch)?.(false);
      }
      for (const pitch of pressed) {
        if (!previous.includes(pitch)) levers.get(pitch)?.(true, transport.keyStrokes.get(pitch)?.velocity);
      }
      previous = pressed;
    });
  }, [levers, transport]);
  return levers;
}

export const KeySurface = memo(function KeySurface({ pianoKey, model, levers, down, velocity, stroke, tint, still }: {
  pianoKey: PianoKey; model: ReturnType<typeof keyModel>; down: boolean; velocity?: number;
  levers: ReturnType<typeof useKeyTravel>;
  stroke?: { readonly velocity: number }; tint: string; still: boolean;
}) {
  const { black, center, pitch } = pianoKey;
  const { w, r, lip, rest, shoulder } = model;
  const x = center - w / 2;
  const crown = w - shoulder * 2;
  const edge = useSharedValue(rest);
  const pressed = useRef<boolean | undefined>(undefined);
  const last = useRef(stroke);
  const move = useCallback<MoveKey>((next, strength, pulse) => {
    const wasDown = pressed.current;
    if (next === wasDown && !pulse) return;
    pressed.current = next;
    const force = pressure(strength);
    const lowered = rest + lip * (black ? 0.32 + 0.41 * force : 0.46 + 0.39 * force);
    if (still) edge.set(next ? lowered : rest);
    else if (pulse || next || wasDown) {
      const press = withTiming(lowered, { duration: 76 - force * 42, easing: Easing.out(Easing.quad) });
      const lift = withTiming(rest, { duration: 112, easing: Easing.out(Easing.cubic) });
      if (!next) edge.set(pulse ? withSequence(press, lift) : lift);
      else if (wasDown && pulse) edge.set(withSequence(withTiming(rest, { duration: 23 }), press));
      else edge.set(press);
    }
  }, [edge, lip, rest, still, black]);
  useLayoutEffect(() => {
    levers.set(pitch, move);
    return () => { levers.delete(pitch); };
  }, [levers, pitch, move]);
  const drawnDown = useRef(false);
  useLayoutEffect(() => {
    // A whole tap or re-strike may have arrived in one drain. Preserve it
    // when there was no intervening committed change of physical state.
    const pulse = !!stroke && stroke !== last.current && down === drawnDown.current;
    last.current = stroke;
    drawnDown.current = down;
    move(down, velocity, pulse);
  }, [down, move, stroke, velocity]);
  const pose = useDerivedValue(() => {
    const depth = (edge.get() - rest) / lip;
    return {
      lever: [{ scaleY: edge.get() / rest }],
      shade: [{ scaleY: 1 - 0.1 * depth }, { translateX: -0.035 * w * depth }],
      reflection: depth * (black ? 0.55 : 0.65),
    };
  });
  return (
    <Group>
      <Group transform={[{ translateX: x }]}>
        {model.shadow && <Group transform={select(pose, 'shade')}><Picture picture={model.shadow} /></Group>}
        <Picture picture={model.socket} />
        <Group transform={select(pose, 'lever')}><Picture picture={model.cap} /></Group>
      </Group>
      <RoundedRect x={center - crown / 2} y={0} width={crown} height={edge} r={r}
        opacity={select(pose, 'reflection')}>
        <LinearGradient start={{ x, y: 0 }} end={{ x, y: rest }} colors={[tint, `${tint}74`, `${tint}D0`, '#FFFFFF']}
          positions={[0, 0.28, 0.95, 1]} />
      </RoundedRect>
      <Rect x={x + shoulder + r} y={edge} width={w - 2 * (shoulder + r)} height={0.65}
        color={black ? '#EFF3FF66' : '#FFFFFFC0'} />
    </Group>
  );
});

export function Cabinet({ geometry, camera, light }: { geometry: PianoGeometry; camera: PianoCamera; light: Light }) {
  const { width, height } = geometry;
  const { rear, front } = camera;
  const foot = height - frontTrim(height);
  return (
    <Group>
      <RoundedRect x={0} y={0} width={width} height={height} r={Math.min(5, front)} color="#080910" />
      {[0, 1].map(side => (
        <Group key={side} transform={[{ translateX: side * width }, { scaleX: side ? -1 : 1 }]}>
          <Path path={`M0 3Q0 0 3 0H${rear + 1}L${front + 1} ${foot}H0Z`}>
            <LinearGradient start={{ x: 0, y: 0 }} end={{ x: rear, y: 0 }}
              colors={['#0C0D13', '#515365', '#212432', '#131622', '#080911']} positions={[0, 0.1, 0.22, 0.82, 1]} />
          </Path>
          <Path path={`M${rear - 1} 0L${front - 1} ${foot}`} color={light.rim} opacity={0.38}
            style="stroke" strokeWidth={0.8} />
        </Group>
      ))}
      <RoundedRect x={0} y={foot - 2} width={width} height={height - foot + 2} r={Math.min(3, front)}>
        <LinearGradient start={{ x: 0, y: foot }} end={{ x: 0, y: height }}
          colors={['#060810', '#141620', '#464956', '#232532', '#0E101B', '#070811']}
          positions={[0, 0.14, 0.25, 0.32, 0.74, 1]} />
      </RoundedRect>
      <Rect x={front} y={foot + (height - foot) * 0.25} width={width - 2 * front} height={0.8}>
        <LinearGradient start={{ x: 0, y: foot }} end={{ x: width, y: foot }}
          colors={[`${light.fill}26`, `${light.rim}88`, '#FFFFFF40', `${light.fill}66`, `${light.rim}22`]} />
      </Rect>
    </Group>
  );
}
