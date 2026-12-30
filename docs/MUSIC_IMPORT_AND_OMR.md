# Music import and printed-score recognition

**Use MIDI or MusicXML when available.** In the [local comparison](#measured-print-results)
all five controlled print pages matched. With [combined readings](#combined-readings)
the historical scans yielded 9 of 15 (previously 3) and 27 of 35 exact notes
in their annotated bars, and a held-out scan 21 of 21 with 2 extra notes.
All still opened in practice. Check every draft against the original before
accepting it.

## What the importer reads

`src/music/index.ts` exports two synchronous, local parsers. Both return a
validated `Song` or throw; neither loads sample music or calls a service.

```ts
parseMusicFile(file: ImportFile): Song
parseOmrPages(
  source: Pick<ImportFile, 'id' | 'name'>,
  pages: readonly { page: number; bytes: Uint8Array }[],
): Song
```

The caller supplies the file ID, display name and actual bytes. Beats count
quarters from zero, including compound meter. MIDI 60 is C4. Measures and PDF
pages start at one, MIDI channels and programs at zero. Warnings in
`metadata.warnings` identify assumptions and omissions. Limits include 8 MiB
per music file, 256 tracks, 100,000 playable notes and 100,000 measures.

| Input | Interpretation and limits |
| --- | --- |
| `.mid`, `.midi` | Standard MIDI formats 0/1 with positive PPQ. Reads running status, conductor tracks, tempo/meter/key maps, names, channels, velocity, program changes, controllers, bends and markers. Matches repeated attacks FIFO by track/channel/pitch, including velocity-zero releases. Keeps same-tick pairs; pedal affects sound, not physical holds. Unmatched edges produce warnings. The default is 120 BPM and 4/4. Meter, not tempo, sets bar boundaries. No quantization, pitch-bend playback, format 2 or SMPTE. Maximum 250,000 events. |
| `.musicxml`, `.xml` | UTF-8 partwise or timewise MusicXML. Preserves labels, short opening measures, part-local divisions, voices, `backup`/`forward`, rests, chords, clefs, spelling, accidentals, chromatic transposition and tempo changes. Dots and tuplets are notation; durations are divided by divisions once. Contiguous ties merge within a part/staff/voice/pitch. Simple repeats and numbered endings expand into playback order. Explicit hand labels take priority; two-staff hand assignments are suggestions. Check cross-staff music, complex navigation, ornamentation and ambiguous durations. No timed grace, cue or unpitched practice notes. No linked `opus` collections or custom entities. Standard external DTDs are not fetched. |
| `.mxl` | ZIP container, up to 128 entries. Reads `META-INF/container.xml` (up to 64 KiB) and the first declared score, not arbitrary accompanying files. Stored or DEFLATE entries, size and CRC checks; maximum expanded score 8 MiB. |
| `.wav` | RIFF little-endian PCM16, mono or downmixed stereo, 8–48 kHz, at most 30 seconds. Intended for a clear single melody. A periodicity detector uses 60 ms frames at 20 ms intervals after downsampling to 8 kHz. Silence/no stable pitch is rejected. Confidence is periodicity, not probability; 60 BPM and 4/4 preserve seconds rather than estimate tempo. Chords, noise, quiet signals and repeated notes can be wrong or missing. No MP3 or source separation. This is not the live microphone path. |

For PDF, `parseOmrPages` takes **recognized XML/MXL**, never PDF or image bytes.
Supply 1–8 distinct original page numbers in ascending order, up to 8 MiB total
both as received and after expanding the scores. Parts must agree in count,
order, name and instrument. Failed pages do not silently become a shorter
lesson. Measure and event offsets are concatenated; gaps reset ties and repeat
context, not reconstructed missing bars. Verify page-boundary meter, key,
tempo, repeats and holds. A merged tie retains the attack's `sourcePage`.

For MusicXML the measure cursor accumulates source divisions before conversion
to quarter beats. This keeps six triplet subdivisions and a simultaneous
half-note voice aligned at beat 2, without rounding a genuinely later attack
onto the same practice gate. MIDI performance timing is not quantized. Notation
shown for a MIDI file is estimated and labelled; see [MIDI notation](MIDI_NOTATION.md).

PDF and recording drafts have `metadata.recognition = 'review'`. Direct XML
exports identifying Audiveris, homr or Andromr are also flagged for review
but have no inferred PDF page. Ordinary exports do not include source
rectangles or notehead grades. Review pitch, onsets, duration, missing/extra
notes, voices and hands; a successful import is not acceptance.

`finalizeScore` converts corrected MusicXML/MXL, PDF and WAV notes to an
in-memory MIDI file at save time. The lesson uses the production reader's
matched notes and preserves the score's notation, credit and source type.
Unsupported timing leaves the draft open for correction. These local
performances are not added to the private MIDI originals table. See
[review, practice difficulty and backups](SONG_INGESTION_PIPELINE.md#user-imports).

## MIDI source timing and analysis

Use the same [TypeScript SMF reader](../src/music/midi.ts) on Android and
in Node. It reads the file, not an exported note list, and does not involve
the live Android MIDI driver. Of the Python alternatives, **Mido** is the
best independent host reference: iterating each `MidiFile.tracks` entry
gives delta ticks and channel messages. Sum those deltas per track, not
the seconds from merged playback iteration. `miditoolkit` builds higher-level
tick-based instruments and notes on Mido. `pretty_midi` represents note
times in seconds. Neither abstraction is needed to verify raw event order,
and shipping a Python parser would create another runtime on the device.

- **Original file.** `parseMusicFile` validates the chunks, event lengths,
  data bytes, time bounds and final end-of-track marker in each track.
  `Song.metadata.midi` stores the file SHA-256, format, ticks per quarter,
  track count and directory, including silent and conductor tracks. Track IDs
  are `t1`, `t2`, etc. `durationTicks` is the last track end, including final
  silence, not the end of a padded practice bar. The original maps retain
  integer ticks and track IDs, including repeated tempo events, program
  changes, all CCs, signed bends (including zero), markers and cues.
- **Source notes.** `startTick`, `endTick`, `sourceMidiNote`, velocity,
  channel, program and release evidence identify a matched attack and
  release. Program state follows the channel across tracks in stable
  tick/file order. A default program zero without a program change is
  marked `programExplicit: false`. An edit to pitch or timing changes
  `midiNote`, `startBeat` or `durationBeats`, not its source evidence.
  A newly added note has no recorded tick interval. Only a recorded
  same-tick pair with release evidence can have zero key duration.
  It is a graded attack, not a hold. If a file ends at tick zero, the
  attack remains available for Wait but Demo reports no time to play.
- **Time.** `projectMidi(song)` projects the retained source notes to
  pitch names and absolute start/end/duration milliseconds. It uses the
  original tempo events with the lesson's `tempoMap`, subtracting the two
  endpoint times even when a note crosses a tempo change. Set-tempo accepts
  the full 1–16,777,215 microseconds per quarter; zero is invalid. The
  1,000 BPM manual speed limit never clamps a file's tempo map or prevents
  slowing a faster opening. Playback has separate, explicit sample-rate
  and [polyphony limits](MIDI_PLAYBACK_ARCHITECTURE.md). Projection excludes
  added notes. It is not a second playback clock. Playback, notation and
  the roll use the reviewed score. CC64 can prolong Demo sound up to
  pedal release or the source end, clipped at the section boundary. A
  pedal change at key-up respects source event order.
- **Analysis.** `analyzeMidi(song)` measures the current arrangement
  afresh. Its track records distinguish piano, possible piano, mixed,
  non-piano, percussion and silent parts using names, attack programs
  and channels. A melodic role does not imply a particular hand. For
  two concurrent candidate parts, their relative registers can suggest
  hands; conflicting marks, crossings and ambiguous lines warrant review.
  Only assigned notes count in hand metrics. Unassigned notes remain
  playable. Difficulty uses the shared [score metrics](../src/music/scoreMetrics.ts),
  not the filename: range and unique pitches, exact onset groups and
  chord density, overlapping holds, speed, rhythm and coordination.
  The returned `durationMs` accounts for the source end and later
  reviewed notes at the current tempo, without extra bar padding.

See the [reader fixtures](../src/music/midi.test.ts), [selection rules](LESSON_ENGINE.md#compile-once)
and [source-voice geometry](VISUALIZER_RENDERING_ARCHITECTURE.md#geometry-and-layer-order).
`npm run test:music` runs the parser, analysis and roll regressions on the host.
To catch argument-list overflow when processing the 100,000-note fixture,
run the reader tests directly from the repository root in PowerShell. This
keeps the tests in the same Node process as the 64 KiB stack limit:

```powershell
node --stack-size=64 --import tsx src\music\midi.test.ts
```

## Two ways to read a PDF

**Why not bundle recognition?** [Audiveris 5.11](https://github.com/Audiveris/audiveris/tree/5.11.0)
is a desktop Java application. Its MusicXML export and XML-based `.omr`
project let us test both musical events and source locations. Android's
`PdfRenderer` produces pixels, not those symbols. [Andromr](https://github.com/aicelen/Andromr)
packages [homr](https://github.com/liebharc/homr) as a separate Python/Kivy
Android application, not an Expo module. [ONNX Runtime Mobile](https://onnxruntime.ai/docs/tutorials/mobile/)
can execute models, but still needs a compatible model, staff reconstruction,
decoding and device memory validation. Neither alternative was validated
on a handset here. KeyFlow therefore accepts exports offline or uses the
private worker below. No hosted inference account or Supabase job is needed.

**Desktop, no service.** Open a printed score in an independently installed
[Audiveris](https://github.com/Audiveris/audiveris/releases/tag/5.11.0),
transcribe and correct it, then use [Book → Export book](https://audiveris.github.io/audiveris/_pages/tutorials/quick/export/).
For side-by-side review in KeyFlow choose **PDF sheet music**, include the
original pages, then **Desktop exports → Pair page exports**. Pick one MusicXML
or MXL result per selected page in order. For a movement with complex page
breaks, transfer the whole `.mxl`, not the `.omr` project, and choose MusicXML
instead; that route has no PDF comparison.

**In review**, tap a symbol, use Previous/Next, or step through the accessible
score. Tap the print to magnify a passage. When the worker reports a location,
the magnifier outlines that notehead on the original. **Show lowest notehead
score** selects the lowest reported structural grade, not the most likely
pitch error. Unknown grades stay unknown. **Next timing warning** moves to
the first note in the next flagged measure and wraps around.

`meterMismatch` records the imported span and the expected quarter beats for
non-implicit bars that are too long or short, excluding an opening pickup.
The warning describes the import, not an edit or a musical verdict. Playback
retains the original pickup, pads short regular bars to the meter and does
not truncate overfull bars. Neither a grade nor a warning retimes notes.
Hear a pitch, change the hand or octave, edit onset or duration, insert a
missing note, remove a spurious one or undo. Times count quarter beats from
zero. Changing the opening tempo scales the tempo map. Edits invalidate prior
acknowledgment. An edited note loses its grade; an inserted one has no crop.
Only **Generate lesson** after checking the score saves the corrected song
and its edit history; the private staged source is then removed. Discarding
the import leaves the student's original untouched.

**Fitting an overfull measure.** Correct the offending onsets and durations
against the print first. Individual note edits do not move the next barline.
In the flagged measure choose **Fit measure to meter** to remove only the
unused excess time. The correction in `src/import/review.ts` shifts all
following bars, notes, rests, clefs, pedals, programs and tempo/key/meter
changes together. It never scales a voice to fit or chooses new pitches.
If a held note, rest or marking still occupies the removed interval, the
operation fails without changing the draft. Use a desktop editor for
ambiguous ties, marks or rests. Pickups and already padded short bars are
not eligible. **Undo correction** reverses the last edit; the original
and corrected lengths are recorded in the correction history.

**Optional private host.** `modules/keyflow-score` stages PDF locally (up to
32 MiB and 256 pages), renders previews and can send one selected page as
an opaque PNG to a user-controlled HTTPS origin. Review the destination and
page selection before authorizing the transfer. The page itself may contain
personal information. The request body does not contain the PDF, source
filename, URI, other pages or practice data. Android targets up to 300 dpi,
4096 pixels per side and about 10 megapixels. It rejects redirects and
unbounded responses. Cancellation disconnects the client; a job already
received may continue until the host finishes or times out.

On Android 17 (API 37) and later, **Host is on my local network** suggests
LAN access for private or link-local IPv4 addresses and `.local` names.
Turn it on for a custom LAN hostname. After confirmation, KeyFlow checks
`ACCESS_LOCAL_NETWORK` and requests Nearby devices access if needed, before
sending a page. Denial stops the job; desktop pairing remains available.
An internet host does not require this permission. Use a trusted certificate
valid for the host as seen by the device. Loopback on a phone is not the PC.

`tools/omr/worker.py` requires Python, Pillow and a separate Audiveris CLI.
Use a private, writable job directory, a TLS certificate trusted by the
client, and a random 32–512 character printable non-space bearer token supplied
to the process via `KEYFLOW_OMR_TOKEN`, not in source, a URL or command-line
argument. Example with PowerShell variables pointing to local files:

```powershell
python tools\omr\worker.py --audiveris $audiveris --work $work --cert $cert --key $key
```

The default is `127.0.0.1:8443`. `--loopback-proxy` instead of TLS files is
only for a trusted TLS proxy terminating on that same machine. Do not expose
the test listener publicly. Use an unprivileged account and enforce network,
disk and memory isolation at the host; the adapter is not a sandbox. On
Windows, `--java $java` selects Java 25 for a portable Audiveris `app`
directory; otherwise the adapter looks for the packaged runtime. Audiveris
is AGPL-licensed and is not shipped here. Review its licensing before
redistribution or serving modified versions.

`POST /v1/recognize` accepts `Authorization: Bearer …`, `Content-Type: image/png`
and a fixed `Content-Length`, up to 8 MiB, 10 million pixels and 4096 pixels
per side. The host verifies and re-encodes the PNG as grayscale over white,
discards embedded metadata and isolates the job. If repeated rows **and**
columns indicate consistent block enlargement, it lightly smooths the
edges before recognition. The first reading uses the page at its submitted
size; only [combined readings](#combined-readings) resample or stretch
contrast. Nothing prescribes pitches. The CLI is invoked without a shell, using these arguments:

```text
-batch -constant org.audiveris.omr.text.tesseract.TesseractOCR.useOCR=false -transcribe -export -output out -- page.png
```

One job runs at a time with a 180-second deadline. The worker requires a
single pitched score, extracts MXL when necessary, removes Audiveris source
path fields and returns UTF-8 XML with `Content-Length` and `Cache-Control:
no-store`. It removes job files after success, failure or timeout. Errors
return JSON codes, not recognizer logs: 401 unauthorized, 411 length required,
413 too large, 415 invalid image, 422 missing/invalid/ambiguous score or
recognition failure, 429 busy, 503 unavailable, 504 timeout.

### Combined readings

Audiveris often misses small symbols on old engraving: an archaic bass
clef, augmentation dots, flags or a time signature. Which symbols it misses
changes with small differences in scale and contrast. When the first
reading shows an internal defect, `ensemble.py` reads the same page again
and combines the results. Defects are a staff without a recognized clef
(Audiveris then reads it against a treble default), no printed meter, or a
non-pickup measure whose voices do not fill the printed meter. Expected
notes, filenames and scan digests are never used.

- The alternative inputs are fixed and content independent. With a staff
  spacing below 20 pixels, the page is resampled by 4/3 (Lanczos, at most
  13 megapixels and 4800 pixels per side). The page is also contrast
  stretched (1% cutoff). Each runs in its own job folder, one after another,
  with the same CLI.
- A part whose first measure lacks a clef for some staff comes from the
  first alternative that recognized every clef in that part. The time
  signature always stays the first reading's.
- A non-pickup measure that does not fill the bar takes the same measure of
  another clef-complete reading only if all that measure's voices fill it.
  The replacement must also have at least as many notes, dots and flags or
  beams; among candidates, the one with the most such evidence is chosen.
  This rejects bars that add up only because two omissions cancel out, which
  would otherwise hide a **timing warning** in review.
- The bar length is the first reading's printed meter. Without one, it is
  the length shared by all voices in most measures across the readings, if at
  least a third of all votes and twice the next length. Otherwise nothing
  changes.
- Readings must agree on parts, staves and measure count. Measure numbers,
  pickups, layout, barlines and attributes stay the host reading's.
  Durations are rescaled to a common `divisions`. Notes, rests, chords,
  voices, directions and notehead evidence are copied verbatim from one
  reading. Nothing is moved, stretched or invented, and the result is still
  a **review draft**: a filled bar is not necessarily a correct bar.
- The worker records which parts and measures came from which reading in an
  `identification/miscellaneous-field` named `keyflow-omr-readings`. The
  importer currently ignores this field.
- Alternatives must finish 10 s before the 180 s deadline. One is skipped
  if the remaining time is less than 1.5 times the first reading's time,
  scaled by pixel count, plus 5 s. A failed or late alternative does not
  fail the job; the first reading is returned instead. A clean, consistent
  page is read once, as before.

### Source evidence

For Audiveris 5.11.0 the worker can read `sheet#1/sheet#1.xml` from the
adjacent `.omr` project. `noteheads.py` checks the submitted image dimensions,
interline scale, part, measure, staff, G/F clef, diatonic pitch and horizontal
position (`default-x`, within a quarter staff space). It requires a unique
one-to-one match for the measure. Duplicate identifiers, unsupported clefs,
missing bounds and ambiguous matches do not get guessed locations.

The worker stores `ctx-grade` and normalized `x y width height` in a hidden
`keyflow-head-v1` MusicXML `other-notation`. The importer reads it only for
page-associated notes and validates the values. This is a **notehead shape
and context score**, not a probability of correct pitch, accidental, voice
or timing. The worker returns no image or `.omr` archive; the app crops
its own preview. Direct MusicXML import ignores these marks.

## Fixtures and rights

The following original exercises, engraving and corresponding truth files
are dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
No third-party notation fonts, scans, recordings or recognizer outputs are
embedded in them. Paths below are relative to `tests/fixtures`.

| Inputs | Independent expected events |
| --- | --- |
| `midi/validation.mid` — KeyFlow MIDI Validation, 100 BPM, 4/4, C4 D4 E4 G4 quarters; `midi/two-hands.mid` — chord, offbeat attack, held note crossing a tempo/meter change, separate hands and pedal | `expected/midi.json` |
| `musicxml/grand-staff.musicxml` and compressed `grand-staff.mxl` — G/F clefs, two voices, accidentals, dots, chord, rests, cross-bar tie, pedal and metronome change | `expected/grand-staff.json` |
| `pdf/clean.pdf` — two pages of original vector drawing; `pdf/low-res.pdf` — the same two pages rasterized at 54 dpi | `expected/pdf.json` |
| `pdf/piano.pdf` — original two-staff piano exercise, simultaneous parts, bass half rest and two clefs | `expected/pdf.json` |

`tools/omr/make_fixtures.py` regenerates the two MIDI files, MXL and PDFs
without reading the independent expected arrays or the parser. For the WAV
suite see `tests/fixtures/audio/LICENSE.txt` and `expected/audio.txt`.

Historical comparisons are separate. `tools/omr/reference.json` contains
the fixed, manually read opening bars, source URLs, page numbers and SHA-256
digests. The scan records mark [Duff, *The Montreal Bazaar Waltz* (1833)](https://archive.org/details/1833duff56684montreal),
[*Alouette* (1929)](https://archive.org/details/1929lucerne81837alouette)
and [Henry, *Goodbye Dear Old Canada* (1915)](https://archive.org/details/1915henry90258goodbye)
with the Public Domain Mark. *Goodbye* is a held-out page with a different
layout: a title page, a piano-only first system with a later voice staff, and
a bass voice of quarters sharing stems with beamed eighths. It was not used
to choose the image conditioning or selection rules. Two things changed after
it was first measured. My first annotation missed the lower bass voice; it was
corrected after the recognizer disagreed and the stems below the noteheads
were confirmed in the pixels. Readings are now compared by part, staff and
measure count instead of measure numbers and pickup flags, because its
alternatives differed only on whether the pickup was implicit. Neither change
altered the annotated result. Use the individual `scan` URLs in the reference
file, not a full-volume PDF or an automatic reference transcription. The
scans and binaries are not in this repository. No external uploads are needed.

## Measured print results

On 2026-12-25, Windows ARM64, Java 25.0.5.1, Audiveris 5.11.0, Python 3.9,
PyMuPDF 1.26.5 and Pillow 11.3.0: local PDF → grayscale PNG → authenticated
loopback HTTPS → worker → actual CLI → XML → production `parseOmrPages`.
Each page below returned HTTP 200, produced a **review draft** and reached
the first Wait for Me gate. Results are **before corrections**. This tests
the host path, not Android PdfRenderer, Android networking or screen pixels.

| Controlled print | Exact at 150 dpi | Exact at 300 dpi | Maximum center error at 300 dpi |
| --- | ---: | ---: | ---: |
| Clean 1 | 13/13 | 13/13 | 0.34 pt |
| Clean 2 | 13/13 | 13/13 | 0.29 pt |
| Piano | 10/10 | 10/10 | 0.28 pt |
| Low-res 1 | 13/13 | 13/13 | 1.43 pt |
| Low-res 2 | 13/13 | 13/13 | 1.39 pt |

All 62 matched attacks had reported grades and crop centers within **2.5 PDF
points** of their independently annotated centers at both render sizes.
The largest error at 150 dpi was **1.34 pt**. The piano check also matched
the opening G and F clefs and half rest. The same pages were measured twice,
not 124 independent samples. See
`test-results/logs/print-300dpi.json`, `external-omr.json` and the
`omr-*-worker-*dpi.json` files for actual request times and individual offsets.

| Historical scan | Render | Expected / returned | Pitch in bar | + staff & onset | Exact | Missed / extra | Quality |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Duff 1, pickup + 2 bars | 300 dpi / 1942×2577 | 15 / 12 | 8 | 6 | 3 | 12 / 9 | FAIL |
| Alouette 2, first 2 bars | 175 dpi / 2014×2537 | 35 / 35 | 35 | 29 | 27 | 8 / 8 | FAIL |

In the [integrated run](../DEVELOPMENT_STATUS.md#verification-results)
the worker took 6.00–14.84 s per controlled page, 23.47 s for Duff and
24.88 s for Alouette. Duff had source evidence for 402/570 returned attacks
across the page; Alouette had 321/362. These are **not** counts of correct
pitches. The table scores only the annotated bars, not the entire scans.

`compare.ts` matches each expected pitch at most once, including duplicates
and individual chord tones. Exact means same bar, staff counted from the top
across parts, onset within bar, quarter duration and MIDI pitch (numeric
tolerance below 10⁻⁶). A wrong note counts as a missing expected row and
an extra returned row. Passing also requires matching meter and bar lengths.
Original fixtures cover all bars; for historical pages only the specified
opening bars are scored. This small sample is not an overall accuracy estimate.

- Before block-edge smoothing, both reduced pages returned 13 notes but **0/13**
  correct pitches each at 150 dpi (the first G4 became B2). The improvement
  on this known rasterization does not establish general scan reliability.
- Duff preserved 3/8. Review flagged imported spans of 1.375 and 1.625
  instead of 1.5 quarters in measures 2 and 3. The two pickup attacks became
  equal quarters of a beat instead of 0.375 and 0.125. Several bass pitches
  were wrong. A meter warning alone cannot identify these errors.
- Alouette preserved 4/4 and the pitch multiset in each annotated bar, but
  the upper voice drifted. The first two bars lasted 4.5 and 5.5 quarters
  instead of four each.
- An earlier Duff HTTPS attempt returned **504 after 180.23 s**: import
  failed and accuracy was not run. A separate Alouette request took 40.78 s
  with the same mismatches. Independently re-reading the two previously
  exported MXL files also reproduced the historical comparison rows; these
  are not additional pages or successful worker runs.

### Combined readings: before and after

On 2026-12-26 on the same machine and toolchain, the historical rows above
were first reproduced exactly with the unchanged worker (Duff 3/15, Alouette
27/35). Then the same production path was run with [combined readings](#combined-readings).
Results are **before corrections**, for the annotated opening bars only.
A held-out row was measured with the unchanged worker running in-process
(same preprocessing, CLI and export) and then through HTTPS with the change.

| Scan | Render | Exact before → after | Missed / extra after | Bar lengths after (expected) | Worker time before → after |
| --- | --- | ---: | ---: | --- | ---: |
| Duff 1, pickup + 2 bars | 300 dpi | **3 → 9 / 15** | 6 / 5 | 0.5, 1.5, **1.625** (0.5, 1.5, 1.5) | 17.00 → 49.31 s |
| Alouette 2, first 2 bars | 175 dpi | 27 → 27 / 35 | 8 / 8 | **4.5, 5.5** (4, 4) | 16.88 → 62.67 s |
| Goodbye 3 (held out), pickup + 1 bar | 300 dpi / 2170×2718 | 21 → 21 / 21 | 0 / 2 | 0.5, 4 (0.5, 4) | 10.30 → 47.23 s |
| Five controlled pages | 150 and 300 dpi | 62 → 62 / 62 each | 0 / 0 | all correct | unchanged, 3.98–10.20 s |

- **Duff:** the first reading found no clef on the lower staff, so every bass
  note was read against a treble default, 12 diatonic steps too high. The
  bass part now comes from the contrast-stretched reading, which recognized
  the F clef and two-flat key. All six annotated bass rows are exact (0/6
  before). Notehead evidence covers 432/588 attacks (402/570 before).
  **Unresolved:** the pickup and other dotted 16th + 32nd pairs are still
  read as equal 16ths, E5 (natural) in bar 2 is missing, and bar 3 is still
  1.625 quarters. Review still flags it.
- **Alouette:** Audiveris recognized no time signature in any reading (it
  logs "No target duration"). The 4-quarter bar length came from consensus.
  Six measures outside the annotated bars were replaced. In annotated bar 1
  of the vocal staff, the only filled alternative had dropped both a dot and
  a flag. The evidence rule rejected it, so the bar remains 4.5 quarters and
  **flagged**. The missed vocal flags are unresolved. In an exploratory run
  using a 1.33 rather than 4/3 resample, the flag was read and the bar
  scored 30/35; that sensitivity to tiny scale changes is why no
  scale was tuned to these pages.
- **Goodbye:** one measure outside the annotated bars was replaced; the
  annotated rows and the 2 extra lower-voice quarters (A3, C4) were unchanged.
  Notehead evidence was 68/156 attacks both times.
- **Controlled pages:** the first reading has no defect, so no alternative
  runs. Output, highlights (maximum 1.43 pt) and timing are unchanged.
- **Cost:** pages that need alternatives take about three times as long,
  up to three sequential Audiveris runs (each limited to 4 processors and 2 GiB
  of heap). Tablet or real-time work on the same host can still be
  affected while a job runs.

Local evidence is in `test-results/logs/omr-ensemble/` (not committed).

### Offline correction check on the historical exports

Inspection of the unedited MusicXML confirmed errors upstream of the parser.
Duff used eight divisions per quarter and encoded its pickup as two durations
of two divisions each. The last attack in the third bar also had two divisions
instead of one. Alouette used twelve divisions per quarter: the second attack
of the upper part had twelve divisions in bar one and twelve in bar two,
where the corresponding second part encoded six and three. Copying one
voice onto another would be unsafe; the importer preserves those differences.

In a separate in-memory check, manual note edits **followed by** explicit
measure fitting were exercised through `finalizeScore` and a Wait lesson:

| Original MXL | Manual interventions | Bar lengths before → after | Following bar start | Selected practice gates |
| --- | --- | --- | --- | --- |
| Duff | One duration edit and fit bar 3 (counting pickup) | 1.625 → 1.5 | 3.625 → 3.5 | 3 → 3 |
| Alouette | Eight upper-part onset/duration edits and fit bars 1–2 | 4.5, 5.5 → 4, 4 | 10 → 8 | 16 → 11 |

Both selected passages reached `COMPLETED` with simulated input. The
corrected Alouette voices shared gates where their onsets coincided.
All 570 Duff and 362 Alouette note IDs and pitches were preserved, and undo
restored both complete drafts. This verifies editing and playback, **not**
better recognition. No recognition rerun, automatic reference-based repair,
full-page validation or new accuracy claim is implied. In particular, Duff's
missing and wrong pitches still require separate correction.

## Reproduction

From the repository root with the project Node dependencies available:

```powershell
node --import tsx --test src\music\import.test.ts src\music\wave.test.ts src\import\review.test.ts tests\source-to-lesson.test.ts
python -m unittest discover -s tools\omr -p 'test_*.py'
python tools\omr\make_fixtures.py
```

The worker tests use real loopback HTTP and isolate CLI output, including a
real child-process timeout; they do not establish recognition quality.
`test_ensemble.py` covers the combination rules on small synthetic readings.
Pillow is needed for worker tests and PyMuPDF for fixture generation and PDF evaluation.

For live comparison, define `$audiveris`, `$java`, `$work`, `$cert` and `$key`
as above. Use a local certificate valid for `127.0.0.1`; the evaluator trusts
only the supplied certificate for this connection and generates an ephemeral
token. `$duff`, `$alouette` and `$goodbye` point at the separately obtained pinned scans.
Run each command independently: inaccurate results intentionally exit nonzero.

```powershell
$options = @('--audiveris', $audiveris, '--java', $java, '--work', $work,
             '--cert', $cert, '--key', $key, '--report', 'test-results\logs\external-omr.json')
python tools\omr\verify_print.py clean --dpi 150 @options
python tools\omr\verify_print.py piano --dpi 150 @options
python tools\omr\verify_print.py low-res --dpi 150 @options
python tools\omr\verify_print.py duff --pdf $duff --dpi 300 @options
python tools\omr\verify_print.py alouette --pdf $alouette --dpi 175 @options
python tools\omr\verify_print.py goodbye --pdf $goodbye --dpi 300 @options

# Keep the second rendering separate from the integrated 150 dpi evidence.
$options[-1] = 'test-results\logs\print-300dpi.json'
foreach ($fixture in 'clean', 'piano', 'low-res') {
  python tools\omr\verify_print.py $fixture --dpi 300 @options
  if ($LASTEXITCODE) { throw "Comparison failed: $fixture" }
}
```

`--report` updates the local JSON array by test name and writes per-page
comparison details alongside it. Import and exact-match quality are separate
records. Keep separate report filenames to retain repeated attempts.
`--export $existingMxl` with a pinned historical PDF compares a previously
generated export **instead of** launching a server. That route checks the
PDF digest but relies on the operator to pair the right export and page.
Neither reference annotations nor evaluation tools are runtime dependencies.
