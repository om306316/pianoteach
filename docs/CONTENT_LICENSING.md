# KeyFlow content licensing

This document describes the KeyFlow content set, its terms and how every file is checked. The machine-readable record is [`content/licensing-manifest.json`](../content/licensing-manifest.json); the human-readable credits are generated into [`content/CREDITS.md`](../content/CREDITS.md). Both are rebuilt and re-verified by `tools/content/`.

## Rules

1. **Copyrighted works are catalogue entries only.** Commercial wishlist titles carry metadata, no bundled music, lyrics or artwork, no manifest record and `contentStatus: "user_import_required"`. The [playable genre additions](KEYFLOW_REPERTOIRE_CATALOGUE.md#playable-genre-additions) are separate works and editions.
2. **Check the specific edition before distribution.** The catalogue includes public-domain and CC0 files, conditional CC BY and CC BY-SA files, and KeyFlow's own simplifications and transcriptions. A playable score is not a release approval. Check the [source and territory limits](CONTENT_LICENSING_REGISTER.md#release-rule), including the three marked prints.
3. **Nothing was scraped.** Every Mutopia, Wikimedia Commons and Open Score Library file was downloaded one at a time (1.2 s apart, identified user agent) from a source that states its terms for that exact file; the six Noctave files were fetched the same way over HTTPS, 1.5 s apart. The two Internet Archive transcriptions and the National Diet Library *Sakura Sakura* melody were ingested byte for byte from reviewed transcriptions, and the scans they came from are kept and hashed. No unofficial MIDI or sheet-music site was used, and no bot check or access challenge was bypassed (an IMSLP piano MIDI lead was left unfetched for that reason).
4. **User imports are never part of the manifest.** A user may import MIDI/MusicXML they have the right to use; the app stores that on the device only.
5. **Never fabricate.** No MIDI or MusicXML was typed in or recreated for a copyrighted work, and no file is labelled "authentic" or a published edition unless it is byte-for-byte what the publisher released. KeyFlow simplifications and scan transcriptions are labelled as KeyFlow's own work.
6. **KeyFlow applies no licence on anyone's behalf.** Files KeyFlow authored (`rightsStatus: "original"`) record `license.spdx: null` and `owner_decision` permissions until the repository owner chooses a licence.

## What is bundled (126 arrangements, 101 songs)

| Rights status | Files | Terms |
|---|---|---|
| `public_domain` | 81 | 65 Mutopia pieces marked *Public Domain*, one Commons PD-self performance, plus 15 CC0 files: 8 Open Score Library, 4 Noctave, the Commons *Alouette* melody and two Keynata piano guides. |
| `licensed` | 21 | 18 Mutopia editions, 2 Noctave Canon arrangements and the Swaralipi Corpus melody. Give attribution, licence link and notice of changes; adaptations of the 13 BY-SA files also require share-alike. |
| `original` | 24 | KeyFlow-authored files: 21 simplified arrangements (levels 1–3, derived from public-domain or CC0 sources) and 3 reviewed transcriptions of prints carrying a Public Domain Mark (*The Montreal Bazaar Waltz*, 1929 *Alouette*, the 1888 *Sakura Sakura* melody). No licence applied. |

By licence: LicenseRef-Public-Domain 66, CC0-1.0 15, CC-BY-3.0 5, CC-BY-4.0 3, CC-BY-SA-2.5 5, CC-BY-SA-3.0 2, CC-BY-SA-4.0 6, and 24 with no licence (KeyFlow originals). By format: 87 MIDI, 39 MusicXML (33 plain `.musicxml` and 6 compressed `.mxl`).

### The five content classes

The brief separates five kinds of content. Each bundled file carries exactly one class in `provenance.class`, and the manifest's `contentClasses` counts them:

| Class (`provenance.class`) | Meaning | Bundled |
|---|---|---|
| `public_domain` | Public-domain or CC0 arrangement or extracted melody | 81 |
| `licensed` | Properly licensed arrangement under a Creative Commons licence that carries conditions | 21 |
| `original_keyflow` | KeyFlow-authored simplification or transcription | 24 |
| `user_imported` | A file the user imports on their device | 0, never in the manifest |
| `research_only` | Retail listings or sources cited as evidence for metadata; no notes or permission to bundle | 0, never in the manifest |

Research-only evidence is recorded on the catalogue song as `metadataSources[]` (each with `use: "research-only"` or `"credit-evidence"`), not as a file.

### Source kinds

| `source.kind` | Used for | Terms checked |
|---|---|---|
| `mutopia-project` | 83 MIDI files | The piece's own LilyPond header licence, cross-checked against the listing |
| `commons-midi` | Live *Entertainer* | Performer’s PD-self release; Mutopia 263 source score |
| `tagore-swaralipi` | *Ekla Cholo Re* | [CC BY 4.0 for data and derived MIDI](https://github.com/indranilbanerjee/tagore-swaralipi/blob/e50cc361e63a91979f4242effcd14511b4945756/LICENSE), not the code licence. Credit and changes are recorded on the edition. |
| `keynata-commons` | Two machine-composed piano guides | [CC0 for the tracks and MIDI](https://github.com/carf-coder/keynata-commons/blob/f4b3d0582c7a1ecb725634383ccd41379d2587a2/release/LICENSE.txt), checked against each guide’s metadata and hash |
| `wikimedia-commons` | *Alouette* right-hand melody | CC0 1.0 on the file page; the LilyPond text was converted by `tools/content/transcribe.ts` |
| `open-score-library` | 8 easy-piano MusicXML files | The piece page and the MusicXML header both state CC0 1.0 and name Open Score Library as arranger |
| `internet-archive-scan` | Duff waltz and 1929 *Alouette* transcriptions | Public Domain Mark 1.0 on the Internet Archive record; scan hashes (SHA-256 and the SHA-1 the archive reports) are checked |
| `ndl-scan` | 1888 *Sakura Sakura* melody transcription | National Diet Library Digital Collections item [info:ndljp/pid/857651](https://dl.ndl.go.jp/info:ndljp/pid/857651). The item record says rights `pdm` with `internet` permission, and the two page frames used carry no permission override. The IIIF manifest's Access Restrictions and the OAI record's `dcterms:rights` both say PDM. The NDL [reuse terms](https://www.ndl.go.jp/en/use/reproduction/index.html) ask for the NDL to be credited. Both IIIF frames (JPEG), the manifest, item and OAI records and the review notes are kept and checked against their own SHA-256 and size; nothing is assumed from the Internet Archive scans. |
| `noctave` | 6 compressed MusicXML (`.mxl`) piano editions: 2 Canon arrangements (CC BY 4.0) and 4 easy versions (CC0 1.0) | The English piece page's licence section and the file's first `<rights>` line state the same licence and, for CC BY, the same credit. The file names Noctave as arranger. The [legal notice](https://noctavepiano.com/en/legal-notice/) keeps catalogue score files under their own free licence. For CC BY, the upstream source's licence must allow the adaptation. |

* The composition and the typeset edition are separate rights. Every Mutopia composer in the bundle died in 1925 or earlier (the newest is Satie, 1925; Joplin 1917), so those compositions are public domain in life-plus-70 countries and in the United States. The edition licence is what the table above records. For the three scan transcriptions the print's public-domain status is recorded with its basis. The copyright term of the 1929 *Alouette* arrangement outside the United States, and the status of the 1888 *Sakura Sakura* print outside Japan, were not independently established.
* The exact CC version for each Mutopia file comes from that piece's own LilyPond header, not from a blanket assumption. The fetch tool cross-checks the Mutopia listing's licence key against the header text and refuses a piece when they disagree.
* Mutopia's MIDI is generated from the LilyPond source. KeyFlow bundles it **unmodified** (SHA-256 recorded at retrieval and re-checked on every verification run). The Open Score Library files are also bundled byte for byte.
* The Open Score Library operator is not individually named. The CC0 dedication is a statement on the site and in each file, and could not be independently confirmed.
* **Noctave** files are bundled byte for byte, and only the score files are used.
  * The legal notice reserves Noctave's app, artwork, recordings and site text. It exempts free-licence catalogue scores from that reservation. Each Noctave record's `restrictions` repeats both points.
  * The two Canon arrangements are CC BY 4.0 adaptations of Mutopia 2047 (Michael Fischer v. Mollard, CC BY 4.0). Their required credit is exactly "Noctave, d’après Michael Fischer v. Mollard / Mutopia Project, CC BY 4.0". Their `attribution` text gives it with the Noctave edition link and the licence link.
  * The four CC0 files are easy versions. The Liszt version is after the Kistner edition; Bach, Joplin and Mozart were written for Noctave.
  * Every Noctave catalogue arrangement has a `scope` sentence saying how much of the piece it covers, and its title says the same. A restriction forbids calling it an original or complete edition.
  * The hashes and page evidence are in `content/sources/noctave-lock.json`.

### Per-arrangement provenance record

Every record in `licensing-manifest.json` `files[]` has a `provenance` object, and every catalogue arrangement carries `licenseName`, `licenseUrl` and `rightsClass` copied from it, plus `sourceUrl` = `provenance.originUrl`, the page a reader can open to see where the file came from (the verifier checks they agree):

```jsonc
"provenance": {
  "class": "public_domain",                       // public_domain | licensed | original_keyflow
  "originalWork": { "title", "composer", "composerYears", "year", "copyrightStatus" },
  "arrangementAuthor": { "name", "role" },        // typesetter | arranger | engraver of the melody | transcriber | mechanical simplification by recipe
  "originUrl", "fileUrl", "repository",           // originUrl is also the catalogue arrangement's sourceUrl
  "format": "MIDI",                               // MIDI | MusicXML
  "licence": { "spdx", "name", "url" },           // spdx is null for KeyFlow originals
  "attribution": "…",
  "permissions": {
    "basis": "cc0",                               // cc0 | public-domain | cc-by | cc-by-sa | public-domain-mark | owner-decision
    "commercialUse": "allowed", "redistribution": "allowed", "modification": "allowed",
                                                  // allowed | allowed_with_conditions | owner_decision
    "attributionRequired": false, "shareAlike": false,
    "clearance": "not_independently_established", // public-domain-mark only
    "conditions": []                              // the conditions every allowed_with_conditions or owner_decision flag depends on
  },
  "underlyingSource": { … },                      // original_keyflow only: the source file or scan and ITS permissions
  "verification": { "status": "verified", "method", "checkCount", "bundledSha256" },
  "evidence": [{ "type", "url" | "file", "sha256"?, "sha1"?, "detail"? }],
  "usageLimits": ["…"]                            // what the file must never be described or used as
}
```

How to read the permission flags (the verifier enforces each row, and `tools/content/verify.test.ts` has negative cases for the CC BY, CC BY-SA and Public Domain Mark rows):

| Basis | Files | Flags (commercial use, redistribution, modification) | `conditions` |
|---|---|---|---|
| `cc0`, `public-domain` | 15 + 66 | `allowed` | none |
| `cc-by` | 8 (5 Mutopia, 2 Noctave, 1 Swaralipi Corpus) | `allowed_with_conditions` | Give attribution: show the attribution text and a link to the licence wherever the file or an adaptation of it is shared |
| `cc-by-sa` | 13 | `allowed_with_conditions` | the attribution condition, and release adaptations under the same or a compatible licence |
| `owner-decision` | 24 (KeyFlow originals) | `owner_decision` | no licence has been applied; granting permissions is for the repository owner |
| `public-domain-mark` | the 3 scans, under `underlyingSource` only | `allowed_with_conditions`, `clearance: "not_independently_established"` | the mark is the digitising library's statement about its printed copy, not a licence and not a worldwide copyright clearance; plus what was not established for that scan; for the NDL scan, also the NDL reuse terms and their credit request |

CC BY and CC BY-SA files require attribution and a licence link when shared. BY-SA also requires share-alike for adaptations. CC0 is a dedication, not an attribution licence. For KeyFlow originals all three permissions are `owner_decision`; the source's permissions are separate under `underlyingSource.sourcePermissions`.

### What each licence obliges KeyFlow to do

| Licence | Obligation | How the data supports it |
|---|---|---|
| Public domain | None. | `attributionRequired: false`; a credit line is still provided. |
| CC BY | Show attribution (author/typesetter, source, licence link) where the arrangement is presented. | `attribution` text, `license.url`, `restrictions`. |
| CC BY-SA | Attribution, **and** any adaptation of the file must be shared under the same or a compatible licence. | `license.shareAlike: true`. KeyFlow does **not** derive simplified arrangements from share-alike files (`tools/content/derive.ts` refuses any non-public-domain source, and the verifier re-checks it). Bundling the unmodified file inside the app is treated as aggregation, not adaptation, but legal review is advisable before release. |

**For the app:** show the `attribution` string on the song detail screen for every arrangement whose `license.attributionRequired` is true, and keep a "Credits" screen fed by `content/CREDITS.md` or the manifest. If the app ever lets users export or re-save a transposed/edited copy of a CC BY-SA arrangement, that copy inherits the share-alike licence.

## KeyFlow simplified arrangements

* Produced mechanically by `tools/content/derive.ts` from `content/sources/derivations.json`. Three rules exist: top melodic line (`skyline`), bottom line (`lowest`) and the lowest sounding note per window (`bass-per-bar`). A rule can be restricted to one staff of a two-staff MusicXML source. No note is typed by hand, so pitches and rhythms stay faithful to the cited source.
* Sources are public-domain Mutopia files or CC0 Open Score Library files only: SATB *Ode to Joy* (piece 528), SATB *Greensleeves* (1247), guitar *Au clair de la lune* (1111), guitar *Auld Lang Syne* (1121), *Brahms' Lullaby* (481), plus the piano files for *Für Elise*, *Gymnopédie No. 1*, *Träumerei*, *Minuet in G* and *Morning Prayer*, and the CC0 easy-piano *Canon in D* (two derived level 2 hands). The derive tool refuses any other source, including share-alike files, and the verifier re-checks it.
* Labelled `rightsStatus: "original"`, `kind: "simplified"`, never "published edition". The manifest carries a restriction that forbids describing them as authentic editions.
* They are all single-line hands (one note at a time), so a student can see exactly which notes were kept.
* **Open decision for the repository owner:** the licence for KeyFlow-authored arrangements and transcriptions. The manifest records `license.spdx: null` and every permission as `owner_decision`; no licence has been applied. This decision cannot clear rights in an underlying print.
* Where a source is a guitar setting, the melody is placed one octave lower than written (guitar notation sounds an octave below its written pitch) so that it sits at middle C on the piano. This is recorded in the recipe notes.

## KeyFlow transcriptions (`kind: "transcription"`)

Four files are transcriptions, not simplifications:

* `alouette--commons-cc0-melody-rh` (CC0, public domain class): the Wikimedia Commons author's LilyPond melody converted to MusicXML mechanically. The author's CC0 dedication is on the file page.
* `duff-montreal-bazaar-waltz--keyflow-transcription` and `alouette--keyflow-1929-piano` (`original` class): reviewed bar-by-bar transcriptions of Internet Archive scans (Public Domain Mark 1.0). They are ingested byte for byte from the reviewing session; the scans, hashes, review notes and what the transcriptions leave out (ornaments, articulations) are kept under `content/sources/raw/` and `content/sources/review/`. The Public Domain Mark is the digitising library's statement about the print and does not dedicate KeyFlow's transcription. It is also not a worldwide clearance of the print: the scan's permissions are recorded as `allowed_with_conditions` with `clearance: "not_independently_established"` and a note on what was not established for that scan, repeated in the file's `restrictions`. They are not published editions, not CC0, and carry no licence.
* `sakura-sakura--keyflow-1888-melody-rh` (`original` class): a reviewed transcription of the printed song line of No. 2 「櫻」 in 箏曲集 *Sōkyokushū* (Ministry of Education Music Investigation Committee, October 1888), from National Diet Library item [info:ndljp/pid/857651](https://dl.ndl.go.jp/info:ndljp/pid/857651).
  * It is ingested byte for byte from the reviewing session. It is a right-hand melody only: no koto part, no lyrics and no 4-bar koto postlude.
  * The two IIIF page frames, the IIIF manifest, the NDL item and OAI records and the review notes are kept under `content/sources/raw/` and `content/sources/review/`. Their hashes are locked in `content/sources/ndl-transcriptions.json`.
  * PDM is the NDL's statement about the 1888 print under its reuse terms. It does not dedicate KeyFlow's transcription, and the print's status outside Japan was not independently established. The source permissions are therefore `allowed_with_conditions` with `clearance: "not_independently_established"`, plus the NDL credit request.
  * The file's `attribution` credits the National Diet Library with the item link. Its `restrictions` ask for that credit wherever the transcription is shown or shared.
  * It is not a published edition and carries no licence (`owner_decision`).
  * It is not the koto piece *Sakura-Miyotote*. The IMSLP piano MIDI (CC BY 3.0) and PDF (CC BY-SA 4.0) for the Yokoyama setting are still unfetched, because the host answers scripted downloads with a bot check. IMSLP stays a research-only source on the song.

## Catalogue entries without notes

* Copyrighted entries (142) have `copyright.status: "copyrighted"` and at least two `searchHints` (alternate titles, romanisation, Devanagari or Japanese spellings, film, composer) so the import flow can propose a match when a user brings their own file. Where two recordings or cuts are easy to confuse, `avoidMatching` lists names that must not be matched (*Kabira (Encore)* is not *Kabira*).
* Credits are structured: `credits[]` (role `composer`, `lyricist`, `performer` or `arranger`, with an optional `version` for cut-specific credits), plus the derived `composers`, `lyricists` and `performers` lists. Performers and arrangers are never folded into the composer field. Evidence for the credits is in `metadataSources[]`; each source says what it supports and whether it is `credit-evidence` or `research-only`. Retail listings and streaming credit pages are research-only: they are evidence for metadata, never permission to bundle a score, and several anime credits come from search excerpts and are marked as such there. JASRAC and NexTone were not queried.
* Public-domain *compositions* with no sourced edition (for example Chopin's Waltz in A minor, Brahms' Hungarian Dance No. 5, Schubert's *Ave Maria*) are listed as `public_domain_composition` entries with `user_import_required` (16 entries). A public-domain composition is not the same as a lawfully available *edition*, so no notes are bundled until one is verified. Liszt's *Liebestraum* No. 3 left this list when its Noctave easy version was bundled; its complete piece is still not available. *Sakura Sakura* left it when the 1888 NDL melody was bundled.
* Two Indian traditional bhajans (*Raghupati Raghav Raja Ram*, *Vaishnava Jana To*) are marked `unverified`. No notated source with a clear licence was found and public-domain status of any specific melody is **not** asserted.
* No artwork, album cover, film still or lyric is included anywhere (`artwork` is always `null`).
* The brief pairs *The Intouchables* with *Comptine d'un autre été*. That Tiersen piece is from *Amélie*; the *Intouchables* cue is Einaudi's *Una Mattina*. Both are catalogued as metadata-only, with each other's names as search hints.
* *Main Rahoon Ya Na Rahoon* is a 2015 single by Armaan Malik (composer Amaal Mallik) and not from a film, so no film is recorded.
* *Pokémon Theme* (English, Jason Paige) and *Mezase Pokémon Master* (Japanese, Rika Matsumoto) are separate entries. The English credits are scoped to the published edition: Hal Leonard prints "T. Loeffler, J. Siegler", Apple Music lists John Siegler and Tamara Loeffler, and sources disagree on the second writer's first name, so the credit text is not expanded beyond what each source shows.

## Verification

`npx tsx tools/content/verify.ts` (or `npx tsx --test tools/content/verify.test.ts`) re-parses the bytes from `content/scores.json` with the app's own `parseMusicFile` and checks, among other things:

* file loads, notes parse, tempo and time signature match the catalogue, measure count, note durations and pitch range (a pickup bar completed by a short final bar is accepted only on the final measure);
* every note sits inside the measure it is assigned to (sheet-music grid and falling-tile beats agree);
* hands are explicit, inferred and confirmed by register, or declared `unknown`; never guessed; two-staff files also pass a register check;
* SHA-256 of the file on disk, in `scores.json`, in the catalogue and in the manifest all agree;
* licence rules above: source URL, SPDX matches rights status, CC entries carry attribution, simplifications regenerate from public-domain or CC0 recipes, MIDI extracts match their locked source track and declared edits, scans hash correctly (SHA-256 and the archive's SHA-1) and parsed counts match the reviewed values;
* the NDL scan: both IIIF frames are JPEGs and, with the IIIF manifest, the NDL item and OAI records and the review notes, equal their locked SHA-256 and size. The item record says `pdm` with `internet` permission and does not override either frame. The manifest and the OAI record say PDM, and each locked frame URL and size is the manifest's canvas. The bundled melody equals the reviewed bar table note for note (pitch, duration and rests) in 14 bars of 4/4. It keeps the file's key signature "0 fifths (none)" rather than forcing a major key, and stays on one right-hand staff. Its tempo is the 120 BPM fallback with no source tempo claimed. The record credits the NDL item, makes the credit a usage condition and scopes the PDM;
* Noctave editions: each file's bytes and its root `score.musicxml` match `noctave-lock.json`, and its rights line, arranger, bar count, staves and tempo are re-read from the file. Page and file URLs are HTTPS on `noctavepiano.com`. The page and file state the same licence. CC BY records carry the exact credit plus edition and licence links, and the upstream licence is compatible (a BY-SA upstream is refused). The `scope` and protected-content restrictions are present. Every locked edition is offered, and no Noctave file has grace, cue or unpitched notes the app would drop;
* provenance: every file has the full record, its permissions agree with its licence and rights class (CC0 and public domain `allowed` with no conditions; CC BY and CC BY-SA `allowed_with_conditions` with the attribution and, for BY-SA, share-alike conditions listed; KeyFlow originals `owner_decision` with the source's permissions under `underlyingSource`; a scan's Public Domain Mark `allowed_with_conditions` and scoped as not independently established), and the catalogue's `licenseName`, `licenseUrl`, `rightsClass` and `sourceUrl` equal the manifest's;
* collections: romantic and emotional piano are distinct, anime and video-game collections are distinct with the legacy collection as their exact union, and `advanced-piano-pieces` contains exactly the songs with a level 5 or 6 arrangement;
* credits and ids: known roles, composers on the ten priority pop entries and the anime entries, ids at most 180 characters with no `keyflow-`, `drill:` or `import:` prefix, and a pinned check for each metadata correction that was requested;
* metadata-only entries carry no notes, files, artwork or lyrics and every copyrighted entry has search hints;
* levels 1–3 respect structural limits (the computed level applies the same level 1 and 2 limits, tempo included) and no level departs from the computed level by more than one step.

Latest run: **130 checks, 0 failures, 126 arrangements verified, 143/143 verifier tests passing** (see `content/verification-report.json`). These are host-side content checks, not device tests.

## What could not be verified

* **IMSLP was not used for any bundled file.** Its per-file licences (and the separate rights of each scan/edition) were not audited, and its file host answered with a bot check, which was not bypassed.
* **Mutopia's rights claims are relied on**, cross-checked only against each piece's own header. No independent clearance of each typesetter's claims was performed.
* **Open Score Library's CC0 claim is relied on.** The operator is not named; the claim rests on the piece page and the MusicXML header agreeing.
* **Noctave's CC0 and CC BY statements are relied on.** They come from the publisher's own pages, files and legal notice, which agree with each other. No legal review was done. The Canon arrangements' CC BY 4.0 depends on Mutopia 2047's CC BY 4.0, which was confirmed on its Mutopia page. Two Noctave files are held: the full *Rêve d'amour* No. 3, because its cadenzas break KeyFlow's meter check, and Chopin's Waltz B.150, because KeyFlow would drop its 42 grace notes. See [CLASSICAL_REPERTOIRE.md](CLASSICAL_REPERTOIRE.md#noctave-editions).
* **Rights of the scan transcriptions:** a library's PDM is its statement about its printed copy, not a worldwide clearance. For the Duff waltz the composer's dates are not recorded, so its status outside the United States rests on the 1833 publication date and the mark. The copyright term of the 1929 *Alouette* arrangement outside the United States was not independently established. The 1888 *Sakura Sakura* print's status outside Japan rests on its 1888 date, its Ministry of Education origin and the NDL's mark.
* **CC BY and CC BY-SA in an app** (bundling unmodified CC files, with attribution) has not had legal review.
* **Chopin Waltz in A minor, Clementi sonatinas, Brahms Hungarian Dance, the complete Liszt *Liebestraum*:** no piano edition that is both verified and accurate in KeyFlow was found. The first three are catalogue-only; *Liebestraum* has only a 29-bar Noctave easy version. *Canon in D* has a 57-bar Noctave piano arrangement (first violin over the bass, two of the three violin lines left out) and two short easy settings, but no score that keeps the full three-violin texture. A set of musetrainer, MuseScore-mirror (`domain-*`) and LaDoger files was rejected because their origin or permission could not be verified or they duplicate a non-piano Mutopia file.
* **PDMX piano subset:** the MuseScore uploads for Liszt (1578986), Chopin (5551642), Canon (5586894) and Brahms (6170806) were reviewed and held; Brahms (5129016) was rejected. The PDMX index's `cc-zero` and the dataset's CC BY licence do not grant rights in a score; only the uploader's own licence does. None of the files embeds a rights statement. The Liszt file breaks KeyFlow's meter check at its cadenzas and has known note errors. KeyFlow would drop all 24 of the Chopin file's grace notes. The Canon file is a named arranger's arrangement with no independently confirmed waiver. The Brahms 6170806 file is an "Intermediate" arrangement by an unnamed arranger whose waiver could not be read on its page. See [CLASSICAL_REPERTOIRE.md](CLASSICAL_REPERTOIRE.md) for the evidence and the QA a future MuseScore source would need.
* **piano-midi.de (Bernd Krüger) *Liebestraum* MIDI:** held. Its CC BY-SA 3.0 DE terms, read on the site, allow use and adaptation with attribution and share-alike. The file is held on musical grounds: it is a step-sequenced interpretation with its own expressive timing and note differences from the Kistner edition. The site is also HTTP-only.
* **Anime, Bollywood, pop and cinematic credits** from retail and streaming listings are metadata only. Playable editions have their own music sources. The two unverified Indian bhajans remain import-only.
* **Tempo and dynamics:** Mutopia MIDI tempo is a placeholder from the LilyPond `\tempo` mark and carries no dynamics; repeats are written once (not unfolded). The three scan transcriptions and several MusicXML files have no printed tempo, so the app default of 120 BPM applies. For the *Sakura Sakura* melody that default is above the level 2 tempo limit, so it is level 3; slowed to 100 BPM it would meet the level 2 limits.
* **Parser warnings.** Three MIDI files produce "Ignored MIDI releases without a matching press": *Gymnopédie No. 1*, *Gnossienne No. 1*, *Bethena*. Two OSL files (*Für Elise* main theme, *Amazing Grace*) produce "Some measures did not match the meter at import" because a pickup is completed by a short final bar. Two-staff MusicXML files warn that hands are suggested from the staves. The note counts still match; the warnings are stored in the manifest.

## Adding content safely (checklist)

1. Confirm the source licence **for that exact file** (the page and the file's own header, where it has one) and record the URL, edition, maintainer, licence and retrieval date. If the licence says share-alike or non-commercial, record that too. Reject the file if the origin or permission cannot be verified; do not rely on a repository's software licence or on a file being publicly reachable.
2. Add the file through `tools/content/` (`fetch-mutopia.mjs`, `fetch-osl.mjs`, `fetch-commons.mjs`, `fetch-noctave.mjs`, or the scan-transcription or NDL-transcription seed) so the SHA-256 is captured; do not hand-edit `content/licensing-manifest.json`.
3. Add or update the song in `content/sources/songs.*.json`, run `tools/content/derive.ts` (if relevant), `build.ts`, then `verify.ts`. A failing check blocks the change.
4. Put credits, media associations, hints and metadata sources for a song in `content/sources/metadata-overlay.json` rather than hand-editing generated files. Evidence from retail listings is `research-only`.
5. If a rights holder objects, delete the arrangement folder and its seed entry, rebuild, and the file disappears from the catalogue, manifest and `scores.json` in one step.
