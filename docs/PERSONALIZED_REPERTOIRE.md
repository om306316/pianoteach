# Personalized repertoire

KeyFlow combines your saved pieces with the repertoire in
`content/catalogue.json`. A title in the catalogue is not necessarily a
playable score. For titles without a cleared arrangement, KeyFlow offers
an import instead of Play. The current inventory and rights breakdown are
in the catalogue guide.

Content, sources and licences are described in
[KEYFLOW_REPERTOIRE_CATALOGUE.md](KEYFLOW_REPERTOIRE_CATALOGUE.md) and
[CONTENT_LICENSING.md](CONTENT_LICENSING.md). How files become lessons is in
[SONG_INGESTION_PIPELINE.md](SONG_INGESTION_PIPELINE.md).

## What you see

| Surface | What it shows |
|---|---|
| Home | Next phrase, daily goal and quick practice, then **Continue Learning**, **Recommended for You**, **Anime Favourites**, **Romantic Piano**, **Classical Essentials**, **Cinematic Soundtracks**, **Modern Pop**, **Bollywood Piano**, **Recently Added** and **My Imported Songs**. |
| Library | **Playable now** opens the screen above lessons, in the main pane on tablets. **See all** filters to verified offline KeyFlow repertoire. There are also ten categories, curated collections, **Continue Learning**, **My Favourites**, **Recently played**, **My Imported Songs** and **Recently Added**. Search shows 12 matches initially; **Show more** reaches the rest. |
| Category (`/collection?id=`) | A cover grid for one category. **Playable now** includes local scores and eligible linked imports. Bollywood also has all seven section chips. |
| Song (`/repertoire?id=`) | Artwork, version selection with **Preview score**, **Play**, **Learn** and **Set up practice**, a path of real arrangements, linked imports, download/import actions and credits. |
| Arrangement (`/song?id=`) | The existing piece page: tempo, measure range, Wait for Me or Continuous, score preview and demo. It shows the step, edition scope when supplied and a link to the next step only if verified on this device. |
| Practice | The existing visualizer, evaluator, tiles, 3D piano, effects, sheet music, MIDI, microphone and touch input. |

Search by title, artist, composer, film or album. Exact titles and musical
keys outrank loose matches, so searching “Waltz in A Minor - Chopin” shows
the A-minor work before the playable B-minor waltz. The six individual
**Arrangement level** filters complement the three **Difficulty** bands
and existing lesson filters. Level, difficulty, hands, duration, tempo,
notation and availability must match the *same* version. A filtered result
opens with that version selected when it is ready. **Playable now**
requires a verified local score or an eligible linked import. The opening
**Playable now** count includes only catalogue songs with at least one
verified local edition and the number of such editions, not lessons,
drills or imports. Clear the **KeyFlow repertoire** source filter to include
your own files. **Needs import** excludes songs with a cleared but
undownloaded score.

**One hand** finds a complete right- or left-hand arrangement.
**Two hands** finds an arrangement for both hands. **Right** and **Left** also
match individual practice parts of a two-hand arrangement. KeyFlow doesn’t
count an estimated pitch split as a one-hand arrangement.

Difficulty is separate from the playing configuration. **Level 3 · Beginner**
can include a fast single-hand melody. A two-hand version at
that level is labelled **Beginner Two Hands**. A private import uses the
hands marked on its notes or tracks, including your corrections.

When a score is available, the card names a specific version if there is
more than one. Its hands, difficulty when known, duration, opening tempo
and last practice refer to that version. A percentage of a run is a
position, not a mastery score. Cards without music do not invent these
details. Status labels include:

- **N arrangements**: playable on this device.
- **N of M ready**: only some arrangements are on this device.
- **Download**: an explicit download is available, but no score is ready.
- **Checking…**, **Check failed**, **Damaged copy** or **Unavailable**:
  no verified score to play. Open the song for details.
- **Your import**: playable from your own import.
- **Import required**: catalogue entry only.

Artwork is generated SVG in the indigo and violet design system, using one
motif per category. No third-party artwork is bundled.

## Categories

App ids are route parameters and stay stable when content changes. Each
category except Classical Piano uses the first content selector that finds
songs. A later split replaces a broader fallback without changing any app id.

| App id | Title | Selectors, in order |
|---|---|---|
| `anime` | Anime and Japanese Soundtracks | `anime-japanese`, `anime-and-japanese`, then the legacy `anime-and-game-music` collection |
| `romantic` | Romantic Piano | `romantic-piano`, then genre `romantic` |
| `emotional` | Emotional Piano | `emotional-piano`, then genre `emotional` |
| `pop` | Modern Pop | `modern-pop`, then category `modern_pop` |
| `classical` | Classical Piano | category `classical` **plus** `classical-essentials`, deduplicated; includes works filed primarily as romantic piano |
| `cinematic` | Cinematic Soundtracks | `movie-soundtracks`, then category `cinematic` |
| `bollywood` | Bollywood Piano | `bollywood-piano`, then category `bollywood` |
| `games` | Video Game Music | `video-game-music`, `video-games`, then category `video_game` (hidden while empty) |
| `beginner` | Beginner Favourites | `beginner-favourites` |
| `advanced` | Advanced Piano Pieces | `advanced-piano-pieces`, then songs with an arrangement at level 5 or above |

Library also opens **Popular Piano Pieces**, **Classical Essentials** and
**Anime and Game Music** directly from their curated collections. These
do not replace the ten categories. Home’s **Classical Essentials** link
opens the same selection as the rail.
Songs with cleared arrangements sort first, then the gentlest level.
**Recently Added** opens the newest catalogue release (`recently-added`).
`addedIn` may be set on a song or an arrangement; without it, an item belongs
to the release it shipped in.

Japanese folk pieces such as *Sakura Sakura* are not tagged as anime just
because of their origin. Search for “Japanese folk” or “さくらさくら”.
The 1888 melody is for the right hand, even below middle C. Its source
gives no tempo: 120 BPM is KeyFlow’s starting speed, not a marking from
the print. **Default** restores that speed in practice.

## Multiple arrangements per song

Under **On this device**, choose an edition or a linked import.
**Preview score** opens its real notes on demand. A MIDI score is an
estimate, not the publisher’s sheet music. **Play** opens an ungraded
demo; **Learn** opens a fresh Wait for Me run, or the part selector for
microphone input. **Set up practice** opens the existing piece page for
exact Resume, hands, tracks, tempo, bars and Continuous mode. A hand
selection or a change of speed is not a new published arrangement.

A song page lists only arrangements that exist in the catalogue, from the
lowest level to the highest. Within a level, one hand comes before two:
right-hand melody, then the left-hand part, then both hands. Each
arrangement shows:

- its level and hand mode
- its duration, bars, tempo and note range. A pickup counts as the first
  practice measure, so “28 bars + pickup” means 29 selectable measures.
  A range beyond C2–C7 is marked “wider than 61 keys”.
- its kind and rights status, with the licence. **As published** means the
  complete file exactly as its source supplied it. That source may itself
  be an easy arrangement or an excerpt, such as the Open Score Library
  easy-piano editions.
- your progress, and whether it is available offline

Canon in D’s path begins with three related steps before other editions:

1. Level 2 right-hand melody
2. Level 2 left-hand bass line
3. the Level 3 Open Score Library easy-piano edition for both hands, a
   13-bar excerpt rather than Pachelbel’s complete canon

The ladders that the brief describes for River Flows in You, Mariage d’Amour
and Mia & Sebastian’s Theme cannot be shown. No arrangement of them with
verified rights is available. Their song pages explain why and offer
**Import your arrangement**.

## One hand and two hands

Hand choices come from the catalogue, not from guesses:

- **Both hands, explicit or inferred staff hands:** All notes, Right, Left
  and Melody.
- **One-hand arrangements:** the whole arrangement. The Part label names
  the hand, for example “Right hand”.
- **Unknown hand assignment**: only the full score,
  labelled “Full score”. KeyFlow does not offer a split by pitch.
- **Two-staff MusicXML in one part:** each note keeps the hand of its staff,
  even when the catalogue’s track map is empty.

The song page, the practice controls and the practice toolbar use
`practiceParts` from `src/repertoire`. The practice route also refuses
a URL or a saved selection that asks for a hand
the arrangement cannot supply. Left and right notes keep their existing
colours, and grading uses the existing evaluator.

A learner can therefore:

1. play the right-hand melody
2. play the left hand
3. practise each hand separately with tempo control and measure loops
4. combine both hands
5. play the full arrangement, then the next step of the path

### Returning to a part

In **Piece details → New run**, choose a part and tracks. **Last practice**
shows the most recent attempt with played notes for that combination in
the selected range. The percentage is the position in that run, not a
mastery score. A pickup labelled 0 is still the first selectable measure.

**Review** replays up to four recent bars. **Start one bar earlier** gives
an unfinished run a lead-in, starting one bar before the saved position.
Both stay within the saved and selected ranges, use the current mode, view
and tempo, and save a separate section attempt. Empty sections and
shortcuts that would replay the entire piece are omitted.
If the piece’s latest run is unfinished, **Resume** instead continues at its
exact saved note, with its original settings, even if you chose another hand.
Tempo labels are rounded for display only; the MIDI timing is unchanged.

### Transpose for practice

Open an available edition or a saved personal piece. In **Piece details →
Transpose for practice**, choose a nonzero shift up to one octave either
way, check the displayed range, then **Save practice copy**. The stepper
stops before any pitch would leave MIDI 0–127. The exercise opens in
Piece details; choose parts, bars and speed there. The copy always contains
the whole piece, not just the current selection. No notes are folded to
fit the keyboard.

The original stays unchanged. There is no new rights form for a local
practice copy. The exercise keeps its timing, tracks, hand
markings, controller events, source credit and MIDI event evidence, but
has a new local `drill:` id, no catalogue link and no original-file BLOB.
It cannot finish a step for the original or reserve that file’s import
hash. It has independent history, survives a user-created local backup,
and is excluded from progress sync and **My Imported Songs**. Delete it
separately with **Delete piece**. A new shift starts from the original.
Lessons, other drills and unreviewed drafts do not offer this control.

## Recommendations

`recommendRepertoire` in `src/repertoire/recommend.ts` uses only saved
sessions, preferences, favourites and imports. It never uses popularity. It
reads note names from the evaluator and older numeric MIDI keys together.
At least three pitches with two correct strikes each establish a range.
It recommends one arrangement per song and gives up to three reasons:

| Evidence | Recommendation |
|---|---|
| Level of passed arrangements and lessons | Arrangements within one level of your target |
| Starred Academy task using an edition | Try that exact edition in full, without crediting its ladder for the exercise |
| Starred right-hand melody, left-hand basics or hands-together assessment | Apply the skill to matching marked parts near your level |
| Passed full-song run of a song’s step | The next step of that song’s path, in path order (so Canon’s left-hand bass follows its right-hand melody at the same level) |
| Right hand at least 80% over 8 or more notes, or a self-assessment of reading or right hand | Right-hand melodies, preferring your proven note range |
| Left hand below 70% over 10 or more notes | The left-hand accompaniment on its own, or single bass-note two-hand arrangements; never ones with unknown hands |
| Chords at least 85%, or a chord self-assessment | Chord and arpeggio arrangements at level 3 or above |
| Continuous timing at least 80% over 20 or more notes | Livelier rhythms at or above your level |
| Several recent misses on one arrangement | Easier pieces to consolidate first |
| Genres, favourites and the categories you practise | Taste, explained by the strongest signal |
| Microphone input | Monophonic arrangements only |

A step is passed only by the app’s usual standard (`passed()` in
`src/engine/recommend.ts`): a completed full-song run with at least 85%
accuracy. Section runs and weaker runs keep the step open, so **Continue
Learning**, the song page’s Start or Continue button and the recommendations
all stay on it (`ladderState` in `src/repertoire/progress.ts`). Ties go to
the earlier step of the path. Only arrangements already on the device are
recommended; one that needs a download never is.

The Academy evidence is the same validated history used by Learn. Premature
or altered attempts cannot promote an edition. **Song** and **Piece details**
link to lessons that use that version; the selected edition is retained when
returning from Piece details. A preparation link for a marked part on a
different score is a skill exercise, not an arrangement of the selected song.

An import can join recommendations or count toward a catalogue song only
with a stated right, personal-use attestation, a matching `user_attested`
record and notes marked `parsed` or `reviewed`. Its hands are
judged per note, so one track holding both staves works, but only when
the file states the hands; a split guessed from pitch is never described
as a hand.

## Your imports

The import screen can be opened from a song (`/import?for=<songId>`). A
file name such as `River Flows In You.mid` also suggests the matching song,
except for titles listed in the song’s `avoidMatching` field, such as
*Kabira (Encore)*.
**Source and rights** records:

- the original work
- composer and arranger
- source link and repository
- format, licence and credit line
- your right to use the file
- commercial use, redistribution and modification permission
- your attestation and the date

Unknown is the default for every rights field. Linking an import to a
catalogue song requires a stated right and a personal-use attestation.
Older private saves and unlinked pieces remain accessible through
**My Imported Songs**, even when their rights are unknown.

The record lives in `song.metadata.provenance` in local SQLite and in
backups you create. Progress sync excludes private imports. Offline PDF
pairing uses desktop exports without sending pages anywhere. If you opt
into recognition on your own HTTPS host, KeyFlow sends only the selected
page images after confirmation, not the PDF. KeyFlow does not independently
verify an attestation or publish your files.

## Offline and remote content

Bundled files come from `content/scores.json`. When you open an
arrangement, the score is checked against its
recorded size and SHA-256, decoded once and kept in memory. Arrangements you
have practised are prepared again when the app starts, after the same check.
An arrangement can also be delivered remotely; the song page then offers
**Download**, and Practice and Listen appear only once the verified copy is
saved. Opening a song or practice link never starts a download.
**Erase local data** clears downloaded copies, including older versions,
and forgets opened scores. Bundled files remain part of the app.
Storage errors are shown instead of reporting a successful erase. See
[SONG_INGESTION_PIPELINE.md](SONG_INGESTION_PIPELINE.md#availability).

Licence and source links open in the browser. If no browser can open one,
the song page shows the address so it can be copied.

## Verification

- `src/repertoire/repertoire.test.ts` (Node) checks:
  - every bundled arrangement’s size and SHA-256 against the catalogue
  - exact note timing compared with the source file
  - pickup bar numbering
  - compilation for every offered hand, and that left plus right covers the
    full score
  - unknown hands offer the full score only, and staff hands survive an
    empty track map
  - one hand comes before two within a level, including in Canon in D
  - every score wider than 61 keys keeps its exact lowest and highest
    pitches and fits on screen with **Fit notes**
  - parsing of additive kinds, and that licence codes or parent records
    outside the approved contract (missing, NC, ND or unknown codes; an
    import-only, copyrighted or unverified song) never become playable
  - store download, verification, offline cache and tamper rejection;
    missing, damaged and stale cache entries; storage errors; an altered
    bundled file; a known score missing from the bundle downloading from its
    registered path
  - the learning ladder: Canon’s bass after its melody, section and weak
    runs not advancing, extra versions keeping that order
  - linked-import rules and per-hand judgement of one-track imports
  - shelves, search, recommendation reasons, and microphone and hand limits
- `src/screens/repertoire.ui.test.tsx` checks:
  - first-visit phone and tablet counts with partial local availability
  - a copyrighted song has no Play button and offers a local import
  - a public-domain song’s learning path, credits and next step
  - linked imports appear on the song page
  - the Bollywood sections
- `tests/library-practice.ui.test.tsx` mounts Playable now, edition previews,
  Demo and Wait with real Canon and Mutopia 78 data. It also plays a
  transposed MIDI exercise through the last note and reloads SQLite.
- `src/data/repository.test.ts` checks that local exercises do not own
  original bytes, bypass import deduplication or sync their progress.
- `src/screens/student.ui.test.tsx` runs inside the app router with the real
  runtime:
  - Library search, then the song page and the arrangement page
  - the Bollywood genre filter listing all its catalogue songs past the
    first 12, none of them **Playable now** and all under **Needs import**
  - **Left** hand only, then practice
  - the 32 left-hand notes of *Ode to Joy, Melody + simple bass* in Wait for
    Me over MIDI
  - Practice complete, with a saved section session
  - a URL asking for an unsupported hand is refused
- `src/import/import.ui.test.tsx` checks:
  - a linked import cannot be saved until the rights are stated
  - an unlinked import saves its unknown rights as unverified

## Known limits

- The anime, video game, Bollywood, modern pop and cinematic categories have
  **no** playable arrangements, because none with verified rights was
  found. Their songs require import.
- Scores wider than C2–C7 need a larger instrument for their outer notes.
  **Fit notes**, the default, shows every key. With **61 keys** the
  controls count the notes outside the range and arrows flag them. No note
  is automatically moved to another octave.
- Microphone input hears one note at a time. Chordal arrangements need MIDI
  or touch.
- Physical tablet and acoustic checks of the new screens have not been run.
