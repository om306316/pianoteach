import type { VisualizerPreferences } from '../contracts/visualizer';

export type Environment = Exclude<VisualizerPreferences['background'], 'minimal'>;
export type Sky = Extract<Environment, 'ember' | 'aurora' | 'golden'>;
type Point = { x: number; y: number };

// Generate in logical pixels so points stay round on a short, wide runway.
// A second identical strip lets the whole batch rise through a seamless wrap.
export function skyPoints(
  sky: Sky, width: number, height: number, quality: VisualizerPreferences['quality'], animated = quality !== 'low',
) {
  const far: Point[] = [];
  const near: Point[] = [];
  const glints: Point[] = [];
  const budget = quality === 'low' ? 72 : quality === 'high' ? 420 : 280;
  const area = Math.min(1, Math.max(0.2, width * height / 460_000));
  const count = Math.round(budget * area * (sky === 'golden' ? 1.5 : 1));
  let seed = sky === 'ember' ? 127 : sky === 'aurora' ? 271 : 397;
  function sample() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < count; i++) {
    const close = i % 4 === 0;
    const side = sample() ** 1.35 * (close ? 0.34 : 0.5);
    const x = width * (sample() < 0.5 ? side : 1 - side);
    const top = sample() * height;
    const tail = 1.8 + sample() * 3;
    for (let copy = 0; copy < (animated ? 2 : 1); copy++) {
      const y = top + copy * height;
      (close ? near : far).push({ x, y });
      if (quality !== 'low' && close && i % 3 === 0) {
        if (sky === 'ember') glints.push({ x, y }, { x: x - tail * 0.4, y: y + tail });
        if (sky === 'aurora') glints.push(
          { x: x - 1.7, y }, { x: x + 1.7, y }, { x, y: y - tail }, { x, y: y + tail },
        );
      }
    }
  }
  return { far, near, glints };
}

export const restingLight = 0.72;

export function atmosphereFrame(
  background: Environment, height: number, perspective: boolean, intensity: number, sceneMs: number,
  playhead: number, moving: boolean, impact: number, hold: number,
) {
  'worklet';
  // Time only displaces scenery. The transport owns beat phase, including negative count-ins.
  const phase = playhead - Math.floor(playhead);
  const beat = moving ? Math.max(0, 1 - phase * 3) : 0;
  const power = intensity / 100;
  const energy = power * Math.min(1, 0.78 * impact + 0.34 * hold + 0.16 * beat * beat);
  const seconds = sceneMs / 1000 * power;
  const wind = Math.sin(seconds * 0.43);
  const tide = Math.sin(seconds * 0.27);
  const ocean = background === 'ocean';
  const city = background === 'neon';
  const speed = background === 'ember' ? 7 : background === 'golden' ? 2.5 : 0.9;
  const rise = seconds * speed;
  return {
    light: restingLight + (1 - restingLight) * energy,
    drift: [
      { translateX: (city ? 1 : ocean ? 16 : 9) * wind },
      { translateY: (city ? 2 : 6) * tide - 3 * energy },
      { scaleX: ocean ? 1 + 0.05 * tide + 0.12 * energy : 1 },
    ],
    far: [{ translateY: -(rise % height) }],
    near: [
      { translateX: perspective ? wind * 4 : 0 },
      { translateY: -((rise * (perspective ? 2.2 : 1)) % height) },
    ],
  };
}
