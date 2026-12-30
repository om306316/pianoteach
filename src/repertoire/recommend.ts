import { academyExercise, academyLesson, isAcademyId } from '../academy/content';
import { courseProgress } from '../academy/progress';
import { noteName, type PracticeSession, type Preferences, type SkillMetrics, type Song } from '../contracts';
import { curriculum } from '../engine/curriculum';
import { passed } from '../engine/recommend';
import { statedHandMode } from '../import/provenance';
import {
  catalogue, eligibleProvenance, findArrangement, findCatalogueSong, handModeLabels, levelAndHands, levelLabel, linkedSongId,
  type CatalogueArrangement, type CatalogueSong, type HandMode,
} from './catalogue';
import { ladderState } from './progress';
import { categoryLabel } from './shelves';

type Hits = SkillMetrics['left'];

export interface SkillProfile {
  right: Hits;
  left: Hits;
  chords: Hits;
  timing: Hits;
  range?: { min: number; max: number };
  ability: number;
  target: number;
  passed: Set<string>;
  attempted: Set<string>;
  struggling?: { id: string; level: number };
}

export interface Candidate {
  id: string;
  song?: CatalogueSong;
  title: string;
  level?: number;
  handMode?: HandMode;
  noteRange?: { min: number; max: number };
  polyphonic: boolean;
  chordal: boolean;
  lively: boolean;
  simpleLeft: boolean;
  imported: boolean;
}

export interface RepertoireRecommendation {
  arrangementId: string;
  songId?: string;
  title: string;
  level?: number;
  handMode?: HandMode;
  reasons: string[];
  score: number;
}

const empty = (): Hits => ({ attempts: 0, correct: 0 });
const rate = (h: Hits) => h.attempts ? h.correct / h.attempts : 0;
const pct = (h: Hits) => `${Math.round(rate(h) * 100)}%`;
const curriculumIndex = new Map(curriculum.map((song, i) => [song.id, i]));
const experienceLevel = { beginner: 2, intermediate: 4, advanced: 5 } as const;
// Feedback records note names. Older histories may use decimal MIDI pitches.
const pitchesByName = new Map(Array.from({ length: 128 }, (_, midi) => [noteName(midi), midi] as const));

// Onboarding genres are broad; map them to catalogue categories rather than to popularity.
const genreCategories: Record<string, string[]> = {
  classical: ['classical', 'romantic_emotional'], pop: ['modern_pop', 'bollywood'], film: ['cinematic', 'anime_game'],
  folk: ['traditional_folk'], anime: ['anime_game'], bollywood: ['bollywood'], romantic: ['romantic_emotional'],
};

function levelOf(songId: string, imports: ReadonlyMap<string, Song>) {
  const own = imports.get(songId);
  return findArrangement(songId)?.arrangement.level ?? (own && eligibleProvenance(own)?.level);
}

export function skillProfile(
  preferences: Preferences, sessions: readonly PracticeSession[], imports: ReadonlyMap<string, Song> = new Map(),
): SkillProfile {
  const recent = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 60);
  const profile: SkillProfile = {
    right: empty(), left: empty(), chords: empty(), timing: empty(), ability: 0, target: 1,
    passed: new Set(sessions.filter(passed).map(s => s.songId)), attempted: new Set(sessions.map(s => s.songId)),
  };
  const pitches = new Map<number, number>();
  for (const run of recent) {
    for (const skill of ['right', 'left', 'chords'] as const) {
      profile[skill].attempts += run.metrics[skill].attempts;
      profile[skill].correct += run.metrics[skill].correct;
    }
    if (run.selection?.mode === 'continuous') {
      profile.timing.attempts += run.metrics.timing.attempts;
      profile.timing.correct += run.metrics.timing.correct;
    }
    for (const [key, hits] of Object.entries(run.metrics.notes)) {
      const pitch = pitchesByName.get(key) ?? (/^\d+$/.test(key) ? Number(key) : NaN);
      if (pitch < 128 && hits.correct) pitches.set(pitch, (pitches.get(pitch) ?? 0) + hits.correct);
    }
  }
  const confident = [...pitches].filter(([, correct]) => correct >= 2).map(([pitch]) => pitch);
  if (confident.length >= 3) profile.range = { min: Math.min(...confident), max: Math.max(...confident) };

  let lessons = 0;
  let intermediate = false;
  for (const id of profile.passed) {
    const level = levelOf(id, imports);
    if (level !== undefined) profile.ability = Math.max(profile.ability, level);
    const at = curriculumIndex.get(id);
    if (at !== undefined) {
      lessons++;
      intermediate ||= curriculum[at].metadata.difficulty === 'intermediate';
    }
  }
  if (lessons) profile.ability = Math.max(profile.ability, intermediate ? 3 : lessons >= 8 ? 2 : 1);
  profile.target = Math.min(6, Math.max(experienceLevel[preferences.experience], profile.ability + 1));

  // Several recent misses on the same arrangement mean consolidate there instead of climbing.
  const latest = recent.find(run => levelOf(run.songId, imports) !== undefined);
  if (latest && !passed(latest) && latest.metrics.correct + latest.metrics.wrong + latest.metrics.missed >= 8 &&
      latest.metrics.accuracy < 70) {
    const level = levelOf(latest.songId, imports)!;
    profile.struggling = { id: latest.songId, level };
    profile.target = Math.max(1, Math.min(profile.target, level));
  }
  return profile;
}

function fromArrangement(song: CatalogueSong, a: CatalogueArrangement): Candidate {
  const m = a.metrics;
  return {
    id: a.id, song, title: song.title, level: a.level, handMode: a.handsStatus === 'unknown' ? undefined : a.handMode,
    noteRange: a.noteRange,
    polyphonic: (m.maxSimultaneous ?? 2) > 1,
    chordal: (m.maxSimultaneousPerHand ?? 1) > 1 || (m.chordRatio ?? 0) >= 0.05,
    lively: (m.rhythmicComplexity ?? 0) >= 0.5 || (m.notesPerSecond ?? 0) >= 4,
    simpleLeft: a.handMode === 'both_hands' && a.handsStatus !== 'unknown' && (m.maxSimultaneousPerHand ?? 2) <= 1,
    imported: false,
  };
}

export function importCandidate(song: Song): Candidate | null {
  const provenance = eligibleProvenance(song);
  if (!provenance) return null;
  // Hands come from each note first, so one track holding both staves is judged hand by hand.
  const onsets = new Map<number, { left: number; right: number; total: number }>();
  let low = Infinity;
  let high = -Infinity;
  let peak = 0;
  let left = 0;
  let right = 0;
  for (const track of song.tracks) {
    for (const note of track.notes) {
      const counts = onsets.get(note.startBeat) ?? { left: 0, right: 0, total: 0 };
      onsets.set(note.startBeat, counts);
      peak = Math.max(peak, ++counts.total);
      const hand = note.hand ?? track.hand;
      if (hand === 'left') left = Math.max(left, ++counts.left);
      if (hand === 'right') right = Math.max(right, ++counts.right);
      low = Math.min(low, note.midiNote);
      high = Math.max(high, note.midiNote);
    }
  }
  if (!onsets.size) return null;
  // A hand claim needs hands the file states; the middle-C split used for practice is only a guess.
  const handMode = statedHandMode(song);
  return {
    id: song.id, song: findCatalogueSong(linkedSongId(song)), title: song.title, level: provenance.level,
    handMode, noteRange: { min: low, max: high },
    polyphonic: peak > 1, chordal: handMode ? Math.max(left, right) > 1 : peak > 2,
    lively: false, simpleLeft: handMode === 'both_hands' && left === 1, imported: true,
  };
}

function rangeLabel(range: { min: number; max: number }) {
  return `${noteName(range.min)}–${noteName(range.max)}`;
}

export function partSkill(hand: HandMode | undefined) {
  if (hand === 'right_hand') return 'right-hand-melody';
  if (hand === 'left_hand') return 'left-hand-basics';
  if (hand === 'both_hands') return 'hands-together';
  return undefined;
}

export function recommendRepertoire({
  preferences, sessions, favorites = [], imports = [], available = () => true, limit = 8,
}: {
  preferences: Preferences;
  sessions: readonly PracticeSession[];
  favorites?: readonly string[];
  imports?: readonly Song[];
  available?: (arrangementId: string) => boolean;
  limit?: number;
}): RepertoireRecommendation[] {
  const importMap = new Map(imports.map(song => [song.id, song]));
  const practice = sessions.filter(s => isAcademyId(s.songId));
  const course = practice.length ? courseProgress(practice) : undefined;
  const history = course ? sessions.filter(s =>
    !isAcademyId(s.songId) || course.results.has(s.id) || course.latest.get(s.songId) === s) : sessions;
  const profile = skillProfile(preferences, history, importMap);
  // A starred exercise is a reason to try its source, never a pass of that edition or its ladder.
  const studied = new Map<string, string>();
  for (const id of course?.earned.records.keys() ?? []) {
    const exercise = academyExercise(id)!;
    if (exercise.source.kind === 'arrangement') {
      studied.set(exercise.source.arrangement, academyLesson(exercise.lesson)!.title);
    }
  }
  const melodyReady = (profile.right.attempts >= 8 && rate(profile.right) >= 0.8) ||
    preferences.assessment.includes('right') || preferences.assessment.includes('notes');
  const leftStruggle = profile.left.attempts >= 10 && rate(profile.left) < 0.7;
  const chordsMastered = (profile.chords.attempts >= 5 && rate(profile.chords) >= 0.85) || preferences.assessment.includes('chords');
  const rhythmImproved = profile.timing.attempts >= 20 && rate(profile.timing) >= 0.8;

  // Taste accumulates per category; the strongest single signal explains it.
  const affinity = new Map<string, { weight: number; strongest: number; why: string }>();
  const like = (category: string | undefined, weight: number, why: string) => {
    if (!category) return;
    const current = affinity.get(category) ?? { weight: 0, strongest: 0, why };
    affinity.set(category, {
      weight: Math.min(3, current.weight + weight),
      strongest: Math.max(current.strongest, weight),
      why: weight > current.strongest ? why : current.why,
    });
  };
  for (const genre of preferences.genres) {
    for (const category of genreCategories[genre.toLowerCase()] ?? []) like(category, 1.5, `You chose ${genre} music`);
  }
  for (const id of favorites) {
    const song = findCatalogueSong(id) ?? findArrangement(id)?.song;
    if (song) like(song.category, 2, `You favourited ${song.title}`);
  }
  for (const id of profile.attempted) {
    const own = importMap.get(id);
    const song = findArrangement(id)?.song ?? (own ? findCatalogueSong(linkedSongId(own)) : undefined);
    if (song) like(song.category, 1, `You practise ${categoryLabel(song.category)}`);
  }

  // A passed rung unlocks the next rung of the same song's ladder, in ladder order: a right-hand melody leads to the
  // left-hand part at the same level before both hands. Section runs never advance it.
  const nextStep = new Map<string, string>();
  const continuing = new Map<string, string>();
  for (const song of catalogue.songs) {
    if (!song.arrangements.some(item => profile.attempted.has(item.id))) continue;
    const ladder = ladderState(song, sessions);
    if (ladder.open) {
      continuing.set(song.id, ladder.open.id);
      continue;
    }
    if (!ladder.passed.size || !ladder.next) continue;
    continuing.set(song.id, ladder.next.id);
    const before = song.arrangements[song.arrangements.indexOf(ladder.next) - 1];
    nextStep.set(ladder.next.id, `You passed ${before.title} (${levelAndHands(before)}), so this is the next step for the same piece`);
  }
  // A passed linked import of known level leads to the gentlest catalogue arrangement above it.
  for (const id of profile.passed) {
    const own = importMap.get(id);
    const song = own && findCatalogueSong(linkedSongId(own));
    const level = own && eligibleProvenance(own)?.level;
    if (!song || level === undefined) continue;
    const next = song.arrangements.find(item => item.level > level && item.level <= level + 2);
    if (next && !nextStep.has(next.id)) {
      const previous = levelAndHands({ level, handMode: statedHandMode(own) });
      nextStep.set(next.id, `You passed your own arrangement (${previous}), so this is the next step for the same piece`);
    }
  }
  const rung = (c: Candidate) => c.song && !c.imported ? c.song.arrangements.findIndex(item => item.id === c.id) : Infinity;

  const candidates = [
    ...catalogue.songs.flatMap(song => song.discoverable
      ? song.arrangements.filter(a => (!continuing.has(song.id) || continuing.get(song.id) === a.id) && available(a.id))
        .map(a => fromArrangement(song, a)) : []),
    ...imports.map(importCandidate).filter((c): c is Candidate => !!c),
  ];
  const best = new Map<string, RepertoireRecommendation & { rung: number }>();
  for (const c of candidates) {
    if (profile.passed.has(c.id)) continue;
    if (preferences.source === 'microphone' && c.polyphonic) continue;
    let score = 0;
    const reasons: { weight: number; text: string }[] = [];
    const add = (weight: number, text: string) => { score += weight; reasons.push({ weight, text }); };
    if (c.level !== undefined) {
      const distance = Math.abs(c.level - profile.target);
      score += 3 - Math.min(6, distance * 1.6);
      if (distance <= 1) {
        reasons.push({ weight: 0.5, text: `${levelAndHands(c)}: a fit for your current level (${levelLabel(profile.target)})` });
      }
    } else score += 0.5;
    const step = nextStep.get(c.id);
    if (step) add(3.5, step);
    const lesson = studied.get(c.id);
    const tag = partSkill(c.handMode);
    const skill = tag && course?.skills.get(tag);
    if (lesson) {
      add(4, `You earned a star on an exercise from this edition in ${lesson}. Try the full edition next`);
    } else if (skill?.stars && c.level !== undefined && c.level <= profile.target + 1 &&
        !(leftStruggle && c.handMode === 'both_hands' && !c.simpleLeft)) {
      add(1.5, `Practise your Academy skill: ${skill.skill.name}`);
    }
    // A right-hand part carries the melody; a left-hand part is accompaniment and is offered for the left hand only.
    if (melodyReady && c.handMode === 'right_hand' && c.noteRange) {
      const range = profile.range;
      if (range && c.noteRange.min >= range.min - 2 && c.noteRange.max <= range.max + 2) {
        add(2.5, `A right-hand melody within ${rangeLabel(c.noteRange)}, close to the notes you already play (${rangeLabel(range)})`);
      } else if ((c.level ?? 9) <= 2) {
        add(1.5, `A single-line melody to build on the simple melodies you can already play`);
      }
    }
    if (leftStruggle && c.handMode === 'left_hand') {
      add(3, `Your left hand is at ${pct(profile.left)}; this is the left-hand accompaniment on its own, to practise before combining hands`);
    } else if (leftStruggle && c.simpleLeft) {
      add(3, `Your left hand is at ${pct(profile.left)}, and this keeps it to single bass notes to build coordination`);
    }
    if (leftStruggle && c.chordal) score -= 2;
    if (chordsMastered && c.chordal && (c.level ?? 0) >= 3) {
      add(2.5, profile.chords.attempts
        ? `You play chords at ${pct(profile.chords)}, so a chord and arpeggio arrangement is the next challenge`
        : 'You know basic chords, so a chord and arpeggio arrangement is the next challenge');
    }
    if (rhythmImproved && c.lively && (c.level ?? 0) >= profile.target) {
      add(2, `Your Continuous-mode timing is ${pct(profile.timing)}, ready for livelier rhythms`);
    }
    if (!profile.attempted.size && preferences.experience === 'beginner' && (c.level ?? 9) <= 2) {
      add(1, c.handMode ? `A gentle ${handModeLabels[c.handMode].toLowerCase()} start` : 'A gentle starting level');
    }
    const taste = c.song && affinity.get(c.song.category);
    if (taste) add(taste.weight, `${taste.why}`);
    if (c.imported) add(0.5, 'Your own imported arrangement');
    if (profile.struggling && c.id !== profile.struggling.id && c.level !== undefined && c.level < profile.struggling.level) {
      add(1, `An easier piece to consolidate before returning to level ${profile.struggling.level}`);
    }
    if (score <= 0 || !reasons.length) continue;
    reasons.sort((a, b) => b.weight - a.weight);
    const key = c.song?.id ?? c.id;
    const previous = best.get(key);
    // Equal scores keep the earlier rung of the ladder, not the alphabetically first id.
    if (!previous || score > previous.score || (score === previous.score && rung(c) < previous.rung)) {
      best.set(key, {
        arrangementId: c.id, songId: c.song?.id, title: c.title, level: c.level, handMode: c.handMode, score, rung: rung(c),
        reasons: reasons.map(reason => reason.text).slice(0, 3),
      });
    }
  }
  return [...best.values()]
    .sort((a, b) => b.score - a.score || a.arrangementId.localeCompare(b.arrangementId))
    .slice(0, limit)
    .map(({ rung: _rung, ...item }) => item);
}
