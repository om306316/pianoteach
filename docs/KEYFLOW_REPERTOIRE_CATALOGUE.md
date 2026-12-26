# KeyFlow repertoire catalogue

The repertoire content set lives in [`content/`](../content) and is produced by [`tools/content/`](../tools/content). This document describes what is in it, how difficulty was assigned, the exact data formats, and what the app can rely on. Rights and sourcing are covered in [CONTENT_LICENSING.md](CONTENT_LICENSING.md); the full per-song listing is generated into [`content/CATALOGUE_TABLES.md`](../content/CATALOGUE_TABLES.md).

## At a glance

| | Count |
|---|---|
| Discoverable catalogue entries | **247** |
| Entries with bundled, playable notes | **86** (76 with one arrangement, 6 with two, 4 with three) |
| Entries that need a user import (metadata only) | **161** (136 copyrighted, 25 public-domain compositions or unverified, no edition sourced) |
| Playable arrangements | **100** (81 full scores, 19 KeyFlow simplifications) |
| Formats | 81 MIDI, 19 MusicXML |
| Bundle size | about 1.2 MB of bytes (`content/scores.json`, base64) |

Entries per category: Classical 66 · Romantic and emotional 45 · Movie and cinematic 24 · **Bollywood 49** · Modern pop 28 · Anime and game 19 · Traditional and folk 16.

Bollywood sub-sections (an entry may be in several): Romantic 31 · Sad and emotional 16 · Classic 12 · Modern 37 · Easy 10 · Advanced 1 · Instrumental 8. Every Bollywood entry is metadata-only: none of those songs has a lawful arrangement bundled, and the app should offer **Import Arrangement** for them, using `searchHints` to suggest a match.

Playable arrangements per level and hand mode:

| Level | Name | Right hand | Left hand | Both hands | Total |
|---|---|---|---|---|---|
| 1 | Very Easy | 2 | 0 | 0 | 2 |
| 2 | Easy | 7 | 2 | 0 | 9 |
| 3 | Beginner two hands | 0 | 0 | 24 | 24 |
| 4 | Intermediate | 0 | 0 | 34 | 34 |
| 5 | Advanced | 0 | 0 | 23 | 23 |
| 6 | Performance | 0 | 0 | 8 | 8 |

A beginner can start with one-hand melodies (*Ode to Joy*, *Au clair de la lune*, *Greensleeves*, *Auld Lang Syne*, *Brahms' Lullaby*, *Minuet in G*, *Gymnopédie No. 1*, *Träumerei*, *Morning Prayer*), then a left-hand bass line (*Ode to Joy*, *Greensleeves*), then the combined melody-plus-bass version, then the original score where one exists. Levels 1–2 are small because the freely licensed repertoire is mostly written for two hands; no level-1 or level-2 content was fabricated for copyrighted songs.

Public-domain starter pieces named in the brief:

| Piece | State |
|---|---|
| Prelude in C (BWV 846) | Playable, level 4 |
| Minuet in G (BWV Anh. 114) | Playable, level 3 original plus level 2 melody |
| Ode to Joy | Playable, levels 1, 2 (left hand) and 3 (KeyFlow simplification) |
| Gymnopédie No. 1 | Playable, original (level 4) plus levels 2 and 3 simplifications; Nos. 2 and 3 also |
| The Entertainer | Playable, level 5 (Mutopia, public domain) |
| Für Elise | Playable, original (level 5) plus a level 3 main-theme version |
| Turkish March (Rondo alla Turca) | Playable, level 6 |
| Greensleeves | Playable, levels 2 (right and left hand) and 3 |
| Moonlight Sonata, 1st movement | Playable, level 5 (CC BY-SA) |
| Clair de Lune, Chopin Nocturne Op. 9/2 and many more | Playable, see the table |
| Canon in D, Chopin Waltz in A minor, Liebestraum, Hungarian Dance No. 5, Clementi sonatinas | Catalogue only: no verified piano edition with MIDI/MusicXML was found |

Sources also cover Chopin preludes, waltzes and études, Schumann *Kinderszenen* and *Album for the Young*, Tchaikovsky *Album for the Young*, Grieg *Lyric Pieces*, Satie Gnossiennes and Gymnopédies, Joplin rags, the Anna Magdalena Notebook, Bach inventions, Burgmüller Op. 100, Brahms, Liszt, Mozart and Beethoven. Indian public-domain tunes could not be verified, so none was bundled.

## Difficulty

A song never has just one difficulty; each arrangement does. The level (1–6) maps to the brief's labels: very easy, easy, beginner, intermediate, advanced, performance. `legacyDifficulty` maps to the app's existing three-step scale (levels 1–3 → `beginner`, 4 → `intermediate`, 5–6 → `advanced`).

Difficulty is **computed from the notes**, then curated:

1. `tools/content/lib/analyze.ts` measures each arrangement: note count, notes per second, peak density, fast-note ratio, simultaneous notes (overall and per hand), chord ratio, pitch range and per-hand span, hand independence and overlap, rhythmic complexity (off-beat, syncopation, distinct durations), chromaticism, length and tempo.
2. A transparent linear model (`content/sources/difficulty-model.json`) turns the features into a continuous `difficultyIndex` (1–6). Its weights were fitted by `tools/content/calibrate.ts` against 51 curated anchor pieces (`content/sources/difficulty-references.json`) whose levels are editorial judgements informed by where such pieces usually sit in graded syllabi, **not** an authoritative grading. Leave-one-out check: 34 of 51 exact, **51 of 51 within one level**, mean error 0.39 levels.
3. Level for a full score = the curated anchor where one exists (`levelSource: "curated-reference"`), otherwise the computed level (`"computed"`). Level for a KeyFlow simplification = the recipe's level (`"recipe"`), which must satisfy structural limits that the verifier enforces: level 1 is right hand, single notes, range at most one octave, tempo at most 80, at most 2.5 notes per second; level 2 is one hand, single notes, range at most two octaves, tempo at most 100; level 3 is both hands with single-note hands. Every arrangement stores its `computedLevel`, `difficultyIndex` and all raw metrics, so the app can re-rank or show details.

Examples (anchor → fitted index): Minuet in G 3 → 3.3 · Schumann *Melodie* 3 → 3.0 · Prelude in C 4 → 3.8 · Träumerei 4 → 3.7 · Für Elise 5 → 5.3 · The Entertainer 5 → 5.1 · Moonlight 5 → 4.5 · Fantaisie-Impromptu 6 → 6.0 · Turkish March 6 → 5.3. The model compresses the top end, which is why a few level-6 anchors are curated rather than computed.

## Hands

* `handMode` is the playing configuration of the file: `right_hand`, `left_hand` or `both_hands`.
* `handsStatus`: `explicit` (the file itself names the hands: all KeyFlow simplifications and the single-track cases), `inferred` (Mutopia piano scores: two staves whose names or LilyPond order identify the upper and lower staff, **and** the upper staff's mean pitch is at least four semitones above the lower), or `unknown` (three-track files: *Åse's Death*, *Romance Op. 28 No. 2*). Hands are never guessed.
* `trackHands` maps the parsed track id (`t2`, `t3`, …) to `left` or `right` for explicit and inferred files. The app's MIDI parser leaves `hand` unset for Mutopia tracks, so the engineering side should apply `trackHands` when ingesting. For `unknown` files, `trackHands` is empty and the app should use hands-together practice only.
* `handAssignment` carries the evidence for each track (`explicit`, `staff-name+register`, `staff-order+register`, `single-track`, `unknown`).

## Measures, pickups and tempo

* `measureCount` is the number of written bars after any pickup. `appMeasureCount` is what the app's parser reports as `totalMeasures`. For MusicXML they differ by one when there is a pickup (the parser counts the pickup bar); for MIDI the app builds bars from beat zero, so with a pickup its bar *n* starts `pickupBeats` earlier than written bar *n*.
* `pickupBeats` (from the score's `\partial`, cross-checked against the bar arithmetic) lets the app realign MIDI measure numbers. It is `0` when there is no pickup.
* `timeSignatureChanges: true` (*Première Arabesque*, *Wedding Day at Troldhaugen*) means `measureCount` is the app's own count and the analyzer's single-meter arithmetic does not apply.
* Mutopia's MIDI tempo is a placeholder from the score's `\tempo`, there are no dynamics, and repeats are not unfolded (each section is written once). KeyFlow simplifications set their own tempo (the recipe's `tempo`).

## File formats

| Path | What |
|---|---|
| `content/catalogue.json` | The catalogue (schema below). |
| `content/licensing-manifest.json` | One record per playable file, plus the derivation sources. |
| `content/scores.json` | `{ "<arrangementId>": "<base64 of the exact file bytes>" }`, no prefix, no wrapper. |
| `content/arrangements/<songId>/<arrangementId>.mid` or `.musicxml` | The files themselves. |
| `content/CREDITS.md`, `content/CATALOGUE_TABLES.md`, `content/verification-report.json` | Generated reports. |
| `content/sources/` | Curated seeds, the Mutopia lock, recipes and the difficulty model: the inputs of the build. |

### IDs and file names

* Song id: lower-case kebab-case, stable (for example `bach-prelude-in-c-major-bwv-846`, `tum-hi-ho`).
* Arrangement id = file name without extension. `<songId>--score` is the full score; KeyFlow simplifications are `<songId>--l<level>-<kind>` with kind `melody`, `bass-line`, `two-hands` or `theme-a` (for example `ode-to-joy--l1-melody`).
* Existing KeyFlow lesson ids are `keyflow-<lesson>`; the catalogue never uses that prefix.

### `catalogue.json`

```jsonc
{
  "schemaVersion": 1, "catalogueVersion": 1, "contentDate": "YYYY-MM-DD",
  "notes": [...], "files": { "licensingManifest": "...", "scores": "...", "credits": "..." },
  "categories":        [{ "id", "label", "description" }],
  "collections":       [{ "id", "label" }],
  "bollywoodSections": [{ "id", "label" }],
  "levels":            [{ "level", "difficulty", "label", "meaning" }],
  "counts": { "songs", "songsByCategory", "songsByContentStatus", "bollywoodBySection", "arrangements",
              "arrangementsByLevel", "arrangementsByHandMode", "arrangementsByRightsStatus",
              "arrangementsByKind", "arrangementsByFormat" },
  "songs": [Song]
}
```

`Song` (extends the brief's `Song`; `isFavorite` is user state and is not stored):

```jsonc
{
  "id": "tum-hi-ho",
  "title": "Tum Hi Ho",
  "composer": "Mithoon", "artist": "Arijit Singh",          // composer vs performer
  "movie": "Aashiqui 2", "album": null, "opus": null, "year": 2013, "era": null,
  "category": "bollywood",   // classical | romantic_emotional | cinematic | bollywood | modern_pop | anime_game | traditional_folk
  "genres": ["bollywood", "film"],
  "collections": ["bollywood-piano"],  // classical-essentials | popular-piano-pieces | beginner-favourites | emotional-piano | bollywood-piano | movie-soundtracks | modern-pop | anime-and-game-music
  "bollywoodSections": ["romantic", "modern", "easy"],  // Bollywood only: romantic | sad_emotional | classic | modern | easy | advanced | instrumental
  "searchHints": ["Tum Hi Ho Aashiqui 2", "tum_hi_ho", "तुम ही हो", "Arijit Singh", "Mithoon"],
  "discoverable": true,
  "artwork": null,                      // always null: no artwork is bundled
  "copyright": { "status": "copyrighted", "note": "..." },  // copyrighted | public_domain_composition | unverified
  "contentStatus": "user_import_required",   // "available" when arrangements is not empty
  "arrangements": []                    // only real, playable arrangements, never placeholders
}
```

`Arrangement` (extends the brief's `SongArrangement`; `contentStatus` is always `"available"` here because unavailable arrangements are not listed):

```jsonc
{
  "id": "bach-prelude-in-c-major-bwv-846--score", "songId": "bach-prelude-in-c-major-bwv-846",
  "title": "Original score",
  "level": 4, "difficulty": "intermediate", "legacyDifficulty": "intermediate",
  "levelSource": "curated-reference",   // curated-reference | computed | recipe
  "computedLevel": 4,
  "handMode": "both_hands", "handsStatus": "inferred",   // explicit | inferred | unknown
  "tempo": 60, "timeSignature": "4/4", "timeSignatureChanges": false, "keySignature": null,
  "durationMs": 140000, "measureCount": 35, "appMeasureCount": 35, "pickupBeats": 0,
  "noteRange": { "min": 36, "max": 81 },
  "sourceFormat": "midi",               // midi | musicxml
  "contentStatus": "available",
  "kind": "full-score",                 // full-score | simplified
  "rightsStatus": "public_domain",      // public_domain | licensed | original
  "license": "LicenseRef-Public-Domain",   // SPDX id, or null for KeyFlow originals
  "contentUri": "content/arrangements/<songId>/<id>.mid",
  "scoreFile": { "path": "...", "mediaType": "audio/midi", "bytes": 4676, "sha256": "..." },
  "handAssignment": [{ "trackId": "t2", "trackName": "lower:2", "hand": "left", "source": "staff-name+register" }, ...],
  "trackHands": { "t2": "left", "t3": "right" },
  "metrics": { "noteCount", "rightNoteCount", "leftNoteCount", "notesPerSecond", "peakNotesPerSecond", "fastNoteRatio",
               "maxSimultaneous", "maxSimultaneousPerHand", "chordRatio", "pitchSpan", "handSpan", "handIndependence",
               "bothHandsActiveRatio", "rhythmicComplexity", "outOfKeyRatio", "distinctDurations",
               "difficultyIndex", "difficultyScore" },
  "attribution": "...",
  "derivedFrom": null                   // simplifications: { mutopiaPieceId, sourceFile, sourceSha256, recipeId }
}
```

Differences from the brief's interface: `sourceFormat` is the *file* format (`musicxml` for KeyFlow simplifications, whose provenance is `rightsStatus: "original"`); `level` and metrics are added; `handMode` for a two-staff piano score is `both_hands` even when the staves are only inferred (`handsStatus` tells the app how far to trust the split).

### `licensing-manifest.json`

```jsonc
{
  "schemaVersion": 1, "contentDate": "...", "policy": ["..."],
  "files": [{
    "arrangementId", "songId", "file", "mediaType", "bytes", "sha256",
    "kind", "rightsStatus",
    "license": { "spdx", "name", "url", "attributionRequired", "shareAlike", "note?" },
    "attribution", "restrictions": ["..."],
    "composer": { "name", "years", "diedYear" },
    "source": { "kind": "mutopia-project", "pieceId", "pieceInfoUrl", "fileUrl", "lilypondUrl", "lilypondSha256",
                "edition", "maintainer", "retrievedAt" },        // null for simplifications
    "derivation": { "method", "recipeId", "recipeFile", "from": { "kind", "pieceId", "pieceInfoUrl", "file", "sha256", "license", "retrievedAt" }, "note" },  // null for full scores
    "verification": { "status": "verified", "checks": ["..."], "parserWarnings": ["..."] }
  }],
  "derivationSources": [{ "songId", "file", "bytes", "sha256", "role", "license", "mutopiaPieceId", "pieceInfoUrl", "fileUrl", "lilypondUrl", "lilypondSha256", "edition", "maintainer", "retrievedAt" }]
}
```

Every record describes only content that is lawful to ship; there are no unverified permissions and no personal imports.

## Ingestion notes for the app

* Load `catalogue.json` for the browse/search UI; load a score's bytes from `scores.json[arrangementId]` (base64 → bytes) and pass them to `parseMusicFile({ id, name, bytes })` with the file name from `contentUri` so the extension picks the parser. Both parsers handle every bundled file (see the verification record).
* Search should include `title`, `composer`, `artist`, `movie`, `album` and `searchHints` (accents folded; hints include romanised and Devanagari/Japanese spellings).
* Never show **Play** for an entry whose `arrangements` array is empty. Show **Import Arrangement** and use `searchHints` to match an imported file to the entry.
* Collections (`popular-piano-pieces`, `beginner-favourites`, `classical-essentials`, `emotional-piano`, `bollywood-piano`, `movie-soundtracks`, `modern-pop`, `anime-and-game-music`) map onto the library sections; *Continue Learning*, *Recently Added*, *My Imported Songs* and *My Favourites* are user state or the app's own and are not in the content set.
* Adding a song or arrangement needs no app code change: edit the seeds, rebuild and verify (see [`content/README.md`](../content/README.md)).

## Existing content audit

The app's 25 curriculum lessons (`src/engine/curriculum.ts`) are original KeyFlow exercises (`composer: "KeyFlow"`, `sourceType: "manual"`, ids `keyflow-<lesson>`, for example *Right-hand arch*, *Pass the phrase*, *Three steps around*). None is a named repertoire piece, so none maps to a catalogue entry and nothing was changed or duplicated. The generic song fixtures (`src/data/fixtures.ts`) are test data. The music parsers (`src/music/*`) accept `.mid`, `.midi`, `.musicxml`, `.xml`, `.mxl` and `.wav`; PDF goes through the OMR pipeline. All catalogue files use MIDI or MusicXML, so no parser change is required. No file under `src/`, `app/`, `android/` or the package manifests was edited.

## Verification

`npx tsx tools/content/verify.ts` runs 54 checks against the bytes in `scores.json`, and `npx tsx --test tools/content/verify.test.ts` runs the same checks as test cases (55 pass, 0 fail). Highlights: every bundled file loads, parses to notes with the catalogue's tempo, time signature, measure count, duration and pitch range, every note lies inside its measure so the sheet-music grid and falling tiles agree, hands are explicit, register-confirmed or `unknown`, hashes agree between file, `scores.json`, catalogue and manifest, derived files regenerate from their recipes byte for byte, and metadata-only entries carry no notes. The package script `test` does not currently include `tools/content/*.test.ts` (engineering owns `package.json`); run the command above or add the glob.

## Known limits

* Level 1 and 2 content is scarce (11 arrangements) because it exists only for public-domain works that could be lawfully simplified.
* Hands are `unknown` for two three-track scores; three files emit a parser warning (see CONTENT_LICENSING.md).
* Mutopia MIDI has placeholder tempo, no dynamics, and repeats are not unfolded.
* There is no sheet-music image or PDF preview in the content set; the app draws notation from the parsed notes.
* The catalogue is metadata-accurate to the best of the sources used but is editorial: release years and sub-section tags (for example "Easy Bollywood") are curated judgements, not claims about published arrangements.
