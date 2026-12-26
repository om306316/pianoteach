import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useFrameCallback, useSharedValue, type FrameInfo } from 'react-native-reanimated';
import { selectedEffect, type LessonSnapshot, type Preferences, type VisualizerPreferences } from '../contracts';
import type { PracticeTransport } from '../practice/transport';
import type { PianoGeometry } from './piano';
import { projectFrame, type PlayheadFrame } from './playhead';
import {
  decisionWindow, impactEnergy, keepBursts, projectImpacts, startBursts, sweepStep, type Burst, type ConcertScene,
} from './scene';
import type { Timeline } from './timeline';

function subscribeVisibility(notify: () => void) {
  const subscription = AppState.addEventListener('change', notify);
  return () => subscription.remove();
}

const isVisible = () => AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
const empty = new Set<string>();

export function useAppActive() {
  return useSyncExternalStore(subscribeVisibility, isVisible);
}

export function usePlayhead(
  snapshot: LessonSnapshot,
  motion: Preferences['motion'],
  timeline: Timeline, geometry: PianoGeometry, height: number,
  settings?: VisualizerPreferences, transport?: PracticeTransport, finishing = false, ambient = false,
) {
  const { beat, clockMs, moving, tempo, boundaryBeat, revision, phase, iteration } = snapshot;
  const visible = useAppActive();
  const feed = useMemo(() => decisionWindow(transport), [transport]);
  const { recent, consumed } = useSyncExternalStore(feed.subscribe, feed.read);
  const latest = recent.at(-1);
  const projection = useMemo(() => settings && projectImpacts(recent, timeline, geometry, height, settings),
    [recent, timeline, geometry, height, settings]);
  const sample = useSharedValue({ beat, clockMs, moving, tempo, boundaryBeat, revision });
  const previous = useSharedValue<PlayheadFrame | null>(null);
  const playhead = useSharedValue(beat);
  const sceneMs = useSharedValue(0);
  const idleMs = useSharedValue(0);
  const pending = useSharedValue<{ items: ReturnType<typeof projectImpacts>['pending']; seq: number }>({ items: [], seq: 0 });
  const through = useSharedValue(0);
  const bursts = useSharedValue<readonly Burst[]>([]);
  const dissolve = useSharedValue(0);
  const sweepAllowance = useSharedValue(0);
  const impact = useSharedValue(0);
  const hold = useSharedValue(0);
  const active = visible && phase !== 'IDLE' && phase !== 'PAUSED' && (phase !== 'COMPLETED' || finishing);
  const concert = active && height > 0 && !!settings && settings.intensity > 0;
  const animate = active && moving && motion !== 'reduced';
  const drift = active && height > 0 && ambient && !settings && motion === 'full';
  const runClock = animate || concert || drift;
  const lastRevision = useRef(revision);
  const callback = useFrameCallback(useCallback(({ timestamp, timeSincePreviousFrame }: FrameInfo) => {
    'worklet';
    const state = sample.get();
    if (state.moving) {
      const frame = projectFrame(state, timestamp, previous.get());
      previous.set(frame);
      playhead.set(frame.beat);
    }
    const duration = dissolve.get();
    if (!duration && !drift) return;
    const scheduled = pending.get();
    const fresh = scheduled.seq > through.get();
    const live = bursts.get();
    const elapsed = idleMs.get() + (timeSincePreviousFrame ?? 0);
    // No need to submit the entire runway at display rate for drifting dust.
    if (!state.moving && !fresh && !live.length && elapsed < 1000 / 15) {
      idleMs.set(elapsed);
      return;
    }
    idleMs.set(0);
    const previousMs = sceneMs.get();
    if (!duration) {
      sceneMs.set(previousMs + elapsed);
      return;
    }
    const newest = live[live.length - 1];
    const allowance = sweepAllowance.get();
    // The final surface has a wall-time deadline; never stretch its fade past Results.
    const step = !finishing && !fresh && newest
      ? sweepStep(elapsed, previousMs - newest.atMs, duration, allowance) : elapsed;
    if (step < elapsed) sweepAllowance.set(allowance - (elapsed - step));
    const now = previousMs + step;
    sceneMs.set(now);
    const add = fresh ? startBursts(scheduled.items, through.get(), now) : [];
    if (fresh) through.set(scheduled.seq);
    // Overlapping notes share the allowance. A new acceptance never waits
    // for an earlier animation, and the transport and playhead use real time.
    const lifetime = duration + 1200;
    if (add.length && (!newest || now - newest.atMs >= lifetime)) sweepAllowance.set(1200);
    const next = keepBursts(live, add, now, lifetime);
    if (next !== live) bursts.set(next);
    const energy = impactEnergy(next[next.length - 1], now);
    if (impact.get() !== energy) impact.set(energy);
  }, [sample, previous, playhead, dissolve, drift, finishing, sweepAllowance, sceneMs, idleMs, pending, through, bursts, impact]), false);

  useLayoutEffect(() => {
    sample.set({ beat, clockMs, moving, tempo, boundaryBeat, revision });
    if (!animate || revision !== lastRevision.current) {
      previous.set(null);
      playhead.set(moving && motion === 'reduced' ? Math.floor(beat) : beat);
    }
    lastRevision.current = revision;
  }, [animate, sample, playhead, previous, motion, beat, clockMs, moving, tempo, boundaryBeat, revision]);

  useLayoutEffect(() => {
    if (!animate || !transport) return;
    // Refresh clock calibration without rebuilding the React tree for every pulse.
    // A revision or gate first needs its new recording and exact position above.
    const refresh = () => {
      const next = transport.snapshot();
      if (next.moving && next.revision === revision) {
        sample.set({ beat: next.beat, clockMs: next.clockMs, moving: true, tempo: next.tempo,
          boundaryBeat: next.boundaryBeat, revision });
      }
    };
    const off = transport.subscribe(refresh);
    refresh();
    return off;
  }, [animate, transport, revision, sample]);

  useLayoutEffect(() => {
    through.set(feed.initialSeq);
    sceneMs.set(0);
  }, [through, sceneMs, feed]);
  useLayoutEffect(() => {
    // Effects belong to one measured surface. Do not replay them after a resize or resume.
    pending.set({ items: [], seq: 0 });
    idleMs.set(0);
    sweepAllowance.set(0);
    bursts.set([]);
    impact.set(0);
  }, [feed, geometry, height, settings, concert, pending, idleMs, sweepAllowance, bursts, impact]);
  useLayoutEffect(() => {
    dissolve.set(concert ? settings.dissolveMs : 0);
    if (!concert) through.set(latest?.seq ?? 0);
  }, [concert, settings, latest, dissolve, through]);
  const commitImpacts = useCallback(() => {
    if (concert && projection) pending.set({ items: projection.pending, seq: latest?.seq ?? 0 });
  }, [concert, projection, latest, pending]);

  const down = active ? (snapshot.pressed ?? snapshot.held).filter(p => !snapshot.wrong.includes(p)).join(',') : '';
  const held = useMemo(() => down ? down.split(',').map(Number) : [], [down]);
  useLayoutEffect(() => {
    hold.set(held.length ? 0.35 + 0.65 * Math.min(1, snapshot.holdProgress ?? 0.5) : 0);
  }, [hold, held, snapshot.holdProgress]);

  useEffect(() => {
    callback.setActive(runClock);
    return () => callback.setActive(false);
  }, [callback, runClock]);
  const scene = useMemo<ConcertScene | undefined>(() => settings && projection && ({
    settings, effect: selectedEffect(settings), sceneMs, bursts, commitImpacts, impact, hold, moving,
    consumed: latest?.iteration === iteration ? consumed : empty, attacks: projection.attacks, held,
  }), [settings, projection, sceneMs, bursts, commitImpacts, impact, hold, moving, latest, iteration, consumed, held]);
  return { playhead, scene, sceneMs };
}
