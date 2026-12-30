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
   ticks the lesson and checkpoint logic; it does not move tiles. In App
   piano Demo it reads the native played head, never dispatches score notes.
3. `src/visuals/usePlayhead.ts` registers a Reanimated display callback.
   `playhead.ts` aligns the two timestamp origins with elapsed differences,
   retaining the earliest observed alignment in the same moving revision.
   The worklet advances the sampled beat by elapsed time at the sampled
   tempo in graded play, bounded by tempo changes and Wait gates. Demo
   instead maps projected score milliseconds through all tempo segments,
   clamped at the section end. Startup buffering freezes travel. A delayed
   callback goes straight to the currently valid position. There is no
   fixed 100 ms extrapolation cutoff and no fixed distance per frame.
4. The same callback projects the roll in score milliseconds. The contact
   edge moves through the note with that position. `sceneMs` ages airborne
   particles and light: a Wait gate can stop the roll without freezing
   the scenery. Pause stops both. No decorative timer stretches the note.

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
builds a single map of pitch to key, preserving fractional centers.
[Auto Fit](ADAPTIVE_KEYBOARD_VIEWPORT.md) frames the selected notes and
hands. Focused, Balanced, Full Keyboard (A0–C8), the two-octave window
and manual navigation share its geometry. Black-key footprints occupy
60% of white key width and 62% of the untrimmed bed depth and win
overlapping hit tests. Multiple
fingers on the same pitch share one press. Cancelling touches releases
their notes.

`Tiles.tsx` requests only notes sounding in or approaching the viewport.
`makeTimeline` maps the start and end of each note through the original
tempo map. `tileBounds` multiplies the **difference in milliseconds** by
the same `pixelsPerMs` for every note, without a floor or cap. The scale
depends on layout, not BPM. For example, at 120 BPM and a 400-unit roll
the scale is 400 / 4,800: 250 ms, one beat, two beats and four beats
occupy 20.83, 41.67, 83.33 and 166.67 units anywhere on the roll. A tempo
change inside a note contributes time on both sides. Practice speed
changes travel rate, not written length. The pitch and octave remain on the actual body even
with keyboard labels off. Narrow sharp names can stack above the octave.
Hands use color plus a local cue. The only shoulder cut is for a
neighboring raised note with overlapping ink; it never encodes a hand.

Moving notes share one vertical transform from score time zero. The
display runtime uses the same position to select an overlapping
[score-time page](TILE_PREINITIALIZATION.md#display-owned-pages) of
voices and sample a [planned camera path](ADAPTIVE_KEYBOARD_VIEWPORT.md#planning-a-clear-turn).
Neither needs a new React tree for the next group to enter. `rollInk.ts`
reuses the per-voice contours, glyph metrics and static pictures across
pages. The fixed clip ends at the strike line. Acceptance lights
the existing body. Losing focus changes a cue, never
the opacity of the material. The score cursor reads the same transport's
beat projection.

### Two planes, one contact edge

`pianoCamera` projects the keyboard toward the front apron, but the
roll is flat. It extends the rear edge of the keys straight up from the
two-unit rail: `xScreen = rear + scale * xPanel`, `yScreen = yRoll`.
There is no dependence on height within the roll, look or song time.
The same mapping applies to the material, wake, label, reaction and
emitters. Neither scenery nor an approaching note moves a lane sideways.
A keyboard pan moves keys and notes together.

`Tiles` is the sole renderer of falling notes. `PracticeStage` supplies
it to Learn, Concert (all twelve presets), Demo, practice including
Academy lessons, the settings `VisualizerPreview`, the `MidiPreview`
used by import and discovery, and `MidiLab`. Home and detail artwork
are not separate falling-note renderers. Reduced motion and high
contrast use the unprojected pair. **Scenery depth** retains the saved
`perspective` preference for background parallax only.

The [lane](ADAPTIVE_KEYBOARD_VIEWPORT.md#one-pitch-projection) is
94% of the key's untrimmed width. At the rail each plane projects the
same center and width scale. A simultaneous sharp occupies the seam
between two naturals; only the intersecting portions of their shoulders
give way. The note material, local light at contact and pitch glyphs
respect that separation. Off-screen arrows have their own space in the
header so an update cannot reveal a moving bar beneath a badge.

`hitKey` inverts the bed and live pitch matrices, rejects the cabinet
and trim, then tests sharps before naturals. `labelFrame` projects a native
text label at its own depth, not at the rail. The separate Instruments input check
uses the same unprojected keyboard and `NoteButton` overlay as a pair.
Contrast, Low effects and Reduced motion retain flat, unambiguous keys
and targets. These preferences do not modify the saved Concert look.

`KeyModel.tsx` records one ivory and one ebony mold per layout, detail
level and lamp. Each instance draws a fixed socket, shaded side and
front wall, then a separately hinged crown. The front descends while
the back stays at the felt. A sharp's rounded contact shadow contracts
and the cap catches reflected light. Reanimated eases the edge down
in 34–76 ms depending on velocity, holds it and eases it back in 112 ms.
This is projected 2.5D geometry, not a keyboard image or a 3D mesh engine.
Changing the pose never moves a finger's hit boundary.

The stage subscription sends time-stamped physical edges to mounted
levers without waiting for the next React cue. Demo instead samples
written voices at the current score position. In both cases the same
display callback drives the keys and runway, including pause and resume.

Older backups default to Medium and Auto Fit. Small insets the entire
instrument and its runway together. Large grows the bed and reduces
unused neighbors. Live zoom changes only the horizontal pitch window.
Arrows report upcoming, current and held notes beyond its edges.
All views share the same sizes and inverse touch map.

Skia already provides projective transforms, retained pictures, local
shaders and direct shared values in this development build. A free
camera with arbitrary views, occlusion and true multi-bounce lighting
would need a different renderer. A Three.js or native 3D surface would
also need synchronized presentation, picking, lifecycle and fallback
paths. A fixed playing position does not justify a second graphics
stack. No hardware comparison against those alternatives is claimed.

## Light, materials and the clear field

The runway and keyboard are opaque sRGB Skia canvases. The runway paints
a continuous dark gradient, diffuse elliptical lights and two sparse point
layers. It has **no vertical pitch dividers, horizontal beat rules, target
columns, floor grid or skyline**. This is the default in Learn, Concert,
the silent preview and Fake MIDI. Measure and beat stay in the transport
and notation. The next tile has a local outline and a short landing cue.
Even simultaneous notes have independent silhouettes. The fixed keyboard
strike rail remains visible; no horizontal lines travel with a chord.

`ConcertBackground.tsx` and `atmosphere.ts` use seeded, area-scaled points
weighted away from the center. A second copy wraps the field without
respawning it. The near layer can move faster than the far one. Learn uses
a quieter indigo wash. Concert offers Cosmic Nebula, Aurora, Golden Cosmos,
Fluid Dream, Neon Studio, Ember Studio and Minimal Black. Neon uses soft
angled reflections; Minimal Black draws no points. Beat phase, impact and
hold energy vary the light without obscuring active notes.

| Material | Surface and silhouette |
| --- | --- |
| Aurora Glass | Rounded shoulders, mirrored color bands and curved highlights |
| Stardust | Capsule ends, frosted grain and a fine wake |
| Golden Energy | Short chamfers, hollow dark core, bright twin edges |
| Plasma | Tight corners, dark center, broken electric streaks |
| Crystal | Deep chamfers, triangular facets and diagonal refraction |
| Fluid | Rounded solid body, warped caustics and moving curved ribbons |
| Minimal | Solid ink, small corner radius, no moving finish |

`Materials.tsx` describes each finish, wake and set of facets. `rollInk.ts`
paints them in the same pitch colors as `Keyboard.tsx`. A
press depresses the face, with faster travel for higher velocity. Raw
contact, a held key, a wrong pitch and evaluator acceptance are distinct
states. An acceptance pulse belongs to its own sequence number; a cached
velocity does not keep a released key lit. Highlights spread a short
distance across neighboring fronts. A thin rail can match the hand, use
purple, cyan, gold or white, or blend the two hands. The pulse, hold and
local contact can change the light, not the target. `lighting.ts` supplies
the room fill, rim and gain independently of the hand tint. Medium and
High add a brief moving reflection across a successful chord.

`LessonSnapshot.pressed` contains physical contacts. `held` also includes
voices sustained by the pedal. A key lifts on physical release while a
pedal-only voice can still glow faintly. Each recorded attack has its own
ID, time, velocity and release. One hinge follows the strongest remaining
envelope, so lifting one unison does not lift another. A tap in one input
drain still has a short dip. MIDI 1.0 releases carry no attack ID; live
overlaps pair in channel-local FIFO order, as in the file reader. This
display bookkeeping never turns overlapping downs into extra grades.

## Which notes can disintegrate

The Kotlin ingress, Touch and microphone paths feed the existing transport.
The renderer neither polls MIDI nor decides that a played pitch was
correct. It listens to ordered `PracticeDecision` batches. The transport's
256-entry replay ring supports multiple observers; each surface tracks its
own cursor. `decisionWindow` distinguishes accepted groups from missed
and short notes. An incomplete chord, timeout, failed hold, wrong note,
miss or demo cannot start success effects. A required hold shows physical
contact first. The released key can return before proof; proof is not a
second physical attack. In **Hear demo**, Play schedules the selected
voices, contacts and keys without waiting for the learner. App piano
sounds those notes; Silent displays them without audio. Switching between
Learn and Concert alone never starts playback or changes practice mode.

In Wait the complete tile rests on the rail until accepted. A proven
strict hold uses a presentation-only clock limit so the tile still
crosses from its own onset after grading. The next closed gate stops all
lanes, including overlapping long notes. Continuous follows musical time:
early acceptance waits for the rail; a late proof can illuminate only
the remaining material. A spent note cannot reappear over a repeat.
Missed notes pass through in muted ink.

`projectImpacts` returns per-pitch attacks, admitted note IDs and pending
lanes, including empty collections before the first layout. The transport
listener submits accepted lanes directly to the existing picture. The
live tile is **not** exchanged for an impact image. A shared clip cuts the
moving roll at the keyboard. `contactAt` computes elapsed score time divided
by duration, clamped to 0..1. At halfway, half the tile remains. At its
end the last sliver and its emitter disappear. Each member of a chord has
its own end, even though lighting and onset are coordinated.

`Impacts.tsx` prepares reusable particle slots when the look changes.
`effects/erosion.ts` samples the row crossing the keyboard. The SkSL
shader in `effects/maskShader.ts` shades only this narrow irregular edge.
It overlays the material instead of removing a strip and trying to
replace it. Low quality uses strips; a compilation or binding failure logs a warning
and selects the same fallback. All six effects launch across the tile's
width on the rail, never from the body interior.

Particles carry birth, lifetime, position, velocity, acceleration, phase,
spin, size, opacity, color band and trail duration. A tail samples the same
path at an earlier age rather than storing one point per rendered frame.
Stardust uses fine grains, Golden Shatter uses tumbling chips and rays,
Crystal uses translucent shards, Plasma uses bright filaments and Ember
uses sparks and smoke. Local haze and a short wave connect attacks without
a full-screen flash.

**Fluid material** and **Fluid impact** are independent. The former uses
`effects/fluidShader.ts` for a small animated caustic film clipped to each
note. It warps the light, not the outline or letters. It uses two scalar
uniforms and needs a moving Material finish. The base gradient and vector
ribbons remain if compilation fails; a warning identifies the fallback.
The latter uses an approximation, **not a fluid solver**. `effects/particles.ts`
precomputes a two-scale velocity field and a decaying local vortex for
the chosen look. At draw time it interpolates the saved offsets at the particle's
age. Mist follows a small subset of those trajectories. This preserves
relative movement through dropped frames without a full-screen simulation,
texture download or unbounded history.

`remainingContactMs` keeps the original stage noninteractive until the
longest visible admitted tile has crossed and its particles and levers
have settled. Non-strict Wait detaches on the final attack: a still-held
member of that chord retires visually at its own written end. This is not
an observed note-off. The transport remembers the furthest admitted end beat
per pitch, so a pause can clear decision replay without truncating a
long note behind a shorter final tap. Seek and loop clear these ends.
When a pulse reaches a gate between display callbacks, the release time
is the musical crossing, not the first frame after the wait.
The preview uses the same rule. Zero density, Learn and disabled
impacts still let the tile finish, without a particle delay. A hidden
roll, reduced motion or a final miss with no live contact adds no delay.
Grading, saving and input detachment never wait for animation.

## Customize without changing the lesson

Open **Practice controls > Visualizer**. Start with a preset, then use
**Advanced > Notes** for material, ink, gradient, texture, outline, glow
and hand colors; **Particles** for impact family, density, speed, lifetime,
fluid intensity, edge shimmer period and trail; **Scene** for background, rail,
lighting preset, scenery depth, key light, animation intensity and quality.
The [scene compositions](KEYFLOW_NEW_DESIGN_SYSTEM.md#the-piano-is-the-foreground)
coexist with Stardust, Golden Shatter, Crystal, Plasma, Ember and Fluid Flow.
A preset establishes a starting combination, not a permanent binding.
`selectedEffect` honors the override through the last accepted note.

The preview plays an isolated silent three-note sample on a separate
transport. It has no device, audio playback or session-save port. Cancel
discards the draft; Apply persists preferences locally. The strict schema
in `src/contracts/visualizer.ts` supplies missing fields for older saves,
keeps legacy `mint` choices, and derives an old trail's lifetime until an
independent value is saved. Accessibility overrides keep the underlying
choice. See [quality and timing](KEYFLOW_ANIMATION_PERFORMANCE.md),
[Android journeys](ANDROID_FLOWS.md) and the
[capture review](KEYFLOW_UI_REDESIGN_REPORT.md).
