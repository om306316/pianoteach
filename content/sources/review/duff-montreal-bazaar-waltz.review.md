# The Montreal Bazaar Waltz (Alexander Duff, 1833): content notes

File: `duff-montreal-bazaar-waltz.musicxml` (MusicXML 4.0, one piano part, two staves).
Generator: `make_duff.py` (the transcription in compact form). Checker: `check.ts`.

## Source
- Edition: New York, Dubois & Stodart, 1833, University of Toronto copy.
- Record: https://archive.org/details/1833duff56684montreal
- PDF: https://archive.org/download/1833duff56684montreal/1833duff56684montreal.pdf
- PDF page 1 is the only page of music. Page 2 is a blank or back cover.
- Rights:
  - The historical edition is credited above. The Internet Archive scan carries the Public Domain Mark 1.0.
  - This file is a **reviewed KeyFlow transcription** of that print. **No separate licence has been assigned** to the new transcription; the Public Domain Mark on the print is not a CC0 dedication of KeyFlow's editorial work.
  - The homr comparison reading is a third-party reference: liebharc/sheet-music-photos, `scans/ia-1833duff56684montreal-p1/reference.musicxml`, CC0, labelled "homr-unverified". It was used for comparison only.

## Coverage
The whole printed piece is transcribed:
- **First strain:** pickup and 8 bars, repeated.
- **Second strain:** pickup and 8 bars, repeated, ending with a fermata and "Fine".
- **Trio:** pickup and 16 bars, repeated, under *8va* throughout.
- **D.C. al Fine:** written out as the final 18 written measures, without repeats.

That gives 53 written measures and 88 played bars, 120 quarter beats in total. The key is B♭ major, the meter 3/8, and the tempo marking "Lively".

## How it was produced and verified
1. Each bar was read from a 300 dpi render of the scan.
2. Pitches were checked with a notehead detector against the measured staff lines; `heads.py` gives offsets in staff steps. Doubtful chords were checked again at 3–4× zoom.
3. The result was compared bar by bar with two independent machine readings:
   - KeyFlow's fused Audiveris reading. Its bass clef was lost from system 2 on.
   - The CC0 homr reading in liebharc/sheet-music-photos, labelled "homr-unverified".
4. Corrections made against both readings:
   - The double-dotted eighth plus 32nd figures. homr gave 3/4 + 1/4.
   - The dotted-16th + 32nd pickups.
   - Bar 7: the C4+E♭4 bass chord. homr dropped the C4.
   - The trio pitches, written one octave higher because of the *8va* line (both readings ignored it).
   - The B-natural in trio bars 5 and 13.
5. Production importer (`parseMusicFile`, then `createLesson`):
   - Parses with recognition `parsed`. The only warnings are "Hands are suggested from the two staves" and "No opening tempo. Playback starts at 120 BPM."
   - The first practice gate is the F5 pickup (dotted 16th). There are 325 practice gates and 749 note events.
   - No meter mismatches. Measure lengths are 0.5 (pickups), 1.5, and 1 (split repeat bars).
   - The three repeats expand correctly.
6. Benchmark: the opening bars match `tools/omr/reference.json` (`duff`) on **15/15 rows exact** (bar, staff, onset, duration and pitch), with no missing or extra notes.

## Editorial decisions and remaining concerns
- **D.C.** The printed D.C. al Fine is written out, because KeyFlow does not expand D.C. jumps. Following convention, repeats are not taken on the D.C. pass. The original layout is the first 35 written measures.
- **Ties.** The same-pitch arcs F–F (trio bars 1→2 and 9→10) and B♭–B♭ (bars 3→4 and 11→12) are read as ties. A turn sign is printed under the tied-to F, so a player might re-strike it. This is the one interpretive reading in the piece.
- **Not encoded:** ornaments (turns), staccato dots, accents, slurs, "ten.", the crescendo text and the hairpins. Only the main dynamics (f, p, fz) and the fermata are kept.
- **Tempo.** No metronome value is given. "Lively" is kept as text, so KeyFlow plays at its default 120 BPM.
- **Hands.** Right hand is staff 1, left hand staff 2, exactly as printed. There are no cross-staff passages.

Status: **verified full transcription**. No bars are left as draft.
