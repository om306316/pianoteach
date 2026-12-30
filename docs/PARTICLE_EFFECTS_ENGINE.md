# Concert impact renderer

`src\visuals\Impacts.tsx` draws two Skia pictures in the existing sRGB
runway canvas, **outside** the moving note group. Spray is behind the
opaque notes; only the contact edge is above them. It consumes `scene.bursts`,
`scene.positionMs` and `scene.sceneMs`. It does not subscribe to input, decide correctness, play
audio, advance a lesson, run a timer or start another frame callback.

## Handoff at acceptance

`scene.ts` projects proven strikes onto the same named notes, key centers
and widths as the roll. The projection records the geometry **at onset**,
with `y + height` exactly on the rail. The real material and label stay
in `NoteTrack`. `usePlayhead` sends new admissions directly to shared
values used by the mounted pictures, without a passive-effect handoff.
Demo admits selected score onsets directly, never through learner grades.
Full-motion Learn uses the same contact path with a quieter preset.
The recent window is bounded to 24 groups and 128 lanes. The sequence
and note ID prevent a late proof from consuming the next repeated pitch.

`prepareSpray` precomputes staggered slots for the selected look, including
any Fluid paths. The first derived value partitions that pool when the live
window changes. Both drawings read that shared plan. Empty windows reuse
a blank picture. No tile-sized burst
is constructed on the first frame of contact.

## The moving front

`contactAt` computes the fraction of **score duration** already below
the keyboard. The shader's irregular band varies by at most four layout
units, 16% of the note, the distance travelled and 40% of the remaining
height. The band starts and ends at zero. Its thin rim is always bounded
by the remaining material. The roll clip alone consumes the tile; the
shader and fallback never subtract pixels. The rail is fixed; it is the **row in the tile**
that changes as the note passes through.

`effects\erosion.ts` and `effects\maskShader.ts` sample two seeded lattice
octaves across that row. Golden and Crystal use planar triangles; the
other modes smooth the lattice, stretching it vertically for Fluid and
Ember. `Skia.RuntimeEffect.Make` compiles on mount and validates the
16-float binding. Each lane shades just the band and its soft inner rim,
not a full surface. There is no framebuffer readback.

Each slot launches at a seeded horizontal position across the tile and
exactly at the rail vertically. The slot's time offset repeats over the
configured lifetime. `particleAge` selects its most recent birth directly
from elapsed time, skipping missed frames and excluding births at or
after that lane's release. A long note can emit through many cycles
without growing a queue. A chord shares its onset and wave, not its
members' release times. A closed Wait gate freezes the material while
the light and spray can continue at the contact. Pause freezes both.

## Motion and limits

- **Stardust**: fine cyan-to-white points, occasional cross flares, trailing
  grains and a narrow rising plume.
- **Golden**: spinning triangular chips, much faster nearly vertical rays,
  and one expanding horizontal shockwave spanning the accepted chord.
- **Crystal**: nearest-cell fracture seams at the contact, translucent
  tumbling kite facets with bright cuts and a gravity-driven return.
- **Plasma**: fast curling filaments with a broad glow, a narrow core and
  a short, keyboard-wide flash along the rail.
- **Fluid**: stretched melting channels, a two-scale flow field with
  decaying local vortices, mist, tapered ribbons and elliptical ripples.
  The renderer samples a short path calculated for the preset, not a solver
  advanced once per display frame.
- **Ember**: hot sparks with strong drag, turbulent buoyant lift and slower
  drifting smoke lobes.

`effects\particles.ts` caps the **whole plan** at 128 / 384 / 768 samples
for low / medium / high. Density and intensity reduce the cap; more expensive
shards and curves use smaller shares. Quotas are divided across lanes, with
remainder slots going to recent groups. Velocity affects count, launch speed,
brightness and chord reach. Narrow lanes have a width-based sample cap.
Zero density retains the mask without spray. Zero intensity stops the
decorative clock and prevents any new bursts. **Edge shimmer period**
uses the existing `dissolveMs` preference and modulates light, never the
duration of a note. Speed controls launch velocity. Trail
controls how far back to sample the path. Lifetime independently caps
travel at 200–1200 ms after birth. A legacy preference without a lifetime
derives it from Trail. Glow scales rim and halo passes.

`effects\draw.ts` clips to the runway, culls distant heads and collects visible
geometry in four brightness bands per tint. `sprayBuffer` reuses a bounded
pool of point coordinates, color batches and path builders on the UI runtime.
It submits nonempty `drawPoints` batches
and combined `PathBuilder` contours rather than one React node, paint or timer
per particle. Low quality omits enlarged point halos. Mist is local to at most
3 / 5 / 8 lanes; waves are limited to 2 / 4 / 4 recent groups. A multi-key
impact shares one connected wave rather than firing a wave per note. Frame-local
paints, masks and detached paths are released after recording. No history of
frame pictures, textures or offscreen bitmap layers is kept by the effect.

## Fallback and verification

An unsupported, null or throwing shader compiler/binding emits
`[KeyFlow/Impacts] SkSL unavailable; using clipped erosion strips.` The
fallback samples the same edge field on at most 14 columns per lane,
independent of note length. Low quality selects it directly. The same
particles still launch. The fallback is coarser. It does not pretend
to replace a missing native Skia or Worklets installation.

Run the focused host checks with:

```powershell
.\node_modules\.bin\tsx.cmd --test .\src\visuals\effects\particles.test.ts .\src\visuals\effects\maskShader.test.ts
```

The tests compare the installed Skia CanvasKit software raster, strip coverage
and CPU edge depths, and exercise bounds, overlap, typed controls and
motion. This does **not** verify Android driver compilation or frame pacing.
For Android, check logs for the fallback marker and Worklets/JSI errors. Inspect
partial erosion on short sharps and long notes, chord alignment, retained
paths across rapid retriggers, freezing on pause and cleanup on reset or resize.
Profile cold shader startup separately from sustained chords. Watch UI time
for plan generation, point marshalling and path recording; GPU overdraw for
dense halos and Crystal's fixed neighborhood; and native/JS memory after
many active/idle transitions. Compare equivalent Learn and Concert workloads,
and keep capture overhead separate from unrecorded frame timing.
