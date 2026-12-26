# KeyFlow's piano renderer

**Learn and Concert are two views of the same attempt.** Wait for Me,
Continuous Play and Demo describe how the piece runs. The toolbar switch
changes how it looks, not which transport is playing. For example, play
the first C4, switch to Concert while waiting for D4, then play D4. The
lesson should grade two attacks, not replay C4 or restart the count-in.

## One instrument, two clocks

1. `src/engine/timeline.ts` compiles the selected bars, parts, tempo map
   and attack windows. `lesson.ts` evaluates timestamped input. The audio
   clock determines the beat, next safe boundary, deadlines and holds.
   A UI stall does not stretch a beat or extend a chord deadline.
2. `src/practice/transport.ts` publishes clock samples and a separate
   `displaySnapshot`. A pulse can recalibrate the clock without rerendering
   the practice screen. Input, phase, target, bar, tempo and beat changes
   still reach the UI. Sustained progress gets intermediate updates about
   every 64 ms, plus its edges. The periodic work in `usePractice.ts`
   ticks the lesson, audio and checkpoint logic; it does not move tiles.
3. `src/visuals/usePlayhead.ts` registers a Reanimated display callback.
   `playhead.ts` aligns the two timestamp origins with elapsed differences,
   retaining the earliest observed alignment in the same moving revision.
   The worklet advances the sampled beat by elapsed time at the sampled
   tempo. It cannot reverse that pass or extrapolate through a tempo
   change, the end of count-in, the section end or a Wait gate. A delayed
   callback goes straight to the currently valid position. There is no
   fixed 100 ms extrapolation cutoff and no fixed distance per frame.
4. Decorative time is independent. While waiting, the note stays pinned
   but dust can drift. An accepted burst starts when the Skia picture has
   subscribed, not when the JS cue happens to mount. A short stall can
   slow the opening *effect* sweep, with up to 1,200 ms of shared catch-up
   allowance across overlapping bursts. This never changes the playhead.

Pause and app backgrounding stop playback and input. Resuming, restarting
and looping recalibrate against the new transport revision. In **Practice
controls > Playback**, tap the timeline or use the accessible stepper and
confirm **Jump to bar**. This moves the origin within the current selection,
clears held input, click and old surfaces, and leaves the player paused.
It retains graded attempts without grading skipped groups. The checkpoint
cannot earn full-song credit, even after reopening. In contrast, changing
the selected range, hands, tracks or evaluation options uses **Apply and
restart** and creates a new attempt. Demo is not graded.

## From a score note to a pixel

`PracticeStage` measures the space left after controls and insets. `piano.ts`
builds a single map of pitch to key, preserving fractional centers. Fit can
show all 61 keys from C2 to C7; the full and movable octave windows use the
same geometry. Black keys occupy 60% of white key width and 62% of its
height and win overlapping hit tests. Multiple fingers on the same pitch
share one press. Cancelling touches releases their notes.

`Tiles.tsx` requests only notes sounding in or approaching the viewport.
`scene.ts` chooses a vertical span of two to eight quarter beats. The
bottom of a note is the rail minus its remaining beats times the current
pixels per beat. The top uses the end beat. Thus duration, not velocity,
determines length. The pitch and octave remain on the actual body even
with keyboard labels off. Narrow sharp names can stack above the octave.
Hands use color plus a local cue, not a dark notch.

Moving notes share one vertical transform relative to a two-beat recording
origin. The Skia group is keyed by that origin and scale: a late old
picture cannot inherit a new origin and appear to move up. A stopped
recording bakes in the exact beat without a live offset. The score cursor
reads the same playhead. Camera movement affects only scenery; it never
changes a key, a score position or a touch coordinate.

## Light, materials and the clear field

The runway and keyboard are opaque sRGB Skia canvases. The runway paints
a continuous dark gradient, diffuse elliptical lights and two sparse point
layers. It has **no vertical pitch dividers, horizontal beat rules, target
columns, floor grid or skyline**. This is the default in Learn, Concert,
the silent preview and Fake MIDI. Measure and beat stay in the transport
and notation. The next tile has a local outline and a short landing cue.
Only simultaneous notes can have a short connecting line.

`ConcertBackground.tsx` and `atmosphere.ts` use seeded, area-scaled points
weighted away from the center. A second copy wraps the field without
respawning it. The near layer can move faster than the far one. Learn uses
a quieter indigo wash. Concert offers Cosmic Nebula, Aurora, Golden Cosmos,
Fluid Dream, Neon Studio, Ember Studio and Minimal Black. Neon uses soft
angled reflections; Minimal Black draws no points. Beat phase, impact and
hold energy vary the light without obscuring active notes.

| Material | Surface and silhouette |
| --- | --- |
| Aurora Glass | Rounded shoulders, mirrored translucent bands and curved highlights |
| Stardust | Capsule ends, frosted grain and a fine wake |
| Golden Energy | Short chamfers, hollow dark core, bright twin edges |
| Plasma | Tight corners, dark center, broken electric streaks |
| Crystal | Deep chamfers, triangular facets and diagonal refraction |
| Minimal | Solid ink, small corner radius, no moving finish |

`Materials.tsx` and `Keyboard.tsx` link those colors to the key bed. A
press depresses the face, with faster travel for higher velocity. Raw
contact, a held key, a wrong pitch and evaluator acceptance are distinct
states. An acceptance pulse belongs to its own sequence number; a cached
velocity does not keep a released key lit. Highlights spread a short
distance across neighboring fronts. A thin rail can match the hand, use
purple, cyan, gold or white, or blend the two hands. The pulse, hold and
local contact can change the light, not the target.

## Which notes can disintegrate

The Kotlin ingress, Touch and microphone paths feed the existing transport.
The renderer neither polls MIDI nor decides that a played pitch was
correct. It listens to ordered `PracticeDecision` batches. The transport's
256-entry replay ring supports multiple observers; each surface tracks its
own cursor. `decisionWindow` takes only `accepted` groups. An incomplete
chord, timeout, failed hold, wrong note, miss or demo cannot start a success
burst. A required hold shows contact first; only a successful proof can
detach the tile. The final visual tail does not delay saving or releasing
the input route.

`projectImpacts` projects the accepted note IDs, hands, velocity and
duration into the same visible contours used for the falling notes. A
late strict proof can use the contour as it reached the rail. Consumed
tails are hidden rather than painted a second time. A chord shares an
onset and wave but has an emitter per visible pitch. Resize, pause, seek
and teardown discard stale surfaces. Later attacks never wait for an
earlier effect to finish.

`Impacts.tsx` prepares a bounded plan on acceptance or settings changes.
`effects/erosion.ts` defines the irregular sweep across the body and the
birth time of each edge or interior sample. `effects/maskShader.ts` removes
the corresponding material with SkSL. If compilation or binding fails,
`effects/draw.ts` logs a warning and uses clipped erosion strips, not an
unrelated spray. Rounded and chamfered bounds constrain both the mask and
launch points.

Particles carry birth, lifetime, position, velocity, acceleration, phase,
spin, size, opacity, color band and trail duration. A tail samples the same
path at an earlier age rather than storing one point per rendered frame.
Stardust uses fine grains, Golden Shatter uses tumbling chips and rays,
Crystal uses translucent shards, Plasma uses bright filaments and Ember
uses sparks and smoke. Local haze and a short wave connect attacks without
a full-screen flash.

Fluid uses an approximation, **not a fluid solver**. `effects/particles.ts`
integrates a two-scale shared velocity field and a decaying local vortex at
emission. At draw time it interpolates the saved offsets at the particle's
age. Mist follows a small subset of those trajectories. This preserves
relative movement through dropped frames without a full-screen simulation,
texture download or unbounded history.

## Customize without changing the lesson

Open **Practice controls > Visualizer**. Start with a preset, then use
**Advanced > Notes** for material, ink, gradient, texture, outline, glow
and hand colors; **Particles** for impact family, density, speed, lifetime,
fluid intensity, dissolve and trail; **Scene** for background, rail,
perspective, key light, animation intensity and quality. A preset establishes
a starting combination, not a permanent binding. `selectedEffect` honors
the override through the last accepted note.

The preview plays an isolated silent three-note sample on a separate
transport. It has no device, audio playback or session-save port. Cancel
discards the draft; Apply persists preferences locally. The strict schema
in `src/contracts/visualizer.ts` supplies missing fields for older saves,
keeps legacy `mint` choices, and derives an old trail's lifetime until an
independent value is saved. Accessibility overrides keep the underlying
choice. See [quality and timing](KEYFLOW_ANIMATION_PERFORMANCE.md),
[Android journeys](ANDROID_FLOWS.md) and the
[capture review](KEYFLOW_UI_REDESIGN_REPORT.md).
