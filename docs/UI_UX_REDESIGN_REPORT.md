# KeyFlow Studio: visual QA

The main change is what a student sees first: the piece, its opening
phrase and the next action. In practice the keyboard and its timing rail
stay together; the toolbar and instructions have their own space. The
[original audit](UI_UX_AUDIT.md) records the problems this addresses.

## Matched Android views

The files below use `test-results/ui-redesign/<pass>/<name>.png`. Each
pass has a `manifest.json` with the hosted run, raw capture name, pixel
dimensions and SHA-256. The PNGs are full Android screen captures, not
renders of the component tests. The phone is 1080 x 2400; the landscape
tablet layout is 1280 x 800 on the same disposable `KeyFlow_Test` emulator.

| Name | Change to inspect |
| --- | --- |
| `01-home` | A single start or resume action, score-derived art, practice goal and shortcuts. |
| `02-learning-path` | The current stop stands out. Prerequisites, skills and locked states remain readable. |
| `03-song-library` | Search, quick collections and favorites sit above recognizable music rows. |
| `04-song-details` | A piece header, preview and practice action lead into hand, speed, track and range choices. |
| `05-instruments` | MIDI, microphone and Touch show separate states. Touch has playable keys, not a fictitious connection. |
| `06-practice-portrait` | A tall runway, the current target, named tiles and a keyboard fitted to the phrase. |
| `07-practice-landscape` | The 61-key C2-C7 keyboard spans the field. The toolbar stays above it. |
| `08-practice-completion` | The earned result, measured skills, missed notes, replay and passage review. |
| `09-progress` | Daily accuracy, time, week/month switch and explicit unavailable measurements. |
| `10-import-center` | Format-specific entry points with review and local versus remote processing explained. |
| `11-developer-midi` | A separate, ungraded debug lab with pinned velocity and grouped commands. |

Launch, setup, assessment, settings, import review and score correction
use the same [design system](UI_DESIGN_SYSTEM.md). `Phraseprint` derives
artwork from each score. `ChoiceCard`, `PieceHeading`, `SongRow`,
`InstrumentChoices`, `MusicStand`, `PositionStrip`, `LoadingSkeleton`
and `ProgressRing` share text, spacing and state treatments. Press
feedback, tab indicators, sheet transitions, loading, beat cues and the
earned score reveal use the [motion policy](ANIMATION_SYSTEM.md).

## Final comparison

Compare `before/` with `after/` under `test-results/ui-redesign/`. The
eleven new originals come from [run 51872515485](https://github.com/om306316/pianoteach/actions/runs/51872515485)
at `838ba7fdeba8dac2530b7df4b3e848c0166a60dd`. All match their Android
sources byte for byte. `after-phone.png`, `after-tablet.png` and
`after-extra.png` are contact sheets, not substitutes for the originals.

- **Learning Path:** compare `learning-path/A-learn.png` and
  `learning-path/T-learn.png` under each of `review1/`, `review2/` and
  `after/`. In both final sizes the first letter of "Locked" and the
  lower "notes · octaves" line are whole. The current step no longer
  repeats the objective from the header.
- **Practice:** `after/alignment.json` records 42 tile-to-key measurements
  in 15 captures, including both hands and D#4. The largest absolute
  offset was 0.5 pixel. The actual ungraded previews are
  `S-phone-triads.png`, `S-tablet-triads.png`, `S-phone-hands.png` and
  `S-tablet-hands.png` in `test-results/ci/51872515485/keyflow-x86_64/screenshots/`.
  The D# and octave stack on the narrow tile; the cue gives the full
  chord. Neither hand has a side notch.

Both simulator routes, the four practice layouts, offline resume and
printed-score correction passed. The [Concert report](UI_REDESIGN_REPORT.md)
separates the recorded impacts from the earlier failed captures and
documents the substantial emulator stutter. These captures do not
establish physical-device performance.

## What the first review caught

- [Before](https://github.com/om306316/pianoteach/actions/runs/51826456358)
  (`dff42fa`, directory `before`) established all eleven views without
  changing the original client.
- [First pass](https://github.com/om306316/pianoteach/actions/runs/51832811691)
  (`242f838`, `review1`) showed clipped text at the curved corners of
  unpadded path rows. The Library shortcuts also overflowed and some
  song/track metadata repeated. The path fix limits rounding to the padded
  highlighted row; it does not disable shared ripple clipping. Collections
  now wrap and the piece header avoids duplicated metadata.
- [Second pass](https://github.com/om306316/pianoteach/actions/runs/51842249176)
  (`499fb54`, `review2`) verified the path fix. Compare
  `review1/learning-path/A-learn.png` and `T-learn.png` with the same
  files in `review2/learning-path/` at full size. Both the initial
  “Locked” and the lower skill line are intact. Sharp-key labels now
  stack where necessary, short scores have more space and unmeasured
  days differ from measured zero.
- The dark mark on each falling note was a hand marker, not a musical
  rest. It was removed on both hands. Mint/violet and the L/R cue retain
  that information. The tile carries its pitch and octave, including
  accidentals and future chord members, even if keyboard labels are off.
  Horizontal body samples above and below the lettering were measured
  against the actual key faces, not the label ink. In `review2/alignment.json`
  the largest center difference across 26 samples in 11 images was
  0.5 physical pixel. This is a sample of the validation phrase, not a
  tolerance applied to every possible imported score.

The second pass passed 285 host and 28 emulator checks, including the
Android MIDI routes, practice, persistence, tablet layout and offline
release journeys. That checkpoint predates Concert. An emulator screenshot
cannot establish physical touch latency, smooth animation or TalkBack
usability. Very short notes and narrow ranges can still require small
lettering; the full cue and octave window remain available.
