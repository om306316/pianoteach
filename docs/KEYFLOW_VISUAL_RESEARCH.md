# KeyFlow visual research

These are design observations, not claims about the implementation or
performance of another product. The references are not bundled in KeyFlow.
The brief described two screenshots; there were no separate image attachments
to sample. We inspected public examples instead.

## What was visible

| Reference | Direct evidence | Implication for a learner |
| --- | --- | --- |
| [Cosmic piano](https://www.youtube.com/watch?v=vjf8iOpEn18) | The watch page did not provide playable video here. The public [second](https://i.ytimg.com/vi/vjf8iOpEn18/hq2.jpg) and [third](https://i.ytimg.com/vi/vjf8iOpEn18/hq3.jpg) stills show thin gold rims, darker centres with small specks, varied note lengths, a bright unbroken horizontal rail and amber keys. Three simultaneous contacts retain distinct narrow columns of dust. The bright orbital backdrop competes with the right side of the keyboard. | Keep the thin gold edge and discrete pitches. Use quiet pools of light, not an image behind the note names. Spread fragments between pitches only after an entire chord is proven. |
| [Rousseau](https://www.youtube.com/watch?v=WJ3-F02-F_Y) | The watch page did not yield playable footage. [Still 1](https://i.ytimg.com/vi/WJ3-F02-F_Y/hq1.jpg) has violet/pink bars, a nearly black field and rose pools just above the keys. [Still 3](https://i.ytimg.com/vi/WJ3-F02-F_Y/hq3.jpg) shows white bars with separate bright spray plumes. Light is much stronger at contact than in the upper lanes. | Reserve peak white for a correct impact. Leave negative space between columns. Mint and cyan come from the **brief**, not a colour measurement of this video. |
| [Piano VFX Liquid](https://piano-vfx.com/) | The [fluid example](https://piano-vfx.com/assets/images/feature-1-fluid.jpg) shows hot outlines, pinpoints, curved upward wisps, a coloured rail and dark key shadows. The site describes MIDI displacement of existing fluid, layered GPU particles and fog. The [channel](https://www.youtube.com/@PianoVFX_App) exposed a title, not playback. | Differentiate slow haze from fast sparks. Use small local rising streams and a ripple instead of solving a full fluid field at tablet resolution. |
| [SeeMusic features](https://www.seemusicapp.com/features) and [particle tutorial](https://www.seemusicapp.com/single-post/how-to-make-a-piano-video-with-particles) | The linked tutorial's [comparison still](https://i.ytimg.com/vi/l8lboohrSUY/hqdefault.jpg) contrasts flat blue bars with bright contacts, rays and warm streaks. The site describes glass, crystals, labels, lights, streaklets, smoke, turbulence, friction and camera control. | Differentiate materials by silhouette, highlight, fill and motion. Use a small number of velocity-sensitive rays among fine grains. Protect the player from camera drift; perspective belongs behind the keys. |

Stills cannot verify camera movement, timing, choreography, particle
trajectories or synchronization. Those choices below are ours. No video,
music, still, logo, external shader or upstream implementation was imported.

## Source inspection and rights

- [Lumenote renderer](https://github.com/LumenoteApp/lumenote/blob/0c801f605537c6fad501d675912a25b01a756c85/src/render/Renderer.ts)
  and [shaders](https://github.com/LumenoteApp/lumenote/blob/0c801f605537c6fad501d675912a25b01a756c85/src/render/shaders.ts):
  a bounded typed spark buffer, onset reset on seeks, velocity-sensitive rail,
  material branches including flame/plasma and multilevel bloom. The
  [license](https://github.com/LumenoteApp/lumenote/blob/0c801f605537c6fad501d675912a25b01a756c85/LICENSE)
  is MIT (2026 LumenoteApp), verified against the file and GitHub metadata.
  A browser GL renderer and its GLSL passes are not drop-in Skia worklets.
  No reuse; a future port would require retaining the copyright and license.
- [Piano MIDI Visualizer](https://github.com/nickprocenko/Piano-MIDI-visualizer/tree/97ab9bc829c5c093d58641c65473fa06b1591238):
  inspected the project description, Python module boundaries and
  [fluid surface](https://github.com/nickprocenko/Piano-MIDI-visualizer/blob/97ab9bc829c5c093d58641c65473fa06b1591238/src/static/fluid.html).
  It checks WebGL2 float texture support and uses splats, curl and iterative
  pressure work. Avoid this bridge, capability dependence and memory traffic.
  No project license was verified from the tree or GitHub license endpoint.
- [MiVi](https://github.com/sunya9/mivi/tree/e44a7b9032bb4d8ebad4100a2ba95a0fbef6ed85):
  `src/lib/renderers/draw-frame.ts`, vertical piano roll, keyboard layout and
  comet renderer separate time, colour, keyboard and seeded motion. Evaluate
  fragments from age so a missed frame does not change the simulation. Its
  README links to MIT, but the inspected tree and license endpoint did not
  establish the license file. Treat as reference only.

## Android feasibility

The official [Skia site](https://shopify.github.io/react-native-skia/) moved.
[Skia animation integration](https://wcandillon.github.io/react-native-skia/docs/animations/animations/)
supports directly passing Reanimated 4 shared values to Skia 2.14. Inspect
the installed types and native recorder, not just web examples.
[SkSL](https://skia.org/docs/user/sksl/) defines a stage of a paint pipeline,
not an arbitrary framebuffer program. Bound it to an individual disappearing
tile; provide the same erosion front with clipped geometry if compilation
fails. Record batches into one picture rather than hundreds of React nodes.
Use [Reanimated](https://docs.swmansion.com/react-native-reanimated/docs/fundamentals/getting-started/)
for UI interpolation and reuse existing Android Fabric, SVG and Skia support.

Follow Android's [system bars](https://developer.android.com/design/ui/mobile/guides/foundations/system-bars)
and [adaptive layout](https://developer.android.com/design/ui/mobile/guides/layout-and-content/adapt-layout)
guidance: account for insets once, reflow by usable width then height,
and never force orientation. At every zoom the pitch centre at contact
must match its key, independent of bevel, camera transform, animation or font.

High overdraw, extra surfaces, filter passes, per-particle allocations,
React invalidations, stalls on shader compilation and stale effects after
navigation are material risks. Compare equivalent Learn and Concert
workloads, both unrecorded and with real visual evidence. A SwiftShader
guest with poor HWUI timings is neither a device GPU nor a latency meter.
