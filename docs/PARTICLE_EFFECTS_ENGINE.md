# Concert impact renderer

`src\visuals\Impacts.tsx` draws one animated Skia `Picture` in the existing sRGB
runway canvas, **outside** the moving note group. It consumes `scene.bursts`
and `scene.sceneMs`. It does not subscribe to input, decide correctness, play
audio, advance a lesson, run a timer or start another frame callback.

## Handoff at acceptance

`scene.ts` projects a proven strike onto the same key center, width, corner
shape and visible duration as the moving tile. Its `x,y` are the top left
in runway coordinates. `Tiles` removes the consumed live note, including its
label. A late proof therefore dissolves the accepted surface, not whatever
note happens to be at the rail now. The scene owns the recent window (24
groups, 128 tiles), pause/reset handling and the separate consumed-note set.
The native cue can advance before Skia reconciles the runway. `Impacts`
hands the accepted batch to the visual clock from a passive effect inside
the Skia tree, after its child picture registers its derived values.
This is a scene handoff, not a measured display presentation. The
[bounded opening sweep](ANIMATION_SYSTEM.md#one-instrument-clock) prevents
a slow frame from spending the whole effect while the music keeps moving.

The first derived value builds an emission plan only when that window, the
mode or the controls change. It captures no timeline, input map or React
callback. The second evaluates the plan at the shared scene time and records
one picture via `createPicture`. Empty and expired windows reuse a blank
picture. Each frame is a direct evaluation from the burst's visual start;
neither a dropped frame nor a held note accumulates integration error.

## The moving front

`effects\erosion.ts` and `effects\maskShader.ts` use the same tile-local field.
Its vertical coordinate is zero at the bottom and one at the top. Two seeded
lattice octaves perturb each point's **removal time**, with an envelope that
vanishes at both ends. Golden and Crystal use planar triangles; the other
modes smooth the lattice, stretching it vertically for Fluid and Ember.
The small-integer hash fits in single precision. The noise stays fixed as
time advances, so islands can detach but removed pixels never grow back.

On the normal path `Skia.RuntimeEffect.Make` compiles on mount and validates
the 16-float binding. Each dissolving tile draws a rounded or chamfered
surface with that shader, its selected tint, a struck-material finish, a bright
edge and premultiplied coverage. This is not a capture of the screen. There
is no full-screen fragment search through particles or framebuffer readback.

The sampler mixes a low-discrepancy interior distribution with explicit
bottom, side and top samples, inset around the actual corner shape. Each
particle launches when the shader reaches **that point**, not from the
center of an unrelated key. Sample identity depends on tile seed and local
index, not on the available quota. Under contention the renderer retains
prefixes of those trajectories rather than rerolling them.

## Motion and limits

- **Stardust**: fine cyan-to-white points, occasional cross flares, trailing
  grains and a narrow rising plume.
- **Golden**: spinning triangular chips, much faster nearly vertical rays,
  and one expanding horizontal shockwave spanning the accepted chord.
- **Crystal**: nearest-cell fracture seams in the remaining glass, translucent
  tumbling kite facets with bright cuts and a gravity-driven return.
- **Plasma**: fast curling filaments with a broad glow, a narrow core and
  a short, keyboard-wide flash along the rail.
- **Fluid**: stretched melting channels, a two-scale flow field with
  decaying local vortices, mist, tapered ribbons and elliptical ripples.
  The renderer samples a short path calculated at emission, not a solver
  advanced once per display frame.
- **Ember**: hot sparks with strong drag, turbulent buoyant lift and slower
  drifting smoke lobes.

`effects\particles.ts` caps the **whole plan** at 128 / 384 / 768 samples
for low / medium / high. Density and intensity reduce the cap; more expensive
shards and curves use smaller shares. Quotas are divided across lanes, with
remainder slots going to recent groups. Velocity affects count, launch speed,
brightness and chord reach. Very small surfaces cannot consume a whole budget.
Zero density retains the mask without spray. Zero intensity stops the
decorative clock and prevents any new bursts. Dissolve duration
controls removal and birth times. Speed controls launch velocity. Trail
controls how far back to sample the path. Lifetime independently caps
travel at 200–1200 ms after birth. A legacy preference without a lifetime
derives it from Trail. Glow scales rim and halo passes.

`effects\draw.ts` clips to the runway, culls distant heads and collects visible
geometry in four brightness bands. It submits nonempty `drawPoints` batches
and combined `PathBuilder` contours rather than one React node, paint or timer
per particle. Low quality omits enlarged point halos. Mist is local to at most
3 / 5 / 8 lanes; waves are limited to 2 / 4 / 4 recent groups. A multi-key
impact shares one connected wave rather than firing a wave per note. Frame-local
paints, masks, paths and builders are released after recording. No history of
frame pictures, textures or offscreen bitmap layers is kept by the effect.

## Fallback and verification

An unsupported, null or throwing shader compiler/binding emits
`[KeyFlow/Impacts] SkSL unavailable; using clipped erosion strips.` The
fallback samples the same removal field on at most 14 × 36 cells per tile,
coalesces surviving row runs into body and rim paths, and clips them to the
same surface. Crystal adds clipped branch cuts. The same particles still
launch. The fallback is coarser and can cost more UI time. It does not pretend
to replace a missing native Skia or Worklets installation.

Run the focused host checks with:

```powershell
.\node_modules\.bin\tsx.cmd --test .\src\visuals\effects\particles.test.ts .\src\visuals\effects\maskShader.test.ts
```

The tests compare the installed Skia CanvasKit software raster, strip coverage
and CPU crossing times, and exercise bounds, overlap, typed controls and
motion. This does **not** verify Android driver compilation or frame pacing.
For Android, check logs for the fallback marker and Worklets/JSI errors. Inspect
partial erosion on short sharps and long notes, chord alignment, retained
paths across rapid retriggers, and blanking on pause, reset or resize.
Profile cold shader startup separately from sustained chords. Watch UI time
for plan generation, point marshalling and path recording; GPU overdraw for
dense halos and Crystal's fixed neighborhood; and native/JS memory after
many active/idle transitions. Compare equivalent Learn and Concert workloads,
and keep capture overhead separate from unrecorded frame timing.
