# Sakura Sakura: Sōkyokushū (1888), No. 2, melody-only right-hand learning file

File: `sakura-sokyokushu-1888-melody.musicxml`
- MusicXML 4.0: one part named "Melody (right hand)" on one treble staff.
- SHA-256 `412CCC00E1E3D246F68DBC6C6A0186F055E359D53C51A1E882789D63DA7EAAC7`.
- Generator: `make_sakura.py`, which holds the transcription as a per-bar table.
- Checker: `sakura_check.ts`.

## Source
- **Edition:** 箏曲集 *Sōkyokushū*, ed. 文部省音楽取調掛 (the Ministry of Education's Music Investigation Committee). Tokyo: 文部省編集局, 明21.10 (October 1888), No. 2 「櫻」 Sakura.
- **Holding:** National Diet Library, call no. 16-41, bibliographic ID 000000492256. https://ndlsearch.ndl.go.jp/en/books/R100000002-I000000492256
- **Digital item:** https://dl.ndl.go.jp/info:ndljp/pid/857651 (DOI 10.11501/857651).
- **IIIF manifest:** https://dl.ndl.go.jp/api/iiif/857651/manifest.json (61 canvases). SHA-256 of the fetched copy: `D29B8707…39F0D9F1`.
- **Frames used** (full resolution, fetched 2026-12-26):

  | Frame | URL | Size | SHA-256 | Music used |
  |---|---|---|---|---|
  | 22 | https://dl.ndl.go.jp/api/iiif/857651/R0000022/full/full/0/default.jpg | 4186×3381 | `1FA1AB28A67F59C2EC8F828C87A69F295422098900291A337101F9CADFA16A2A` | Right page, bottom system: bars 1–4 |
  | 23 | https://dl.ndl.go.jp/api/iiif/857651/R0000023/full/full/0/default.jpg | 4186×3380 | `D961974D3071E585B6B89463550643DF57E4123EB113C41BDAA9F771EC6B4FE7` | Left page, system 1: bars 5–9. System 2: bars 10–14. System 3: koto postlude only |

  Evidence crops are in this folder:
  - `evidence-f22-system1.png`: bars 1–4.
  - `evidence-f23-system1.png` and `evidence-f23-system2.png`: bars 5–14.
  - `evidence-f23-postlude.png`: the postlude, where the melody staff rests.

  No other source was used. Not the Commons PDF, a modern engraving, any arrangement or adaptation, or any other library's scan.

## Rights
- **NDL status:**
  - The manifest's "Access Restrictions" is **PDM**, and the OAI record has `dcterms:rights = PDM`.
  - The item API reports `permission.type = internet` and `rights.code = pdm`.
  - Frames 22 and 23 carry no frame-level permission override (`permission` is null), so they inherit the item's status.
- **Reuse terms:** NDL's reuse page (https://www.ndl.go.jp/en/use/reproduction/index.html) says Digital Collections content with internet public-domain status "is in the public domain and may be reused freely". It asks that the NDL be credited as the source. The credit is in the file's `<rights>` and `<source>`.
- **The new work:** this file is a **reviewed KeyFlow melody-only learning transcription** of the printed song line. **No separate licence has been assigned** to it. The PDM covers the historical print and scan, not KeyFlow's editorial work.
- **No other claims:** no claim is made about any modern, recorded or media use of the tune.

## What was transcribed
- **The song (upper) staff only.** The print has two staves: the song line with katakana and romaji lyrics, and a koto part with fingering numbers. This file takes pitches and rhythm only from the song staff.
- **Omitted:** the lyrics, the koto staff, and the 4-bar koto postlude, during which the song staff has whole-bar rests.
- **Notation:** treble clef, no key signature, no accidentals, common time (C). No tempo or dynamics are printed.

| Bars | Melody (quarter unless marked; ♪ = eighth, 𝅗𝅥 = half, 𝄽 = quarter rest) |
|---|---|
| 1–4 | A4 A4 B4𝅗𝅥 · A4 A4 B4𝅗𝅥 · A4 B4 C5 B4 · A4 B4♪ A4♪ F4𝅗𝅥 |
| 5–9 | E4 C4 E4 F4 · E4 E4♪ C4♪ B3𝅗𝅥 · A4 B4 C5 B4 · A4 B4♪ A4♪ F4𝅗𝅥 · E4 C4 E4 F4 |
| 10–14 | E4 E4♪ C4♪ B3𝅗𝅥 · A4 A4 B4𝅗𝅥 · A4 A4 B4𝅗𝅥 · 𝄽 E4 F4𝅗𝅥 · B4♪ A4♪ F4 E4𝅗𝅥 |

That is 14 bars, 50 notes, range B3–C5. The pitches are the miyako-bushi set E F A B C.

## Evidence for pitches and rhythm
- **Pitches.** Staff lines were detected per system: on frame 22 at y 2520/2543/2566/2589/2612, and on frame 23 at 530–628 and 1212–1308, with a 23–24 px space. Each notehead's centre was measured against them using `sheads.py` and labelled overlays (`soverlay.py`).
  - Filled heads land within ±0.3 staff steps of their pitch.
  - Hollow half-note heads are split by the binarised scan, so they were taken from the midpoint of their rims: B4 +3.8/+3.9, F4 +0.9, B3 −3.06/−2.96, E4 +0.12.
- **Beamed pairs are eighths.** The print uses a single wedge-shaped beam, 20–23 px at the stem, tapering. The same beam appears in No. 1 *Hime-matsu* on frame 22 ("ha–ru go-to": B–A beamed, then three quarters), where the bar total forces eighths. No augmentation dots are present.
- **Bar 13.** The old-style quarter rest (a mirrored-hook glyph) is read as a quarter rest; it is the only value that completes the common-time bar.
- **Every bar sums to 4 quarters.** The generator rejects any bar that doesn't.

## Verification with KeyFlow's code
`sakura_check.ts` imports `parseMusicFile`, `createLesson` and `songSchema` straight from the repo, which was not modified.
- **Import:**
  - `sourceType: musicxml`, recognition `parsed`. The only warning is "No opening tempo. Playback starts at 120 BPM."
  - One track, "Melody (right hand)", with `hand: right` (from the part name). All 50 notes are assigned to the right hand; there is one rest.
  - 14 measures, all 4 beats, with no meter mismatches.
  - The key reads "0 fifths (none)" (see below).
- **Notes vs the table:** all 50 parsed notes match an independent expectation table on measure, onset, duration and MIDI pitch. There are 0 mismatches.
- **Wait mode** (`hand: 'right'`): 50 gates in order (A4 A4 B4 A4 A4 B4 A4 B4 …). It ends `COMPLETED` with 50 correct and 100% accuracy.
- **Continuous mode:**
  - A perfect timed performance with full-length holds ends `COMPLETED` at 100%, with 0 wrong, 0 missed and 0 mistakes. The `hand: 'melody'` option gives the same result.
  - Playing one wrong note (C5 instead of B4 in bar 3) is graded as a bar 3 `pitch` mistake (expected 71, played 72) plus a `miss`, at 96.1% accuracy. So the evaluator does discriminate.

## Editorial decisions and concerns
- **Key label.** The print has no key signature and the melody ends on E, so the file declares `<mode>none</mode>`. KeyFlow therefore shows **"0 fifths (none)"** rather than the misleading "C major" it would infer otherwise. The content owner may want a friendlier catalogue label.
- **Tempo.** None is printed, so playback uses KeyFlow's default of 120 BPM. A slower learning tempo is the catalogue's choice.
- **Kept for display only:** the printed slurs over the eighth pairs (bars 4, 6, 8, 10, 14) and the system breaks (before bars 5 and 10). They don't affect practice.
- **No ambiguities left open.** Every pitch and duration was confirmed against the frames. The only interpretive readings, the wedge beams as eighths and the bar 13 rest, are fixed by the meter and the book's own usage.

Status: **reviewed, verified melody transcription**. Not a draft.
