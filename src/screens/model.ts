import { noteName, type Hand, type PracticeSession, type SkillMetrics, type Song } from '../contracts';
import type { DrillMetrics } from '../engine/drill';
import { passed } from '../engine/recommend';
import { resolveHand } from '../engine/timeline';

export const sources = {
  midi: 'MIDI', musicxml: 'MusicXML', pdf: 'PDF', audio: 'Recording', manual: 'Exercise',
};
export const recognition = { parsed: 'Parsed', review: 'Needs review', reviewed: 'Reviewed' };
export const levels = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
export const inputs = { midi: 'MIDI', microphone: 'Microphone', touch: 'Touch' };
export const views = { tiles: 'Falling notes', score: 'Score', both: 'Both', keyboard: 'Keyboard' };

export function bpm(value: number) {
  return String(Number(value.toFixed(2)) || value);
}

export function timeLabel(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (ms > 0 && seconds === 0) return '<1 sec';
  if (seconds < 60) return `${seconds} sec`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} sec` : ''}`;
  return `${Math.floor(seconds / 3600)} hr ${Math.floor((seconds % 3600) / 60)} min`;
}

export { measureLabel } from '../visuals/timeline';

export function describeSong(song: Song, tracks?: readonly string[]) {
  const hands = new Set<Hand>();
  let inferred = false;
  let unassigned = false;
  let low = Infinity;
  let high = -Infinity;
  let measures = song.totalMeasures ?? 1;
  // As in Demo, keep MIDI silence through end-of-track and any longer edited notes, not notation padding.
  const midi = song.sourceType === 'midi' && song.metadata.midi;
  let end = midi ? midi.durationTicks / midi.ticksPerQuarterNote : 0;
  let first = Infinity;
  for (const bar of song.measures ?? []) {
    if (!midi) end = Math.max(end, bar.startBeat + bar.durationBeats);
    measures = Math.max(measures, bar.measure);
  }
  for (const track of song.tracks) {
    if (tracks && !tracks.includes(track.id)) continue;
    for (const note of track.notes) {
      const hand = resolveHand(note, track, song);
      if (hand) {
        hands.add(hand);
        if (!note.hand && (!track.hand || track.hand === 'both')) inferred = true;
      } else unassigned = true;
      low = Math.min(low, note.midiNote);
      high = Math.max(high, note.midiNote);
      measures = Math.max(measures, note.measure);
      first = Math.min(first, note.startBeat);
      end = Math.max(end, note.startBeat + note.durationBeats);
    }
    for (const rest of track.rests ?? []) {
      measures = Math.max(measures, rest.measure);
      if (!midi) end = Math.max(end, rest.startBeat + rest.durationBeats);
    }
  }
  const range = low === Infinity ? '' : low === high ? noteName(low) : `${noteName(low)}–${noteName(high)}`;
  return { hands, inferred, unassigned, measures, range, low, high, outside: low < 36 || high > 96, end, first };
}

export function attempts(metrics: SkillMetrics) {
  return metrics.correct + metrics.wrong + metrics.missed + metrics.extras;
}

export function latestRuns(sessions: readonly PracticeSession[]) {
  const latest = new Map<string, PracticeSession>();
  const empty = new Map<string, PracticeSession>();
  for (const session of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id))) {
    if (latest.has(session.songId)) continue;
    if (session.completed || session.index || session.progress || attempts(session.metrics)) {
      latest.set(session.songId, session);
    } else if (!empty.has(session.songId)) empty.set(session.songId, session);
  }
  // Older saves could consist entirely of count-in time. Keep them as a fallback only.
  for (const [id, session] of empty) if (!latest.has(id)) latest.set(id, session);
  return latest;
}

export function pathState(curriculum: readonly Song[], recommended: Song | null, sessions: readonly PracticeSession[]) {
  const latest = latestRuns(sessions);
  const completed = new Set(sessions.filter(passed).map(s => s.songId));
  let through = 0;
  curriculum.forEach(({ id }, i) => {
    if (id === recommended?.id || latest.has(id)) through = i;
    if (completed.has(id)) through = i + 1;
  });
  const locked = new Set(curriculum.slice(through + 1).map(s => s.id));
  return { latest, completed, locked };
}

type Hits = SkillMetrics['left'];

export function percent(hits: Hits) {
  return hits.attempts ? `${Math.round(hits.correct * 100 / hits.attempts)}%` : 'Not measured';
}

export function masteredSkill(hits: Hits) {
  return hits.attempts >= 5 && hits.correct / hits.attempts >= 0.9;
}

function emptyHits(): Hits {
  return { attempts: 0, correct: 0 };
}

function add(target: Hits, value: Hits) {
  target.attempts += value.attempts;
  target.correct += value.correct;
}

// Local calendar midnights keep practice days intact when the UTC offset changes.
function midnight(date: Date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

function emptySummary() {
  return {
    duration: 0, total: emptyHits(), left: emptyHits(), right: emptyHits(), chords: emptyHits(),
    timing: emptyHits(), waitTiming: emptyHits(), unknownTiming: emptyHits(),
  };
}

type Summary = ReturnType<typeof emptySummary>;

// Sum counts before computing percentages: one short run must not outweigh a long one.
function summarize(days: Iterable<Summary>) {
  const result = emptySummary();
  for (const day of days) {
    result.duration += day.duration;
    for (const skill of ['total', 'left', 'right', 'chords', 'timing', 'waitTiming', 'unknownTiming'] as const) {
      add(result[skill], day[skill]);
    }
  }
  return result;
}

function period(days: Map<number, Summary>, today: Date, span: 7 | 30) {
  const stride = span === 7 ? 1 : 5;
  const current: Summary[] = [];
  const previous: Summary[] = [];
  const bars = Array.from({ length: span / stride }, (_, i) => {
    const offset = 1 - span + i * stride;
    const group: Summary[] = [];
    for (let d = offset; d < offset + stride; d++) {
      const day = days.get(midnight(today, d).getTime());
      const prior = days.get(midnight(today, d - span).getTime());
      if (day) group.push(day);
      if (prior) previous.push(prior);
    }
    current.push(...group);
    const { duration, total } = summarize(group);
    return { date: midnight(today, offset), end: midnight(today, offset + stride - 1), ms: duration, hits: total };
  });
  return { span, bars, current: summarize(current), previous: summarize(previous) };
}

export function activity(sessions: readonly PracticeSession[], today: Date) {
  const days = new Map<number, Summary>();
  const notes = new Map<string, Hits>();
  for (const run of sessions) {
    const key = midnight(new Date(run.updatedAt)).getTime();
    const metrics = run.metrics;
    const hits = { attempts: attempts(metrics), correct: metrics.correct };
    if (!run.elapsedMs && !hits.attempts) continue;
    const day = days.get(key) ?? emptySummary();
    day.duration += run.elapsedMs;
    add(day.total, hits);
    add(day.left, metrics.left);
    add(day.right, metrics.right);
    add(day.chords, metrics.chords);
    const mode = run.selection?.mode;
    add(mode === 'continuous' ? day.timing : mode === 'wait' ? day.waitTiming : day.unknownTiming, metrics.timing);
    days.set(key, day);
    for (const [key, value] of Object.entries(metrics.notes)) {
      if (!value.attempts) continue;
      const name = /^\d+$/.test(key) && Number(key) < 128 ? noteName(Number(key)) : key;
      const result = notes.get(name) ?? emptyHits();
      add(result, value);
      notes.set(name, result);
    }
  }
  const periods = { week: period(days, today, 7), month: period(days, today, 30) };
  const week = periods.week.bars;
  const todayMs = week[6].ms;
  const weekMs = periods.week.current.duration;
  const previousMs = periods.week.previous.duration;
  const practiceDays = week.filter(day => day.hits.correct > 0).length;
  let streak = 0;
  const start = week[6].hits.correct ? 0 : -1;
  while (days.get(midnight(today, start - streak).getTime())?.total.correct) streak++;
  const pitches = [...notes.entries()].sort(([, a], [, b]) =>
    (b.attempts - b.correct) - (a.attempts - a.correct) || b.attempts - a.attempts,
  );
  const mastered = pitches.filter(([, h]) => masteredSkill(h)).map(([pitch]) => pitch);
  return { ...summarize(days.values()), periods, week, weekMs, previousMs, todayMs, practiceDays, streak, pitches, mastered };
}

export function weakPassages(songs: readonly Song[], sessions: readonly PracticeSession[], limit = 3) {
  const library = new Map(songs.map(song => [song.id, song]));
  const results: { song: Song; measure: number; metrics: DrillMetrics }[] = [];
  for (const run of latestRuns(sessions).values()) {
    const song = library.get(run.songId);
    if (!song || !run.metrics.mistakes.length || song.metadata.recognition === 'review') continue;
    const counts = new Map<number, number>();
    for (const mistake of run.metrics.mistakes) {
      counts.set(mistake.measure, (counts.get(mistake.measure) ?? 0) + 1);
    }
    const [measure] = [...counts].sort(([, a], [, b]) => b - a)[0];
    results.push({
      song, measure,
      metrics: {
        ...run.metrics, selection: run.selection,
        mistakes: run.metrics.mistakes.filter(m => m.measure === measure),
      },
    });
    if (results.length >= limit) break;
  }
  return results;
}
