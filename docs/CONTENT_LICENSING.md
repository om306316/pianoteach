# KeyFlow content licensing

This document explains what music ships inside KeyFlow, under which terms, and how every file is checked. The machine-readable record is [`content/licensing-manifest.json`](../content/licensing-manifest.json); the human-readable credits are generated into [`content/CREDITS.md`](../content/CREDITS.md). Both are rebuilt and re-verified by `tools/content/`.

## Rules

1. **Copyrighted works are catalogue entries only.** Bollywood, film, pop, anime/game, Einaudi, Yiruma, Tiersen, de Senneville and similar titles carry metadata (title, artist, composer, film, album, year, search hints). They have **no** notes, MIDI, MusicXML, sheet music, lyrics or artwork anywhere in the repository, no manifest record, and `contentStatus: "user_import_required"`.
2. **A playable arrangement exists only when the file is lawfully usable:** public domain, a Creative Commons licence that permits redistribution, or KeyFlow's own simplification of a public-domain source.
3. **Nothing was scraped.** Every bundled file was downloaded one at a time (1.2 s apart, identified user agent) from the Mutopia Project, which publishes only free-to-use editions. No unofficial MIDI or sheet-music site was used.
4. **User imports are never part of the manifest.** A user may import MIDI/MusicXML they have the right to use; the app stores that on the device only.
5. **Never fabricate.** No MIDI or MusicXML was typed in or recreated for a copyrighted work, and no file is labelled "authentic" unless it is byte-for-byte what the publisher released.

## What is bundled (100 arrangements, 86 songs)

| Rights status | Files | Terms |
|---|---|---|
| `public_domain` | 64 | Mutopia pieces marked *Public Domain*. Attribution is not required; it is given as a courtesy. |
| `licensed` | 17 | Mutopia pieces under Creative Commons: 12 × CC BY-SA (2.5 ×5, 3.0 ×2, 4.0 ×5) and 5 × CC BY 3.0. Attribution is required; share-alike applies to adaptations of the BY-SA files. |
| `original` | 19 | KeyFlow simplified arrangements (levels 1–3). Derived only from public-domain Mutopia files. |

* The composition and the typeset edition are separate rights. All composers in the bundle died in 1925 or earlier (the newest is Satie, 1925; Joplin 1917), so the compositions are public domain in life-plus-70 countries and in the United States. The Mutopia *edition* licence is what the table above records.
* The exact CC version for each file comes from that piece's own LilyPond header, not from a blanket assumption. The fetch tool cross-checks the Mutopia listing's licence key against the header text and refuses a piece when they disagree.
* Mutopia's MIDI is generated from the LilyPond source. KeyFlow bundles it **unmodified** (SHA-256 recorded at retrieval and re-checked on every verification run).

### What each licence obliges KeyFlow to do

| Licence | Obligation | How the data supports it |
|---|---|---|
| Public domain | None. | `attributionRequired: false`; a credit line is still provided. |
| CC BY | Show attribution (author/typesetter, source, licence link) where the arrangement is presented. | `attribution` text, `license.url`, `restrictions`. |
| CC BY-SA | Attribution, **and** any adaptation of the file must be shared under the same or a compatible licence. | `license.shareAlike: true`. KeyFlow does **not** derive simplified arrangements from share-alike files (`tools/content/derive.ts` refuses any non-public-domain source, and the verifier re-checks it). Bundling the unmodified file inside the app is treated as aggregation, not adaptation, but legal review is advisable before release. |

**For the app:** show the `attribution` string on the song detail screen for every arrangement whose `license.attributionRequired` is true, and keep a "Credits" screen fed by `content/CREDITS.md` or the manifest. If the app ever lets users export or re-save a transposed/edited copy of a CC BY-SA arrangement, that copy inherits the share-alike licence.

## KeyFlow simplified arrangements

* Produced mechanically by `tools/content/derive.ts` from `content/sources/derivations.json`. Three rules exist: top melodic line (`skyline`), bottom line (`lowest`) and the lowest sounding note per window (`bass-per-bar`). No note is typed by hand, so pitches and rhythms stay faithful to the cited source.
* Sources are public-domain Mutopia files only: SATB *Ode to Joy* (piece 528), SATB *Greensleeves* (1247), guitar *Au clair de la lune* (1111), guitar *Auld Lang Syne* (1121), *Brahms' Lullaby* (481), plus the piano files for *Für Elise*, *Gymnopédie No. 1*, *Träumerei*, *Minuet in G* and *Morning Prayer*.
* Labelled `rightsStatus: "original"`, `kind: "simplified"`, never "published edition". The manifest carries a restriction that forbids describing them as authentic editions.
* They are all single-line hands (one note at a time), so a student can see exactly which notes were kept.
* **Open decision for the repository owner:** the licence for KeyFlow-authored arrangements. The manifest records `license.spdx: null` and suggests CC0-1.0. The underlying works and source files are public domain, so this choice is free.
* Where a source is a guitar setting, the melody is placed one octave lower than written (guitar notation sounds an octave below its written pitch) so that it sits at middle C on the piano. This is recorded in the recipe notes.

## Catalogue entries without notes

* Copyrighted entries (136) have `copyright.status: "copyrighted"` and at least two `searchHints` (alternate titles, romanisation, Devanagari or Japanese spellings, film, composer) so the import flow can propose a match when a user brings their own file.
* Public-domain *compositions* with no sourced edition (for example Canon in D, Chopin's Waltz in A minor, Liszt's *Liebestraum* No. 3, Brahms' Hungarian Dance No. 5, Schubert's *Ave Maria*) are listed as `public_domain_composition` entries with `user_import_required`. A public-domain composition is not the same as a lawfully available *edition*, so no notes are bundled until one is verified.
* Two Indian traditional bhajans (*Raghupati Raghav Raja Ram*, *Vaishnava Jana To*) are marked `unverified`. No notated source with a clear licence was found and public-domain status of any specific melody is **not** asserted.
* No artwork, album cover, film still or lyric is included anywhere (`artwork` is always `null`).
* The brief pairs *The Intouchables* with *Comptine d'un autre été*. That Tiersen piece is from *Amélie*; the *Intouchables* cue is Einaudi's *Una Mattina*. Both are catalogued as metadata-only, with each other's names as search hints.
* *Main Rahoon Ya Na Rahoon* is a 2015 single by Armaan Malik (composer Amaal Mallik) and not from a film, so no film is recorded.

## Verification

`npx tsx tools/content/verify.ts` (or `npx tsx --test tools/content/verify.test.ts`) re-parses the bytes from `content/scores.json` with the app's own `parseMusicFile` and checks, among other things:

* file loads, notes parse, tempo and time signature match the catalogue, measure count, note durations and pitch range;
* every note sits inside the measure it is assigned to (sheet-music grid and falling-tile beats agree), no meter mismatch;
* hands are explicit, inferred and confirmed by register, or declared `unknown`; never guessed;
* SHA-256 of the file on disk, in `scores.json`, in the catalogue and in the manifest all agree;
* licence rules above: Mutopia source URL, SPDX matches rights status, CC entries carry attribution, derived entries come from public-domain sources, derived bytes regenerate exactly from their recipes;
* metadata-only entries carry no notes, files, artwork or lyrics and every copyrighted entry has search hints;
* levels 1–3 respect structural limits and no level departs from the computed level by more than one step.

Latest run: **54 checks, 0 failures, 100 arrangements verified, 55/55 `node:test` cases passing** (details in `content/verification-report.json`).

## What could not be verified

* **IMSLP was not used.** Its per-file licences (and the separate rights of each scan/edition) were not audited, so none of its material is included.
* **Mutopia's rights claims are relied on**, cross-checked only against each piece's own header. No independent clearance of each typesetter's claims was performed.
* **CC BY-SA aggregation** (bundling unmodified BY-SA files in an app) has not had legal review.
* **Canon in D, Chopin Waltz in A minor, Clementi sonatinas, Liszt *Liebestraum*, Brahms Hungarian Dance:** no Mutopia MIDI exists for a verified piano edition, so these are catalogue-only.
* **Indian public-domain tunes:** no lawfully notated source was found (see above).
* **Tempo and dynamics:** Mutopia MIDI tempo is a placeholder from the LilyPond `\tempo` mark and carries no dynamics; repeats are written once (not unfolded).
* **Three files produce a parser warning** ("Ignored MIDI releases without a matching press"): *Gymnopédie No. 1*, *Gnossienne No. 1*, *Bethena*. The note counts still match; the warning is stored in the manifest.

## Adding content safely (checklist)

1. Confirm the source licence **for that exact file** and record the URL, edition, maintainer, licence and retrieval date. If the licence says share-alike or non-commercial, record that too.
2. Add the file through `tools/content/` so the SHA-256 is captured; do not hand-edit `content/licensing-manifest.json`.
3. Add or update the song in `content/sources/songs.*.json`, run `tools/content/derive.ts` (if relevant), `build.ts`, then `verify.ts`. A failing check blocks the change.
4. If a rights holder objects, delete the arrangement folder and its seed entry, rebuild, and the file disappears from the catalogue, manifest and `scores.json` in one step.
