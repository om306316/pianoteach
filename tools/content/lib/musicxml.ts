// Minimal MusicXML (partwise) writer for KeyFlow's own simplified arrangements. Every part is
// monophonic, so the output is easy to audit and always parses with src/music.
const DIV = 24;
const VALUES: [number, string, number][] = [
  [96, 'whole', 0], [72, 'half', 1], [48, 'half', 0], [36, 'quarter', 1], [24, 'quarter', 0],
  [18, 'eighth', 1], [12, 'eighth', 0], [9, '16th', 1], [6, '16th', 0], [3, '32nd', 0],
];
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURAL_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARPS: [string, number][] = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
const FLATS: [string, number][] = [['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]];
const MAJOR_TONICS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const MINOR_TONICS = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#'];
// Order in which sharps and flats are added to a key signature.
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

export interface WNote {
  start: number;
  duration: number;
  pitch: number;
}

export interface WPart {
  id: string;
  name: string;
  clef: 'G' | 'F';
  notes: WNote[];
}

export interface WScore {
  title: string;
  composer: string;
  rights: string;
  encodingNote: string;
  keyFifths: number;
  mode: 'major' | 'minor';
  beats: number;
  beatType: number;
  tempo: number;
  pickupBeats: number;
  measures: number;
  parts: WPart[];
}

export function keyFifths(key: string | undefined): { fifths: number; mode: 'major' | 'minor' } {
  const m = key?.match(/^([A-G][#b]?) (major|minor)$/);
  if (!m) return { fifths: 0, mode: 'major' };
  const index = (m[2] === 'major' ? MAJOR_TONICS : MINOR_TONICS).indexOf(m[1]);
  return { fifths: index < 0 ? 0 : index - 7, mode: m[2] as 'major' | 'minor' };
}

function keyAlter(step: string, fifths: number): number {
  if (fifths > 0) return SHARP_ORDER.slice(0, fifths).includes(step) ? 1 : 0;
  if (fifths < 0) return FLAT_ORDER.slice(0, -fifths).includes(step) ? -1 : 0;
  return 0;
}

function spell(midi: number, fifths: number, mode: string): { step: string; alter: number; octave: number } {
  const pc = midi % 12;
  let [step, alter] = (fifths < 0 ? FLATS : SHARPS)[pc];
  // Prefer the key's own spelling for scale degrees (for example F# in G major or Gb in Db major).
  for (const letter of LETTERS) {
    if (NATURAL_PC[letter] + keyAlter(letter, fifths) === pc) {
      step = letter;
      alter = keyAlter(letter, fifths);
    }
  }
  if (mode === 'minor') {
    const tonic = MINOR_TONICS[fifths + 7];
    const tonicPc = (NATURAL_PC[tonic[0]] + (tonic[1] === '#' ? 1 : tonic[1] === 'b' ? -1 : 0) + 12) % 12;
    const letterIndex = LETTERS.indexOf(tonic[0]);
    // Raised 7th (leading tone) and raised 6th of the minor scale.
    for (const [degree, offset] of [[11, 6], [9, 5]] as const) {
      if (pc === (tonicPc + degree) % 12) {
        const letter = LETTERS[(letterIndex + offset) % 7];
        const diff = ((pc - NATURAL_PC[letter] + 18) % 12) - 6;
        if (Math.abs(diff) <= 1) {
          step = letter;
          alter = diff;
        }
      }
    }
  }
  let octave = Math.floor(midi / 12) - 1;
  if (step === 'C' && alter < 0) octave += 1;
  if (step === 'B' && alter > 0) octave -= 1;
  return { step, alter, octave };
}

function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function pieces(ticks: number): [number, string, number][] {
  const out: [number, string, number][] = [];
  let left = ticks;
  while (left > 0) {
    const value = VALUES.find(v => v[0] <= left);
    if (!value) throw new Error(`Cannot notate a duration of ${left} ticks.`);
    out.push(value);
    left -= value[0];
  }
  return out;
}

const tick = (beats: number) => {
  const t = beats * DIV;
  if (Math.abs(t - Math.round(t)) > 1e-6) throw new Error(`Beat ${beats} is off the 1/${DIV} grid.`);
  return Math.round(t);
};

function noteXml(
  ticks: number, type: string, dots: number, pitch: ReturnType<typeof spell> | undefined,
  tie: { start: boolean; stop: boolean }, accidental: string | undefined,
): string {
  const lines = ['<note>'];
  if (pitch) {
    lines.push(`<pitch><step>${pitch.step}</step>${pitch.alter ? `<alter>${pitch.alter}</alter>` : ''}<octave>${pitch.octave}</octave></pitch>`);
  } else lines.push('<rest/>');
  lines.push(`<duration>${ticks}</duration>`);
  if (tie.stop) lines.push('<tie type="stop"/>');
  if (tie.start) lines.push('<tie type="start"/>');
  lines.push('<voice>1</voice>', `<type>${type}</type>`, '<dot/>'.repeat(dots));
  if (accidental) lines.push(`<accidental>${accidental}</accidental>`);
  if (tie.start || tie.stop) {
    lines.push('<notations>');
    if (tie.stop) lines.push('<tied type="stop"/>');
    if (tie.start) lines.push('<tied type="start"/>');
    lines.push('</notations>');
  }
  lines.push('</note>');
  return lines.filter(Boolean).join('');
}

export function writeMusicXml(score: WScore): string {
  const bar = tick(score.beats * 4 / score.beatType);
  const pickup = tick(score.pickupBeats);
  const lengths = [...(pickup ? [pickup] : []), ...Array(score.measures).fill(bar)] as number[];
  const total = lengths.reduce((a, b) => a + b, 0);
  const parts = score.parts.map((part, p) => {
    const notes = part.notes.map(n => ({ start: tick(n.start), end: tick(n.start + n.duration), pitch: n.pitch }))
      .sort((a, b) => a.start - b.start);
    for (let i = 1; i < notes.length; i++) {
      if (notes[i].start < notes[i - 1].end) throw new Error(`Part ${part.name} has overlapping notes at tick ${notes[i].start}.`);
    }
    if (notes.length && notes[notes.length - 1].end > total) throw new Error(`Part ${part.name} runs past the final bar.`);
    const out: string[] = [];
    let origin = 0;
    lengths.forEach((length, m) => {
      const number = pickup ? m : m + 1;
      const first = m === 0;
      out.push(`<measure number="${number}"${pickup && first ? ' implicit="yes"' : ''}>`);
      if (first) {
        out.push(`<attributes><divisions>${DIV}</divisions><key><fifths>${score.keyFifths}</fifths><mode>${score.mode}</mode></key>`
          + `<time><beats>${score.beats}</beats><beat-type>${score.beatType}</beat-type></time>`
          + `<clef><sign>${part.clef}</sign><line>${part.clef === 'G' ? 2 : 4}</line></clef></attributes>`);
        if (p === 0) {
          out.push(`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>`
            + `<per-minute>${score.tempo}</per-minute></metronome></direction-type><sound tempo="${score.tempo}"/></direction>`);
        }
      }
      const state = new Map<string, number>();
      let cursor = origin;
      const end = origin + length;
      const rest = (until: number) => {
        let gap = until - cursor;
        if (gap === length) {
          out.push(`<note><rest measure="yes"/><duration>${gap}</duration><voice>1</voice></note>`);
          cursor = until;
          return;
        }
        for (const [ticks, type, dots] of pieces(gap)) {
          out.push(noteXml(ticks, type, dots, undefined, { start: false, stop: false }, undefined));
          gap -= ticks;
        }
        cursor = until;
      };
      for (const n of notes) {
        if (n.end <= origin || n.start >= end) continue;
        const start = Math.max(n.start, origin);
        const stop = Math.min(n.end, end);
        if (start > cursor) rest(start);
        const spelled = spell(n.pitch, score.keyFifths, score.mode);
        const keyName = `${spelled.step}${spelled.octave}`;
        const expected = state.get(keyName) ?? keyAlter(spelled.step, score.keyFifths);
        const accidental = spelled.alter !== expected
          ? { '-1': 'flat', '0': 'natural', '1': 'sharp' }[String(spelled.alter) as '-1' | '0' | '1'] : undefined;
        state.set(keyName, spelled.alter);
        const chunks = pieces(stop - start);
        chunks.forEach(([ticks, type, dots], i) => {
          const tie = { start: i < chunks.length - 1 || n.end > end, stop: i > 0 || n.start < origin };
          out.push(noteXml(ticks, type, dots, spelled, tie, i === 0 && n.start >= origin ? accidental : undefined));
        });
        cursor = stop;
      }
      if (cursor < end) rest(end);
      out.push('</measure>');
      origin = end;
    });
    return `<part id="${part.id}">\n${out.join('\n')}\n</part>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
<work><work-title>${escape(score.title)}</work-title></work>
<identification><creator type="composer">${escape(score.composer)}</creator><rights>${escape(score.rights)}</rights>`
    + `<encoding><software>KeyFlow content tools</software><encoding-description>${escape(score.encodingNote)}</encoding-description></encoding></identification>
<part-list>${score.parts.map(p => `<score-part id="${p.id}"><part-name>${escape(p.name)}</part-name></score-part>`).join('')}</part-list>
${parts.join('\n')}
</score-partwise>
`;
}
