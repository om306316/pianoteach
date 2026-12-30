import type { SongTrack } from '../contracts/music';
import type { PartBar, WrittenBar } from './arrangement';
import { byBeat, check, keyName, measureLength, type Meter } from './common';
import type { XmlElement } from './xml';

export interface Instrument {
  name?: string;
  program?: number;
  channel?: number;
}

export interface PartState {
  track: SongTrack;
  instruments: Map<string, Instrument>;
  divisions: number;
  staves: number;
  transpose: number;
  meter: Meter;
  dynamics?: string;
  velocity?: number;
}

function number(value: string | undefined, label: string): number {
  check(value && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value) && Number.isFinite(Number(value)),
    `Invalid or missing MusicXML ${label}.`);
  return Number(value);
}

function integer(value: string | undefined, label: string, min: number, max: number) {
  const n = number(value, label);
  check(Number.isInteger(n) && n >= min && n <= max, `Unsupported MusicXML ${label}.`);
  return n;
}

export function instrumentInfo(element: XmlElement): Instrument {
  const channel = element.text('midi-channel');
  const program = element.text('midi-program');
  return {
    channel: channel ? integer(channel, 'MIDI channel', 1, 16) - 1 : undefined,
    program: program ? integer(program, 'MIDI program', 1, 128) - 1 : undefined,
  };
}

function attributes(
  el: XmlElement, startBeat: number, state: PartState, bar: WrittenBar, part: PartBar,
) {
  if (el.get('divisions')) {
    state.divisions = number(el.text('divisions'), 'divisions');
    check(state.divisions > 0, 'MusicXML divisions must be positive.');
  }
  if (el.get('staves')) state.staves = integer(el.text('staves'), 'staff count', 1, 128);
  const transpose = el.get('transpose');
  if (transpose) {
    state.transpose = integer(transpose.text('chromatic'), 'transposition', -127, 127)
      + 12 * integer(transpose.text('octave-change') ?? '0', 'octave change', -10, 10);
  }
  const time = el.get('time');
  if (time) {
    const beats = time.all('beats');
    const types = time.all('beat-type');
    check(beats.length && beats.length === types.length, 'Export MusicXML with a regular time signature.');
    const units = types.map(t => integer(t.value, 'beat type', 1, 128));
    check(units.every(n => !(n & (n - 1))), 'Unsupported MusicXML beat type.');
    const denominator = Math.max(...units);
    const numerator = beats.reduce((sum, b, i) => sum + denominator / units[i] *
      b.value.split('+').reduce((s, n) => s + integer(n.trim(), 'beat count', 1, 128), 0), 0);
    check(numerator <= 128, 'Unsupported MusicXML time signature.');
    state.meter = { numerator, denominator };
    bar.meters.push({ startBeat, ...state.meter });
  }
  const key = el.get('key');
  if (key) {
    const fifths = integer(key.text('fifths'), 'key signature', -7, 7);
    bar.keys.push({ startBeat, keySignature: keyName(fifths, key.text('mode')) });
  }
  for (const clef of el.all('clef')) {
    const sign = clef.text('sign');
    check(sign, 'MusicXML clef is missing its sign.');
    part.clefs.push({
      startBeat, sign, staff: integer(clef.attr.number ?? '1', 'clef staff', 1, 128),
      line: clef.get('line') ? integer(clef.text('line'), 'clef line', 1, 128) : undefined,
    });
  }
}

const beatUnits: Record<string, number> = {
  breve: 8, whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125, '64th': 0.0625,
};

function direction(
  el: XmlElement, cursorTicks: number, state: PartState, bar: WrittenBar, part: PartBar, warnings: Set<string>,
) {
  const sound = el.tag === 'sound' ? el : el.get('sound');
  const directions = el.all('direction-type').flatMap(d => d.children);
  const offset = number(sound?.text('offset') ?? el.text('offset') ?? '0', 'direction offset');
  const startBeat = (cursorTicks + offset) / state.divisions;
  check(startBeat >= 0, 'A MusicXML direction starts before its measure.');
  const metronome = directions.find(d => d.tag === 'metronome');
  let tempo: number | undefined;
  if (sound?.attr.tempo) {
    tempo = number(sound.attr.tempo, 'tempo');
  } else if (metronome?.text('per-minute')) {
    const unit = beatUnits[metronome.text('beat-unit') ?? 'quarter'];
    const dots = metronome.all('beat-unit-dot').length;
    const bpm = Number(metronome.text('per-minute'));
    if (unit && Number.isFinite(bpm)) tempo = bpm * unit * (2 - 2 ** -dots);
    else warnings.add('A non-numeric metronome marking was not applied.');
  }
  if (tempo !== undefined) {
    check(tempo > 0 && tempo <= 1000, 'MusicXML tempo is outside the supported range.');
    bar.tempos.push({ startBeat, tempo });
  }
  if (sound?.attr.dacapo || sound?.attr.dalsegno || sound?.attr.tocoda) {
    warnings.add('D.C., D.S. and coda jumps are not expanded. Check the playback order.');
  }
  const dynamic = directions.find(d => d.tag === 'dynamics')?.children[0];
  if (dynamic) state.dynamics = dynamic.value || dynamic.tag;
  if (sound?.attr.dynamics) {
    state.velocity = Math.max(0, Math.min(127, Math.round(number(sound.attr.dynamics, 'dynamics') * 0.9)));
  }
  const pedal = directions.find(d => d.tag === 'pedal')?.attr.type;
  const damper = sound?.attr['damper-pedal'];
  const changePedal = (down: boolean) => part.pedals.push({ startBeat, down, channel: state.track.channel });
  if (pedal === 'change') {
    changePedal(false);
    changePedal(true);
  } else if (damper) changePedal(damper === 'yes' || Number(damper) >= 50);
  else if (pedal === 'stop' || pedal === 'discontinue') changePedal(false);
  else if (pedal === 'start' || pedal === 'resume') changePedal(true);
  for (const midi of sound?.all('midi-instrument') ?? []) {
    const info = instrumentInfo(midi);
    const channel = info.channel ?? state.track.channel;
    if (channel !== undefined && info.program !== undefined) {
      part.programs.push({ startBeat, channel, program: info.program });
    }
  }
}

const steps: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const accidentalOffsets: Record<string, number> = {
  sharp: 1, flat: -1, natural: 0, 'double-sharp': 2, 'sharp-sharp': 2, 'flat-flat': -2,
  'natural-sharp': 1, 'natural-flat': -1,
};

function noteheadEvidence(notations: XmlElement[], page?: number) {
  if (!page) return;
  const marks = notations.flatMap(n => n.all('other-notation')).filter(n => /^keyflow-head-v1(?:\s|$)/.test(n.value));
  if (!marks.length) return;
  const values = marks[0].value.split(/\s+/).slice(1);
  check(marks.length === 1 && values.length === 5, 'Invalid notehead evidence. Check the recognition export.');
  const [confidence, x, y, width, height] = values.map(v => number(v, 'notehead evidence'));
  return { confidence, region: { page, x, y, width, height } };
}

function pitched(el: XmlElement, pitch: XmlElement, state: PartState, page?: number) {
  const step = pitch.text('step');
  check(step && /^[A-G]$/.test(step), 'Invalid MusicXML pitch step.');
  const octave = integer(pitch.text('octave'), 'octave', -1, 9);
  const accidental = el.text('accidental');
  const alter = pitch.get('alter') ? integer(pitch.text('alter'), 'semitone alteration', -4, 4)
    : accidental ? accidentalOffsets[accidental] : 0;
  check(Number.isInteger(alter), 'Export MusicXML using whole semitone pitches.');
  // The pitch already includes alterations due to the key signature.
  const midiNote = 12 * (octave + 1) + steps[step] + alter + state.transpose;
  check(midiNote >= 0 && midiNote <= 127, 'MusicXML pitch is outside MIDI range.');
  const spelling = `${step}${(alter > 0 ? '#' : 'b').repeat(Math.abs(alter))}${octave}`;
  const notations = el.all('notations');
  const playbackTies = el.all('tie');
  const ties = playbackTies.length ? playbackTies : notations.flatMap(n => n.all('tied'));
  const finger = notations.find(n => n.get('technical'))?.get('technical')?.text('fingering');
  const articulations = notations.flatMap(n => n.get('articulations')?.children.map(a => a.tag) ?? []);
  const ratio = el.get('time-modification');
  const tuplet = ratio && {
    actual: integer(ratio.text('actual-notes'), 'tuplet ratio', 1, 4096),
    normal: integer(ratio.text('normal-notes'), 'tuplet ratio', 1, 4096),
  };
  const instrument = state.instruments.get(el.get('instrument')?.attr.id ?? '');
  return {
    midiNote, accidental, spelling, tuplet, channel: instrument?.channel ?? state.track.channel,
    velocity: state.velocity, dynamics: state.dynamics, dots: el.all('dot').length || undefined,
    fingering: finger && /^[1-5]$/.test(finger) ? Number(finger) : undefined,
    articulation: articulations.join(', ') || undefined,
    startsTie: ties.some(t => t.attr.type === 'start' || t.attr.type === 'continue'),
    endsTie: ties.some(t => t.attr.type === 'stop' || t.attr.type === 'continue'),
    ...noteheadEvidence(notations, page),
  };
}

export function readPartBar(
  measure: XmlElement, bar: WrittenBar, state: PartState, page: number | undefined, warnings: Set<string>,
) {
  const part: PartBar = { notes: [], rests: [], clefs: [], pedals: [], programs: [] };
  // Keep the cursor in source divisions. Accumulating 1/3 beat six times
  // otherwise splits a simultaneous attack at beat 2 into two practice gates.
  let cursorTicks = 0;
  let previous: number | undefined;
  for (const el of measure.children) {
    if (el.tag === 'attributes') {
      const divisions = state.divisions;
      const startBeat = cursorTicks / divisions;
      attributes(el, startBeat, state, bar, part);
      if (state.divisions !== divisions) cursorTicks = startBeat * state.divisions;
    } else if (el.tag === 'direction' || el.tag === 'sound') {
      direction(el, cursorTicks, state, bar, part, warnings);
    } else if (el.tag === 'backup' || el.tag === 'forward') {
      const length = number(el.text('duration'), 'cursor duration');
      check(length > 0, 'MusicXML cursor duration must be positive.');
      cursorTicks += el.tag === 'backup' ? -length : length;
      check(cursorTicks / state.divisions >= -1e-7, 'MusicXML backup crosses a barline.');
      cursorTicks = Math.max(0, cursorTicks);
      previous = undefined;
      bar.span = Math.max(bar.span, cursorTicks / state.divisions);
    } else if (el.tag === 'note') {
      if (el.get('grace')) {
        warnings.add('Grace notes are not timed practice events.');
        continue;
      }
      const rest = el.get('rest');
      const chord = el.get('chord');
      check(!chord || (previous !== undefined && !rest), 'MusicXML chord has no preceding note.');
      const startBeat: number = chord ? previous! : cursorTicks / state.divisions;
      const ticks = !el.get('duration') && rest?.attr.measure === 'yes' ? measureLength(state.meter) * state.divisions
        : number(el.text('duration'), 'note duration');
      const durationBeats = ticks / state.divisions;
      check(durationBeats > 0 && durationBeats <= 1_000_000, 'Invalid MusicXML note duration.');
      const staff = integer(el.text('staff') ?? '1', 'staff', 1, 128);
      const voice = el.text('voice') || '1';
      const position = { startBeat, durationBeats, staff, voice };
      const pitch = el.get('pitch');
      if (rest) {
        part.rests.push(position);
      } else if (el.get('unpitched') || el.get('cue')) {
        warnings.add('Unpitched or cue notes were omitted from piano practice.');
      } else {
        check(pitch, 'A MusicXML note is missing its pitch.');
        const hand = state.track.hand === 'left' || state.track.hand === 'right' ? state.track.hand
          : state.staves === 2 && staff <= 2 ? (staff === 1 ? 'right' : 'left') : undefined;
        if (hand && state.staves === 2 && state.track.hand !== hand) {
          warnings.add('Hands are suggested from the two staves. Check cross-staff passages.');
        }
        part.notes.push({ ...position, ...pitched(el, pitch, state, page), hand, sourcePage: page });
      }
      previous = rest ? undefined : startBeat;
      if (!chord) cursorTicks += ticks;
      bar.span = Math.max(bar.span, chord ? startBeat + durationBeats : cursorTicks / state.divisions);
    }
  }
  part.notes.sort(byBeat);
  return part;
}

export function barlines(measure: XmlElement, bars: WrittenBar[], index: number, warnings: Set<string>) {
  for (const line of measure.all('barline')) {
    const forward = line.get('repeat')?.attr.direction === 'forward';
    const backward = line.get('repeat')?.attr.direction === 'backward';
    const ending = line.get('ending');
    const start = forward || ending?.attr.type === 'start';
    const target = bars[index + (line.attr.location === 'right' && start ? 1
      : line.attr.location === 'left' && !start ? -1 : 0)];
    if (!target) {
      warnings.add('A repeat extends outside the imported pages.');
      continue;
    }
    if (forward) target.repeatStart = true;
    if (backward) target.repeatEnd = integer(line.get('repeat')?.attr.times ?? '2', 'repeat count', 1, 16);
    if (ending?.attr.type === 'start') {
      target.endings = ending.attr.number?.split(',').map(n => integer(n.trim(), 'ending', 1, 16));
    } else if (ending) target.endingStop = true;
  }
}
