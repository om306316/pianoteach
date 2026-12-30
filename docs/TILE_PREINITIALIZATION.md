# Falling tiles: keeping the whole descent visible

A note starts at a position in the music, not when React mounts a
rectangle. **A falling body and its leading light enter at the top of
the roll.** An automatic camera move must neither introduce nor remove
them partway down. Initial positions, restarts, seeks and explicit
[keyboard adjustments](ADAPTIVE_KEYBOARD_VIEWPORT.md) show the requested
score position immediately; they do not replay the descent.

## What went wrong

The shared `NoteTrack` translation was already correct. The outgoing
Skia picture sometimes **did not contain the next note**. Its contents
were chosen from a coalesced cue, rounded down to a two-beat boundary.
The old end calculation added three beats and a runway of travel. An
extra beat is not a reliable publication margin at different tempos.
The display worklet could keep scrolling while JS was late preparing
the next picture. When the note finally arrived, the correct transform
placed it partway down the roll.

Two other cases mattered:

- A count-in before a section uses the tempo **at the destination**.
  At beat 16 with a change from 30 to 240 BPM, the section starts at
  32,000 ms. Eight beats of count-in begin at 30,000 ms. Integrating
  the earlier bars instead put the old 400-unit roll's **end** at
  26,800 ms, before the actual playback position.
- In high-quality Concert the glow of a long or wide tile can reach
  the top before its body. A query using onset plus body travel alone
  does not guarantee that the first painted pixels are ready.

The later [mid-song report](#mid-song-cue-reveal) exposed a different
failure. Even an on-time Skia note could be hidden by a native arrow
badge and appear almost fully formed when that badge changed size.

Moving the badges and extending the recording were not sufficient. On
`9002749` a longer stall could still outrun that recording, **without a
camera move**. And a camera that decided where to go 1.5 seconds before
an attack could uncover a note that had already been falling for over
three seconds. The [matched replay](#the-stationary-burst-and-the-camera-turn)
separates these two failures.

## Time, shape and visibility

`makeTimeline` expands the selected voices, assigns stable unison slots
and integrates both endpoints through the original tempo map. The full
index is independent of the short list recorded by `Tiles`. On the flat
roll, with scale `p` in layout units per score millisecond:

```text
rail       = runwayHeight - 2
height     = (endMs - onsetMs) * p
leadingY   = rail + (positionMs - onsetMs) * p
trailingY  = leadingY - height
visible    = leadingY > 0 and trailingY < rail
```

`tileBounds` stores the full shape at score time zero. One Reanimated
translation adds `positionMs * p` to every body, wake and label. The
camera extends the key bed's rear X mapping up the entire roll and
leaves Y alone. The first visible edge crosses Y zero at the same time
for every preset. There is no vertical perspective correction.
The leading (lower) edge enters first; the trailing edge follows. No
visibility callback, entry fade, independent timer or per-tile frame
counter is involved.

Logical states are read from the same data. A **scheduled** note is in
the timeline. A **preinitialized** note is in the recording above the
field with its final lane, color, material, wake and length. It is
**approaching** once the leading edge crosses the top, makes **contact**
at onset, and is **consuming** until its written end. The rail clips
the original body; `contactAt` lights only the remaining material.
**Completed** bodies can leave the recording. Zero-duration MIDI events
stay point markers rather than acquiring an invented hold. A pedal
tail can extend sound without extending the bar.

Acceptance, key travel and the sound scheduler are separate. A graded
contact comes from an ordered transport decision, a Demo contact from
the scheduled voice. Neither starts descent. Particle budgets can
limit decoration but never limit the number of note bodies.

## Display-owned pages

`rollIndex` prepares the selected voices once, including the Demo
entry beat, IDs, original start and duration in milliseconds, slots,
pitch, hand and velocity. Only value data goes to the display runtime.
`Tiles` selects a page from **the same `positionMs` that translates it**.
The outgoing mounted track can therefore paint several subsequent
pages while React and the transport publisher are silent. In
`src/visuals/scene.ts`, the drawing interval is:

```text
spanMs    = 600 * clamp(round(runwayHeight / 50), 2, 8)
p         = runwayHeight / spanMs
strideMs  = min(1000, spanMs / 4)
startMs   = floor(positionMs / strideMs) * strideMs
reserveMs = spanMs / 2
endMs     = startMs + strideMs + spanMs + reserveMs
```

For a 406-unit roll this is 4,800 ms of travel, a 1,000 ms stride
and 2,400 ms of extra coverage. This overlap is **not** the deadline
for a React update. A fast frame can go straight to its destination
page. `usePlayhead` still prepares a rate-aware `projectDemo` window
for lighting and lever travel. If it expires, `demoPage` refills the
levers and pending contacts from the same index on the display thread.
The existing sequence cursor prevents replaying an impact. No drawing
callback schedules audio or opens a Wait gate.

`rollPage` binary-searches cumulative release times and stops at the
earliest possible incoming light among the remaining voices. A long
voice's glow can arrive before a shorter predecessor's. The centered
halo radius is `0.59 * height + 0.72 * width`; the overhang beyond the
body is `0.09 * height + 0.72 * width`. The index includes the duration
term and the query allows for the widest key before checking actual
slots. Allow at least three units for strokes and point markers. Retain
the trailing light and wake (up to 32 units of trail) until they, too,
clear the rail. This does not extend the note or its key press.
`tileWindow` remains a separate timeline query for playback audits.

`rollInk.ts` prepares light, material and lettering pictures. The cache
reuses measured glyphs, contours and static ink for unchanged voices
in adjacent pages, evicting IDs outside the page. Moving finishes use
the scene clock only where the page can expose them; scenery never
sets the note position. There is no voice quota. Both roll and keys use
the [planned sweep](ADAPTIVE_KEYBOARD_VIEWPORT.md#planning-a-clear-turn),
which includes all incoming and outgoing columns before playback.
Explicitly cropped pitches remain scheduled and have edge cues.

`tileLayout` also examines an adjacent sharp just beyond either edge
when sizing the label on a natural. It does not draw the extra voice.
That keeps label size stable when a pan starts. The shared [key-width
geometry](ADAPTIVE_KEYBOARD_VIEWPORT.md#one-pitch-projection) supplies
the actual width for the halo query. Neighbor separators are recorded
in score coordinates so they move with the original body.

Reduced motion retains whole-beat samples. Count-in uses the destination
tempo. Pause freezes score and scene; resume reanchors to active time. A seek
or new pass selects the destination recording and clears obsolete
contacts and attacks. A note already on screen at the initial position
or after a seek must appear at its correct phase, not fall in again.
Tempo maps and practice speed affect clock advancement, not written
length. A skipped display frame samples the new musical position
directly; it cannot restore a frame the display never presented.

## The stationary burst and the camera turn

**Physical baseline.** A later, separate ungraded pass on `9002749`
captured the approved Advanced import (private ordinal 553) at 10:02 IST
on December 28. In the silent 1472 × 752 inner-field crop, consecutive
frames 665 and 666 show a group appearing down to about y=375 on a
437-pixel roll. The held lower outline and keyboard register do not
move across the pair. G2 `n97` is consistent with the score position
inferred from G1 `n95` near 10.03 s. There was no corresponding keyboard
pan in this recording. This establishes a stationary defect, not which
thread or GPU operation was late. The retained crop and pair are
`test-results/moto-flow-9002749/early/{field.mp4,KeyFlow-665-666.png}`.
Frame numbers are zero-based; USB arrival times are not device PTS.

**Matched host replay.** Reopen the same original through the private
loader, select both hands, Concert Stardust High, Large, Auto Fit,
1385 × 711. Start one second before zero. Suppress JS publication from
2.999 s through 10.040 s (7.041 s), but continue display callbacks at
60 Hz. The old 2 s page narrowly excluded G2; withholding only the
interval after its top crossing would not reproduce this case.
Both versions used the same 1,493-voice schedule, 736 onset groups
and all 7,121 score-time samples through completion. The production
React/Skia host checked the recorded ink and live transform each sample;
it rasterized selected frames with CanvasKit, not an Android GPU.

| First body seen | `9002749`: frame, score time, Y | Display pages + planned camera |
| --- | --- | --- |
| G2 `n97`, onset 10.592 s | 663, 10.050 s, 362.344 | 409, 5.817 s, 0.163 |
| D6 `n171`, onset 16.768 s | 1078, 16.967 s, 413.320 (rail) | 780, 12.000 s, 0.794 |

G2's revised leading glow crossed on frame 392 at Y=0.008. D6's
crossed on frame 759 at Y=0.857. The old camera hid D6 until after
contact even though its voice was already scheduled. This is a separate
host reproduction, **not** an observed pan on the original tablet clip.

| Full matched replay | `9002749` | Revised |
| --- | ---: | ---: |
| Distinct voices seen | 1,320 | 1,493 |
| First present at the initial frame | 23 | 23 |
| First through the top | 1,222 | 1,470 |
| First on a delayed publication | 45 | 0 |
| First from a side | 30 | 0 |
| Mid-roll removals | 13 | 0 |
| Missing body / leading-light samples | 5,663 / 1,000 | 0 / 0 |

This score has no safe turn at this size. The revised shot stays at
46 white columns instead of 32. The trade is narrower keys, not a fade,
delayed onset or different MIDI. The direction strip did not overlap
either roll. `test-results/tile-entry/runway-review/` holds the local
silent comparison `KeyFlow-Silhouette.mp4` (890 source frames played
at half speed), `stationary.png` (662/663), `turn.png` (1077/1078)
and `receipt.json`. The three segments cover the late batch, the
high-register turn and the return. These are **host** frames.

### What an entry measurement means

In the [full geometry matrix](ADAPTIVE_KEYBOARD_VIEWPORT.md#score-time-matrix)
the entire projected lane was available at its continuous Y=0 crossing.
In the mounted replays we also compared the first observed leading
edge with the distance traveled since the preceding display callback.
For a genuine crossing that distance bounds the first observed Y.
An already visible body missing for a frame is a failure even if it
arrives at the right Y later.

| Mounted trace under `test-results/tile-entry/` | Samples | Voices seen | Max first Y, body / halo |
| --- | ---: | ---: | ---: |
| `proof-pad` Large, delayed | 7,121 | 1,493 | 1.425 / 1.438 |
| `proof-main` 1280 × 600 Auto Fit | 7,121 | 1,493 | 1.385 / 1.385 |
| `proof-portrait` 800 × 1040 Auto Fit | 7,121 | 1,493 | 2.594 / 2.722 |
| `proof-full` Large, Full Keyboard, delayed | 7,121 | 1,493 | 1.425 / 1.438 |
| `proof-balanced` 1280 × 600 Cinematic, Melody | 7,121 | 736 | 1.385 / 1.375 |
| `proof-preview` 390 × 445 embedded | 7,061 | 1,493 | 1.318 / no halo |

There were no late publications, side entries, missing body or glow
samples, premature exits or lost tails in these runs. **Two layout
units is not a universal bound on sampled frames.** At 60 Hz the tall
roll travels 2.722 units per callback; 404 first body samples exceeded
two units without a missed crossing. In the 2× moving-camera check
(`proof-turn-2`), successive callbacks gave maxima 2.701 / 2.755.
With 38 callbacks deliberately omitted, eight bodies and six glows
crossed in gaps; their first samples reached 46.611 / 22.724. None
exceeded the actual intervening score travel. Replaying a missing
display interval would put the picture behind the music.

### Drawing cost

The workstation timed production CanvasKit recording at 1385 × 711,
Large Auto Fit, High. Each row used six densest one-second pages, three
warm-ups, 12 measured page changes and 96 animated body recordings per
finish. Page time includes layout, masks, cache update and all three
pictures. The frame column measures only the animated material pass.
Counts include overscan, not just visible bodies.

| Local ordinal | Peak recorded | Page / frame p95 ms, Stardust | Fluid | Crystal |
| --- | ---: | ---: | ---: | ---: |
| 553 | 165 | 7.11 / 2.90 | 7.07 / 2.97 | 6.23 / 2.78 |
| 176 | 239 | 7.95 / 3.72 | 8.95 / 4.43 | 8.27 / 3.64 |
| 281 | 201 | 5.82 / 2.03 | 7.50 / 2.77 | 6.33 / 2.74 |
| 292 | 92 | 4.19 / 1.69 | 3.93 / 1.77 | 3.80 / 1.94 |
| 437 | 97 | 1.68 / 0.51 | 2.85 / 0.84 | 2.99 / 1.10 |
| 707 | 245 | 5.93 / 1.14 | 5.93 / 1.95 | 7.88 / 2.16 |
| 25 | 878 | 19.42 / 5.13 | 22.59 / 7.37 | 22.59 / 7.37 |

Ordinal 176 also had a 21.628 ms Fluid frame outlier. The extra
878-body workload can exceed a 60 Hz frame budget even on this host.
`test-results/tile-entry/cost/complete.json` is CPU recording evidence,
not Android scheduling, raster, commit, presentation or audio latency.

## Flat projection comparison

The owner-only `test-results/tile-entry/flat-review/` compares `9002749`
with only the projection change, **before** changing automatic framing.
Each pair uses the same imported Advanced score, position (10.050 s),
schedule and camera pose. The keyboard below the rail was pixel-identical.
The source `bent-*` and `flat-*` traces include the measured left edge,
Y and right edge at the top, middle and rail of each sampled Skia body.
Across 2,683 single-lane samples (including fractional zoom/pan poses),
both edges had zero drift, the maximum center error was below 1e-9 layout
units and the width ratio differed from 0.94 by less than 1e-9. Both
halves had the same distance per score ms. Examples for G2 `n97`:

| Field | Look | Left / right X at all three heights | Units/ms |
| --- | --- | ---: | ---: |
| 1385 × 711 Large | Cosmic, warm background | 365.223 / 403.823 | 0.086525 |
| 1280 × 600 | Cinematic Concert and Learn | 312.699 / 351.301 | 0.083333 |
| 800 × 1040 | Cinematic Concert, Cosmic and Learn | 70.573 / 109.427 | 0.163333 |
| 1280 × 288 | Embedded MIDI preview | 306.195 / 345.565 | 0.079167 |
| 800 × 288 | Embedded MIDI preview | 56.192 / 96.741 | 0.079167 |

These are host measures from the mounted production Skia tree, not
Android display samples. The old Cinematic and Cosmic depth factors
were 0.36 and 0.24; even the old Learn fallback used 0.065. All are
gone. The mounted preset check also covers **Scenery depth** enabled.
Flattening alone cannot fix a note absent from a recording or a lane
uncovered too late by the automatic camera.

## Reproduction and first-pixel inspection

The following Moonlight and badge comparisons are historical, from
before the flat roll and display-owned pages. They isolate earlier
defects; their old projected Y values are not current targets.

The workstation harness imported the bundled *Moonlight Sonata* MIDI
through the mounted file-import route, assigned both tracks, saved and
compared the SQLite original, then opened Demo in Concert. It used the
production Skia tree, materials and camera with offscreen CanvasKit CPU
rasterization. The file picker, native audio port and delivery of display
timestamps were controlled by the host. This is not Android footage or
an audio/latency measurement.

The field was 1080 × 608, with a 406-unit roll and rail at 404. Three
runs sampled from one second before score zero through four seconds
after it, inclusive, at 60 Hz. The delayed runs withheld JS updates
from score zero until 2,250 ms while display callbacks continued.
The control used the new renderer without that delay.

| G#3, source `n19`, onset 6,000 ms | Old, delayed | New, delayed | New, continuous |
| --- | ---: | ---: | ---: |
| First body frame (zero-based) | 195 | 134 | 134 |
| Score time at first body (ms) | 2,250 | 1,233.33 | 1,233.33 |
| Projected leading edge at that time | 80.493 | 0.745 | 0.745 |
| Measured lower edge | 80.5 | 1.0 | 1.0 |
| Missing body samples before arrival | 61 | 0 | 0 |

The old picture missed four successive arrivals for 61, 41, 21 and
one frame. Two other single samples at release were not late arrivals.
The new G#3 was already recorded at the start of the capture with its
leading edge at -188.08 and its glow at -173.75 before projection. Its
first halo ink was at 0.5 on frame 124, on the same instance as the
body ten frames later.

Temporary host probes recorded ID, onset, end, first observed recording
time and Y, first visible time, per-frame score position, top and
bottom, visibility, phase, instance, halo and projected pixels. They
classified initial, horizontal and vertical entries separately. The
new runs had **18 vertical entries each**; every one was prepared above
the field and matched the control's first-frame body hash. The maximum
first-edge difference from projection was 0.255 layout units. No
required body or leading halo was missing. Two halos already crossed
the crop at capture start. All 301 G#3 body samples matched the control.
These are isolated-body comparisons, not a claim that the entire
decorative background is identical.

The review file `test-results/contact/KeyFlow-tile-entry.mp4` shows
**before and after with the same delay**, not the continuous control.
The lower crop enlarges the top edge. It plays the 60 Hz samples at
half speed without interpolation or audio. Watch G#3 around frames
124–134 and the old recording's catch-up at 195. The three local
`entry-{before,after,continuous}/observations.json` traces and 903
original PNGs are separate from the encoded movie. No per-frame
logging or personal MIDI was added to the app or repository.

## Mid-song cue reveal

The second reproduction used the reported Advanced import (private
ordinal 553, verified against the original, 1,493 voices in 736 onset
groups, D1–G7, no hand labels). The mounted host replay started with
the one-second count-in and advanced through the 117.664-second Demo
without seeking. The comparison is against the source of the installed
`a7f53b4` build, **not a screen recording from that tablet**.

The test compared the actual `NoteTrack` transform, shapes, glow,
moving pitch clips and camera to every eligible source voice at each
sample. It also compared the two Skia planes **before and after**
composing the edge badges. The production transport, React stage and
Skia drawing ran on the host. The harness supplied a controlled clock,
CanvasKit rasterization, Yoga layout and host font metrics for those
badges. It did not record Android text, other app chrome, GPU pacing
or sound.

On the old landscape Auto Fit path a badge started at `rollTop + 4`.
It first covered a projected note center at frame 483 (`n109`); the
first center exposed by a badge change was `n205` at 972. At **45.000 s**
the lower badge narrowed from 151 to 116 units while the camera was
stationary. The previous frame contained the whole visible envelope
of D3 `n526` behind that badge. The note had already entered at frame
2727, 44.450 s, with its leading edge 0.786 units inside the field.
At frame 2760 the badge exposed it more than 42 units down. At
**72.300 s** the same change exposed all of one D3 and part of the next.

| Score time | Voice | Frame | Leading edge from top | Old, bright pixels retained | New, bright pixels retained |
| --- | --- | ---: | ---: | ---: | ---: |
| 44.983 s | `n526` | 2759 | 41.62 | 19/246 | 526/526 |
| 45.000 s | `n526` | 2760 | 42.91 | 240/240 | 523/523 |
| 72.283 s | `n961` | 4397 | 41.94 | 34/292 | 611/611 |
| 72.300 s | `n961` | 4398 | 43.23 | 287/287 | 598/598 |
| 72.283 s | `n965` | 4397 | 17.35 | 42/185 | 379/379 |
| 72.300 s | `n965` | 4398 | 18.63 | 205/205 | 438/438 |

Counts are from lossless images in the rounded projected body bounds:
pixels with all RGB channels above 133 after composition, out of those
bright before it. Compare each numerator with its own denominator:
the new tiles are wider. A width-only control still had 14 center
reveals at changing badges. Moving the cues, not widening the notes,
fixes the obstruction.

`PracticeStage` now reserves both directions **outside** the runway,
even when a cue is empty. Wide stages use the sides of the prompt row;
compact stages reserve a separate line. The header clips its contents.
Badge text and count changes cannot cover a note or push the playing
field down. The live camera still determines which pitches need cues.
The mounted regression in `practice.ui.test.tsx` failed with the old
overlay. It now checks the same descending D3 across the bass change,
including its identity, 16 ms displacement and accessible edge labels.
The [embedded MIDI preview](MIDI_SEARCH_TEST_RESULTS.md#selected-file-preview-and-storage-checks)
reserves the compact cue line without adding practice controls. An
empty line and a line with both directions take the same space.

### Whole-arrangement checks

These are the earlier **badge-only** comparisons, through `9002749`.
The side arrivals were real pop-ins, not valid automatic framing.
The [new replay](#the-stationary-burst-and-the-camera-turn) counts
these as failures and checks losses as well as arrivals.

The rows below compare matched baseline and corrected replays. All
used the same schedule and sample times within each pair. "Initial"
means already on screen at the start. "Side" counts first appearances
through the moving pitch boundary. Returns are separate visits by an
already seen voice, all during pans. Voices wholly outside the window
remain scheduled but are not counted as visible.

| Playing field and selection | Samples | Initial | Vertical | Side | Returns | Max first vertical Y |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1280 × 600, Auto Fit | 7,121 | 23 | 1,173 | 35 | 0 | 1.260 |
| 1280 × 600, Full Keyboard | 7,121 | 23 | 1,470 | 0 | 0 | 1.260 |
| 800 × 1040, Auto Fit | 7,121 | 19 | 775 | 231 | 9 | 2.359 |
| 800 × 1040, Auto Fit, Melody (736 voices) | 7,121 | 13 | 359 | 252 | 62 | 2.359 |
| 1280 × 600, Auto Fit, delayed | 7,111 | 23 | 1,173 | 35 | 0 | 2.287 |

Every first vertical arrival was present above the roll in an earlier
recording. There were **zero missing bodies, missing leading halos or
late vertical entries on either version**. Entry frame, identity, score
position, projected leading edge, camera pose and visible counts matched.
Wider glows can be prepared earlier: `n526` was recorded at 41.000 s
with leading Y −286.64 before projection, and the new halo reached the
top at frame 2705 instead of 2714. The body entered on the same frame.
The delayed run withheld JS pulses for 2,250 ms starting at 47.983 s
(135 samples) and skipped display frames 1650–1652 and 4140–4146.
Neither a dropped display sample nor a pan starts an animation.

The full Auto Fit comparison uses one raster per 60 Hz sample. The
other runs inspected the mounted recording and clock every sample and
rasterized selected frames only. The baseline cue changed at least one
runway pixel on 6,639 frames. It covered 3,988 note-center samples;
14 centers were uncovered by a badge change, five after complete
coverage of the visible envelope. The corrected header had no runway
intersections in any run. No change to MIDI, transport, grading or
opacity was needed. This is a reproducible host cause of the reported
appearance, not proof that all possible device stalls have been excluded.

After integrating MIDI search and its embedded player, a fresh Auto Fit
run matched all 7,121 frame records and the 1,493 voices' entry data in
the corrected film. This run rasterized **173** samples, not a second
complete movie. All 328 saved PNGs matched the earlier lossless capture
byte for byte, including both layers of the 160 samples around the two
cue changes. Separately, the Kotlin host replay of this file retained
501 CC64 messages, triggered and released all 1,493 notes and accounted
for every corresponding tile and key despite simulated display stalls.

Local, owner-only evidence under `test-results/tile-entry/`:

- `KeyFlow-entry.png` and `KeyFlow-entry-comparison.mp4` show the two
  changes above. The comparison uses 160 paired lossless samples at
  one-fifth speed, without motion interpolation or audio.
- `base-film/runway.mp4` and `corrected-film/runway.mp4` show the full
  field and edge cues at normal speed. Frame numbers are zero-based,
  including the count-in. `review.json` records the measurement method;
  the adjacent `trace.json` files retain the per-voice evidence locally.
  `combined-fit/trace.json` records the post-integration run.

## Regression coverage

- `src/visuals/scene.test.ts` passed isolated notes, rests, fast
  reattacks, simultaneous voices, long halos, a distant verse and
  skipped draws at 0.5×, 1× and 2× on three panel sizes. Duration
  checks include a tempo change inside a note, 0.5 ms and 45 seconds.
- `src/visuals/practice.ui.test.tsx` passed the delayed import, the
  30-to-240 BPM section start across pause/resume, three 64-note
  chords (192 bodies), live zoom over a held sharp, progressive
  contact, forward/backward jumps and the Reduced-motion path. The
  stalled-publisher regression keeps one mounted track from 2.999 s
  through G2's landing and release. A second check failed on the
  old camera: a leap was missing before first light. It now checks
  both sides of the halo and body crossings while JS stays silent.
- `src/visuals/viewport.test.ts` checked both hands, all MIDI pitches,
  off-screen cues, seam crossings, touch and unison slots. The
  [viewport report](ADAPTIVE_KEYBOARD_VIEWPORT.md) distinguishes
  synthetic rasters from actual imported-MIDI host replays.
- `tests/transport.test.ts` and `tests/midi/playback.test.ts` checked
  score scheduling, repeated and overlapping attacks, jumps and missed
  display frames independently of the camera.

## Physical Android evidence, 2026-12-28

### Moto Pad opening comparison

The stationary burst **did not recur in the recorded opening** after
the [in-place update](MIDI_PLAYBACK_TEST_RESULTS.md#android-acceptance).
Both passes used the same ungraded Advanced import, Concert Auto Fit
in landscape. Neither keyboard moved. The same 237 notes were due to
enter after the first playing frame within both recorded ranges:

| Observed in the two silent fields | `9002749` | `e2bd5a8` |
| --- | ---: | ---: |
| Entered at the top | 116 | 237 |
| First appeared partway down | 114 | 0 |
| No confirmed body before the clip ended | 7 | 0 |

Both had 23 bodies on the first playing frame. The wider shot included
28 more notes; the revised clip also ran slightly longer in score time
(about 24.14 s versus 23.48 s), adding five. **All 270 revised arrivals**
had visible ink in rows 0–2 of the crop on their first sample. This
does not mean the *entire* first sliver fit in three rows: three reached
row 3 and one reached row 6 as the field advanced 7.65 pixels between
frames 308 and 309. No body disappeared mid-roll in the checked samples.

- **G2 `n97`.** In the old field it was absent at frame 665 and spanned
  rows 324–376 at 666. In the revised field it entered on rows 0–2 at
  407 and was already descending at 647–648, near the old burst's score
  position. The [straight sides](ADAPTIVE_KEYBOARD_VIEWPORT.md#moto-pad-in-motion)
  stayed over the same key.
- **High chord.** D6 `n171`, B6 and D7 have a faint rim on row 0 at
  765, clearer at 766. F#6 touches a preceding F#6, so its boundary is
  not an isolated flash. All four lanes were outside the old tablet
  view. The old D6 reveal at the rail was a **host** observation.

**How the film was measured.** Frame numbers are zero-based. Frame 0
preceded Play; frame 1 started the count-in. The two fields contained
1,453 and 1,462 samples. The analysis fitted score positions to the
horizontal rims across visible pitches. In crop rows 0–435, it confirmed
each bright edge by tracking the sides of the tile, allowing for notches
beside raised keys. An entry counted as late if the previous sample
already put its leading edge more than two pixels down. The analysis
checked for continued ink when at least three rows remained and for
both sides while they were measurable. The revised clip
had 79,543 such body checks. Of the 270 arrivals, 83 touched a previous
note on the same pitch. These are score-matched observations, not
independent silhouettes or a measurement of the faintest halo.

Omitting the five target pitches from the fit or changing the brightness
thresholds by 15 in either direction changed no classifications. The
stricter cutoff moved the faint D6, B6 and D7 detection to 766. A second
scan without the score found six old bursts, at 492, 666, 788, 1019,
1179 and 1390. At 666, 20,225 bright interior pixels lacked a nearby
predecessor. The maximum in the new opening was 22.

The 1,139 separate presentation samples on the revised build had a
33.37 ms p95 interval and an 83.33 ms maximum. They are not indexed
to video frames. USB arrival, nominal movie time and estimated score
position are different clocks. This is not proof of uninterrupted
60 fps, a specific late thread, sound timing or the later cue changes.

Local evidence in `test-results/moto-flow-e2bd5a8/`: `KeyFlow-G2.png`,
`KeyFlow-high-chord.png`, `KeyFlow-opening.mp4` (silent viewing copy)
and `KeyFlow-field-review.txt`. The receipt lists input hashes, masks,
thresholds and exclusions. In the original worktree,
`python -B .\.keyflow-local\pad_roll_pixels.py --check` decoded both
original films again without cached profiles and reproduced both stills,
the receipt and the private audit byte for byte. This requires the
retained local inputs, not an attached device.

### Earlier captures

The [combined `9002749` update](MIDI_PLAYBACK_TEST_RESULTS.md#android-acceptance)
reopened the existing learner Home on the Moto Pad. The next safety
check stopped that pass before the ungraded Demo opened. There is no
device observation of either cue change from the installation pass;
the 45.000 s and 72.300 s comparisons above are host frames. The
subsequent [10:02 crop](#the-stationary-burst-and-the-camera-turn)
covered the opening only, on that same old release.

On a Moto Pad running `a7f53b4`, the [landscape still](ADAPTIVE_KEYBOARD_VIEWPORT.md#e--moto-pad-2026-12-28-stationary-landscape-check)
shows seven bodies in the initial Concert frame of a real imported MIDI.
The first E4 is already at the rail, and the uppermost A3 is clipped
by the top of the field. **Neither is a measured vertical arrival**:
the still precedes Play, so it cannot show how either tile got there.

The live control read returned no complete hierarchy after Play. The
next safety check detected an activity change and ended the [device
run](MIDI_PLAYBACK_TEST_RESULTS.md#android-acceptance). No usable
motion capture or end-of-run counters were retained. First visible
pixels, progressive contact, dropped frames and portrait behavior
remain unmeasured on this release. The comparison movie and 18 matched
entries above are from the workstation only.
