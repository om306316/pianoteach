import type { InputEvent, Song } from '../contracts';

export const checks = {
  notes: { name: 'Find notes', pitches: [60, 64], hint: 'Find middle C, then E above it.' },
  rhythm: { name: 'Keep a pulse', pitches: [60, 60, 60, 60], hint: 'Replay the beat, then repeat four even taps at 80 BPM. Lift between taps.' },
  right: { name: 'Right-hand pattern', pitches: [60, 62, 64, 67], hint: 'Use your right hand. Play the notes in order.' },
  left: { name: 'Left-hand pattern', pitches: [55, 52, 50, 48], hint: 'Use your left hand. Play the notes in order.' },
  chords: { name: 'Build a chord', pitches: [60, 64, 67], hint: 'Play a C major triad in root position, starting on C4.' },
  reading: { name: 'Read the staff', pitches: [67], hint: 'Play the written note in treble clef.' },
};

export type Skill = keyof typeof checks;

export const readingExercise: Song = {
  id: 'reading-check', title: 'Read the staff', tempo: 80, timeSignature: { numerator: 4, denominator: 4 },
  sourceType: 'manual', totalMeasures: 1, metadata: {},
  tracks: [{
    id: 'treble', name: 'Treble', hand: 'right',
    clefs: [{ startBeat: 0, measure: 1, sign: 'G', line: 2 }],
    notes: [{
      id: 'reading-target', midiNote: checks.reading.pitches[0], startBeat: 0, measure: 1, durationBeats: 4, velocity: 80,
    }],
  }],
};

export type Trial = {
  held: number[];
  step: number;
  lastMs?: number;
  outcome?: 'pass' | 'retry';
};

export function evaluate(skill: Skill, trial: Trial, event: InputEvent): Trial {
  if (event.eventType === 'pedal') return trial;
  const pitch = event.midiNote;
  if (event.eventType === 'note_off' || !event.velocity) {
    return { ...trial, held: trial.held.filter(n => n !== pitch) };
  }
  if (trial.outcome || trial.held.includes(pitch)) return trial;
  const now = event.timestampMs;
  const held = [...trial.held, pitch];
  const target = checks[skill].pitches;
  const chord = skill === 'chords';
  const match = chord ? event.source !== 'microphone' && target.includes(pitch) : pitch === target[trial.step];
  const onBeat = skill !== 'rhythm' || trial.lastMs === undefined || Math.abs(now - trial.lastMs - 750) <= 160;
  if (!match || !onBeat) return { held, step: 0, outcome: 'retry' };
  const step = chord ? held.length : trial.step + 1;
  return { held, step, lastMs: now, outcome: step === target.length ? 'pass' : undefined };
}
