import type { PracticeSession, Preferences, Song } from '../contracts';
import { curriculum } from './curriculum';
import { tempoMap } from './timeline';

const catalog = curriculum.map(song => {
  const notes = song.tracks.flatMap(t => t.notes).sort((a, b) => a.startBeat - b.startBeat);
  const single = notes.every((n, i) =>
    !i || n.startBeat >= notes[i - 1].startBeat + notes[i - 1].durationBeats);
  const last = notes[notes.length - 1];
  return {
    song, single, length: tempoMap(song).millisecondsAt(last.startBeat + last.durationBeats),
  };
});
const position = new Map(catalog.map(({ song }, i) => [song.id, i]));
const assessment = new Set(['notes', 'rhythm', 'right', 'left', 'chords', 'reading']);

export function passed(s: PracticeSession) {
  return s.completed && s.fullSong !== false && s.metrics.correct > 0 && s.metrics.accuracy >= 85;
}

function review(prefs: Preferences, history: PracticeSession[], allowed: (i: number) => boolean): Song | undefined {
  const scores = new Map<string, number>();
  function add(id: string, errors: number) {
    if (errors > 0) scores.set(id, (scores.get(id) ?? 0) + errors);
  }
  for (const session of history.slice(0, 3)) {
    if (passed(session)) break;
    const m = session.metrics;
    add('octaves', m.wrongOctaves);
    add('thirds', m.chords.attempts - m.chords.correct);
    add('rhythm', m.mistakes.filter(e => e.kind === 'hold').length);
    if (session.selection?.mode === 'continuous') {
      // Missing one member of a chord is not a second, independent missed beat.
      const chordMisses = m.mistakes.filter(e => e.kind === 'miss' && e.expected.length > 1).length;
      add('rhythm', m.timing.attempts - m.timing.correct + m.missed - chordMisses);
    }
    for (const hand of ['left', 'right'] as const) {
      const h = m[hand];
      if (h.attempts >= 3 && h.correct / h.attempts < 0.7) add(hand, h.attempts - h.correct);
    }
  }
  const goal = prefs.goal.toLowerCase();
  const choices = [...scores]
    .map(([id, errors]) => ({
      index: position.get(`keyflow-${id}`)!,
      errors,
      relevant: Number(goal.includes(id === 'thirds' ? 'chord' : id)),
    }))
    .filter(c => c.errors >= 2 && allowed(c.index));
  choices.sort((a, b) => b.errors - a.errors || b.relevant - a.relevant ||
    (prefs.dailyMinutes <= 5 ? catalog[a.index].length - catalog[b.index].length : 0) || a.index - b.index);
  return choices.length ? catalog[choices[0].index].song : undefined;
}

export function recommend(preferences: Preferences, sessions: readonly PracticeSession[]): Song {
  const allowed = (i: number) => preferences.source !== 'microphone' || catalog[i].single;
  const history = sessions
    // Imported music and generated drills have their own Focus practice, not a curriculum position.
    .filter(s => position.has(s.songId))
    .filter(s => s.index > 0 || s.metrics.correct + s.metrics.wrong + s.metrics.missed > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const latest = history[0];
  if (latest && !passed(latest)) {
    const at = position.get(latest.songId);
    if (at !== undefined && allowed(at) && !latest.completed && latest.progress > 0) return curriculum[at];
    const practice = review(preferences, history, allowed);
    if (practice) return practice;
    if (at !== undefined && allowed(at)) return curriculum[at];
  }

  const skills = new Set(preferences.assessment.filter(s => assessment.has(s)));
  let next = curriculum.findIndex(s => !skills.has(s.metadata.skills![0]));
  if (preferences.experience === 'intermediate') {
    next = Math.max(next, curriculum.findIndex(s => s.metadata.difficulty === 'intermediate'));
  } else if (preferences.experience === 'advanced') next = curriculum.length - 1;
  for (const session of history) {
    const at = position.get(session.songId);
    if (at !== undefined && passed(session)) next = Math.max(next, at + 1);
  }
  for (let i = next; i < curriculum.length; i++) if (allowed(i)) return curriculum[i];
  for (let i = curriculum.length - 1; i >= 0; i--) if (allowed(i)) return curriculum[i];
  return curriculum[0];
}
