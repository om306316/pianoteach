# Adaptive keyboard viewport

The viewport changes **which keys are in view**, not which notes belong to
the piece. The player still sends the complete selection to the evaluator
and Demo scheduler. There is no transposition, octave folding or second
playback clock.

## Using the keyboard

Tap **Keyboard zoom** beside the target cue while playing. The controls
expand in that row, not over the notes or keys. On a small screen scroll
the row sideways. The same modes are in **Practice controls > Display**;
opening that sheet pauses as usual, but the live controls do not.

| Mode | Framing |
| --- | --- |
| Auto Fit (default) | Fit the selected passage with a little context. Follow the phrase when the turn is clear. |
| Focused | Prefer fewer, wider keys, especially for a single part. |
| Balanced | Prefer more neighboring pitches for wider jumps. |
| Full Keyboard | Show the 88 piano keys A0 through C8 (MIDI 21–108), independent of the piece. |

With falling notes, the first three modes can show **more keys** than
their preferred span. A continuous passage spanning both ends of the
piano can look the same in all three. Choose a hand or Melody to narrow
the selected music, or zoom in manually to keep a cropped view.

Swipe the cue or the roll, or use **Pan lower / higher**. **Zoom in / out**
changes the span about its center. These manual adjustments stop automatic
following. **Reset to song range** returns to Auto Fit. Re-selecting a mode
also leaves manual framing. The four modes are saved locally and in backups;
older settings default to Auto Fit. Manual offsets and the **Two octaves**
shortcut are not saved as a new default. Panning and zooming out can reach
the entire MIDI domain, C-1 through G9, even from Full Keyboard.

The arrows live **above** the playing field, never over a falling note.
Each names the lower or higher pitch, its hand when known, and **Next**,
**Now** or **Held**. On wide panels the sides of the target row are reserved
for them. A second line favors an upcoming attack; whole octaves of
distance appear when applicable. Compact layouts use a separate, fixed
single-line row. A count signals more cues. The accessibility label lists
all current edge pitches. The [MIDI import preview](MIDI_SEARCH_TEST_RESULTS.md#selected-file-preview-and-storage-checks)
uses that compact row even on a wide display, without the practice
controls. These are not octave-shift instructions. For a split chord
that cannot fit, zoom out before playing it or use a MIDI keyboard.

## Choosing a range

1. `PracticeStage` measures the playing field after insets, transport and
   cue. `stageLayout` removes the score column in a short split layout and
   any Small-size inset from **both** the roll and keyboard. A resize
   recomputes the window from the actual width. Taller tablet layouts can
   use a 256-unit Medium bed instead of stopping at 200.
2. `makeTimeline(song, events)` expands `selectedVoices` **after** track,
   section, Melody and hand selection. `analyzePitches` indexes this roll
   once per selection: low/high, semitone span, distinct pitch count,
   frequency, left/right extents, chord widths and sorted onset/release
   information by pitch and hand. Unknown hands stay unknown. The separate
   `makeScoreTimeline` estimate never supplies notes to this calculation.
3. `framingPlan` uses white-key columns, not a count of semitones. Medium
   fit adds two context columns. A practical Auto Fit budget starts at
   52 layout units per white on a panel at least 700 wide (56 for graded
   touch), or 36 on a smaller one (43 for touch). These are targets, not
   hard minima: keep at least seven columns in the normal budget and allow
   modest compression for a reachable two-hand span or chord. Focused uses
   about 68% of the budget, at least five columns. Balanced uses a wider
   budget without padding a tiny piece by many octaves.
4. If the selection fits, center it and keep it fixed. Otherwise, with
   falling notes, `planRunway` prepares a sequence of windows for the
   selection. Keyboard-only and score-only views have no falling ink
   to protect. Only those views use `frameSong`'s weighted pitch votes,
   1.5-second urgency and held-key checks.
5. `pitchCues` binary-searches the per-hand lines for sounding and
   upcoming notes, looking at least 3 seconds of score time ahead or a
   full runway, whichever is longer. A same-pitch repeat can have a
   different hand from the held voice. The arrow uses the live pose
   during a move, not just the destination.

## Planning a clear turn

At `9002749` a key could arrive 1.5 seconds before its attack, well
after its note had crossed the top of a 4.8-second roll. Panning
smoothly still uncovered the note halfway down. The new camera uses
the whole [visible lifetime](TILE_PREINITIALIZATION.md#display-owned-pages)
of each selected voice, not the next few attacks:

1. In score milliseconds, work back from each onset by a full roll and
   the leading glow of the widest possible lane. Protect the opposite
   end through the note's release, returning lever, halo, trail and
   any longer written pedal hold. Include both naturals bordering a sharp.
2. Allow a turn only after earlier holds clear, at least 1.8 seconds of
   playing time after the last turn, and with enough time to complete it
   before the next strike. Multiply turn duration and spacing by playback
   rate to compare them to score time. A future voice whose light can
   enter before the turn ends belongs to **both** windows. Propagate it
   back through every intersecting turn, even if it starts after shorter
   notes. Adjacent windows that fit together share a shot.
3. If there is no gap, widen the shot **before** the note appears. No
   incoming or outgoing column may contain a falling body or wake during
   the sweep. A shared lane can move with its own key; the motion cannot
   cut across its edges. A fixed Full Keyboard is still exactly A0–C8;
   automatic modes can also frame MIDI notes outside that instrument.
4. Record the union of the route and look up the current pose from the
   same score clock as the notes. Pausing freezes it. Seeking, restarting
   or looping picks the corresponding shot without animating from the
   old one. A changed tempo, rate, selection or layout uses the matching
   plan. No React commit at the transition is required.

A live finger or unscripted hold can override the route. If it spans a
planned turn, `releaseCamera` finds the first remaining safe interval,
including gaps **within** the final shot, instead of jumping to the
current pose. Until then the header says **Follow paused** and keeps
direction cues. Playback continues. If no safe gap remains before the
end, the protected view can last until completion; **Reset to song
range** or a manual adjustment is an explicit override.

## One pitch projection

`src/visuals/piano.ts` assigns each natural the center of its column and
each sharp the seam between its neighbors. A range ending on a sharp
includes the supporting naturals. For left column `first`, visible count
`count`, and measured width `W`, the flat coordinate is:

```text
whiteWidth = W / count
centerX    = (pitchColumn(midi) - first) * whiteWidth
keyWidth   = whiteWidth * (black ? 0.60 : 1)
tileWidth  = keyWidth * 0.94
tileLeft   = centerX - tileWidth / 2
```

The reference is the key footprint, not the moving bevel, shadow or
highlight. Sharps are 0.62 bed heights deep. Each lane has a 3% inset
on each side of its own key. The old widths were 0.52 and 0.38 **white
columns**; they are now 0.94 and 0.564. No independent tile zoom is applied.

A white key and the raised key beside it overlap in X. Two rectangular
bars at the new widths would overlap by 0.252 white columns. Where both
actually sound together, `tileShape.ts` leaves a small gutter following
the sharp's contour in the natural's shoulder. The natural's ink is
narrower **there**, not along the whole lane or in a chromatic run.
Overlapping unisons divide **one centered lane** into stable slots with
separate source IDs, durations and colors. The dividers stay in the part
of the key between the two possible sharps. An individual slot is not a
second full-width tile.

The 3D bed projects its rear edge to `rear + scale * centerX`. The flat
Skia roll uses this **same** center and `scale * tileWidth` at the top,
middle and rail. Only the bed widens toward the player.
`recordingGeometry` includes the whole swept range while `columnMatrix`
projects the same fractional left edge and span inside both planes. The
cabinet, rail and time axis do not scale with the pitch window. Full
motion uses 420 ms, Low uses 240 ms, and Reduced and resize changes are
immediate. `pitchClips` opens a sharp from zero at a seam, including its
tile, label, shadows and reaction footprint. Only an explicit adjustment
can bring an already descending lane in from the side.

`labelFrame` projects text at its own depth. `hitKey` inverts the bed and
current column transform, rejects trim and gives raised keys priority.
The first finger pins the inverse until the last finger lifts. A queued
move cannot retarget a stationary finger. A real layout change still
releases touch ownership. TalkBack keeps named targets and releases
reachable. Concert's touch lock remains independent of zoom.

Key travel and contact admission retain all pitches upstream of the
window. Only the visible parts of those effects are projected. Moving
the viewport cannot reset a held envelope, re-grade an attack or restart
the [clock-driven tile descent](TILE_PREINITIALIZATION.md).

## Score-time matrix

The local matrix (`test-results/tile-entry/matrix/current.json`) reopened
735 hash-checked originals, matched all 802,173 voice IDs, then used
each field, zoom mode and playback rate below: **26,460 configurations**.
For every ink interval it checked both endpoints and every intersecting
turn boundary. Each window edge moves monotonically within a turn, so
those endpoints bound lane clearance. The checks included zero-length
markers, overlapping slots, leading light, trailing wakes and the
pedal/lever interval. Equivalent recordings shared one page calculation:
913,406 distinct pages, 3,648,672 counting repeats.

Across 5,039 turns there were **zero** side arrivals, mid-roll removals,
late first lights, clipped lanes, missing pages or turns over held notes.
All 28,878,084 in-range voice/configuration pairs had visible keys at
contact. Full Keyboard excluded the same 16 out-of-range voices in nine
field/rate combinations (144 pairs), not 144 different notes. The left
and right edges at the top, midpoint and rail had zero X drift and the
vertical scale was constant. For unsplit lanes the largest center error
was below 0.000001 layout units and the width ratio was 0.94 within
0.000001. Unison slots were checked against their parent lane instead.

Projected natural-key widths are in layout units at the rail, weighted
by in-range voice at onset. The first numeric column is the median at
the preferred span before safety widening; the next three are actual
medians. The final column gives the number of turns at the same speeds.

| Field and mode | Preferred | 0.5× | 1× | 2× | Turns, 0.5× / 1× / 2× |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1385 × 711 Large, Auto Fit | 42.39 | 34.58 | 34.58 | 33.69 | 227 / 148 / 79 |
| Large, Focused | 73.00 | 33.69 | 33.69 | 33.69 | 182 / 148 / 79 |
| Large, Balanced | 33.69 | 33.69 | 33.69 | 33.69 | 91 / 64 / 44 |
| Large, Full Keyboard | 25.27 | 25.27 | 25.27 | 25.27 | 0 / 0 / 0 |
| 1280 × 600 Medium, Auto Fit | 41.07 | 32.42 | 31.59 | 31.59 | 241 / 155 / 81 |
| Medium landscape, Focused | 77.00 | 31.59 | 31.59 | 31.59 | 183 / 143 / 82 |
| Medium landscape, Balanced | 34.22 | 32.42 | 32.42 | 31.59 | 130 / 89 / 52 |
| Medium landscape, Full Keyboard | 23.69 | 23.69 | 23.69 | 23.69 | 0 / 0 / 0 |
| 800 × 1040 Medium, Auto Fit | 41.33 | 19.58 | 19.58 | 19.08 | 589 / 328 / 152 |
| Medium portrait, Focused | 74.40 | 19.58 | 19.58 | 19.08 | 425 / 228 / 130 |
| Medium portrait, Balanced | 33.82 | 19.58 | 19.58 | 19.08 | 542 / 297 / 130 |
| Medium portrait, Full Keyboard | 14.31 | 14.31 | 14.31 | 14.31 | 0 / 0 / 0 |

At 1×, Auto Fit widened at least once for 468, 535 and 692 of the
735 arrangements respectively. For one wide-ranging import it needed 46
white columns throughout instead of 32, 30 and 18. Resulting widths:
28.57, 26.78 and 16.17. This is a real cost for touch playing,
especially on the portrait panel.

These are **geometry and record-membership** proofs, not 26,460 films.
Mounted host runs separately followed a test score through one turn each
in portrait Focused at 0.5× and Large Auto Fit at 1×, the latter during
a 7.041-second publication stall. A second score at 2× crossed four turns
in 70 moving frames (1,188 moving-body samples) with 38 skipped
callbacks. None lost or introduced a lane during motion. See the
[delivered-frame limits](TILE_PREINITIALIZATION.md#what-an-entry-measurement-means).
Mounted input tests cover touch and pedal across the last turn, live
arrows, pause/resume, safe rejoin, manual reset and seeking back.

## Earlier workstation results

The table compares the pre-change `c982550` fit with the earlier `9002749` Auto Fit,
Medium, non-touch, falling notes. Inputs are synthetic ascending phrases
with the indicated endpoints. Dimensions are measured **playing fields**,
not device resolutions. Widths are layout units before perspective,
rounded to two decimals. Counts are **white columns**, not total keys.

| Phrase | Field | Columns, old → new | White spacing, old → new | Natural tile, old → new | Sharp tile, old → new |
| --- | --- | --- | --- | --- | --- |
| C4–G5 | 1280 × 600 | 36 → 14 | 35.56 → 91.43 | 18.49 → 85.94 | 13.51 → 51.57 |
| C4–G5 | 800 × 1040 | 36 → 14 | 22.22 → 57.14 | 11.56 → 53.71 | 8.44 → 32.23 |
| C4–G5 | 360 × 600 | 15 → 10 | 24.00 → 36.00 | 12.48 → 33.84 | 9.12 → 20.30 |
| C2–C7 | 1280 × 600 | 36 → 24 | 35.56 → 53.33 | 18.49 → 50.13 | 13.51 → 30.08 |
| C2–C7 | 800 × 1040 | 36 → 15 | 22.22 → 53.33 | 11.56 → 50.13 | 8.44 → 30.08 |
| C2–C7 | 360 × 600 | 36 → 10 | 10.00 → 36.00 | 5.20 → 33.84 | 3.80 → 20.30 |

At the projected rail of the 1280-wide narrow example, white spacing
increased from 34.22 to 88.00 and the natural tile from 17.80 to 82.72.
That earlier camera cropped the wider piece. The current one can show
both extremes when the passage has no safe turn.

- **A–D, F and G:** `viewport.test.ts`, `scene.test.ts` and
  `practice.ui.test.tsx` exercise narrow and wide selections, independent
  hands, leaps, alternating extremes, sharp boundaries, pedal holds,
  unisons and dense chords. The projection sweep covered all 128 pitches
  at 375, 800 and 1280 widths, with 21 poses per transition. It compared
  key and lane centers at the rail, label-depth touch inversion and gaps.
  Mounted checks interrupted a zoom over a held sharp, kept one score
  start and one matching touch release, and checked the same roll clock
  and contact progress. Controls, student and repository tests cover
  mode changes, reset, an unfinished graded chord, reopen and old backups.
- **Real MIDI, host replay:** 735 local imports, 802,173 selected voices
  per field, 808,329 shared score samples. At 1280 × 600, 766,639 attacks
  had keys in view and 35,534 had edge cues. At 800 × 1040 the counts
  were 615,788 and 186,385. Each of 800,455 eligible attacks per field
  was also checked 500 ms ahead for a visible key or a matching upcoming
  pitch and hand. No automatic move started over a visible held key.
  All scheduled pitches, onsets and key releases matched the source
  voices. This tests the transport and geometry, not 735 audio renders.
- **Width replay:** Of those visible attacks, 733,747 landscape and
  587,346 portrait voices had a single lane. Each lane was centered
  at the rail and used 94% of its key width within 0.000001 layout
  units and ratio tolerance. The other 32,892 and 28,442 voices kept
  separate slots inside their key's lane. Sampled windows across all
  four modes retained the same event IDs after calculating shoulder
  cuts. All 2,430,640 nonzero-height label samples had positive space
  inside their own voice. These are geometry checks, not pixel scans;
  the local trace is `test-results/tile-width/private-roll.json`.
- **Original adaptive raster inspection (`a7f53b4`):** host CanvasKit rendered the production keys,
  tiles and effects with a synthetic chord; the harness approximated
  native label layout. At both ends of a pan the stationary vs. animated
  maximum RGB channel difference was 6/255 or less. For a 0.0001-column
  first step, neither outer 100-pixel band had a change above 30/255 in
  the descending or held chord. This is an edge check, not a claim of
  whole-frame pixel identity. Local evidence: `test-results/adaptive-viewport/`
  (`panel-widths.json`, `seams.json`, `skia-*.png` and aggregate replay).

### Width comparison with the camera held constant

The following measurements isolate the width change from `a7f53b4`.
These are projected coordinates in the original **2× host rasters**,
before any shoulder cut. Each row is the same pitch, score position
(240 ms), playing field and camera on each side. The midpoint is halfway
from Auto Fit to Full Keyboard. The chord includes C4, C#4 and D4.

| Field and pose | Pitch | Key center X | Tile center X | Key width | Tile width, before → after |
| --- | --- | ---: | ---: | ---: | ---: |
| 1280 × 600 Auto Fit | C4 | 312.00 | 312.00 | 176.00 | 91.52 → 165.44 |
| 1280 × 600 Auto Fit | C#4 | 400.00 | 400.00 | 105.60 | 66.88 → 99.26 |
| 800 × 1040 Auto Fit | C4 | 215.43 | 215.43 | 106.29 | 55.27 → 99.91 |
| 800 × 1040 Auto Fit | C#4 | 268.57 | 268.57 | 63.77 | 40.39 → 59.95 |
| 1280 × 600 midpoint | C4 | 981.33 | 981.33 | 74.67 | 38.83 → 70.19 |
| 1280 × 600 midpoint | C#4 | 1018.67 | 1018.67 | 44.80 | 28.37 → 42.11 |

CanvasKit rendered 54 production Skia frames, including 22 matched
before/after pairs. Source IDs, Y and full heights matched in all pairs.
Across 431 natural and 348 sharp single-lane samples, maximum projected
center error was below 0.000001 px and maximum ratio error below
0.000001 from 0.94. The other 85 samples were unison slots. The set
includes Learn, Concert, dense adjacent pitches, sequential semitones,
both field shapes, all four zoom modes and fractional poses.

Separately, 40 pixel scans across isolated C4, C#4 and C major bodies
(blue channel at least 180, at the projected midpoint) differed from
projection by at most 0.443 px in center and 0.841 px in width. On both
sides of the mixed chord's C#4, at 3 and 16 pixels above the rail on
both fields, all eight scans found a dark separator between bright
bodies. At the start/end of a held pan, switching recordings changed
the roll by at most 26/255 per channel; the first 0.0001-column move
changed it by at most 30/255. These are not zero-difference images.

Local review: `test-results/tile-width/` contains `KeyFlow-key-width.png`,
`KeyFlow-key-width-portrait.png`, `KeyFlow-chords.png`, `alignment.json`
and the per-voice `after/frames.json`. These are controlled host frames
with synthetic input and host fonts, not physical rotation or Android
GPU measurements. See the [real MIDI replay](TILE_PREINITIALIZATION.md#mid-song-cue-reveal).

## Moto Pad in motion

In the [December 28 physical comparison](TILE_PREINITIALIZATION.md#moto-pad-opening-comparison),
Auto Fit on `e2bd5a8` showed D1–G7 (46 white keys) in place of F1–B5
(32). In each silent 1472 × 752 crop, both halves of the keyboard strip
matched their starting pose best at zero horizontal shift throughout.
This verifies the wider **stationary** shot, not a live turn or a
physical touch across a turn.

Three samples per note near the top, middle and rail had the same
bright outer columns: 342–370 for G2 and 1101–1129 for D6, inclusive.
Their measured centers were 356.5 and 1115.5 pixels, versus projected
356.48 and 1115.52. The observed 29-pixel span agrees with 28.54
projected pixels to raster precision. This is a two-note device check;
the full [score-time matrix](#score-time-matrix) measured geometry.

## E — Moto Pad, 2026-12-28: stationary landscape check

The [installation of `9002749`](MIDI_PLAYBACK_TEST_RESULTS.md#android-acceptance)
verified learner Home. A [separate opening capture](TILE_PREINITIALIZATION.md#the-stationary-burst-and-the-camera-turn)
on that release reproduced the stationary burst. The stationary scan
below is from **before** the width and cue changes; it cannot verify the
current projection on Android.

The installed `a7f53b4` release opened a real imported melody in an
ungraded Concert Demo. The source selection has 37 voices spanning
A3–A4. **Auto Fit showed G3–B4** at bar 1, beat 1, 0% through, with no
edge cue. On the 2944 × 1840 display the roll occupied y=330–1211 and
the keyboard y=1212–1840 (exclusive ends). Both spanned the full width.

In the 2944 × 1510 playing-field crop, a scan across the white fronts
at y=1340 found ten natural keys with a mean center spacing of 287.94
physical pixels. The highlighted E4 tile at y=850 centered at x=1611.5,
above the sixth natural, E4. The scan counted runs longer than 15 pixels
with mean RGB above 155. This checks the **initial pose**, not exact
rail alignment in motion or touch accuracy. The title-free still and
scan are local `landscape-fit.png` and `stationary-pixels.json` in
`test-results/moto-flow-a7f53b4/`.

The [device run stopped](MIDI_PLAYBACK_TEST_RESULTS.md#android-acceptance)
on a change in Android's activity timestamp. Portrait, rotation/reopen,
other zoom modes, pan/reset, live arrows, touch/Lock, sustained crossings,
dense passages and grading during camera moves remain unverified on
this build. The workstation results above are not device measurements.
