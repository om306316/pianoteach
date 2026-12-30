# How KeyFlow draws a lesson

**A tile touching the strike line is not a correct answer.** Learn and
Concert are two presentations of the same attempt. Neither is a new
lesson mode. Wait for Me, Continuous and Demo still belong to the
[lesson engine](LESSON_ENGINE.md). The keyboard clips every note as it
passes the rail. Only the evaluator can turn that crossing into a success.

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
4. `decisionWindow` in `src/visuals/scene.ts` advances past **all** decisions.
   It tracks accepted note IDs by sequence, key attacks by actual pitch,
   and missed or short notes separately. Neither consuming a decision nor
   moving to a new target removes a note from the roll. A new reader starts
   at the existing cursor, without replaying a success.
5. `usePlayhead` subscribes to the transport and its accepted batches. It
   sends projected lanes directly to shared values read by the **existing**
   Skia picture. There is no remove-body / mount-replacement handoff and no
   passive effect waiting for a new cue. One display callback supplies the
   score beat, runway position, contact times, particle ages and lighting.
   Drawing has no route back to `lesson.input`, `tick`, save or navigation.

| Situation | What the student sees |
| --- | --- |
| Waiting for C4 | The note stops on the rail. Scenery may move, but the score cannot run ahead. |
| Wrong D4, expired chord, early release or miss | Error or retry cue, never a success edge. In Continuous, a missed tile passes through in muted ink. |
| Part of C4, E4, G4 | Matched keys and a cue for the remainder. No success for provisional or partial credit. |
| Accepted chord | One timed group. Each visible note keeps its width, duration, tint and velocity. Its own leading and trailing edges start and stop emission. |
| Strict hold | The physical key and hold indicator follow input. Only proof admits a contact. A Continuous proof after note end cannot recreate a tile over a repeated pitch. |
| Demo | Transport-driven sounding keys and score movement. No invented student grades or successful student strikes. |

## Geometry and layer order

`PracticeStage` measures the space left after safe insets, toolbar and cue.
`stageLayout` allocates the score, roll and keyboard. `makeTimeline` indexes
the selected events once, resolving the same note IDs and hands for the
roll and staff. `fitRange` considers both the score and available key
width. A full C2-C7 keyboard has 36 white and 25 black keys. The optional
window moves by octaves; the cue indicates targets outside the window.

`pianoGeometry` supplies centers, key bounds and tile widths to the key
faces, `hitKey`, live notes and effect projection. The
[piano camera](KEYFLOW_VISUALIZER_ENGINE.md#two-planes-one-contact-edge)
projects the key bed and roll around the same strike edge. `hitKey`
inverts the bed matrix before giving black keys priority. The
speaker-independent pitch label comes from `noteName`, not an artwork
coordinate or MIDI event string. Projection uses the target pitch; the
input record retains the played pitch even when octave tolerance is enabled.

### One distance scale and one contact line

`makeTimeline` integrates the **original** tempo map at the start and
end of each selected note. `runwayScale` supplies one `pixelsPerMs` for
the layout. In the roll plane, before perspective:

```text
durationMs = time(startBeat + durationBeats) - time(startBeat)
height     = durationMs * pixelsPerMs
bottom     = railY + (positionMs - startMs) * pixelsPerMs
top        = bottom - height
progress   = clamp((positionMs - startMs) / durationMs, 0, 1)
```

There is no minimum or maximum tile length. The viewport can hide part
of a long note. Playback speed changes the rate of `positionMs`, not
the recorded dimensions. A 250 ms note and a one-second note therefore
keep their 1:4 length ratio even at half speed. During a crossing the
visible height is `height * (1 - progress)` before the narrow edge cut.
`ContactCut` and `Impacts` read the same projection. The cut grows from
zero to at most four layout units, then shrinks with the final sliver.
The particle origin is always on the rail, across the lane's width.

During travel, `Tiles` lays out a window every two beats, including enough
future rows for the entire shift. Each window and scale gets its own
`NoteTrack` inside the Canvas. An outgoing Skia recording can still read
its translation while the next one commits, so the mapper must keep the
same score-time origin as its recorded bodies and labels. A Wait gate
can use an exact origin, but retains the live translation so the very
next attack can move that recording before React commits another one.

The runway and keyboard paint opaque backgrounds over their entire
bounds. Both declare that coverage to Skia so Android can use its
`SurfaceView` path rather than compositing two transparent textures.

- **Runway:** `Tiles` paints an unruled particle field, held energy and
  local light, then moves chord links, wakes, bodies and pitch labels
  as a group. The strike line and the single `Impacts` picture are
  fixed in runway space. Bodies, labels and trails share a clip ending
  at the rail. Neither the shader nor its strip fallback repaints the
  whole body. The fixed roll projection wraps all these layers, not the
  drifting background.
- **Keyboard:** `KeyModel` records sockets, beveled caps and rounded cast
  shadows. Sharps are drawn over the naturals. `pressed` and per-pitch
  attack tokens drive the lever, not `held` pedal tails or proof of a
  grade. `useKeyTravel` directs physical edges to mounted levers without
  waiting for the cue. Front-edge travel is independent of hit testing. `usePitchLights`
  combines a short sequence-matched pulse with sustained contact. The
  alternative screen-reader controls can hold and release distinct notes.
- **Score:** `ScorePane` consumes the same beat, current event and timeline.
  Both view gives sheet and roll separate regions. Score-only and
  keyboard-only views do not run a hidden particle surface.

## Clock, limits and disposal

`projectFrame` transfers elapsed intervals, never absolute timestamps,
between audio and display clocks. It projects up to `boundaryBeat`, not
to a fixed time horizon. It retains the earliest observed alignment
through gate changes on the same clock. Within a revision a late sample
cannot move the roll backwards. In Wait, a new gate freezes any overlapping
long tile too. A strict Wait proof can spend a gap instantly for grading:
`confirmedGate` records the proof position and active elapsed time so the
roll traverses that gap at the chosen speed, never past the new gate.
It is cleared on seek and repeat. Continuous has no such hold offset.

`startBursts` schedules accepted lanes at or after their onsets.
`keepBursts` records each lane's actual crossing end, including when a
late frame lands beyond a stopped gate. Previously emitted particles can
finish on `sceneMs` without moving the score. The active window holds at
most 24 groups and 128 lanes, dropping older groups whole. There is no
React state update per particle or per display frame.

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

Pause freezes the position and decoration. Resume re-anchors without
charging paused time. Seek, restart and loop discard old contacts.
At completion the original surface can remain noninteractive for the
longest remaining visible accepted note plus its available particle tail.
Learn and zero-density settings still show the tile crossing, without
adding a particle tail. Reduced motion and a hidden roll add no wait.
Input detachment and the completion save do **not** wait for that tail.
See `tests/transport.test.ts`, `src/visuals/scene.test.ts` and
`src/visuals/practice.ui.test.tsx` for coalesced input, stalled clocks,
overlapping holds, geometry, pause and live mode changes. Only the
[Android journeys](ANDROID_FLOWS.md) can establish native rendering.
