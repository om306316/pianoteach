import { type InputEvent } from '../contracts';

export function emptyTrace() {
  return {
    keys: new Map<string, number>(), pedals: new Set<number>(), tested: new Set<number>(),
    ages: [] as number[], last: null as InputEvent | null, velocity: null as number | null,
    peak: 0, pedalSeen: false,
  };
}

export function observe(trace: ReturnType<typeof emptyTrace>, event: InputEvent, receivedAt: number) {
  trace.last = event;
  if (event.eventType === 'pedal') {
    trace.pedalSeen = true;
    if (event.down) trace.pedals.add(event.channel);
    else trace.pedals.delete(event.channel);
    return;
  }
  const key = `${event.channel ?? 0}:${event.midiNote}`;
  if (event.eventType === 'note_off' || event.velocity === 0) {
    trace.keys.delete(key);
    return;
  }
  trace.keys.set(key, event.midiNote);
  trace.tested.add(event.midiNote);
  trace.peak = Math.max(trace.peak, new Set(trace.keys.values()).size);
  if (event.source === 'midi') trace.velocity = event.velocity;
  if (event.source !== 'touch' && receivedAt >= event.timestampMs) {
    trace.ages.push(receivedAt - event.timestampMs);
    if (trace.ages.length > 64) trace.ages.shift();
  }
}

export function delaySummary(ages: readonly number[]) {
  if (!ages.length) return null;
  const sorted = [...ages].sort((a, b) => a - b);
  return {
    median: median(sorted),
    p95: Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1]),
  };
}

function median(sorted: number[]) {
  const i = Math.floor(sorted.length / 2);
  return Math.round((sorted[i] + sorted[sorted.length - 1 - i]) / 2);
}

// Pulses are 800 ms apart. Reject ambiguous taps instead of treating a double
// strike or missed beat as a large device delay.
export function estimateOffset(pulses: readonly number[], taps: readonly number[]) {
  const offsets: number[] = [];
  for (const beat of pulses.slice(2)) {
    const nearby = taps.filter(t => Math.abs(t - beat) <= 350);
    if (nearby.length === 1) offsets.push(nearby[0] - beat);
  }
  return offsets.length < 4 ? null : median(offsets.sort((a, b) => a - b));
}
