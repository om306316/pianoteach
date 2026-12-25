import {
  Circle, Group, LinearGradient, Path, Points, RadialGradient, Rect, select, type AnimatedProp, type Transforms3d,
} from '@shopify/react-native-skia';
import { memo, useMemo } from 'react';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import type { VisualizerPreferences } from '../contracts/visualizer';
import { atmosphereFrame, restingLight, skyPoints, type Environment, type Sky } from './atmosphere';
import type { ConcertScene } from './scene';

interface Size { width: number; height: number }
interface Art extends Size, Pick<VisualizerPreferences, 'quality' | 'intensity' | 'perspective'> {
  background: Environment;
}
type Frame = SharedValue<ReturnType<typeof atmosphereFrame>>;
type Layer = { drift?: AnimatedProp<Transforms3d>; detail: boolean };

const skies: Record<Environment, string[]> = {
  ember: ['#081127', '#060A17', '#0D0A13'],
  aurora: ['#090D25', '#050819', '#050715'],
  golden: ['#130E13', '#0A090F', '#120D0D'],
  ocean: ['#041826', '#03101D', '#020911'],
  neon: ['#110925', '#09081A', '#050614'],
};

// The 1000 × 400 artboard belongs only to the scenery. Each pool shades its own ellipse.
function Pool({ x, y, rx, ry, tint }: { x: number; y: number; rx: number; ry: number; tint: string }) {
  return (
    <Group transform={[{ translateX: x }, { translateY: y }, { scaleX: rx }, { scaleY: ry }]}>
      <Circle cx={0} cy={0} r={1} dither>
        <RadialGradient c={{ x: 0, y: 0 }} r={1} colors={[`${tint}78`, `${tint}2B`, `${tint}00`]}
          positions={[0, 0.4, 1]} />
      </Circle>
    </Group>
  );
}

const dust = {
  ember: { far: '#F99050AE', near: '#FFC372', halo: '#FF662B', size: 1.42 },
  aurora: { far: '#BECCFF98', near: '#D1F9FF', halo: '#7695FF', size: 1.12 },
  golden: { far: '#FFC953B0', near: '#FFE3A0', halo: '#FFAA36', size: 1.04 },
};

function StarField({ sky, width, height, quality, frame }: Size & {
  sky: Sky; quality: Art['quality']; frame?: Frame;
}) {
  const animated = !!frame;
  const { far, near, glints } = useMemo(
    () => skyPoints(sky, width, height, quality, animated), [sky, width, height, quality, animated],
  );
  const tint = dust[sky];
  return (
    <Group strokeCap="round">
      <Points points={far} color={tint.far} strokeWidth={tint.size} transform={frame && select(frame, 'far')} />
      <Group transform={frame && select(frame, 'near')}>
        {quality !== 'low' && <Points points={near} strokeWidth={tint.size * 4.4} color={tint.halo} opacity={0.17} />}
        {!!glints.length && <Points points={glints} mode="lines" strokeWidth={1} color={tint.near} opacity={0.52} />}
        <Points points={near} strokeWidth={tint.size * 1.9} color={tint.near} />
      </Group>
    </Group>
  );
}

function Ember({ drift, detail }: Layer) {
  return (
    <>
      <Pool x={245} y={12} rx={405} ry={195} tint="#2D4A8D" />
      <Group transform={drift}>
        <Pool x={16} y={330} rx={323} ry={263} tint="#E05425" />
        <Pool x={938} y={163} rx={304} ry={222} tint="#B74528" />
        {detail && (
          <>
            <Pool x={112} y={302} rx={174} ry={74} tint="#C67837" />
            <Pool x={880} y={358} rx={249} ry={122} tint="#CC5323" />
            <Path path="M-28 289C167 302 86 127 342 75C148 127 132 329 -28 335Z">
              <LinearGradient start={{ x: 0, y: 303 }} end={{ x: 302, y: 95 }}
                colors={['#F69A4300', '#F3934931', '#B3738100']} />
            </Path>
          </>
        )}
      </Group>
    </>
  );
}

const curtain = 'M-70 63C95 363 176 46 353 73C518 99 607 227 803 113C886 65 946 5 1070 98';

function Aurora({ drift, detail }: Layer) {
  return (
    <>
      <Pool x={144} y={109} rx={267} ry={164} tint="#6158E2" />
      <Pool x={882} y={81} rx={319} ry={189} tint="#1396A0" />
      <Path path="M-50 192C115 235 153 6 321 32S596 184 783 97S931 90 1062 223C905 40 905 131 760 141S422 34 312 50S114 255 -50 203Z">
        <LinearGradient start={{ x: 0, y: 0 }} end={{ x: 1000, y: 0 }}
          colors={['#46FFF37A', '#7582FF28', '#6353E822', '#AE71FF9F']} />
      </Path>
      <Group transform={drift}>
        <Path path={`${curtain}L1070 66C935 -39 867 14 780 86C640 192 488 49 347 31C164 7 117 277 -70 -35Z`}>
          <LinearGradient start={{ x: 0, y: 0 }} end={{ x: 1000, y: 0 }}
            colors={['#759CFF33', '#AE80FFAB', '#513BB316', '#5B6FE816', '#53FFCCA8', '#64FCFF26']}
            positions={[0, 0.13, 0.38, 0.59, 0.86, 1]} />
        </Path>
        <Path path={curtain} style="stroke" strokeWidth={1.5}>
          <LinearGradient start={{ x: 0, y: 0 }} end={{ x: 1000, y: 0 }}
            colors={['#CAFAFFAE', '#93F4FB30', '#65FFD9CF']} />
        </Path>
        {detail && (
          <Path path="M-56 27C110 321 172 33 341 61M646 164C831 177 861 -34 1055 78M690 155C854 140 886 -52 1060 61"
            style="stroke" strokeWidth={0.9} color="#82FFF3AE" />
        )}
      </Group>
    </>
  );
}

function Golden({ drift, detail }: Layer) {
  return (
    <>
      <Pool x={105} y={121} rx={334} ry={218} tint="#CF801F" />
      <Pool x={959} y={315} rx={337} ry={259} tint="#D68A28" />
      <Group transform={drift}>
        <Pool x={107} y={126} rx={152} ry={53} tint="#FFC352" />
        {detail && <Pool x={869} y={293} rx={249} ry={68} tint="#DF9D39" />}
        <Path path="M-26 201Q258 79 278 -38M-20 170Q295 69 354 -22M694 444Q848 199 1050 208M804 435Q907 206 1046 171"
          style="stroke" strokeWidth={1} color="#FFD8876B" />
        {detail && (
          <Path path="M-41 207Q274 74 289 -38M664 456Q838 192 1060 209M720 436Q862 201 1044 201"
            style="stroke" strokeWidth={0.7} color="#FFB73454" />
        )}
      </Group>
    </>
  );
}

const ripple = 'M-215 5C-212 -49 214 -49 215 1C215 33 -72 56 -181 21M-150 -1C-145 -27 142 -35 145 -1C139 27 -161 29 -150 -1M-89 4C-99 -12 67 -14 79 -1C88 9 -45 16 -75 8';

function Ocean({ drift, detail }: Layer) {
  return (
    <>
      <Pool x={74} y={250} rx={390} ry={185} tint="#057EAD" />
      <Pool x={930} y={116} rx={345} ry={181} tint="#0496AC" />
      <Path path="M-40 6C147 207 318 16 520 60S822 191 1040 34C768 250 656 115 508 72S133 262 -40 79Z">
        <LinearGradient start={{ x: 0, y: 0 }} end={{ x: 1000, y: 0 }}
          colors={['#57FFFF83', '#22CCEE09', '#22CCEE05', '#3CFFF978']} />
      </Path>
      <Group transform={[{ translateX: 104 }, { translateY: 258 }]}>
        <Path path={ripple} transform={drift} style="stroke" strokeWidth={1.3} color="#62F3FF8F" />
      </Group>
      <Group transform={[{ translateX: 919 }, { translateY: 132 }, { scaleX: -0.84 }, { scaleY: 0.8 }]}>
        <Path path={ripple} transform={drift} style="stroke" strokeWidth={1.5} color="#50E9FFA8" />
      </Group>
      {detail && (
        <Path path="M-49 31C111 209 324 15 519 65S829 207 1052 44M-42 323Q137 377 332 279M699 245Q914 166 1050 247"
          style="stroke" strokeWidth={1} color="#60EDFF73" transform={drift} origin={{ x: 500, y: 200 }} />
      )}
    </>
  );
}

const skyline = 'M-21 34H26V72H49V57H67V26H91V94H124V57H160V106H185V88H214V115H232V107H258V129H286';
const streets = 'M-40 289L221 139M-38 408L244 139M104 414L268 139';

function Neon({ drift, detail, perspective }: Layer & { perspective: boolean }) {
  return ['#DC65FF', '#43DFFF'].map((tint, i) => (
    <Group key={tint} transform={i ? [{ translateX: 1000 }, { scaleX: -1 }] : undefined}>
      <Pool x={81} y={133} rx={291} ry={148} tint={i ? '#055FB6' : '#9238AF'} />
      <Path path={`${skyline}V139H-21Z`} color="#060819" />
      <Path path={skyline} style="stroke" strokeWidth={1.6} color={tint} opacity={0.74} />
      {detail && (
        <>
          <Path path="M5 55V121M22 92V116M73 34V75M81 84V106M134 69V102M142 69V102M179 112V129M196 95V111M225 119V133"
            style="stroke" strokeWidth={3} color={tint} opacity={0.53} />
          <Pool x={88} y={140} rx={203} ry={43} tint={i ? '#1686CB' : '#AF48EF'} />
        </>
      )}
      <Group transform={drift}>
        <Path path="M5 150L-19 341M68 155L39 311M86 144L61 274M134 156L121 233M170 148L153 261M226 146L210 220"
          style="stroke" strokeWidth={8}>
          <LinearGradient start={{ x: 0, y: 145 }} end={{ x: 0, y: 308 }}
            colors={[`${tint}68`, `${tint}16`, `${tint}00`]} />
        </Path>
      </Group>
      {perspective && (
        <Group style="stroke">
          {detail && <Path path={streets} strokeWidth={6} color={tint} opacity={0.09} />}
          <Path path={streets} strokeWidth={1.4}>
            <LinearGradient start={{ x: 0, y: 139 }} end={{ x: 0, y: 400 }}
              colors={[`${tint}29`, `${tint}9C`, `${tint}28`]} />
          </Path>
          <Path path="M-12 230L224 213M-12 307L182 279M-12 398L125 371" strokeWidth={1} color={tint} opacity={0.26} />
        </Group>
      )}
    </Group>
  ));
}

const environments = { ember: Ember, aurora: Aurora, golden: Golden, ocean: Ocean, neon: Neon };

const Landscape = memo(function Landscape({ width, height, background, quality, perspective, intensity, frame }:
  Art & { frame?: Frame }) {
  const Scenery = environments[background];
  return (
    <>
      <Rect x={0} y={0} width={width} height={height} dither>
        <LinearGradient start={{ x: 0, y: 0 }} end={{ x: 0, y: height }} colors={skies[background]} />
      </Rect>
      <Group opacity={0.5 + intensity / 200}>
        <Group opacity={frame ? select(frame, 'light') : restingLight}>
          <Group transform={[{ scaleX: width / 1000 }, { scaleY: height / 400 }]}>
            <Scenery drift={frame && select(frame, 'drift')} detail={quality !== 'low'} perspective={perspective} />
          </Group>
          {background !== 'ocean' && background !== 'neon' && (
            <StarField sky={background} width={width} height={height} quality={quality} frame={frame} />
          )}
        </Group>
      </Group>
    </>
  );
});

type Playhead = { playhead: SharedValue<number> };
type Motion = Pick<ConcertScene, 'sceneMs' | 'moving' | 'impact' | 'hold'>;

const LiveLandscape = memo(function LiveLandscape({ sceneMs, moving, impact, hold, playhead, ...art }:
  Art & Playhead & Motion) {
  const { background, height, perspective, intensity } = art;
  const frame = useDerivedValue(() => atmosphereFrame(
    background, height, perspective, intensity, sceneMs.get(), playhead.get(), moving, impact.get(), hold.get(),
  ));
  return <Landscape {...art} frame={frame} />;
});

export function ConcertBackground({ width, height, playhead, scene }: Size & Playhead & { scene: ConcertScene }) {
  const { settings, moving, sceneMs, impact, hold } = scene;
  const { background, perspective, quality, intensity } = settings;
  if (width <= 0 || height <= 0) return null;
  if (background === 'minimal') {
    return <Rect x={0} y={0} width={width} height={height} color="#020306" />;
  }
  const art = { width, height, background, quality, perspective, intensity };
  if (quality === 'low' || intensity === 0) return <Landscape {...art} />;
  return <LiveLandscape {...art} playhead={playhead} moving={moving} sceneMs={sceneMs} impact={impact} hold={hold} />;
}
