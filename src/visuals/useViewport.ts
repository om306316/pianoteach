import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { cancelAnimation, useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { LessonSnapshot, Preferences, Song } from '../contracts';
import { motionTokens } from '../design';
import { sustainedReleases } from '../engine/timeline';
import {
  columnMatrix, keyWindow, pitchClips, pitchRange, recordingGeometry, windowUnion, type KeyWindow, type PianoRange,
} from './piano';
import { runwayScale, visibleBursts, type ConcertScene } from './scene';
import type { Timeline } from './timeline';
import {
  adjustWindow, analyzePitches, cameraPose, frameSong, framingPlan, pitchCues, planRunway, releaseCamera, shotAt,
  type CameraPin, type FrameAction, type KeyboardZoom, type RunwayCamera,
} from './viewport';

interface ViewportProps {
  song: Song;
  timeline: Timeline;
  snapshot: LessonSnapshot;
  position: number;
  positionMs: SharedValue<number>;
  demo: boolean;
  rate: number;
  keyboard: { width: number; height: number };
  runway: number;
  zoom: KeyboardZoom;
  size: Preferences['keyboardSize'];
  touch: boolean;
  held: boolean;
  motion: Preferences['motion'];
  range?: PianoRange;
  contact?: ConcertScene;
}

type Plan = ReturnType<typeof framingPlan>;
type Override = { plan: Plan; frame?: KeyWindow };

interface Shot {
  plan: Plan;
  override?: Override;
  camera?: RunwayCamera;
  lock?: { pin: CameraPin; down: boolean; finger: boolean };
  width: number;
  iteration: number;
  seek?: number;
  frame: KeyWindow;
  paint: KeyWindow;
  from?: KeyWindow;
  movedAt: number;
}

// A camera move records the swept range once. Both the previous and incoming
// Skia recordings can then use the same live, absolute column transform.
export function useViewport({
  song, timeline, snapshot, position, positionMs, rate, demo, keyboard: { width, height }, runway, zoom, size, touch,
  held, motion, range, contact,
}: ViewportProps) {
  const usage = useMemo(() => analyzePitches(timeline.notes), [timeline]);
  const [low, high] = range ?? [];
  const plan = useMemo(() => framingPlan(usage, width, zoom, touch, size,
    low !== undefined && high !== undefined ? [low, high] : undefined), [usage, width, zoom, touch, size, low, high]);
  const duration = motion === 'reduced' ? 0 : motion === 'full' ? motionTokens.expressive : motionTokens.normal;
  // A tempo-map boundary can change the last bit of the same practice ratio.
  const speed = Number(rate.toPrecision(12));
  const route = useMemo(() => runway > 2 && !plan.fixed
    ? planRunway(timeline, plan.count, width, runway, speed, duration, sustainedReleases(song, timeline.endBeat))
    : undefined, [plan, timeline, song, width, runway, speed, duration]);
  const cues = useMemo(() => pitchCues(usage, timeline, snapshot, position, Math.max(3000, runwayScale(runway).spanMs)),
    [usage, timeline, snapshot, position, runway]);
  const { iteration, elapsedMs, seekCount: seek, moving, phase } = snapshot;
  const [override, setOverride] = useState<Override>();
  const selected = override?.plan === plan ? override : undefined;
  const follow = selected?.frame ? undefined : route;
  const now = timeline.time.millisecondsAt(position);
  const destination = follow?.path.shots[shotAt(follow.path, now)].frame;
  const [finger, setFinger] = useState<{ down: boolean; atMs: number; pose: KeyWindow }>();
  const touching = !!finger?.down;
  const [shot, setShot] = useState<Shot>(() => {
    const frame = destination ?? frameSong(plan, usage, cues);
    return { plan, width, frame, paint: follow?.paint ?? frame, camera: follow, movedAt: -Infinity, iteration, seek };
  });
  const { paint, from, camera, lock } = shot;
  const track = !from && camera && camera.path.shots.length > 1 ? camera.path : undefined;
  const pin = lock?.pin;
  const step = track ? shotAt(track, now) : 0;
  const anchor = useMemo(() => pin && keyWindow(pin.pose.first, pin.pose.count), [pin]);
  const pinned = !!pin && now < pin.startMs;
  const frame = pinned && anchor ? anchor : track?.shots[step].frame ?? shot.frame;
  const reference = camera?.reference ?? shot.frame;
  const geometry = useMemo(() => recordingGeometry(paint, reference, width, height), [paint, reference, width, height]);
  const { toColumns } = geometry;
  const timed = useSharedValue(frame);
  const pose = useDerivedValue(() => track ? cameraPose(track, positionMs.get(), pin) : timed.get());
  const matrix = useDerivedValue(() => {
    const now = pose.get();
    return columnMatrix(now.first, now.count, width);
  });
  const clips = useDerivedValue(() => pitchClips(pose.get(), toColumns, Math.max(height, runway)));
  const sweeping = !!(from || track);
  const projection = useMemo(() => sweeping ? { width, matrix, clips } : undefined, [width, matrix, sweeping, clips]);
  const onTouching = useCallback((down: boolean) => {
    if (down) cancelAnimation(timed);
    setFinger({ down, atMs: positionMs.get(), pose: pose.get() });
  }, [timed, positionMs, pose]);
  const adjust = useCallback((action?: FrameAction) => {
    setOverride(prior => ({
      plan, frame: action ? adjustWindow(prior?.plan === plan && prior.frame ? prior.frame : frame, action) : undefined,
    }));
  }, [frame, plan]);
  const resize = shot.width !== width;
  const jumped = shot.seek !== seek || shot.iteration !== iteration;
  const reset = shot.plan !== plan || selected !== shot.override || camera !== follow || jumped;
  // Scheduled Demo holds (including pedal) are already in the plan. Only
  // unscripted input can interrupt its score-clock projection.
  const down = touching || held || (!demo && snapshot.held.length > 0);
  if (track && camera && !reset && down !== !!lock?.down) {
    const frozen = touching ? finger.pose : cameraPose(track, now, pin);
    const at = lock?.finger && finger ? Math.max(finger.atMs, now) : now;
    const next = down ? { pose: frozen, startMs: Infinity } : releaseCamera(camera, at, lock!.pin.pose);
    setShot({ ...shot, lock: next && { pin: next, down, finger: touching } });
  } else if (!touching || resize) {
    const target = selected?.frame ?? destination ?? frameSong(plan, usage, cues, reset ? undefined : {
      frame, sinceMoveMs: elapsedMs - shot.movedAt, waiting: !moving,
      frozen: held || phase === 'PAUSED' || phase === 'COMPLETED' || phase === 'IDLE',
    });
    const moved = target.first !== frame.first || target.count !== frame.count;
    if (reset || (!follow && moved)) {
      const animate = !resize && !jumped && width > 0 && duration > 0 && (moved || !!from);
      const field = follow?.paint ?? target;
      setShot({
        plan, width, iteration, seek, override: selected, camera: follow,
        movedAt: reset ? -Infinity : elapsedMs, frame: target,
        paint: animate ? windowUnion(paint, field) : field,
        from: animate ? frame : undefined,
      });
    }
  }
  const finish = useCallback((first: number, count: number) => {
    setShot(last => last.frame.first === first && last.frame.count === count && last.from
      ? { ...last, paint: last.camera?.paint ?? last.frame, from: undefined } : last);
  }, [setShot]);
  useLayoutEffect(() => {
    if (!from) {
      timed.set(frame);
    } else if (!touching) {
      const { first, count } = frame;
      timed.set(withTiming({ first, count }, { duration },
        done => { if (done) scheduleOnRN(finish, first, count); }));
    }
  }, [timed, frame, from, duration, finish, touching]);
  const keys = useMemo(() => Array.from({ length: 128 }, (_, pitch) => geometry.byPitch.get(pitch)), [geometry]);
  const source = contact?.bursts;
  const style = contact?.settings.style;
  const bursts = useDerivedValue(() => source && style
    ? visibleBursts(source.get(), keys, runway, style, sweeping ? clips.get() : undefined) : []);
  const scene = useMemo(() => contact && { ...contact, bursts }, [contact, bursts]);
  return {
    frame, from: from ?? (track && frame), pose, geometry, projection, cues, scene, onTouching, adjust,
    manual: !!selected?.frame, delayed: pinned && !down, range: pitchRange(frame),
  };
}
