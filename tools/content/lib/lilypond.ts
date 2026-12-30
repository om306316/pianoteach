// Minimal LilyPond reader for single-voice melodies written in \relative mode, as published on Wikimedia Commons.
// It understands only what such a file needs (notes, rests, durations, octave marks, \time, \key, \tempo) and
// throws on anything else, so a transcription can never silently drop or invent notes.

export interface LilyNote {
  start: number;
  duration: number;
  pitch: number;
  name: string;
}

export interface LilyScore {
  notes: LilyNote[];
  beats: number;
  beatType: number;
  key: string;
  // Quarter notes per minute from the \midi block, when present.
  tempo?: number;
  totalBeats: number;
  bars: number;
  language: string;
}

const STEP: Record<string, number> = { c: 0, d: 1, e: 2, f: 3, g: 4, a: 5, h: 6, b: 6 };
const PITCH_CLASS = [0, 2, 4, 5, 7, 9, 11];
const LETTER = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

// Note names of the "deutsch" language, which the Commons source uses (h = B natural, b = B flat).
const DEUTSCH: Record<string, { step: number; alter: number }> = {};
for (const letter of ['c', 'd', 'e', 'f', 'g', 'a', 'h']) {
  const step = STEP[letter];
  DEUTSCH[letter] = { step, alter: 0 };
  DEUTSCH[`${letter}is`] = { step, alter: 1 };
  DEUTSCH[`${letter}isis`] = { step, alter: 2 };
}
for (const letter of ['c', 'd', 'f', 'g']) {
  DEUTSCH[`${letter}es`] = { step: STEP[letter], alter: -1 };
  DEUTSCH[`${letter}eses`] = { step: STEP[letter], alter: -2 };
}
DEUTSCH.es = { step: 2, alter: -1 };
DEUTSCH.eses = { step: 2, alter: -2 };
DEUTSCH.as = { step: 5, alter: -1 };
DEUTSCH.ases = { step: 5, alter: -2 };
DEUTSCH.b = { step: 6, alter: -1 };
DEUTSCH.heses = { step: 6, alter: -2 };

function body(source: string, keyword: string): string {
  const start = source.search(new RegExp(`\\\\${keyword}\\b`));
  if (start < 0) throw new Error(`No \\${keyword} block in the LilyPond source.`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i);
  }
  throw new Error('Unbalanced braces in the LilyPond source.');
}

function keyName(name: string, mode: string): string {
  const spelled = DEUTSCH[name];
  if (!spelled) throw new Error(`Unsupported key "${name}".`);
  return `${LETTER[spelled.step]}${spelled.alter > 0 ? '#'.repeat(spelled.alter) : 'b'.repeat(-spelled.alter)} ${mode}`;
}

export function parseLilyPond(source: string): LilyScore {
  const language = source.match(/\\language\s+"(\w+)"/)?.[1] ?? 'nederlands';
  if (language !== 'deutsch') throw new Error(`Unsupported note-name language "${language}".`);
  if (!/\\relative\b/.test(source)) throw new Error('Only \\relative melodies are supported.');

  const midi = source.match(/\\tempo\s+(\d+)(\.*)\s*=\s*(\d+)/);
  const tempo = midi ? Number(midi[3]) * (4 / Number(midi[1])) * (2 - 2 ** -midi[2].length) : undefined;

  const relative = body(source, 'relative');
  const tokens = relative.match(/"[^"]*"|\\[A-Za-z]+|[^\s]+/g) ?? [];
  let beats = 4;
  let beatType = 4;
  let key = 'C major';
  let previous = 4 * 7;
  let beat = 0;
  let lastDuration = { value: 4, dots: 0 };
  const notes: LilyNote[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === '\\clef' || token === '\\bar') { i++; continue; }
    if (token === '\\break' || token === '\\pageBreak' || token === '|') continue;
    if (token === '\\time') {
      const m = tokens[++i]?.match(/^(\d+)\/(\d+)$/);
      if (!m) throw new Error('Unreadable \\time.');
      if (notes.length) throw new Error('Meter changes inside the melody are not supported.');
      beats = Number(m[1]);
      beatType = Number(m[2]);
      continue;
    }
    if (token === '\\key') {
      const tonic = tokens[++i];
      const mode = tokens[++i]?.replace('\\', '');
      if (mode !== 'major' && mode !== 'minor') throw new Error('Unreadable \\key.');
      key = keyName(tonic, mode);
      continue;
    }
    const m = token.match(/^(r|[a-h][a-z]*)([',]*)(\d+)?(\.*)$/);
    if (!m) throw new Error(`Unsupported LilyPond token "${token}".`);
    const [, name, marks, value, dots] = m;
    if (value !== undefined) lastDuration = { value: Number(value), dots: dots.length };
    else if (dots) lastDuration = { ...lastDuration, dots: dots.length };
    if (![1, 2, 4, 8, 16, 32].includes(lastDuration.value)) throw new Error(`Unsupported duration in "${token}".`);
    const duration = (4 / lastDuration.value) * (2 - 2 ** -lastDuration.dots);
    if (name !== 'r') {
      const spelled = DEUTSCH[name];
      if (!spelled) throw new Error(`Unsupported note name "${name}".`);
      let delta = (spelled.step - (previous % 7) + 7) % 7;
      if (delta > 3) delta -= 7;
      const step = previous + delta + 7 * ([...marks].filter(c => c === "'").length - [...marks].filter(c => c === ',').length);
      previous = step;
      notes.push({ start: beat, duration, pitch: 12 * (Math.floor(step / 7) + 1) + PITCH_CLASS[spelled.step] + spelled.alter, name: token });
    }
    beat += duration;
  }

  const barBeats = (beats * 4) / beatType;
  const bars = beat / barBeats;
  if (!Number.isInteger(bars)) throw new Error(`The melody is ${beat} beats long, which is not a whole number of ${beats}/${beatType} bars.`);
  return { notes, beats, beatType, key, tempo, totalBeats: beat, bars, language };
}
