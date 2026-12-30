# Nocturne: motion and performance

The target is continuous, synchronized travel at 60 Hz on capable Android
hardware. KeyFlow uses the display callback, so a faster panel can provide
more samples of the same trajectory. Neither a requested refresh rate nor
passing the lesson proves a delivered frame rate.

## What runs when

The [instrument](KEYFLOW_VISUALIZER_ENGINE.md) uses an elapsed-time
projection rather than starting one animation per note. Delayed frames
sample the latest valid beat. The renderer must stop at the next musical
boundary, not predict the outcome of an input. The React player updates
its instructions, progress, notation window and controls at musical or
input changes. The fractional transform is a UI-thread shared value.

Movement and live impacts have priority over scenery. With a stationary
gate and no active bursts, the scene accumulates elapsed time and skips
ambient submissions until at least 1/15 second has elapsed. This limits
idle dust work, not falling speed. App backgrounding, pausing or finishing
without a visible tail deactivates the callback.

| Limit | Low graphics | Medium graphics | High graphics |
| --- | ---: | ---: | ---: |
| Cast shadow reach below a sharp | 60% | Full | Full |
| Key surface | Bevel and wall | Add room reflection | Add front glint |
| Shared impact sample budget | 128 | 384 | 768 |
| Maximum field points before wrapping | 72 | 280 | 420 |
| Fluid integration steps per emitted sample | 4 | 7 | 10 |
| Haze emitters per picture | 3 | 5 | 8 |
| Wave groups per picture | 2 | 4 | 4 |

These are ceilings, not promised counts or performance. Up to 24 groups
and 128 projected note surfaces share the emission budget. Older chords
drop as units. Intensity, density, velocity, lane width and effect family
further limit samples. The field scales by area and environment. Two
copies of each moving strip wrap at the edge; Low uses one still strip.
Note wakes use at most 12 texture points per visible body. Particle slots
are prepared when the look changes and partitioned on changes to the
bounded contact window, not on every frame. A long note reuses the same
slots. Its shader covers only the narrow edge and soft rim; Low uses
at most 14 strips per lane. Reusable point buffers and path builders batch
the spray behind the notes. A second picture draws only the narrow edge.

The key templates are recorded once per layout and finish, not per
stroke. The sharp's shadow joins two side gradients and a front gradient
with radial corners. They use one falloff rather than stacked outlines.
Full reach is the lesser of 70% of the lip height and 43% of the key
width after spacing. Reanimated moves each active lever and contracts
the shadow without moving the pitch map. A single key or an idle sky
does not schedule a chord-light sweep.
The camera is a pair of fixed matrices, not per-frame JS projection.
Local radial fields replace full-screen blur and bloom passes. Animated
Fluid shading is confined to the note bodies at Medium and High. Its
flow trajectories are integrated when the look changes, not on a hit.

**Choose Low graphics for a slower device.** It keeps Concert's chosen
palette, static scenery and smaller impacts but removes moving finishes
and extra light passes. Medium is the default. High increases the ceilings
and allows halos on upcoming notes. Minimal Black skips the sky entirely.
The separate **Low effects** accessibility preference keeps time-based
travel with Learn ink and no ambient field. High contrast also takes
priority over decoration. Reduced motion, including the Android system
setting, deliberately uses static beat cues; it does not change grading.

## How to reproduce and interpret the measurements

The [verification workflow](../.github/workflows/keyflow.yml) uses the
disposable `KeyFlow_Test` AOSP x86_64 guest with KVM, two virtual cores,
3,072 MB RAM, SwiftShader and no audio. The landscape study uses a
1,280 by 800 display at 160 dpi. It is **not** a tablet GPU benchmark.
The ARM64 job builds and runs host checks, not an ARM64 device test.
Use the [Android flow contract](ANDROID_FLOWS.md) for the startup, offline,
foreground, package and capture guards.

- **Release presentation.** In a separate pass without screencaps, find
  the app's exact composed `SurfaceView` via SurfaceFlinger `--list` and
  `--hwclayers`. Match the unscaled source crop to the measured runway,
  not the rotated/scaled display frame or keyboard. Clear its latency
  history, bracket the workload on guest uptime and recheck layer identity.
  Use only distinct, increasing **actual-present** timestamps (middle
  column of `--latency`) inside the window. Never substitute a desired
  vsync, ready time, parent activity or HWUI sample. Require at least three
  fences. A finite ring can cover only the tail. A null runway and a
  reason mean presentation was not measurable.
- **HWUI.** Reset the app's `gfxinfo` and take its process summary once.
  `framestats` rows with zero flags and a valid `IntendedVsync` to
  `FrameCompleted` duration provide a separate distribution; repeated
  timestamp pairs count once. These are app-window completion times,
  not Skia presentation intervals. A reported GPU percentile describes
  this guest's HWUI path, not an isolated shader or hardware GPU.
  For both series the sampler reports nearest-rank quantiles, mean,
  population variance, standard deviation and maximum in milliseconds
  (variance in squared milliseconds).
- **CPU and memory.** Read the same app process's user and system ticks
  over guest uptime using `CLK_TCK`. Percent is relative to one vCPU,
  not the entire VM. Compare total proportional set size (PSS) in KiB
  immediately before and after each workload. This includes warm-up and
  allocation effects; a short increase is not a leak diagnosis.
- **MIDI.** A debug travel study sends C4 and C-sharp 4 holds separately
  through Fake MIDI. It samples the exposed front wall below the resting
  key cap, not the target indicator. The separate harmony study sends a
  partial chord, a complete triad, a sustained C4 and a 100-event burst.
  Compare every status, channel, pitch and velocity in order before
  truncating the event log.
  Count duplicate IDs and unreleased keys. Receipt age is input timestamp
  to the JS observer, not USB, BLE, acoustic or screen latency. Debug
  profiling includes the driver's receipt checks; it is not comparable
  to unrecorded Release touch.
- **Visible response.** `debug.json` brackets native attack time using
  guest clock queries on either side of each capture. Strict acceptance
  includes the musical hold. Measure key-face change (front wall for
  `17-ivory` and `18-ebony`) and off-body plume
  separately, reporting a range from the previous capture start to the
  first changed capture end, including clock uncertainty. Release touch
  is measured from the ADB command bracket, not a native event. Zero as
  a lower bound means the sampler cannot resolve the onset. Missing
  brackets are not zero latency.

`recordings/*.apng` and `frames/<clip>/*.png` are time-ordered samples.
They can reveal a reversal, missing contact, an incorrect burst or an
unwanted grid, but are sparse and perturb rendering. **Do not calculate
display FPS from a screen recording.** See the [capture review](KEYFLOW_UI_REDESIGN_REPORT.md)
for how to find the originals and reproduce the interactions.
