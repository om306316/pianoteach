# KeyFlow lesson engine

The evaluator is the sole authority on the current target, time, matches,
mistakes and completion. A falling tile, audio callback, metronome tick or
recommendation cannot award a note. The renderer may interpolate **towards**
the next gate, never through it.

## Public API and ownership

`src/engine/index.ts` exports:

- `createLesson(song, options?)` — compile a validated `Song` into sorted
  `Lesson.events` and a transport that consumes explicit times and inputs.
- `curriculum` — original `Song[]` playable through that same transport.
- `recommend(preferences, sessions)` — select a curriculum song from demonstrated
  skills and practice evidence.
- `makeDrill(song, metrics)` — return a validated exercise based on observed
  errors, or `null` when no recorded error matches the selected score.

The engine uses strict TypeScript and shared contracts/Zod only. No React,
device access, timers, storage, network, randomness or wall clock. Runtime owns audio,
subscriptions, lifecycle, session IDs and persistence; UI owns presentation.

## Compile once

- Use quarter-note beats from zero, one-based measures. Prefer explicit measure
  starts/lengths, otherwise derive them from pickup and meter changes. Preserve
  rests and bar lengths. Select inclusive `fromMeasure`…`toMeasure` and
  `trackIds` before hand selection. Reject empty selections and invalid ranges;
  never silently play all tracks or substitute another song.
- Resolve hand by `note.hand`, then a single-hand `track.hand`. With
  `metadata.midi` or `metadata.handPolicy: 'assigned'` (derived drills),
  leave the remaining notes unassigned. They count toward overall practice,
  not either hand's results. Suggestions are not assignments. Older scores
  and checkpoints retain the below-C4 left, C4-and-above right fallback.
  `both` keeps all; `melody` takes the highest selected pitch at each onset,
  not a claim to have separated voices. Pass the song to `resolveHand` so
  that the correct policy applies.
- Stable-sort by beat, pitch, descending duration and ID. Group equal score onsets; do not use the
  player's chord tolerance to merge written arpeggios. At one onset, unison
  duplicates require one key, with the longest duration. `selectedVoices(target)`
  exposes every selected note for rendering, including equal-length unisons;
  do not expand them into separate grades. Keep the source score intact.
  Clip durations at the section end and Melody holds at the next onset.
  A tie must arrive as one sounding span, not a second attack.
- `startIndex` addresses the filtered event list, not a note in the file.
  Start a resumed run at that target; otherwise begin at the section boundary.
  Progress is the fraction of selected onset groups passed, not accuracy.
  `index` is the next required event; `current` is null once attacks end.
  In timed modes the final release/rest can still be in progress.

## Checkpoints and live pauses

`pause(nowMs)` accounts for active time up to that instant, then freezes beat,
elapsed time and grading. Runtime pauses on blur, interruption or device loss
and silences audio. Pausing clears held keys, pedal and provisional matches
without charging an early release. `resume(nowMs)` shifts deadlines by the
pause interval, requires fresh attacks and discards pre-resume inputs.

**Strict Continuous exception:** the live attack index can reach the event
count while the final hold is still unproved. Pausing in that state, or
during any overlapping holds, returns to the earliest unproved onset. Both
live resume and checkpoint recreation require new attacks from there. The
engine measures holds independently but commits successful notes and chords
in onset order, so replaying a melody over an interrupted bass cannot earn
the melody twice. Actual velocity and duration observations remain evidence
of the original attempt. Elapsed practice time does not rewind.

For assessed exercises `studyRun` takes the authored mode and hold rules,
not a route-provided selection or the learner's relaxed octave preferences.
Only a full attempt is resumable. A delivered decision saves its cumulative
grade and the next target to SQLite. If the same input both confirms a
Continuous hold and opens another, `pendingHold` points to the first
unproved onset, not past it. An interruption replays that onset without
claiming a release. Demo, ungraded rehearsal, skipped sections and idle
Wait cannot replace that checkpoint. An in-flight transaction may still
be lost on abrupt process termination; reopen uses the last committed one.

To reopen the **same** session, recreate the same event selection, set
`startIndex` to the saved index and pass `previous: { metrics, elapsedMs }`
from that checkpoint. The engine deep-copies the saved counters, per-note and
per-hand evidence, observations and mistake history. Accuracy is recalculated
from cumulative counts, not averaged across runs or inferred from the index.
Older records without observations start those measurements at zero, without
inventing data. `snapshot().elapsedMs` already includes the saved duration
exactly once. Upsert it directly; do not add the previous time again.

Recreation resumes at an event, not halfway through a chord, hold or moving
beat. It cannot restore sounding keys or partial articulation. Pass the same
checkpoint for a tempo or graded-mode change only if continuing that run.
A new practice session omits `previous`. Demo ignores both previous metrics
and previous time. Use the **paused** snapshot for interruption recovery.
Recreating at the event count means there are no attacks left to play.

## Clock and transport

- Use only `audio.nowMs()` and `InputEvent.timestampMs` in the same monotonic
  domain. `input` advances transport to the event time before matching, even if
  no render tick ran. Track a nondecreasing clock; equal ticks are idempotent.
  Never rewind on late delivery or reopen a resolved event. Use the original
  timestamp for deviations on still-open targets.
- `lesson.millisecondsAt(beat)` is **absolute mapped score time** starting at
  beat zero, independent of pauses, waiting, checkpoints or latency. Each segment lasts
  `beats × 60,000 / effective BPM`. At a tempo change use the new rate from
  that beat onward. `tempo` override scales the whole map relative to the
  initial BPM. Integrate across changes for releases as well as attacks.
  Negative count-in beats use the entry tempo; `snapshot.tempo` is the
  effective rate at the current beat. A 10-nanosecond comparison margin prevents
  floating-point rounding at exact boundaries on fractional native clocks.
- `IDLE` → `start` → `COUNTDOWN` (default two beats, zero skips it) →
  `APPROACHING` through any gap. Inputs before the first practice gate
  cannot queue credit. Wait uses the written entry; Continuous can use a
  negatively calibrated entry during the count-in. `elapsedMs` counts
  active transport time including waiting, excluding pause.
- **Back / Forward 10 seconds:** Wait and Continuous practice move by
  10,000 ms on that scaled map, not by wall time or an estimated number of
  bars. A jump during count-in starts at the selected entry; a closed Wait
  gate starts at that gate. Clamp to the section or loop, keep the running
  or paused state and make an onset exactly at the destination eligible.
  A running endpoint completes or loops on the next tick. An intervening
  rest is not a wait for an already skipped key. Demo and authored
  assessments do not offer these buttons.
- A forward jump does not assess skipped targets. Rewinding rebuilds the
  current pass from the grades for earlier onsets only, including holds
  that settled out of order. Completed passes and elapsed time remain.
  A reopened checkpoint has totals but no target ledger: rewinding into
  that prefix starts a fresh grade rather than counting it twice. A jump
  never earns full-song credit. Runtime drops provisional keys, proof
  windows, backing and old callbacks. `seekCount` resets the visual
  projection without restarting the lesson or remounting the whole stage.
  A live microphone jump keeps the native listener attached. If rewinding
  reintroduces a chord or required overlap that the microphone cannot
  assess, pause at the destination and explain the input restriction.
- **Wait for Me (default):** clamp precisely at the next onset and enter
  `WAITING_FOR_INPUT`. Keep its original due time for feedback. Neither a
  long stall, an early held key nor a wrong attack unlocks it. Require a fresh
  matching attack at or after the line; lateness never locks the student out.
  After success re-anchor subsequent travel to the accepted performance, not
  the original schedule. Never consume a backlog of waiting events.
- **Continuous:** keep the score running. Timing half-window in ms:
  `clamp(quarterMs × levelFactor, 40, 220)` with beginner/intermediate/advanced
  factors `0.24 / 0.16 / 0.10`. Split overlapping adjacent windows at their
  midpoint; ties go to the earlier target. Signed deviation is
  `attackMs − latencyMs − dueMs` (positive = late). Apply calibration once,
  including when closing deadlines, never to travel or hold lengths. Accept
  both window edges. After the late edge, mark each missing pitch once, even
  across a stalled tick. An immediately late attempt at a missed pitch adds
  timing evidence without reopening it or also charging an extra. Wait uses
  timing tolerance for feedback only once the note reaches the line.
  At launch, a negative offset can move the first legal attack, **not**
  the displayed count-in. For example, at 120 BPM with two beats of count-in
  and −150 ms calibration, an attack at 850 ms is on time for the 1,000 ms
  downbeat, including when restarting at a saved target. A beginner's late
  edge is 970 ms; 1,000 ms is genuinely late under that calibration. When
  the calibrated center would precede Play, a loop restart or an interrupted
  hold's retry, clamp that center to the first playable instant. Use this
  same offset for grading and deadlines; later notes retain their normal
  compensation.
- **Demo:** follow the mapped score through the final release/rest, ignoring
  student input and producing no grades, mistakes or saved practice. Runtime
  plays the selected score, not simulated correct input. `index` advances at
  each due onset, including on `start` when count-in is zero. For MIDI, the
  final Demo boundary is the file end (or a longer reviewed note), not a
  padded notation bar. This does not shorten graded practice. The native
  [App piano queue](MIDI_PLAYBACK_ARCHITECTURE.md) plays every selected
  voice, including multiple instances of a single grading target. A delayed
  display reader reconstructs held and pressed keys, never replays attacks.
- **Hear other hand:** this optional playback setting is not part of a
  checkpoint or global preferences. In Left or Right practice with Touch
  or MIDI and App piano, select the opposite assigned part from the same
  tracks and measures. Never infer a missing hand from pitch. The existing
  transport schedules its notes from mapped `beat`, not learner `index`.
  A closed gate admits no new onsets. A sound already playing, including
  a CC64 tail, can finish while waiting; resume restores only its unspent
  duration using active elapsed time. A jump starts at the new position without
  earlier pedal tails. Completion silences the backing. The [independent
  audio owner](AUDIO_ENGINE.md#playback-and-cleanup) never adds input,
  key travel, decisions or credit. Demo retains its own selected part.
- **Rendering:** sample `beat` at `clockMs`. Interpolate only while `moving`,
  at `tempo`, no farther than `boundaryBeat`: the next gate, tempo-change
  boundary or section end. During count-in use the entry beat as the limit.
  Invalidate interpolation on a changed `revision` or lesson replacement.
  `holdProgress`, when present, is the least-complete pending hold fraction.
- `CORRECT`, `WRONG_INPUT` and `RETRY` report transitions, not blocking
  animations. Completion takes priority. Wait finishes after the last accepted
  target; continuous waits for section end and final grading deadline. At
  `COMPLETED` further ticks/input do nothing. A loop instead increments
  `iteration` (first pass is 1), resets gates and playhead to the section start, and
  retains cumulative metrics. Count-in and resume offset apply only once.
  Never carry credit across passes.

## Matching and duration

- Microphone practice checks the remaining selection for chords and, in
  strict Continuous, overlapping holds. A non-looping run can switch to the
  microphone after its last chord. A loop checks the entire selected pass.
- Deduplicate by event ID **before** advancing or scoring, remembering the last
  1,024 IDs. Each input edge needs a unique ID. Track physical presses by
  source, channel (default zero) and MIDI pitch.
  Treat velocity-zero note-on as note-off. Ignore duplicate downs while
  physically down, orphan releases and stale releases predating a newer press.
  Repeated score pitches require release and a new attack.
- Match exact MIDI first. With `tolerateOctave`, allow the same pitch class
  in another octave, preferring the closest unmatched target. One press cannot
  satisfy two octaves. `matched` contains expected pitches; `wrong` contains
  played pitches. An incorrect first pitch is always wrong. Unexpected extra
  keys during a partial chord/hold never fill a slot; `penalizeExtras` controls
  whether they cost accuracy. Do not erase valid chord members on a wrong key.
- First chord member starts `PARTIAL_CHORD`. Require all distinct members
  sounding together within inclusive `chordWindowMs` (default 200 ms),
  bounded also by the continuous deadline. A released, unsustained member no
  longer counts. On timeout record one failed attempt, clear the partial and
  `RETRY` with fresh attacks. In Wait the same chord stays at the line.
  Continuous never extends its deadline for retries. At the deadline, charge
  missing pitches and grade the members actually played; a partial chord
  cannot earn a successful chord attempt.
- `held` means sounding, including MIDI keys released under sustain. Pedal-up
  releases only lifted keys on that channel. A physical re-strike under pedal
  is a new attack but does not interrupt an already sounding strict Wait hold.
  Pedal alone cannot match a target.
- By default, accept complete attacks immediately and observe actual releases
  without blocking. In `strictHold`, require each matched sounding span to
  reach its mapped duration from its own attack, clipped to the section end.
  In Wait keep the event pending until proven; early release records `hold`
  and retries it. Credit successful hold time toward the following gap, capped
  at the next strike, so it is neither played twice nor allowed to skip a note.
  A tick can verify a still-sounding **matched** hold, never invent an attack.
  Touch is synchronous. MIDI and microphone releases may arrive after a
  render tick with earlier timestamps. An ordered edge from the same source
  proves elapsed sound through its timestamp, even when the render clock
  is ahead. This includes a new attack on the next beat and a pedal lift.
  Without such an edge, only strict hold confirmation reserves time for
  in-flight releases: 64 ms for MIDI (two 32 ms practice pulses), 112 ms
  for microphone (32 ms half-window, four 12 ms dropout hops and one pulse).
  The progress indicator can reach 100% before confirmation. These bounds
  are scheduling allowances, not measured hardware latency or added note
  length. A successful hold still counts exactly the written duration.
  A release delayed beyond confirmation cannot undo an already committed
  grade. No delay is added to travel, touch, non-strict attacks or Demo.
  In continuous mode monitor holds independently of later onsets; score short
  releases once without rewinding. For a bass note that spans later melody
  attacks, use Continuous to grade simultaneous independent durations; strict
  Wait deliberately serializes gates. An interrupted/unobserved release is
  not evidence of a short hold.
- An authored `assessRelease` exercise instead needs an actual release
  within a quarter of the mapped duration on either side of the target,
  capped at 250 ms each way. Keys sustained by CC64 resolve on pedal lift.
  Crossing the upper limit after the same source delivery allowance fails
  once as `overhold`; a tick can never earn credit. The cue identifies the
  due key(s), including different lengths within one chord. The ordinary
  Strict hold setting still means a minimum duration only.

## Evidence and adaptation

Count accepted target pitches, wrong attempts, continuous misses and charged
extras separately. In Wait commit provisional chord/hold credit only on success.
Accuracy is `100 × correct / (correct + wrong + missed + extras)`, zero with
no attempts. Wrong octaves and early releases are diagnostic subsets, not
additional denominator terms. Keep expected-note and resolved-hand hits,
chord attempts, in-window timing hits and signed and absolute timing totals.
Velocity count, sum and extremes use MIDI note-on velocities only, not touch
defaults or inferred microphone dynamics. Non-strict durations use observed
releases during practice; successful strict holds record the duration proven,
not an assumed later release. Keep counters and the last 128 `Mistake`s with
target note ID and beat, not an unbounded input stream.
When at least two attacks have complete local timing evidence, Results
shows the population standard deviation of signed onset errors. It measures
steadiness, not accuracy: consistently late playing can have zero spread.

`makeDrill` ranks repeated errors by measure, hand and kind, breaking ties by
recency. It copies the weak bar and, if available for that hand, the preceding
bar. It preserves both hands for chord errors, rebases score and measure
offsets, meter, tempo and key changes, and scales the tempo map to 80%.
It gives a specific correction, for example finding the correct octave or
landing a triad together. IDs begin `drill-`, distinct from bundled `keyflow-`
IDs. The caller adds a run-specific ID when saving another copy.

### Original lesson sequence

Each of the 25 playable `manual` songs has a stable ID, difficulty, skills,
measurable objective, plain-language explanation, useful fingerings and a
graded exercise. Demo plays that exact material first; replay in Wait, then
try continuous when ready. The studies span 107 bars and fit a 61-key keyboard.

| Stage | Listen, then play | Teaching focus |
| --- | --- | --- |
| Find home | C4–D4–E4–G4 | Locate C left of two black keys; name each step and skip. |
| Same name, new place | C4–C5 and back; black-key groups | Find octaves, semitones and neighboring sharps. |
| Two five-finger shapes | Right C4–G4; left C3–G3 in reverse | Number fingers from each thumb; isolate each hand. |
| Pulse and space | Quarter taps, half-note holds and a silent beat | Count through rests; release on the indicated beat. |
| Reading landmarks | Treble G4, bass F3, then steps around each | Read from a clef landmark rather than memorizing a tile color. |
| Scales and crossings | C major, then G major with F-sharp | Prepare the thumb crossing; keep an even pulse going both ways. |
| Chord colors | C–E–G, then C–E-flat–G | Hear major/minor; land three keys together. |
| Nearby inversions | C–E–G → C–F–A → B–D–G → C–E–G | Keep common tones and minimize movement. |
| Broken shapes | Ascend and descend the same triads in eighths | Distinguish a rolled pattern from simultaneous attacks. |
| Independent hands | Sustained left roots under a right-hand answer | Isolate parts, then coordinate releases and changes. |
| Changing accents | Three-beat waltz, then two groups of three eighths | Contrast 3/4 with 6/8; count off-beats and ties. |
| Expression and harmony | Loud/soft echoes, pedal changes, natural and harmonic minor | Shape dynamics and hear the raised seventh resolve to A. |
| Lantern at the crossing | Eight bars in two parts with tempo changes | Connect independent hands, off-beat entries, balance and phrasing. |

`recommend` uses experience and demonstrated `notes`, `rhythm`, `right`,
`left`, `chords` and `reading` skills. A real unfinished lesson takes priority.
Otherwise repeated octave, chord, hold, timed or hand errors in recent practice
can prompt a prerequisite. Goals and short daily targets break ties. A
completed run with correct pitches and at least 85% accuracy advances the
path only if `fullSong !== false`. Neither time alone nor a selected loop is
mastery. Microphone recommendations exclude overlapping notes and chords.

Progress uses the recommended study's difficulty for the current lesson
level, not a proficiency certificate. Songs learned counts each available
piece or study with a passing full run once, excluding generated drills.
The per-pitch practice milestone is at least five target attempts and at
least 90% correct across local runs. The Library filters by latest run
instead: a finished section is still in progress for the full piece;
Recently played lists attempted pieces newest first.

## Verification

### MIDI validation and interruption results

The development lab and tests import `validationSong()` directly from
`src/engine/validation.ts`, not the production barrel or curriculum.
`keyflow-validation` is one 4/4 bar of quarter notes at 100 BPM. The engine
tests send timestamped input events to `createLesson`, not raw MIDI packets.

- **Wait:** a wrong D4 before C4 stayed down until the D4 gate. Repeating
  that down did nothing; an explicit release and new down worked. The
  C4–D4–E4–G4 gates were 600 ms apart. Replayed IDs did not move the clock.
  The run ended with four hits, one wrong note and 80% accuracy.
- **Triad and duration:** incomplete, duplicate and incorrect C4/E4/G4
  attempts did not advance. G4 at 201 ms exceeded the 200 ms window;
  fresh simultaneous attacks succeeded. A strict two-beat C4 failed at
  1,199 ms; 1,200 and 60,000 ms each proved exactly one 1,200 ms hold.
  A velocity-zero lift under sustain on channel 15 survived pedal-up on
  channel 0, even with both channels playing the same pitch.
- **Regression:** before the fix, two engine cases and the independent
  transport checkpoint case failed: pausing during G4 saved index 4 rather
  than 3, and replay skipped the required hold. Now a fresh G4 can finish
  the run; silence on restart produces one miss and 75%, not 100%. A
  sustained bass with overlapping notes also replays without double credit.

Windows, Node v26.13.0, 2026-12-25: the following scoped commands passed
(36 tests, 0 failed or skipped; TypeScript and ESLint exited 0).

```powershell
.\node_modules\.bin\tsx.cmd --test .\src\engine\lesson.test.ts .\src\engine\teaching.test.ts .\tests\lesson.test.ts .\tests\transport.test.ts
.\node_modules\.bin\tsc.cmd --ignoreConfig --noEmit --strict --noImplicitReturns --noFallthroughCasesInSwitch --esModuleInterop --module preserve --target esnext --skipLibCheck .\src\engine\lesson.test.ts .\src\engine\teaching.test.ts
.\node_modules\.bin\eslint.cmd .\src\engine
```

**Remaining boundary:** a live strict Continuous snapshot with `holdProgress`
is not a safe persisted checkpoint. The runtime must defer periodic saves
while that proof is pending or use `pause()` before saving. The persisted
index alone cannot reconstruct sounding keys after abrupt process death.
These host checks do not establish Android unplug notification timing,
physical MIDI behavior, acoustic detection, audio output, frame rate or latency.

### Additional host traces

- On both native sources, a 2,000 ms attack, 3,008 ms tick and subsequently
  delivered 2,960 ms release must record 960 ms and a 40 ms shortfall, just
  as without the tick. Test Wait retry and Continuous completion, delayed
  pedal lift, immediate touch proof, timestamped next attack and automatic
  confirmation when there is no release. At 120 BPM, check −150 ms entry
  in a new run, at a saved index, without count-in and after interruption.

- At 60 BPM, two count-in beats, C4–D4–E4–G4 at beats 0–3: start at 0 ms,
  C4 due at 2,000. A tick at 3,500 still shows beat 0/index 0. F4 at 3,600
  is wrong. C4 at 4,000 unlocks D4, approaching at 4,999 and waiting at
  5,000. Play D4/E4/G4 at 5,000/6,000/7,000. Expect completion, four correct,
  one wrong, 80% accuracy and a late C4. Replaying an input ID changes nothing.
- C4/E4/G4 attacks at offsets 0/100/200 ms pass a 200 ms chord window;
  201 ms expires it. Exercise extra-key policy, partial release, octave
  leniency and repeated C4 across a pedal lift. A one-beat strict C4 at
  60 BPM fails at 999 ms, succeeds at 1,000, including under sustain.
- Change 60→120 BPM at beat 1: beats 0→2 take 1,500 ms. Test a hold across
  that change, latency signs, inclusive timing edges, pause mid-chord,
  backward ticks, long stalls in every mode, section loops, filtered resume,
  pickup and meter changes. Verify every phase, no duplicate misses and
  no demo grades. Recreate a paused run twice, compare cumulative timing and
  accuracy, and exercise old checkpoints without observations. Validate all
  authored studies and replay them in Wait, strict Continuous and Demo with a
  fractional tempo and a nonzero monotonic origin. Check recommendations and
  source-based drills against empty, interrupted and completed histories.
