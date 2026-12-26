import { createPicture, Picture } from '@shopify/react-native-skia';
import { useEffect, useMemo } from 'react';
import { useDerivedValue } from 'react-native-reanimated';
import { compileMask, drawImpacts } from './effects/draw';
import { prepareImpacts } from './effects/particles';
import type { ConcertScene } from './scene';

interface ImpactsProps {
  width: number;
  height: number;
  scene: ConcertScene;
}

export function Impacts(props: ImpactsProps) {
  // Canvas reconciles separately from the native cue. Let the child picture
  // register its derived values before the visual clock takes this batch.
  const { commitImpacts, settings, effect } = props.scene;
  useEffect(commitImpacts, [commitImpacts]);
  return settings.intensity > 0 && effect !== 'none' ? <BurstPicture {...props} /> : null;
}

function BurstPicture({ width, height, scene }: ImpactsProps) {
  const { sceneMs, bursts, effect, settings } = scene;
  const { quality, intensity, particles, glow, trail, dissolveMs, style, speed, lifetimeMs, fluid } = settings;
  const mask = useMemo(() => compileMask(), []);
  const empty = useMemo(() => createPicture(() => {}, { width: 1, height: 1 }), []);
  const plan = useDerivedValue(() => prepareImpacts(bursts.get(), effect, {
    quality, intensity, particles, glow, trail, dissolveMs, style, speed, lifetimeMs, fluid,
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
