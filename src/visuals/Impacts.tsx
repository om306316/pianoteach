import { createPicture, Picture } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { useDerivedValue } from 'react-native-reanimated';
import { compileMask, drawImpacts } from './effects/draw';
import { prepareImpacts } from './effects/particles';
import type { ConcertScene } from './scene';

interface ImpactsProps {
  width: number;
  height: number;
  scene: ConcertScene;
}

export function Impacts({ width, height, scene }: ImpactsProps) {
  const { sceneMs, bursts, effect, settings } = scene;
  const { quality, intensity, particles, glow, trail, dissolveMs, style } = settings;
  const mask = useMemo(() => compileMask(), []);
  const empty = useMemo(() => createPicture(() => {}, { width: 1, height: 1 }), []);
  const plan = useDerivedValue(() => prepareImpacts(bursts.get(), effect, {
    quality, intensity, particles, glow, trail, dissolveMs, style,
  }));
  const picture = useDerivedValue(() => {
    const frame = plan.get();
    if (!frame || width <= 0 || height <= 0) return empty;
    const now = sceneMs.get();
    if (now - frame.chords[0].atMs >= frame.lifetimeMs) return empty;
    return createPicture(canvas => drawImpacts(canvas, frame, now, width, height, mask), { width, height });
  });
  return <Picture picture={picture} />;
}
