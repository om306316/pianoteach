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
  sample alone would lose them. Only `accepted` detaches a surface.
  Partial chords retain their missing-note cue. Errors, premature releases,
  timed misses and demos cannot manufacture a successful strike.
- **Keep the instrument fixed.** `makeTimeline` and `pianoGeometry` give
  both canvases the same pitch centers, note IDs and duration scale.
  The tile label includes the octave and accidental independently of key
  labels. The dark hand marker is gone; hand colors and L/R cues remain.
  Perspective affects scenery, not touch targets. Held pitches drive
  lighting and a trail; velocity affects energy, not correctness.
- **Detach the original tile.** A seeded SkSL `RuntimeEffect` moves an
  irregular front from the bottom of the visible surface to its top.
  Edge and interior samples launch when that front crosses them. If the
  compiler or binding rejects the effect, clipped strips use the same
  field at lower resolution. A chord shares a timestamp and wave but
  retains an origin for each visible note.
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
dissolve time, trail, perspective, lighting, hand colors, intensity and
quality controls behind one disclosure. Low graphics quality simplifies
Concert. Low effects, reduced motion and Contrast use Learn visuals
without erasing the saved look.

## Host verification

On `afd0681d6327fb5d0db8b87d4eac18cfa8faeaa7`, the [ARM64 and host job](https://github.com/om306316/pianoteach/actions/runs/51847057078)
assembled debug and release and ran `npm run test:all` with native and
APK checks required. **331 passed, 0 failed, 4 skipped, 20 not run, 4
hardware-only.** These are checks, not 331 Android interactions:
184 Node, 98 mounted UI, 24 native, seven Python worker, five MIDI, seven
performance, two APK, two preflight, TypeScript and ESLint. The release
contained Hermes and no developer lab. Both local ARM64 builds also passed
`npm run test:apk`. Neither was installed on personal hardware.

The regression suite exercised real score transformations, SQLite reopen,
preview isolation, imports and edits, input recovery, settings migration,
control changes, orientation changes during a chord, deferred and failed
holds, a stalled frame, batched attacks and releases, the final impact
and save order. Host Skia checks include a CanvasKit comparison of the
shader, strip fallback and emission times; this is not an Android GPU test.
The local JVM PCM fixture exceeded Jest's five-second timeout during
concurrent assembly. The full mounted rerun passed with a 30-second test
timeout and unchanged assertions; the hosted suite passed normally.

**Synthetic load.** The Linux host replayed 1,000 rapid edges, 200
simultaneous triads and a simulated hour with no dropped or duplicate
events. In a separate Windows host probe, each of the six Medium effects
received 12,000 synthetic MIDI edges and projected 6,000 distinct accepted
notes over one simulated hour at 100 BPM. All six ended with no active
groups or input listeners. Stardust planned 261 samples on the first hit.
Across the six runs p95 attack-to-feed time ranged from 0.0141 to 0.0252 ms
and plan creation from 0.0127 to 0.1287 ms. `test-results/concert-host-plans.json`
records these JavaScript timings. They exclude device I/O, scheduling,
worklet transfer, drawing and display. They are **not** input latency.

**Host retention.** After 24 warm-up sessions, 72 fresh sessions each
played 120 notes with trajectory samples every 50 ms of simulated time.
After forced garbage collection between groups of six, Node heap use
went from 13,705,568 to 13,741,232 bytes. Every pause cleared the replay
window and all input listeners. `test-results/concert-host-retention.json`
captures the series. It cannot detect a native graphics leak.

## What the first Android review caught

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
