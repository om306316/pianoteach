# KeyFlow Academy content

The Academy is KeyFlow's game-like learning path: 10 worlds of teaching, demonstrations, guided practice,
progressive exercises and assessments. This document describes the **content** layer only: the data in
`content/learning-path/` and the typed module `src/academy/content.ts` that validates it and resolves each
exercise into a canonical `Song`. It has no React, storage, rewards or device state, and it never grades
by itself. Every attempt is played and scored by the shared lesson engine (`createLesson`, see
[LESSON_ENGINE.md](LESSON_ENGINE.md)); the Academy only reads that engine's existing counters.

## Totals

| World | ID | Title | Levels | Exercises | Grades (mean) | Boss |
|---|---|---|---|---|---|---|
| 1 | `keyflow-academy-w01` | Piano Foundations | 8 | 39 | 1–4 (2.23) | l08 |
| 2 | `keyflow-academy-w02` | Rhythm and Timing | 8 | 39 | 3–5 (3.95) | l08 |
| 3 | `keyflow-academy-w03` | Reading Music | 8 | 32 | 4–6 (4.69) | l08 |
| 4 | `keyflow-academy-w04` | Right-Hand Melodies | 8 | 32 | 5–7 (5.50) | l08 |
| 5 | `keyflow-academy-w05` | Left-Hand Basics | 8 | 32 | 5–7 (5.59) | l08 |
| 6 | `keyflow-academy-w06` | Chords and Harmony | 9 | 36 | 5–7 (6.25) | l09 |
| 7 | `keyflow-academy-w07` | Two-Hand Coordination | 8 | 32 | 6–8 (6.69) | l08 |
| 8 | `keyflow-academy-w08` | Play Your First Songs | 8 | 32 | 6–8 (7.38) | l08 |
| 9 | `keyflow-academy-w09` | Intermediate Piano | 9 | 36 | 7–9 (7.78) | l09 |
| 10 | `keyflow-academy-w10` | Performance and Mastery | 6 | 24 | 8–10 (8.63) | l06 |

In all: 10 worlds, 80 lessons, 334 exercises, 47 skills and 6 challenges. Level counts follow the Academy
specification. World 6 lists nine topics. World 9's eight topics end in the Intermediate Challenge, and
World 10's five topics end in the Full-Song Evaluation. Every other world has seven lessons and a boss.

Worlds 2 and 3 both need only World 1, so they can be learned in parallel. Every later world needs the
world before it, and World 4 needs both 2 and 3. A world's prerequisites are met when their boss
lessons are passed.

Challenges point at existing exercises:

| Challenge | Exercise |
|---|---|
| `keyflow-academy-challenge-five-clean-notes` | `keyflow-academy-w01-l08-e1` |
| `keyflow-academy-challenge-steady-30-seconds` | `keyflow-academy-w02-l08-e1` |
| `keyflow-academy-challenge-melody-in-time` | `keyflow-academy-w02-l08-e3` |
| `keyflow-academy-challenge-identify-ten-notes` | `keyflow-academy-w03-l05-e4` |
| `keyflow-academy-challenge-c-major-chord` | `keyflow-academy-w06-l04-e4` |
| `keyflow-academy-challenge-song-with-both-hands` | `keyflow-academy-w07-l07-e4` |

## Layout

```
content/learning-path/
  skills.json                      skill IDs, names, descriptions, optional engine tag
  challenges/challenges.json       named challenges, each pointing at one exercise
  worlds/world-NN-<slug>/
    world.json                     id, order, title, goal, description, prerequisites, skills
    lesson-NN-<slug>.json          one file per level, in path order
    exercises.json                 every exercise used by the world's lessons
src/academy/
  content.ts                       schemas, loading, resolveExercise, assessAttempt
  registry.ts                      static requires for every file (Metro needs literal paths)
  steps.ts                         compact notation for original drills
  excerpt.ts                       exact bar ranges of a source score
tests/academy-content.test.ts      content checks and engine replay
```

`registry.ts` must list exactly the files on disk. A test fails when a file is missing from the registry,
or when the registry lists one that doesn't exist.

## IDs

Every ID starts with `keyflow-academy-` (`ACADEMY_PREFIX`), so it can never collide with curriculum or
catalogue IDs. The forms are:

- World: `keyflow-academy-wNN`.
- Lesson: `keyflow-academy-wNN-lNN`.
- Exercise: `keyflow-academy-wNN-lNN-eN`.
- Challenge: `keyflow-academy-challenge-<slug>`.

IDs are permanent: progress is stored against them. `academyRecordIds()` gives one bundled song row per
exercise.

## Public API (`src/academy/content.ts`)

| Export | Purpose |
|---|---|
| `academyWorlds()`, `academyWorld(id)` | Worlds in order, each with `lessons` (in path order) and `boss`. |
| `academyLessons(worldId?)`, `academyLesson(id)` | Lessons with `world`, `order` and every `exercises` ID they use. |
| `academyExercises(worldId?)`, `academyExercise(id)` | Exercises with their `lesson` and `world`. |
| `academySkills()`, `academyChallenges()` | Skills and challenges. |
| `academyRecordIds()` | Song IDs to register as bundled rows. |
| `academyArrangements()` | Catalogue arrangements the Academy plays. These must stay bundled. |
| `isAcademyId(id)` | Whether an ID belongs to the Academy. |
| `resolveExercise(id)` | Returns `{ exercise, song, options, targets, modalities, source }`. It is deterministic, and the song's ID is the exercise ID. |
| `assessAttempt(resolved, { phase, metrics })` | Reads one finished engine run against the exercise's criteria. |
| `starsFor(accuracy)` | Converts accuracy to stars: 90, 75 and 60 give 3, 2 and 1 stars. |
| `lessonPassed(lesson, result)` | The lesson's assessment passed with the required `mastery` stars. |
| `prerequisitesMet(id, passed)` | Earlier lessons plus the bosses of prerequisite worlds. |

To play an exercise, pass `song` and `options` unchanged to `createLesson(song, options)`, adding only
runtime fields such as `latencyMs`. `options` always sets `loop: false`, `tolerateOctave: false` and
`penalizeExtras: true`. `modalities` lists touch and MIDI for every exercise, and adds microphone only
when the score never sounds two notes at once, uses no pedal and does not grade releases.

Run `node --import tsx tools/content/academy.ts` after changing the course or any source edition.
The generated `content/learning-path/index.json` contains bundled score dependencies,
per-exercise event and target counts, input and backing availability, starting tempo and printed measure
labels where they differ from the excerpt's one-based indices. This lets the app
open the library and rebuild progress without parsing hundreds of scores. The content replay
checks the index against the evaluator. Optional download packs cannot remove course dependencies.

## Lessons

Each lesson has:

- `kind`: `lesson`, `challenge` or `boss`.
- `teach`: a summary, paragraphs (at least 600 characters in all) and facts.
- `demo`: an exercise played in demo mode, with the keys to highlight. Every highlighted key must sound
  in that exercise.
- `guided`: exercises with a prompt and a hint.
- `practice`: exercise IDs.
- `assessment`: one exercise ID.
- `completion`: what was learned, what comes next, and what to practise more.

Each lesson uses at least three distinct exercises. The last lesson of each world is its only boss.

### Opening and resuming lessons

In **Learn**, choose a level, read **Discover**, then **Demo**. **Watch demo** opens the same piano
as a Library piece. Press Play to see the keys, falling notes, and (if specified) score. Follow the
prompts in **Guided**, **Practice**, and **Assessment**. The teacher's count-in, hand, tempo and hold
rules apply even if your default practice preferences differ. **Free practice** lets you change the
part or tempo, jump or loop, without replacing a graded checkpoint. Neither it nor a Demo earns credit.
**Quick studies** keeps the original curriculum and its separate placement rules.

For a single-hand exercise that also contains the other part, **Practice controls → Playback →
App piano → Hear other hand** adds that part on the same clock. This is off by default, requires
Touch or MIDI and never adds targets or earns credit. Demo shows only the assigned part.

`/lesson?id=<lesson-id>` can show a locked preview. `/practice?id=<exercise-id>` requires that level
to be open and accepts at most one of `mode=demo`, `free=1` and `resume=1`. Resume reopens the latest
valid incomplete attempt of that exercise, keeping its ID, prior counters and first unproven onset.
**New attempt** starts from the beginning. Only a passed assessment opens dependent levels, never
an arbitrary section of the source arrangement. A zero-star pass recommends further practice.

### From a song to a lesson and back

**Home → Start Academy** (or **Continue Academy**) opens the current level and pending task,
independently of a saved Library run or Quick study. In **Library**, select an edition. Its Academy
links open the corresponding exercise in each linked lesson, or a locked preview that explains the
prerequisite. When several tasks in one lesson use the same edition, the first without earned credit
is offered first. A hand-specific skill suggestion on another score is labelled as such; a private
import is never substituted for the taught music.

154 exercises use 39 bundled editions. For these exercises **Open full edition** opens that exact
score in Piece details, not another arrangement of the same title. The exercise identifies the part
and source measures as printed in the score. A pickup is bar 0, and an excerpt starting at bar 9
keeps that label in the lesson, resume prompt and practice controls. The Library run gets its own
controls, checkpoint and score. Even an entire assigned piece played in the Academy earns exercise
credit only. An unavailable source keeps the teaching text readable but does not offer playback.

### Skill tree and rewards

**Learn → Skill tree** shows the actual prerequisites and completion percentage.
After the Foundations boss, Rhythm and Reading can be taken in either order;
both bosses are needed for Right-Hand Melodies. Select a world and tap a level
or skill to open its lesson. Locked previews explain which lessons to finish.
**Challenges** opens the named performance exercises and world bosses. A
challenge requires a starred pass of its own exercise, not just of its world.

`src/academy/progress.ts` replays the saved SQLite attempts in time order.
Earlier locked attempts are not banked. A passed assessment can unlock the
next lesson with zero stars unless it requires mastery, but earns no XP or
skill credit until it has a star. Only starred lesson assessments contribute
to the lesson-star total and the skills tagged on that assessment. Skill
mastery means three stars on every tagged assessment; it is not a claim to
have sensed finger choice, dynamics, pedal technique or musical expression.

XP is reconstructed per exercise or whole score, not incremented per save.
A starred pass gives 5 XP, up to 10 for correct keys, 5 for four or more
on-time keys at 85% timing or better (misses included), and one per whole
accuracy point above 60. Add 20 for an assessment or a whole Library song
(40 instead for a boss), and 10 for a named challenge. Quick studies can
earn practice XP without counting as Library songs. The best value of each
component is kept; a replay pays only the increase. Demo, Free practice,
sections, loops, skipped starts, practice copies and inactive runs do not
earn XP. A Library star does not replace the existing 85% ladder rule.

**Progress** shows achievements and a rolling three-day goal over the last
seven local calendar days. Streaks and the weekly goal need an accepted
key, not just elapsed time or automatic misses. As with the activity chart,
a run belongs to the date of its latest checkpoint. Restoring or syncing
the same evidence does not duplicate XP. Deleting a private score also
removes the credit derived from its local history. No new cloud fields or
separate reward database are involved.

## Exercises

```jsonc
{
  "id": "keyflow-academy-w10-l06-e4",
  "title": "Canon in D, complete (piano arrangement), both hands",
  "prompt": "…", "hints": ["…"],
  "grade": 10,                     // 1 (first touch) … 10 (performance); world means never fall
  "skills": ["repertoire", "performance"],
  "source": { "kind": "arrangement", "arrangement": "pachelbel-canon-in-d--noctave-piano", "from": 1, "to": 57 },
  "practice": { "mode": "continuous", "hand": "both", "countInBeats": 4, "assessRelease": true },
  "criteria": [{ "kind": "hits", "min": 0.9 }, { "kind": "onTime", "min": 0.8 }]
}
```

### Sources

- **`steps`**: an original KeyFlow drill written in steps notation (see below), credited "KeyFlow
  original exercise". It is used by 148 exercises.
- **`study`**: one of the 25 original KeyFlow studies in `src/engine/curriculum.ts`, whole or as a bar
  range. It is used by 32 exercises.
- **`arrangement`**: one-based indices `from`–`to` of a bundled, rights-verified catalogue arrangement
  (index 1 includes a pickup when present), loaded through
  `loadBundledArrangement`. The excerpt keeps the source notes, timing, hands, tempo map and credits
  exactly. It is used by 154 exercises. The exercise title must start with the catalogue title.

### Steps notation

`right` and `left` are arrays of strings, one per bar, with tokens separated by spaces:
`PITCHES:DURATION[:FINGERS]`.

- **PITCHES**: either `r` for a rest, or note names joined with `+`. Examples are `C4`, `F#4` and
  `Bb3`; middle C is `C4`.
- **DURATION**: `w`, `h`, `q`, `e` or `s`. Add `.` for a dotted value and `~` to tie into the next note.
- **FINGERS**: 1–5, one per pitch, joined with `+`.

Every bar must fill the meter exactly, and both hands must have the same number of bars. Other fields:

- `tempo` (20–240).
- `meter` (default `[4, 4]`).
- `key`: one of C, G, D, A, F or B♭ major, or A, E, B, F♯, D or G minor. It sets the printed accidentals.
- `dynamics`: one per bar, from `pp` `p` `mp` `mf` `f`. These are written as velocities 30, 42, 58, 76
  and 96, with +5 on downbeats and −10 for the left hand when both hands play.
- `pedal: true`: the pedal goes down a quarter beat into each bar and comes up at the bar's end.

### Practice options

| Option | Values |
|---|---|
| `mode` | `wait` or `continuous` |
| `hand` | `both`, `right`, `left` or `melody` |
| `tempo` | Optional practice tempo. The source keeps its own tempo map. |
| `countInBeats` | 0–8 |
| `strictHold` | Grades minimum hold duration. |
| `assessRelease` | The integration owner's release window: 25% of the note's mapped duration, at most 250 ms, on each side. Holds that are too short or too long count as wrong. |

### Criteria

Criteria read only the shared engine's `SkillMetrics`. There is no separate evaluator or grading rule.

| Kind | Measure |
|---|---|
| `allTargets` | `correct >= targets` |
| `hits { min }` | `correct / targets` |
| `accuracy { min }` | The engine's accuracy, 100 × correct / (correct + wrong + missed + extras) |
| `maxMistakes { max }` | `wrong + missed + extras` |
| `onTime { min }` | `timing.correct / targets`. Continuous mode only, where it is required. |
| `chords { min }` | `chords.correct / chords.attempts`, with at least one attempt |
| `hand { hand, min }` | `metrics[hand].correct / metrics[hand].attempts`, with at least one attempt |

An attempt passes when the engine reaches `COMPLETED` with at least one accepted key and every criterion
met. Stars then follow accuracy. Advice is one of:

- `retry`: not passed.
- `practise`: passed below 60%.
- `good`: passed with one or two stars.
- `mastered`: three stars.

## What is and isn't graded

- **Loudness is recorded, never graded.** The engine stores velocity observations, but no counter uses
  them. Dynamics lessons teach shading by ear, and say so.
- **The sustain pedal is not graded.** With MIDI input and the pedal down, a key release doesn't end the
  note. Pedal exercises (World 9, Pedal Usage) therefore never use `strictHold` or `assessRelease`.
  Lessons with release assessments ask the learner to play without the pedal.
- **Release assessment** uses the shared engine's release window in 39 exercises. A short or
  overlong hold is a wrong answer, not a hit. Use Touch or MIDI: a microphone can hear decay,
  not the physical lift. Clear the pedal for these exercises.
- `strictHold` is used once, in `keyflow-academy-w01-l01-e3`.

## Rights and repertoire

The Academy plays 39 catalogue arrangements. Every one loads through the catalogue's licensing check:

| Basis | Arrangements | Examples |
|---|---|---|
| KeyFlow arrangement of a public-domain work | 17 | Ode to Joy, Au clair de la lune, Greensleeves, Brahms Lullaby, Träumerei |
| CC0 1.0 (Open Score Library, Noctave, Wikimedia Commons) | 13 | Bach Prelude in C, The Entertainer, Rondo alla Turca, Liebestraum No. 3 (Noctave easy) |
| Public-domain Mutopia typesetting | 6 | La Candeur, Musette, Minuet in G, Morning Prayer, Old French Song, Gymnopédie No. 1 |
| CC BY 4.0 | 2 | Canon in D (Noctave easy and piano, after Michael Fischer von Mollard / Mutopia); credit shown |
| KeyFlow transcription of a public-domain print | 1 | Sakura (1888 Sōkyokushū, National Diet Library) |

Attribution comes from the source score's metadata and is kept unchanged in every excerpt. Steps and
study exercises are KeyFlow originals.

**Restricted titles are never exercises.** These include:

- River Flows in You and Mariage d'Amour;
- La La Land and other film scores;
- anime and Japanese soundtrack themes;
- Bollywood and modern pop songs.

They are copyrighted, so they are available only as optional private imports of the learner's own
licensed arrangements. Lesson text may mention that they need importing, but never imitates them.
Sakura is a traditional song in the catalogue, not an anime theme.

## Tests

`npx tsx --test tests/academy-content.test.ts` checks:

- The registry matches the disk exactly, and IDs are stable, prefixed and unique.
- Skills and prerequisites form a valid graph, and there are exactly 10 worlds with the specified level
  counts, each ending in one boss.
- Every criterion names evidence the engine records for that mode.
- Every exercise resolves deterministically to a valid, playable score.
- **Every exercise is replayed through the shared engine, with both MIDI and touch input:** the written
  performance completes with no mistakes and passes with three stars, while empty and wrong input fail.
  Timed exercises reject the right keys at the wrong time.
- Excerpts keep source notes, timing, hands and credits exactly, and steps notation refuses bars that
  don't add up.
- Stars follow the 90/75/60 bands, and only recorded evidence can pass.
- Demo keys sound in their demos, and lessons carry real teaching.
- Each world's mean grade is at least the previous world's, and no assessment is graded below its
  lesson's easiest guided exercise.
- Content stays under 1.5 MB. It is about 0.5 MB now.
