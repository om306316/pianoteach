import { between, type DisplayNote, type Staff, type Timeline } from './timeline';

const naturalSemitones = [0, 2, 4, 5, 7, 9, 11];
const pitchClass = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];

// Staff rows count diatonic half-spaces down from F5 or A3, not semitones.
export function notationPosition(note: DisplayNote) {
  const { midiNote, spelling, accidental, stave } = note;
  const letter = spelling?.trim().charAt(0).toUpperCase();
  const explicit = letter ? 'CDEFGAB'.indexOf(letter) : -1;
  const flat = /flat|^b|♭/i.test(accidental ?? '');
  const black = !naturalSemitones.includes(midiNote % 12);
  const degree = explicit >= 0 ? explicit : pitchClass[midiNote % 12] + (black && flat ? 1 : 0);
  const octave = Math.round((midiNote - naturalSemitones[degree]) / 12) - 1;
  const difference = midiNote - (12 * (octave + 1) + naturalSemitones[degree]);
  const alteration = difference < 0 ? '♭' : difference > 0 ? '♯'
    : /natural|^n$|♮/i.test(accidental ?? '') ? '♮' : '';
  const row = (stave === 'treble' ? 38 : 26) - (octave * 7 + degree);
  return { row, alteration, doubled: Math.abs(difference) === 2 };
}

export function scoreWindow(timeline: Timeline, beat: number, width: number) {
  const span = width >= 540 && timeline.endBeat > 4 ? 8 : width >= 255 ? 4 : 2;
  const last = timeline.notes.at(-1)?.startBeat ?? 0;
  const start = Math.floor(Math.min(last, Math.max(0, beat)) / span) * span;
  return { start, span };
}

// Performed MIDI onsets sit near, not on, the written grid.
const ONSET_TOLERANCE = 0.05;
const SECOND_OFFSET = 2.3;
// ScoreView.Head paints an ellipse and a centred stroke in staff units.
const HEAD_RADIUS = 1.18 + 0.36 / 2;
const voiceOnsets = new WeakMap<Timeline, Map<string, number[]>>();
const barStarts = new WeakMap<Timeline, number[]>();

function measureStarts(timeline: Timeline) {
  let list = barStarts.get(timeline);
  if (!list) {
    list = timeline.measures.map(m => m.startBeat).sort((a, b) => a - b);
    barStarts.set(timeline, list);
  }
  return list;
}

function onsetsByVoice(timeline: Timeline) {
  let onsets = voiceOnsets.get(timeline);
  if (!onsets) {
    onsets = new Map();
    for (const item of [...timeline.notes, ...timeline.rests]) {
      if (item.voice === undefined) continue;
      const key = `${item.staff ?? 1}:${item.voice}`;
      const list = onsets.get(key) ?? [];
      list.push(item.startBeat);
      onsets.set(key, list);
    }
    for (const list of onsets.values()) list.sort((a, b) => a - b);
    voiceOnsets.set(timeline, onsets);
  }
  return onsets;
}

function firstAfter(sorted: readonly number[], beat: number) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] <= beat) low = middle + 1;
    else high = middle;
  }
  return sorted[low];
}

/**
 * Notated value in quarter beats before dots and tuplets. A printed score's duration is its
 * written value. Estimated MIDI notation keeps the performed duration, so its value runs to the
 * voice's next note or rest, or the barline (a tie continues), rounded to a plain note value.
 */
export function writtenLength(timeline: Timeline, note: DisplayNote, estimated = false) {
  const dots = note.dots ?? 0;
  const scale = (note.tuplet ? note.tuplet.actual / note.tuplet.normal : 1) / (2 - 2 ** -dots);
  if (!estimated || note.voice === undefined) return note.durationBeats * scale;
  const after = note.startBeat + ONSET_TOLERANCE;
  const next = firstAfter(onsetsByVoice(timeline).get(`${note.staff ?? 1}:${note.voice}`) ?? [], after);
  const bar = firstAfter(measureStarts(timeline), after);
  const end = Math.min(next ?? Infinity, bar ?? Infinity, Math.max(timeline.endBeat, after));
  const value = (end - note.startBeat) * scale;
  return value > 0 ? 2 ** Math.round(Math.log2(value)) : note.durationBeats * scale;
}

export function layoutScore(
  timeline: Timeline, start: number, span: number, width: number, height: number, estimated = false,
) {
  const end = start + span;
  const notes = between(timeline.notes, start, end);
  const rests = between(timeline.rests, start, end);
  const staves = new Set<Staff>([...notes, ...rests].map(n => n.stave));
  if (!staves.size) staves.add('treble');
  const bounds: Record<Staff, { min: number; max: number }> = {
    treble: { min: -3, max: 11 }, bass: { min: -3, max: 11 },
  };
  const positions = notes.map(note => {
    const pos = notationPosition(note);
    const limits = bounds[note.stave];
    limits.min = Math.min(limits.min, pos.row - 2);
    limits.max = Math.max(limits.max, pos.row + 2);
    return { note, ...pos };
  });
  const rows = (staff: Staff) => bounds[staff].max - bounds[staff].min;
  const grand = staves.size === 2;
  const first = staves.has('treble') ? 'treble' : 'bass';
  const total = rows(first) + (grand ? rows('bass') + 2 : 0);
  const header = height < 80 ? 0 : 13;
  const unit = Math.min(Math.max(6, width / 120), 10, (height - header) / total);
  const origin = header + (height - header - unit * total) / 2;
  const top = (staff: Staff) => origin + unit *
    ((staff === 'bass' && grand ? rows('treble') + 2 : 0) - bounds[staff].min);
  const inset = Math.min(width * 0.36, Math.max(38, 8 + 13.6 * unit));
  const rightInset = Math.min(width * 0.36, Math.max(12, (SECOND_OFFSET + HEAD_RADIUS) * unit));
  const step = (width - inset - rightInset) / span;
  const xAt = (beat: number) => inset + (beat - start) * step;
  const prior = new Map<Staff, { beat: number; row: number; offset: boolean }>();
  const heads = positions.map(({ note, row, alteration, doubled }) => {
    const last = prior.get(note.stave);
    const offset = !!last && last.beat === note.startBeat && Math.abs(last.row - row) <= 1 && !last.offset;
    prior.set(note.stave, { beat: note.startBeat, row, offset });
    const x = xAt(note.startBeat) + (offset ? SECOND_OFFSET * unit : 0);
    const y = top(note.stave) + row * unit;
    const ledgers: number[] = [];
    for (let i = -2; i >= row; i -= 2) ledgers.push(top(note.stave) + i * unit);
    for (let i = 10; i <= row; i += 2) ledgers.push(top(note.stave) + i * unit);
    return { note, x, y, row, ledgers, alteration, doubled, length: writtenLength(timeline, note, estimated) };
  });
  return {
    width, height, start, span, step, inset, unit, header, heads, estimated,
    signature: timeline.signatureAt(start),
    systems: [...staves].map(stave => ({ stave, y: top(stave) })),
    measures: between(timeline.measures, start, end)
      .map(m => ({ label: m.label ?? String(m.measure), x: xAt(m.startBeat) - 3.7 * unit })),
    rests: rests.map(rest => ({
      x: xAt(rest.startBeat), y: top(rest.stave) + 4 * unit, length: rest.durationBeats,
    })),
  };
}

export type ScoreLayout = ReturnType<typeof layoutScore>;

export function nearestNote(page: ScoreLayout, x: number, y: number) {
  let id: string | undefined;
  let radius = Math.max(16, 3 * page.unit);
  for (const head of page.heads) {
    const distance = Math.hypot(head.x - x, head.y - y);
    if (distance < radius) {
      radius = distance;
      id = head.note.id;
    }
  }
  return id;
}
