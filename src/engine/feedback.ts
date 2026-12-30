import {
  metricsSchema, noteName, type InputSource, type LessonEvent, type Mistake, type SkillMetrics, type SongNote,
} from '../contracts';
import { clockEpsilonMs } from './timeline';

export interface Strike {
  attackId: string;
  event: LessonEvent;
  note: SongNote;
  key: string;
  actual: number;
  source: InputSource;
  velocity: number;
  time: number;
  length: number;
  deviation: number;
  tolerance: number;
}

const hits = () => ({ correct: 0, attempts: 0 });
const historyLimit = 128;

export function releaseWindow(length: number) {
  return Math.min(250, length / 4);
}

export function timingSpread(metrics: SkillMetrics) {
  const o = metrics.observations;
  const n = metrics.timing.attempts;
  if (n < 2 || o?.timingSquaredMs === undefined) return;
  return Math.sqrt(Math.max(0, o.timingSquaredMs / n - (o.timingSumMs / n) ** 2));
}

export class Feedback {
  private readonly data: Required<SkillMetrics> = {
    correct: 0, wrong: 0, missed: 0, extras: 0, wrongOctaves: 0, earlyReleases: 0, accuracy: 0,
    left: hits(), right: hits(), timing: hits(), chords: hits(), notes: {}, mistakes: [],
    observations: {
      velocityCount: 0, velocitySum: 0, velocityMin: 0, velocityMax: 0,
      timingSumMs: 0, timingAbsoluteMs: 0, holdCount: 0, holdMs: 0, shortfallMs: 0,
    },
  };
  private view?: SkillMetrics;

  constructor(previous?: SkillMetrics) {
    if (previous) {
      const copy = metricsSchema.parse(previous);
      this.data = { ...copy, observations: copy.observations ?? this.data.observations };
    }
  }

  snapshot(): SkillMetrics {
    if (!this.view) {
      const m = this.data;
      const total = m.correct + m.wrong + m.missed + m.extras;
      this.view = {
        ...m, accuracy: total ? 100 * m.correct / total : 0,
        left: { ...m.left }, right: { ...m.right }, timing: { ...m.timing }, chords: { ...m.chords },
        notes: { ...m.notes }, mistakes: m.mistakes.slice(), observations: { ...m.observations },
      };
    }
    return this.view;
  }

  private attempt(note: SongNote, correct: boolean, count = 1) {
    this.view = undefined;
    if (note.hand) {
      this.data[note.hand].attempts += count;
      if (correct) this.data[note.hand].correct += count;
    }
    const pitch = noteName(note.midiNote);
    const prev = this.data.notes[pitch] ?? hits();
    this.data.notes[pitch] = {
      attempts: prev.attempts + count, correct: prev.correct + (correct ? count : 0),
    };
  }

  private mistake(kind: Mistake['kind'], note: SongNote, actual?: number, deviationMs?: number, chord?: LessonEvent) {
    this.view = undefined;
    const list = this.data.mistakes;
    if (list.length === historyLimit) list.shift();
    list.push({
      kind, targetId: note.id, beat: note.startBeat, measure: note.measure, hand: note.hand,
      expected: chord ? chord.notes.map(n => n.midiNote) : [note.midiNote], actual, deviationMs,
    });
  }

  velocity(value: number) {
    this.view = undefined;
    const o = this.data.observations;
    o.velocityMin = o.velocityCount ? Math.min(o.velocityMin, value) : value;
    o.velocityMax = Math.max(o.velocityMax, value);
    o.velocityCount++;
    o.velocitySum += value;
  }

  private timing(note: SongNote, actual: number, deviation: number, within: boolean) {
    const m = this.data;
    const o = m.observations;
    // Don't fill in missing timing evidence when resuming an older or cloud checkpoint.
    if (!m.timing.attempts || o.timingSquaredMs !== undefined) {
      o.timingSquaredMs = (o.timingSquaredMs ?? 0) + deviation ** 2;
    }
    m.timing.attempts++;
    if (within) m.timing.correct++;
    else this.mistake('timing', note, actual, deviation);
    m.observations.timingSumMs += deviation;
    m.observations.timingAbsoluteMs += Math.abs(deviation);
  }

  correct(s: Strike) {
    this.data.correct++;
    this.attempt(s.note, true);
    this.timing(s.note, s.actual, s.deviation, Math.abs(s.deviation) <= s.tolerance + clockEpsilonMs);
  }

  late(note: SongNote, actual: number, deviation: number) {
    this.timing(note, actual, deviation, false);
  }

  wrong(note: SongNote, actual: number, deviation?: number) {
    this.data.wrong++;
    this.attempt(note, false);
    if (deviation !== undefined) {
      this.timing(note, actual, deviation, false);
    } else if ((actual - note.midiNote) % 12 === 0) {
      this.data.wrongOctaves++;
      this.mistake('octave', note, actual);
    } else {
      this.mistake('pitch', note, actual);
    }
  }

  extra(event: LessonEvent, actual: number) {
    this.data.extras++;
    this.mistake('extra', event.notes[0], actual, undefined, event);
  }

  hold(s: Strike, elapsed: number, strict: boolean, assessRelease = false) {
    this.view = undefined;
    const o = this.data.observations;
    o.holdCount++;
    o.holdMs += elapsed;
    const tolerance = assessRelease ? releaseWindow(s.length) : 0;
    const long = assessRelease && elapsed > s.length + tolerance + clockEpsilonMs;
    if (!long && elapsed + tolerance + clockEpsilonMs >= s.length) return;
    if (assessRelease) this.timing(s.note, s.actual, s.deviation, Math.abs(s.deviation) <= s.tolerance + clockEpsilonMs);
    if (strict) {
      this.data.wrong++;
      this.attempt(s.note, false);
    }
    if (long) {
      o.overholds = (o.overholds ?? 0) + 1;
      this.mistake('overhold', s.note, s.actual, elapsed - s.length);
      return 'long';
    }
    o.shortfallMs += s.length - elapsed;
    this.data.earlyReleases++;
    if (strict || (s.note.durationBeats > 1 && s.length - elapsed > s.tolerance)) {
      this.mistake('hold', s.note, s.actual, elapsed - s.length);
    }
    return 'short';
  }

  chord(correct: boolean, count = 1) {
    this.view = undefined;
    this.data.chords.attempts += count;
    if (correct) this.data.chords.correct += count;
  }

  timeout(event: LessonEvent, missing: SongNote) {
    this.chord(false);
    this.data.wrong++;
    this.attempt(missing, false);
    this.mistake('chord', missing, undefined, undefined, event);
  }

  miss(note: SongNote, event: LessonEvent, count = 1) {
    this.data.missed += count;
    this.attempt(note, false, count);
    this.mistake('miss', note, undefined, undefined, event);
  }

  // Account for a stalled loop without iterating once per skipped pass.
  missedPasses(events: readonly LessonEvent[], count: number) {
    let notes = 0;
    for (const event of events) {
      if (event.notes.length > 1) this.chord(false, count);
      for (const note of event.notes) {
        this.miss(note, event, count);
        notes++;
      }
    }
    for (let i = 1; i < Math.min(count, Math.ceil(historyLimit / notes)); i++) {
      for (const event of events) {
        for (const note of event.notes) this.mistake('miss', note, undefined, undefined, event);
      }
    }
  }
}
