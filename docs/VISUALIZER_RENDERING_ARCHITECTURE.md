# How KeyFlow draws a lesson

**A tile touching the strike line is not a correct answer.** Learn and
Concert are two presentations of the same attempt. Neither is a new
lesson mode. Wait for Me, Continuous and Demo still belong to the
[lesson engine](LESSON_ENGINE.md). In particular, the next target can be
active while the previous tile is still breaking apart.

## From input to a visible strike

1. `PracticeTransport` sends the selected input straight to `lesson.input`.
   The lesson also advances on transport ticks. Native events and the
   transport use Android monotonic milliseconds. Animation frames do not
   poll MIDI, send audio commands, score attempts or write checkpoints.
2. `src/engine/lesson.ts` emits transient decisions at the grading sites:
   releasing a Wait gate, closing a Continuous attack window and committing
   deferred hold proofs. One call can settle several earlier events. The
   `LessonDecision` in `src/contracts/lesson.ts` carries the event and
   iteration, not an inferred `index - 1`. A success includes the evaluation
   beat and per-note identity, actual pitch, velocity, source and attack time.
3. `src/practice/transport.ts` assigns increasing sequence numbers and
   delivers the entire ordered batch to live listeners, even when a
   snapshot coalesces. `decisionsSince` retains at most 256 decisions for
   independent readers. Pause and resume clear replay. The single
   `feedback` sample still drives immediate key and error accents; it
   is not a queue. Neither feed is stored in the learner's history.
4. `decisionWindow` in `src/visuals/scene.ts` advances its cursor past
   **all** decisions but detaches surfaces only for `accepted`. A new
   reader records its initial cursor, subscribes and closes the read/subscribe
   gap without replaying old bursts. The consumed note IDs for this pass
   suppress long tails that would otherwise reappear in the moving roll.
   The active window retains at most 24 groups and projects at most 128
   visible tiles, dropping older groups whole rather than splitting a chord.
5. `usePlayhead` prepares plain projected tiles and relative event times.
   `Impacts` submits the batch when the Skia tree that removes the live
   tiles commits, not when the native cue first updates. One frame callback
   drives the shared beat, scene time, burst lifetime and impact energy.
   Skia consumes the shared values.
   Drawing has no route back to `lesson.input`, `tick`, save or navigation.

| Situation | What the student sees |
| --- | --- |
| Waiting for C4 | The note stops on the rail. Scenery may move, but the score cannot run ahead. |
| Wrong D4, expired chord, early release or miss | Error or retry cue, not an accepted burst. A timed miss is not silently reclassified as a hit. |
| Part of C4, E4, G4 | Matched keys and a cue for the remainder. No success for provisional or partial credit. |
| Accepted chord | One timed group with a separate origin for each visible note, retaining its own width, height, hand tint and velocity. |
| Strict hold | The held key, trail and hold indicator follow the snapshot. Proof, not the attack or a full-looking meter, admits the impact. A late proof refers to its original tile. |
| Demo | Transport-driven sounding keys and score movement. No invented student grades or successful student strikes. |

## Geometry and layer order

`PracticeStage` measures the space left after safe insets, toolbar and cue.
`stageLayout` allocates the score, roll and keyboard. `makeTimeline` indexes
the selected events once, resolving the same note IDs and hands for the
roll and staff. `fitRange` considers both the score and available key
width. A full C2-C7 keyboard has 36 white and 25 black keys. The optional
window moves by octaves; the cue indicates targets outside the window.

`pianoGeometry` supplies centers, key bounds and tile widths to the key
faces, `hitKey`, live notes and effect projection. Black keys take hit-test
priority. The speaker-independent pitch label comes from `noteName`, not
an artwork coordinate or MIDI event string. `tileBounds` uses the actual
beat duration at `runwayScale`; drawing clips to the viewport. A proof
after the whole note has passed uses its surface at contact. Projection
uses the target pitch; the input record retains the played pitch even when
octave tolerance is enabled.

During travel, `Tiles` lays out a window every two beats, including enough
future rows for the entire shift. Each window and scale gets its own
`NoteTrack` inside the Canvas. An outgoing Skia recording can still read
its translation while the next one commits, so the mapper must keep the
same beat origin as its recorded bodies and guides. A stopped frame uses
the exact snapshot beat directly, without a pending translation.

The runway and keyboard paint opaque backgrounds over their entire
bounds. Both declare that coverage to Skia so Android can use its
`SurfaceView` path rather than compositing two transparent textures.

- **Runway:** `Tiles` paints the environment, vertical lanes, held energy
  and light, then moves the beat grid, chord links, wakes, bodies and pitch
  labels as a group. The strike line and the single `Impacts` picture are
  fixed in runway space. Once accepted, the live tile and label no longer
  compete with its detached material. Scenery may suggest perspective;
  note centers and touch bounds never move sideways to create depth.
- **Keyboard:** `Keyboard` records the fixed face gradients, shadows and
  bevels once per geometry and detail level. Separate Skia pictures keep
  sharp keys above the moving natural keys and their lights. Front-edge
  travel is independent of hit testing. `usePitchLights` combines a short
  sequence-matched pulse with sustained levels from held pitches. The
  alternative screen-reader controls can hold and release distinct notes.
- **Score:** `ScorePane` consumes the same beat, current event and timeline.
  Both view gives sheet and roll separate regions. Score-only and
  keyboard-only views do not run a hidden particle surface.

## Clock, limits and disposal

`projectFrame` transfers elapsed intervals, never absolute timestamps,
between audio and display clocks. It projects at most 100 ms ahead, never
past `boundaryBeat`. If a late sample trails a displayed frame in the same
moving revision, the display waits for the clock to catch up instead of
reversing. Stops and new revisions re-anchor it, including a fresh
count-in, repeat, seek or resume. `sceneMs` is visual
time: it can finish a plume while the musical beat is stationary. A
bounded opening sweep limits visual jumps on slow frames, never the
musical beat or the next accepted strike.
`startBursts` preserves timing differences within a batch; `keepBursts`
expires groups by age. A delayed display can skip old decoration, not
an evaluator decision. There is no React state update per particle or
per display frame.

The [impact renderer](PARTICLE_EFFECTS_ENGINE.md) samples a seeded erosion
front shared by SkSL and the strip fallback. It batches points and paths
into one picture, with a scene-wide quota rather than a quota per note.
The [motion system](ANIMATION_SYSTEM.md) describes the background batches,
musical response and static paths. Low graphics quality simplifies Concert.
Low effects, reduced motion and Contrast take priority over Concert without
deleting the preferred look.

Changing the live mode does not replace `PracticeTransport` or the keyboard.
Opening the controls sheet pauses the run. Its silent preview creates a
separate in-memory `Song` and transport with no device, output or persistence
port; it cannot record progress. Applying appearance alone does not restart
the passage. Local `visualizerSchema` preferences default older saves to
Learn, with Stardust over Ember Studio ready for the first Concert switch.

Pause, inactivity, surface changes and unmount clear or stop visual work.
The player can leave the original surface noninteractive for a final
accepted impact (dissolve plus 450 ms, capped at 1.5 s, less elapsed age).
Input detachment and the completion save do **not** wait for that tail.
See `tests/transport.test.ts`, `src/visuals/scene.test.ts` and
`src/visuals/practice.ui.test.tsx` for coalesced input, stalled clocks,
overlapping holds, geometry, pause and live mode changes. Only the
[Android journeys](ANDROID_FLOWS.md) can establish native rendering.
