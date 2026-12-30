import type { AudioPort, PlaybackClock } from '../src/contracts';
import type { NativeAudio } from '../modules/keyflow-audio/src/bridge';

// UI tests control the played-frame clock. They never emulate a synth with JS timers.
let sequence = 0;
export function mountedClock(this: Pick<AudioPort, 'nowMs' | 'silence' | 'play' | 'stop' | 'sustainKey' | 'releaseSustain'>): PlaybackClock {
  const origin = this.nowMs();
  return {
    generation: ++sequence,
    setClick() {},
    touch: (pitch, value) => value ? this.play(pitch, value, 0) : this.stop(pitch),
    sustainKey: pitch => this.sustainKey(pitch),
    releaseSustain: () => this.releaseSustain(),
    elapsedMs: stop => {
      const elapsed = this.nowMs() - origin;
      if (stop) this.silence();
      return elapsed;
    },
  };
}

export function scoreOutput(now: () => number, stopped?: () => void) {
  const touches: { generation: number; at: number; pitch: number; velocity: number }[] = [];
  const pedals: { generation: number; at: number; pitch: number | null }[] = [];
  const scores: {
    data: Float64Array; startMs: number; endMs: number; positionMs: number; loop: boolean; origin: number;
    beats: Float64Array; metronome: boolean;
  }[] = [];
  let running = false;
  const native: Pick<NativeAudio, 'startScore' | 'scoreElapsedMs' | 'setScoreClick' | 'scoreTouch' | 'sustain'> = {
    startScore(data, startMs, endMs, positionMs, loop, beats, metronome) {
      running = true;
      return scores.push({ data, startMs, endMs, positionMs, loop, origin: now(), beats, metronome });
    },
    setScoreClick(generation, enabled) {
      if (running && generation === scores.length) scores[generation - 1].metronome = enabled;
    },
    scoreTouch(generation, pitch, velocity) {
      if (running && generation === scores.length) {
        touches.push({ generation, at: now() - scores[generation - 1].origin, pitch, velocity });
      }
    },
    sustain(generation, pitch) {
      if (generation === (running ? scores.length : 0)) {
        pedals.push({ generation, at: now() - (running ? scores[generation - 1].origin : 0), pitch });
      }
    },
    scoreElapsedMs(generation, stop) {
      if (!running || generation !== scores.length) return -1;
      const elapsed = now() - scores[generation - 1].origin;
      if (stop) {
        running = false;
        stopped?.();
      }
      return elapsed;
    },
  };
  return { scores, native, touches, pedals };
}
