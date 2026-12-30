# KeyFlow engineering status

This is an evidence log, not a claim of release readiness. The user’s primary
setup is an Android tablet in landscape with a piano. Phases 0-9 below are
dated development history, including failures and checks that were unavailable
at the time. Older hardware checks are not evidence for a new build.

## Optional Google sign-in, December 29, 2026

Profile now opens Google sign-in in the system browser through Supabase.
The [setup guide](docs/DATABASE_SCHEMA.md#google-sign-in-on-android) lists
both redirects and the two public settings needed when the APK has no
project. Email/password and explicit sync remain in Settings. Signing in
does not pair the library, send progress or change stored music.

Typecheck and lint passed, along with 66 data and Discover checks and 25
selected mounted cases. The Profile case exercised the Expo Android auth
session, Router, Supabase SDK and in-memory SQLite with simulated browser
events, storage and HTTP. It covered setup, cancellation, a rejected
redirect, retry, a single code exchange, session restoration and sign-out.
No live project, Google account or Android device was used. Browser consent,
the physical return to KeyFlow and live server policies remain unverified.

## Straight falling notes and continuous entries, December 28, 2026

The [10:02 IST tablet capture](docs/TILE_PREINITIALIZATION.md#the-stationary-burst-and-the-camera-turn)
on `9002749` confirmed a burst deep in the roll without a keyboard move.
Withholding publication for 7.041 seconds reproduced it on the host.
The same score also exposed a separate issue: a late camera turn could
bring D6 in at the rail. The recording does not identify which Android
thread was delayed.

`658c07b` made every falling lane flat while preserving the 3D keys and
94% lane width. The display now selects the current page from score
time and reuses prepared ink. The [camera](docs/ADAPTIVE_KEYBOARD_VIEWPORT.md#planning-a-clear-turn)
plans for complete descents and holds; if a finger blocks a turn, the
header explains when following is paused. In the matched host replay
all 1,493 voices arrived without the old 45 late publications, 30 side
entries and 13 mid-roll removals. The Large tablet-sized field needed
46 instead of 32 white columns for this piece.

The [735-score matrix](docs/ADAPTIVE_KEYBOARD_VIEWPORT.md#score-time-matrix)
checked all four modes in three fields at 0.5×, 1× and 2×. No automatic
turn cut through a lane. These are geometry checks, not device films.
The [mounted replays and costs](docs/TILE_PREINITIALIZATION.md#what-an-entry-measurement-means)
show why a dropped frame can still advance farther than two units, and
why dense-page drawing time remains a risk.

**Integrated revision `e2bd5a8`.** Typecheck and lint passed. The Node
run passed 713 cases; the one opt-in release renderer case passed
separately. The host runs passed 28 native checks, 49 MIDI/audio tests
and 235 mounted tests in 16 suites. All 735 originals passed preflight.
The [ARM64 owner build](docs/MIDI_PLAYBACK_TEST_RESULTS.md#android-acceptance)
retained the previous signing identity. Building the defaults again
removed the private content and counters and reproduced the first
standalone APK byte for byte.

**Moto Pad, 12:45 IST.** One in-place update from `9002749` succeeded.
In the [two physical openings](docs/TILE_PREINITIALIZATION.md#moto-pad-opening-comparison),
114 of the same 237 incoming notes appeared late on the old build.
All 237 entered at the top on `e2bd5a8`. The revised field also showed
the high chord without a pan. The silent capture did not cover the
whole piece or establish smooth 60 fps. An activity change ended the
pass after the recording was saved; return to Home was not verified.

## Tile width and mid-song entry, December 28, 2026

The [projected width comparison](docs/ADAPTIVE_KEYBOARD_VIEWPORT.md#width-comparison-with-the-camera-held-constant)
uses the same camera and score position before and after. Each single
lane now spans 94% of its own white or black key. Simultaneous
semitones have a local separator; unisons keep separate voices. In 54
host Skia frames, 779 unsplit lanes matched their projected centers and
target ratio. Forty independent pixel scans were within half a pixel
of center and one pixel of width at 2×.

The [second tile-entry reproduction](docs/TILE_PREINITIALIZATION.md#mid-song-cue-reveal)
found a native direction badge hiding an on-time D3. When it narrowed
at 45.000 seconds, the already descending note appeared fully formed.
The fix reserves header space outside the field, without changing the
score, timing or opacity. Full host replays of private ordinal 553
matched the previous schedule and entry positions in Auto Fit, Full
Keyboard, portrait, Melody and delayed-update runs. No badge crossed
the corrected runway. These are workstation results, not confirmation
of the user's device symptom.

The combined tree includes [MIDI discovery and preview](docs/MIDI_SEARCH_TEST_RESULTS.md)
from `73b7a3c`. Cropped previews keep both directions in a fixed row,
without restarting the score. The combined Auto Fit replay matched the
corrected film's 7,121 samples and the lossless crops of both cue changes.
The owner preflight passed 735/735 with no unfiled cards. The upgrade
rehearsal preserved the originals and user edits, and the two viewport
replays accounted for all 802,173 selected attacks per field.

Typecheck and lint passed. `npm test` passed 710 cases; the opt-in
release renderer case passed separately. The host runs passed 28 Kotlin
checks, 47 MIDI/audio checks and 229 mounted tests in 16 tracked suites,
plus one local Skia import replay. An initial Jest run also discovered
archived baseline tests without their dependencies. The rerun used the
current suites after isolating those copies.

**ARM64 package check (host only).** `900274990e887cf13aab07378d8290b4e87fb5f9`
is the combined product revision. The owner APK matched the archived
`a7f53b4` package (`app.keyflow.piano`, version code 1), permissions,
single v2 signer and public key. It contained 126 offline editions and
735 verified originals across 16 primary categories, with playback
counters enabled. Both default builds had no owner content or counters.
The restored APK matched the first default byte for byte (56,796,847
bytes). Local receipts: `test-results/{standalone,private,restored}-9002749/package-check.json`.

**Moto Pad, 09:31 IST.** The [owner update](docs/MIDI_PLAYBACK_TEST_RESULTS.md#android-acceptance)
from `a7f53b4` to `9002749` succeeded in place. The installed APK matched
the verified bytes, the UID and first install time were unchanged, and
the existing learner Home reopened. The next check could not verify
an awake, untouched owner session. Testing stopped before opening the
Demo or online search. The later test-only handoff captured the
opening of the ungraded Demo on this release.

## Adaptive keyboard, tile entry and Library upgrade

The [adaptive keyboard](docs/ADAPTIVE_KEYBOARD_VIEWPORT.md) uses the
selected voices and measured panel, not a fixed tablet octave count.
In a 1280 × 600 host field, the C4–G5 example went from 36 to 14 white
columns. The same projection drives the keys, falling lanes, touch and
contact effects. A local replay of 735 imports accounted for all 802,173
attacks per orientation-sized panel, as visible keys or edge cues.

The [tile-entry report](docs/TILE_PREINITIALIZATION.md) records the
late-picture reproduction. During a 2.25-second JS delay a G#3 first
appeared at 80.5 in the old picture and 1.0 with preinitialization. All
18 new vertical entries matched the continuous control's first body
frames. These were host Skia rasters with an imported MIDI, not Android
captures. The broad check passed 700 Node tests with the opt-in renderer
case passed separately, 227 mounted tests, 28 native host checks and
45 MIDI/audio tests.

The integrated `c982550` Library migration assigned a primary category
to each of the 735 local originals across 16 categories. The SQLite
upgrade rehearsal retained the original bytes, prior edits, a deletion,
favorite, session and zoom; a second open made no further changes.

At `a7f53b4`, the local ARM64 candidate matched the previous `f41d5d9`
package ID, version, permissions, single v2 signer and public key. The
owner build contained 126 offline editions and 735 verified private
originals. Rebuilding without the private selector produced an APK
byte-for-byte identical to the initial default build, with all 126
offline editions, no private originals and no playback counters.

**Moto Pad, December 28, 2026.** The [in-place owner update](docs/MIDI_PLAYBACK_TEST_RESULTS.md#android-acceptance)
to `a7f53b4` retained the UID and first install time. The Library showed
126 offline arrangements and all 16 expected primary category counts,
totaling 735. A real imported melody opened in landscape Concert with
Auto Fit G3–B4. The retained still is **before Play**. A subsequent
activity change stopped the run; no device movie, playback counters or
final screen were confirmed. Motion, controls and portrait checks need
a fresh idle handoff. The earlier host comparison is not tablet footage.

## MIDI playback and private Library

The [playback report](docs/MIDI_PLAYBACK_TEST_RESULTS.md) separates host
rendering from Android acceptance. The original Für Elise now produces all
905 attacks even during stalled UI reads. The native scheduler follows
source note instances, key-up and CC64 separately. Live Concert touch and
Lock, learning jumps and Sustain in the player's Playback sheet share
the same transport without altering the source. The normal Library now
has 126 offline editions across 101 playable titles; 160 need an import.
An explicitly selected local-only pack passed 735/735 preload checks,
including four long-pedal files that formerly failed before Play. No
private originals or metadata are part of the tracked content.

At `f41d5d9`, the host replay verified 234,958 attacks and releases
across 141 runs. The separate 735-file check covers import and scheduling,
not 735 audio renders. The ARM64 owner-only APK contained the 735 originals;
a fresh selector-free rebuild restored the byte-identical default APK with
none. The [Moto Pad update](docs/MIDI_PLAYBACK_TEST_RESULTS.md#android-acceptance)
retained the installation and verified four private genre shelves.
An activity change stopped observation of the original Learn Demo after
the 90.8 s sample. Full playback and device underruns remain unverified.

## Academy integration: catalogue and teaching data

The integrated Library adds private transposed copies, edition actions and
playable-first discovery. Joplin's additional performance brings the offline
catalogue to 121 arrangements (82 MIDI, 39 written) across 96 playable
titles. The other 160 catalogue entries require an import. The integrated
offline runner covered all 121, and mounted Library and repertoire practice
passed. See the [QA report](content/qa/QA_REPORT.md) for remaining gates.

The authored [Academy](docs/ACADEMY_CONTENT.md) includes 80 lessons and
334 exercises. The host content replay and pack checks passed (18 tests).
The generated index records evaluator counts, tempo and input availability;
neither staging nor a previously built optional pack may remove the 39
required scores.

**Prescriptions and recovery.** SQLite registers these IDs separately from
the source editions. A rehearsal, Demo, jump, alternate hand or shorter
selection cannot save as the assessment. Restored and explicitly synced
summaries must match the authored rules. No selection, raw input or new
cloud field is sent. The host replay now uses actual count-ins. Checkpoint,
sync and course cases passed (40), as did 36 mounted controls/runtime cases.

**Lesson flow.** Learn opens the Academy; Quick studies retains the original
curriculum and placement. Lesson explanations, demonstrations, guided tasks,
rehearsals, graded practice and assessments use the same piano, score,
transport and evaluator. Both the lesson and the player enforce prerequisites.
Results read the saved attempt, not the display clock. The authored course
and recovery suite passed 17 host cases. Seven selected mounted route cases
passed, including the original path, Demo to guided MIDI, a wrong note,
zero-star guidance, next-lesson unlock, grade isolation and a left-hand
60 BPM checkpoint with a four-beat count-in and failed final release.
Native audio, hardware, Skia pixels and physical device performance were not
exercised by these tests.

**Progression.** The skill tree, linked assessments, named playing challenges,
bosses, stars, XP, personal bests, achievements and rolling weekly goal use
saved evaluator evidence. SQLite restore and repeated plays retain the best
earned values, not a repeat payout. A zero-star pass is distinct from skill
credit. Host progression, recovery, activity and transport checks passed
53/53, including replay through every assessment and challenge. Thirteen
selected mounted learner/progress cases passed. None use live equipment.

**Learning from songs.** Home returns to the active Academy task separately
from Quick studies and Library resumes. The 154 catalogue exercises link to
their exact editions. The reverse links use the selected version, not the
song title. Private scores can suggest a relevant skill on different music.
Earned tasks inform recommendations without unlocking an arrangement or
turning a missing file into a playback action. The recommendation and
progression tests passed 31/31. Ten targeted mounted cases passed, including
an 11-key phrase played through the MIDI input callback, returning to the
16-measure source without passing it, and corrupt or unavailable editions.

**Integrated host acceptance, December 27, 2026.** The Library keeps all 120
previous editions and adds a live MIDI of *The Entertainer*, not another
title. Of the [60 requested selections](docs/KEYFLOW_REPERTOIRE_CATALOGUE.md#priority-coverage),
10 have 22 offline editions; 50 need a local import. All 25 Quick studies
remain separate from the 10 Academy worlds. All 334 exercises passed with
simulated MIDI and Touch and rejected empty and wrong input. Of those, 160
also support monophonic microphone practice. The 27 exercises with an
available second part offer **Hear other hand** with Touch or MIDI and App
piano, off by default. Demo plays the assigned part. Lessons, practice
controls and resume prompts show the printed bar, including pickup 0;
selection and storage still use local one-based indices.

The offline production loader and score-time replay passed 121/121 editions
in 1,035 complete runs and 121 loops (507,077 graded events). Mido 1.3.3
matched all 82 MIDI files, 78,403 notes and 249 tracks. The local evidence
is in `test-results/academy-host/{repertoire,mido}.json`.

`npm run test:all -- --runInBand` recorded **901 fresh passes, no fresh
failures, 8 skipped and 7 not run** in `test-results/logs/runner.json`.
This includes 201 mounted cases, 25 Kotlin cases, five MIDI replays,
seven host benchmarks and inspection of two pre-existing APKs. The two
opt-in Node cases (Mido fixtures and production renderer) passed separately;
the other omissions concern Android emulator capabilities. The three
previously failing mounted cases passed together cold. They now inspect
the persistent body between both effect planes and distinguish the USB
diagnostic observer from practice input while the final key returns.

The combined report **exited 1**: it retains five prior device failures
and five prior print-recognition failures from external logs. They were
not rerun. These host results do not verify a new APK, tablet performance,
live audio, physical MIDI equipment or a live sync account.

## Live recorder handoff

The Moto Pad reproduced a second problem on `c8a6a10`. Concurrent
airborne notes reversed together while the rail stayed fixed. Satie
frames 956 to 957 showed all eight matched endpoints moving up
22.43-23.51 capture pixels. Chopin frames 330 to 331 showed the same
thing on all 25 matches (24.68-28.53 pixels). A controlled Skia
traversal reproduced a first draw of 48 after the old mapper drew 89.
The [recorder change](docs/KEYFLOW_ANIMATION_PERFORMANCE.md#changing-a-live-recording)
addresses that handoff, independently of the earlier body/clip fix.
The controlled native-container regression, mounted Demo, typecheck,
lint, clean install and local ARM64 assembly passed.

**Moto Pad, December 27, 2026.** The app was updated once in place from
`c8a6a10` to `5a23b0d38810892cab1d0529abcc7b2d551b5b1e`. At 12:38:26
device time the installed APK matched SHA-256
`eb36e9c0a0497b672924046eac782e25b68417e6dbc81a0326e142ddacddb51e`.
The release kept the signer, package, owner UID and first install time.
The Metro map matched the patched source. The embedded Hermes worklet
at byte offset 1164235 refreshes the values before handing over the
recorder, then disposes the wrapper. The prior APK lacks that refresh.
No uninstall, data reset, global sound change, MIDI, mic or speaker test.
Both ungraded Silent Concert runs returned to Home.

| Original MIDI | Eligible adjacent video pairs, before / after | Confirmed reversals, before / after | Worst median retreat, before / after | Unrecorded HWUI jank, before / after |
| --- | --- | --- | --- | --- |
| Satie, Gymnopedie No. 1 | 985/991, 914/953 | 9 / 0 | 23.04 / 0 px | 20/816, 23/822 |
| Chopin, Prelude Op. 28 No. 7 | 828/846, 808/814 | 6 / 0 | 32.07 / 0 px | 39/596, 50/634 |

The worst Chopin pair (791 to 792) had seven coherent endpoints out
of eight, across five pitches. The 25/25 example above had a median
retreat of 27.43 px. Measured reversals include the count-in. After
the first crossing, the earlier runs had eight and three respectively.
No such retreat was observed after the change. **Occasional repeated and
late frames remain.** Unrecorded HWUI p50/90/95/99 went from 19/34/36/40
to 19/34/36/42 ms and 22/40/44/53 to 25/44/48/61 ms. This is not an
across-the-board pacing improvement. The piano-roll SurfaceView is
separate: p95 actual-present gaps around estimated contacts / between
contacts went from 16.91/16.70 to 16.71/16.70 ms for Satie and
25.03/25.07 to 25.03/25.02 ms for Chopin.

Local proof: `test-results/standalone-5a23b0d/package-check.json`,
`moto-contact-5a23b0d/installed.json` and `onsets-{c8a6a10,5a23b0d}/`
under `test-results`. Each piece has `trace.json` (no recorder),
`movie.json`, `video.json`, `pixels.json` and the app-only capture.
`onsets-5a23b0d/comparison/` has matching-frame data, `summary.json`,
contact sheets and both `*-contact.mp4` excerpts at original speed
and 8x slower without interpolation. The Satie accessibility read
failed after each sample; the same uninterrupted ungraded Play event
was verified before pausing. These results apply only to these recordings.

## Academy foundation and shared assessment

The library checkpoint before expansion is `e9513d1`: 256 titles, 96
with playable editions (81 MIDI and 39 written arrangements), 160 needing
an import and 25 existing studies. Part-specific review and the bounded
one-bar pickup run through the same selection and transport as accompaniment.
The integrated checks passed 189 Node cases and 34 mounted cases. The
release-only evidence test was not enabled in this pass.

The [shared evaluator](docs/LESSON_ENGINE.md#matching-and-duration) now
supports optional release-window exercises. Host traces distinguished short,
stuck and properly released keys, sustained chords, pauses, signed timing
errors and missing chord tones. Minimum-only Strict hold remains unchanged.
91 engine/transport/scene tests and 31 mounted practice/results tests passed
(two gated cases skipped); scoped lint and typecheck passed. No hardware
or network service was used.

Assessed exercises now have a protected selection and a separate ungraded
rehearsal. The host interrupted a mounted phrase after one wrong and one
correct attack, reopened a serialized SQLite image before blur, and found
the next target and both grades intact. A simultaneous hold confirmation
and next onset persisted just the proven prefix. This boundary passed 66
engine/transport/session and 36 mounted control/runtime cases. The confirmed
foreground retry path uses only [summary fields](docs/DATABASE_SCHEMA.md);
no live cloud account was used. This is not yet end-to-end Academy evidence.

## Dense passages and sustained contact

**December 27, 2026 - host only.** A parsed four-second C4 under 40 short
D4 attacks exposed a separate effect loss. At 730 ms, after a 120 to
240 BPM change, the clipped C4 still reached the rail at 398 and its
lever was down, but newer spent effects had evicted its contact strip.
The pending and active windows now keep sounding chords before tails.
The [mounted cases](src/visuals/practice.ui.test.tsx) checked the actual
fallback drawing commands in Demo and MIDI Continuous, with and without
a frame before the stall. The strip reached 398 at 730, 900 and 3,200 ms
in all four runs. The 24-group and 128-lane ceilings are unchanged;
the [lane test](src/visuals/effects/particles.test.ts) also checks that
an eight-note chord is evicted whole rather than partially drawn.

## One-hand accompaniment

**December 27, 2026 - host only.** Practice controls now offers **Hear
other hand** in Section and Playback. It starts off and requires a known
two-hand split, Left or Right practice, Touch or MIDI and App piano.
The [transport](src/practice/transport.ts) plays the complementary source
part, not a split at middle C. It follows the score through Wait gates,
Continuous, tempo changes, pedal, pause, jumps and loops. A regression
test reproduced reattacking a full 1,500 ms pedal tone after 400 ms
waiting and a pause. Resume now gives it 1,100 ms, or nothing if it ended.

The [imported Aria journey](src/import/midi-lesson.ui.test.tsx) drove
the mounted controls and a recording sink. The bass sounded while
the right hand waited, then shared D4 without lifting the learner's
key. Only the played right note entered the saved attempt. Typecheck,
lint, 32 transport/bridge tests, 20 mounted controls/import tests and
25 Kotlin host checks passed. The [mixer](docs/AUDIO_ENGINE.md#playback-and-cleanup)
kept the learner's PCM intact after 31 backing attacks and a loop reset.
These checks used no tablet, live microphone or speaker output.

## Continuous tile contact and independent key travel

**December 27, 2026 - host evidence.** The cue-dependent opacity in
`fed6675` (`Tiles.tsx:273`, `Materials.tsx:249`) dimmed whole notes.
The separate retraction was a paint gap: `Tiles.tsx:48-58,308` removed a
band that `effects/maskShader.ts:73-74` only partly replaced. A controlled
120 Hz host replay with that contact path reproduced the gap at a steady
cadence even though the projected bottom never moved backwards. At 0, 25
and 50 ms the isolated body ended at 406, 403.5 and 401.5; including the
edge gave 406, 404 and 403. Turning the effect off eliminated the gap.

The [runway](docs/VISUALIZER_RENDERING_ARCHITECTURE.md) now keeps one
opaque body per selected voice, one score origin through window changes,
one fixed strike clip and an internal reaction edge. The same samples
ended at 406 throughout with SkSL, Low strips and effects off. The
Demo schedule drives keys and contact without inventing student decisions.
Live MIDI observes distinct channel-local attacks and releases independently
of scoring. At non-strict Wait teardown the last held chord returns visually
after each written duration, not on a fabricated note-off.

**Host-only recordings** in `test-results/contact/` use the mounted
import, SQLite, practice transport and production Skia drawing tree in
CanvasKit. `KeyFlow-host-sustain-pause.mp4` (Moonlight) and
`KeyFlow-host-chord.mp4` (Gymnopedie) have corresponding
`KeyFlow-host-sustain-4x-slow.mp4` and `KeyFlow-host-chord-4x-slow.mp4`
contact crops with no interpolated frames. The four-second C#3 retained
one body with center alpha 255 and no contact gaps across 480 moving
samples plus 72 paused frames. The 60 Hz chord showed independent white
and black lever travel and return; adjacent keys stayed put. `before`,
`fixed`, `low-after`, `off-after`, `moonlight` and `satie` contain local
`trace.json` records. Diagnostics are not part of the app.

Typecheck, lint, 110 focused Node and 26 mounted tests passed, including
the [Kotlin MIDI replay and parsed short, medium, long, repeated, pedal,
chord and pause cases](src/visuals/practice.ui.test.tsx). App piano sent
Demo notes to a test sink; Silent sent none. Changing visuals in Wait did
not autoplay. No tablet, live instrument, microphone or speaker access.
Sampled host frames are not Android frame-rate, driver or latency evidence.

## MIDI performance and notation integration

**December 27, 2026 - combined offline host checkpoint.** `f368a71`
integrates contextual notation `db6c557` with the production-loader QA
in `11be51e`. `2f1ac1d` contains only the two changed generated reports.
The [runtime loader](docs/SONG_INGESTION_PIPELINE.md#loading-an-arrangement)
uses the file's own MIDI events for 81 publisher performances. For 39
printed editions it creates MIDI in memory, re-reads it with the production
reader and keeps the written score, pickups and credits. Comparing the
[runtime songs against independently parsed originals](tests/score-midi-catalogue.test.ts)
gave 80,970 notes, 80,970 tiles and 80,959 physical targets. No original,
catalogue metadata, licensing record or source lock changed.

[Estimated notation](docs/MIDI_NOTATION.md#runtime-integration) now follows the
actual selection in review, details and practice, including after SQLite
reopen. The [three Aria journeys](src/import/midi-lesson.ui.test.tsx) cover
automatic and learner-chosen difficulty, both hands and a separately
transposed part. The mixed-key warning disappears when that selection
no longer needs it. Review and piece details keep parser warnings separate
from selection notices. Practice shows compact warnings with full
accessibility labels, without re-estimating on playhead updates.
Partial MIDI hand assignments offer marked practice splits,
not a claim about the whole arrangement. Reviewed MusicXML, MXL, PDF and
WAV imports acquire their MIDI performance only at save. An inexact
rhythm stays in the editor for correction. Derived files are not private
originals. No standalone, device or distribution checks are implied.

The [host MIDI source manager](docs/MIDI_SOURCES.md) is separate from Android
imports. An offline comparison against Mido 1.3.3 passed 1,701 checks,
matching source ticks for all 75,748 publisher MIDI notes across 248 tracks.
The largest differences were 7.276e-11 ms for note endpoints and 5.239e-9 ms
for file length (tolerance 0.001 ms). The remaining 5,222 catalogue notes
come from printed sources. No new downloads or approvals were made.

The [independent notation checks](tests/repertoire-notation.test.ts) require
the production loader before the practice view can re-estimate a selection.
Only the 4,798 missing written velocities defaulted to 80. Across 429
selections, 8,626 score pages showed 200,366 voices for 200,345 physical
targets. In 32 Melody selections, reusing the full score's clefs would
have misplaced 1,044 notes. Long holds now skip fully occupied bars instead
of allocating a span per voice per bar. The result matched the reviewed
estimator for all 81 publisher editions and their 318 selections.

**Host acceptance.** Typecheck and lint passed. With `KEYFLOW_QA_RELEASE=1`
and the pinned Mido interpreter, `npm test` passed 592 cases without skips.
`node tools/testing/native.mjs all` passed 24 Kotlin checks before enabling
`KEYFLOW_JVM_READY=1` for the five packet replays and 165 mounted Jest
cases. All eight Python Mido tests, four offline ensemble tests and 126
content checks passed. Reduced-stack runs passed for the reader (64 KiB),
notation and score writer (128 KiB). The 33-part, 4,096-bar hold fixture
passed with a 48 MiB old-space limit.

Two offline `npx tsx tools/content/qa.ts --release` runs produced
byte-identical outputs. The [QA report](content/qa/QA_REPORT.md) covers
120/120 arrangements, 1,029 completed runs and 120 intentional loops.
Both runs used the **saved December 26 checks** for all 105 source locks,
not a fresh online recheck. Local evidence is in
`test-results/midi-host-acceptance/` (`summary.json`, `release.log`,
`release-repeat.log` and per-suite logs). QA readiness is not distribution
approval: 24 owner decisions and four recorded uncertainties remain.
APK assembly and hardware acceptance are separate, still-paused steps.

## MIDI import and source voices

**December 27, 2026 - host only.** The [MIDI reader and analysis](docs/MUSIC_IMPORT_AND_OMR.md#midi-source-timing-and-analysis)
use the same `Song` and tempo map in Node and Android. The original
ticks, track directory, program and controller events survive score
edits. The reader and analyzer were exercised with all 81 catalogue
MIDIs and a 100,000-attack binary fixture. Hand estimates remain
suggestions; notes without assignments do not earn left or right credit.
Older checkpoints keep their original selection rules.

The [mounted Mutopia 78 journeys](src/import/midi-lesson.ui.test.tsx)
cover a transposed, single-hand preview and save, then a separate two-hand
import reopened offline from SQLite through Library. The original MIDI
bytes survived both edits. Wait and Continuous each graded 96 physical
strikes from 97 notes, including 35 chords. Demo replayed the strikes
without adding a practice session.

The full-score replay of 120 arrangements projected 80,970 source notes
as 80,970 tiles and 80,959 physical-key targets. The [mounted Aria case](src/visuals/practice.ui.test.tsx)
checks two equal-duration D4 tiles and labels inside one key lane, with
one Wait grade. [Binary fixture tests](src/visuals/scene.test.ts) exercise
different release times, filters, missed and retried holds, reattacks
and tempo changes. These are host observations, not GPU, input-latency
or speaker measurements. Standalone packaging and device work remain paused.

## Personalized repertoire

**December 27, 2026 - host only.** Android integration `2755a45` plus
the hand and tempo correction `338f47ea` includes
the [Library](docs/PERSONALIZED_REPERTOIRE.md) (`9644a04`, `f99e83d`),
the [catalogue](docs/KEYFLOW_REPERTOIRE_CATALOGUE.md#at-a-glance)
(`bc06ab95`, `546b8065`) and the mounted practice and MXL changes in `b6e8622`.

- **Offline inventory:** 96 of 256 songs have 120 playable arrangements:
  81 MIDI, 33 plain MusicXML and six compressed MusicXML (`.mxl`). The
  other 160 entries, including all anime, game, film, Bollywood and
  modern pop titles, offer import rather than playback. The six
  [Noctave editions](docs/CLASSICAL_REPERTOIRE.md#noctave-editions)
  and one new melody leave the earlier 113 scores byte-identical.
  The [manifest](content/licensing-manifest.json)
  lists 77 public-domain or CC0 files, 19 conditional licences and 24
  KeyFlow originals with no licence applied. See the [release rule](docs/CONTENT_LICENSING_REGISTER.md#release-rule).
- **Sakura Sakura:** The [1888 National Diet Library transcription](content/sources/review/sakura-sakura-1888-melody.review.md)
  is a Japanese folk melody, not an anime score. Its one right-hand part
  graded all 50 notes across 14 bars. There is no printed tempo: 120 BPM
  is identified as a KeyFlow default, including after reset. The catalogue
  still assigns level 3. Library now shows “Level 3 · Beginner · Right hand”
  and finds it under **One hand**, not **Two hands**. **Left** and **Right**
  also find practice parts in two-hand scores. Unmarked parts do not count
  as single-hand arrangements. The transcription cannot be publicly staged.
- **Practice and progress:** All 12 [mounted runs](tests/library-practice.ui.test.tsx)
  used Library search, a catalogue card, a selected arrangement and the
  [runtime loader](docs/SONG_INGESTION_PIPELINE.md#loading-an-arrangement).
  They replayed the file's notes through Wait for Me with sound off, showed
  results, discarded UI state and checked progress after a host SQLite
  reload. No sessions or parsed arrangements were seeded. Finishing 12
  bars of the Canon melody kept that step open. Full passes offered the
  bass part, the related 13-bar Open Score Library two-hand version, then
  the 11-bar and 57-bar Noctave versions, in that order.
- **Grading:** Canon right, left and combined graded 33, 25 and 83 strikes.
  Noctave's 11-bar version graded 91 strikes. Its 57-bar reduction graded
  962 from 963 written notes: two voices share one onset and key.
  Other runs covered Bach BWV 846 MIDI, the 1929
  *Alouette* and Duff transcriptions, and Liszt and Mozart easy editions.
  The score and practice cues now announce the printed pickup label `0`;
  practice and storage still index that measure as `1`.
- **Optional delivery:** A one-off [split Android export](docs/SONG_CONTENT_PIPELINE.md)
  omitted the Noctave Canon MXL and Moonlight MIDI from all 28 output
  files, both raw and base64. Hermes retained the other 118 payloads and
  the two editions' paths, hashes, attributions, sources and licence links.
  A host fetch substitute served the exact staged files to the real store
  only on explicit download. A new store read them offline from a verified
  test cache. A separate process verified and parsed all 120 scores
  (80,970 written notes) without a server or cache in the default profile.
- **Host evidence:** `npm test` passed 378/378, including 139 content
  and four packaging cases. `node tools/testing/native.mjs all` passed
  24/24; the separate MIDI packet replay passed 5/5. With the verified
  JVM enabled, `npm run test:ui -- --ci --runInBand` passed 142/142 across
  14 suites, including the mixed-version keyboard case. Typecheck, lint,
  all 126 production content checks and byte-for-byte regeneration passed.
  Local evidence in `test-results/catalogue-integration/`: `sakura-*.log`,
  `sakura-ui.json` and `sakura-play.json`. The split bundle hash is in
  `sakura-payload.log`; `sakura-store.log` covers those same staged files.
- **Hand correction:** At `338f47ea` over `0638db8`, 381/381 Node tests,
  24/24 JVM cases, 5/5 MIDI replays, 148/148 mounted tests, typecheck and
  lint passed. The 24 repertoire cases also passed with a 512 KiB JS
  stack, including a 100,000-note import. The default Android Hermes export
  contained all 120 encoded scores byte for byte. See `labels-*.log` and
  `labels-ui.json` in the same evidence directory.
- **Limits:** This export is not an APK. MIDI ingestion, independent release QA,
  standalone assembly and Android verification remain pending. No device, live server,
  install or upload was used. The 43 scores wider than C2-C7 keep their
  original pitches; **Fit notes** displays them but cannot extend a real
  61-key instrument.

## Optional score packaging - December 27, 2026 (before Library integration)

- The [publishing guide](docs/SONG_CONTENT_PIPELINE.md) separates local
  staging from the complete offline starter. At `ccc59ca` the canonical
  verifier checked all 113 scores. Only an explicit pack changes the two JSON inputs
  resolved for the Library. The catalogue keeps its credits and hashes.
- **Host evidence:** 114 production checks, 121/121 content and packaging
  tests, TypeScript and targeted lint passed. The [resolver test](tools/content/pack.test.ts)
  exercises the default and opt-in Android paths without a server. Two CLI
  runs with the same CC0, CC BY and CC BY-SA IDs in opposite orders produced
  seven byte-identical files: 110 scores remained bundled and three were
  staged with their credits. A mixed request containing an owner-decision
  transcription failed before writing. See `test-results/content-integration/pack-*`.
- **Boundary:** This is proof of the build inputs, not an APK or download
  test. Library and QA integration, the combined standalone build and
  payload inspection remain pending. No account, upload, device access,
  installation or distribution approval was involved.

## Repertoire source integration - December 26, 2026 (host only)

- Merge `2f9e627` took `c8e5abe` and its content history. Merge `2038d7f`
  added only the `52e46dd` correction. All 113 `sourceUrl` values match
  their provenance pages; no score bytes, IDs or other catalogue fields
  changed. The [licensing register](docs/CONTENT_LICENSING_REGISTER.md)
  distinguishes source pages, conditional licences and the limited Public
  Domain Marks on the two scans from distribution approval. The
  [catalogue](docs/KEYFLOW_REPERTOIRE_CATALOGUE.md#at-a-glance) has 256
  entries: 94 songs with 113 scores (81 MIDI, 32 MusicXML) and 162
  import-only entries. The [rights manifest](content/licensing-manifest.json)
  lists 73 public-domain or CC0 scores, 17 requiring attribution (some
  also require share-alike) and 23 KeyFlow originals with no licence. Licensing
  those originals remains the owner's decision.
- **Reading the [dated research](#private-print-recognition-and-repertoire-research---december-26-2026-host-only):**
  `a912269` is the baseline, not the current inventory. `romantic-piano`
  and `emotional-piano` are distinct, overlapping collections.
  `anime-japanese` (20) and `video-game-music` (9) share *Gate of Steiner*;
  their legacy union `anime-and-game-music` has 28 distinct entries.
  The anime and game shelves, `bollywood-piano` (49), `movie-soundtracks` (31) and
  `modern-pop` (28) are import-only. `advanced-piano-pieces` groups 32
  songs with an arrangement at level 5 or 6.
- **Local checks at `52e46dd`:** The locked rebuild reproduced the content
  exactly. The production verifier passed 114 checks. All 118 content
  cases passed, including the three negative permission cases. `npm test`
  passed 332 tests. `test:all` discovery found the content and mounted
  suites once each; the combined device runner did not run. TypeScript
  (including the shared Commons source type) and targeted ESLint passed.
- **Score to keyboard:** A host replay decoded all 113 entries from
  `scores.json`, applied `trackHands` without replacing per-note hands,
  and used synthetic attacks in Wait with strict holds off. Across 41,350
  gates (19,749 chords), 79,113 accepted tiles aligned to their keys and
  had full, half and zero visible height at the start, midpoint and end
  of the mapped duration. A separate count found 79,123 source notes;
  ten same-pitch, same-onset unisons in five scores each need only one
  key attack. This checks geometry, not audio or frame pacing.
- **Mounted preflight at `bc4ced0`:** All four saved-piece runs
  completed through Library search, details and Wait for Me. Canon right,
  left and both graded 33, 25 and 83 targets; Bach's BWV 846 MIDI graded
  549, including left-hand C4 and E4. The grades survived a SQLite reload.
  The test seeded parsed scores in memory and replayed timestamped note
  events through the input callback with sound off. It did not use a
  bundled catalogue loader, device or speakers.
- **Standalone boundary:** The existing ARM64 debug and release APKs
  share the recorded local signer. Debug has no embedded JS; the older
  release contains none of these scores. The toolchain is present, but
  this snapshot has no built-in Library route to the new files. The
  Library and QA integrations and a rerun from actual catalogue cards
  precede a new standalone build and payload inspection. No device access
  or installation in this pass.
  See local logs under `test-results/content-integration/`.

## Private print recognition and repertoire research - December 26, 2026 (host only)

- Integrated the [combined Audiveris readings](docs/MUSIC_IMPORT_AND_OMR.md#combined-readings)
  in `17733c1`. Desktop pairing stays local. The optional HTTPS route still
  requires confirmation of the destination and selected pages. Additional
  readings use the same image on that host, not another upload. The result
  is a draft for review, not an automatically approved lesson.
- **Local checks:** 12 worker tests, 33 import, review and lesson tests and
  13 mounted cases passed. A real loopback HTTPS run through Audiveris and
  the production importer reached the first Wait gate on all five controlled
  pages at both 150 and 300 dpi. The same 62 notes matched at each size.
  The largest highlight offset was 1.43 PDF points (rounded; limit 2.5).
- **Historical scans:** Both imports reached review and practice, but both
  exact-match checks failed (exit 1) before corrections. In the annotated
  opening bars, Duff matched 9/15 with 5 extras at 300 dpi; Alouette matched
  27/35 with 8 extras at 175 dpi. Review flagged Duff bar 3 and Alouette
  bars 1 and 2. The held-out *Goodbye* scan was not available for this rerun.
  See `test-results/omr-integration/` for the local logs, `controlled-150.json`,
  `controlled-300.json` and `historical.json`. No Android networking or
  rendering was tested here.
- **Research only:** The [licensing register](docs/CONTENT_LICENSING_REGISTER.md),
  [romantic and cinematic](docs/ROMANTIC_AND_CINEMATIC_PIANO.md),
  [pop and Bollywood](docs/POP_AND_BOLLYWOOD_REPERTOIRE.md) and
  [anime and Japanese music](docs/ANIME_AND_JAPANESE_MUSIC.md) audits
  distinguish baseline `a912269` from the later content candidate `c8e5abe`.
  The research commits alone added no scores or Library UI. The reviewed
  Duff and Alouette scores in the later content merge are not the
  uncorrected worker results above.

## Progressive tile contact - December 26, 2026 (host only)

- The runway keeps each original tile and clips it at the top of the
  keyboard. Length follows the score tempo map, without a minimum or
  maximum. Only evaluator-accepted lanes erode and emit at the rail.
  Chord lanes finish independently. Wait stops the roll at the next
  gate; Continuous does not replay a tile after a late hold proof.
- The old handoff removed the tile before the effect could draw. The
  mounted picture now receives accepted lanes directly, with particle
  slots prepared per look. The empty projection supplies the maps used
  by both the rail and `KeyFaces`, fixing a reproduced refresh crash.
  A late display callback now ages the tail from the actual crossing.
  Pausing clears replay history but keeps the longest accepted release
  per pitch until seek or a new pass.
- **Local checks:** 68 mounted cases in five suites, including the
  mixed-version keyboard regression and Kotlin Fake MIDI sequence;
  83 renderer, evaluator and transport checks; 52 repository and test
  fixture checks. TypeScript and ESLint passed. Host logs and mounted
  JSON are in `test-results/realistic-piano-vfx/host/checkpoint-*`.
  The Skia test tree and CanvasKit pixels do not measure Android frames.
- **Build boundary:** Offline ARM64 `:app:assembleDebug` succeeded. The
  APK matches the previous local signer but has no embedded JavaScript.
  It is not a standalone update and was not installed. The earlier
  release and tablet recordings below predate this change. No revised
  tablet captures, matched frame pacing, standalone verification,
  install, learner-history check or hosted rerun in this pass.

## Dimensional piano and cinematic effects

- **Model:** The piano and runway now share a projected strike rail. A
  hinged ivory or ebony cap moves over its fixed front wall and shadow.
  The touch map inverts the bed projection; pedal sound and strict proof
  do not keep a released key down. The separate input-check keyboard
  retains its own unprojected overlay.
- **Scene:** Six camera compositions and independent lighting, plus a
  Fluid note surface distinct from the particle effect. One emitter
  lifetime governs both the silent preview and the last visible impact;
  grading, input detachment and checkpoint writes do not wait on it.
- **Verification:** Local type, lint, Node, mounted, CanvasKit and offline
  Android export checks passed. The new hosted study targets actual C4
  and C-sharp front walls during and after Fake MIDI holds. Evidence
  belongs in `test-results/realistic-piano-vfx/`. The earlier runs below
  do not test this model.
- **First hosted attempt:** [51904668594](https://github.com/om306316/pianoteach/actions/runs/51904668594)
  built both ABIs and passed 362 host checks at `c89fe3d`. Both MIDI
  simulator screens reached C4 but the driver timed out before the
  first note. The log did not identify the ADB subcommand. No successful
  MIDI receipt, dedicated recording or offline release result can be
  inferred from that run. The driver now identifies timed-out operations
  and may repeat a hosted, read-only hierarchy dump once. No input is
  retried. Reviewing those frames also exposed stepped sharp shadows:
  joined radial and linear gradients now replace the stacked outlines.
- **Second hosted attempt:** [51908883823](https://github.com/om306316/pianoteach/actions/runs/51908883823)
  at `977d58e` passed 363 host checks, both Android Virtual and Fake MIDI,
  MIDI import and Library. Flow E stopped before playing: after a Back
  tap the hierarchy still contained Instruments, Touch and Input test.
  The two screenshots differ only in the selection tick and status bar.
  Neither records where the tap landed. No new offline release or key
  travel result belongs to this run. After both Instruments captures the
  hosted driver now confirms the ungraded Touch selection in a fresh
  hierarchy, sends Android Back once and verifies the player toolbar.
- **Third hosted attempt:** [51912305006](https://github.com/om306316/pianoteach/actions/runs/51912305006)
  at `eab9c47` passed 364 host checks, both MIDI routes, A-F and offline
  lesson/PDF checks. Three failures remained: the C4 and C-sharp 4 walls
  moved too late for an in-hold frame, and only part of the Fluid row was
  visible. The keyboard now drives the mounted lever from the physical
  input edge. The driver checks for a full button beside the labeled
  65% value and requires 70% after one tap. Neither the 2,700 ms hold
  nor the wall-change or release thresholds changed.
- **Display:** Small, Medium and Large persist with the practice preferences
  and backups. Inspected all three in portrait and landscape in Falling
  notes, Both and Keyboard on a tablet development build. Landscape now
  fills the window, including after rotation and resume. An edge swipe
  revealed the system bars temporarily. Portrait kept its bars.
- **Earlier standalone (before progressive contact):** Local ARM64 release assembled with embedded Hermes,
  the same signer as the installed development build, and no debug lab.
  For local verification only, not production signing. No subsequent
  tablet installation, final history recheck, full three-quality hardware
  profile or room microphone trial. Those checks remain unverified.

## Nocturne - new visual direction

- **Phase 1, audit:** [Observed Android screens, Liquid references and
  design choices](docs/KEYFLOW_NEW_DESIGN_SYSTEM.md). The previous Studio
  gallery is retained. `08cddac` is the sequencing and roll baseline,
  not evidence for the new look. Physical and acoustic testing stay paused.
- **Phase 2, system:** Lavender/indigo actions, tonal depth, high-contrast
  alternatives and local Manrope. Offline Android prebuild registered all
  four weights and copied the exact OFL notice. The first shared-component
  and Home checks passed.
- **Phase 3, student screens:** A phrase-derived sky on Home and setup,
  color-coded covers in the library, a floating dock/rail, a chapter path,
  focused import, calibration and progress layouts and a quieter control
  sheet. The path clipping guard caught insufficient corner clearance on
  the current lesson; its content now sits inside the full radius.
- **Phase 4, timing:** Low effects now follows the same frame clock as
  Full. Reduced motion remains deliberate. Projection stops at the next
  lesson or tempo boundary rather than an arbitrary 100 ms. The transport
  publishes musical changes separately from fractional samples. A paused
  measure jump is distinct from changing a section, resets held input and
  cannot earn full-song credit. Targeted timing, transport and player tests
  passed. [Old-look motion baseline](https://github.com/om306316/pianoteach/actions/runs/51886693537)
  completed successfully; it does not validate these changes.
- **Phase 5, instrument:** Separate frosted, glass, energy, crystal,
  plasma and minimal silhouettes, moving finishes, selectable contact rail,
  illuminated key fronts and layered scenery including Cosmic Nebula.
  The same rounded or chamfered shape bounds particle launches. Checked
  the mounted drawing commands, geometry, low-quality path and SkSL mask
  on the host. Android evidence is pending.
- **Phase 6, light and particles:** Removed the rectangular grid, long
  target fills, floor lines and skyline from the shared runway. One clock
  moves two sparse layers above diffuse light. Added bounded advection,
  local vortices and mist for Fluid, per-particle spin, acceleration,
  color bands, speed and independent trail and lifetime. The host verifies
  quality ceilings, unchanged gate geometry, emission, time skips and
  the grid-free field. No Android performance inference from these tests.
- **Phase 7, integration:** Notes, Particles and Scene edit one draft
  with an isolated silent preview. The effect override also governs the
  last accepted note. Legacy hand colors and trailing lifetimes survive
  restore. Confirmed SQLite reopen, old/malformed backup handling, staged
  edits, mode switching, pause and real transport decisions on the host.
  React Native Paper now supplies Material 3 fields, switches and icon
  actions, themed by KeyFlow; Android export bundled them offline.
- **Phase 8, developer instrument:** A retractable inspector keeps Velocity
  pinned and groups validation pads, sequences, manual packets and pedal
  controls. The live totals continue when the transcript is closed. The
  mounted tests exercised rotation, collapse during an active lesson,
  overflow, release cancellation and the validation phrase through the
  production Kotlin parser. Device builds and captures remain separate.
- **Phase 9, preflight:** TypeScript, ESLint, 201 Node checks, 103 mounted
  checks (2 skipped) and the offline Android export passed locally. The
  new sampler rejects the archived Learn and Concert grid, and the
  report rejects wrong-note highlights, missing hold evidence and
  measured reversals even when the final grade is correct. The hosted
  journeys now distinguish scrubbing from section changes and exercise
  the expanded and collapsed inspector, silent preview, independent
  settings and Continuous Play. These are not yet Android results.
- **Phase 10, first guest review:** [51895994304](https://github.com/om306316/pianoteach/actions/runs/51895994304)
  built and inspected both ABIs at `119c63b`. The host job passed 355
  checks. Portrait A-F, including both simulated MIDI routes, passed.
  Landscape stopped at Month. The chart still showed Week; only the
  scrollbar changed between the two PNGs. The log did not retain tap
  coordinates. No subsequent offline or profile result belongs to this
  run. The driver now reacquires the actual button after each capture
  and requires matching selection, title and chart scale in both directions.
  The same review found a hard cut at the bottom of the page gradient
  and rectangular reflections in the Home illustration. The gradient
  now ends evenly and the reflections use soft pools of light.
- **Phase 10, second guest review:** [51900977617](https://github.com/om306316/pianoteach/actions/runs/51900977617)
  at `b7a1203` passed 356 host checks, both simulated MIDI routes,
  portrait A-F and the landscape Week/Month/Week change. The tablet
  Library editor still showed its placeholder after text injection.
  The driver did not check focus before typing. It now reacquires the
  empty editor and confirms focus first. No offline or unrecorded
  performance result is attributed to this partial run.

## Cinematic practice and Studio refinement

**Previous result:** [run 51872515485](https://github.com/om306316/pianoteach/actions/runs/51872515485)
verified `838ba7fdeba8dac2530b7df4b3e848c0166a60dd` on 2026-12-26.
The [redesign report](docs/UI_REDESIGN_REPORT.md) indexes the Android
recordings, raw frame measurements and same-build profiles. Both modes
stuttered on the software-rendered guest. Physical testing remains paused.

- **Runway correction:** The old guest passed the grading and impact
  checks but G4 visibly rose during forward travel. On the archived
  `838ba7f` PNGs the [new check](docs/ANDROID_FLOWS.md#studio-and-concert-evidence)
  rejects Learn 003-004 (343 to 323.5 px), Wait 018-019 (393 to 375)
  and Wait 023-024 (456.5 to 427). The [drawing fix](docs/VISUALIZER_RENDERING_ARCHITECTURE.md#geometry-and-layer-order)
  keeps each recorded roll and its translation on the same origin, pins
  stopped gates and prevents late samples rewinding the display. No
  changes to grading, transport or input. TypeScript, lint, 193 Node
  tests and 98 mounted cases passed locally; two mounted cases skipped.
  The previous gallery is archived at `test-results/ci/51872515485/delivery/`.
- **Hosted driver:** [51881792301](https://github.com/om306316/pianoteach/actions/runs/51881792301)
  built both ABIs and passed 342 host checks at `6449b32`. The recorded
  chord and hold passed, but the separate unrecorded debug workload
  sent only 104 of 110 events. The triad never went out. The job
  failed before Release. The driver now checks each receipt and the
  next enabled control instead of relying on fixed pauses alone.
- **Phase 1:** [inventory](docs/KEYFLOW_UI_AUDIT.md),
  [reference observations and access limits](docs/KEYFLOW_VISUAL_RESEARCH.md)
  and [design/ownership agreement](docs/KEYFLOW_REDESIGN_PLAN.md). The eight
  specialist audits identified a last-edge feedback gap for deferred holds
  and a final-note unmount. Do not synthesize a grade in the renderer.
- **Studio checkpoint:** [first pass](https://github.com/om306316/pianoteach/actions/runs/51832811691)
  supplied the first matched captures. `499fb54` removes the side notches,
  adds pitch and octave to the actual falling tiles, and corrects path
  clipping, wrapped collections, sharp labels and short score layout.
  Local types, lint, 156 host and 80 mounted tests passed. [Android
  verification](https://github.com/om306316/pianoteach/actions/runs/51842249176)
  passed 285 host and 28 guest checks. The 26 labelled tile centres sampled
  in 11 phone and tablet PNGs were within 0.5 physical pixel of their keys.
  This run is **not** a test of Concert.
- **Phases 2-4:** Shared theme, safe-area and motion rules, backward-compatible
  local settings and an ordered evaluator feed now support a separate
  [bounded impact renderer](docs/PARTICLE_EFFECTS_ENGINE.md). Its shader
  and fallback remove material from the actual struck note. An incomplete
  chord, wrong note or missed hold cannot start a successful burst.
- **Phases 5-7:** Switch between Learn and Concert on the same player. Nine
  looks, silent preview and advanced controls reuse the lesson timeline and
  measured key positions. Studio now leads with the current piece and its
  opening phrase. [Motion policies](docs/ANIMATION_SYSTEM.md) apply to
  onboarding, playback, the music library, inputs, imports and results.
- **Phase 8, local:** TypeScript, ESLint, 184 Node tests, 98 mounted cases,
  24 native checks, five MIDI tests and seven worker tests passed. The JVM
  PCM case initially exceeded Jest's five-second timeout during Gradle work;
  the full rerun used `--testTimeout=30000` without changing any assertions.
  Both ARM64 assemblies and signature, bundle and lab isolation checks
  passed without installing either APK. Android captures and workload
  measurements require a separate run on the disposable hosted guest.
- **Phase 8, first guest review:** [51847057078](https://github.com/om306316/pianoteach/actions/runs/51847057078)
  on `afd0681` passed 331 host and 47 guest checks but **missed the
  visible chord**. All six `05-chord` samples had zero new bright flank
  pixels on all three keys. The [review](docs/UI_REDESIGN_REPORT.md)
  describes the stale runway, ambiguous markings and weak Fluid/Plasma
  impacts. The revised [capture check](docs/ANDROID_FLOWS.md#studio-and-concert-evidence)
  rejects that recording and requires a common peak followed by decay.
  Local TypeScript, lint, 186 Node and 23 focused mounted tests passed.
- **Phase 8, corrections:** [51856075154](https://github.com/om306316/pianoteach/actions/runs/51856075154)
  rejected all 12 empty chord samples. A late Stardust still also picked
  up the next tile. `f4ba608` bounds the visual sweep across stalls,
  defers frame transfers, excludes neighboring tiles and verifies the
  actual Learn-to-Concert runway. `f19e774` and `838ba7f` fixed the
  hosted driver's MIDI modal and demo Back navigation, not app behavior.
- **Phase 8, final verification:** Both ABIs built debug and release.
  The ARM64/host job recorded **339 pass, 0 fail, 4 skip, 20 not run,
  4 hardware**. The x86_64 job recorded **48 pass, 0 fail, 1 skip,
  4 not run, 4 hardware**. See `test-results/ci/51872515485/` under
  `keyflow-arm64-v8a/summary.json` and `keyflow-x86_64/summary.json`.
  A-F, both MIDI simulator routes, landscape, offline resume, PDF
  correction and all six effects passed. The splash was observed but
  the optional opening capture lacked unambiguous focus.
- **Visual evidence:** `test-results/keyflow-premium-redesign/` has 16
  stills, 13 APNGs, 224 original frames and 13 silent MP4 viewing copies.
  In `recordings/05-chord.apng`, [frame 009](docs/UI_REDESIGN_REPORT.md#chord-and-hold)
  shows 32/36/31 new bright pixels beside C4/E4/G4 together, versus
  0/0/0 in frames 003 and 018. The separate [Studio comparison](docs/UI_UX_REDESIGN_REPORT.md#final-comparison)
  preserves the earlier captures and updates `test-results/ui-redesign/after/`.
- **Performance remains open:** `release.json` in the evidence root
  compares unrecorded Touch C4, D4, E4. Stardust Medium used 81.7% of
  one core, 23/25 HWUI frames janky, p95 150 ms; Learn used 46.0%,
  25/31 janky, p95 109 ms. The separate unrecorded `debug.json` study
  received 110/110 simulated events with no duplicate IDs or stuck keys.
  Neither HWUI, sampled captures nor host replays establish physical
  input latency, GPU frame pacing or sustained memory use.

## KeyFlow Studio - visual and interaction pass

- **Audit and shared system:** [UI/UX audit](docs/UI_UX_AUDIT.md). All 11
  original views were captured on [the hosted test AVD](https://github.com/om306316/pianoteach/actions/runs/51826456358)
  at `dff42fa` (same client as `d4ca29e`) for a matched comparison.
  The Android sans type scale, high contrast and
  reduced-motion preferences, adaptive rail, accessible selection states and
  score-derived Phraseprint artwork are shared across the existing client.
- **Student screens:** Home prioritizes the actual checkpoint or suggested
  lesson. The roadmap preserves its curriculum and unlock rules; Library
  uses local content for suggestions and collections. A piece can open in
  a selected practice view without changing the saved default or the grade.
  The microphone and physical-device experiment is paused, not part of this
  UI pass. Only the disposable hosted test AVD is used for Android captures.
- **Practice:** The shared rail, responsive stand, optional two-octave
  window and four synchronized views use the same key geometry and lesson
  clock. Strike effects observe evaluated events, not guessed timing.
  Changing display options does not restart the lesson. Actual tempo, part
  or loop changes require an explicit restart.
- **Results and insights:** Completion separates scored notes from unavailable
  and inapplicable parts. Progress offers 7- and 30-day windows, compares
  weighted totals, and explains which day receives a saved run.
- **Import and diagnostics:** The four formats share a staged import with
  real PDF page progress, draft review and corrections. Input diagnostics
  and the MIDI lab's timestamped event and packet views are debug-only.
- **Host integration:** TypeScript, ESLint, 155 host tests, 5 MIDI replays,
  7 worker tests and 77 mounted UI cases passed. An initial missed-note
  check found the large-text score had lost the accessible progress role.
  The score exposes the same value on both layouts; the rerun covers both.
  These are not Android rendering or acoustic observations.

## Functional acceptance checklist

The two briefs are tracked together. A software result is not an instrument
test. See [build and run](README.md#build-android), the [test lab](docs/TESTING_INFRASTRUCTURE.md)
and the [hardware checklist](docs/TESTING_STRATEGY.md#physical-android-checklist).

| Capability | Evidence available | Remaining gate |
| --- | --- | --- |
| Android application and navigation | ARM64 and x86_64 builds, onboarding, five destinations, [A-F and two offline release cold starts](#hosted-android-and-combined-report) on the hosted emulator, standalone launches on vivo and Moto Pad with saved progress | Store signing and distribution. Physical launches did not disable networking |
| USB and Bluetooth MIDI | Laptop-to-tablet USB peripheral input; separate Android Virtual MIDI on both devices and Fake MIDI on vivo; native port lifecycle and bonded BLE open with first-event confirmation | Physical USB-host piano and paired BLE instrument, including cable loss and reconnect |
| Practice and playback | Wait for Me, chords, retries, strict holds, pedal and timed Continuous passages on the tablet; demo, tempo changes, hand/track selections, loops and resume on the host. Resize checks preserve the playhead and input | Input-to-light latency, sustained frame rate and real-instrument play |
| Library and import | Android MIDI picker; MIDI, MusicXML/MXL and bounded mono PCM WAV import, review, recent/active/finished filters, resized Library and review workflows tested | Additional Android document providers and real recordings |
| PDF to lesson | Private opt-in Audiveris or local paired exports; [combined readings](docs/MUSIC_IMPORT_AND_OMR.md#combined-readings-before-and-after) matched 62/62 controlled notes at two resolutions. Offline Android preview, MusicXML correction and 13-note practice. Reversible edits and bar fitting tested on two historical exports | Unedited historical scans still contain wrong or extra notes or timing errors. A paired export does not test recognition. No on-device OMR |
| Acoustic input | Explicit Android permission, live capture, diagnostic counts and tablet lesson input. [Revised detector through Wait tiles](#pcm-to-wait-for-me-on-the-host) with synthetic and recorded single notes | Earlier live run produced false attacks. Validate revised detector with an acoustic instrument. Use MIDI for chords |
| Teaching and progress | 25 studies, placement, skill-based recommendations, assigned-part drills, level, songs learned and note mastery. No credit for full songs from loops or partial studies | Longitudinal learner outcomes not evaluated |
| Offline and optional cloud | Embedded Android release recovered progress and resumed mid-lesson offline; host SQLite reopen, malformed backup rollback, retired lessons, credential cleanup, partial-sync recovery, opt-in progress projection and RLS migration | Live two-account Supabase isolation not run; no credentials or live data in CI |
| Regression and performance | Kotlin, TypeScript, mounted UI, stress replays, Android A-F automation, measured tablet key alignment and independent learner retest | High [debug and release HWUI jank](docs/UI_REDESIGN_REPORT.md#performance-and-remaining-gaps) on the software-rendered guest. No physical latency or sustained 60 fps claim |

### PCM to Wait for Me on the host

On `7a71599`, [continuous PCM replay](docs/AUDIO_ENGINE.md#pcm-through-wait-for-me)
passed through Kotlin `PitchStream`, `InputBuffer` and `Input.payload()`,
the JS audio bridge, `PracticeTransport` and a mounted `PracticeStage`.
The test inspects tile geometry at the strike line, cues, key lights and
progress. It does not use WAV import, inject pitches or change scoring.

- **Original 16 kHz fixtures, local and CI:** 600 hops. Silence and seeded
  noise delivered no events during the first 1,680 ms. The first D4 was
  delivered at 1,728 ms with an estimated onset of 1,672 ms. The replay
  clock uses delivery time, not the backdated estimate.
- **Recorded piano, local only:** 819 hops at 44.1 kHz from four University
  of Iowa Steinway B samples, assembled as six separated attacks. The
  original clips and reproducible WAV stayed outside Git and CI.
- **Both inputs:** D4 left C4 locked; C4 advanced to D4; another C4
  left D4 locked. Only D4, E4 and G4 then advanced, once each. Six
  attack/release pairs, four correct, two deliberate errors, no missed
  or extra notes and no stuck keys. The final G4 release was observed
  separately after the transport finished on its attack.

`test-results/logs/pcm-wait.json` records the native edges, delivery times
and mounted test results; `logs/external-pcm.json` imports the two local
results. This tests single notes with a host clock, simulated Expo
notifications and Skia draw properties, **not** live `AudioRecord`, room
noise, overlapping notes, GPU output or physical latency. The earlier
phone and tablet microphone failures below remain unresolved.

### Hosted Android and combined report

[Run 51816514500](https://github.com/om306316/pianoteach/actions/runs/51816514500)
passed on `7a715994407b735cbecb24ae05a17c732f4c533e` on 2026-12-25.
Both jobs used standard `ubuntu-latest` on the development branch.
The [workflow](.github/workflows/keyflow.yml) built and inspected debug and
release for each ABI. Both releases embedded Hermes and excluded the lab.
The **x86_64** guest ran debug with Metro, then the embedded release
without it. The ARM64 job did not run a guest. No physical device or
host network settings were changed in this pass.

| Report | Pass | Fail | Skip | Not run | Hardware required |
| --- | ---: | ---: | ---: | ---: | ---: |
| Hosted ARM64 builds and host suites | 257 | 0 | 4 | 20 | 4 |
| Hosted x86_64 builds and Android emulator | 28 | 0 | 1 | 3 | 4 |
| Local aggregate including retained observations | 326 | 10 | 7 | 11 | 4 |

- **Emulator:** Android Emulator 37.3.10, AOSP API 37.0 `default;x86_64`,
  KVM, ADB 37.0.3, `KeyFlow_Test`. `npm run test:android` and
  `node tools/testing/run.mjs --android-report` passed all required gates.
  [A-F](docs/ANDROID_FLOWS.md) ran in one session: visible splash,
  first-run setup, Android picker import of `validation.mid`, Library search,
  100 BPM Wait for Me, pause/resume, four correct Touch notes, then the
  same 15 seconds, 4/4 and Finished status after warm and cold restarts.
- **MIDI and layout:** both Android Virtual MIDI and Fake MIDI recorded
  D4 on/off without advancing C4; C4, D4, E4 and G4 then advanced to
  4/4 without saving grades. On the portrait lab and the resized 1280x800
  guest, Velocity was outside the piano and changed 100 to 101 to 100.
  Practice showed 61 keys with controls above the lane. The landscape
  lab had 42 keys beside the controls and a C4 touch advanced to D4.
  This is separate from the [physical tablet](#landscape-tablet-and-usb-midi---2026-12-25).
- **[Offline release](docs/ANDROID_FLOWS.md#offline-release-on-the-hosted-avd):**
  The runner stopped Metro and removed the reverse mapping. It waited out
  an active default network. Six checks then confirmed guest airplane mode,
  Wi-Fi disabled, no Android default network, no reverse and a refused
  Metro connection. The in-place, non-debuggable release matched the
  inspected APK (SHA-256 `cf56acc16bee55bb12a8697335d983dc4c1bcac4d9d1c7f78ab49879e89d1f68`).
  The first `COLD` launch retained the finished import and 15 seconds, 4/4.
  After playing C4 and leaving practice, a second `COLD` launch resumed
  at D4, 25%. D4, E4 and G4 completed the lesson. Progress read 31 seconds
  and 8/8. This was a verification build, not a store-signed release.
- **Offline PDF correction:** DocumentsUI opened original `clean.pdf`.
  Page 1 was previewed and paired with an intentionally incorrect MusicXML
  export. After editing F#4 to G4 and confirming review, the old F#4
  stayed at 0%; G4 advanced to A4. Touch completed all four bars with
  13 correct, one deliberate wrong, none missed or extra. The short taps
  also recorded 12 early releases and 0/13 on time. This verifies pitch
  and correction, **not** rhythm, raw OMR or a recognition service.
- **Frame diagnostics:** SwiftShader debug HWUI reported 1,189/1,349
  (88.14%) and 623/725 (85.93%) janky frames in two counter sets after
  practice, both p50/p95 53/150 ms. Counter collection passed, not frame
  pacing. Do not combine counters or infer release or device latency.
- **Evidence:** `test-results/ci/51816514500/keyflow-{arm64-v8a,x86_64}/`
  contains the original job summaries and logs. All 44 emulator PNGs under
  `keyflow-x86_64/screenshots/` are copied unchanged to `test-results/screenshots/`.
  See `R-{progress,saved,resume,complete,updated}.png` and
  `P-{preview,draft,corrected,wrong,advanced,complete}.png`. Local contact
  sheets `recovery-contact.png` and `paired-print-contact.png` are in the
  run directory. No recording, microphone forwarding, live OMR or live
  Supabase was used in CI.

**Earlier hosted baseline:** [run 51809574911](https://github.com/om306316/pianoteach/actions/runs/51809574911)
on `68bfa29` passed 253 ARM64/host and 26 x86_64 checks with no failures.
The guest ran **debug only** (16 seconds, 4/4). Its two SwiftShader
counters showed 1,199/1,341 and 643/711 janky frames, p50/p95 57/150 ms.
`test-results/ci/51809574911/` retains the original reports, 33 captures,
`pixel-check.json` (36 tiles over 14 images, maximum center offset 0.5 px)
and the previous local `aggregate/` (322 passes, 10 failures).

**Do not add the rows together.** `npm run test:report` rebuilt the local
`test-results/summary.{md,json}` from the earlier Windows host run, both
new PCM replays, both hosted APK pairs, guest results and retained device,
acoustic and OMR evidence. It does not repeat the Linux host tests. The
same ten earlier failures remain, so the report exits **1**:
five OMR failures (one timeout and two inaccurate scores via two paths),
two failed USB reopen/delivery attempts, two microphone pitch failures and
the initial vivo Flow E interruption remain recorded. The local skips are
five unavailable emulator prerequisites and two earlier vivo checks. The
unrun rows are seven local emulator dependencies, hosted audio forwarding,
the unobserved vivo splash, the timed-out score's comparison and live sync.
The four physical requirements remain open: USB-host piano, BLE instrument,
room microphone accuracy and measured input-to-screen latency.

### Landscape tablet and USB MIDI - 2026-12-25

**Moto Pad 60 Pro, Android 16, owner profile, landscape 2944 x 1840.**
No display overrides, data wipe or physical device logs in the repository.
On the full C2-C7 range the lanes and keyboard shared both horizontal edges
and met at y=1383. Back, input, Play, Restart, view and controls were enabled
above the lane. Home, practice, controls and Progress were captured locally.
The 61-key check sampled 36 white and 25 black key faces independently of
the renderer. Across 31 full-resolution captures, all 76 sampled tile
centers were within 0.5 physical pixels of the expected key centers,
including black keys, an octave, left bass and repeated notes. The wrong
D4 lit at x=1267 while the target tile stayed over C4. This is a spatial
check at sampled instants, not a measurement of animation latency.

- **Microphone, earlier build:** after the user granted permission, the
  16 kHz input meter and pitch events responded. With laptop speaker tones
  (D4, then C4 D4 E4 G4) the four gates completed, **but** the run recorded
  4 correct, 22 wrong, 10 extra and 3 early releases. This is a failed
  accuracy check, not proof the intended tones caused each advance. Capture
  was stopped. The run persisted as 14 seconds / 36 attempts. No raw audio
  was retained. Cumulative debug HWUI counters: 470/4,452 janky frames
  (10.56%), p50/p90/p95/p99 12/20/23/44 ms. A later detector adds a
  quiet-note onset and room-floor check; see [audio limits](docs/AUDIO_ENGINE.md#microphone-single-notes-only).
- **USB peripheral mode:** Windows MIDI output matched the connected
  tablet's USB composite parent. KeyFlow opened Android USB Peripheral
  Port 0 with microphone and simulation off. The debug-only [external
  exercises](docs/TESTING_INFRASTRUCTURE.md#external-usb-exercises) use the real
  practice transport without recording learner progress. In Wait for Me,
  a real D4 was marked wrong and C4 stayed at 0%. C4, D4, E4, G4 advanced
  once each; 10/10 submitted attacks and releases reached KeyFlow. Three
  short releases were advisory in this attack-only run.
- **Intervals and harmony:** C4+E4, C4+C5, C major, C minor, F-sharp
  major, first-inversion C minor, G7 and Cmaj7. All eight partial groups
  held their gate and each completion advanced exactly once. 48/48 messages,
  24 correct, 8/8 chords, no wrong, missed, extra or early events, no held
  keys. Pauses between exercises were intentional; this was not timed play.
- **Chord retries:** missing G4 and B-flat instead of A4 were rejected;
  the complete C major and D minor retries advanced once each. 22/22
  messages matched. After a slow host safety check stopped the sender,
  the untimed sender was fixed to anchor relative time after verification
  and tested with a 1.5 s delay. On a fresh run, E4+G4+E4 could not replace
  E4+G4+B4. B-flat arriving 295 ms after C4+E4+G4 could not complete C7.
  Each correct retry advanced just once. 40/40 messages matched including
  replay of the first two setup chords. Continuous kept fixed deadlines.
- **Strict holds and pedal:** a 266 ms C4 failed the one-second hold; a
  1,183 ms retry passed. CC64 sustained D4+F-sharp4 after key-up until
  pedal-up. C3 stayed down while C4, E4 and G4 lifted independently.
  20/20 messages matched, eight correct notes and one intentional early error.
- **Continuous, 100 BPM:** a broken chord, four E4 attacks spaced 150 ms
  apart and syncopated chord changes gave 18/18 on-time notes, 4/4 chord
  groups and 36/36 matching messages. **Two hands, 80 BPM:** bass and
  right-hand parts on distinct channels, six groups including five notes
  at once, strict holds and independent releases. 3/3 left, 17/17 right,
  20/20 on time and 40/40 messages matched. The attacks were 23-36 ms
  and 15-30 ms ahead of the respective score grids, **not** measured
  input-to-screen latency.
- **Delivery boundary:** 216 ordered events matched by type, channel and
  note or pedal state across the verified batches above, including the
  earlier 22-event retry fragment. The final single-open sender accounted
  for 136 of them. No keys remained down. A prior Windows reopen error
  and a separate attempt with four sends but **zero** Android receipts
  remain failures outside those totals. A fresh USB connection restored
  delivery. Port presence or successful sends alone do not pass a test.
  This was **not** a piano attached to the tablet via USB host/OTG.
- **Android Virtual MIDI, separate from USB:** the actual virtual route
  held at C4 and 0/4 for a wrong D4, then C4, D4, E4 and G4 advanced to
  1, 2, 3 and 4/4. The F2-E6 lab used 48 keys, not the practice player's
  61. Its lane and keys ended at x=2077; both Velocity buttons were
  separate at x=2698-2919. The simulator was disconnected.
- **Saved data and standalone launch:** Home before USB and Progress after
  diagnostics showed 3 min 8 sec, 36 attempts and 4/36 correct. These
  studies did not save grades. The earlier 14-second microphone result
  was not the pre-USB baseline. Matching template signatures allowed an
  in-place owner update. The first launch check stopped at unexpected
  foreground; after fresh authorization, `am start -S -W` reported
  `COLD`, a new process and 403 ms activity launch. Home and Progress
  retained the same totals without Metro. Device networking was not
  disabled. The non-debuggable ARM64 app was left on Home.
- Local evidence under `test-results/screenshots/tablet/`: `practice-open.png`,
  `practice-controls.png`, `mic-visible.png`, `mic-sent-G4.png`, `progress-mic.png`,
  `usb-warmup-held-D4.png`, `usb-warmup-67.png`, `usb-harmony-1.png` through
  `usb-harmony-8.png`, `usb-retry-{missing,wrong,duplicate,late}.png`,
  `usb-holds-{short,sustain,hands}.png`, `usb-{motion,hands}-{playing,result}.png`,
  `usb-released-all.png`, `usb-progress-{before,after}.png`,
  `virtual-{wrong-D4,after-C4,after-G4}.png` and `release-{home,progress}.png`.
  `test-results/logs/tablet/` holds `usb-evaluation.json` (per-group
  expected/sent/observed results), the source traces, `usb-pixel-check.json`,
  `lab-check.log` and `release-cold.log`. All are private and untracked.

### Physical phone baseline - 2026-12-25

- On a **vivo T4 5G, Android 16 / API 36**, owner profile only, the development
  APK with this checkout’s Metro passed A, C, D and B. Both Android Virtual MIDI
  and Fake MIDI held C4 for a wrong D4, then advanced C4, D4, E4 and G4 to
  4/4 without changing learner history. This exercised the Android virtual
  service, **not** a USB or Bluetooth piano. The MIDI picker imported
  `validation.mid`; Library search and the resulting Wait for Me player opened.
- The first E attempt could not find Falling notes. Android recorded a
  `LOW_MEMORY` process exit; F did not run. A stopped Metro also prevented
  a later development launch. With Metro restarted, the same control worked.
  `node tools/android/flows.mjs --usb --resume-ef` passed E and F: Touch
  4 correct in 39 s, 100%; warm resume and cold relaunch retained 2 min 2 s
  and 8/8 attempts. This was **not** an uninterrupted six-flow pass.
- The user granted Android microphone permission. A second Test microphone
  tap entered listening; Stop returned to off. Two host tones (A4 and C4)
  produced **zero notes**. Neither arrival at the microphone nor nonzero
  PCM was measured. The cause and real-piano pitch accuracy remain unverified.
- The matching template-signed, non-debuggable ARM64 release installed in
  place and cold launched in 1,202 ms to the activity with Metro reverse
  removed. Home, five tabs and saved Progress were observed. Not airplane
  mode, a store release or an updated tablet build. No data was cleared.
- Practice `dumpsys gfxinfo` at G4: 1,518 frames, 159 janky (10.47%),
  p50/p90/p95/p99 8/23/36/89 ms. These are cumulative debug HWUI counters,
  not a sustained Skia or input latency benchmark. Splash visibility was
  not established by the handset poll.
- Local only: `test-results/logs/device/{flows-1,flows-ef-2,mic-live,standalone}.log`,
  `ef-practice-gfxinfo.log` and `test-results/screenshots/device/` including
  `C-after-G4.png`, `C-fake-after-G4.png`, `D-import.png`, `B-practice.png`,
  `E-progress.png`, `F-reopened.png`, `mic-listening.png` and `release-home.png`.
  `C-wrong-still-C4.png` showed the original velocity-control overlap.

### Functional follow-up

- **Candidate `68bfa29`, local:** `npm run test:all` with
  `KEYFLOW_REQUIRE_NATIVE=1` and `KEYFLOW_REQUIRE_APKS=1` executed 252 passing
  checks, no new failures, five local emulator prerequisite skips and seven
  dependent checks not run. TypeScript, ESLint, 147 Node (46 lesson, 33 music
  import), 24 JVM, 57 Jest, seven Python, five MIDI replays, seven performance
  workloads, two APK inspections and the ADB check passed. The updated
  detector produced no attacks in one minute of generated room tone, 7/7
  strikes over it and 17/17 scored WAV attacks; no new physical mic result.
  Jest-only line/branch coverage was 77.62%/69.04%. Host parser p50/p95
  0.0024/0.0271 ms; JS on 1,000 events 0.0059/0.0123 ms. The simulated
  hour lost or duplicated none of 12,000 events. See `test-results/host-68bfa29/`.
- **Archived aggregate before device evidence:** 272 pass, 5 fail, 5 skip,
  20 not run and 4 hardware gates (exit 1). All five failures came from
  retained `external-omr.json`: the initial timeout and the two inaccurate
  exports from each of two paths. No new recognition run is implied. The
  [earlier baseline](#verification-results) below is a different run.
- The latest ARM64 debug and standalone release builds finished in 5m20s
  and 9m37s respectively. `npm run test:apk` verified signatures, optional
  peripherals, splash linkage and the debug-only service. The template-signed
  release contains 7,877,492 bytes of embedded Hermes code and no simulator,
  USB study or trace markers. Debug: 136,502,963 bytes. Standalone:
  53,063,313 bytes. These are local verification builds, not store APKs.
  [Build and install commands](README.md#build-android) and
  [test stack](docs/TESTING_INFRASTRUCTURE.md#reproducibility-and-ci).
- Independent learner QA reproduced a confirmed MIDI port being closed on
  picker unmount and a monophonic tail incorrectly blocked by an earlier
  chord. Keep confirmed connections while inventory refreshes; only inspect
  the remaining score for mic eligibility unless looping. All nine original
  acceptance checks passed after the fixes, plus interrupted corrected-score
  practice, SQLite reopen, microphone resume and Progress on the host.
- Overlong bars can be fitted to meter after correcting protruding events;
  following music moves intact and undo restores it. [Historical correction
  checks](docs/MUSIC_IMPORT_AND_OMR.md#offline-correction-check-on-the-historical-exports)
  passed for selected passages without changing the raw recognition results.
  The mounted review, resize, save, reopen and lesson suite passed 6/6.
- [Hosted run 51799994952](https://github.com/om306316/pianoteach/actions/runs/51799994952)
  on `b24eca8`: ARM64/host 199 pass; x86_64 15 pass, 1 fail, 9 skip,
  4 not run and 4 hardware gates. Flow A stopped during the API 37 window
  handoff (`mCurrentFocus=null`, KeyFlow focused activity). The retry allows
  that single verified activity only on the disposable KeyFlow_Test AVD,
  never over another window or on USB. Local evidence: `test-results/ci/51799994952/`.
- [Hosted run 51796403362](https://github.com/om306316/pianoteach/actions/runs/51796403362)
  on `1545039`: ARM64 and host job passed (199 pass); x86_64 debug and
  release inspection, KVM, API 37 boot and debug install passed. Foreground
  launch timed out before an observed Metro request (13 pass, 1 fail,
  9 skip, 4 not run, 4 hardware gates). No A-F pass or screenshots. Expo's
  Android 17 debug redirect waits for `ACCESS_LOCAL_NETWORK`; the initial
  run did not record the focused window. The retry grants this permission
  only on the verified disposable hosted AVD and records launch diagnostics
  on failure. Local evidence: `test-results/ci/51796403362/`.
- Reproduced a repeated C4 being merged across seven silent hops (~84 ms)
  and a silent retry after an Android permission activity. `PitchStream.kt`
  now checks the 45 ms dropout **before** accepting a returning pitch.
  Practice and Devices guide the user to restart after an interruption;
  no background auto-start. `npm run test:audio` passed 22 JVM and three
  WAV import cases including repeated attacks at 16/44.1/48 kHz; all 13
  `tests/runtime.ui.test.tsx` cases passed. `repeat-before.log` and
  `repeat-after.log` retain the regression evidence. Overlapping C4+G4
  still produced C3 and is explicitly excluded from pitch accuracy.

## 0 - Repository and environment (2026-12-25)

- Inspected the clean `c9e8db4` checkout: only `README.md`; no existing
  dependencies, native project, tests or instructions to migrate. Kept the
  `pianoteach` repository and used a single root app.
- Windows ARM64: Node 26.13.0, npm 11.20.0, Python 3.9.13. No Java, Gradle,
  Android SDK, Android Studio, NDK, CMake, emulator or ADB found on PATH, in
  configured SDK/JDK variables or the usual installation locations at inspection.
- [Versioned Expo reference](https://docs.expo.dev/versions/v59.0.0/),
  [Expo release data](https://api.expo.dev/v2/versions/latest) and
  `npm view expo dist-tags` + `npm view expo-template-blank-typescript@latest
  dependencies` agree on stable Expo 59 (59.0.4), RN 0.89.1 and React 19.3.0.
  The unversioned docs landing page still identified itself as SDK 58.
  Use the SDK 59 bundled-native-module matrix, not independent latest tags.
- Added `docs/PRD.md`, `docs/DEVELOPMENT_PLAN.md`, `docs/ARCHITECTURE.md`,
  specialist design, lesson, music, audio, data and QA documents, shared Zod
  and TypeScript contracts under `src/contracts` and this log. Reviewed seven
  specialist plans; agreed one monotonic clock, frozen renderer boundary,
  filtered checkpoints and opt-in single-page raster OMR. No rival engines.
- Verified session-scoped Temurin 21 and Kotlin 2.5.0 with `java -version`
  and `kotlinc -version`; no system PATH edits. Retrieved a checksum-verified
  Robolectric framework jar for additional host checks, **not** an Android SDK.
  No APK or device result at this phase. Next: foundation and Android build.

### Android setup after explicit authorization

- No admin, system settings or global PATH changes. User-scoped `%USERPROFILE%\.keyflow`
  contains x64 Temurin 21, a dedicated SDK and Gradle cache. Verified archives
  against upstream metadata. Google's command-line tools 24.0 delegate to
  Android CLI; installed only stable `platform-tools` 37.0.3, platform 37.0,
  build-tools 37.0.0, NDK 28.2.13676358 and CMake 3.22.1. Accepted license
  ID **`android-sdk-license`** for these packages; no preview licenses.
- `adb version`, `aapt2 version`, `cmake --version`, `clang --version` and
  Gradle wrapper 9.4.1 `--version` ran under Windows x64 emulation.
  `adb devices` returned zero authorized targets; no emulator or system image
  installed. Physical acceptance remains open.

## 1 - Foundation

- Root `package.json`, portable `package-lock.json`, `tsconfig.json`, Expo
  config, original launch assets, Router stack and tabs, `src/design`,
  `src/screens`, `src/runtime`, ESLint and Jest Expo. Studio state and the
  error boundary are separate from device listeners and lesson timing.
- `npm install`, contract typecheck, `npm run prebuild:android` and
  `expo-modules-autolinking resolve --platform android` succeeded; both local
  modules were discovered. Online `expo install --check` recommended patches
  not published on this registry (`--fix` stopped at ETARGET); retained
  the SDK's own native matrix instead. `EXPO_OFFLINE=1 expo install --check`
  and lockfile parity passed. Final integrated checks below supersede setup checks.
- Android ARM64 development build started. No install target; validate
  cold launch, navigation and physical layout before release. Next: MIDI.
- `npm run typecheck` passed after correcting a React Native scroll ref.
  `tsx --test` on screen logic, shared contracts and bridge: 14/14 passed.
  An early full-suite run had 55 passes and one missing MusicXML module while
  the import lane was in development; final results are recorded separately.

## 2 - Physical input integration

- `modules/keyflow-audio` implements USB-first Android MIDI inventory, open
  callbacks, device output ports for input, packet parsing, sustain, timestamps,
  foreground release and explicit reconnect. Bluetooth is limited to devices
  already exposed by Android's MIDI service, not in-app pairing.
- `src/runtime/hardware.ts`, `app/devices.tsx` and `src/screens/input*` bind
  actual module status and input, including held keys, calibration and
  bounded listener-age diagnostics. No physical connection is inferred.
- Native bridge tests cover unavailable hardware, one drain per notification,
  ordered press/release and failure cleanup. Kotlin and build evidence follows.
  No authorized device on ADB, so C4 illumination, simultaneity, cable loss,
  reconnect, real latency and Bluetooth remain **unverified**, not passed.
  Next: wire the evaluator and renderer.

### Autonomous testing extension - inspection and contracts

- Re-inspected the checkout, both local Expo modules, shared contracts,
  scripts, Kotlin host checks, Jest Expo and Node suites. At this point the
  first Android build was still resolving dependencies. Latest pre-extension
  `npm test`: 64 passed, `npm run typecheck` and `npm run lint` passed.
  Jest initially passed 6/7; phase 3 fixed a reduced-motion mock in the haptics test.
- Added [test boundaries and lane ownership](docs/TESTING_INFRASTRUCTURE.md).
  Missing at inspection: reproducible native runner, raw simulated ingress,
  virtual service, waveform fixture benchmarks, Android automation and reports.
- No installed emulator or system image. Windows on ARM64 reports a hypervisor,
  but the optional `HypervisorPlatform` feature reports InstallState 2
  (disabled). ADB 37.0.3 has no target. Verify host binary and package metadata
  separately; do not enable Windows features or equate host tests with Android.

## 3 - Practice and visualizer

- `app/practice.tsx`, `src/practice`, `src/engine`, `src/visuals` connect
  Touch, microphone or MIDI to one clock and evaluator. Wait for Me, timed
  playing, ungraded demo, hands/tracks, tempo, bar loops, strict holds and
  score, tiles and keyboard views share the same playhead. Pause saves a
  filtered checkpoint; interruption releases sound and listeners.
- `npm run typecheck` and scoped ESLint passed. The transport, lesson,
  evaluator and geometry subset passed 37 tests. The haptics mock is fixed;
  `npm run test:ui -- --silent --runTestsByPath src/design/design.ui.test.tsx
  src/visuals/practice.ui.test.tsx` passed 7/7. These host tests do not
  exercise Android pixels, a physical key, hardware timing or a microphone.
- Gradle failed moving its auto-downloaded Java 17 toolchain on Windows.
  Verified its SHA-256 against Adoptium and extracted to a dedicated
  `%USERPROFILE%\.keyflow\jdk17`; retried with both local Java paths and
  auto-download off. Compilation advanced past the previous failure.
  No installed target. Next: import and review.

## 4 - Import, library and lesson creation

- `app/import.tsx`, `src/runtime/documents.ts`, `modules/keyflow-score`,
  `src/music` and `src/import` stage bounded files, parse MIDI, MusicXML/MXL
  and mono melody WAV, validate the canonical score, edit notes and tempo,
  save corrections and open the selected piece in `app/song.tsx`. No sample
  replaces a failed import. The original is never edited.
- TypeScript and ESLint passed; 23 file/contract cases, 3 correction/undo
  cases and 3 import component cases passed. These include retriable storage
  failure. Native Android storage-provider UI and a hardware lesson are not
  verified. Gradle was resolving Android dependencies. Next: PDF.

## 5 - Printed music

- `PdfSource`, `PdfPreview`, `ScoreReview` and the native PDF bridge implement
  selected pages, magnification, offline export pairing and a private HTTPS
  recognition option. Confirmation identifies the destination and pages.
  Leaving or backgrounding cancels upload work. No word OCR, supplied pitches
  or guesses about per-symbol confidence stand in for recognition.
- Five initial Python worker checks passed. [Real Audiveris comparisons](docs/MUSIC_IMPORT_AND_OMR.md#measured-print-results)
  ran through authenticated loopback HTTPS and the canonical importer. Clean
  print: 26/26 exact; before scan normalization: 0/26 low-resolution notes.
  Historical opening bars: 3/15
  (Duff), 27/35 (Alouette). These are recognition failures even though all
  pages returned parseable drafts. Manual review remains mandatory. Baseline:
  `test-results/before-scan-normalization/`; Android PdfRenderer and networking
  have not run on a device. The Android build was still running. Next: live input.

## 6 - Microphone and recording analysis

- `modules/keyflow-audio` uses `AudioRecord`, reusable mono frames and
  `PitchStream`; `src/runtime/hardware.ts` handles permission, cancellation,
  reconnect and foreground state. `src/music/wave.ts` separately transcribes
  short PCM melodies for correction. No raw recording goes to the backend.
- The JVM detector received real PCM from 14 scored synthetic files: 17/17
  matched attacks, zero false positives/negatives, mean confidence 0.977,
  duration MAE 27.57 ms, decision delay median/p95 36/60 ms. An unscored
  C4+G4 overlap produced C3. **No chord recognition.** The optional CC0
  [Kawai grand sample](docs/AUDIO_ENGINE.md#phase-6-optional-cc0-acoustic-recording)
  gave one A6, confidence 0.965. `test-results/logs/external-acoustic.json`
  records the check. Live microphone quality, input latency and emulator
  passthrough are untested. Next: teaching and persistence.

## 7 - Teaching and progress

- `src/engine/{curriculum,feedback,recommend,drill}.ts`, `app/onboarding.tsx`
  and the Learn, Home and Progress tabs bind original studies, placement,
  mastery, hand/timing statistics and targeted exercises to saved attempts.
  Tests cover skill checks, weak-measure selection and drill isolation.
- 29/29 selected host tests passed across teaching, model, local data, sync,
  transport and WAV import. 17/17 Jest tests passed across student navigation,
  runtime races and import. Android graphics and real-instrument pedagogy
  are not established by these tests. Next: storage.

## 8 - Storage and optional sync

- `src/data`, `src/runtime/studio.ts` and `backend/supabase/migrations`
  implement local SQLite migrations, session upsert, corrected score storage,
  explicit backup/restore and opt-in RLS-protected progress for bundled lessons.
  Host coverage above includes database reopen, conflict resolution, malformed
  backup rollback and simulated account isolation. No real service credentials
  were provided or required. Live Supabase, Android SQLite/SecureStore and the
  system backup picker remain unverified. No device available for installation;
  the ARM64 build reached Kotlin compilation. Next: integrated quality gates.

## 9 - Integration and engineering handoff

**Historical local baseline, before hosted runs and phone access.**
Both ARM64 APKs built. Android launch and hardware acceptance were then open.
The 2026-12-25 [combined run](#verification-results) exited 1: two historical
scores still transcribed incorrectly, and the report retains three earlier
failures. No other check failed. No hosted build, deployment or store release.

One Expo SDK 59 Android app (`app.keyflow.piano`, 0.1.0, min API 24, target 37)
and one host test lab share the [production contracts](docs/ARCHITECTURE.md).
The original checkout was based on `c9e8db4`.

### What works and where it was exercised

- **Practice.** Expo Router screens in `app` and `src/screens` use the
  Zustand runtime and SQLite repository. `src/engine` owns grading, timing,
  hand/track filters, loops and checkpoints. `src/practice` drives sound and
  `src/visuals` draws the keys, score and falling tiles from that same state.
  All 25 original studies reached their first Wait gate. Host tests exercised
  onboarding, recommendations, drills, wrong notes, chord windows, holds,
  pause/resume, Continuous, Demo, imports, saved progress and recovery. They do
  not establish phone layout, Skia frame rate or teaching effectiveness.
- **Input.** Real Android MIDI, debug-only virtual MIDI and Fake MIDI share
  the Kotlin parser and a per-connection buffer. The [lab](docs/MIDI_LAB.md)
  tested 36 packet splits, 16 channels, running status, velocity-zero
  releases, sustain, failed opens, overflow, stale receivers and reconnect.
  Five JVM-to-TypeScript replay cases passed. The rendered button test sent
  raw packets through the real Kotlin parser and production bridge, checked
  that D4 did not release C4, then advanced C4, D4, E4, G4 at 100 BPM. A
  separate replay saved a graded completion; the lab itself cannot award
  learner progress. No Android MIDI port was exercised.
- **Music.** Production MIDI, MusicXML, MXL and short PCM WAV imports feed
  the same validated song and lesson engine. The [printed score path](docs/MUSIC_IMPORT_AND_OMR.md)
  accepts local exports or selected pages via a private Audiveris host, not
  general on-device OMR. Page preview, correction, undo, explicit acceptance
  and a corrected lesson reopened from SQLite were exercised on the host
  with Android I/O isolated. No synthetic score replaces an import error.
- **Audio.** The JVM detector read 14 scored WAVs: 17/17 scheduled attacks,
  no false positives or negatives, mean confidence 0.977, onset/duration
  mean absolute errors 16.93/27.57 ms and decision median/p95 36/60 ms.
  The separate recorded Kawai note produced A6. The overlapping C4/G4
  signal produced a wrong C3 and was **not** counted as a pitch pass.
  Neither polyphonic transcription nor general MP3 import is implemented.
  See [audio scope and recording provenance](docs/AUDIO_ENGINE.md).
- **Data.** Production migrations, transactional recovery, progress merges
  and account boundaries ran on the host with Node SQLite and simulated
  service responses. Optional [Supabase sync](docs/DATABASE_SCHEMA.md)
  sends only eligible bundled-lesson summaries. Real Android SQLite,
  SecureStore, document providers and live two-account RLS remain unverified.

### Review and fixes

- Independent QA reproduced a listener left after an output error, lost
  credit during a failed playback command and a microphone left running
  after failed startup confirmation. `src/runtime` and `src/practice` now
  clean up and preserve earned work. [Independent retest](docs/TESTING_STRATEGY.md#independent-regression-retest--2026-12-25):
  15/15 passed, including backgrounded recognition, partial-page failure
  and corrected-score recovery. This was not Android instrumentation.
- `tools/omr/worker.py` softens consistently block-enlarged scans, not native
  print. The two degraded pages improved from 0/26 to 26/26 exact notes.
  Alongside clean pages (26/26) and a grand-staff exercise (10/10, including
  both clefs and the half rest), all **62/62** controlled notes and source
  highlights matched independent annotations at 150 and again at 300 dpi.
  At 300 dpi the worst center error was **1.43 PDF points** (limit 2.5).
  Evidence: `test-results/logs/print-300dpi.json`, `omr-*-worker-*dpi.json`
  and `tests/fixtures/expected/pdf.json`. These are the same five test pages
  rendered twice, not an accuracy estimate for arbitrary sheet music.
- `tools/omr/noteheads.py` supplies only unambiguous source locations.
  `ScoreReview` and `PdfPreview` link the interpreted note to the page crop
  and lowest reported **structural** score, not a probability of correctness.
  `src/music/arrangement.ts` preserves meter discrepancies before padding.
  Review flags Duff measures 2-3 (1.375 and 1.625 quarter beats vs 1.5)
  and Alouette 1-2 (4.5 and 5.5 vs 4). These cues do not repair wrong notes
  or rewrite the music. Correct complex measures in an editor and reimport.
- `PdfSource` checks Android 17 LAN consent only after the user confirms
  pages and host. Host component tests covered denial, retry, backgrounding
  and a late grant. Both manifests declare `ACCESS_LOCAL_NETWORK`; Android
  permission UI and networking were not exercised.

### Build environment and commands

Windows ARM64, 12 logical processors, Node 26.13.0, npm 11.20.0, Expo 59.0.4,
React Native 0.89.1, TypeScript 6.0.3. The private SDK has platforms 37.0 and
37.1, build-tools 37.0.0, platform-tools 37.0.3, NDK 28.2.13676358 and CMake
3.22.1. Used Temurin 21.0.13 with a local JDK 17 toolchain, Gradle 9.4.1
and Kotlin 2.3.21 for Android; the host test compiler is Kotlin 2.5.0.
The x64 build tools run under translation. The original long-path Ninja
failure was fixed with an isolated CMake copy using ARM64 Ninja 1.13.2
via ignored `android/local.properties`. AGP 9.2.1 warns that it was tested
through compile SDK 37.0, not 37.1. Gradle also reports deprecated plugin
behavior. These warnings are not suppressed or treated as device results.

The [build recipe](README.md#build-android) includes the exact JDK paths
and flags for `npm run prebuild:android`, `:app:assembleDebug` and
`:app:assembleRelease`. `npm run test:apk` verifies existing artifacts.
For an authorized target, [install and play](README.md#install-and-play)
with `npm run android -- --device` or `npm start -- --localhost` plus the
explicit ADB install/reverse/launch commands. Debug requires Metro; test
offline cold start separately with the embedded release build. Expo Go
does not contain the native modules.

**Permissions.** Microphone listening requests `RECORD_AUDIO` on demand.
Android 17 LAN recognition may request Nearby devices; internet recognition
and optional sync use `INTERNET`. Haptics use `VIBRATE`. The release manifest
also includes biometric/fingerprint declarations and an app-private receiver
permission. No broad music library access is needed; imports use the system
picker. MIDI, USB host and microphone capabilities are optional. Bluetooth
requires a port already exposed by Android; in-app pairing is not implemented.
Only the development APK also declares overlay, network-state and multicast
permissions.

**APK evidence.** Both packages passed the combined run and a separate
`npm run test:apk` afterward. `test-results/logs/apk.log` records signature
verification, ABI, splash resources, disabled automatic backup, DEX inspection
and SHA-256 of each file. Paths relative to `android/app/build/outputs/apk/`:

| File | Bytes | What was verified |
| --- | ---: | --- |
| `debug/app-debug.apk` | 136,490,677 | Debuggable, private MIDI service, its resources and both simulation transports present. Requires Metro. |
| `release/app-release.apk` | 53,035,973 | Non-debuggable, 7,850,296 bytes of embedded Hermes bytecode, no lab service, resources or simulator markers in DEX or JS. |

The release variant uses the template debug key, **not a distribution key**.
Both artifacts are local verification builds. Neither was installed.

### Local build measurements

On this checkout only, `pwsh -NoProfile -File .\.keyflow-local\debug.ps1`
selects ARM64 debug, 10 workers, an 8 GiB Gradle heap, a 3 GiB Kotlin daemon
heap and the private Gradle build cache when there is enough free RAM.
The [profile and fallback limits](docs/TESTING_INFRASTRUCTURE.md#local-windows-arm64-profile)
are separate from CI and release. The unmodified generated project still
lists four ABIs. The existing CI verification job and local release check
explicitly select ARM64, not a multi-ABI distribution build.

| Incremental `:app:assembleDebug` | Gradle time | Executed / up-to-date | Evidence in `test-results/logs/` |
| --- | ---: | ---: | --- |
| Earlier reference, 4 workers, 6 GiB, in-process Kotlin, no reusable daemon | 3m 33s | 24 / 505 | `android-debug-final.log` |
| Same settings repeated after test-script changes, including asset packaging | 3m 40s | 28 / 501 | `android-debug-reference.log` |
| Local profile, starting a daemon | 2m 01s | 24 / 505 | `android-debug-tuned.log` |
| Local profile, reusing the same daemon | 36s | 24 / 505 | `android-debug-warm.log` |

The 3m 33s reference and both tuned runs executed the same tasks. The 3m 40s
repeat also compressed assets and repackaged the APK. The last three commands
took 222.4, 123.6 and 38.0 seconds including shell startup. These are **not
clean builds**: the Kotlin tasks were already up to date, no `FROM-CACHE`
hits were reported and host load varied. The data cannot isolate the effect
of heap size or predict first-build time. The 7m 38s release assembly was not
retuned (`android-release-final.log`).

The three serial runs sampled Windows memory about every five seconds
(`android-debug-*-memory.jsonl`): minimum **31,659 MiB free**, peak 2,722 MiB
summed working sets for the monitored Java, Node and build processes
(including unrelated processes with matching names). No page-outs were seen
at the sample points. These samples are not continuous peak measurements.
The scoped Gradle daemon was verified idle and stopped before the lab run.
No emulator ran. Global settings and machine-wide environment were unchanged.

### Verification results

`npm run test:all` ran from 12:22:46 to 12:26:52 UTC on 2026-12-25
(246.22 s). The [lab instructions](docs/TESTING_INFRASTRUCTURE.md#run-the-lab)
give the prerequisites, [tool choices and versions](docs/TESTING_INFRASTRUCTURE.md#tool-selection)
and individual selectors. After the [SDK shell setup](README.md#build-android),
with the pinned WAV and the private files described in
[reproduction](docs/MUSIC_IMPORT_AND_OMR.md#reproduction), the options were:

```powershell
$env:EXPO_NO_TELEMETRY = '1'
$env:KEYFLOW_REQUIRE_NATIVE = '1'
$env:KEYFLOW_REQUIRE_APKS = '1'
$env:KEYFLOW_DEPLOY = '1'
$env:KEYFLOW_ACOUSTIC = '1'
$env:KEYFLOW_OMR_AUDIVERIS = $audiveris
$env:KEYFLOW_OMR_JAVA = $java
$env:KEYFLOW_OMR_CERT = $cert
$env:KEYFLOW_OMR_KEY = $key
$env:KEYFLOW_OMR_DUFF = $duff
$env:KEYFLOW_OMR_ALOUETTE = $alouette
npm run test:all
```

Deployment was explicitly requested, not assumed successful. Only enable
it for a [dedicated disposable AVD](docs/ANDROID_EMULATOR.md#check-and-deploy).
`test-results/summary.md` and `test-results/summary.json` include 249 checks,
not 249 independent tests of a running Android app. The exit code is **1**.
Evidence paths below are relative to `test-results/`.

| Source | PASS | FAIL | SKIP | NOT RUN | REQUIRES PHYSICAL HARDWARE |
| --- | ---: | ---: | ---: | ---: | ---: |
| Current run, `logs/runner.json` | 214 | 2 | 5 | 7 | 0 |
| Separate earlier recognition records | 2 | 3 | 0 | 1 | 0 |
| Missing device and service evidence | 0 | 0 | 0 | 11 | 4 |
| **Combined** | **216** | **5** | **5** | **19** | **4** |

- TypeScript, ESLint, 109 Node tests, 22 JVM checks, 41 Jest component
  tests, seven Python worker tests, five MIDI replays, seven performance
  workloads and the acoustic recording passed. The Node set includes 31
  lesson, 26 music import and six visual geometry cases. Jest covered tile,
  label and key alignment, ten navigation cycles and the Kotlin-backed button
  replay. `logs/{types,lint,node,native,jest,python,midi,acoustic}.log` and
  `performance/host.json` contain the observations. CI YAML was checked
  locally; GitHub Actions did not run here.
- The run reproduced two accuracy failures: **Duff 3/15** and **Alouette 27/35**.
  Both returned HTTP 200 and playable drafts. The earlier Duff timeout
  (HTTP 504 at 180.23 s, accuracy not run) and the two mismatched existing
  MXL exports remain in `logs/external-omr.json`. These are five failures
  involving two scores, not five bad pages. See the [uncorrected
  comparisons](docs/MUSIC_IMPORT_AND_OMR.md#measured-print-results).
- `before-local-profile/` preserves the prior comparison.
  The only added result was a passing worker-selection regression. The same
  41 Jest cases took **53.999 s serial** and **21.075 s with six workers**.
  Jest reported a preset `transformIgnorePatterns` warning in both runs.
  Jest-only coverage was unchanged: lines 75.35%, statements 71.93%,
  functions 68.60%, branches 64.33% (`coverage/coverage-summary.json`,
  `coverage/lcov-report/index.html`). This excludes Kotlin and device code.
  Caches and host load were not controlled.
- `logs/matrix-local.log` and `logs/matrix-local-memory.jsonl` cover this
  run. In 53 samples, six Jest workers were observed, available memory
  stayed at or above 32,230 MiB, monitored tool working sets peaked at
  3,030 MiB and sampled page-outs were zero.

### Performance on the host

`tools/testing/performance.ts` times the Kotlin parser separately from the
JS bridge and evaluator. Node uses **predecoded** JVM packets. Values are
per packet except for the import and lookup rows. They exclude Android
delivery, drawing, audio I/O and physical latency.

| Workload | Median (ms) | p95 (ms) |
| --- | ---: | ---: |
| JVM parser and drain, 1,000 measured packets | 0.0012 | 0.0048 |
| JS, 100 rapid events | 0.0125 | 0.0739 |
| JS, 1,000 rapid events | 0.0074 | 0.0195 |
| JS, 200 triads, 400 packets | 0.0143 | 0.0278 |
| JS, 12,000 events over a simulated hour | 0.0041 | 0.0067 |
| Parse and compile 150 MIDI, MusicXML and MXL imports | 1.0543 | 2.9794 |
| 1,000 tile-window lookups on a 20,000-note piece | 0.0017 | 0.0055 |

The four replay workloads lost or duplicated no events and ended with no
held keys or listeners. The simulated hour took 79.99 ms wall time, with
187 ms process CPU and +6 MiB RSS. The repeated imports took 369.18 ms
wall time, 656 ms process CPU and +56.3 MiB RSS. These short deltas include
allocation and GC, not evidence of a leak or sustained device behavior.
The large MIDI parsed in 113.67 ms and compiled/indexed in 55.25 ms.

### Remaining acceptance work at the original local baseline

The following list predates the physical devices and hosted workflow.
Use the [current checklist](#functional-acceptance-checklist) for open gates.

1. **Android runtime.** ADB 37.0.3 responded with no targets. The five
   skips are disabled WHP, unsupported Windows ARM64 host, missing emulator,
   system image and AVD. Stable 37.3.10 offers Windows x64 only. No emulator
   or guest image was installed and no new license was accepted. The 17
   unrun Android checks cover acceleration, boot, guest MIDI and mic features,
   microphone passthrough, install, launch, [flows A-F](docs/ANDROID_FLOWS.md),
   splash, HWUI and both Android Fake and Virtual MIDI routes. See
   `test-results/logs/deploy.log`. **Zero screenshots** in
   `test-results/screenshots/`. Use a supported host, matching APK and
   `npm run test:android`; separately check release offline startup.
2. **Physical validation.** Follow the [device checklist](docs/TESTING_STRATEGY.md#physical-android-checklist)
   for USB MIDI, Bluetooth MIDI, microphone and onset-to-visible feedback
   timing. Measure frame pacing on device. No claim of 60 fps, MIDI under
   30 ms or mic feedback under 250 ms follows from this lab.
3. **Recognition.** Keep draft review mandatory. Use corrected MusicXML
   for complex scans. Validate changes on additional independently annotated
   scores before widening support. Do not auto-correct from the test answers.
4. **Persistence and release.** Verify Android recovery, picker, SecureStore
   and permissions. Live two-account Supabase isolation was not run. Together
   with the earlier timeout's unscored comparison this accounts for the two
   other `NOT RUN` entries. Validate with an authorized disposable project
   before enabling sync. Release signing and distribution remain separate.
