# Song ingestion pipeline

How music reaches the practice screen. All paths go through the existing
parsers (`src/music`), the `songSchema` contract, and the evaluator,
timeline and visualizer. The repertoire adds no second parser or
note-evaluation engine.

```mermaid
flowchart LR
  C[content/catalogue.json] --> P[parseCatalogue: rights filter]
  P --> A{availability}
  A -->|bundled| B[content/scores.json base64]
  A -->|cached| F[documents/repertoire/sha256.ext]
  A -->|explicit Download| R[HTTPS content server]
  R --> V[size + SHA-256 check] --> F
  B --> M[parseMusicFile]
  F --> M
  M --> H[trackHands, alignPickup, metadata]
  H -->|publisher MIDI| N[withMidiNotation] --> S[songSchema] --> ST[studio.songs] --> L[compile / createLesson / visualizer]
  H -->|printed score| D[In-memory SMF and production readMidi] --> S
  U[User import: MIDI, MusicXML, PDF via OMR, WAV] --> M2[parseMusicFile / parseOmrPages] --> RV[ScoreReview + Source and rights]
  RV -->|finalize non-MIDI| P2[In-memory SMF and production readMidi] --> DB[(SQLite local song)] --> ST
  RV -->|save edited MIDI| DB
  RV -->|MIDI draft only| PV[PracticeTransport demo + falling notes]
  RV -->|MIDI on Save only| RAW[(Private midi_sources)]
```

## Catalogue contract

The content owner publishes `content/catalogue.json` (schema 1).
`src/repertoire/catalogue.ts` parses it with a permissive Zod schema, so
added fields and new `kind` values do not break older app builds. The app
reads these fields:

- **Song:** `id`, `title`, `composer`, `artist`, `movie`, `album`, `era`,
  `year`, `category`, `genres`, `collections`, `bollywoodSections`,
  `searchHints`, `avoidMatching`, `discoverable`, `copyright.status` and
  `copyright.note`, `arrangements`, and optional `addedIn`.
- **Arrangement:**
  - identity and labels: `id`, `songId`, `title`, `level` (1–6),
    `legacyDifficulty`, `kind`, optional `scope`
  - hands: `handMode`, `handsStatus`, `trackHands`
  - timing: `tempo`, optional `sourceTempo`, `timeSignature`, `timeSignatureChanges`,
    `durationMs`, `measureCount`, `pickupBeats`, `noteRange`, `metrics`
  - file: `sourceFormat`, `scoreFile` (`path`, `bytes`, `sha256`)
  - rights: `contentStatus`, `rightsStatus`, `license`, `attribution`,
    `derivedFrom`, and optional `licenseName`, `licenseUrl` and
    `sourceUrl`
  - optional `delivery` (`bundled` or `remote`) and `addedIn`

Optional fields may be absent or `null`. Unknown fields, such as
`rightsClass`, `credits` and `appearsIn`, pass through unchanged.

Rules enforced on load:

1. An arrangement is playable only when it meets the approved content
   contract (`tools/content/lib/verify.ts`):
   - its `contentStatus` is `available` and its attribution is not blank;
   - its parent song's `contentStatus` is `available` and its
     `copyright.status` is `public_domain_composition`;
   - its licence code fits its `rightsStatus`:

     | `rightsStatus` | Accepted `license` |
     |---|---|
     | `public_domain` | `LicenseRef-Public-Domain` or `CC0-1.0` |
     | `licensed` | `CC-BY-3.0`, `CC-BY-4.0`, `CC-BY-SA-2.5`, `CC-BY-SA-3.0` or `CC-BY-SA-4.0` |
     | `original` | none (KeyFlow work) |

   A missing, NonCommercial, NoDerivatives or unknown code is never taken on
   trust, and nor is any other rights status. Such arrangements are dropped
   before any screen sees them. A song without playable arrangements is a
   catalogue entry only.
2. IDs starting with `keyflow-`, `drill:` or `import:` belong to the app and
   are rejected. IDs are permanent: progress and favourites refer to them.
3. Song and arrangement IDs are registered with the repository as bundled
   records. Favourites and sessions can then refer to them, and existing
   cloud sync includes arrangement progress.
4. Arrangements are ordered by level. Within a level, right hand comes
   first, then left hand, then both hands. In a tie, the parent edition
   named by the one-hand parts' `derivedFrom.arrangementId` comes before
   unrelated editions. Otherwise the catalogue's order is preserved.
5. `kind` is open-ended:
   - `full-score` is labelled **As published**. It means the complete file
     exactly as its source supplied it, which may itself be an easy
     arrangement or an excerpt.
   - `simplified` and `transcription` have their own labels and
     explanations.
6. The source link is chosen in this order:
   - the arrangement's own HTTPS `sourceUrl`
   - `derivedFrom.mutopiaPieceId`, linking to the Mutopia piece page
   - `derivedFrom.commonsFile`, linking to Wikimedia Commons
   - `derivedFrom.sourceUrl` or `derivedFrom.url`, if it is HTTPS

   Other URLs are never linked.
7. The licence name comes from `licenseName`, then a known SPDX id, then the
   raw `license`. For `original` content without a licence, it reads
   “KeyFlow original arrangement”.
8. `suggestCatalogueSong` never proposes a song when the file name contains
   one of its `avoidMatching` titles, such as *Kabira (Encore)*.

## Loading an arrangement

`src/repertoire/arrangements.ts` and `src/repertoire/store.ts` are pure
TypeScript with no React Native imports, so Node tests and QA can use them
directly.

| Function | Purpose |
|---|---|
| `loadBundledArrangement(id): Song` | Bytes from `content/scores.json`, checked against `scoreFile.bytes` and `sha256`, → Song. Throws for unknown, non-bundled or altered files. |
| `arrangementSong(song, arrangement, bytes): Song` | Checks the parsed format, applies `trackHands` and credits, aligns the pickup, then validates publisher MIDI with estimated notation or re-reads the printed score's derived MIDI. |
| `handOptions(arrangement)` and `practiceHands(songId)` | The hand selections an arrangement supports. |
| `practiceParts(song)` | Selections and the full-part label for a loaded score, including private imports. |
| `partName(songId)` and `handsNote(songId)` | Honest labels for one-hand and unknown-hand arrangements. |
| `rangeLabel(noteRange)` | “C1–F7, wider than 61 keys” for scores outside MIDI 36–96. |
| `createScoreStore({ bundled, isBundled, cache, baseUrl, fetch })` | `availability()`, `load()` and `clear()` across bundle, cache and server. |
| `matchesRecord(arrangement, bytes)` | Size and SHA-256 check used for every bundled, cached and downloaded file. |
| `ladderState(song, sessions)` | Passed rungs, the open rung and the next rung of a song's arrangement ladder. |

All are exported from `src/repertoire/index.ts`.

The app wires the store in `src/runtime/repertoire.ts`.
`studio.openArrangement(id)` opens local files only. The Download button
uses `studio.openArrangement(id, { download: true })`. Both reuse a load
already in progress and add the result to `studio.songs`. Screens use the
`useLibrarySong(id)` hook. At start-up the studio parses bundled
arrangements that already have sessions, after the same byte check. It
reopens practised remote arrangements, and known arrangements missing from
the bundle, only from the verified cache, without any network access.

### Availability

`availability()` resolves only to states it has checked:

| State | Meaning | Shown as |
|---|---|---|
| `bundled` | The bundle bytes matched the registered size and SHA-256, and the score is not marked remote. | Practice and Listen |
| `cached` | The saved copy was read and matched its record in this run. | Practice and Listen |
| `download` | Not on the device; a content server is configured. | Download only |
| `unavailable` | Not on the device and no server. | An explanation, no buttons |
| `corrupt` | Integrity check failed and no replacement is available. | A warning, no buttons |

A cache entry that is missing (deleted outside the app) or damaged is
dropped and counts as not downloaded. A storage failure (listing, reading,
removing or saving) rejects with “Could not … on this device (reason)” and is shown on
the arrangement instead of looking like a missing file. While the check is
running the row reads “Checking this device…” and offers nothing. My Library,
“Playable now” in Discover, Start, Next, Continue Learning, category counts and
recommendations use the same checked set, refreshed after download or
erasure. Mixed inventories show how many arrangements are ready.

**Erase local data** waits for in-flight opens, re-lists the downloaded
files (including old versions), removes them and forgets opened scores.
An error is visible and the operation can be retried. Erasure does not
remove the app's bundled files, source documents or external backups.

### What is extracted

The existing parsers produce:

- notes with start beat and duration from note-on and note-off, so tile
  length follows the real duration
- velocity
- the first tempo and tempo changes
- the time signature and time-signature changes
- key signature and key changes
- sustain-pedal events
- tracks and their programs
- explicit hands from track, instrument or staff names

MusicXML also provides written measures, rests, staves, voices and pickup
measures. MIDI has no rests or barlines. For a MIDI arrangement with
`pickupBeats` and no later meter change, `alignPickup` rebuilds the bars:

- the anacrusis becomes bar `0`
- the printed bars follow, so loops, labels and the score view match the
  edition
- note and rest measure numbers are recalculated
- beats and durations are unchanged

The checked file is the source for every catalogue performance. Publisher MIDI keeps its
original event maps and ticks. MusicXML/MXL goes through `performanceFromScore` after
edition metadata is applied: write a Standard MIDI File in memory, re-read it through
the same MIDI reader, and match attacks and releases back to the written notes. The
result retains the original score type, notation, hand markings and credits. A conversion
failure is a load error, not permission to substitute notes. The generated binary is
neither bundled nor cached. See [MIDI notation and derived performances](MIDI_NOTATION.md).

Chords are simultaneous onsets. The evaluator groups them into one event.
Voices striking the same key at precisely the same beat produce one
graded strike with the longer duration. The source notes remain separate
tiles with their own releases, even when they share the same pitch and onset.
`measureCount` excludes a pickup; practice includes it as one measure.

`sourceTempo: null` explicitly means the source has no opening tempo mark.
The arrangement, setup and playback controls identify `tempo` as the app
default in that case. An omitted `sourceTempo` makes no claim about the
source. Neither value overrides parsed note timing or tempo changes.

### Hands

- `readMidi` recognizes unambiguous left/right labels in the track and
  instrument names. `arrangementSong` overlays `trackHands` (track id
  `t{index}` → `left` or `right`) only for `explicit` or `inferred` editions.
- For `unknown`, hands are left as the file states them. The app offers the
  full score only and never a pitch split.
- An empty `trackHands` does not mean unknown. A two-staff MusicXML part
  gives each note the hand of its staff (`note.hand`). `resolveHand` uses
  that before any track hand or pitch split, and `arrangementSong` never
  overwrites it.
- One-hand catalogue arrangements are practised whole. The evaluator’s
  `both` selection means all written notes, not a claim about hand count.
  The Library's **One hand** filter is distinct from an available left or
  right practice split. Only a known two-hand setting uses the Level 3
  “Beginner Two Hands” label; the level alone never establishes hands.

### Wide ranges

For scores reaching outside C2–C7 (MIDI 36–96), no pitch is clamped or
moved to another octave:

- The song page states the range and warns when it exceeds 61 keys.
- Each arrangement row shows the range, for example “C1–F7, wider than
  61 keys”.
- **Auto Fit** follows the selected passage. Edge cues mark lower and
  higher notes; manual navigation reaches all MIDI pitches.
- **Full Keyboard** shows A0–C8. The controls count notes outside that
  range. The 61-key warning describes the instrument, not this viewport.

## Remote arrangements

An arrangement with `delivery: "remote"`, or one not found in
`scores.json`, can be downloaded explicitly from:

```
${EXPO_PUBLIC_KEYFLOW_CONTENT_URL}/${scoreFile.path}
```

For example, a public Supabase Storage bucket path such as
`https://<project>.supabase.co/storage/v1/object/public/keyflow-content`.

- Only HTTPS bases are accepted. Each path segment is URL-encoded, so the
  server must mirror `content/arrangements/<songId>/<file>`.
- The response must match `scoreFile.bytes` and `scoreFile.sha256` exactly.
  Otherwise it is discarded and never cached or played.
- Verified files are stored in `documents/repertoire/<sha256>.<ext>`.
  Storage there is app-private and survives offline use and cache pressure.
- A corrected file gets a new hash and therefore a new cache entry.
- A corrupt or missing cache entry is dropped. Only **Download** retries it.
- The arrangement row offers **Download** for these files, and Practice and
  Listen only once the verified copy is saved.
- Without a configured server, an arrangement that is neither bundled nor
  cached explains that it is not on this device, with no buttons.

For publishing and opt-in packaging, see `docs/SONG_CONTENT_PIPELINE.md`
in the Android packaging integration. A remote file needs
the same rights record and verification as a bundled one.

## User imports

The existing import centre and `ScoreReview` remain the only path for a
learner’s own files:

- MIDI and MusicXML or MXL are parsed directly on the device.
- PDF goes through optical music recognition in one of two ways, then note
  review:
  - **Offline pairing** (default): on a computer, export one MusicXML or MXL
    file per page from Audiveris, then pair each with its PDF page. Nothing
    leaves the device.
  - **Recognition host** (opt-in): the learner enters the HTTPS address and
    token of a KeyFlow worker running Audiveris that they set up. Pages are
    sent there one at a time. The PDF stays on the device and the token is
    not saved. KeyFlow does not run or provide a host.
- WAV recordings are experimental and read only a single melody.

For **MusicXML/MXL, recognized PDF pages and WAV**, the notes remain editable
until save. After any required confirmation, `finalizeScore` converts the reviewed
notes to MIDI and validates the re-read lesson. If the rhythm cannot be represented
exactly, the error stays in review: correct the timing and retry. No rounded or
partial lesson is saved. The saved song retains the original source format, page
references, confidence and corrections. The piece page identifies locally created
MIDI, not a publisher file. Existing lessons and checkpoints are not converted.

### MIDI review and practice

Choose **Import → MIDI file** and pick a `.mid` or `.midi` document up to
8 MiB. The picker stages the document in private storage. KeyFlow closes
that temporary copy after reading, even for a rejected file. Cancelling
invalidates late results. The bytes remain in memory only for the draft
until **Save to library**.

The **MIDI validation report** distinguishes the original file's format,
track count, ticks per quarter, tempo and duration from the current
arrangement. With no tempo at tick zero, the opening tempo is the MIDI
default of 120 BPM. Changing **Opening tempo** scales the tempo map rather
than replacing later changes with a constant speed. The practice timeline
includes the full last measure, which can extend beyond the file's end.
Note events are counted separately even when practice combines simultaneous
unisons into a single target. Difficulty, piano detection, roles and hand
suggestions are estimates, not statements by the composer.

**Practice difficulty** is available with or without a catalogue link. **Auto**
uses the estimate for the current selection and tempo. **Beginner**,
**Intermediate** or **Advanced** sets a learner choice, even if it matches the
estimate. `metadata.difficulty` drives the existing timing windows;
`metadata.difficultyReview` records `estimate` and `source` (`auto` or `learner`).
The Library distinguishes these choices from the numbered **Repertoire level**
in `metadata.provenance.level`. Changing difficulty never rewrites the notes.

In **Arrangement editor**, inspect track names, instruments, channels,
programs, sample pitches and the evidence for suggested hands. Only tracks
with notes can be selected. Turning a track off removes its notes from
practice, not its channel-wide sustain and program events. Conductor and
other metadata tracks stay in the source directory. Keep at least one
playable note. Select **Left** or **Right** for a track, or edit individual
notes; a note assignment overrides its track. A suggestion never silently
assigns a hand. Reset a track to its original marking, or use **Undo
correction** to step backwards through track, pitch and note changes.
Partially assigned music can offer the marked left or right practice split,
but does not match **One hand** or **Two hands** until every note is assigned.

Transpose only the included tracks, by semitone or octave. Pitches outside
the 61-key C2–C7 range are flagged, never folded. A shift outside MIDI
0–127 is rejected in full. Inspect a note to compare its current beat,
pitch, velocity and duration with the original pitch and ticks.
`startTick`, `endTick`, `sourceMidiNote`, program and release evidence
describe the original event, even after edits. Learner-added notes have
no such source event. MIDI cannot reliably reproduce a published score's
spelling, voices, staff placement or layout. `makeScoreTimeline` estimates
notation from the edited notes in review and the actual selection in piece
details and practice. The estimate is labelled on screen and for screen
readers. Its rests never extend the lesson or change the analysis.

The validation report keeps the original parser warnings separate from
the current notation. For example, transposing just one part can make the
file's key unusable for the combined score. Selecting only the shifted
part removes that warning. Piece details recalculate these notices after
reopen. Score practice shows compact notices for mixed transpositions,
omitted rests or clefs, and unavailable track analysis, with the full
explanation for screen readers. No estimated hands, clefs, rests or
selection-specific warnings are saved with a private MIDI import.

**Listen with falling notes** uses the edited selection and tempo in the
same `PracticeTransport` demo mode and `PracticeStage` as the player. No
keyboard or microphone input, grading or progress writes occur. Edits,
leaving the screen, backgrounding, errors, saving or discarding stop the
preview. After saving, **Learn Song** opens the normal player. The
song is also available offline under **Library → Imported**.

### Private MIDI originals and backups

`LocalRepository.saveSong` verifies the selected bytes against the parser's
SHA-256 and saves the processed song, compact corrections and a separate
`midi_sources` row in one SQLite transaction. Each row has `song_id`,
`sha256` and the exact original binary, not a regenerated MIDI. A failed
save leaves no partial song or original. Renaming a file, changing its
tempo or editing its notes does not bypass duplicate detection. Open the
existing song instead. Delete the local song before importing those bytes
again; deletion also removes its practice history and private original.

The JSON backup includes processed songs, **including MIDI event metadata,
source hashes, corrections and credits**, but not the original binary.
Restoring replaces the library and deletes its private originals; restored
MIDI imports still work offline and their stored hashes still prevent duplicates.
Only `sourceType: 'midi'` participates in this check. A performance generated
from another format has no private original row, cannot block an independent
MIDI import, and is not evidence for prefilling publisher credits.
Legacy imports without hashes cannot be compared by file identity. Erasing
local data removes all private copies. None of these operations modifies
the external document you selected. Neither originals nor private songs
or their progress are part of curriculum sync or public content packaging.

### Personal source and rights

Opening `/import?for=<catalogueSongId>` links the draft to a catalogue song.
`suggestCatalogueSong` proposes a link from the file name using title and
search hints. A filename never supplies a licence. A single exact SHA-256
match to an approved MIDI edition can prefill its recorded composer, source,
licence and credit. These fields are editable. No personal permission or
redistribution claim is inferred. Leave unconfirmed details unknown.

**Source and rights** (`src/import/ImportRights.tsx` and
`src/import/provenance.ts`) writes `metadata.provenance` with:

- `origin: user_import`, `catalogueSongId`, `arrangementTitle`, `level` and
  `handMode`
- `originalWork`, `composer`, `arranger`, `sourceUrl` and `repository`
- `format`, `license` and `attribution`
- `rights`: `own_arrangement`, `purchased_or_licensed`, `permission`,
  `public_domain` or `unknown`
- `commercialUse`, `redistribution` and `modification`, each `yes`, `no` or
  `unknown`
- `personalUseAttested`, `verification` (`user_attested` or `unverified`)
  and `recordedAt`

`eligibleProvenance` requires `personalUseAttested`, `verification` set to
`user_attested`, a stated right other than `unknown`, and `recognition`
set to `parsed` or `reviewed`. This applies to recommendations and level
estimates even for unlinked imports. `linkedSongId` also requires a valid
catalogue ID before the import can make a title playable. Hand metadata
uses `note.hand` before a definite track hand; a pitch guess does not count.
Legacy private saves remain accessible without becoming catalogue scores.

Saved arrangements and provenance remain local and in the learner's own
backups, not the shared catalogue or progress sync. Offline PDF pairing
sends no images. With opt-in recognition, the selected page images are
sent to the chosen HTTPS host after approval.

**Library categories** (`src/screens/filing.tsx`, `src/repertoire/filing.ts`)
writes the learner's chosen genre ids to `metadata.libraryShelves`, on the
review screen or later from the piece page. It is separate from provenance:
no rights are required or recorded, nothing is linked, and unknown ids are
ignored. See
[PERSONALIZED_REPERTOIRE.md](PERSONALIZED_REPERTOIRE.md#filing-your-music-in-a-category).

## Adding content

1. Follow the checklist in [CONTENT_LICENSING.md](CONTENT_LICENSING.md),
   then rebuild the catalogue with `tools/content/build.ts`.
2. Keep existing IDs. Put new categories in collections. The app
   [selector fallbacks](PERSONALIZED_REPERTOIRE.md#categories) pick them up
   without an app change.
3. Set `addedIn` to the new `catalogueVersion` for the **Newly Added** rail.
4. Run:
   - `npx tsx --test tools/content/verify.test.ts`
   - `npx tsx --test src/repertoire/repertoire.test.ts`, which loads,
     verifies and compiles every bundled arrangement for every offered hand
   - `npm run test:ui`
