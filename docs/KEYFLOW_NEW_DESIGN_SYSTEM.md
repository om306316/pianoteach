# KeyFlow / Nocturne

**Music first, tools second.** Use the shape of the phrase to give a piece
its own identity. Use violet to tell the student where to go next. Reserve
the brightest point in practice for the place where a note meets a key.
The older [Studio specification](UI_DESIGN_SYSTEM.md) records the previous
look. Its functional, accessibility and keyboard geometry requirements remain.

## Audit and direction

I compared the real Android portrait screens, landscape player, score and
MIDI lab in [the Studio gallery](https://github.com/om306316/pianoteach/actions/runs/51872515485).
The original full-size lab is `test-results/ci/51872515485/delivery/ui-redesign/after/11-developer-midi.png`.
There was no separately attached mobile dashboard or KeyFlow screenshot
in this session. The mobile composition reference is the written brief,
not a claim to have inspected an unavailable attachment.

| Problem observed | Design decision |
| --- | --- |
| Mint means play, selection, progress, decoration, and the right hand. | Separate brand, feedback, and musical ink. Choose the instrument palette independently of navigation. |
| Home, covers and path repeat the same mint tiles against slate rectangles. | A score-derived night illustration for the main piece, different cover palettes, compact open lists, one main action. |
| Controls compete with the music. The lab permanently takes 400 px of a 1,280 px screen, with raw phase text above the piano. | Keep routes and safe areas. Make status brief, the inspector retractable and packet details opt-in. Leave the whole keyboard reachable. |
| A static key bed, flat rectangles and identical ambient flecks don't read as a single instrument. | Give each material a silhouette and surface. Carry the hand and impact ink through the wake, local rail, key and surrounding atmosphere. |
| The roll could reverse when a recording outlived its geometry origin. Guest HWUI showed substantial jank even without recording. | Keep the stable recorded origin; measure forward body travel and unrecorded frame intervals separately. Effects may simplify, never change a lesson deadline. |

### What informed the instrument

I read the [Liquid overview](https://www.piano-vfx.com/) and
[manual](https://www.piano-vfx.com/manual_pvfxl/) and inspected the
official product stills, including the editor, live keyboard, angled camera,
tile controls, saber, flow-map arrows and fluid-fog panels. The dark space
between pitches, bright narrow contact, reflected pools on key fronts,
separate fog and fine grain, and a shared curl across adjacent notes are
more useful here than a desktop video editor. The manual distinguishes
per-track color, free/field motion, note events, hit flares and global
light. KeyFlow uses hand colors and *evaluated* events instead. The
[angled view](https://www.piano-vfx.com/manual_pvfxl/img/m-3d-mode.jpg)
and [lighting example](https://www.piano-vfx.com/manual_pvfxl/img/m-lights.jpg)
informed the convergence of the roll and the falloff across adjacent
keys. A player's hands need a stable landing point, not a freely orbiting
camera. We also inspected frames from **Northern Lights** and **Space
Dust** in the [Basic effects gallery](https://www.piano-vfx.com/manual/effects.php).
These are motion references, not footage of Liquid. The
[channel](https://www.youtube.com/@PianoVFX_App) did not provide playable
evidence here. No product media, presets, code or shaders were imported.

## Composition

- Use a near-black ink field and a soft indigo horizon. Reserve the large
  color wash for the featured phrase, not each row. Album art is decorative;
  practice and score use the actual pitch and duration, never the illustration.
- Primary actions use one luminous violet-to-periwinkle surface, secondary
  controls use quiet tonal fills, and low-priority actions remain text.
  Preserve explicit labels, a visible focus state and at least 48 dp targets.
  Only destructive actions use the error color as a fill.
- On phones, keep the named destinations in a floating dock inside the safe
  area. On tablets, use a compact rail and split reading columns. Keep the
  practice toolbar above the full-width field and the sheet out of the key bed.
- Keep the existing high-contrast and motion policies. Do not hide meaning in
  color, a decorative label, vibration, a gesture or an animation. Allow text
  scaling and wrapping. Display the octave on the tile even if key labels are off.

## Components in the Android build

The palette is in `src/design/theme.tsx`. The app shell is `#080A14`,
reading surfaces `#15192C`, raised controls `#1D2340`, selection `#372E65`,
brand ink `#B39AFF`. Over the brightest ordinary surface `#292F4F`, primary
ink has 5.57:1 contrast, supporting text 7.17:1 and muted text 5.81:1.
Outline ink is for boundaries, not body text. The darkest primary gradient
stop gives dark action text 7.97:1. Semantic confirmation is `#52DEAE`,
repair prompts `#FF899B`, the waiting target `#FFC879`. A check, selection
bar, written instruction or numerical value also communicates each state.

`AppText` uses Manrope (400, 600, 700, 800), embedded with Expo Font, not
fetched at launch. Android assets include `licenses/Manrope-OFL.txt` from
the locked font package. The player uses a compact bold system face for
Skia pitch labels; monospace is reserved for machine data. Display type
is 30/37, titles 21/28, body 16/25 and action labels 15/21, before scaling.
Use 4–8 dp within related labels, 16 within a group, 24 between sections.
Primary buttons are at least 52 dp high; icon, tab and chip targets never
shrink below 48 dp. Press feedback combines a ripple with a short scale
and spring release. Focus is outlined, not dependent on motion.

`DesignProvider` supplies React Native Paper's Material 3 `ThemeProvider`
with the same Manrope family, color roles, contrast choice and motion
scale. Paper's `IconButton` is the 48 dp tonal action used for navigation,
practice shortcuts, steppers and developer tools. Its icon render functions
use Lucide, not a downloaded font. The outlined `TextInput` serves Library
search, score editing and recognition configuration; `Switch` serves setup,
accessibility, strict-hold and Concert controls. The whole labelled row
is one TalkBack target. These are real stateful controls, not screenshots.
No second navigation or theming stack, remote assets or native UI bridge
is needed. KeyFlow retains its primary gradient, large wrapping filter chips
and Skia drawing surface where their layout and timing differ from stock MD3.

`Phraseprint` reads the opening pitches, hands and note lengths. Covers
use a deterministic dusk palette and keyboard silhouette; the wide version
traces that phrase against a layered sky. Neither drawing is a substitute
for the actual score. The path connects completed steps to one current
lesson; the Library keeps filter state and a virtualized list; Progress
distinguishes an unmeasured day from zero. The floating dock becomes a rail
using the available width after insets. A full-screen player owns its own
transport row and instructions; choices open over it, not in the key bed.

### A clear field above the keys

Learn, Concert, the silent preview and the developer instrument share the
same unruled runway. There are no key dividers above the keys, horizontal
beat or measure rules, full-height target fills or perspective grids.
The measure stays in the transport and notation. The next pitch has a
label, local outline and short marker where the tile meets its key.

Learn uses a restrained indigo sky; Concert can change the light, depth
and particle palette independently of the notes. Even Neon Studio uses
diffuse, angled reflections rather than windows or a skyline. Fine, dim
points drift in two layers, with the brightest points kept away from the
middle. Low graphics quality freezes the background. Minimal Black,
Reduced motion, Low effects and High contrast have no ambient particles.

### The piano is the foreground

The cabinet has dark tapered cheeks, an inset red felt edge, a rounded
front apron and a thin reflected highlight. The ivory should read as warm
white, not the application's surface color. Its rounded top, polished edge
and vertical wall must remain distinguishable even when a neighbor lights
up. Sharps sit above the naturals: narrower crowns, steeper front walls,
deep sides and a soft cast shadow. Keep light localized. A square patch
behind a note or a rectangular block at the end of a shadow breaks the
illusion of depth.

Reserve the ring for key contact, the short bracket for the target and
the check or cross for the result. A wrong key still moves. A released
key rises even if the pedal keeps the note sounding. A delayed grade
can light the corresponding key but never plays the key again. Pitch
labels and target spacing must survive a camera or lighting change.

| Concert composition | Roll and foreground | Atmosphere |
| --- | --- | --- |
| Classic Studio | Shallow approach, plain ink, no spray | Quiet black field with cool trim |
| Cinematic Concert | Strongest convergence, faceted Crystal | Teal and violet side light |
| Cosmic | Receding Plasma, fine Stardust | Violet nebula and distant glints |
| Golden Performance | Gold edges, chips and long rays | Warm gold dust and key reflections |
| Aurora Dream | Translucent bands and rising flecks | Cyan and violet ribbons |
| Minimal | Straight approach, plain ink, no impact | Black field, subdued trim, no reactive key lights |

These are starting points, not six separate instruments. **Scene >
Lighting** also offers Aurora, Golden Studio, Cosmic Purple, Crystal
Blue, Ember and Minimal independently. The hand colors remain legible
regardless of the room light. Preserve the selected quality across
changes of composition.
