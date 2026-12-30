import { createPicture, Picture } from '@shopify/react-native-skia';
import { useMemo, type PropsWithChildren } from 'react';
import { useDerivedValue } from 'react-native-reanimated';
import { compileMask, drawContact, drawImpacts, sprayBuffer } from './effects/draw';
import { prepareImpacts, prepareSpray } from './effects/particles';
import type { ConcertScene } from './scene';

interface ImpactsProps {
  width: number;
  height: number;
  scene?: ConcertScene;
}

export function Impacts({ width, height, scene, children }: PropsWithChildren<ImpactsProps>) {
  const { sceneMs, positionMs, bursts, effect, settings } = scene ?? {};
  const pool = useMemo(() => settings?.intensity && effect ? prepareSpray(effect, settings) : null, [effect, settings]);
  const shader = !!pool && settings?.quality !== 'low';
  const mask = useMemo(() => shader ? compileMask() : null, [shader]);
  const buffer = useDerivedValue(() => sprayBuffer(pool?.available ?? 0));
  const empty = useMemo(() => createPicture(() => {}, { width: 1, height: 1 }), []);
  const plan = useDerivedValue(() => bursts && pool ? prepareImpacts(bursts.get(), pool) : null);
  const plume = useDerivedValue(() => {
    const frame = plan.get();
    if (!frame || !sceneMs || !positionMs) return empty;
    const now = sceneMs.get(), position = positionMs.get();
    const slots = buffer.get();
    return createPicture(canvas => drawImpacts(slots, canvas, frame, now, position, width, height), { width, height });
  });
  const edge = useDerivedValue(() => {
    const frame = plan.get();
    if (!frame || !sceneMs || !positionMs) return empty;
    const now = sceneMs.get(), position = positionMs.get();
    return createPicture(canvas => drawContact(canvas, frame, now, position, mask), { width, height });
  });
  // Particles pass behind the notes. Only the thin, rail-anchored reaction
  // front is painted over the material, never subtracted from it.
  return (
    <>
      {pool && <Picture picture={plume} />}
      {children}
      {pool && <Picture picture={edge} />}
    </>
  );
}
