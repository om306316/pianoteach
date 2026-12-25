import type { SongNote, SongTrack } from '../contracts/music';
import {
  byBeat, check, COMMON_TIME, MAX_MEASURES, MAX_NOTES, measureLength,
  type KeyChange, type Measure, type Meter, type MeterChange, type TempoChange,
} from './common';

type EventOf<K extends 'rests' | 'clefs' | 'pedals' | 'programChanges'> = NonNullable<SongTrack[K]>[number];
export interface PartBar {
  notes: (Omit<SongNote, 'id' | 'measure'> & { startsTie: boolean; endsTie: boolean })[];
  rests: Omit<EventOf<'rests'>, 'measure'>[];
  clefs: Omit<EventOf<'clefs'>, 'measure'>[];
  pedals: EventOf<'pedals'>[];
  programs: EventOf<'programChanges'>[];
}

export interface WrittenBar {
  label?: string;
  implicit: boolean;
  gap: boolean;
  span: number;
  parts: PartBar[];
  tempos: TempoChange[];
  meters: MeterChange[];
  keys: KeyChange[];
  repeatStart?: boolean;
  repeatEnd?: number;
  endings?: number[];
  endingStop?: boolean;
}

function playingOrder(bars: WrittenBar[], warnings: Set<string>): number[] {
  let endings: number[] | undefined;
  for (const bar of bars) {
    if (bar.gap) endings = undefined;
    endings = bar.endings ?? endings;
    bar.endings = endings;
    if (bar.endingStop) endings = undefined;
  }

  const order: number[] = [];
  const repeats: { first: number; pass: number }[] = [];
  let previousPass = 1;
  let section = 0;
  let steps = 0;
  for (let i = 0; i < bars.length;) {
    check(++steps <= 2 * MAX_MEASURES && order.length < MAX_MEASURES, 'Too many repeated measures.');
    const bar = bars[i];
    if (bar.gap && repeats.at(-1)?.first !== i) {
      repeats.length = 0;
      previousPass = 1;
      section = i;
    }
    if (bar.repeatStart && repeats.at(-1)?.first !== i) {
      check(repeats.length < 8, 'Too many nested repeats.');
      repeats.push({ first: i, pass: 1 });
    }
    if (!bar.endings) previousPass = 1;
    const frame = repeats.at(-1);
    const pass = frame?.pass ?? previousPass;
    if (!bar.endings || bar.endings.includes(pass)) order.push(i);
    // Even a skipped first ending can contain the backward repeat sign.
    if (bar.repeatEnd) {
      const repeat = frame ?? { first: section, pass: 1 };
      if (repeat.pass < bar.repeatEnd) {
        if (!frame) repeats.push(repeat);
        repeat.pass++;
        i = repeat.first;
        continue;
      }
      previousPass = repeat.pass;
      repeats.pop();
      section = i + 1;
    }
    i++;
  }
  if (repeats.length) warnings.add('An incomplete repeat was played once. Check the selected measures.');
  return order;
}

function append<T extends { startBeat: number }>(events: T[], value: T) {
  if (events.at(-1)?.startBeat === value.startBeat) events.pop();
  events.push(value);
  check(events.length <= 10_000, 'Too many changes in the score. Import a shorter section.');
}

export function arrange(bars: WrittenBar[], tracks: SongTrack[], warnings: Set<string>) {
  let meter: Meter = COMMON_TIME;
  let tempo = 120;
  let key: string | undefined;
  const written = bars.map((bar, i) => {
    bar.meters.sort(byBeat);
    bar.tempos.sort(byBeat);
    bar.keys.sort(byBeat);
    if (bar.meters[0]?.startBeat === 0) meter = bar.meters[0];
    if (bar.tempos[0]?.startBeat === 0) tempo = bar.tempos[0].tempo;
    if (bar.keys[0]?.startBeat === 0) key = bar.keys[0].keySignature;
    const nominal = measureLength(meter);
    const short = bar.span > 0 && bar.span < nominal - 1e-7;
    const pickup = i === 0 && short;
    const meterMismatch = !bar.implicit && !pickup && (short || bar.span > nominal + 1e-7)
      ? { importedBeats: bar.span, expectedBeats: nominal } : undefined;
    if (meterMismatch) {
      warnings.add('Some measures did not match the meter at import. Compare their rhythms to the original.');
    }
    const duration = bar.span && (bar.implicit || pickup) ? bar.span : Math.max(nominal, bar.span);
    const state = { meter, tempo, key, duration, pickup, meterMismatch };
    meter = bar.meters.at(-1) ?? meter;
    tempo = bar.tempos.at(-1)?.tempo ?? tempo;
    key = bar.keys.at(-1)?.keySignature ?? key;
    return state;
  });

  const measures: Measure[] = [];
  const tempoChanges: TempoChange[] = [];
  const timeSignatureChanges: MeterChange[] = [];
  const keyChanges: KeyChange[] = [];
  const ties = new Map<string, SongNote>();
  let startBeat = 0;
  let last = -1;
  let noteCount = 0;
  let events = 0;
  for (const index of playingOrder(bars, warnings)) {
    const bar = bars[index];
    const state = written[index];
    const measure = measures.length + 1;
    if (bar.gap) {
      if (ties.size) warnings.add('Ties across skipped pages were not joined.');
      ties.clear();
    }
    if (index <= last) {
      // Restore the state at the start of the printed passage, not the state
      // at its backward repeat sign.
      append(tempoChanges, { startBeat, tempo: state.tempo });
      append(timeSignatureChanges, { ...state.meter, startBeat });
      if (state.key) append(keyChanges, { startBeat, keySignature: state.key });
    }
    last = index;
    measures.push({
      measure, startBeat, durationBeats: state.duration, label: bar.label,
      repeatStart: bar.repeatStart, repeatEnd: bar.repeatEnd,
      meterMismatch: state.meterMismatch,
    });
    for (const e of bar.tempos) append(tempoChanges, { ...e, startBeat: startBeat + e.startBeat });
    for (const e of bar.meters) append(timeSignatureChanges, { ...e, startBeat: startBeat + e.startBeat });
    for (const e of bar.keys) append(keyChanges, { ...e, startBeat: startBeat + e.startBeat });

    bar.parts.forEach((part, t) => {
      const track = tracks[t];
      events += part.notes.length + part.rests.length + part.clefs.length + part.pedals.length + part.programs.length;
      check(events <= 250_000, 'Too many events after repeats. Import a shorter section.');
      for (const e of part.rests) (track.rests ??= []).push({ ...e, measure, startBeat: startBeat + e.startBeat });
      for (const e of part.clefs) (track.clefs ??= []).push({ ...e, measure, startBeat: startBeat + e.startBeat });
      for (const e of part.pedals) (track.pedals ??= []).push({ ...e, startBeat: startBeat + e.startBeat });
      for (const e of part.programs) (track.programChanges ??= []).push({ ...e, startBeat: startBeat + e.startBeat });
      for (const { startsTie, endsTie, ...note } of part.notes) {
        const at = startBeat + note.startBeat;
        const tieId = `${t}:${note.staff ?? 1}:${note.voice ?? '1'}:${note.midiNote}`;
        const previous = ties.get(tieId);
        if (endsTie && previous && Math.abs(previous.startBeat + previous.durationBeats - at) < 1e-7) {
          previous.durationBeats += note.durationBeats;
          previous.tied = true;
          if (!startsTie) ties.delete(tieId);
          continue;
        }
        if (endsTie || previous) warnings.add('Some ties are incomplete. Check held notes.');
        ties.delete(tieId);
        check(++noteCount <= MAX_NOTES, 'Too many notes after repeats. Import a shorter section.');
        const played = { ...note, id: `n${noteCount}`, measure, startBeat: at };
        track.notes.push(played);
        if (startsTie) ties.set(tieId, played);
      }
    });
    startBeat += state.duration;
  }
  if (ties.size) warnings.add('Some ties are incomplete. Check held notes.');
  for (const track of tracks) {
    track.notes.sort(byBeat);
    track.rests?.sort(byBeat);
    track.clefs?.sort(byBeat);
    track.pedals?.sort(byBeat);
    track.programChanges?.sort(byBeat);
  }
  check(measures.length > 0, 'No playable measures in this score.');
  const initial = written[0];
  return {
    tempo: initial.tempo, keySignature: initial.key,
    timeSignature: { numerator: initial.meter.numerator, denominator: initial.meter.denominator },
    pickupBeats: initial.pickup ? initial.duration : undefined,
    tracks, measures, totalMeasures: measures.length, tempoChanges, timeSignatureChanges, keyChanges,
  };
}
