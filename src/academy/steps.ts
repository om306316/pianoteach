import type { Hand, Song, SongNote, SongTrack } from '../contracts';

// Compact notation for original KeyFlow Academy drills. One string per bar, tokens separated by spaces:
//   PITCHES:DURATION[:FINGERS]
// PITCHES is `r` (rest) or note names joined by `+` (C4, F#4, Bb3; middle C is C4).
// DURATION is w, h, q, e or s (whole to sixteenth), with `.` for a dotted value and `~` for a tie into the next note.
// FINGERS are 1–5, one per pitch, joined by `+`.
// Every bar must fill the meter exactly; both hands must have the same number of bars.

export interface StepsSpec {
  tempo: number;
  meter: readonly [number, number];
  key: string;
  right?: readonly string[];
  left?: readonly string[];
  dynamics?: readonly Dynamic[];
  pedal?: boolean;
}

export type Dynamic = 'pp' | 'p' | 'mp' | 'mf' | 'f';

const levels: Record<Dynamic, number> = { pp: 30, p: 42, mp: 58, mf: 76, f: 96 };
const values: Record<string, number> = { w: 4, h: 2, q: 1, e: 0.5, s: 0.25 };
const written = new Set([0.25, 0.375, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6]);
const letters: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const sharps = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const flats = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
const fifths: Record<string, number> = {
  'C major': 0, 'A minor': 0, 'G major': 1, 'E minor': 1, 'D major': 2, 'B minor': 2, 'A major': 3,
  'F# minor': 3, 'F major': -1, 'D minor': -1, 'Bb major': -2, 'G minor': -2,
};

export interface Pitch { midiNote: number; letter: string; octave: number; alter: number; spelling: string }

export function parsePitch(text: string): Pitch {
  const match = /^([A-G])(#|b)?(-?\d)$/.exec(text);
  if (!match) throw new SyntaxError(`Unknown note name "${text}". Use names such as C4, F#3 or Bb4.`);
  const [, letter, accidental, octaveText] = match;
  const octave = Number(octaveText);
  const alter = accidental === '#' ? 1 : accidental === 'b' ? -1 : 0;
  const midiNote = (octave + 1) * 12 + letters[letter] + alter;
  if (midiNote < 21 || midiNote > 108) throw new RangeError(`${text} is outside an 88-key piano.`);
  return { midiNote, letter, octave, alter, spelling: text };
}

function keyAlterations(key: string): Map<string, number> {
  const count = fifths[key];
  if (count === undefined) throw new RangeError(`Unsupported key signature "${key}".`);
  const map = new Map<string, number>();
  for (let i = 0; i < Math.abs(count); i++) map.set(count > 0 ? sharps[i] : flats[i], count > 0 ? 1 : -1);
  return map;
}

interface Token { pitches: Pitch[]; beats: number; fingers: number[]; tied: boolean }

function parseToken(text: string): Token {
  const [pitchText, durationText, fingerText, extra] = text.split(':');
  if (!pitchText || !durationText || extra !== undefined) throw new SyntaxError(`Malformed step "${text}".`);
  const tied = durationText.endsWith('~');
  const core = tied ? durationText.slice(0, -1) : durationText;
  const dotted = core.endsWith('.');
  const base = values[dotted ? core.slice(0, -1) : core];
  if (base === undefined) throw new SyntaxError(`Unknown duration "${durationText}" in "${text}".`);
  const beats = dotted ? base * 1.5 : base;
  const pitches = pitchText === 'r' ? [] : pitchText.split('+').map(parsePitch);
  if (!pitches.length && (tied || fingerText)) throw new SyntaxError(`A rest takes no tie or fingering: "${text}".`);
  const fingers = fingerText ? fingerText.split('+').map(Number) : [];
  if (fingerText && (fingers.length !== pitches.length || fingers.some(f => !Number.isInteger(f) || f < 1 || f > 5))) {
    throw new SyntaxError(`Give one finger from 1 to 5 for each pitch in "${text}".`);
  }
  if (new Set(pitches.map(p => p.midiNote)).size !== pitches.length) throw new SyntaxError(`Repeated key in "${text}".`);
  return { pitches, beats, fingers, tied };
}

export function stepsSong(id: string, title: string, spec: StepsSpec, metadata: Song['metadata']): Song {
  const [numerator, denominator] = spec.meter;
  const length = numerator * 4 / denominator;
  const parts = ([['right', spec.right], ['left', spec.left]] as const).filter(([, bars]) => bars?.length);
  if (!parts.length) throw new RangeError(`${id} has no bars.`);
  const totalMeasures = parts[0][1]!.length;
  if (parts.some(([, bars]) => bars!.length !== totalMeasures)) throw new RangeError(`${id}: both hands need the same number of bars.`);
  if (spec.dynamics && spec.dynamics.length !== totalMeasures) throw new RangeError(`${id}: give one dynamic per bar.`);
  const key = keyAlterations(spec.key);
  const twoHands = parts.length === 2;
  const tracks: SongTrack[] = [];
  for (const [hand, bars] of parts) {
    const right = hand === 'right';
    const channel = right ? 0 : 1;
    const staff = right ? 1 : 2;
    const notes: SongNote[] = [];
    const rests: NonNullable<SongTrack['rests']> = [];
    const pedals: NonNullable<SongTrack['pedals']> = [];
    let lastLevel: Dynamic | undefined;
    let silence = 0;
    for (const [bar, text] of bars!.entries()) {
      const measure = bar + 1;
      const level = spec.dynamics?.[bar] ?? 'mf';
      const barStart = bar * length;
      let startBeat = barStart;
      const state = new Map<string, number>();
      if (spec.pedal) {
        pedals.push({ startBeat: barStart + 0.25, down: true, channel });
        pedals.push({ startBeat: barStart + length, down: false, channel });
      }
      const tokens = text.trim().split(/\s+/).map(parseToken);
      for (const [i, token] of tokens.entries()) {
        if (!written.has(token.beats)) throw new RangeError(`${id} bar ${measure}: unsupported written duration.`);
        if (!token.pitches.length) {
          rests.push({ startBeat, measure, staff, durationBeats: token.beats });
          silence += token.beats;
        } else {
          const accent = startBeat === barStart || (denominator === 8 && startBeat === barStart + 1.5);
          for (const [j, pitch] of token.pitches.entries()) {
            const slot = `${pitch.letter}${pitch.octave}`;
            const expected = state.get(slot) ?? key.get(pitch.letter) ?? 0;
            state.set(slot, pitch.alter);
            const accidental = expected === pitch.alter ? undefined
              : pitch.alter > 0 ? 'sharp' : pitch.alter < 0 ? 'flat' : 'natural';
            notes.push({
              id: `${id}-${hand}-${measure}-${i}-${j}`, midiNote: pitch.midiNote, startBeat, durationBeats: token.beats,
              measure, hand: hand as Hand, staff, channel, fingering: token.fingers[j], spelling: pitch.spelling,
              velocity: levels[level] + (accent ? 5 : 0) - (!right && twoHands ? 10 : 0),
              dynamics: level !== lastLevel && !j ? level : undefined,
              accidental,
              dots: [0.375, 0.75, 1.5, 3, 6].includes(token.beats) ? 1 : undefined,
              tied: token.tied || undefined, restBefore: silence || undefined,
            });
          }
          lastLevel = level;
          silence = 0;
        }
        startBeat += token.beats;
      }
      if (Math.abs(startBeat - barStart - length) > 1e-9) {
        throw new RangeError(`${id} ${hand} bar ${measure} lasts ${startBeat - barStart} beats; ${numerator}/${denominator} needs ${length}.`);
      }
    }
    tracks.push({
      id: hand, name: right ? 'Right hand' : 'Left hand', instrument: 'Piano', program: 0,
      hand: hand as Hand, channel, notes, rests, pedals: spec.pedal ? pedals : undefined,
      clefs: [{ startBeat: 0, measure: 1, staff, sign: right ? 'G' : 'F', line: right ? 2 : 4 }],
    });
  }
  return {
    id, title, sourceType: 'manual', composer: 'KeyFlow',
    tempo: spec.tempo, timeSignature: { numerator, denominator }, keySignature: spec.key,
    totalMeasures, tracks,
    measures: Array.from({ length: totalMeasures }, (_, i) => ({ measure: i + 1, startBeat: i * length, durationBeats: length })),
    metadata,
  };
}
