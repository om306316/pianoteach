# Alouette (Lucerne-in-Quebec, 1929), piano accompaniment: content notes

File: `alouette-1929-piano.musicxml` (MusicXML 4.0, one piano part, two staves).
Generator: `make_alouette.py`. It reuses the helpers in `make_duff.py`. Checker: `check.ts`.

## Source and rights
- **Edition:** "Alouette, vieille chanson française", from the 1929 Lucerne-in-Quebec publication. The scan is the University of Toronto copy.
- **Record:** https://archive.org/details/1929lucerne81837alouette
- **PDF:** https://archive.org/download/1929lucerne81837alouette/1929lucerne81837alouette.pdf
- **Pages:** PDF page 2 is the only page of music. Pages 1, 3 and 4 are cover or text pages.
- **Rights:**
  - The Internet Archive scan carries the Public Domain Mark 1.0.
  - This file is a **reviewed KeyFlow transcription** of the print's piano staves. **No separate licence has been assigned** to the new transcription; the Public Domain Mark on the print is not a CC0 dedication of KeyFlow's editorial work.
  - The homr comparison reading is a third-party reference: liebharc/sheet-music-photos, `scans/ia-1929lucerne81837alouette-p2/reference.musicxml`, CC0, labelled "homr-corrected". It was used for comparison only.

## Coverage
- **Piano staves:** both piano staves (right hand on staff 1, left hand on staff 2) for all 19 printed bars. Key G major, common time (4/4).
- **Vocal staff:** not included. It doubles the piano's right-hand melody and carries the lyrics.
- **Bar 14:** printed as a one-bar repeat sign (%) in both staves; written out here as a copy of bar 13.
- **Final bar (19):** incomplete as printed, 3 beats. The D.S. sign returns to the segno on beat 4 of bar 8 ("Je t'y plumerai…"), so the two together make a full bar.
- **D.S. return:** not written out. The song is cumulative (each verse adds "et le bec", "et le cou", …), so the number of returns is up to the performer. The segno is kept as a marking. The file is one pass of the printed music, ending at the final barline.

## How it was produced and verified
1. Every bar was read from a 300 dpi render of PDF page 2. Chord stacks, ledger-line notes and the bar 12–13 figures were checked again at 2–3× zoom.
2. Comparison with KeyFlow's fused Audiveris reading and the homr reference:
   - homr's piano pitches agree with the print throughout.
   - homr's bars 13–19 have broken voice and backup structure, and its meter is 2/2 where the print has common time. These are corrected here.
   - Audiveris missed the vocal flags and the meter.
3. Production importer (`parseMusicFile`, then `createLesson`):
   - Parses with recognition `parsed`. The only warnings are "Hands are suggested from the two staves" and "No opening tempo. Playback starts at 120 BPM."
   - 297 note events, 106 practice gates; the first gate is the opening G4 + G2.
   - Measure lengths are 4 × 18, then 3 (final bar, implicit). No meter mismatches.
4. Benchmark: the opening bars match `tools/omr/reference.json` (`alouette`, piano staves 2 and 3) on **25/25 rows exact**, with no missing or extra notes. The reference's vocal-staff rows (staff 1) do not apply, because the vocal line is deliberately excluded.

## Editorial decisions and remaining concerns
- **Bar 12, beat 3, left hand:** an irregular ink mark sits to the left of the stem, below the G3–B3–D4 chord. It is shapeless and not at a stem end, so it is treated as a printing blot rather than a note; homr also ignores it.
- **Bar 15, right hand:** two voices. D5 is held as two tied halves over the F♯4–A4 and F♯4–A4–C5 halves.
- **Not encoded:** the crescendo hairpin, the "SOLO/CHOEUR" labels and the lyrics. The dynamics p, f and ff are kept.
- **Tempo:** none is printed, so KeyFlow plays at its default 120 BPM.

Status: **verified transcription of the printed piano part**. No bars are left as draft.
