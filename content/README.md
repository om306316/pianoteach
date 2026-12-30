# KeyFlow content set

Everything the app can bundle as repertoire: the catalogue, the lawfully usable scores, and the licensing record. The app code does not live here; see [`docs/KEYFLOW_REPERTOIRE_CATALOGUE.md`](../docs/KEYFLOW_REPERTOIRE_CATALOGUE.md) for the formats and [`docs/CONTENT_LICENSING.md`](../docs/CONTENT_LICENSING.md) for the rights.

| Generated (do not edit) | Purpose |
|---|---|
| `catalogue.json` | 261 discoverable songs (101 playable) and their 126 playable arrangements |
| `licensing-manifest.json` | one record per bundled file: source, licence, attribution, restrictions, SHA-256, verification and a full `provenance` record (permissions, evidence, usage limits), plus `contentClasses` and the derivation, transcription and scan sources |
| `scores.json` | `{ arrangementId: base64 of the exact file bytes }` for offline bundling |
| `arrangements/<songId>/…` | the files (`.mid` from Mutopia, Wikimedia Commons and the melody editions below; `.musicxml` from Open Score Library, KeyFlow simplifications and transcriptions; compressed `.mxl` from Noctave) |
| `CREDITS.md`, `CATALOGUE_TABLES.md`, `verification-report.json` | reports |

| Curated inputs (edit these) | Purpose |
|---|---|
| `sources/songs.public-domain.json` | metadata for the playable and derivation-source songs |
| `sources/songs.catalogue-only.json` | metadata-only entries (copyrighted works, public-domain compositions without an edition) with search hints |
| `sources/metadata-overlay.json` | credits (composer, lyricist, performer, arranger), `appearsIn`, `medium`, extra hints, `avoidMatching`, collection additions and removals, and `metadataSources` evidence, applied by id on top of the seeds |
| `sources/taxonomy.json` | categories, collections (including the legacy and derived ones), Bollywood sub-sections, levels |
| `sources/mutopia-picks.json` / `mutopia-lock.json` | the Mutopia pieces to download / generated lock: URLs, retrieval date, hashes, licence key, header |
| `sources/osl-picks.json` / `osl-lock.json` | the Open Score Library (CC0) easy-piano pieces to download / their lock |
| `sources/noctave-picks.json` / `noctave-lock.json` | the Noctave piano editions to download (licence, credit, scope, upstream source, expected bars, staves and tempo) / their lock (file and root-score hashes, page and header licence text, legal notice) |
| `sources/commons-picks.json`, `commons-lock.json`, `transcriptions*.json` | the Wikimedia Commons CC0 *Alouette* melody and its transcription recipe |
| `sources/commons-midi-lock.json` | Original live MIDI, not a score conversion. `retrievePerformance` in `tools/content/lib/commonsMidi.ts` resolves the exact reviewed page, performer and score, then requires the pinned SMF URL, size and both hashes. |
| `sources/midi-melodies.json` | Original MIDI, track, metadata and output hashes for the Swaralipi Corpus melody and two Keynata Commons piano guides. `tools/content/lib/midiMelodies.ts` fixes the publisher revisions and data terms and checks pitches, ticks, velocities and tempo against the raw tracks. |
| `sources/scan-transcriptions.json` | reviewed transcriptions of Internet Archive scans (Duff waltz, 1929 *Alouette*): scan, review notes, expected counts, public-domain basis, limits |
| `sources/ndl-transcriptions.json` | the reviewed 1888 *Sakura Sakura* melody transcription from National Diet Library item 857651: hashes of the two IIIF frames, the IIIF manifest, the item and OAI records and the review notes; the NDL rights fields and reuse terms; the expected bar-by-bar melody |
| `sources/raw/`, `sources/review/` | Source files only (not offered for playback): original MIDI inputs, archive scans, NDL frames and records, and review notes. See the manifest for the terms of each input. |
| `sources/derivations.json` / `derivations-lock.json` | recipes for KeyFlow simplifications / their outputs |
| `sources/difficulty-references.json` / `difficulty-model.json` | anchor levels and the fitted difficulty model |

## Workflow

The normal build and verification commands run from the repository root and need only Node (`npm ci` once). To reproduce the three reviewed MIDI melody files from `sources/raw` offline, use the [Mido 1.3.3 environment](../docs/MIDI_SOURCES.md#mido-cross-check) and run `python tools/content/midi/prepare_melodies.py` before rebuilding. The script requires both input and output hashes to match the lock.

1. **Add a metadata-only song:** append an entry to `sources/songs.catalogue-only.json` (category, title, composer/artist, movie/album, year, `hints`, and `bollywood` sections for Bollywood). No notes, artwork or lyrics, ever. Anime and game entries must also get a `medium` in the overlay.
2. **Add or correct credits, aliases and associations:** edit `sources/metadata-overlay.json` (unknown ids, roles and media fail the build). Give each claim a `sources` entry marked `credit-evidence` or `research-only`.
3. **Add a lawful Mutopia piece:** add it to `sources/mutopia-picks.json` and its metadata to `sources/songs.public-domain.json`, then `node tools/content/fetch-mutopia.mjs`. The tool verifies the licence, records the hashes and refuses anything that is not public domain or Creative Commons.
4. **Add an Open Score Library piece:** add an entry (`songId`, `slug`, `arrangementId`, `title`, `file`) to `sources/osl-picks.json` and the song's metadata to `sources/songs.public-domain.json`, then `node tools/content/fetch-osl.mjs`. It refuses a piece unless the page and the MusicXML header both say CC0 1.0 and name Open Score Library as arranger.
5. **Add a Noctave edition:** add a pick (`songId`, `slug`, `arrangementId`, a `title` and `scope` that say how much of the piece it covers, `file` ending in `.mxl`, `license`, the exact `credit` for CC BY, `upstream` and `expected` bars, staves and tempo) to `sources/noctave-picks.json`, then `node tools/content/fetch-noctave.mjs`. It fetches over HTTPS only and refuses a file unless the legal notice, the English page and the file's own rights line agree on the licence and credit, Noctave is the arranger, and the counts match. A CC BY-SA upstream is refused by the verifier; files with grace notes fail the notation check.
6. **Add a simplified arrangement:** add a recipe to `sources/derivations.json` (public-domain or CC0 source only), then `npx tsx tools/content/derive.ts`.
7. **Re-fit difficulty** after adding anchors: `npx tsx tools/content/calibrate.ts`.
8. **Rebuild:** `npx tsx tools/content/build.ts` regenerates the catalogue, manifest, `scores.json`, credits and tables.
9. **Verify:** `npx tsx tools/content/verify.ts` (or `npx tsx --test tools/content/verify.test.ts`). Run `npx tsx --test tools/content/priorities.test.ts` for [priority search and availability](../docs/KEYFLOW_REPERTOIRE_CATALOGUE.md#priority-coverage). A failure means the content set must not ship.

Content that came from somewhere other than these sources needs its own fetch path and its own rights record before it may be added; see the checklist in `docs/CONTENT_LICENSING.md`. The classical pieces are covered in `docs/CLASSICAL_REPERTOIRE.md`.
