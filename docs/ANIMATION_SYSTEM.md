# KeyFlow motion system

Motion gives context to an action or a musical event. It never starts playback,
grades a note, changes the target or delays input. See the [design system](KEYFLOW_NEW_DESIGN_SYSTEM.md)
for the pitch map, accessibility cues and layout rules.

## Studio and accessible playback

`DesignProvider` combines the saved motion setting with the Android preference.
Reanimated supplies the initial reduced-motion value; `AccessibilityInfo` handles
changes while the app is open. Use the resolved `useTheme().motion`, not the saved
setting alone.

- **Full:** use `motionTokens` from `src/design/theme.tsx`. Press and tab feedback
  use 140 ms; reveals and beat cues 240 ms; larger transitions 420 ms; progress
  rings and result reveals 700 ms. Press release uses the shared spring. These
  durations are not a metronome.
- **Low effects:** avoid decorative animation but keep continuous, display-clock
  note travel. **Reduced motion:** step by whole beat during travel and land on the
  exact target at a wait gate. Keys, note names and hold/error cues still work.
  Both policies, and Contrast, take priority over Concert without rewriting the
  saved preset.
- `LoadingSkeleton` repeats only during full motion, while foregrounded and with
  Android window focus. Blur or app suspension resets it to a steady label and
  shapes. On unmount it cancels the animation and removes its listeners. It does
  not require a navigation provider.

## One instrument clock

`PracticeStage` supplies the same projected `playhead` to the score, tiles and
background. `usePlayhead` owns the Reanimated frame callback. `projectFrame`
advances only from the current transport sample, using elapsed time rather than
mixing timestamp origins. Projection continues through delayed JS samples
but stops at the next musical boundary. A revision resets the anchor.

`ConcertScene.sceneMs` follows active transport time, excluding pauses.
It samples the same frame as the runway. A running Wait
gate can let dust drift and a previous impact finish without advancing the score.
With no motion, new strike or live burst, decorative updates are limited
to 15 Hz. Accumulated elapsed time carries into the next update. The
limit does not delay a new strike or throttle the input clock.
The live picture reads accepted lanes directly from the transport
subscription. `positionMs` advances in the original tempo map at the
selected playback rate; this same position translates notes through the
fixed strike clip and drives the contact band. A delayed frame skips directly to the current
position. Release times use the actual crossing, not a later draw
timestamp. `sceneMs` lets the last sparks disperse at a stopped gate.
Pause freezes the position and the remaining tails. Demo levers read
`positionMs` and the selected source IDs. In practice, physical edges use
`sceneMs` so a student can still press and lift at a stopped gate.
Only a moving playhead supplies the short light accent on the quarter-note grid;
an integer waiting beat cannot leave a pulse running. The scene supplies an
already velocity- and chord-weighted `impact` from accepted decisions, plus
`hold` from held pitches. Do not infer success from a key press or a tile reaching
the rail. Idle, paused and backgrounded stages stop the clock; a final visual
tail is controlled by the player. Consumers must not register their own timers
or frame callbacks.

## Concert environments

`ConcertBackground` is the first drawing inside the existing sRGB tile Canvas.
Its opaque base, bounded radial pools and point layers stay below notes,
labels and impacts. Learn uses a quieter indigo field. Neither view has
pitch rails or a beat grid. Only scenery uses a scaled artboard.
Its drift is independent of the [two fixed perspective planes](KEYFLOW_VISUALIZER_ENGINE.md#two-planes-one-contact-edge)
that join the notes and keyboard. Camera presets change the approach,
never the pitch at the rail or the finger's hit region.

| Background | Visual and motion policy |
| --- | --- |
| Cosmic Nebula | Blue and violet pools with distant stars and slow glints. |
| Ember Studio | Midnight field, warm side haze and two rising layers of copper sparks. |
| Aurora | Cyan and violet ribbons drift against a quieter star field. |
| Golden Cosmos | Fine gold dust, warm light pools and angled rays at the edges. |
| Fluid Dream | Blue currents and elliptical ripples widen with musical energy. |
| Neon Studio | Soft angled reflections, without a skyline or street lines. |
| Minimal Black | Near-black field, no background animation. |

**Animation intensity** controls drift speed and musical response. At zero the
chosen artwork stays still. **Low quality** is distinct from Low effects: it
retains Concert, with a static, simplified background. Neither static path
reads the clock. Disabling Perspective removes differential dust motion,
scenery scaling and roll convergence, not the dimensional keyboard.
Keyboard lighting is separate.

In live environments one `useDerivedValue` feeds Skia `select` bindings for
opacity and whole-layer transforms. Capture only scalar settings and shared
values, not the scene's maps or sets. Generate deterministic point batches
when size or quality changes; use a second strip for wrapping instead of
updating individual particles. Density is area-limited, with the brightest
points kept off the centre. There is no second surface, full-screen blur,
shader compilation or per-frame React render for the background.

## Checking changes

Run `tsx --test src/visuals/atmosphere.test.ts src/visuals/visuals.test.ts` and
the Jest suites `atmosphere.ui.test.tsx`, `practice.ui.test.tsx` and
`design.ui.test.tsx`. Check portrait and the full 61-key landscape separately:
compare the same passage at rest, during a hold, at chord acceptance, after a
wrong note, on pause/resume and with motion overrides. Host tests verify the
clock inputs and drawing commands; only Android captures and frame profiling
can validate native compositing, glyph contrast and frame cost.
