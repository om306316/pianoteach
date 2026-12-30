# KeyFlow Studio: interface audit and design agreement

Baseline: `d4ca29e` (application code `7a71599`). This is a redesign of
the existing Android client, not a second application. The product, Android,
component, motion, practice and visual QA reviews covered all Expo Router
routes and the shared student, import, practice and developer components.
We inspected the [running phone and tablet UI](https://github.com/om306316/pianoteach/actions/runs/51816514500)
before changing the client. That run did **not** contain an unfiltered
Library, Learning Path, Instruments or Import Center comparison set. A
reviewed file is not the Import Center. Capture these states explicitly.

## What needs to change

| Area | Observed | Direction |
| --- | --- | --- |
| Entry and setup | The native mark is followed by an almost empty loading page. Question choices are dressed like settings. | Keep the immediate redirect when storage opens. Animate the mark and phrase motif only while waiting. Give the current question, choices and one next step priority. |
| Home | The hero, quick practice and recommendation can name the same lesson three times. Heavy outlines and equal-sized buttons compete with Continue. The tablet repeats the brand mark. | One illustrated checkpoint or recommendation with section, time at tempo when known and a single primary action. Pair today's goal and streak with a small set of shortcuts; show other music only when useful. |
| Learn | All 25 lessons have nearly the same weight. A centered narrow list wastes the tablet. | Keep the connected path, real unlock rules and quick start. Emphasize the current stop, show skills and level and distinguish completed and locked lessons without relying on color. |
| Library and details | Text-only rows, filters buried behind a second action and no shared identity for a piece. Starting is below the fold on the phone. | Recognizable score-derived artwork, real suggestions, quick collections, saved-state metadata and a prominent practice action. Keep the preview, part/track, tempo and measure validation, source warnings and demo. |
| Instruments | Input is a row of configuration chips. Device names, permissions, event age, held notes and calibration compete. Touch pads do not read as an instrument. | Choose how to play first. Show the selected route and its actual availability; separate connecting, permission, listening and a received note. Display recent signal levels, not an invented audio wave. Keep a non-grading test and calibration. |
| Practice | Good geometry but all approaching notes have similar brightness. The target and strike can be hard to find across 61 keys. Transport, bar, cue and range occupy multiple heavy rows. A released wrong note can disappear before the eye registers it. | Compact, reachable transport and beat strip, dominant uninterrupted runway, precise active-note treatment, partial chord and sustain marks. Reserve perspective for background depth. Preserve the score, split and keys-only views. |
| Completion and Progress | A small block of numbers and similarly weighted actions put a timing-only retry ahead of playing again. A long list obscures the trend. No monthly view. | Reveal the earned result, separate note and timing evidence and prioritize real passages. Guide the next action. Offer weekly and monthly practice/accuracy with a real empty state and meaningful comparisons. |
| Import and review | The same framed button appears for every format. Busy UI provides little context. Errors and the source comparison are important and already functional. | Format-specific entry and real stage/status, local versus remote disclosure, page comparison, uncertainty, correction, confirmation and preview. Never infer a recognition percentage or claim the paired XML route is OMR. |
| Settings and developer lab | Repeated cards; a lab full of equally sized commands and permanently open diagnostics. | Group preferences by intent. Visually separate the lab from learning, retain every packet test, pinned velocity and the ungraded evaluator. Separate grouped commands and collapsible timestamped history. |

## Principal design and engineering agreement

Adopt the product designer's **Phraseprint** direction. A small original
vector composition uses a score's opening contour, duration and hands as
its identity, with restrained ribbons, note bars and piano cutouts. Use it
across covers, launch, onboarding and Home. It is artwork, not notation or a
second MIDI-to-key map. No network assets or new font/graphics dependencies.

- Keep `src/design`, `src/screens/ui.tsx` and `pieces.tsx` as the shared
  component boundary. Consolidate the one-off goal circle, repeated heading,
  selection and action treatments. Distinguish flush content, tonal groups,
  raised controls and the hero. Use one strong mint action per task.
- Midnight canvas `#080D18`, underlay `#0D1422`, surfaces `#141E30`,
  `#1B2940`, `#22324A`. Mint `#58E6C1` for selection and success, violet
  `#9587FF` for the alternate hand/music, blue `#79A9FF` for information,
  amber `#FFC879` for targets and coral `#FF858B` for errors or stopping.
  Primary ink `#F4F6FC`, secondary `#A4B0C5`. The proposed muted `#728099`
  gives only 3.24:1 on the elevated surface; do not use it for reading.
  Keep the contrast preference and semantic roles, not screen-specific palettes.
- The checkout uses platform text, not a bundled handwritten face. Standardize
  Android sans, 38/28/20/17/16/13sp display through secondary, 15sp controls,
  12sp short metadata and tabular numerals. Use an 8dp rhythm with 4dp
  optical adjustments, 20–24dp page margins where space permits, 16–20dp
  padding, 16–22dp surfaces and at least 48dp interactive targets. The
  actual keyboard uses real key geometry plus an accessible alternative.
- Retain Expo Router history, compact bottom destinations, an expanded
  navigation rail and single-owner safe insets. Reflow by usable width,
  height and font scale, never a model name or a forced orientation. Keep
  system Back, modal dismissal, IME resizing and visible focus.
- 140/240/420/700 ms feedback, transition, expression and celebration.
  Android reduced motion wins. Animate bounded opacity and transforms, not
  layout or the lesson clock. The baseline debug SwiftShader run reported
  over 85% janky HWUI frames; a still image or host benchmark is not evidence
  of smooth playback on hardware.

## Non-negotiable implementation boundaries

Keep `PracticeTransport` synchronous, with the lesson as the only owner of
onsets, movement, holds, grades and advancement. `makeTimeline`, the shared
playhead, `pianoGeometry`, `hitKey` and `TouchNotes` remain authoritative.
Presentation feedback observes evaluated events; a tap, flash or animation
callback cannot commit a result. Keep pause/save, release on blur and
resize, demo isolation, device selection, explicit permission and local-first
storage. A paired name is not an open MIDI port. An available microphone
is not a recognized pitch. A measured zero is not missing data.

Compare the same eleven real views on the disposable `KeyFlow_Test` AVD,
including the saved validation piece, ungraded lab and 1280×800 landscape
player. Retain A–F, both simulator routes, velocity bounds, release exclusion,
offline cold starts, PDF correction and host PCM-to-tile evidence. Keep
physical-device data and local-only recordings out of that workflow.

Android references: [system bars](https://developer.android.com/design/ui/mobile/guides/foundations/system-bars),
[adaptive layout](https://developer.android.com/design/ui/mobile/guides/layout-and-content/adapt-layout)
and [look and feel](https://developer.android.com/develop/ui/views/theming/look-and-feel).
