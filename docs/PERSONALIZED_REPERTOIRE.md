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
| Home | Next phrase, daily goal and quick practice, then **Continue Learning**, **Recommended for You**, **Anime Favourites**, **Romantic Piano**, **Emotional Piano**, **Classical Essentials**, **Cinematic Soundtracks**, **Modern Pop**, **Bollywood Piano**, **Video Game Music**, **Recently Added** and **My Imported Songs**. Files you categorize appear first on the corresponding shelf. |
| Library | **My Songs**, **Continue Learning**, **Favourites** and **Recently Added** share one searchable list of music on this device. Open **Filters** for genre, arrangement, practice status, source and private MIDI category. |
| Discover | Suggested searches, genres and collections, an expandable offline catalogue and [online MIDI search and download](MIDI_SEARCH_ARCHITECTURE.md). Only a submitted query searches providers. See [navigation and state](NAVIGATION_AND_LIBRARY_REDESIGN.md). |
| Category (`/collection?id=`) | A cover grid for one category. **Playable now** includes local scores, eligible linked imports and your own files filed there, which come first and are counted once. Bollywood also has all seven section chips. |
| Song (`/repertoire?id=`) | Artwork, version selection with **Preview score**, **Play Song**, **Learn Song** and **Set up practice**, a path of real arrangements, linked imports, download/import actions and credits. |
| Arrangement (`/song?id=`) | The existing piece page: tempo, measure range, Wait for Me or Continuous, score preview and demo. It shows the step, edition scope when supplied and a link to the next step only if verified on this device. |
| Practice | The existing visualizer, evaluator, tiles, 3D piano, effects, sheet music, MIDI, microphone and touch input. |

Search by title, artist, composer, film or album. Exact titles and musical
keys outrank loose matches, so searching “Waltz in A Minor - Chopin” shows
the A-minor work before the playable B-minor waltz. The six individual
**Arrangement level** filters complement the three **Difficulty** bands
and existing lesson filters. Level, difficulty, hands, duration, tempo,
notation and availability must match the *same* version. A filtered result
opens with that version selected when it is ready. In Discover's catalogue,
**Playable now** requires a verified local score or an eligible linked
import. **Needs import** excludes songs with a cleared but undownloaded
score. My Library includes neither missing scores nor import-only titles.

**One hand** finds a complete right- or left-hand arrangement.
**Two hands** finds an arrangement for both hands. **Right** and **Left** also
match individual practice parts of a two-hand arrangement. KeyFlow doesn’t
count an estimated pitch split as a one-hand arrangement.

### Music from a private build

An [opt-in personal build](SONG_CONTENT_PIPELINE.md#private-midi-preload-local-builds-only)
adds your MIDI in the background after the app opens. In **Library → Filters → MIDI category**,
tap a category to see only those files. Each arrangement
counts once, even if several versions link to the same song. Search and filters
narrow the results. Tap the selected category again to remove it, or choose
**Clear** then **Imported** for all your imports.

The primary category appears on Piece details. **Suggested**
indicates a best fit rather than a confirmed identification. Use **Change primary
category** to pick or confirm a category. This does not change the other shelves
you choose under **Library categories**, such as Romantic Piano and Emotional
Piano. The private build also has **World and Traditional** and **Piano Pieces
and Studies**. Open a **Your file** card on a shelf to practise that version,
or select a linked version from the catalogue song.

Use **Edit hands and difficulty** on Piece details to change a track assignment
or choose a difficulty. Use **Unassigned** or **Auto** to undo your choice.
These settings and genre changes never rewrite the MIDI.

The files, settings and practice history stay on the device. New builds add
new files by content, not filename. They do not replace edits or bring back
deleted files. Clearing local data disables automatic preload on that
installation. A local backup includes private card settings and progress,
not the original bytes; restoring it requires the same files on the device
or in the selected private build. Keep your originals separately.

### Difficulty and practice

Difficulty is separate from the playing configuration. **Level 3 · Beginner**
can include a fast single-hand melody. A two-hand version at
that level is labelled **Beginner Two Hands**. A private import uses the
hands marked on its notes or tracks, including your corrections.

When a score is available, the card names a specific version if there is
more than one. Its difficulty, duration and progress refer to that version.
Open details for tempo, track information and parts. A percentage of a run
is a position, not a mastery score. Catalogue cards without music do not
invent these details. Catalogue status labels include:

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

Discover also opens **Popular Piano Pieces**, **Classical Essentials** and
**Anime and Game Music** directly from their curated collections. These
do not replace the ten categories. Home’s **Classical Essentials** link
opens the same selection as the rail and includes your filed Classical Piano pieces.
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
  easy-piano editions. **MIDI melody** means one melody from the source
  MIDI, marked for right-hand practice. See the edition notes and credits
  for what changed.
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

### Filing your music in a category

Put any saved MIDI, MusicXML or reviewed PDF piece under Anime and Japanese
Soundtracks, Romantic Piano, Emotional Piano, Modern Pop, Classical Piano,
Cinematic Soundtracks, Bollywood Piano or Video Game Music:

1. **New file**: **Library → Import MIDI** → choose the file → under **Library categories**
   tap one or more categories → **Save to library**. If the file name looks
   like a catalogue song, **File in …** adds that song’s categories in one
   tap; nothing is filed until you choose.
2. **Already saved**: open it from **Library → Imported** → **Library
   categories** → tap a category. It saves immediately; tap again to remove.
   **Open …** jumps to that category.
3. **Play it**: tap the **Your file** card at the start of that category’s
   Home rail or category page, or use Library **Filters** → **Genre**. The
   card opens the piece, where **Learn Song**, Wait for Me, Continuous,
   Demo and hand selection work as usual.

Filing is private and offline. It needs no licence, rights form or
attestation, does not create a rights record and does not link the file to a
catalogue song. The choice is stored in `song.metadata.libraryShelves` in
local SQLite and your own backups; it is never synced or uploaded. Re-filing
keeps the original MIDI bytes, corrections and practice history, and
transposed practice copies do not inherit categories. A file still marked
for review is not shown in categories. A linked import already appears on
its catalogue song’s card, so it gets a separate **Your file** card only in
other categories you choose. Counts add each filed file once and count it
as playable now. Bollywood section chips list catalogue songs only.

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
    pitches in the uncropped `fitRange` geometry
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
  - the Bollywood sections, with bundled titles counted as playable and
    catalogue-only titles always **Import to play**
  - a private MIDI filed in Bollywood and Modern Pop: counted once, first in
    the grid and under **Playable now**, absent from section chips, opening
    its own piece, and found through the Library genre filter; a file still
    under review is not shown
- `tests/library-practice.ui.test.tsx` mounts My Library, edition previews,
  Demo and Wait with real Canon and Mutopia 78 data. It also plays a
  transposed MIDI exercise through the last note and reloads SQLite. An
  unlinked Mutopia 78 import is filed from its piece page, reloaded from
  SQLite, found on two Home rails, the Library genre filter and its category,
  then played from that card to completion with saved progress. Single-category
  imports open from the Emotional Piano and Video Game Music Home shelves.
  The three right-hand MIDI melodies open from the Bollywood and Modern Pop
  collections with scope and practice instructions.
- `src/data/repository.test.ts` checks that local exercises do not own
  original bytes, bypass import deduplication or sync their progress, and
  that filing keeps the original bytes, corrections and history on reopen.
  Explicit backups preserve the processed song and categories, not raw MIDI bytes.
- `src/screens/student.ui.test.tsx` runs inside the app router with the real
  runtime:
  - Library search, then the song page and the arrangement page
  - the Bollywood genre filter showing only playable songs, with
    **Playable now** and **Needs import** in Discover's catalogue instead
  - **Left** hand only, then practice
  - the 32 left-hand notes of *Ode to Joy, Melody + simple bass* in Wait for
    Me over MIDI
  - Practice complete, with a saved section session
  - a URL asking for an unsupported hand is refused
- `src/import/import.ui.test.tsx` checks:
  - a linked import cannot be saved until the rights are stated
  - an unlinked import saves its unknown rights as unverified
  - an unlinked import is filed in suggested and chosen categories without
    stating rights

## Known limits

- Anime Favourites includes three independent classical piano editions
  of works featured in *Your Lie in April*, not recordings from the show.
  Bollywood Piano and Cinematic Soundtracks include Tagore’s *Ekla Cholo Re*
  melody, not the *Kahaani* arrangement. Modern Pop includes two
  machine-composed J-pop melody studies. Titles marked **Import required**
  still need a personal file.
- You can file your own MIDI in any of these categories to practise it
  there; it stays a private file, not a KeyFlow arrangement.
- Scores wider than C2–C7 need a larger instrument for their outer notes.
  **Auto Fit** follows the phrase and arrows flag pitches outside the
  current view. **Full Keyboard** shows A0–C8. No note is automatically
  moved to another octave.
- Microphone input hears one note at a time. Chordal arrangements need MIDI
  or touch.
- Physical tablet and acoustic checks of the new screens have not been run.
