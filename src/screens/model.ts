import { noteName, type Hand, type PracticeSession, type SkillMetrics, type Song } from '../contracts';
import type { DrillMetrics } from '../engine/drill';
import { passed } from '../engine/recommend';

export const sources = {
  midi: 'MIDI', musicxml: 'MusicXML', pdf: 'PDF', audio: 'Recording', manual: 'Exercise',
};
export const recognition = { parsed: 'Parsed', review: 'Needs review', reviewed: 'Reviewed' };
export const levels = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
export const inputs = { midi: 'MIDI', microphone: 'Microphone', touch: 'Touch' };
export const views = { tiles: 'Falling notes', score: 'Score', both: 'Both', keyboard: 'Keyboard' };

export function timeLabel(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (ms > 0 && seconds === 0) return '<1 sec';
  if (seconds < 60) return `${seconds} sec`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} sec` : ''}`;
  return `${Math.floor(seconds / 3600)} hr ${Math.floor((seconds % 3600) / 60)} min`;
}

export function measureLabel(song: Song, measure: number) {
  return song.measures?.find(m => m.measure === measure)?.label ?? `${measure}`;
}

export function describeSong(song: Song, tracks?: readonly string[]) {
  const hands = new Set<Hand>();
  let inferred = false;
  let low = Infinity;
  let high = -Infinity;
  let measures = song.totalMeasures ?? 1;
  let end = 0;
  let first = Infinity;
  for (const bar of song.measures ?? []) {
    end = Math.max(end, bar.startBeat + bar.durationBeats);
    measures = Math.max(measures, bar.measure);
  }
  for (const track of song.tracks) {
    if (tracks && !tracks.includes(track.id)) continue;
    for (const note of track.notes) {
      const hand = note.hand ?? track.hand;
      if (!hand || hand === 'both') inferred = true;
      hands.add(hand && hand !== 'both' ? hand : note.midiNote < 60 ? 'left' : 'right');
      low = Math.min(low, note.midiNote);
      high = Math.max(high, note.midiNote);
      measures = Math.max(measures, note.measure);
      first = Math.min(first, note.startBeat);
      end = Math.max(end, note.startBeat + note.durationBeats);
    }
    for (const rest of track.rests ?? []) {
      measures = Math.max(measures, rest.measure);
      end = Math.max(end, rest.startBeat + rest.durationBeats);
    }
  }
  const range = low === Infinity ? '' : low === high ? noteName(low) : `${noteName(low)}–${noteName(high)}`;
  return { hands, inferred, measures, range, outside: low < 36 || high > 96, end, first };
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

export function activity(sessions: readonly PracticeSession[], today: Date) {
  const days = new Map<number, { ms: number; hits: Hits }>();
  const notes = new Map<string, Hits>();
  const left = emptyHits();
  const right = emptyHits();
  const chords = emptyHits();
  const timing = emptyHits();
  const waitTiming = emptyHits();
  const total = emptyHits();
  let duration = 0;
  for (const run of sessions) {
    const key = midnight(new Date(run.updatedAt)).getTime();
    const metrics = run.metrics;
    const hits = { attempts: attempts(metrics), correct: metrics.correct };
    if (!run.elapsedMs && !hits.attempts) continue;
    const day = days.get(key) ?? { ms: 0, hits: emptyHits() };
    day.ms += run.elapsedMs;
    add(day.hits, hits);
    days.set(key, day);
    duration += run.elapsedMs;
    add(total, hits);
    add(left, metrics.left);
    add(right, metrics.right);
    add(chords, metrics.chords);
    if (run.selection?.mode === 'continuous') add(timing, metrics.timing);
    if (run.selection?.mode === 'wait') add(waitTiming, metrics.timing);
    for (const [key, value] of Object.entries(metrics.notes)) {
      if (!value.attempts) continue;
      const name = /^\d+$/.test(key) && Number(key) < 128 ? noteName(Number(key)) : key;
      const result = notes.get(name) ?? emptyHits();
      add(result, value);
      notes.set(name, result);
    }
  }
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = midnight(today, i - 6);
    const day = days.get(date.getTime());
    return { date, ms: day?.ms ?? 0, hits: day?.hits ?? emptyHits() };
  });
  const todayMs = week[6].ms;
  const weekMs = week.reduce((sum, d) => sum + d.ms, 0);
  let previousMs = 0;
  for (let i = 7; i <= 13; i++) previousMs += days.get(midnight(today, -i).getTime())?.ms ?? 0;
  let streak = 0;
  const start = days.has(week[6].date.getTime()) ? 0 : -1;
  while (days.has(midnight(today, start - streak).getTime())) streak++;
  const pitches = [...notes.entries()].sort(([, a], [, b]) =>
    (b.attempts - b.correct) - (a.attempts - a.correct) || b.attempts - a.attempts,
  );
  const mastered = pitches.filter(([, h]) => h.attempts >= 5 && h.correct / h.attempts >= 0.9).map(([pitch]) => pitch);
  return { week, weekMs, previousMs, todayMs, streak, duration, total, timing, waitTiming, chords, left, right, pitches, mastered };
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
