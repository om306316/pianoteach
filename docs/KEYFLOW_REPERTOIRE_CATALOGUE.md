# KeyFlow repertoire catalogue

The repertoire content set lives in [`content/`](../content) and is produced by [`tools/content/`](../tools/content). This document describes what is in it, how difficulty was assigned, the exact data formats, and what the app can rely on. Rights and sourcing are covered in [CONTENT_LICENSING.md](CONTENT_LICENSING.md); the full per-song listing is generated into [`content/CATALOGUE_TABLES.md`](../content/CATALOGUE_TABLES.md).

## At a glance

| | Count |
|---|---|
| Discoverable catalogue entries | **261** |
| Entries with bundled, playable notes | **101** (86 with one arrangement, 8 with two, 5 with three, 1 with four, 1 with five) |
| Entries that need a user import (metadata only) | **160** (142 copyrighted, 16 public-domain compositions with no verified edition, 2 unverified) |
| Playable arrangements | **126**: 98 `full-score` (83 Mutopia scores, 1 live performance, 8 Open Score Library easy-piano arrangements and 6 Noctave piano editions), 3 `midi-melody`, 21 KeyFlow simplifications, 4 transcriptions |
| Rights classes of the playable arrangements | 81 public domain or CC0 · 21 Creative Commons with conditions · 24 KeyFlow originals (no licence applied) · 0 user-imported · 0 research-only |
| Formats | 87 MIDI, 39 MusicXML (33 plain `.musicxml`, 6 compressed `.mxl`) |
| Bundle size | 1,373,277 bytes decoded (sum of `scoreFile.bytes`); 1,836,746 bytes as base64 JSON in `content/scores.json` (LF). |

Entries per primary category (playable/total): Classical 59/69 · Romantic and emotional 29/45 · Movie and cinematic 0/24 · **Bollywood 1/50** · Modern pop 2/30 · Anime and game 0/25 · Traditional and folk 10/18. Shelves use collections across categories: three classical works appear on Anime and one Bollywood melody on Movie Soundtracks. *Sakura Sakura* remains Japanese folk, not screen music.

Entries per collection (an entry may be in several): `beginner-favourites` 61 · `classical-essentials` 59 · `bollywood-piano` 50 · `popular-piano-pieces` 44 · `emotional-piano` 37 · `advanced-piano-pieces` 34 · `movie-soundtracks` 32 · `modern-pop` 30 · `anime-and-game-music` 31 (legacy) · `romantic-piano` 22 · `anime-japanese` 23 · `video-game-music` 9.

Bollywood sub-sections (an entry may be in several): Romantic 31 · Sad and emotional 16 · Classic 12 · Modern 37 · Easy 10 · Advanced 1 · Instrumental 9. *Ekla Cholo Re* has a playable instrumental melody. The other 49 titles require an import.

Playable arrangements per level and hand mode:

| Level | Name | Right hand | Left hand | Both hands | Total |
|---|---|---|---|---|---|
| 1 | Very Easy | 2 | 0 | 0 | 2 |
| 2 | Easy | 9 | 3 | 0 | 12 |
| 3 | Beginner | 3 | 0 | 36 | 39 |
| 4 | Intermediate | 1 | 0 | 37 | 38 |
| 5 | Advanced | 0 | 0 | 24 | 24 |
| 6 | Performance | 0 | 0 | 11 | 11 |

The level describes difficulty, not the number of hands. The table counts catalogue arrangements, not practice splits. Library distinguishes **One hand** and **Two hands** from the **Left** and **Right** practice filters. *Sakura Sakura* is “Level 3 · Beginner · Right hand”; 120 BPM is the playback default, not an instruction in the print.

A beginner can start with one-hand melodies, then a left-hand bass line (*Ode to Joy*, *Canon in D*, *Greensleeves*), then the combined melody-plus-bass version. Four pieces have a short two-hand Noctave easy version at level 3 before their full score: *Canon in D*, Prelude in C, *The Entertainer* and the Turkish March. The right-hand level 3 files are *Sakura Sakura*, *Ekla Cholo Re* and J-Pop Study 12716.

## Playable genre additions

Five new MIDI files add 8,428 notes to `3023c77`. All 121 existing arrangement records, manifest records and bundled files are unchanged.

* **Anime / Japanese:** [*Your Lie in April*, ESCL-4302](https://www.kimiuso.jp/sp/music/soundtrack.html) features Chopin's *Revolutionary Étude* (track 13, 2,082 notes) and *Ballade No. 1* (track 14, 5,013 notes). Both are two-hand L6 Mutopia piano scores, not anime performances. The existing *Clair de Lune* (track 10) is also searchable there, not another new file.
* **Bollywood / Movie Soundtracks:** Tagore's *Ekla Cholo Re*, featured on the [*Kahaani* soundtrack](https://music.apple.com/tm/album/kahaani-original-motion-picture-soundtrack/1117379563), uses the [Swaralipi Corpus](https://github.com/indranilbanerjee/tagore-swaralipi/tree/e50cc361e63a91979f4242effcd14511b4945756) melody, not the film arrangement. The 359 notes retain their original timing at 84 BPM. The source has no meter and uses a flute placeholder. The piano edition uses a 6/4 study grid: one quarter per matra, 72 Dadra cycles of 3+3.
* **Modern Pop:** [Keynata Commons](https://github.com/carf-coder/keynata-commons/tree/f4b3d0582c7a1ecb725634383ccd41379d2587a2/release) published two machine-composed J-pop guides: `karaoke_12716` (Komuro progression, 450 notes, L3) and `karaoke_12280` (Royal Road progression, 524 notes, L4). These are descriptive study titles, not hits or human performances. Removing track 5 from each guide leaves exactly the backing version's pitch, channel, program, velocity and tick events. The practice edition keeps the conductor and that 96-bar piano guide, not the other piano, bass or drum tracks.

`midi-melody` identifies these three right-hand studies. The hand label is editorial. `derivedFrom` names the original MIDI URL, SHA-256 and one-based source track. `source` in the manifest includes the raw path and hashes of the original, metadata and music terms; `derivation` describes the changes and reproduction script. The [lock](../content/sources/midi-melodies.json) also pins the practice bytes. No melody notes were added, transposed or quantized.

## Priority coverage

All **60 requests** resolve to **63 catalogue entries**. Pokémon, Zelda and Final Fantasy each have two examples. **10 requests** have 22 offline editions (9 original MIDI files, 13 printed editions played through the MIDI engine). **50 requests** need a local import. Lesson exercises and private files do not count toward the inventory.

| Requests | Playable offline | Import required |
|---|---|---|
| Anime/Japanese and games (12) | None | Merry-Go-Round of Life, One Summer's Day, Sparkle, Nandemonaiya, Unravel, Fairy Tail Main Theme, Pokémon themes (Pokémon Theme and Mezase Pokémon Master), One Piece themes (We Are!), Attack on Titan themes (Guren no Yumiya), Gate of Steiner, Zelda themes (Zelda's Lullaby and Song of Storms), Final Fantasy piano arrangements (Aerith's Theme and To Zanarkand) |
| Romantic and emotional (9) | None | River Flows in You, Kiss the Rain, Mariage d'Amour, Nuvole Bianche, Experience, Comptine d'un autre été, Ballade pour Adeline, Una Mattina, A Thousand Years |
| Classical (11) | Canon in D, Für Elise, Moonlight Sonata (first movement), Clair de Lune, Gymnopédie No. 1, Nocturne Op. 9 No. 2, Turkish March, Prelude in C Major, The Entertainer, Liebestraum No. 3 (29-bar easy version) | Chopin Waltz in A minor **B.150**. The reviewed scores lose grace notes in playback. The playable Waltz in B minor is a different work. |
| Cinematic (6) | None | Mia & Sebastian's Theme, Cornfield Chase, First Step, Time (Inception), Hedwig's Theme, Concerning Hobbits |
| Pop (10) | None | Someone Like You, Another Love, Perfect, All of Me, Fix You, Golden Hour, Photograph, Let Her Go, Lovely, Shallow |
| Bollywood (12) | None | Tum Hi Ho, Channa Mereya, Agar Tum Saath Ho, Kal Ho Naa Ho, Kabira (not Encore), Kesariya, Raabta, Phir Le Aya Dil, Zara Zara, Pehla Nasha, Hawayein, O Maahi |

**Change from `c279b30`:** one additional file, no new title. All 120 earlier editions (81 MIDI and 39 printed) are unchanged. [IE's live *The Entertainer*](https://commons.wikimedia.org/wiki/File:The_Entertainer_-_Scott_Joplin.mid) adds 2,655 notes and 412 sustain events. The [source lock](../content/sources/commons-midi-lock.json) pins the original 18,077-byte file, `joplin-the-entertainer--ie-live-2007.mid`. Its 108 bars are a MIDI time grid, not the 152 bars of the Mutopia edition. The final key release is at 230.284 s, followed by a pedal lift and silence; the file ends at 235.613 s. No notes were quantized or split between hands.

Run `npx tsx --test tools/content/priorities.test.ts` for the literal queries, import matching and availability checks. The [practice report](../content/qa/practice-report.json) covers 126 editions in 1,197 runs with simulated input, not a device or speakers. Mido 1.3.3 matched all 86,831 notes from 87 MIDI files, both on first parse and after bundled loading (1,827 checks per route; maximum endpoint difference `2.3283064365386963e-10` ms). The 39 printed editions contribute 5,222 notes separately.

## Public-domain starter pieces

| Piece | State |
|---|---|
| Prelude in C (BWV 846) | Playable, level 4 (Mutopia) plus a level 3 Noctave easy version of bars 1–11 and 32–35 (CC0) |
| Minuet in G (BWV Anh. 114) | Playable, level 3 original plus level 2 melody |
| Ode to Joy | Playable, levels 1, 2 (left hand) and 3 (KeyFlow simplification, plus a CC0 easy-piano arrangement) |
| Gymnopédie No. 1 | Playable, original (level 4) plus levels 2 and 3 simplifications; Nos. 2 and 3 also |
| The Entertainer | Level 3 Noctave easy introduction and first theme, level 5 Mutopia score and level 6 live performance (combined practice only) |
| Für Elise | Playable: original (level 5), a CC0 main-theme arrangement (level 3) and a KeyFlow theme-A version (level 3) |
| Turkish March (Rondo alla Turca) | Playable, level 6 (Mutopia) plus a level 3 Noctave easy refrain (CC0) |
| Greensleeves | Playable, levels 2 (right and left hand) and 3 |
| Moonlight Sonata, 1st movement | Playable, level 5 (CC BY-SA) |
| Canon in D | Playable, levels 2–4. Level 2: right hand and left hand, KeyFlow derivations of the 13-bar CC0 easy-piano setting. Level 3: that setting, or an 11-bar Noctave easy version (CC BY 4.0). Level 4: a 57-bar Noctave piano arrangement of the whole canon (CC BY 4.0), first violin over the bass. No level 1, and no score that keeps all three violin lines |
| Liebestraum No. 3 | Playable, level 4: a 29-bar Noctave easy version of the theme, last verse and ending (CC0). The complete piece is not bundled |
| Clair de Lune, Chopin Nocturne Op. 9/2 and many more | Playable, see the table |
| Chopin Waltz in A minor, Hungarian Dance No. 5, Clementi sonatinas | Catalogue only: no piano edition that is both verified and accurate in KeyFlow was found (the PDMX/MuseScore and Noctave files reviewed for two of them are held or rejected; see [CLASSICAL_REPERTOIRE.md](CLASSICAL_REPERTOIRE.md)) |

Sources also cover Chopin preludes, waltzes and études, Schumann *Kinderszenen* and *Album for the Young*, Tchaikovsky *Album for the Young*, Grieg *Lyric Pieces*, Satie Gnossiennes and Gymnopédies, Joplin rags, the Anna Magdalena Notebook, Bach inventions, Burgmüller Op. 100, Brahms, Liszt, Mozart and Beethoven, plus eight Open Score Library CC0 easy-piano arrangements, six Noctave piano editions, the CC0 *Alouette* melody and three reviewed KeyFlow transcriptions of public-domain prints (*The Montreal Bazaar Waltz*, a 1929 *Alouette* piano arrangement, and the 1888 *Sakura Sakura* melody from the National Diet Library).

## Difficulty

A song never has just one difficulty; each arrangement does. The level (1–6) maps to the brief's labels: very easy, easy, beginner, intermediate, advanced, performance. `legacyDifficulty` maps to the app's existing three-step scale (levels 1–3 → `beginner`, 4 → `intermediate`, 5–6 → `advanced`).

Difficulty is **computed from the notes**, then curated:

1. `tools/content/lib/analyze.ts` measures each arrangement: note count, notes per second, peak density, fast-note ratio, simultaneous notes (overall and per hand), chord ratio, pitch range and per-hand span, hand independence and overlap, rhythmic complexity (off-beat, syncopation, distinct durations), chromaticism, length and tempo.
2. A transparent linear model (`content/sources/difficulty-model.json`) turns the features into a continuous `difficultyIndex` (1–6). Its weights were fitted by `tools/content/calibrate.ts` against 51 curated anchor pieces (`content/sources/difficulty-references.json`) whose levels are editorial judgements informed by where such pieces usually sit in graded syllabi, **not** an authoritative grading. Leave-one-out check: 34 of 51 exact, **51 of 51 within one level**, mean error 0.39 levels.
3. Level for a full score = the curated anchor where one exists (`levelSource: "curated-reference"`), otherwise the computed level (`"computed"`). Level for a KeyFlow simplification = the recipe's level (`"recipe"`), which must satisfy structural limits that the verifier enforces: level 1 is right hand, single notes, range at most one octave, tempo at most 80, at most 2.5 notes per second; level 2 is one hand, single notes, range at most two octaves, tempo at most 100, at most 4 notes per second; level 3 is both hands with single-note hands. A computed level of 1 or 2 is raised until the file meets that level's limits, tempo included, so a file with no tempo mark is judged at the app's 120 BPM default. Every arrangement stores its `computedLevel`, `difficultyIndex` and all raw metrics, so the app can re-rank or show details.

Examples (anchor → fitted index): Minuet in G 3 → 3.3 · Schumann *Melodie* 3 → 3.0 · Prelude in C 4 → 3.8 · Träumerei 4 → 3.7 · Für Elise 5 → 5.3 · The Entertainer 5 → 5.1 · Moonlight 5 → 4.5 · Fantaisie-Impromptu 6 → 6.0 · Turkish March 6 → 5.3. The model compresses the top end, which is why a few level-6 anchors are curated rather than computed.

## Hands

* `handMode` is the playing configuration of the file: `right_hand`, `left_hand` or `both_hands`.
* `handsStatus`: `explicit` (hand or staff markings in the score), `inferred` (Mutopia piano scores: two staves whose names or LilyPond order identify the upper and lower staff, **and** the upper staff's mean pitch is at least four semitones above the lower), or `unknown` (three tracks in *Åse's Death* and *Romance Op. 28 No. 2*, one unmarked track in the live *Entertainer*).
* `trackHands` maps a track id (`t1`, `t2`, …) to `left` or `right`. `readMidi` recognizes explicit, unambiguous hand labels in track and instrument names. For 84 MIDI editions, `arrangementSong` overlays the reviewed `trackHands` assignments. The three `unknown` editions have an empty map and offer combined practice only. On private MIDI imports, an unmarked part stays unassigned until the learner marks it. A hand suggestion or estimated staff does not count as an assignment.
* For the single-hand and two-track MusicXML files (21 simplifications, the CC0 *Alouette* melody and the 1888 *Sakura Sakura* melody) the parser already sets the hand, and `trackHands` agrees with it.
* **Two-staff MusicXML files** (the 8 Open Score Library arrangements, the two Internet Archive scan transcriptions and the 6 Noctave `.mxl` editions) parse to one track with `hand: 'both'`; each note carries `staff` 1 or 2 and `hand` `right` or `left`. `trackHands` is **empty** for them; use `note.staff` and `note.hand`. The parser's warning "Hands are suggested from the two staves…" is expected. The verifier checks that staff 1 sits above staff 2 in register.
* `handAssignment` carries the evidence for each track (`explicit`, `staff-name+register`, `staff-order+register`, `single-track`, `unknown`).

## Measures, pickups and tempo

* `measureCount` counts bars after any pickup. `appMeasureCount` is what the app's parser reports as `totalMeasures`. For MusicXML they differ by one when there is a pickup (the parser counts the pickup bar); for MIDI the app builds bars from beat zero, so with a pickup its bar *n* starts `pickupBeats` earlier than written bar *n*. A live MIDI has an estimated grid. Its duration and bar count include trailing events and silence through the end of the file; difficulty reflects the played notes.
* `pickupBeats` (from the score's `\partial`, cross-checked against the bar arithmetic) lets the app realign MIDI measure numbers. It is `0` when there is no pickup.
* `timeSignatureChanges: true` (*Première Arabesque*, *Wedding Day at Troldhaugen*) means `measureCount` is the app's own count and the analyzer's single-meter arithmetic does not apply.
* Mutopia's MIDI tempo is a placeholder from the score's `\tempo`, there are no dynamics, and repeats are not unfolded (each section is written once). KeyFlow simplifications set their own tempo (the recipe's `tempo`).

## File formats

| Path | What |
|---|---|
| `content/catalogue.json` | The catalogue (schema below). |
| `content/licensing-manifest.json` | One record per playable file (with its `provenance`), plus the derivation, transcription and scan sources and `contentClasses`. |
| `content/scores.json` | `{ "<arrangementId>": "<base64 of the exact file bytes>" }`, no prefix, no wrapper. Canonical verification and the offline build use every entry. [Optional packs](SONG_CONTENT_PIPELINE.md) omit selected payloads only from the alternate build input. |
| `content/arrangements/<songId>/<arrangementId>.mid`, `.musicxml` or `.mxl` | The files themselves. `.mxl` is compressed MusicXML (a zip archive), kept byte for byte as Noctave published it. |
| `content/CREDITS.md`, `content/CATALOGUE_TABLES.md`, `content/verification-report.json` | Generated reports. |
| `content/sources/` | Curated seeds (including `metadata-overlay.json`), the Mutopia, Commons, Open Score Library, Noctave and derivation locks, recipes, the raw scans and review notes, and the difficulty model: the inputs of the build. |

### IDs and file names

* Song id: lower-case kebab-case, stable (for example `bach-prelude-in-c-major-bwv-846`, `tum-hi-ho`). Song and arrangement ids are at most 180 characters and never start with `keyflow-`, `drill:` or `import:`. A new arrangement id is needed if its notes materially change; existing ids were not changed by later increments.
* Arrangement id = file name without extension, with two historical exceptions whose files were ingested byte for byte under the names the reviewing session gave them: `duff-montreal-bazaar-waltz--keyflow-transcription` is stored as `duff-montreal-bazaar-waltz--keyflow-scan-transcription.musicxml`, and `alouette--keyflow-1929-piano` as `alouette--keyflow-1929-piano-transcription.musicxml`. Always load a file from `contentUri` (or `scoreFile.path`, which is the same) and never build a path from the id; the verifier checks that every catalogue path exists and that no other file sits in `content/arrangements/`. `<songId>--score` is the full Mutopia score; KeyFlow simplifications are `<songId>--l<level>-<kind>` with kind `melody`, `melody-right-hand`, `bass-line`, `two-hands` or `theme-a` (for example `ode-to-joy--l1-melody`, `pachelbel-canon-in-d--l2-melody-right-hand`); other sources have a descriptive suffix: `--osl-<name>` (Open Score Library, CC0), `--noctave-<name>` (Noctave: `--noctave-piano`, `--noctave-easy`), `--commons-cc0-melody-rh` (Wikimedia Commons), `--keyflow-transcription` or `--keyflow-1929-piano` (Internet Archive scan transcriptions) and `--keyflow-1888-melody-rh` (the National Diet Library *Sakura Sakura* melody, whose file name follows the rule).
* Existing KeyFlow lesson ids are `keyflow-<lesson>`; the catalogue never uses that prefix.

### `catalogue.json`

```jsonc
{
  "schemaVersion": 1, "catalogueVersion": 1, "contentDate": "YYYY-MM-DD",
  "notes": [...], "files": { "licensingManifest": "...", "scores": "...", "credits": "..." },
  "categories":        [{ "id", "label", "description" }],
  "collections":       [{ "id", "label", "description?", "legacy?", "replacedBy?", "derived?" }],
  "bollywoodSections": [{ "id", "label" }],
  "levels":            [{ "level", "difficulty", "label", "meaning" }],
  "counts": { "songs", "songsByCategory", "songsByContentStatus", "bollywoodBySection", "arrangements",
              "arrangementsByLevel", "arrangementsByHandMode", "arrangementsByRightsStatus",
              "arrangementsByKind", "arrangementsByFormat" },
  "songs": [Song]
}
```

Collection ids (stable): `anime-japanese`, `video-game-music`, `romantic-piano`, `emotional-piano`, `classical-essentials`, `movie-soundtracks`, `modern-pop`, `bollywood-piano`, `beginner-favourites`, `popular-piano-pieces` and the derived `advanced-piano-pieces` (`derived.minLevel: 5`, already materialised on each qualifying song's `collections`). The legacy `anime-and-game-music` (`legacy: true`, `replacedBy: ["anime-japanese", "video-game-music"]`) is kept for compatibility and is always the exact union of the two. Anime/Japanese and video-game music are distinct (an entry such as *Gate of Steiner*, which exists as both an anime and a game, is in both), and Romantic Piano and Emotional Piano are distinct (an entry can be in both).

`Song` (extends the brief's `Song`; `isFavorite` is user state and is not stored). Fields marked + were added after the first release; all are optional and additive:

```jsonc
{
  "id": "tum-hi-ho",
  "title": "Tum Hi Ho",
  "composer": "Mithoon", "artist": "Arijit Singh",          // display strings, derived from credits[] where present
  "movie": "Aashiqui 2", "album": null, "opus": null, "year": 2013, "era": null,
  "yearKind": "album-release",          // + only when the year is not the composition year (for example Experience 2013, Ballade pour Adeline 1977)
  "category": "bollywood",   // classical | romantic_emotional | cinematic | bollywood | modern_pop | anime_game | traditional_folk
  "genres": ["bollywood", "film"],      // anime and game entries: genres "anime" / "game" are derived from medium
  "collections": ["bollywood-piano"],
  "bollywoodSections": ["romantic", "modern", "easy"],  // Bollywood only: romantic | sad_emotional | classic | modern | easy | advanced | instrumental
  "credits": [{ "role": "composer", "name": "Mithoon" }],     // + role: composer | lyricist | performer | arranger; optional "version" for a specific cut or recording
  "composers": ["Mithoon"], "lyricists": [], "performers": ["Arijit Singh"],   // + derived from credits[]
  "medium": ["anime"],                  // + anime | game | film | tv; required on anime_game entries
  "appearsIn": [{ "title": "Samba", "medium": "film", "year": 2014, "note": "…" }],   // + film, series or game associations (searchable)
  "searchHints": ["Tum Hi Ho Aashiqui 2", "tum_hi_ho", "तुम ही हो", "Arijit Singh", "Mithoon"],
  "avoidMatching": ["Kabira (Encore)"], // + names that must NOT match this entry in import matching; never also a search hint
  "metadataSources": [{ "label", "url?", "supports", "use": "credit-evidence" | "research-only" }],   // + where credits and associations came from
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
  "sourceFormat": "midi",               // midi | musicxml (compressed .mxl files are also musicxml; scoreFile.mediaType and the .mxl extension tell them apart)
  "contentStatus": "available",
  "kind": "full-score",                 // full-score | midi-melody | simplified | transcription. full-score = the complete file as its publisher supplied it, unmodified by KeyFlow;
                                        // it can itself be a simplified or partial arrangement (the 8 Open Score Library easy-piano files and the Noctave easy versions are), so it does not mean "the composer's complete original"
  "scope": "…",                         // + optional, present only on the 6 Noctave editions: how much of the piece the file covers (the title says the same in short). Show it with the title
  "rightsStatus": "public_domain",      // public_domain | licensed | original
  "license": "LicenseRef-Public-Domain",   // SPDX id, or null for KeyFlow originals
  "licenseName": "Public Domain",       // + from the manifest: human-readable licence name (for originals, a label such as "KeyFlow original arrangement of a public-domain work", not a licence)
  "licenseUrl": null,                   // + from the manifest: licence URL, or null
  "rightsClass": "public_domain",       // + public_domain | licensed | original_keyflow (user_imported and research_only never occur in the bundle)
  "sourceUrl": "https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=5",   // + always set: the source page (Mutopia, Open Score Library or Noctave piece page, Commons file page, Internet Archive record); equals the manifest's provenance.originUrl. For a KeyFlow derivation it is the page of the file it was derived from
  "contentUri": "content/arrangements/<songId>/<id>.mid",   // the file's real path; two historical files are not named after their id (see IDs and file names)
  "scoreFile": { "path": "...", "mediaType": "audio/midi", "bytes": 4676, "sha256": "..." },   // path always equals contentUri. mediaType: audio/midi | application/vnd.recordare.musicxml+xml (plain) | application/vnd.recordare.musicxml (compressed .mxl)
  "handAssignment": [{ "trackId": "t2", "trackName": "lower:2", "hand": "left", "source": "staff-name+register" }, ...],
  "trackHands": { "t2": "left", "t3": "right" },   // reviewed assignments over file labels; {} for unknown hands or two-staff MusicXML (use note.staff / note.hand)
  "metrics": { "noteCount", "rightNoteCount", "leftNoteCount", "notesPerSecond", "peakNotesPerSecond", "fastNoteRatio",
               "maxSimultaneous", "maxSimultaneousPerHand", "chordRatio", "pitchSpan", "handSpan", "handIndependence",
               "bothHandsActiveRatio", "rhythmicComplexity", "outOfKeyRatio", "distinctDurations",
               "difficultyIndex", "difficultyScore" },
  "attribution": "...",
  "derivedFrom": null                   // simplifications: { arrangementId?, mutopiaPieceId?, sourceFile, sourceSha256, recipeId }; Commons transcription: { commonsFile, … }; Internet Archive scan transcriptions: { scanUrl, scanSha256 }; NDL transcription: { scanUrl, frames: [{ url, sha256 }] }
}
```

Differences from the brief's interface: `sourceFormat` is the *file* format (`musicxml` for KeyFlow simplifications, whose provenance is `rightsStatus: "original"`); `level` and metrics are added; `handMode` for a two-staff piano score is `both_hands` even when the staves are only inferred (`handsStatus` tells the app how far to trust the split). `kind: "transcription"` covers four files: the CC0 Commons melody (`rightsStatus: "public_domain"`) and the three scan transcriptions (`rightsStatus: "original"`, no licence); the manifest's `source.kind` tells them apart.

### `licensing-manifest.json`

```jsonc
{
  "schemaVersion": 1, "contentDate": "...", "policy": ["..."],
  "contentClasses": { "public_domain": 81, "licensed": 21, "original_keyflow": 24, "user_imported": 0, "research_only": 0 },
  "files": [{
    "arrangementId", "songId", "file", "mediaType", "bytes", "sha256",
    "kind", "rightsStatus",
    "license": { "spdx", "name", "url", "attributionRequired", "shareAlike", "note?" },
    "attribution", "restrictions": ["..."],
    "composer": { "name", "years", "diedYear" },
    "source": { "kind": "mutopia-project" | "open-score-library" | "wikimedia-commons" | "commons-midi" | "tagore-swaralipi" | "keynata-commons" | "internet-archive-scan" | "ndl-scan" | "noctave", … },   // kind-specific fields: page and file URLs, hashes, revision, maintainer or author, retrievedAt; null for derived simplifications.
                                       // commons-midi: author (performer), uploader, uploadedAt, commonsTitle, descriptionUrl, pageRevisionId, pageRevisionAt, fileUrl, fileSha1, licenceTemplate, scoreUrl, retrievedAt
                                       // noctave adds: arranger, publisher, legalNoticeUrl, legalNoticeUpdated, pageLicense, pageSource, pageChanges, headerRights, licenseUrl, credit (CC BY only), scope, upstream (the source it was arranged from, with its licence, or null), rootFile, rootSha256, lastModified
    "derivation": { "method", "recipeId", "recipeFile", "from": { … }, "note" },   // null for files that are not derived or transcribed
    "verification": { "status": "verified", "checks": ["..."], "parserWarnings": ["..."] },
    "provenance": { … }                // full per-file record: class, originalWork, arrangementAuthor, URLs, format, licence, attribution, permissions (commercial use, redistribution, modification), underlyingSource, verification, evidence, usageLimits; see CONTENT_LICENSING.md
  }],
  "derivationSources": [{ "songId", "file", "bytes", "sha256", "role", "license", "mutopiaPieceId", "pieceInfoUrl", "fileUrl", "lilypondUrl", "lilypondSha256", "edition", "maintainer", "retrievedAt" }],
  "transcriptionSources": [{ "songId", "kind": "wikimedia-commons", "commonsTitle", "descriptionUrl", "fileUrl", "license", "author", "pageRevisionId", "file", "sha256", "lilypondFile", "lilypondSha256", "retrievedAt", … }],
  "scanSources": [{ "songId", "kind": "internet-archive-scan", "recordUrl", "fileUrl", "licenceName", "printEdition", "file", "bytes", "sha256", "sha1", "reviewNotes", "retrievedAt", … },
                  { "songId", "kind": "ndl-scan", "recordUrl", "pid", "doi", "printEdition", "rights", "reuseTerms", "records": { "manifest", "item", "oai" }, "frames": [{ "canvas", "url", "file", "bytes", "sha256", "width", "height", … }], "reviewNotes", "retrievedAt", … }]
}
```

The manifest excludes personal imports. A verified file hash or source link does not clear a file for distribution. Read each `permissions` flag with its `conditions`: only CC0 and public-domain files have `allowed`; CC BY and CC BY-SA files have `allowed_with_conditions`. KeyFlow originals have `owner_decision` and no licence. Check `provenance.underlyingSource` separately: a scan's Public Domain Mark is not a licence or worldwide clearance. See the [permission register](CONTENT_LICENSING_REGISTER.md).

## Ingestion notes for the app

* The [Library loader](SONG_INGESTION_PIPELINE.md#loading-an-arrangement) checks the size and SHA-256 of bundled or cached bytes before parsing. Use the file name from `scoreFile.path` for `parseMusicFile({ id, name, bytes })`. The `scores.json` key has no extension, and `sourceFormat` is `musicxml` for both plain and compressed MusicXML, so neither can name the file: the six `.mxl` files need the `.mxl` extension.
* Search should include `title`, `composer`, `artist`, `composers`, `lyricists`, `performers`, `movie`, `album`, `appearsIn[].title` and `searchHints` (accents folded; hints include romanised and Devanagari/Japanese/Korean spellings). Do not match a name listed in `avoidMatching` to that entry.
* Never show **Play** for an entry whose `arrangements` array is empty. Show **Import Arrangement** and use `searchHints` to match an imported file to the entry.
* Show `attribution` wherever an arrangement whose manifest `license.attributionRequired` is true is presented; `licenseName`, `licenseUrl` and the source page link `sourceUrl` are on the catalogue arrangement. For the 21 Creative Commons BY or BY-SA files the attribution and licence link are conditions of redistribution, not a courtesy. Show `scope`, where present, next to the arrangement title.
* Collections map onto the library sections: Anime Favourites → `anime-japanese`, game music → `video-game-music`, Romantic Piano → `romantic-piano`, Emotional Piano → `emotional-piano`, Movie Soundtracks → `movie-soundtracks`, Classical Essentials → `classical-essentials`, Modern Pop → `modern-pop`, Bollywood → `bollywood-piano`, Beginner Favourites → `beginner-favourites`, Advanced Piano Pieces → `advanced-piano-pieces` (level 5 or above). Keep `anime-and-game-music` only for compatibility. *Continue Learning*, *Recommended for You*, *Newly Added*, *My Imported Songs* and *My Favourites* are user state or the app's own and are not in the content set.
* Hands: apply `trackHands` only for known assignments. For `handsStatus: "unknown"`, keep any file markings and offer combined practice only. Two-staff MusicXML files carry hands on the notes (`note.staff`, `note.hand`), not in `trackHands`.
* Adding a song or arrangement needs no app code change: edit the seeds, rebuild and verify (see [`content/README.md`](../content/README.md)).

## Existing content audit

The app's 25 curriculum lessons (`src/engine/curriculum.ts`) are original KeyFlow exercises (`composer: "KeyFlow"`, `sourceType: "manual"`, ids `keyflow-<lesson>`, for example *Right-hand arch*, *Pass the phrase*, *Three steps around*). None is a named repertoire piece, so none maps to a catalogue entry. The generic song fixtures (`src/data/fixtures.ts`) are test data. The music parsers (`src/music/*`) accept `.mid`, `.midi`, `.musicxml`, `.xml`, `.mxl` and `.wav`; PDF goes through the OMR pipeline. The [personalized repertoire](PERSONALIZED_REPERTOIRE.md) uses those same parsers and the existing lesson engine.

## Verification

`npx tsx tools/content/verify.ts` runs 130 checks against the bytes in `scores.json`. The dedicated suite (`npx tsx --test tools/content/verify.test.ts`) adds a non-empty inventory check, three negative permission cases, four Noctave source cases, four NDL cases and one level case. `npm test`, `npm run test:integration` and the combined runner include `tools/content/*.test.ts`.

The verifier checks parsed notes, timing, measures, hands, hashes, paths, byte-for-byte regeneration, source links, permission conditions, collections, aliases and credits. It checks each Noctave archive and its inner score against the lock, including the edition's scope, licence and attribution. The NDL frames and records must match their lock and the *Sakura Sakura* melody must match the reviewed bar table. Metadata-only entries must carry no notes. These checks do not exercise the Android Library or establish legal clearance.

## Known limits

* Level 1 and 2 content is scarce (14 arrangements) because it exists only for public-domain or CC0 works that could be lawfully simplified.
* Hands are `unknown` for two three-track scores and one live performance. Three MIDI files have unmatched releases. The 16 two-staff MusicXML files suggest hands from the staves; two Open Score Library files also warn about a pickup completed by a short final bar (see [CONTENT_LICENSING.md](CONTENT_LICENSING.md)).
* Mutopia MIDI has placeholder tempo, no dynamics, and repeats are not unfolded. The three scan transcriptions have no opening tempo, so playback defaults to 120 BPM. This is not a source marking (see [Difficulty](#difficulty)).
* *Canon in D* has levels 2 to 4. The level 4 file is a 57-bar Noctave piano arrangement that keeps the first violin and the bass; no lawful piano score with all three violin lines was found, and no level 1 is possible without altering the melody.
* *Liebestraum* No. 3 has only a 29-bar easy version; Chopin's Waltz in A minor is held because the app does not time grace notes.
* The playable additions above do not include the requested commercial recordings, themes or film arrangements. Those still require a user import.
* Credits for copyrighted songs come from retail and streaming listings and search excerpts, recorded in `metadataSources`; they are not a rights clearance and were not checked against JASRAC, NexTone or a publisher.
* There is no sheet-music image or PDF preview in the content set; the app draws notation from the parsed notes.
* The catalogue is metadata-accurate to the best of the sources used but is editorial: release years and sub-section tags (for example "Easy Bollywood") are curated judgements, not claims about published arrangements.
* No licence has been applied to KeyFlow-authored files, and bundling CC BY-SA files has had no legal review.
