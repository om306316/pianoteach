# KeyFlow Studio and Concert: Android redesign

**Learn and Concert share one lesson.** Start a piece in Wait for Me,
let C4 reach the keyboard, then switch to Concert in the toolbar. C4
should still be waiting. D4 gets a correction, not a burst. Play C4 and
the accepted tile breaks apart over its key while the next target becomes
available. The learner never has to wait for particles to finish.

Use **Practice controls > Visualizer** to try another look. The sheet
pauses practice. Its replayable three-note sample is silent, has no
device or save port, and cannot finish the learner's attempt. Apply and
resume to keep the choice. Older saves start in Learn. The first switch
to Concert uses Stardust over Ember Studio at Medium quality.

**Historical Android result (before progressive contact):** [run 51872515485](https://github.com/om306316/pianoteach/actions/runs/51872515485)
captured all six effects, including [simultaneous C4, E4 and G4 plumes](#chord-and-hold).
The notes advanced correctly, but [both modes stuttered](#performance-and-remaining-gaps)
on the software-rendered emulator. This is not a physical performance sign-off.

## Implemented in the existing app

| Area | Interaction and components |
| --- | --- |
| Launch, setup and navigation | Native splash, setup steps, placement and input choices lead into five destinations. Native safe areas, a phone tab bar or a tablet rail, `PressTarget`, `ChoiceCard`, `Reveal` and `LoadingSkeleton` share one [type and motion system](UI_DESIGN_SYSTEM.md). |
| Home and Learning Path | `NextPiece` starts the first phrase or resumes the actual checkpoint. `Phraseprint` draws the opening music. Today's goal, streak, recommendation and shortcuts use local state. `Stop` distinguishes current, available, completed and locked work. |
| Library and piece details | Search, collections, favorites and imported music use `SongRow` and `PieceHeading`. Preview the score or play a demo before choosing hands, tracks, speed, view and measures. |
| Instruments, import and settings | `InstrumentChoices` separates discovery, connection, input and permission. Touch has real playable keys. The microphone meter uses a bounded level history, not a decorative waveform. MIDI, MusicXML/MXL, PDF and mono WAV retain their review, correction and save paths. Remote recognition and sync remain opt-in. |
| Practice | `MusicStand` keeps controls above `PracticeStage`. Phone portrait favors a tall roll; landscape can show C2-C7. Fit, full and a two-octave window share the same keys. Swipe the cue or roll in the window, or use octave arrows. Notes, Score, Both and Keyboard share the playhead. |
| Completion and Progress | `Results`, `ProgressRing` and `SkillBar` distinguish measured zero from unavailable or inapplicable observations. Replay, passage review, note accuracy, time, week/month and part-specific skills use earned results. |
| Debug only | `MidiLab` keeps the velocity controls reachable, with explicitly named Android Virtual and Fake routes, timestamped packets, note-off, pedal, bend and repeatable sequences. The silent visual study is confined to hosted debug verification. |

See the [pre-change inventory](KEYFLOW_UI_AUDIT.md), [design agreement](KEYFLOW_REDESIGN_PLAN.md)
and [matched Studio review](UI_UX_REDESIGN_REPORT.md). The [reference notes](KEYFLOW_VISUAL_RESEARCH.md)
distinguish the two public YouTube **stills** sets from playback, which
was unavailable. The app includes original procedural art and effects,
not those images, videos, music, third-party visualizer code or shaders.

## What the renderer does

- **Listen, don't grade.** `PracticeTransport` publishes ordered decisions
  from the Wait gate, Continuous attack window and deferred hold checks.
  A single tick can settle several old notes. The most recent feedback
  sample alone would lose them. Only `accepted` admits a contact effect.
  Partial chords retain their missing-note cue. Errors, premature releases,
  timed misses and demos cannot manufacture a successful strike.
- **Keep the instrument fixed.** `makeTimeline` and `pianoGeometry` give
  both canvases the same pitch centers, note IDs and duration scale.
  The tile label includes the octave and accidental independently of key
  labels. The dark hand marker is gone; hand colors and L/R cues remain.
  Perspective affects scenery, not touch targets. Held pitches drive
  lighting and a trail; velocity affects energy, not correctness.
- **Keep the original tile.** The keyboard clips the moving note from
  bottom to top over its score duration. A seeded SkSL `RuntimeEffect`
  shades the contact edge. Clipped strips use the same field on Low or
  if the compiler or binding rejects the effect. A chord shares a
  timestamp and wave but emits across each lane until its own note ends.
- **Bound the work.** One Reanimated frame callback projects the musical
  beat without crossing the next boundary. Visual time can still move
  during a wait. `Impacts` records batched points and paths into a Skia
  picture, not a React view per particle. At most 24 groups and 128
  projected note surfaces compete for 128 / 384 / 768 sample slots at
  Low / Medium / High. Group expiry, pause, resize and teardown prevent
  stale bursts. The final visual tail does not delay saving or detaching input.

See [rendering and lifecycle](VISUALIZER_RENDERING_ARCHITECTURE.md),
[mask, trajectories and fallback](PARTICLE_EFFECTS_ENGINE.md) and
[UI motion and backgrounds](ANIMATION_SYSTEM.md).

## Looks

| Preset | Material and environment | Accepted input |
| --- | --- | --- |
| Stardust | Mint/cyan glass, Ember Studio | White and cyan grains rise from the dissolving edge with short trails and flares. |
| Golden Shatter | Dark center, gold rim, Golden Cosmos | Triangular chips, narrow rays, amber key and a widening line. |
| Crystal | Faceted ice, Aurora Space | Fracture seams and translucent tumbling shards. |
| Aurora | Moving mint/violet bands, Aurora Space | Stardust particles over the flowing material. |
| Plasma | Electric rails, Neon City | Curled filaments with a bright core and a brief rail flash. |
| Ember | Warm rim, Ember Studio | Sparks slow and rise through local smoke. |
| Fluid | Flowing material, Ocean | Drips, ribbons and ripples, not a fluid solver. |
| Classic | Solid hand colors, Minimal Studio | Restrained key light, no burst. |
| Minimal | Solid ice/cyan, Minimal Studio | Guidance with decorative key lighting and particles off. |

`VisualizerSettings` keeps advanced material, background, glow, particles,
edge shimmer period, trail, perspective, lighting, hand colors, intensity and
quality controls behind one disclosure. Low graphics quality simplifies
Concert. Low effects, reduced motion and Contrast use Learn visuals
without erasing the saved look.

## Android builds and regression results

The [workflow](../.github/workflows/keyflow.yml) ran on standard Ubuntu
hosts at `838ba7fdeba8dac2530b7df4b3e848c0166a60dd`. Gradle assembled
debug and release for both ABIs. Signature and bundle checks found the lab
in debug and embedded Hermes without the lab in release. These APKs are
for verification, not store distribution.

| Job | Pass | Fail | Skip | Not run | Hardware required |
| --- | ---: | ---: | ---: | ---: | ---: |
| [ARM64 builds and host suites](https://github.com/om306316/pianoteach/actions/runs/51872515485/job/160372829347) | 339 | 0 | 4 | 20 | 4 |
| [x86_64 builds and Android emulator](https://github.com/om306316/pianoteach/actions/runs/51872515485/job/160372829213) | 48 | 0 | 1 | 4 | 4 |

Use `summary.json` or `summary.md` in each downloaded job directory,
`test-results/ci/51872515485/keyflow-arm64-v8a/` and
`test-results/ci/51872515485/keyflow-x86_64/`. The top-level local
aggregate includes earlier failures and is **not** this run.

**Host.** `npm run test:all` required native and APK coverage: 191 Node,
99 mounted UI, 24 native, seven Python worker, five MIDI, seven performance,
two APK and two preflight checks, TypeScript and ESLint.

The regression suite exercised real score transformations, SQLite reopen,
preview isolation, imports and edits, input recovery, settings migration,
control changes, orientation changes during a chord, deferred and failed
holds, a stalled frame, batched attacks and releases, the final impact
and save order. Host Skia checks include a CanvasKit comparison of the
shader, strip fallback and emission times; this is not an Android GPU test.
The local JVM PCM fixture exceeded Jest's five-second timeout during
concurrent assembly. The full mounted rerun passed with a 30-second test
timeout and unchanged assertions; the hosted suite passed normally.

**Emulator.** `npm run test:apk`, `npm run test:android`, the offline
release journey and `node tools/testing/run.mjs --android-report` passed
on the disposable API 37 x86_64 `KeyFlow_Test` AVD.

- A-F covered setup, Library, Android Virtual MIDI and Fake MIDI, the
  Android MIDI file picker, Touch practice and persistence. Each simulator
  kept C4 waiting on a wrong D4, then finished 4/4 without saving a grade.
  The graded Touch result survived warm and cold reopen. The native splash
  was observed; the optional opening screenshot was **not run** because
  window focus was ambiguous.
- Both portrait and landscape showed ungraded chord and two-hand previews.
  The tablet layout also exercised all four practice views and the 61-key
  keyboard. The [Studio comparison](UI_UX_REDESIGN_REPORT.md#final-comparison)
  includes the Learning Path fix and 42 tile centers within 0.5 px of their keys.
- The installed release SHA-256 matched the inspected APK:
  `a63491f1c1f00acf19fd7896a2c39a4622a0b186034ea0b588dcb60bb8e29282`.
  `keyflow-x86_64/logs/android.log` records three offline cold launches
  and eight successful isolation checks. Resume reopened at D4, 25%
  through the phrase. Practice finished with 8/8 cumulative correct.
  A local PDF preview paired with MusicXML accepted a correction from
  F#4 to G4. The old key left progress at zero; the corrected four bars
  finished with 13 correct, one deliberate error and no misses or extras.
  This exercised correction and playback, not optical recognition.

## Review the Android captures

The local evidence root is `test-results/keyflow-premium-redesign/`.
`screenshots/` contains 16 original phone and landscape PNGs, from
`01-home.png` through `16-midi-lab.png`. Use `recordings/<clip>.apng`
for lossless playback, `frames/<clip>/` for individual captures and
`videos/<clip>.mp4` for silent viewing copies. All 224 decoded APNG frames
matched the original Android pixels. The 13 MP4s preserve the sample
timestamps, not pixel identity. Neither format interpolates missing frames.
`manifest.json` records provenance, hashes and independent pixel checks.
The original `keyflow-x86_64` hosted artifact contains the PNGs, APNGs and
two JSON traces; it expires after one day. Media and logs stay out of Git.

### Chord and hold

Open `recordings/05-chord.apng` or `videos/05-chord.mp4`. The ungraded
debug study sent **Fake MIDI** through the production evaluator. A partial
chord timed out without credit. On the next attempt the strict triad was
accepted 1,407.8 ms after the last attack, including the required hold.
`debug.json` maps acceptance to 1,699.6-1,733.5 ms within the clip.

| Raw file in `frames/05-chord/` | Observation | C4 | E4 | G4 |
| --- | --- | ---: | ---: | ---: |
| `003-1066.4-1429.8.png` | Last sample wholly before acceptance | 0 | 0 | 0 |
| `008-3123.8-3826.2.png` | All three key faces changed, no plume yet | 0 | 0 | 0 |
| `009-3912.4-4212.png` | Joint peak (highest minimum across lanes) | 32 | 36 | 31 |
| `010-4291.9-4552.9.png` | Three rising plumes | 42 | 57 | 29 |
| `018-6577-6742.5.png` | Decay; the next, longer C4 is waiting | 0 | 0 | 0 |

These are **new, locally bright pixels**, not counts of particles. The
[chord check](ANDROID_FLOWS.md#studio-and-concert-evidence) samples 10-21 px
to either side of x = 351.2, 399.7 and 448.1 at y = 415-522, excluding the
incoming D4. It requires at least six per lane in **one** wholly
post-acceptance frame, then at most a quarter of that frame's count in
each lane. Neither the receipt, key lights nor moving tile bodies suffice.

In `06-held-note`, C4 stays lit with a narrow trail as the hold bar grows
(frames 003-006). The next impact follows strict proof, not each frame of
the hold. The receipt ends at `3+1` accepted, 10/10 events, no held notes
and D4 waiting. The long C4 in the preceding clip is this next note,
not a second burst from the chord.

### Offline release effects

`release.json` selects the strongest new highlights **outside all four
validation tile columns**. The three exported effect stills match the
selected raw PNGs byte for byte. Pixel counts locate a visible sample;
they do not rank effect quality.

| Clip under `frames/` | Key | Selected PNG | Pixels | Matching still |
| --- | --- | --- | ---: | --- |
| `03-stardust` | C4 | `003-1092.3-1452.9.png` | 132 | `11-stardust.png` |
| `04-golden-shatter` | D4 | `003-1269.9-1643.2.png` | 120 | `12-golden.png` |
| `09-crystal` | E4 | `004-1662.4-2006.9.png` | 100 | `13-crystal.png` |
| `10-plasma` | C4 | `003-1054.9-1425.1.png` | 528 | Use the raw frame |
| `11-ember` | D4 | `003-1173.2-1436.9.png` | 193 | Use the raw frame |
| `12-fluid` | E4 | `003-1109.8-1483.8.png` | 231 | Use the raw frame |

- `01-falling-notes` approaches the C4 gate. `08-learn-concert` keeps
  that gate and changes the runway, not just the toolbar: 48,062 of
  115,840 sampled positions changed, including 7,347 warm ones.
  `07-background` moves without any qualifying C4 impact pixels.
- `02-wait-for-me` shows a red D4 correction while C4 remains at the
  rail. All seven samples between the wrong and correct presses have
  zero qualifying C4/D4 flank pixels. C4, D4, E4, G4 then complete the
  phrase at 80%: four correct, one wrong, zero missed or extra.
- `13-learn-key` and `03-stardust` show the open pressed-key ring in
  both modes. The plain Stardust tile edges leave the pitch unobscured.
  The longer Plasma arcs and wider Fluid ribbons are visible above the rail.

## Performance and remaining gaps

**Release, without recording.** `release.json` > `workloads` compares
the same Touch presses (C4, D4, E4) on the same APK and SwiftShader AVD.
Both stopped at G4 with 75% progress and 100% accuracy. Each window
uses a stable process, reset HWUI counters and no screenshot or hierarchy
polling. CPU is process ticks at 100 Hz divided by guest uptime elapsed,
expressed as a percentage of one core.

| Presentation | Ticks / elapsed | Process CPU | HWUI janky / total | HWUI p95 | PSS change |
| --- | ---: | ---: | ---: | ---: | ---: |
| Concert, Stardust Medium | 414 / 5,070 ms | 81.7% | 23 / 25 | 150 ms | -3,407 KiB |
| Learn | 226 / 4,910 ms | 46.0% | 25 / 31 | 109 ms | -4,782 KiB |

**Known issue: high jank.** Both short windows stuttered. Concert used
more CPU and had a higher p95 in this pair. The samples are too small
to establish sustained performance. HWUI does not measure Skia surface
presentation, and falling PSS over five seconds cannot rule out leaks.
Neither trace reported a shader fallback, Android runtime error or fatal
exception during the study.

**Debug, without recording.** `debug.json` > `workloads` includes a
100-event burst. All 110 events arrived in order with zero duplicate IDs,
mismatches or stuck keys. Event timestamp to input observer p50/p95 was
51.9/55.1 ms. Over 9,430 ms PSS increased by 86,516 KiB; 138/183 HWUI
frames were janky. This debug workload is not the release comparison.

**Partially measured: visible response.** During recording, the sampled
attack-to-key-change bounds were 242.4-973.9 ms for held C4 and
2,384.5-3,534.4 ms for the triad. The first joint plume capture ended
2,512.4 ms after the earliest estimated acceptance. The release C4
Stardust capture first showed isolated highlights by 1,153.4 ms from
the start of touch injection. These intervals include ADB and irregular
sampling; they are not first-pixel presentation times or a latency target.

**Synthetic load.** The Linux host replayed 1,000 rapid edges, 200
simultaneous triads and a simulated hour with no dropped or duplicate
events. In a separate Windows host probe, each of the six Medium effects
received 12,000 synthetic MIDI edges and projected 6,000 distinct accepted
notes over one simulated hour at 100 BPM. All six ended with no active
groups or input listeners. Stardust planned 261 samples on the first hit.
Across the six runs p95 attack-to-feed time ranged from 0.0122 to 0.0223 ms
and plan creation from 0.0118 to 0.1060 ms. `test-results/concert-838ba7f-plans.json`
records these JavaScript timings. They exclude device I/O, scheduling,
worklet transfer, drawing and display. They are **not** input latency.

**Host retention.** `test-results/concert-f4ba608-retention.json` predates
the final driver-only fixes; the application renderer was unchanged. After
24 warm-ups, 72 sessions each played 120 notes, sampling trajectories
every 50 ms of simulated time. With forced garbage collection every six
sessions, Node heap use rose from 13,677,720 to 13,702,240 bytes. Pause
cleared the replay window and input listeners. This excludes native graphics.

**Not implemented.** There is no native input-to-display tracer, on-device
print recognizer or general polyphonic audio transcription. PDF recognition
uses an opt-in external service; the local alternative pairs an existing
export. The experimental WAV path is monophonic.

**Not verified in this pass.** Live OMR and Supabase isolation were not
run. Physical MIDI, microphone accuracy, device GPU pacing and long-session
memory remain separate checks. No phone or tablet was used for this redesign.

## What the earlier Android reviews caught

[Run 51847057078](https://github.com/om306316/pianoteach/actions/runs/51847057078)
reported 47 guest checks passing, but its `05-chord` recording **failed
visual review**. The evaluator accepted three notes and the scenery moved;
all six samples still had zero new bright pixels beside C4, E4 and G4.
The final sample showed the next cue with the old chord still on the roll.
The same filter found 86 and then 48 qualifying pixels in the single C4
control and none in the no-input control. Do not use that first recording
as proof of a chord burst.

The correction starts a batch on the reconciled Skia runway, limits idle
scenery submissions and captures the strict hold through the tail. The
[hosted check](ANDROID_FLOWS.md#studio-and-concert-evidence) requires a
joint post-acceptance peak and subsequent decay, not three unrelated
maxima. The tile glint that looked like a plus/minus badge is removed.
An open ring replaces the solid pressed-key dot. Fluid uses wider, rising
ribbons and Plasma uses brighter, longer arcs without increasing their
16% and 18% shares of the available samples.

[Run 51856075154](https://github.com/om306316/pianoteach/actions/runs/51856075154)
on `cbc6cdd` passed 333 host checks but **failed** the stricter guest
check: all 12 chord samples were still empty beside the keys. The mode
switch clip missed the background change. Stardust still 003 showed the
descending D4, while `002-1133-1868.2.png` contained the C4 plume. Its
local ARM64 APK check (`test-results/concert-cbc6cdd-apk.log`) was not
visual evidence.

The renderer now bounds jumps in the opening sweep without slowing the
lesson. The sampler transfers frames after the burst. The report checks
the selected files against their time brackets and requires the actual
runway change. Replaying the current check rejects both earlier chord sets.
`tools/testing/visual-evidence.test.mjs` and `tools/testing/run.test.mjs`
cover the false positives, including motion with no particles.

Two subsequent runs stopped before the full visual study: the
[MIDI dialog](https://github.com/om306316/pianoteach/actions/runs/51865110892)
was not ready and [demo navigation](https://github.com/om306316/pianoteach/actions/runs/51869120586)
did not reach Piece details. The driver now waits for the disconnected
lab and rechecks the exact idle demo and cue before Android Back. It verifies
the same piece on return. Neither fix changed the learner's app or relaxed
the required journeys.
