import { createPicture, Picture } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { useDerivedValue } from 'react-native-reanimated';
import { compileMask, drawImpacts } from './effects/draw';
import { prepareImpacts, prepareSpray } from './effects/particles';
import type { ConcertScene } from './scene';

interface ImpactsProps {
  width: number;
  height: number;
  scene: ConcertScene;
}

export function Impacts(props: ImpactsProps) {
  const { settings, effect } = props.scene;
  return settings.intensity > 0 && effect !== 'none' ? <BurstPicture {...props} /> : null;
}

function BurstPicture({ width, height, scene }: ImpactsProps) {
  const { sceneMs, positionMs, bursts, effect, settings } = scene;
  const mask = useMemo(() => settings.quality === 'low' ? null : compileMask(), [settings.quality]);
  const pool = useMemo(() => prepareSpray(effect, settings), [effect, settings]);
  const empty = useMemo(() => createPicture(() => {}, { width: 1, height: 1 }), []);
  const plan = useDerivedValue(() => prepareImpacts(bursts.get(), pool));
  const picture = useDerivedValue(() => {
    const frame = plan.get();
    if (!frame || width <= 0 || height <= 0) return empty;
    const now = sceneMs.get(), position = positionMs.get();
    return createPicture(canvas => drawImpacts(canvas, frame, now, position, width, height, mask), { width, height });
  });
  return <Picture picture={picture} />;
}
