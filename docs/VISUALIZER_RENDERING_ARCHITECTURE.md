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
   beat and per-note identity, input attack ID, actual pitch, velocity,
   source and attack time.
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
5. `usePlayhead` subscribes to the transport and its accepted batches.
   Demo has no decisions: `projectDemo` prepares the selected source voices,
   `demoPage` can refill key strokes and pending emissions on the display
   runtime, and `dueSequence` admits each written onset once per pass. One display
   callback supplies the score beat, runway position, key travel, contact
   times, particle ages and lighting. Drawing has no route back to
   `lesson.input`, `tick`, save or navigation.

| Situation | What the student sees |
| --- | --- |
| Waiting for C4 | The note stops on the rail. Scenery may move, but the score cannot run ahead. |
| Wrong D4, expired chord, early release or miss | Error or retry cue, never a success edge. In Continuous, a missed tile passes through in muted ink. |
| Part of C4, E4, G4 | Matched keys and a cue for the remainder. No success for provisional or partial credit. |
| Accepted chord | One timed group. Each visible note keeps its width, duration, tint and velocity. Its own leading and trailing edges start and stop emission. |
| Strict hold | The physical key and hold indicator follow input. Only proof admits a contact. A Continuous proof after note end cannot recreate a tile over a repeated pitch. |
| Demo | Scheduled contact and key travel without assessment or history. In Concert the optional touch keyboard can play over App piano or while paused. Its lock removes finger input and highlights, not score contacts. Silent still shows the performance. |

## Geometry and layer order

`PracticeStage` measures the space left after safe insets, toolbar and cue.
`stageLayout` allocates the score, roll and keyboard. `makeTimeline` indexes
the selected events for the roll. `makeScoreTimeline` separately estimates
MIDI notation for the same selection. The [adaptive viewport](ADAPTIVE_KEYBOARD_VIEWPORT.md)
frames the selected voices against the actual keyboard panel. Full
Keyboard spans A0–C8, with 52 white and 36 black keys. Manual navigation
can reach every MIDI pitch. `EdgeCues` marks upcoming and held notes in
reserved space above the measured field. The header clips its own
children. A change between zero, one and two directions never obscures
the Skia surface or changes its height.

One graded key can have several written voices. `makeTimeline` expands
`selectedVoices` **after** the section, track, hand and Melody filters.
Overlapping notes of the same pitch occupy separate slots within that
key's lane. Each keeps its own label, duration, hand tint and contact.
Released slots can be reused by later attacks. Unassigned hands use
neutral ink with the hand palette. A shared unison hit or miss affects
all its voices; a late proof cannot revive a voice that already ended.
Only the longest selected key-down is required for grading. Pedal tails
affect Demo sound, never tile length.

`pianoGeometry` supplies centers, key bounds and tile widths to the key
faces, `hitKey`, live notes and effect projection. The
[piano camera](KEYFLOW_VISUALIZER_ENGINE.md#two-planes-one-contact-edge)
projects the key bed and roll around the same strike edge. A shared
column transform moves both planes. `hitKey` inverts the bed and
column matrices before giving black keys priority. The
speaker-independent pitch label comes from `noteName`, not an artwork
coordinate or MIDI event string. Projection uses the target pitch; the
input record retains the played pitch even when octave tolerance is enabled.

`tileLane` uses 94% of each key's width before bevel. The affine roll
extends the projected rail width unchanged from the bottom to the top.
`tileLayout` indexes raised voices by pitch, top and running maximum
bottom in the bounded recording. A natural only needs to check its two
neighbors. At intersecting heights the raised voice keeps its outline;
the natural leaves a narrow gutter beside that outline. This is not a
permanent narrow lane. Unison slots retain distinct centers inside one
key. Glyphs fit the clear part of the lane, taking the two possible
out-of-frame seam sharps into account **only** for label sizing. Those
extra keys do not enter the draw list, input map or cue list.

Skia reuses the score-space paths during ordinary descent. During a
camera sweep the moving aperture also limits the cut: a hidden sharp
cannot cut a visible natural. `Impacts` translates the same mask into
the reaction picture at the current score position. This leaves the
separator visible through the contact flash without moving the rail.

### One distance scale and one contact line

`makeTimeline` integrates the **original** tempo map at the start and
end of each selected note. `runwayScale` supplies one `pixelsPerMs` for
the layout. These distances are also the on-screen distances:

```text
durationMs = time(startBeat + durationBeats) - time(startBeat)
height     = durationMs * pixelsPerMs
leadingY   = railY + (positionMs - startMs) * pixelsPerMs
top        = leadingY - height
bottom     = min(leadingY, railY)
progress   = clamp((positionMs - startMs) / durationMs, 0, 1)
```

There is no minimum or maximum tile length. The viewport can hide part
of a long note. Playback speed changes the rate of `positionMs`, not
the recorded dimensions. A 250 ms note and a one-second note therefore
keep their 1:4 length ratio even at half speed. During a crossing the
visible height is `height * (1 - progress)` until `top` reaches the rail.
The fixed clip is the **only** operation that consumes the body. Previously
`ContactCut` removed a band that the irregular shader only partly repainted.
The projected position was continuous but the painted edge moved away.
The reaction now draws inside the intact material; no effect, cue or change
of evaluator focus can alter base opacity. Missed notes change ink instead.

`Tiles` uses [overlapping score-time pages](TILE_PREINITIALIZATION.md#display-owned-pages)
with a stride, full runway, half-runway reserve and allowances for leading
light and trailing ink. `rollIndex` supplies data, not React elements.
The display worklet selects the page and prepares pictures for light,
material and lettering. The window is not an origin or a React key. `NoteTrack`
keeps a single translation from score time zero; each source ID keeps its
own body through approach, contact, consumption and window turnover.
Labels and wakes share that transform. Neither acceptance nor Demo onset
wraps, scales or replaces the tile. Even while waiting, the existing
recording can move before React commits the next cue. Both pitch boundaries
follow the same planned score-time path as the keys. A lane occupied during
an automatic turn is present in **both** shots; only a manual override can
uncover that lane partway through a fall.

The runway and keyboard paint opaque backgrounds over their entire
bounds. Both declare that coverage to Skia so Android can use its
`SurfaceView` path rather than compositing two transparent textures.

- **Runway:** `Tiles` paints an unruled particle field, held energy and
  local light, then moves wakes, bodies and pitch labels as a group.
  Chords share a contact time, not a connecting line.
  `Impacts` places spray behind the material and its narrow
  reaction edge above it. Bodies, labels and trails share a clip ending
  at the rail. Neither the shader nor its strip fallback repaints the
  whole body. The fixed roll projection wraps all these layers, not the
  drifting background.
- **Keyboard:** `KeyModel` records sockets, beveled caps and rounded cast
  shadows. Sharps are drawn over the naturals. `keyDepth` samples each
  pitch's timed attacks from the transport, not from a grade. Demo uses
  the same IDs and score positions as the tiles. Practice observes valid
  physical edges after duplicate-ID filtering, separately from grading.
  Same-pitch MIDI releases pair FIFO within each channel; distinct overlapping
  downs do not earn new credit while a key is already down. The deepest live
  envelope holds the shared lever. `usePitchLights` distinguishes a held
  key from dimmer CC64 resonance. Neither changes the touch map. The
  alternative screen-reader controls can hold and release distinct notes.
- **Score:** `ScorePane` consumes the same beat, current event and timeline.
  Both view gives sheet and roll separate regions. Score-only and
  keyboard-only views do not run a hidden particle surface.

## Clock, limits and disposal

`projectFrame` transfers elapsed intervals, never absolute timestamps,
between audio and display clocks. In graded practice it projects up to
`boundaryBeat`, not to a fixed time horizon. In Demo the roll can cross
a tempo change between samples: `beatAtMs` maps its position back to the
corresponding score beat. The [native score](MIDI_PLAYBACK_ARCHITECTURE.md)
does not wait for a display callback. The renderer retains the earliest observed alignment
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
most 24 groups and 128 lanes. Both the pending queue and the display
window reserve space for chords with a note still crossing the rail
before keeping spent particle tails. Within each class the newest whole
chords fit first. Sequence order and the original attack times survive
even if the first display frame arrives late. The limits do not cull
tile bodies or key travel. There is no React state update per particle
or per display frame.

The [impact renderer](PARTICLE_EFFECTS_ENGINE.md) samples a seeded erosion
front shared by SkSL and the strip fallback. It reuses point buffers and
batches paths with a scene-wide quota rather than a quota per note.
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
longest remaining contact, its available particle tail and key return.
Non-strict Wait can complete on a final note-on before its note-off arrives.
Only still-down attacks matched by that final decision use the written
duration for visual retirement (`retireMs`). This does not fill in `endMs`,
send an input or assert that a hardware key was released.
Learn and zero-density settings still show the tile crossing, without
adding a particle tail. Reduced motion and a hidden roll add no wait.
Input detachment and the completion save do **not** wait for that tail.
See `tests/transport.test.ts`, `src/visuals/scene.test.ts` and
`src/visuals/practice.ui.test.tsx` for coalesced input, stalled clocks,
overlapping holds, geometry, pause and live mode changes. Only the
[Android journeys](ANDROID_FLOWS.md) can establish native rendering.

### Checking for a contact gap

Sample consecutive frames across onset, a recording boundary, a
pause and release. For each source ID record the lifecycle, contact time,
`positionMs`, `sceneMs`, progress, top, visible bottom, rail and instance.
Rasterize the actual transformed, clipped material on a transparent surface,
without rail, glow, labels or particles. Then include the reaction edge.
Measure `bottom - railY` and gaps in the projected center column for each
pass; a bright rail is not evidence of contact. The top may advance toward
the rail or freeze, never reverse during uninterrupted playback. Check the
final antialiased sliver at the raster's sampling precision. Compare the
same frames with effects disabled and with Low's strip fallback.
Keep frame probes outside production and inspect slowed footage using
original samples, without frame interpolation.
