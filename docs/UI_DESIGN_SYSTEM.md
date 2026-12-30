# KeyFlow · Android design system

This is the earlier Studio specification. For the current palette,
typography, controls and practice field use [Nocturne](KEYFLOW_NEW_DESIGN_SYSTEM.md)
and the [piano renderer](KEYFLOW_VISUALIZER_ENGINE.md).

Follow the [product journeys](PRD.md),
[delivery boundaries](DEVELOPMENT_PLAN.md) and [shared models](ARCHITECTURE.md).
This is a teacher beside a real 61-key piano. At a glance the student should
know **what to play, when to play it and what to try next**. The first useful
action is a playable phrase, not a tour. Work offline; never fill gaps in
the student's data with sample results.

## Visual language — the strike rail

Use one recognizable detail: a fine horizontal line of light where a note meets
a key. On Home it underlines the next phrase; on the path it joins the current
lesson to the next; in practice it is the actual timing reference. Keep the
rest quiet. The original SVG mark is three cut-away ivory key fronts on a
40-unit square, the middle recessed beneath a descending teal bar. Keep its
silhouette clear at 24 dp. Use `lucide-react-native` directly for screen icons.

| `theme.colors` | Value | Use |
| --- | --- | --- |
| `bg` / `backdrop` | `#070B15` / `#0D1422` | Midnight field and navigation |
| `surface` / `raised` / `elevated` | `#152239` / `#1B2C45` / `#23334C` | Group, control and selected surface |
| `text` / `secondary` / `muted` | `#F5F7FC` / `#A5B2C9` / `#99A9C2` | Headings, body, supporting text |
| `divider` / `outline` | `#29374B` / `#778BA9` | Decorative seams only / interactive boundary |
| `teal` | `#58E6C1` | Primary action, focus, Learn right hand |
| `violet` / `violetText` | `#9587FF` / `#B9AFFF` | Learn left hand, secondary highlight / text on dark |
| `amber` / `coral` | `#FFC879` / `#FF858B` | Waiting or uncertain / error or mismatch |

- **Contrast.** On opaque `elevated`, muted text is 5.34:1, `violetText`
  6.45:1 and outline 3.67:1. Use `bg` ink on solid accents, never white on teal.
  Target 4.5:1 for text and 3:1 for meaningful graphics and focus. Keep text
  off glows; pair every state color with a symbol, shape or word. In Contrast
  mode use `secondary` for muted copy and boundaries, 2 dp focus outlines and
  opaque surfaces with no wash.
- **Light and depth.** One faint teal-to-transparent wash behind the focal
  surface, not every card. A 1 dp top glint, darker lower lip and short shadow
  distinguish raised controls. Reserve richer depth for the instrument. No
  glass behind notation, endless gradients, confetti or decorative counters.
- **Type.** Android system sans; size/line height in sp: hero 38/44,
  display 28/34, title 20/26, heading 17/23, body 16/24, label 15/21,
  caption 13/19, meta 12/16. Use tabular figures for tempo, time and measures. Sentence
  case, short coaching verbs, explicit note names with octave. Respect font
  scale; wrap before truncating an action or number.
- **Layout.** Spacing 4, 8, 12, 16, 20, 24, 32 dp; radii 12 controls,
  16 panels, 22 hero/sheets. Page gutters 16 dp below 360 dp, 20 dp
  from 360 dp and 24 dp from 600 dp.
  Limit reading columns to 680 dp; at 840 dp split list/detail when useful.
  Use one prominent action per section. Controls at least 48 × 48 dp, 8 dp
  apart; primary action 52 dp tall minimum. Account for cutouts, navigation
  gestures and the software keyboard once. Never put a button under a sheet.
- **Navigation.** Labeled Home, Learn, Library, Progress, Settings destinations;
  retain each stack and scroll position. Use a rail on wide layouts. Practice
  and review own the screen. Android Back closes the top layer first, pauses
  playing before leaving, and protects unsaved edits. Return focus to the
  invoking control. Errors appear by the affected item with a recovery action.

## Screen contracts

| Surface | Composition and actions | Recovery and truth |
| --- | --- | --- |
| Splash | Static mark centered on midnight, then the same mark in the app while local state opens. Go straight to setup or Home. | No timer, sign-in or network gate. On failure explain what could not open and offer Retry without erasing data. |
| Onboarding and assessment | One question per step: experience, goals, daily target and pace, input. Offer an optional short guided note and rhythm check with a visible target and replay. End with a recommended starting lesson and **Play first phrase**. | Back and Skip available. Request permission only on testing the chosen input. Avoid polyphonic checks for microphone. A skipped or inconclusive check is not a low score. |
| Home | First viewport: device status, **Continue** with lesson, last measure and phrase progress, daily minutes against goal and streak in days. Then Quick practice, Import, recent pieces, skill summaries and one recommendation with a reason. Device status opens input setup. | New student sees **Start first lesson**; no pretend streak or empty charts. Resume a saved position paused, not mid-play. Missing device offers reconnect or explicit Touch. |
| Learn / path | The skill tree branches by world prerequisite. Levels, linked skills, named playing challenges and bosses open their lessons. Quick studies keeps the original placement path. | Show unlock requirements, status and completion in text. Unlock from saved assessments, never from opening a lesson or watching a Demo. |
| Library | Search local titles and composers, filter by source, difficulty, hand and Favorites; show applied chips and Clear. Rows show source, title, playable range or review status, last position and a separate favorite toggle. Keep Import in reach. | Separate empty library, no matches and unfinished imports. Never route an invalid score to Play. |
| Song details | Title, author if known, source, favorite, short real score preview, measure count, tempo, range and available hands. Resume or start, select tracks, measures and practice mode. Put deletion of imported material behind confirmation. | Flag pitches outside the instrument and unknown hand assignments before starting. Never silently shift octaves or invent metadata. |
| Import center | Choose owned MIDI, MusicXML, PDF or a supported recording. Explain each format's limits before the system picker. Show file name, actual step, cancel/retry, validation findings and destination. | No fake progress percentages. Unsupported or empty input stays an error. Keep the original intact; never replace failed imports with a demo. |
| PDF recognition and review | Preview pages locally. Send only selected pages to a named user-controlled recognizer after explicit consent. Compare original and interpreted score side by side on wide screens or with a linked page/measure toggle on phones. | Keep originals accessible. List unresolved passages, distinguish unknown confidence from a reported warning, let students inspect, hear, correct and undo notes/timing/hand, then explicitly confirm and save. A successful job is not an accuracy rating. Retry or cancel without losing review work. |
| Progress | Show actual practice minutes, attempts, weekly goal, XP, achievements and trends with labeled dates. Separate pitch, timing, hand and chord evidence. Tap a weak passage to see why and **Practice these measures**. | Give charts a text summary. Show “Not measured” instead of zero for unavailable data; distinguish Wait practice from timed attempts. Streak days require a correct note. |
| Input settings | Separate USB MIDI, Bluetooth MIDI, microphone and Touch. Show actual permission, discovery, opening, connected, unavailable, denied and lost states. Test strip shows note names, press/release, simultaneous notes and pedal where supported. | Show microphone as single-note only with an active listening indicator and Stop. On device loss pause, clear live keys and offer Retry or Change input. Touch is never a connected keyboard. |
| Settings | Group practice defaults, sound, input, contrast, motion, haptics, backup/restore, local data and optional progress sync. Show real sync state and last success when available. | Explain offline behavior and destructive effects. Sync, recognition and listening are independent choices; nothing starts because another was enabled. |

## Practice — one timeline, four views

Keep the bottom edge for fingers. The safe-area header contains Back,
piece, presentation switch and, when space permits, input state. A reachable
control row **above the playing field**, never over the keys, keeps
Play/Pause, Restart and Practice controls visible.
Show mode, tempo and loop bounds; expose Wait for Me / Continuous Play / Demo, speed,
metronome, hands, strict holds, loop start/end, labels and keyboard zoom in
the paused controls. Keep live zoom and pan in the cue row. Reserve space
above the roll for both edge arrows even when no arrow is showing. A
changing cue must not cover notes or move the field. Provide labeled step
buttons as well as any scrub gesture.
The feedback line names the next target or remaining chord members. Pause,
seek, loop and resume apply to every view together. Demo is listening only;
do not grade it. At completion show the observed result and a concrete choice
between repeating a difficult measure and continuing.

**Learn** and **Concert** are presentations, independent of lesson mode
and view. Use the live toolbar switch without resizing the field. Learn
has plain mint and violet tiles, text cues and a restrained strike. Concert
starts with Stardust over Ember Studio. The Visualizer tab pauses practice
and offers a silent sample, nine looks and advanced controls. Material,
light and background can change, but the pitch centers and label rule
below cannot. See [rendering](VISUALIZER_RENDERING_ARCHITECTURE.md) and
[motion overrides](ANIMATION_SYSTEM.md).

| View | Field above the keyboard |
| --- | --- |
| Tiles | Descending duration bars on an unruled field and a 2 dp stationary strike line directly against the keys. |
| Score | Readable staff and moving cursor. Keys still show expected, active and incorrect input. |
| Both | Score above tiles above keys. On short landscape screens place score alongside the complete tiles-and-keys column; never narrow just one of tiles or keys. |
| Keyboard | Taller playable keys, textual next chord, beat and hold cue. No empty tile runway. |

- **Fit.** Measure actual safe content, not device pixels. Medium keys use 34% of
  the field (96–200 dp, up to 256 on tall tablets, capped at 48% in tight spaces) and enlarge in Keyboard
  view. Both splits horizontally from 480 dp width under 360 dp field height.
  Below 420 dp height combine header and transport into one row. Move
  secondary actions into Practice controls. At large font scales or in split
  screen use a scrollable paused sheet rather than shrinking controls. No tab
  bar, auto-hiding Pause or gesture-only exit.
- **Time.** A bar's leading edge reaches the rail at `startBeat`. Its trailing
  edge follows at `startBeat + durationBeats`; distance above the rail is
  remaining original score milliseconds times a common scale. Clip below the rail,
  retain active keys and count down to `boundaryBeat`, not beat zero. Tempo
  changes affect the shared playhead, not note lengths independently. In Wait,
  pin the target and score cursor until the engine accepts it. A wrong note
  never moves them. In Continuous, show an early/late/missed cue without
  stopping time.
- **Score.** Lay out actual measures and onset groups, align chord members,
  show clefs, accidentals, rests, ledger lines, durations and ties where known.
  Highlight current heads and a vertical cursor through the group; advance the
  reading window by phrase with upcoming context, not a jump on every note.
  Keep unlike simultaneous pitches legible. If only timed pitches are available,
  label a simplified transcription; don't imply exact source engraving. Review
  selection uses stable note IDs and recorded page regions, never an index
  or guessed PDF coordinates.

### One geometry for drawing, falling notes and fingers

1. Full Keyboard is **A0–C8 inclusive (MIDI 21–108)** with middle C = 60.
   That is 52 white and 36 black keys, not 88 equal lanes. For a visible range
   bounded by white keys, enumerate C D E F G A B by octave. Divide measured
   field width by visible white count. White key `i` starts at `i × whiteWidth`;
   its center is half a white width farther. Center each black key on its
   neighboring white boundary, 0.60 white widths wide and 0.62 key heights
   deep. None between E/F or B/C. Keep fractional coordinates until paint.
2. Build one layout from range and field bounds. Share its pitch centers and
   rectangles across the Skia keys, strike markers, labels, tile lanes and
   local-coordinate hit test. Draw whites first, blacks above; test blacks
   first, then whites, with left/top inclusive and right/bottom exclusive.
   Reject points outside the field. Bevels and pressed travel never move a hit box.
   Center each tile on its own key and inset 3% of that key's width on
   each side. Where simultaneous neighboring bars intersect, leave a small
   gap following the raised key's outline. Keep individual same-pitch
   voices in slots inside the shared lane.
3. **Auto Fit** (default) uses the [selected hand and phrase](ADAPTIVE_KEYBOARD_VIEWPORT.md).
   Prefer larger readable keys over unused octaves. For wide pieces show
   upcoming and held pitches at the relevant edge. Only reframe for a
   useful improvement; protect held notes and never fold octaves. Pin the
   current inverse while fingers are down. Resize/rotation releases fingers.
4. Use real multi-pointer down, move, end and cancel events. Track pointer ID
   to pitch and count owners per pitch. First contact sends on, final release
   sends off. Sliding releases the old pitch before acquiring the new one;
   leaving the keys releases it. Cancel, interruption, pause, view teardown or
   input change releases all **touch-owned** notes. No parent scroll capture.
5. On the keyboard label octave Cs by default, all notes only where they fit, and offer Off.
   When narrow, keep C4 marked and put full target names in the feedback line.
   A dense piano cannot provide 48 dp per pitch: offer a magnified range and
   a TalkBack alternative of named 48 dp pitch controls with press/release
   semantics. Never overlap adjacent key hit areas to fake larger targets.

### Feedback layers

Ivory keys shade from `#F4F6FB` to `#C9D3E5`, black from `#303A4D` to
`#0D1220`. A lit top edge and recessed front lip give depth. Use dark ink
and a dark boundary on ivory; soft white on graphite. Keep these cues additive:

| Layer | Visible cue |
| --- | --- |
| Hand and pitch | Plain tile edges: violet for left, teal for right. Use note hand, then single-hand track, else neutral. Keep L/R in the target cue. Show the pitch and octave (e.g. C#4) directly on every current and upcoming tile, including chord members, independently of keyboard labels. Stack the octave where needed; fit short notes without extending their duration. |
| Expected | Open bracket at the key tip; waiting adds an amber underline and “Play …”. |
| Active | An inset face and an open contact ring in Learn and Concert. Never cover the lit key with a solid disc. The ring indicates contact, not correctness. Show separate pedal sustain only if reported by the input owner. |
| Matched / partial | Check on matched members, open brackets on missing ones and “2 of 3 · add G4”. For strict holds keep “Hold” visible until the engine accepts; never infer completion from bar length. |
| Wrong / missed | Coral cross on the actual key or missed target plus “Played F4 · try E4”. Keep the expected marker visible and do not reward the event. |

## Motion, accessibility and performance

- Show key contact immediately. Haptics are optional on deliberate controls,
  never on every note. System Reduce Motion overrides the app preference:
  no key travel, glows or smooth scrolling, and tiles and cursor step by beat
  during travel. Always land on the precise waiting beat. Low effects
  keeps sub-beat travel without the extra lighting and particles.
- Native text and controls carry names, roles, selection and disabled state.
  Keep focus order aligned with reading order. Give the canvas an equivalent
  current-measure, target, hold and mismatch summary. Announce meaningful
  changes, not frames. Pair audio with visible beat and input cues.
- Cache static geometry and score layout, prepare an overlapping time window,
  and interpolate only between authoritative transport updates. No per-frame
  React tree updates. Low-effects mode removes blur, shadows and particles,
  uses flat key faces and retains instant input feedback and the same hit test.
  Target 60 fps; verify latency and sustained rendering on Android hardware,
  not by screenshots or host tests.

## Integration contract

The player supplies lesson state and owns I/O. The visual stage can observe
transport decisions, but does not issue transport, storage or navigation commands.

| Export | Public props |
| --- | --- |
| `src/design`: `theme`, `DesignProvider`, `useTheme()` | Default tokens; provider takes `theme?, motion?, haptics?, children` using preference types. Hook returns resolved `colors`, `space`, `radii`, `type`, `name`, `motion` and `haptics`. Defaults: Midnight, full motion, haptics off. |
| `BrandMark` | Optional numeric `size`, default 48 dp. |
| `Screen`, `Card`, `AppText` | `children, style?`; Screen scrolls by default (`scroll={false}` for a fixed field), `edges?` controls safe areas. Card takes native view props. AppText takes literal `color?`, native text props and `variant?` from the type scale, including `mono` for diagnostics. |
| `Button`, `Chip` | `label, onPress, disabled?, style?` plus accessibility label/hint and test ID. Button adds `variant?` (primary, secondary, ghost, danger), `busy?` and optional ReactNode `icon`; Chip adds `selected?`. |
| `src/visuals`: `PracticeStage` | `song, events, snapshot, view, keyboardSize?, keyboardZoom?, onZoom?, range?, labels?, fingers?, onKey?, onOctave?, active?, feedback?, transport?, visualizer?, finishing?, embeddedPreview?`. Fills a bounded parent. View uses `Preferences['style']`. An explicit `readonly [number, number]` overrides song framing. Key labels: `off`, `octaves` (default), `all`. `onKey(midiNote, down)` emits only Touch transitions; omit for passive display. `active` adds diagnostic pitches to held keys. |
| `ScoreView` | `song, beat?, selectedNoteId?, onSelectNote?(id: string)`. Read-only when callback is absent. Select a drawn head by proximity or use the previous/next accessibility actions. Selection moves to the note's window. |

Use `Song`, the lesson's filtered `readonly LessonEvent[]` and `LessonSnapshot`
directly. Preserve stable song and event arrays during playback. Read `phase`,
`current`, `matched`, `held`, `wrong` and `holdProgress` from the snapshot.
The parent stamps Touch with the native monotonic clock. The renderer never
unlocks notes, computes grades or starts a second transport. Reanimated projects
`beat` at `tempo` only when `moving`, clamped to `boundaryBeat` even when
snapshots stall. Match `clockMs` deltas, never absolute
native and display timestamps. Reset the anchor on `revision` or a stop.

Practice and preview share a simplified SVG reading aid, not source engraving.
Use the original PDF to verify layout and uncertain notation. Staff assignment
uses standard G/F clefs when present, then staff/hand and a middle-C split.
The view draws an onset window, not an entire page of complex polyphony.

**Dependencies:** existing single-root Expo SDK 59, React 19.3, RN 0.89.1,
Skia 2.14.0, Reanimated 4.8.1, SVG 15.16.2, Expo LinearGradient and Haptics,
safe-area context, `node:test`, `tsx` and Jest Expo. Nocturne also uses
React Native Paper and embedded Manrope.

## Verification boundary

`src/visuals/visuals.test.ts` checks real geometry, contact ownership, clock
projection and score layout. `src/design/design.ui.test.tsx` and
`src/visuals/practice.ui.test.tsx` exercise controlled interactions with native
drawing isolated. These checks cannot establish Android rendering fidelity,
latency, actual touch hardware, TalkBack behavior or frame rate. Verify portrait,
short landscape, Full Keyboard, large text, reduced motion and low effects on a device.
