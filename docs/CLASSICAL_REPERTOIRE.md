# KeyFlow classical repertoire

What classical and public-domain piano music KeyFlow can play today, where each file came from, what is **not** playable and why. Everything here is generated from, and checked against, [`content/catalogue.json`](../content/catalogue.json) and [`content/licensing-manifest.json`](../content/licensing-manifest.json) by `tools/content/`. Rights rules are in [CONTENT_LICENSING.md](CONTENT_LICENSING.md); formats are in [KEYFLOW_REPERTOIRE_CATALOGUE.md](KEYFLOW_REPERTOIRE_CATALOGUE.md).

## Numbers

| | Count |
|---|---|
| Classical catalogue entries (`category: classical`) | 69 |
| of which playable (at least one bundled arrangement) | 59 |
| of which catalogue-only (user import required) | 10 |
| Classical playable arrangements by level (1 / 2 / 3 / 4 / 5 / 6) | 1 / 5 / 22 / 21 / 15 / 10 |
| Songs in the `classical-essentials` collection | 59 (49 playable, 10 import-only) |

Two new L6 Mutopia piano files also appear on the Anime shelf through *Your Lie in April*: Chopin's [Revolutionary Étude](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=743) and [Ballade No. 1](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1959). The Ballade uses the MIDI's meter changes (264 bars), not a single extrapolated opening meter.

Classical Romantic pieces such as the Chopin nocturne and the Debussy suite also appear in `romantic-piano` or `emotional-piano`. The brief's twelve classical priorities plus *Ode to Joy* are listed below with their exact state. "Playable" means a parsed, verified file is bundled; catalogue metadata is never counted as playable.

## The brief's classical priorities

| Piece | Song id | State | Arrangements (id suffix, level) | Source and licence |
|---|---|---|---|---|
| Canon in D, Pachelbel | `pachelbel-canon-in-d` | Playable, levels 2–4: a 57-bar piano arrangement of the canon (L4) and two short easy settings (13 and 11 bars). No complete original-texture version | `--l2-melody-right-hand` (L2, right hand), `--l2-bass-line` (L2, left hand), `--osl-easy-piano` (L3), `--noctave-easy` (L3), `--noctave-piano` (L4) | Open Score Library easy-piano arrangement, CC0 1.0, and the two L2 KeyFlow derivations of it; Noctave piano and easy arrangements after Mutopia 2047, **CC BY 4.0** (credit required) |
| Für Elise, Beethoven | `beethoven-fur-elise-woo-59` | Playable, levels 3 and 5 | `--l3-theme-a` (L3), `--osl-main-theme-easy` (L3), `--score` (L5) | Mutopia 931, public domain (typesetter Stelios Samelis); Open Score Library main theme, CC0 1.0; the L3 theme-A file is a KeyFlow derivation of the Mutopia file |
| Moonlight Sonata, 1st movement | `beethoven-moonlight-sonata-op-27-2` | Playable, level 5 only | `--score` (L5) | Mutopia 276 (typesetter Stewart Holmes), **CC BY-SA 2.5** |
| Clair de Lune, Debussy | `debussy-clair-de-lune` | Playable, level 5 only | `--score` (L5) | Mutopia 1778 (typesetter Keith OHara), public domain |
| Gymnopédie No. 1, Satie | `satie-gymnopedie-no-1` | Playable, levels 2–4 | `--l2-melody` (L2), `--l3-two-hands` (L3), `--score` (L4) | Mutopia 37 (typesetter Evin Robertson), public domain; L2 and L3 are KeyFlow derivations |
| Nocturne Op. 9 No. 2, Chopin | `chopin-nocturne-op-9-no-2` | Playable, level 5 only | `--score` (L5) | Mutopia 1590 (typesetter Renato Biolcati Rinaldi), **CC BY-SA 3.0** |
| Turkish March, Mozart | `mozart-rondo-alla-turca-k-331` | Playable, levels 3 and 6 | `--noctave-easy` (L3, the refrain only), `--score` (L6) | Noctave easy version, CC0 1.0; Mutopia 108 (typesetters Rune Zedeler and Chris Sawer), public domain |
| Prelude in C Major, Bach | `bach-prelude-in-c-major-bwv-846` | Playable, levels 3 and 4 | `--noctave-easy` (L3, bars 1–11 and 32–35 only), `--score` (L4) | Noctave easy version, CC0 1.0; Mutopia 5 (typesetter Tobias Erbsland), public domain |
| Waltz in A Minor, Chopin | `chopin-waltz-in-a-minor` | **Catalogue only** | none | No piano edition was both verified and accurate in KeyFlow. A PDMX/MuseScore CC0 upload and the Noctave CC0 edition are held, both because the app drops their grace notes (see [PDMX piano subset](#pdmx-piano-subset-musescore-uploads) and [Noctave editions](#noctave-editions)) |
| The Entertainer, Joplin | `joplin-the-entertainer` | Playable, levels 3, 5 and 6 | `--noctave-easy` (L3, introduction and first theme only), `--score` (L5), `--ie-live-2007` (L6, live) | Noctave CC0; Mutopia 263 (Chris Sawer), public domain; [IE's 2007 performance](https://commons.wikimedia.org/wiki/File:The_Entertainer_-_Scott_Joplin.mid), PD-self |
| Liebestraum No. 3, Liszt | `liszt-liebestraum-no-3` | Playable, level 4 only, as an easy version of the theme, last verse and ending (29 bars, not the whole piece) | `--noctave-easy` (L4) | Noctave easy version after the Kistner edition, CC0 1.0. Complete-piece candidates (Noctave, PDMX/MuseScore, piano-midi.de) are held |
| Hungarian Dance No. 5, Brahms | `brahms-hungarian-dance-no-5` | **Catalogue only** | none | No verified complete piano edition; the PDMX lead is a 16-bar fragment and is rejected |
| Ode to Joy, Beethoven (brief section 7) | `ode-to-joy` | Playable, levels 1–3 | `--l1-melody` (L1), `--l2-bass-line` (L2, left hand), `--l3-two-hands` (L3), `--osl-easy-piano` (L3) | KeyFlow derivations of a public-domain Mutopia SATB file; Open Score Library easy piano, CC0 1.0 |

Ten of the twelve have a real file. *Liebestraum* has only the 29-bar easy version, which its title says. Two (Waltz in A minor, Hungarian Dance No. 5) have no file, and the app must show **Import Arrangement** for them, never **Play**.

The two share-alike pieces (Moonlight, Nocturne) are bundled byte for byte, with attribution. Their manifest permissions are `allowed_with_conditions` for commercial use, redistribution and modification: the attribution text and licence link must be shown wherever the file is shared, and any adaptation must carry the same or a compatible licence. KeyFlow does not derive simplifications from them: `tools/content/derive.ts` refuses any non-public-domain, non-CC0 source and the verifier re-checks that. That is why neither has a level 1–4 version.

The two Noctave Canon files are **CC BY 4.0** and are also bundled byte for byte. Their permissions are `allowed_with_conditions`: wherever a file is shared, show the credit "Noctave, d’après Michael Fischer v. Mollard / Mutopia Project, CC BY 4.0", the Noctave edition link and the licence link. The four Noctave easy versions are CC0 1.0. KeyFlow derives nothing from any Noctave file.

Every arrangement in `catalogue.json` has a `sourceUrl`: the Mutopia, Open Score Library or Noctave piece page, the Wikimedia Commons file page, the Internet Archive record or the National Diet Library item. For a KeyFlow derivation it is the page of the file it was derived from (for the two Canon L2 files, the Open Score Library Canon page), because KeyFlow's own file has no publisher page.

## Canon in D

The brief asks for five Canon levels: very easy melody, easy right hand, beginner with a left hand, chords and arpeggios, and a full arrangement. Levels 2 to 4 exist; level 1 and a complete original-texture version do not.

| Level asked for | State |
|---|---|
| Very Easy (L1) melody | **Not offered.** The melody spans 19 semitones, over the 12-semitone cap for level 1 (one hand, single notes, at most an octave, tempo at most 80). The file was first named `--l1-melody` and was renamed to level 2 before release (`pachelbel-canon-in-d--l2-melody-right-hand`). No fake level-1 file exists. |
| Easy (L2) right hand | `pachelbel-canon-in-d--l2-melody-right-hand`: 33 notes, tempo 60, MIDI 59–78 |
| Easy (L2) left hand | `pachelbel-canon-in-d--l2-bass-line`: 25 notes, tempo 66, MIDI 42–50 |
| Beginner (L3) both hands | `pachelbel-canon-in-d--osl-easy-piano`: 83 notes, 13 bars, 72 BPM, MIDI 42–78. Or `pachelbel-canon-in-d--noctave-easy`: 91 notes, 11 bars, 56 BPM, MIDI 42–81. Both have two staves. |
| Intermediate (L4) chords and arpeggios | `pachelbel-canon-in-d--noctave-piano`: 963 notes, 57 bars, 56 BPM, MIDI 42–86, two staves. All 57 bars of the canon arranged for one piano. The right hand plays the first violin, joined by the second violin in bars 5 to 8; the left hand plays the bass and its fifth. The other violin lines are otherwise left out, the repeated sixteenths of bars 31 to 34 are written as eighths, and the gigue is not included. |
| Advanced (L5) full arrangement | **Not available.** No lawfully usable piano score that keeps all three violin lines was found. The Noctave arrangement covers the whole canon but leaves out two of the three violin lines, so it is labelled an arrangement, not the full piece. |

### Sources considered

| Source | Verdict | Reason |
|---|---|---|
| Open Score Library, [Canon in D (easy piano)](https://musicnotesdir.com/piece/canon-in-d-easy-piano/) | **Used** | The piece page and the MusicXML header (`?rev=069d644aa9f8`) both name Open Score Library as arranger and state CC0 1.0. The file has two staves and 72 BPM. The operator is not individually named, so the CC0 claim rests on those two statements; see the limits below. |
| Noctave, [Canon en ré](https://noctavepiano.com/en/sheet-music/pachelbel-canon/) and [Canon en ré (version facile)](https://noctavepiano.com/en/sheet-music/pachelbel-canon-facile/) | **Used** | Piano arrangements by Noctave after Mutopia 2047, checked against Max Seiffert's edition (Kistner & Siegel, 1929). The English page and the file's own `<rights>` both say CC BY 4.0 with the same credit. See [Noctave editions](#noctave-editions). |
| Mutopia 2047 (Michael Fischer v. Mollard, CC BY 4.0) | Not bundled; used through Noctave | A setting for three violins and cello, not piano, so it is not bundled itself. It is the source both Noctave arrangements credit, and its CC BY 4.0 allows that adaptation. |
| Mutopia 1700 | Rejected for Canon | A string setting, not piano. |
| LaDoger `pachelbel_canon_d.mid` | Rejected | Byte-identical to the Mutopia 2047 strings MIDI (SHA-256 `953b73e2…cbc1`, per the source-research session), so not an independent piano source. |
| musicnotesdir `domain-canon-in-d` and the musetrainer repository scores (`Canon_in_D.mxl`, `Canon_in_D_3.mxl`, `Canon_in_D_easy.mxl`) | Rejected | The slug prefix `domain-` is a MuseScore upload mirrored from the musetrainer repository, which has no licence file, so the origin and permission of each upload cannot be verified. |
| PDMX piano subset, MuseScore score 5586894 ("Arranged by Melanie Dean", 49 bars) | Held | The arranger's CC0 waiver appears only in the PDMX index and was not confirmed independently. See [PDMX piano subset](#pdmx-piano-subset-musescore-uploads). |

### What the Canon files are, and are not

* The OSL L3 file is a simplified easy-piano arrangement. It is **not** an original piano edition of the piece and must never be labelled one. The attribution and the `usageLimits` in its provenance record say so. Its catalogue `kind` is `full-score` only because it is the complete file as Open Score Library supplied it; the simplification is the publisher's.
* The two L2 files are mechanical derivations by `tools/content/derive.ts` from the CC0 file (recipes in `content/sources/derivations.json`). `rightsStatus: "original"`, `kind: "simplified"`, `license: null`. KeyFlow has not applied a licence to them; that is the repository owner's decision. The source being CC0 means nothing restricts that choice.
* The OSL L3 file and the two L2 files all come from one 13-bar easy-piano setting. That is not the full piece: the complete canon and its variations are not in it, and no claim is made about which bars of Pachelbel's original the setting follows.
* The two Noctave files are a separate source. The L4 file covers all 57 bars of the canon but is a piano reduction, not Pachelbel's three-violin texture; the L3 file is an 11-bar easy version. Their titles say this, their `scope` field gives the detail, and their `usageLimits` forbid calling them original or complete editions. Their catalogue `kind` is `full-score` because each is the complete file Noctave supplied.

## Progressive paths for other pieces

| Piece | Path a learner can follow today |
|---|---|
| Canon in D | Right-hand melody or bass line (L2) → OSL 13-bar or Noctave 11-bar easy version (L3) → Noctave 57-bar arrangement (L4) |
| Für Elise | CC0 main theme (L3) or the KeyFlow theme-A derivation (L3, 41 notes, tempo 54) → the full Mutopia score (L5, 905 notes) |
| Gymnopédie No. 1 | Right-hand melody (L2, 82 notes, 60 BPM) → both hands (L3, 129 notes) → the full Mutopia score (L4) |
| Ode to Joy | Right-hand melody (L1) → left-hand bass line (L2) → both hands (L3 derivation, or the CC0 easy-piano file at L3) |
| Prelude in C | Noctave easy version of bars 1–11 and 32–35 (L3, 117 notes, 72 BPM) → the full Mutopia score (L4, 549 notes) |
| The Entertainer | Noctave easy introduction and first theme (L3, 142 notes, 100 BPM) → the full Mutopia score (L5, 2,621 notes) → live timing without a metronome (L6, 2,655 notes) |
| Turkish March | Noctave easy refrain (L3, 165 notes, 112 BPM) → the full Mutopia score (L6, 1,614 notes). Nothing in between. |
| Liebestraum No. 3 | Noctave easy version (L4, 319 notes, 100 BPM) only; no complete score |
| Clair de Lune, Moonlight, Nocturne | Original score only; no simplified versions exist, so these are not beginner starting points |

## Sources and files outside Mutopia

### Open Score Library (CC0 easy-piano)

Eight arrangements were bundled: Canon in D, Für Elise (main theme), Ode to Joy, Twinkle Twinkle Little Star, Amazing Grace, Jingle Bells, Silent Night and Frère Jacques. For each, the piece page and the MusicXML header were read and both had to say CC0 1.0 and name Open Score Library as arranger (`tools/content/fetch-osl.mjs`; the hashes are in `content/sources/osl-lock.json`). Other OSL easy-piano slugs exist and have not been fetched (for example `joy-to-the-world`, `hot-cross-buns`, `mary-had-a-little-lamb`, `london-bridge`).

Limits: the operator is not named, the CC0 dedication is a site statement that cannot be independently confirmed, and nothing here is legal advice. If a rights holder objects, remove the arrangement folder and its seed entry and rebuild.

### Noctave editions

Six piano editions from [Noctave](https://noctavepiano.com/) were added on 2026-12-26. Only the score files are used. The [legal notice](https://noctavepiano.com/en/legal-notice/) (last updated November 6, 2026) says each catalogue score file "keeps its license (CC0, CC BY or CC BY-SA) and attribution", and that the reservation on the rest of the site "does not apply to the components and content under free licences". Noctave's app, artwork, recordings and page text stay reserved and are not used.

`tools/content/fetch-noctave.mjs` fetches each pick in `content/sources/noctave-picks.json` over HTTPS, one request at a time. It refuses a file unless:

* the legal notice still contains both quoted statements;
* the English piece page and the first `<rights>` line of the MXL file state the same licence and, for CC BY, the same credit;
* the page says the arrangement was written for Noctave, and the file names Noctave as arranger;
* the bar count, staves and tempo match the pick.

It keeps the MXL file byte for byte and records hashes of both the file and its root `score.musicxml` in `content/sources/noctave-lock.json`.

| Arrangement id | Level | Licence | Page | File (bytes, SHA-256) | What it covers |
|---|---|---|---|---|---|
| `pachelbel-canon-in-d--noctave-piano` | 4 | CC BY 4.0 | [pachelbel-canon](https://noctavepiano.com/en/sheet-music/pachelbel-canon/) | 4,701, `9efed886ae050510711ebab9ccdd26b7d858e4ed630c28670e7174c84c73a077` | All 57 bars of the canon for one piano: the first violin over the bass and its fifth (see [Canon in D](#canon-in-d)). 56 BPM. |
| `pachelbel-canon-in-d--noctave-easy` | 3 | CC BY 4.0 | [pachelbel-canon-facile](https://noctavepiano.com/en/sheet-music/pachelbel-canon-facile/) | 2,284, `a95c960bd12a9c1ec9c437462f6a764476f18f37adf598cf90d174fc91b22c38` | An 11-bar easy two-hand version. 56 BPM. |
| `liszt-liebestraum-no-3--noctave-easy` | 4 | CC0 1.0 | [liszt-reve-d-amour-3-facile](https://noctavepiano.com/en/sheet-music/liszt-reve-d-amour-3-facile/) | 3,459, `a20c89180bd6c656b6a89b2c6fde709b9aec420a9be3575e4c368ad63c96c584` | Theme (bars 0–14), last verse (69–78) and ending (84–87) after the Kistner edition (ed. C. Beving, c. 1903). Pickup plus 28 bars, 100 BPM, pedal marks. No middle sections, no cadenzas. |
| `bach-prelude-in-c-major-bwv-846--noctave-easy` | 3 | CC0 1.0 | [bach-prelude-bwv846-facile](https://noctavepiano.com/en/sheet-music/bach-prelude-bwv846-facile/) | 2,260, `2e3be870bf12a0c1d9b70315a37801f7ca8b9f5692f699ee83ed99ce94782047` | Bars 1–11 and 32–35, simplified. 15 bars, 72 BPM. |
| `joplin-the-entertainer--noctave-easy` | 3 | CC0 1.0 | [joplin-the-entertainer-facile](https://noctavepiano.com/en/sheet-music/joplin-the-entertainer-facile/) | 2,540, `6ffd9c989d5e9a4e67b6e329050061cbf9a23878414094a303bd5677d3371d41` | Introduction and first theme, simplified. 19 bars, 100 BPM. |
| `mozart-rondo-alla-turca-k-331--noctave-easy` | 3 | CC0 1.0 | [mozart-marche-turque-facile](https://noctavepiano.com/en/sheet-music/mozart-marche-turque-facile/) | 2,469, `46b1cc87ee0799e9baa6251292ae61de94aa1e9d2996fae0015281ec0f821340` | The refrain (bars 0–24), simplified. Pickup plus 24 bars, 112 BPM. |

**Where each edition comes from:**

* The two Canon files are arrangements after Mutopia 2047 (Michael Fischer v. Mollard, three violins and cello, CC BY 4.0), checked against Seiffert's 1929 edition. CC BY 4.0 allows that adaptation. Both Noctave pages say "no note changed from the source".
* The Liszt file is after the public-domain Kistner edition. Its `<rights>` line also links MuseScore score 1578986, the transcription Noctave says it read against Kistner.
* The Bach, Joplin and Mozart files were written for Noctave "without starting from an existing edition" (the publisher's description). They are Noctave's own simplifications, not any composer's text.

**What the app reads in these files:**

* The tempo is the file's own metronome mark. Levels are computed by KeyFlow, not taken from Noctave.
* The fingering in the files is Noctave's; KeyFlow adds none.
* None of the six has grace notes, ornaments, repeats, endings or octave-shift marks. Two (Liszt, Mozart) open with a pickup and raise no meter warning.
* Each is a two-staff `.mxl` file parsed natively, giving one track with `hand: "both"` and per-note `staff` and `hand`.

Every Noctave record has `source.kind: "noctave"` and a catalogue `scope` sentence, and its title states its extent. Every `usageLimits` list forbids calling the file an original or complete edition and says only the MXL file is licensed. The two CC BY files carry the exact credit plus edition and licence links in `attribution.text`, and their permissions are `allowed_with_conditions`. The four CC0 files have unconditional permissions.

Two Noctave files were checked and **held**:

* **Full *Rêve d'amour* No. 3** (`liszt-reve-d-amour-3.mxl`, 29,785 bytes, SHA-256 `06a64ab5365bb78ca8de44fe807abd5a2ca4ac7a104d34ab2439003d59636701`, CC0). It writes the two cadenzas as the same five over-full bars as MuseScore 1578986 (bars 26, 27, 61, 62 and 63). KeyFlow flags these as `meterMismatch`, so the file is not bundled.
* **Chopin, Waltz in A minor B.150** (`chopin-valse-b150.mxl`, 5,035 bytes, SHA-256 `624e1279e49f2024051545624d6a84192347f67e3ba977735dfc4e6a0899e0c0`, CC0). It is transcribed note by note from the 1860 Maho print (BnF scan): 81 bars, 878 timed notes, 42 grace notes and 6 ornaments. The app does not time grace notes, so it would play a reduced melody under the full piece's name. No "without ornaments" practice version was made, because removing the grace notes changes the melody and was not reviewed against the print. Its four `octave-shift` marks are not a problem. MusicXML encodes sounding pitch, and `octave-shift` only moves the printed position. Bar 21, for example, encodes E4 to C7 under a `type="down"` 8va line, and KeyFlow plays the encoded pitch with no extra transposition, as the MusicXML specification intends.

Limits: CC0 and CC BY are Noctave's own statements on its pages and in its files; no legal review was done. The server's `Last-Modified` for all six files is 2026-12-26 09:11:36 GMT. If Noctave withdraws or changes a licence, refetching with `--force` fails closed and the arrangement should be removed.

### KeyFlow transcriptions of public-domain prints

Three reviewed KeyFlow transcriptions of printed scores are bundled. Two come from scans held by the Internet Archive: both records carry Public Domain Mark 1.0, and the Duff scan is a University of Toronto Music Library copy. These two have `source.kind: "internet-archive-scan"`. The third, *Sakura Sakura*, is a traditional Japanese song rather than classical repertoire. It comes from two page frames of a National Diet Library item marked PDM and has `source.kind: "ndl-scan"`. All three are labelled `kind: "transcription"`, `rightsStatus: "original"`, `license: null`. They are **not** published editions, not CC0, and no licence has been applied to them.

| Piece | Arrangement id | Level | What it is |
|---|---|---|---|
| *The Montreal Bazaar Waltz*, Alexander Duff (1833) | `duff-montreal-bazaar-waltz--keyflow-transcription` | 5 | Full transcription, both staves, repeats: 749 attacks, 120 quarter beats. No printed metronome mark, so 120 BPM is the app default. |
| *Alouette*, 1929 Lucerne-in-Quebec piano arrangement | `alouette--keyflow-1929-piano` | 4 | Both-hands accompaniment, one pass of 19 bars (4/4, G major, last bar 3 beats, 75 quarter beats), 297 notes. No vocal staff, no cumulative verses. Separate from the 2023 CC0 right-hand melody `alouette--commons-cc0-melody-rh`. Its default tempo is also 120. |
| *Sakura Sakura*, No. 2 「櫻」 of 箏曲集 *Sōkyokushū* (Ministry of Education Music Investigation Committee, October 1888), NDL [info:ndljp/pid/857651](https://dl.ndl.go.jp/info:ndljp/pid/857651), frames R0000022–23 | `sakura-sakura--keyflow-1888-melody-rh` | 3 | The printed song line as a right-hand melody: 50 notes in 14 bars of 4/4 (56 quarter beats), B3–C5, with a quarter rest opening bar 13. No koto part, no lyrics, no koto postlude. The file's key signature is no sharps or flats (`"0 fifths (none)"`), and no major key is forced on the song's scale. No printed tempo, so 120 BPM is the app's fallback, not a marking. Its notes are level 2 material, but that tempo is above the level 2 limit of 100, so it is level 3. |

The Internet Archive scans, their SHA-256 and SHA-1 values (the SHA-1 matches the Internet Archive record), the reviewer's notes on what is not encoded (ornaments, articulations, tie interpretation) and the public-domain basis are in `content/sources/raw/`, `content/sources/review/` and the manifest's `scanSources`. For *Sakura Sakura* the same folders hold:

* both IIIF frames as JPEGs;
* the IIIF manifest, the NDL item record and the OAI record;
* the reviewer's notes.

Their SHA-256 and sizes are locked in `content/sources/ndl-transcriptions.json`, together with the reviewed bar-by-bar melody that the verifier compares note for note.

The Public Domain Mark is the digitising library's statement about its printed copy. It is not a licence and not a worldwide copyright clearance, and the manifest does not present it as one: the scan's permissions under `provenance.underlyingSource.sourcePermissions` are `allowed_with_conditions` with `clearance: "not_independently_established"`, and the conditions say what was not established. For the Duff waltz, the composer's dates are not recorded, so its status under life-plus-years rules outside the United States rests on the 1833 publication date and the library's mark. For the 1929 *Alouette*, the arranger of the piano part is not named, so the arrangement's copyright term outside the United States was not independently established. For *Sakura Sakura*, the NDL item record says rights `pdm` with `internet` permission, and the IIIF manifest and OAI record say PDM. The NDL's reuse terms ask for the NDL to be credited, and the file's attribution and restrictions carry that credit. The print's status outside Japan was not independently established beyond its 1888 date and the NDL's mark. The KeyFlow transcriptions themselves keep `owner_decision` permissions.

## Sources that were not used

| Source | Why |
|---|---|
| musetrainer `library/scores/*.mxl` (Waltz in A minor, Liebestraum, Hungarian Dance No. 5, three Canon files) and the matching `domain-*` pages | The repository has no licence file and the files are mirrors of MuseScore uploads. Origin and permission are unverifiable, so they are rejected rather than assumed free. |
| LaDoger music-library `pachelbel_canon_d.mid` | A copy of a Mutopia strings file (see above). |
| IMSLP *Sakura Sakura* (Yokoyama), piano MIDI #288248 (CC BY 3.0) and PDF/ZIP #480023–4 (CC BY-SA 4.0) | A genuine Japanese folk lead, listed on the IMSLP page, but IMSLP redirected the file request to a bot check (`/friendlytest.html`), which was not bypassed. No file was fetched, hashed or bundled, and the notes were not recreated. IMSLP stays a research-only source on `sakura-sakura`. The song now plays from the separate 1888 NDL melody transcription (above), which is not the Yokoyama setting and not the koto piece *Sakura-Miyotote*. |
| Mutopia MIDI for Waltz in A minor, Liebestraum No. 3 and Hungarian Dance No. 5 | No Mutopia piano edition of those pieces was found. |
| PDMX piano subset: Liszt 1578986, Chopin 5551642, Canon 5586894, Brahms 6170806 (held) and Brahms 5129016 (rejected) | See below. No score from this source is bundled. |
| piano-midi.de, Bernd Krüger, *Liebestraum* No. 3 MIDI (held) | See [piano-midi.de](#piano-midide-bernd-krüger). |
| Noctave full *Rêve d'amour* No. 3 and Chopin B.150 (held) | See [Noctave editions](#noctave-editions). |

### PDMX piano subset (MuseScore uploads)

Reviewed on 2026-12-26 at the coordinator's request. The source is [PLAZMAMA/pdmx-piano](https://github.com/PLAZMAMA/pdmx-piano/tree/0e7a52ae95b4eecf4a8d120c841c69f2a17d9a7d) at commit `0e7a52ae95b4eecf4a8d120c841c69f2a17d9a7d`, `index.json` (1,797,025 bytes, SHA-256 `23e7a9cc652d2a315f0f638982a9ec81b37bd83e790001679c7da293d8c69564`, 5,668 rows).

**What the source does and does not grant:**

* The repository has no licence file.
* Its README says only the selection and index are CC0, and that each file keeps its uploader's licence.
* PDMX itself ([Zenodo 15571083](https://zenodo.org/records/15571083), v9) is a CC BY dataset of MuseScore uploads. It reports that 31,221 songs (12.29%) have a public MuseScore licence that disagrees with the file's internal copyright data. Those songs are flagged `license_conflict`, and PDMX recommends its `no_license_conflict` subset.
* Neither the index nor the dataset licence grants rights in any individual score.

**How the files were checked:**

* Four files were fetched one at a time from the pinned commit; nothing was bulk-downloaded.
* Each was parsed with the app's own `parseMusicFile`.
* The Liszt, Chopin and Canon files are MuseScore 3.6.2 re-exports dated 2025-01-14 (PDMX's conversion).
* None of the four has a `<rights>` element, so the only licence evidence is the MuseScore score page.
* musescore.com answered direct requests with HTTP 403. That was not bypassed. The page text below comes from search-engine copies of the pages.

| Lead | File | Permission evidence | What KeyFlow's parser and a read of the file found | Decision |
|---|---|---|---|---|
| Liszt, *Liebesträume* S.541 No. 3, score [1578986](https://musescore.com/mooing/scores/1578986) by mooing (index: `cc-zero`, 28 ratings) | `scores/0/10/QmaAG3NLLT2ifXM5xTxJDTZYrzF7ZMUnxkuUikVLLb6VyR.mxl`, 34,705 bytes, SHA-256 `58bef41f26d21e689d1f2c1b17bcc07748fee79d3029e34beac517fb617a9694` | The page copy (crawled 2026-12-24) shows "License: Creative Commons copyright waiver", 88 measures, uploaded 2016-01-01. The [Noctave edition](https://noctavepiano.com/partitions/liszt-reve-d-amour-3/), a CC0 edition made from this upload, records that its project checked the CC0 licence on the page on 2026-10-08. The upload does not say which printed edition it was typeset from. | 88 bars in 6/4; keys A♭, B, C, A♭; 1,907 notes on two staves (1,141 upper, 766 lower); 20 octave shifts; no repeats. The two cadenzas are written as five over-full bars: bars 26, 27, 61, 62 and 63 hold 15, 21, 24, 24 and 12 quarter beats against 6. KeyFlow flags these as `meterMismatch`, and the verifier rejects that. The parser also warns of incomplete ties. The file has only three dynamics (p, f, ff) plus 27 hairpins, and direction typos ("con affento", "semrpe string."). Noctave's edition corrects four notes of this upload against the Kistner edition, so the upload has known pitch errors. | **Held.** It is not accurate as supplied. Its cadenzas cannot be played correctly in KeyFlow without re-barring, which would turn it into a KeyFlow edit rather than the published file. |
| Chopin, Waltz in A minor B.150, score [5551642](https://musescore.com/colorsofsound1/scores/5551642) by colorsofsound1 (index: `cc-zero`, 58 ratings) | `scores/3/29/QmdKexEC1RtbrJmgpxrcWmFau7mp4q3EqCBHfB7KRVfNH9.mxl`, 9,527 bytes, SHA-256 `788bea3a62af9cb43e9055cde206f829aae5d88dcf01d7de0e93170b11c9f40c` | The page copy (crawled 2026-12-23) shows "Creative Commons copyright waiver" and the uploader's note "This music belongs to the Creative Commons e.g. public domain." The composition was published in 1860 by Maho (attributed to Charlotte de Rothschild) and reattributed to Chopin in 1955 (*La Revue musicale*). The uploader does not say which edition the notes, pedalling and fingering were taken from. | 57 written bars including the pickup, unfolding through 4 repeat marks to 81 played bars; 3/4, A minor; 878 notes (350 upper, 528 lower); no `meterMismatch`. The parser drops all 24 grace notes ("Grace notes are not timed practice events"). The file has one dynamic (mp), one tempo word (Allegretto) and no work title. It was not compared note for note with a public-domain print. | **Held.** The grace notes belong to the melody. Without them it would be a reduced version presented as the full piece. |
| Pachelbel, Canon in D, score 5586894 by "Miss Melly Dean" (index: `cc-zero`, 0 ratings) | `scores/5/22/QmfGsYgWVf1Dut8LcZoii3uMkUoRpzwuoq3KrrJW9pPmYS.mxl`, 10,728 bytes, SHA-256 `0d7a50cc03d5787a9efbe238e14d045133e5c6a929aabc3a3d2a34292b2299d1` | The file credits "Johann Pachelbel, Arranged by Melanie Dean", so it is a named arranger's arrangement. No copy of the page was found, so the arranger's waiver rests only on the index. | 49 bars in 4/4; 815 notes; no `meterMismatch`; one dynamic (f). | **Held** until the arranger's waiver is confirmed independently of the index. Even then it would be labelled an arrangement, not Pachelbel's piece. |
| Brahms, Hungarian Dance No. 5, score 5129016 by Zhang de (index: `cc-zero`, 0 ratings) | `scores/3/0/Qmd129e6mmy5t3eJP8DdJFw2SqESim6nnQnyobtV9ZFvmS.mxl` (not fetched) | The index entry only. | Reported by the coordinator as 16 bars of an unidentified arrangement, not the complete dance. | **Rejected.** |
| Brahms, Hungarian Dance No. 5, score 6170806 by PDScores, indexed under "21 Hungarian Dances WoO 1" (index: `cc-zero`, 0 ratings) | `scores/17/0/QmZ1qBZMSQgS2kxTEPFhG8vgskcJMtMCPd7umwvjjCDgP4.mxl`, 20,204 bytes, SHA-256 `7ab00fd7dd18b04d605325b26b5a853130a2b565c2cfd3e8c4f3c1d75f49918d` | The index entry and search-engine copies only; the MuseScore page answered HTTP 403. A search copy of the uploader's page reportedly describes the piece in F♯ minor, which does not match this file. vivace-music.org ties a CC0 adaptation to the same score id, but that is a different file and was not used. | The file has the work title "Hungarian Dance No. 5 in G Minor", the credit "Intermediate" and no `<rights>` element. 102 written bars unfold to 142 played bars in 2/4. The tempo mark is 130. Its key signatures (two flats, one sharp, two flats, with no mode) make the parser report "Bb major", and it warns "Some parts disagree on tempo, key or meter". The parser drops 2 grace notes. There are 30 dynamics. | **Held.** It is an "Intermediate" arrangement by an unnamed arranger, not Brahms's text. The waiver is not on any page read directly, and which version the page describes is unclear. |

The index also lists other uploads of the same works: Liszt 4467446 (Didier RAZON) and 6282292, and Chopin 4991265 and 6237086. They were not reviewed.

**What independent QA would need before any MuseScore or PDMX upload is accepted:**

1. Licence evidence for the file itself, recorded per file:
   * the MuseScore page's licence line, uploader and capture date, read from the page, not from the index;
   * that score's PDMX `license` and `license_conflict` values, read from its own row, not bulk-downloaded.
2. A lock entry for the exact file: path at the pinned commit, MuseScore score id, byte count and SHA-256.
3. A note-by-note comparison with a named public-domain print (for example an IMSLP scan of the Kistner Liszt, or the 1860 Maho Chopin), with every difference written up as for the Duff and *Alouette* reviews.
4. App checks:
   * no `meterMismatch` (cadenzas);
   * grace notes either absent or the omission accepted and documented;
   * repeats and endings unfold to the printed form;
   * in `octave-shift` passages, the encoded `<pitch>` is the sounding pitch (MusicXML puts the shift in the printing only), so compare the encoded notes with the print's sounding notes and check that nothing transposes them a second time;
   * the staves pass the register check;
   * title and composer metadata are correct.
5. Build and verifier support:
   * a new `source.kind` (for example `musescore-cc0-upload`) handled in `PERMISSION_RULES` with a `cc0` basis;
   * `sourceUrl` set to the MuseScore page;
   * the uploader and any named arranger credited separately from the composer;
   * a `usageLimits` line saying it is a user typesetting, not a critical edition.

### piano-midi.de (Bernd Krüger)

Reviewed on 2026-12-26 at the coordinator's request. This is the *Liebestraum* No. 3 MIDI listed on [piano-midi.de/liszt.htm](http://piano-midi.de/liszt.htm).

**Permission.** The site's [copy.htm](http://piano-midi.de/copy.htm) allows the files to be used and adapted under [CC BY-SA 3.0 Germany](https://creativecommons.org/licenses/by-sa/3.0/de/deed.en), which permits commercial sharing and adaptation on these conditions:

* credit "Bernd Krueger" with the source URL;
* say if the file was changed;
* distribute or play the file, or an adaptation, in public only under identical licence terms (share-alike).

[faq.htm](http://piano-midi.de/faq.htm) says the files are step-sequenced interpretations, not recorded live.

**File.** `http://piano-midi.de/midis/liszt/liz_liebestraum.mid` (the site has no HTTPS):

* 21,713 bytes, SHA-256 `4012432ff9712bfb6fad64c37d2ca973ae4ef57181183676d15b618642d990c3` (git blob `ccc5266ba373103e1d47a0a09f27d39bfece1ec0`);
* format 1, edition 2014-03-02, embedded "© 2005 Bernd Krüger";
* tracks "Piano right" (1,104 notes), "Piano left" (784 notes) and a pedal track (220 sustain events);
* 970 tempo events, from 23 to 192 BPM;
* meters 6/4, 12/4, 8/4, 6/4, 12/4 and 6/4.

KeyFlow's parser reads 89 measures with no `meterMismatch`.

**Comparison with the Noctave full edition** (after Kistner), metered sections only:

* The notes match 98.6%, 97.4% and 92.9% in the three sections.
* Section A has about 5 pitch differences.
* Section B leaves out 19 octave doublings.
* Section C has about 10 differences.
* Onsets carry the interpretation's expressive timing (for example 51.75 beats where the score has 52).
* The cadenzas could not be aligned: 195 against 120 notes, and 147 against 87.

**Held.** The file is a step-sequenced interpretation with its own expressive timing and notes, not a checked edition of the score. Its differences from Kistner would be presented as Liszt's text, and the site is served only over plain HTTP, which KeyFlow's fetch rules do not accept. The licence itself would allow bundling and adaptation. If it were ever bundled, it would need the attribution, change-notice and share-alike conditions above and `allowed_with_conditions` permissions. KeyFlow would derive no simplifications from it; that is KeyFlow's own policy for share-alike files, not a term of the licence. The app would show the http source address as attribution text without ever fetching it.

## Gaps and leads

* **Waltz in A minor and Hungarian Dance No. 5:** need a verified piano edition. A fresh engraving, a CC0 or public-domain edition with a clear per-file licence, or a user import would close each one. The held Chopin candidates (PDMX upload, Noctave B.150) are both blocked only by grace notes the app does not time; app support for timed or skipped-with-notice grace notes would reopen them, after a note-by-note review.
* **Liebestraum No. 3, complete piece:** only the 29-bar easy version is bundled. The Noctave full edition, the PDMX upload and the piano-midi.de MIDI are held for the reasons above; the first two write the cadenzas as over-full bars that KeyFlow rejects.
* **Canon in D L1, L5 and L6:** a derived L1 is not possible from the 19-semitone melody without altering it. L5–L6 would need a piano score that keeps all three violin lines.
* **Turkish March L4–L5 and Moonlight, Nocturne and Clair de Lune beginner versions:** nothing between the easy refrain and the full score for Mozart. Moonlight and Nocturne are only available as Mutopia share-alike files, which KeyFlow does not adapt.
* **More Open Score Library easy-piano pieces** can be added with `fetch-osl.mjs` after the same page-and-header check. **Other Noctave catalogue files** can be added to `noctave-picks.json`; `fetch-noctave.mjs` applies the same page, header and count checks. Only the eight files described above were fetched.
* **No legal review** has been done on bundling unmodified CC BY or CC BY-SA files in an app.

## How to read the hands

The parser output differs by file shape (checked with the app's `parseMusicFile` on *The Entertainer*, *Åse's Death*, the *Ode to Joy* L1 melody and the Canon easy-piano file):

| File shape | What the parser gives | What the app must use |
|---|---|---|
| Mutopia MIDI, `handsStatus: "inferred"` or `"explicit"` (81 files) | Some tracks have unambiguous hand names; others need editorial staff assignment | `trackHands` (for example `{ "t2": "right", "t3": "left" }`), with `handAssignment` as the evidence |
| Mutopia MIDI, `handsStatus: "unknown"` (*Åse's Death*, *Romance Op. 28 No. 2*) | Three tracks, no hand | `trackHands` is `{}` and every `handAssignment` entry is `unknown`: offer hands-together practice only, never guess |
| Commons live MIDI (*The Entertainer*, IE) | One piano track, no hand marks | Combined practice only; estimated staves are not hand assignments |
| KeyFlow single-hand or two-track MusicXML (21 simplifications, the CC0 *Alouette* melody and the 1888 *Sakura Sakura* melody) | Each track and note carries `hand` | `trackHands` agrees with the parser |
| Two-staff MusicXML: the 8 Open Score Library files, the 2 Internet Archive scan transcriptions and the 6 Noctave `.mxl` files | One track with `hand: "both"`; each note has `staff` 1 or 2 and `hand` `right` or `left` | `note.staff` and `note.hand`; `trackHands` is `{}` |

The two-staff files produce the expected warning "Hands are suggested from the two staves…". Two OSL files (Für Elise main theme, Amazing Grace) open with a pickup that the short final bar completes, so the parser also reports "Some measures did not match the meter at import". The verifier accepts this only on the final bar when pickup plus the final bar's beats equal one full bar. The Noctave `.mxl` files are compressed MusicXML archives. `parseMusicFile` decides whether to unzip from the file name's extension, so whatever loads the bundle must pass a name ending in `.mxl`. The `scores.json` key is the arrangement id, which has no extension. The loader must take the name from `scoreFile.path` or `contentUri`, which end in `.mxl` for these six files, or go by `scoreFile.mediaType`: `application/vnd.recordare.musicxml` (compressed, 6 files) rather than `application/vnd.recordare.musicxml+xml` (plain, 33 files). `sourceFormat` is `musicxml` for both, so it cannot be used to name the file.

## Verification

`npx tsx tools/content/verify.ts` re-parses every bundled file with the app's own `parseMusicFile` and checks notes, durations, measures, hands, hashes, licence and permission rules, source links and the metadata above. See the generated [verification results](../content/verification-report.json) and [offline practice report](../content/qa/practice-report.json). These are host checks, not device tests.
