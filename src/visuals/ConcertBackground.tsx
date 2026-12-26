import { Circle, Group, LinearGradient, Points, RadialGradient, Rect, select } from '@shopify/react-native-skia';
import { memo, useMemo } from 'react';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import type { VisualizerPreferences } from '../contracts/visualizer';
import { atmosphereFrame, restingLight, skyPoints, type Environment } from './atmosphere';
import { stageLight } from './lighting';
import type { ConcertScene } from './scene';

interface Size { width: number; height: number }
interface Art extends Size, Pick<VisualizerPreferences, 'quality' | 'intensity' | 'perspective'> {
  background: Environment;
  lamp: ReturnType<typeof stageLight>;
}
type Frame = SharedValue<ReturnType<typeof atmosphereFrame>>;
type Light = [x: number, y: number, rx: number, ry: number, tint: string, tilt?: number];

// Soft elliptical lights in scenery space only. Nothing here follows a pitch or a measure.
const skies: Record<Environment, {
  sky: string[]; far: string; near: string; halo: string; lights: Light[];
}> = {
  learn: {
    sky: ['#0C0E20', '#080B19', '#070918'], far: '#A9AEFFA0', near: '#C9CAFF', halo: '#9677FF',
    lights: [[40, 90, 520, 300, '#452B9C'], [980, 265, 410, 290, '#164989']],
  },
  nebula: {
    sky: ['#090C28', '#090B21', '#040518'], far: '#ADB3FFAC', near: '#E7E3FF', halo: '#8C79FF',
    lights: [
      [90, 205, 440, 288, '#6431D8'], [960, 44, 416, 286, '#285DD2'],
      [142, 245, 280, 76, '#9548C8', -0.44], [870, 108, 224, 82, '#6354E3', -0.28],
    ],
  },
  ember: {
    sky: ['#0D1021', '#100A17', '#180C13'], far: '#F99050AF', near: '#FFCC8B', halo: '#FF662B',
    lights: [
      [12, 358, 506, 348, '#FC6026'], [970, 172, 396, 280, '#CF502A'],
      [115, 328, 228, 110, '#E48A3F', -0.6], [882, 384, 282, 120, '#E55721'],
    ],
  },
  aurora: {
    sky: ['#0D1030', '#06091B', '#050715'], far: '#B5D4FF8C', near: '#C9FAFF', halo: '#7695FF',
    lights: [
      [170, 90, 320, 175, '#5541CF'], [910, 100, 330, 184, '#0B8B9B'],
      [148, 108, 330, 39, '#A279FF', -0.42], [880, 62, 312, 39, '#43D0E1', 0.35],
      [77, 95, 315, 24, '#5BF4ED', -0.52], [953, 90, 230, 18, '#767DFF', 0.53],
    ],
  },
  golden: {
    sky: ['#160F13', '#090910', '#100B10'], far: '#FFC953B0', near: '#FFE3A0', halo: '#FFAA36',
    lights: [
      [86, 92, 374, 240, '#C67C26'], [964, 332, 402, 300, '#BA6320'],
      [120, 108, 38, 350, '#FFB540', -0.44], [175, 70, 17, 285, '#FFDD7A', -0.48],
      [891, 256, 41, 340, '#D4983A', 0.52],
    ],
  },
  ocean: {
    sky: ['#120F32', '#080F2D', '#050820'], far: '#8DC8FF88', near: '#A6E6FF', halo: '#5888FF',
    lights: [
      [74, 266, 403, 213, '#6236CD'], [950, 110, 393, 232, '#2C5FD2'],
      [92, 267, 301, 69, '#2077DC', 0.18], [957, 128, 226, 58, '#414DD9', -0.13],
    ],
  },
  neon: {
    sky: ['#120823', '#08081C', '#050615'], far: '#ACAAFF8E', near: '#DECAFF', halo: '#C16DFF',
    lights: [
      [30, 148, 354, 223, '#9829C1'], [974, 181, 334, 202, '#0D7BDE'],
      [45, 137, 278, 24, '#E752FF', -0.26], [972, 139, 292, 26, '#2ADFFF', 0.26],
      [52, 254, 221, 52, '#AD2DAF', 0.27], [940, 280, 257, 47, '#134EBF', -0.28],
    ],
  },
};

function Pool({ light }: { light: Light }) {
  const [x, y, rx, ry, tint, tilt = 0] = light;
  return (
    <Group transform={[{ translateX: x }, { translateY: y }, { rotate: tilt }, { scaleX: rx }, { scaleY: ry }]}>
      <Circle cx={0} cy={0} r={1} dither>
        <RadialGradient c={{ x: 0, y: 0 }} r={1} colors={[`${tint}85`, `${tint}51`, `${tint}16`, `${tint}00`]}
          positions={[0, 0.34, 0.72, 1]} />
      </Circle>
    </Group>
  );
}

const Landscape = memo(function Landscape({ width, height, background, quality, perspective, intensity, frame, lamp }:
  Art & { frame?: Frame }) {
  const animated = !!frame;
  const { far, near, glints } = useMemo(
    () => skyPoints(background, width, height, quality, animated), [background, width, height, quality, animated],
  );
  const art = skies[background];
  const learn = background === 'learn';
  return (
    <>
      <Rect x={0} y={0} width={width} height={height} dither>
        <LinearGradient start={{ x: 0, y: 0 }} end={{ x: 0, y: height }} colors={art.sky} />
      </Rect>
      <Group opacity={frame ? select(frame, 'light') : restingLight}>
        <Group transform={[{ scaleX: width / 1000 }, { scaleY: height / 400 }]} opacity={0.5 + intensity / 200}>
          <Group origin={{ x: 500, y: 206 }} transform={frame && perspective ? select(frame, 'camera') : undefined}>
            {art.lights.slice(0, 2).map(light => <Pool key={light[0]} light={light} />)}
            {quality !== 'low' && !learn && (
              <Group transform={frame && select(frame, 'drift')}>
                <Group opacity={lamp.gain * 0.46}>
                  <Pool light={[430, 460, 530, 198, lamp.fill]} />
                  <Pool light={[780, 475, 330, 177, lamp.rim]} />
                </Group>
                {art.lights.slice(2).map(light => <Pool key={light[0]} light={light} />)}
                {background === 'ocean' && (
                  <Group transform={[{ translateX: 92 }, { translateY: 249 }, { scaleX: 237 }, { scaleY: 58 }]}>
                    <Circle cx={0} cy={0} r={1} dither>
                      <RadialGradient c={{ x: 0, y: 0 }} r={1}
                        colors={['#5EDAFF00', '#5EDAFF25', '#5EDAFF00', '#5EDAFF19', '#5EDAFF00']}
                        positions={[0.32, 0.46, 0.56, 0.82, 1]} />
                    </Circle>
                  </Group>
                )}
              </Group>
            )}
          </Group>
        </Group>
        <Group strokeCap="round" opacity={learn ? 0.66 : 0.85}>
          <Points points={far} color={art.far} strokeWidth={1.16} transform={frame && select(frame, 'far')} />
          <Group transform={frame && select(frame, 'near')}>
            {quality !== 'low' && <Points points={near} strokeWidth={5} color={art.halo} opacity={0.16} />}
            {!!glints.length && <Points points={glints} mode="lines" strokeWidth={0.85} color={art.near} opacity={0.45} />}
            <Points points={near} strokeWidth={learn ? 1.75 : 2.05} color={art.near} />
          </Group>
        </Group>
      </Group>
    </>
  );
});

type Clock = SharedValue<number>;
const LiveLandscape = memo(function LiveLandscape({ sceneMs, moving, impact, hold, playhead, ...art }:
  Art & { sceneMs: Clock; playhead: Clock } & Partial<Pick<ConcertScene, 'moving' | 'impact' | 'hold'>>) {
  const { background, height, perspective, intensity } = art;
  const frame = useDerivedValue(() => atmosphereFrame(
    background, height, perspective, intensity, sceneMs.get(), moving ? playhead.get() : 0,
    !!moving, impact?.get() ?? 0, hold?.get() ?? 0,
  ));
  return <Landscape {...art} frame={frame} />;
});

export function ConcertBackground({ width, height, playhead, scene, learnClock }: Size & {
  playhead: Clock; scene?: ConcertScene; learnClock?: Clock;
}) {
  if (width <= 0 || height <= 0) return null;
  const { background, perspective, quality, intensity } = scene?.settings ?? {
    background: 'learn', perspective: true, quality: learnClock ? 'medium' : 'low', intensity: 52,
  };
  if (background === 'minimal') return <Rect x={0} y={0} width={width} height={height} color="#020306" />;
  const art: Art = { width, height, background, quality, perspective, intensity, lamp: stageLight(scene?.settings) };
  const clock = scene?.sceneMs ?? learnClock;
  if (!clock || quality === 'low' || !intensity) return <Landscape {...art} />;
  return <LiveLandscape {...art} playhead={playhead} moving={scene?.moving} sceneMs={clock}
    impact={scene?.impact} hold={scene?.hold} />;
}
