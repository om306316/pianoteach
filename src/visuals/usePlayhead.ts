import { useCallback, useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useFrameCallback, useSharedValue, type FrameInfo } from 'react-native-reanimated';
import { selectedEffect, type LessonSnapshot, type Preferences, type VisualizerPreferences } from '../contracts';
import { motionTokens } from '../design';
import { beatAtMs } from '../engine/timeline';
import type { KeyTracks, PracticeTransport } from '../practice/transport';
import type { PianoGeometry } from './piano';
import { impactWindow } from './effects/particles';
import { projectFrame, runwayPosition, runwaySample, type PlayheadFrame } from './playhead';
import {
  attackMap, decisionWindow, demoAttacks, demoPage, dueSequence, impactEnergy, keepBursts, projectDemo, projectImpacts,
  recordingStart, rollIndex, runwayWindow, startBursts, type Accepted, type Burst, type ConcertScene, type KeyTravel,
  type PendingBurst, type RunwayWindow,
} from './scene';
import type { Timeline } from './timeline';

function subscribeVisibility(notify: () => void) {
  const subscription = AppState.addEventListener('change', notify);
  return () => subscription.remove();
}

const isVisible = () => AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
const noTransport = () => () => {};
const empty = new Set<string>();
const noBursts: readonly Burst[] = [];

export function useAppActive() {
  return useSyncExternalStore(subscribeVisibility, isVisible);
}

export function usePlayhead(
  snapshot: LessonSnapshot,
  motion: Preferences['motion'],
  timeline: Timeline, geometry: PianoGeometry, height: number,
  settings?: VisualizerPreferences, transport?: PracticeTransport, finishing = false, ambient = false,
) {
  const { beat, moving, phase, iteration, seekCount } = snapshot;
  const visible = useAppActive();
  const feed = useMemo(() => decisionWindow(transport, seekCount), [transport, seekCount]);
  const decisions = useSyncExternalStore(feed.subscribe, feed.read);
  const { recent } = decisions;
  const graded = useMemo(() => attackMap(recent.at(-1)?.iteration === iteration ? recent : [], timeline),
    [recent, iteration, timeline]);
  const time = timeline.time;
  const base = runwaySample(snapshot, time, transport?.confirmedGate, transport?.demoEndMs);
  const segments = time.segments;
  const demo = !!transport?.demo;
  const first = transport?.demoStartBeat;
  const voices = useMemo(() => first === undefined ? undefined : rollIndex(timeline, first), [timeline, first]);
  const keys = useMemo(() => Array.from({ length: 128 }, (_, i) => geometry.byPitch.get(i)), [geometry]);
  // Keep React's Demo lighting cues near the clock. The roll and key travel
  // can independently turn the page if publication stops.
  const startMs = useSyncExternalStore(demo && transport ? transport.subscribe : noTransport, () => {
    if (!demo) return 0;
    const frame = transport?.snapshot() ?? snapshot;
    const point = frame === snapshot ? base : runwaySample(frame, time, transport?.confirmedGate, transport?.demoEndMs);
    const now = motion === 'reduced' ? point.wholeBeatMs : point.position;
    return recordingStart(now, height);
  });
  const recording = useMemo(() => runwayWindow(startMs, height, base.rate), [startMs, height, base.rate]);
  const playback = useMemo(() => first === undefined ? undefined :
    projectDemo(timeline, first, recording, base.rate, geometry, height, settings),
  [timeline, first, recording, base.rate, geometry, height, settings]);
  const admitted = playback?.admitted ?? graded.admitted;
  const edge = playback?.changeAt(base.position) ?? -Infinity;
  const attacks = useMemo(() => playback ? demoAttacks(playback.tracks, timeline, edge) : graded.attacks,
    [playback, timeline, edge, graded.attacks]);
  const sample = useSharedValue(base);
  const previous = useSharedValue<PlayheadFrame | null>(null);
  const playhead = useSharedValue(beat);
  const positionMs = useSharedValue(base.position);
  const sceneMs = useSharedValue(snapshot.elapsedMs);
  const tracks = useSharedValue<KeyTracks>({});
  const animated = !!transport && phase !== 'IDLE' && motion === 'full';
  const travel = useMemo<KeyTravel | undefined>(() => animated ? {
    tracks, clock: demo ? positionMs : sceneMs, rate: demo ? base.rate : 1,
  } : undefined, [animated, tracks, demo, positionMs, sceneMs, base.rate]);
  const pending = useSharedValue<{ items: readonly PendingBurst[]; seq: number; window?: RunwayWindow }>({ items: [], seq: 0 });
  const through = useSharedValue(0);
  const bursts = useSharedValue<readonly Burst[]>([]);
  const impact = useSharedValue(0);
  const hold = useSharedValue(0);
  const active = visible && phase !== 'IDLE' && phase !== 'PAUSED' && (phase !== 'COMPLETED' || finishing);
  const concert = height > 0 && !!settings && settings.intensity > 0;
  const lifetime = concert ? Math.max(650, impactWindow(settings).lifeMs) : 0;
  const drift = height > 0 && ambient && motion === 'full';
  const runClock = active && motion !== 'reduced' && (base.moving || concert || drift || !!transport);
  const callback = useFrameCallback(useCallback(({ timestamp }: FrameInfo) => {
    'worklet';
    const state = sample.get();
    if (state.stopped) return;
    let position = positionMs.get();
    let atBoundaryMs = 0;
    let frame = previous.get();
    if (state.moving || !frame || frame.moving || frame.revision !== state.revision || frame.clockMs !== state.clockMs) {
      // A Wait gate changes the grading revision, not the underlying audio clock.
      const prior = frame;
      frame = projectFrame(state, timestamp, prior, true);
      const projected = runwayPosition(state, frame, timestamp);
      position = prior?.revision === state.revision ? Math.max(position, projected) : projected;
      // A delayed frame may land well after the music reached a Wait gate.
      // Age the last sliver from the crossing, not from the next draw.
      if (!demo && position === state.boundaryMs) {
        atBoundaryMs = Math.max(0, timestamp - frame.frameAnchorMs - (position - state.position) / state.rate);
      }
      previous.set(frame);
      playhead.set(demo && position >= state.countInEnd && state.boundaryMs !== Infinity
        ? beatAtMs(segments, position) : frame.beat);
      positionMs.set(position);
    }
    // Align physical edges and airborne motion to this sample's active time.
    // In Demo even a stalled display cannot run ahead of the projected score.
    const now = state.elapsedMs + (demo
      ? (position - state.position) / state.rate : timestamp - frame.frameAnchorMs);
    let scheduled = pending.get();
    if (voices && (!scheduled.window || position < scheduled.window.startMs || position >= scheduled.window.endMs)) {
      const window = runwayWindow(recordingStart(position, height), height, state.rate);
      const next = demoPage(voices, keys, window, state.rate, height, settings);
      tracks.set(next.tracks);
      scheduled = { items: next.pending, seq: 0, window };
      pending.set(scheduled);
    }
    const due = demo ? dueSequence(scheduled.items, position) : scheduled.seq;
    const fresh = due > through.get();
    const live = bursts.get();
    // No need to submit the entire runway at display rate for drifting dust.
    if (!state.moving && !fresh && !live.length && sceneMs.get() - state.elapsedMs > motionTokens.expressive &&
      (!drift && !lifetime || now - sceneMs.get() < 1000 / 15)) return;
    sceneMs.set(now);
    if (!lifetime) return;
    const reachedAt = now - atBoundaryMs;
    const add = fresh ? startBursts(scheduled.items, through.get(), reachedAt, position, state.rate, due) : noBursts;
    if (fresh) through.set(due);
    const next = keepBursts(live, add, now, position, state.rate, lifetime, reachedAt);
    if (next !== live) bursts.set(next);
    const energy = impactEnergy(next[next.length - 1], now);
    if (impact.get() !== energy) impact.set(energy);
  }, [sample, previous, playhead, positionMs, lifetime, drift, sceneMs, pending, through, bursts, impact, demo, segments,
    voices, keys, height, settings, tracks]), false);

  const update = useCallback((frame: LessonSnapshot, prior?: ReturnType<typeof runwaySample>) => {
    const next = runwaySample(frame, time, transport?.confirmedGate, transport?.demoEndMs);
    // A pulse can report a stopped gate before the UI draws the crossing.
    // Anchor that sample at arrival, not at the end of the wait.
    if (!next.moving && !next.stopped && prior?.moving && prior.revision === next.revision) {
      const late = Math.max(0, next.clockMs - prior.clockMs - (next.position - prior.position) / next.rate);
      next.clockMs -= late;
      next.elapsedMs -= late;
    }
    sample.set(next);
    const jumped = next.seekCount !== prior?.seekCount;
    if (jumped || !next.moving || prior?.stopped || motion === 'reduced') {
      if (jumped || next.stopped || motion === 'reduced') previous.set(null);
      if (jumped || next.stopped) sceneMs.set(frame.elapsedMs);
      const reduced = !jumped && frame.moving && motion === 'reduced';
      playhead.set(reduced ? Math.floor(frame.beat) : frame.beat);
      positionMs.set(reduced ? next.wholeBeatMs : next.position);
    }
    return next;
  }, [motion, time, transport, sample, previous, playhead, positionMs, sceneMs]);
  useLayoutEffect(() => {
    if (!transport) update(snapshot);
  }, [transport, snapshot, update]);
  useLayoutEffect(() => {
    if (!transport) return;
    // The outgoing Skia recording reads the same value, including at a gate.
    // Never wait for the React cue or reapply an older display snapshot.
    let prior: ReturnType<typeof runwaySample> | undefined;
    let last: KeyTracks | undefined;
    const refresh = () => {
      prior = update(transport.snapshot(), prior);
      if (!demo && last !== transport.keyTracks) {
        last = transport.keyTracks;
        tracks.set(last);
      }
    };
    refresh();
    return transport.subscribe(refresh);
  }, [transport, update, demo, tracks]);

  useLayoutEffect(() => {
    previous.set(null);
    through.set(feed.initialSeq);
  }, [previous, through, feed]);
  useLayoutEffect(() => {
    pending.set({ items: [], seq: 0 });
    bursts.set([]);
    impact.set(0);
    if (demo) through.set(0);
    if (!concert || !transport || demo) return;
    // Submit accepted lanes synchronously to the already mounted picture.
    // Several native drains may arrive before the next display frame.
    let queue: readonly PendingBurst[] = [];
    return transport.subscribeDecisions(batch => {
      const accepted = batch.filter((d): d is Accepted => d.kind === 'accepted' && d.iteration === iteration);
      if (!accepted.length) return;
      queue = projectImpacts(accepted, timeline, geometry, height, settings, queue).pending;
      if (queue.length) pending.set({ items: queue, seq: accepted[accepted.length - 1].seq });
    });
  }, [feed, transport, iteration, timeline, geometry, height, settings, concert, pending, bursts, impact, demo, through]);
  useLayoutEffect(() => {
    if (!demo) return;
    tracks.set(playback?.tracks ?? {});
    pending.set({ items: playback?.pending ?? [], seq: 0, window: recording });
  }, [demo, playback, tracks, pending, iteration, feed, recording]);

  const posing = active || (demo && phase === 'PAUSED');
  const down = posing ? (snapshot.pressed ?? snapshot.held).filter(p => !snapshot.wrong.includes(p)).join(',') : '';
  const held = useMemo(() => down ? down.split(',').map(Number) : [], [down]);
  const pedal = posing ? snapshot.held.filter(p => !held.includes(p) && !snapshot.wrong.includes(p)).join(',') : '';
  const resonating = useMemo(() => pedal ? pedal.split(',').map(Number) : [], [pedal]);
  useLayoutEffect(() => {
    hold.set(held.length ? 0.35 + 0.65 * Math.min(1, snapshot.holdProgress ?? 0.5) : 0);
  }, [hold, held, snapshot.holdProgress]);

  useEffect(() => {
    callback.setActive(runClock);
    return () => callback.setActive(false);
  }, [callback, runClock]);
  const scene = useMemo<ConcertScene | undefined>(() => settings && ({
    settings, effect: selectedEffect(settings), sceneMs, positionMs, bursts, impact, hold,
    moving: moving || (demo && phase === 'PAUSED'), attacks, admitted, held, resonating,
  }), [settings, sceneMs, positionMs, bursts, impact, hold, moving, demo, phase, attacks, admitted, held, resonating]);
  const windowPosition = time.beatAt(base.position);
  return { playhead, scene, sceneMs, positionMs, windowPosition, rate: base.rate, voices, travel,
    muted: decisions.iteration === iteration ? decisions.muted : empty };
}
