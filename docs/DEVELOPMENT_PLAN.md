# KeyFlow delivery plan

One Android application, one `npm` lockfile and one reviewed contract layer. No
monorepo, remote build or hosted user data is needed to get to the first lesson.
The generated Android project is disposable: local Expo modules and app config
are the source of truth. Use a development build, not Expo Go.

## Work allocation

| Lane | Owns | Integration boundary |
| --- | --- | --- |
| 1 Architecture and integration | project, contracts, runtime, practice and import flows, build, status | aggregates the other lanes; only dependency writer |
| 2 Product design | design system, practice rendering, piano geometry, score view | controlled components, never advances the song |
| 3 Mobile | navigation and student screens | reads snapshots and invokes runtime actions |
| 4 Android audio | local `keyflow-audio` module | device sessions, monotonic events, capture and playback |
| 5 Music and recognition | music parsers, score transformations, opt-in OMR worker | every format produces the same validated song |
| 6 Teaching | deterministic lesson engine, original curriculum and drills | no React, I/O or wall clock |
| 7 Data | local repository and optional Supabase migrations/sync | sole owner of persistence, no practice-time network |
| 8 QA | integration tests, device checks, acceptance evidence | independent review and defect retest |

Review screen specifications, contracts and each lane's proposed dependencies
before implementation. Keep native, rendering and storage code out of the
evaluation loop. A specialist may work ahead on an independent unit once its
inputs are stable; integration proceeds in this order:

1. **0 / Inspect** - preserve existing files; check tools and SDK compatibility.
2. **1 / Foundation** - run a typed Expo app, offline launch, navigation,
   design primitives and error recovery. Attempt Android prebuild, compile and install.
3. **2 / Input** - open Android MIDI output ports for incoming events, verify
   parser and bridge, then verify a physical keyboard where available.
4. **3 / Practice** - couple the renderer to the evaluator, test a four-note
   phrase, chords, holds, wrong notes, timing, loops and pause.
5. **4 / Import** - play validated MIDI and MusicXML through the same pipeline.
6. **5 / Scores** - page selection, opt-in OMR, correction and grounded lessons.
7. **6 / Listen** - check single-note microphone input and supported recordings.
8. **7 / Teach** - progression, assessment, targeted drills and measured trends.
9. **8 / Retain** - verify migrations, recovery, account isolation and offline use.
10. **9 / Verify** - independent review, fixes, clean build attempt, handoff.

Each phase records paths, evidence, blocked checks, known defects and the next
gate in [the development log](../DEVELOPMENT_STATUS.md). Failed or unrun
device, accuracy, latency and cloud checks remain release gates; passing host
tests or exporting JavaScript cannot close them.
