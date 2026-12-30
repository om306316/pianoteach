# KeyFlow Studio and Concert: pre-implementation audit

The starting point is the integrated Android app, not a blank visualizer.
The [original audit](UI_UX_AUDIT.md) predates the Studio pass. The three
phone, landscape and extra-view contact sheets, the eleven paired views and
the full Learning Path captures from [review 1](https://github.com/om306316/pianoteach/actions/runs/51832811691)
show the app at `242f838`. Revision `499fb54` already removes notches, adds
pitch/octave on every tile, protects inactive path rows from clipping,
wraps collections, clarifies track text and unmeasured days and adjusts
sharp-key and score sizing. Do not restore defects visible in the old photos.

## Product and route review

| Surface | Evidence and design response |
| --- | --- |
| Launch, onboarding | The branded redirect and seven-step setup already use one native sans scale and score-derived art. Choices look like settings panels. Preserve immediate boot, error recovery, skip, calibration and placement; separate choices by space and animate the current step, not the whole screen. |
| Home | A generic greeting outranks the piece. A first visit shows a zero ring, zero streak and empty meter. Let the current piece, its real opening phrase and one action dominate. Make shortcuts secondary. Split the tablet by task rather than stretching phone cards. |
| Learn | The recommendation repeats the first objective. A check in an empty ring implies completion. Keep one illuminated path stop, a clearly actionable chapter, a neutral start state and real unlock changes only. |
| Library and song | The flush song rows, serviceable score preview and quick collections are worth keeping. Emphasize each piece, leave room for wrapped metadata, retain both preview and practice without duplicating the track name. A locked lesson can be heard, not graded. |
| Instruments | Equally weighted boxes hide which route is live. Treat choices as related rows; reserve a surface for the actual keyboard, signal or calibration. Discovery, permission, connected and receiving are different states. |
| Practice | The first pass has accurate centres and a legible cue but wide empty wedges, little material contrast and one small last-edge accent. No real dissolution, light transport, linger after completion or mode independence. Add a live presentation switch, quiet teacher mode and a layered stage. Do not shift fingers or the score when toggling. |
| Results and Progress | The visible perfect pitch score adjacent to timing advice is easy to misread. Lead with the earned result, distinguish timing from pitch, and put drills after the primary replay action. Unmeasured and inapplicable are not zero. |
| Import, review, settings | The same rectangular treatment wraps sources, options and warnings. Use grouped rows for related choices while preserving source/interpretation comparison, undo, real processing stages, explicit remote consent and destructive confirmations. |
| MIDI lab | Velocity must remain outside the scrolling commands, never hidden under keys. Keep simulation explicitly named and ungraded; exercise the same rendering boundary without extra student controls. |

## Protected functionality inventory

The numbers refer to the 45 capabilities in the product brief.

| Capabilities | Existing owner and invariant |
| --- | --- |
| 1-4, 40 | `app/_layout`, `index`, `onboarding`, `(tabs)/home`, `learn`, `src/screens/pieces`, `src/engine`: boot/redirect, assessment, suggested lesson, mastery and adaptive path. Do not unlock a unit based on a visible animation. |
| 5-8 | `library`, `song`, `src/screens/model`: built-in and imported music, local search, collections, favorites, score, tracks, hands, sections, speeds, demo, resume and review gates. |
| 9-18, 44 | `modules/keyflow-audio`, `src/runtime`, `devices`, `src/dev`: Android MIDI ports, USB and paired Bluetooth, Virtual/Fake lab, Kotlin `MidiStream` running status, zero velocity, channel pedal/release timestamps, mic signal, permission, pitch, Touch and diagnostics. No new microphone route or second MIDI subscription. |
| 19-25 | `src/contracts/music`, `src/engine/lesson`, `feedback`, `timeline`, `src/visuals/piano`: one Song, pitch name and measured keyboard map. Wait, timed play, partial chords, wrong notes, hold proof and scoring do not read presentation preferences. |
| 26-29 | `src/practice`, `app/practice`, `src/visuals`: metronome, tempo changes, pause/suspend, passage repetition, count-in, score, Both and keyboard-only, all on the same transport. Preserve filter and checkpoint identities. |
| 30-36 | `src/music`, `src/import`, `modules/keyflow-score`, `app/import`: MIDI, MusicXML/MXL, PDF preview, opt-in external OMR or local paired export, warnings, manual correction, confirmed lessons and experimental monophonic PCM WAV transcription. No claim of arbitrary recording or print recognition. |
| 37-39 | `Results`, `progress`, `src/engine`: completion, retry, saved history, date windows and skill denominators. Demo and developer runs never write a grade. |
| 41-43 | `src/contracts/data`, `src/data`, `src/runtime/studio`: offline SQLite, validated backup/restore, serialized writes, optional progress-only cloud synchronization. New visual settings must have a backward-compatible default and must not change grades or require a service. |
| 45 | `src/**/*.test.ts`, mounted Jest tests, JVM harness, `tests`, `tools/testing`, `tools/android` and hosted workflow: retain existing assertions, offline and release isolation gates. |

## Integration risks identified before implementation

Expo 59, RN 0.89, Fabric, Skia 2.14, Reanimated 4.8 and Worklets are already
installed. Reuse `src/design`, shared screen primitives, rail/bottom tabs,
safe area and the existing canvas plus score. Rewriting the runtime, adding
a WebView/3D engine or animating a parallel song would increase risk.

The current `PracticeTransport.feedbackFor` infers a last sample from counters.
It can lose accepted attacks in one native drain, mistake partial credit for
proof, and cannot report multiple earlier strict holds committed on one tick.
`releaseGate`, `closeAttack` and `commitContinuousHolds` are separate decision
sites. Revision changes at a successful Wait event, not just on reset.
`timeline.sounding` can retain a long accepted note behind the next target,
and the last hit currently unmounts the runway. An explicit ordered decision
feed, note-ID ownership and a short noninteractive exit are required.

The software guest already shows substantial HWUI stalls. Compare scoped
workloads rather than adding cumulative counters. Preserve all original
evidence separately. No physical device, live mic, user data or audio
recording is part of this redesign.
