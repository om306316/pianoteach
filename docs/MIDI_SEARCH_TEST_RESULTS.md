# MIDI search test results

> **Historical record.** These results describe the first-generation
> Discover search: eight index adapters, the **Check MIDI & preview** flow,
> Wiby and browser shortcuts. That flow has been replaced. For the current
> engine and its live evidence, see [MIDI download test results](MIDI_DOWNLOAD_TEST_RESULTS.md)
> and [MIDI search architecture](MIDI_SEARCH_ARCHITECTURE.md). The
> [preview and storage checks](#selected-file-preview-and-storage-checks)
> below still describe the shared `MidiPreview`, review and SQLite path, which
> the new engine reuses.

Live run started **2026-12-28 02:40:34 UTC**. The 12 requested searches
returned **12 distinct results: 8 MIDI listings and 4 PDFs**. Seven of the
eight had an individual file record or publisher file identity; one was an
arranger's MIDI-labelled viewer link. **One direct file was selected,
byte-checked and imported** in an isolated KeyFlow repository. None of the
other 11 results was downloaded or treated as playable.

## Live searches

Each row used the same eight adapters: Mutopia (M), Wikimedia Commons (C),
Internet Archive (A), Kenzie Smith Piano (K), AnimeMidi (N), PianoSheets (P),
GitHub repository search (G) and Wiby (W). The source column gives all
non-zero counts. All others returned zero filtered matches unless shown in
the last column. Static indexes were searched from the five-minute cache
after the first request. Browser shortcuts are **not** hits or searches made
on the learner's behalf.

**Listed** means MIDI evidence at the source; **file** means a distinct
file record with a size or reviewed identity, not necessarily fetched bytes.
**Direct** means eligible to check; **external** includes every other result.
A dash under import means not attempted, not a failed import.

| Query | Sources with hits | Results | Listed | File | Direct | External | Import | Licence | Failed/deferred |
|---|---|---:|---:|---:|---:|---:|---|---|---|
| Harry Potter — Hedwig's Theme | P 1 | 1 | 0 | 0 | 0 | 1 | — | Unknown | None |
| Your Lie in April — Orange | A 3 | 3 | 3 | 3 | 0 | 3 | — | Unknown | None |
| Your Lie in April — Again | K 1 | 1 | 1 | 0 | 0 | 1 | — | Unknown | C busy |
| Your Lie in April — Hikaru Nara | A 1 | 1 | 1 | 1 | 0 | 1 | — | Unknown | C cooldown |
| Howl's Moving Castle — Merry-Go-Round of Life | P 1 | 1 | 0 | 0 | 0 | 1 | — | Unknown | C cooldown |
| Your Name — Sparkle | — | 0 | 0 | 0 | 0 | 0 | — | — | C cooldown |
| River Flows in You | P 2 | 2 | 0 | 0 | 0 | 2 | — | Unknown | C cooldown |
| Mariage d'Amour | — | 0 | 0 | 0 | 0 | 0 | — | — | C cooldown |
| Canon in D | A 2, M 1 | 3 | 3 | 3 | 1 | 2 | 1 saved | M verified, A 2 unverified | C cooldown |
| Interstellar — Time | — | 0 | 0 | 0 | 0 | 0 | — | — | None |
| Tum Hi Ho | — | 0 | 0 | 0 | 0 | 0 | — | — | C busy |
| Another Love | — | 0 | 0 | 0 | 0 | 0 | — | — | C cooldown |

**C busy** was HTTP 200 with the API error `cirrussearch-too-busy-error`.
**C cooldown** means the adapter did not send another request during backoff.
There were no other source failures in this run. In particular, a zero
doesn't establish that no MIDI exists. No `Time` from *Inception* was passed
off as *Interstellar*. No restricted, login-only or payment flow was attempted.

### What the sources actually showed

- **Orange**: Archive [first](https://archive.org/details/orange-shigatsu-wa-kimi-no-uso-ed-2-your-lie-in-april),
  [multi-file](https://archive.org/details/orange-shigatsu-wa-kimi-no-uso-ed-2-your-lie-in-april-3)
  and [third](https://archive.org/details/orange-your-lie-in-april-ed)
  items listed four original MIDI entries. One 45,889-byte record shared
  the same published SHA-1 across two items. The three distinct records
  were 45,889, 23,010 and 12,861 bytes. These were *metadata reads only*.
  [Hikaru Nara](https://archive.org/details/hikaru-nara_202401) listed one
  25,045-byte MIDI. No independent rights evidence for any of these.
- **Again**: [Kenzie Smith](https://kenziesmithpiano.com/free-anime-sheet-music/)
  lists `MIDI` under the Japanese series title. The link is a Drive viewer,
  not a verified binary. AnimeMidi's unrelated Orange Rhapsody was not counted.
- **Hedwig's Theme**, **Merry-Go-Round of Life** and both **River Flows in You**
  matches were [PianoSheets](https://github.com/jkleinne/PianoSheets) PDF
  records, not MIDI. No PDFs were downloaded.
- **Canon**: the [piano listing](https://archive.org/details/chordzy-sheet-music-johann-pachelbel-canon-in-d-piano)
  (9,511 bytes, item claims CC BY 4.0) ranked ahead of the
  [violin edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1700).
  A [third arrangement](https://archive.org/details/pachelbel-canon-in-d)
  listed a 13,456-byte MIDI. Only the publisher violin edition was checked.
  Its rights do not transfer to the piano or other arrangement.

### Additional discovery controls (not in the totals)

These three titles were absent from the bundled content. All eight adapters
ran with C in cooldown. No downloads or imports; all licences unknown.

| Query | Actual external results | MIDI evidence |
|---|---|---|
| Secret Base (Anohana) | [AnimeMidi](https://animemidi.wordpress.com/sheet-music-midi-files/) and [Archive](https://archive.org/details/ano-hana-ed-secret-base-by-zone) | One unknown folder and one 4,303-byte MIDI record |
| Mother Sea (One Piece) | [Kenzie Smith Piano](https://kenziesmithpiano.com/free-anime-sheet-music/) | MIDI viewer link only |
| Valse di Fantastica (Final Fantasy XV) | AnimeMidi and [PianoSheets](https://github.com/jkleinne/PianoSheets/blob/master/Misc/FFXV%20-%20Valse%20di%20Fantastica.pdf) | One folder and one PDF; no confirmed MIDI |

Separate live controls: Mutopia listed [The Entertainer, 263](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=263)
as a public-domain piano edition with a standalone MIDI link. No bytes were
requested. [Wiby](https://wiby.me/) returned three HTTPS leads for `Classical`
including `kunstderfuge.com`, one for `Final Fantasy` and zero for `Mozart`
after filtering. These are open-web leads outside the provider registry, not
confirmed MIDI files. Wiby did not supply a hit for the 12 specific titles.

## Selected file, preview and storage checks

- The live [reviewed Canon](MIDI_SOURCE_PERMISSIONS.md) matched its expected
  1,370 bytes and SHA-256. KeyFlow parsed one playing track, 138 notes,
  60 opening BPM and 176,000 ms, estimated beginner. Demo and Wait each
  compiled 138 events. Reloading from isolated SQLite preserved the parsed
  tracks, hash, source URL and byte-for-byte original. A second save with
  another ID was rejected. The harness uses memory storage and closes it.
- Mounted Expo Router tests used the existing public-domain Bach Aria MIDI
  with a **fixture publisher response**, not a claimed live search. Library
  entry and typing made no request. One selected file check opened review.
  Right/left/both produced 47/50/97 scheduled notes. Pause/resume preserved
  180 ms and restart returned to zero. A tempo edit affected playback but
  the returned comparison still showed 27.43 s, 105 BPM, 97 notes and three
  source tracks. Discard wrote nothing; Save persisted the original,
  provenance and private song. Cancellation still allowed the Android picker
  path. Native audio, rendering bindings, picker and network were mocked
  in mounted tests; the parser, transport, review and SQLite were real.
- The combined visualizer regression follows **Find MIDI online → Check
  MIDI & preview → Listen with falling notes** on that fixture. Before
  the cue fix the embedded player omitted both directions. With the
  [planned viewport](ADAPTIVE_KEYBOARD_VIEWPORT.md#planning-a-clear-turn)
  the edited two-hand preview now includes D2, A#2 and C5 on the roll
  at 7.30 s. There are no spurious arrows or changes to the header
  height, mounted runway or scheduled score. A separately mounted
  cropped preview (C3–B4) checks both accessible directions: held D2
  and upcoming A#2 for the left hand, upcoming C5 for the right. Both
  use the reserved row outside the runway. This checks the mounted
  layout and labels, not a device screen reader.
- A host JVM check compiled the installed Expo Android `NativeRequest.kt`,
  `NativeResponse.kt` and related fetch sources with OkHttp 4.9.2, Okio 2.9.0,
  Kotlin coroutines and stubs for Expo app-context/bridge types. `OMIT` did
  not touch the test cookie jar. An encoded query with `%20` and `%5B%5D`
  round-tripped unchanged; a loopback 302 raised `FetchRedirectException`
  without reaching its destination. Live Wiby HTTPS returned status 200,
  unchanged URL and 4,915 bytes. This tests the native HTTP implementation,
  not the complete Android JS bridge. The default Android Hermes export
  succeeded offline without a personal pack. No emulator, tablet, physical
  piano, speaker or production-site account was used.

## Android device scope

The [combined owner release](MIDI_PLAYBACK_TEST_RESULTS.md#android-acceptance)
`9002749` was installed on the Moto Pad and reopened learner Home.
The installation pass stopped at the next device safety check, before
opening **Find MIDI online**. No tablet query, preview or import was
made in that pass. The later `e2bd5a8` device comparison covered a
local Demo only. The live searches and checked-file results above are
from the host.

## Reproduction

The first-generation tool flags (`--canon-only`, `--check-canon`) no longer
exist. `tools/content/search-midi.ts` now drives the current engine; see
[reproduction](MIDI_DOWNLOAD_TEST_RESULTS.md#reproduction).

```powershell
npm run typecheck
npm run lint -- --quiet
node --import tsx --test .\src\discovery\search.test.ts .\src\import\review.test.ts .\src\data\repository.test.ts .\src\music\midi.test.ts .\tests\transport.test.ts
node .\node_modules\jest\bin\jest.js --runInBand --runTestsByPath .\src\import\midi-lesson.ui.test.tsx .\src\import\import.ui.test.tsx .\src\screens\student.ui.test.tsx .\src\screens\repertoire.ui.test.tsx .\tests\library-practice.ui.test.tsx --silent
```

Typecheck and lint passed. **90 Node tests and 116 mounted tests passed**
in those targeted suites. Normal automated tests do not contact music sites.

The subsequent combined build check reran all 16 tracked UI suites
with the Kotlin host enabled (229 passed). These include the six
MIDI lesson/import tests and 39 practice-stage tests. The separate
[full-song visual replay](TILE_PREINITIALIZATION.md#whole-arrangement-checks)
checks the same stage in Concert, not a second live publisher search.
