# MIDI download test results

Real searches against the integrated providers, real file downloads, and
import and playback through KeyFlow's own code. Host runs were on 2026-12-28,
on Windows ARM64 using Node's fetch. Times are UTC.
For the separate physical Moto Pad acceptance run, see
[Android scope](#android-scope). Providers and their limits:
[provider integration](MIDI_PROVIDER_INTEGRATION.md). Design:
[search architecture](MIDI_SEARCH_ARCHITECTURE.md).

## Method

`tools/content/search-midi.ts --live` drives the app's engine. It uses the
same `planQuery`, orchestrator, providers, ranking, HTTP rules, download
manager, validation and parser, with in-memory caches and 7 s between queries. For
each query it records:

- the providers queried, their raw row counts (*providers with results*) and
  the results left after relevance ranking;
- direct-download and source-page counts.

It then downloads the **top downloadable result** (or the named result for a
control) and checks the bytes. It imports them with `importDraft` →
`finalizeScore` → `withProvenance` → `repository.saveSong` into an isolated
in-memory SQLite Library, which is the same path **Save to library** uses. It
reloads the Library and compares the stored original's SHA-256. It confirms
a second import is refused. It then plays the saved song with
`PracticeTransport` in Demo through a recording audio port and compiles Demo
and Wait lessons.

Downloaded files and `evidence.json` are kept under the ignored
`test-results/midi-search/<run>/`. No third-party MIDI is committed.

`--each-provider` downloads the best direct file from **every** provider that
returned one, instead of only the top result, and runs each through the same
checks, import and playback.

## Cold MIDI Collection search: Orange — Your Lie in April

Android engineering reported three Archive downloads but a MIDI Collection
timeout on the Moto Pad at `2ca6648`. The app gave the entire index and seven
sequential song lists 20 s. Earlier live runs used a 30 s override and could
miss this failure. The runner now uses the app defaults.

**Offline reproduction.** In a fresh ARM64 Node 26.13.0 process with JIT
disabled, `tools/testing/midi-collection.ts` uses the real HTTP scheduler,
provider and orchestrator. Each of seven synthetic 25,000-entry lists has
one deliberate match, 1,862,611 decoded bytes in 32 KiB chunks, 250 ms
request latency and a transfer delay modelling 222,298 compressed bytes at
640 kbit/s. The index has the same latency. The fixture is allocated before
the baseline GC. Peaks are sampled host process deltas at 10 ms intervals
and result updates; retained heap is measured after GC. These are not
Android memory measurements.

| Cold run | First match | End | Matches | Peak heap / RSS above baseline | Retained heap |
|---|---:|---:|---:|---:|---:|
| `2ca6648` | none | 20.005 s, timeout | 0 | 11.60 / 20.31 MiB | 2.91 MiB |
| Progressive lists | 4.595 s | 23.174 s, complete | 7 | 17.91 / 27.67 MiB | 3.39 MiB |

Both runs started eight requests. The fixed run's minimum gap was 1,512 ms.
The earlier run stopped before the last list completed. A separate mock-clock
test verifies that another source still times out at 20 s, previous matches
survive a stalled last list, and repeating the query fetches only that list.
Another covers empty progress, the 60 s ceiling and cancellation.

**Live cold run `2026-12-28T12-41-27-261Z`.** All 11 sources answered
without warnings. MIDI Collection finished list 1 at 3.470 s and all seven
at 11.906 s. Its 38 raw candidates did not qualify for this title and series.
The three ranked downloads were from Internet Archive, available at 5.492 s
while the remaining lists were loading. The selected *Orange Your Lie In
April ED* (12,861 bytes, SHA-1 matched, 1,901 notes) passed parsing, SQLite
reload with unchanged bytes, duplicate refusal and Demo playback. The
device retest of this change is separate and still pending.

## Coverage run: `2026-12-28T10-22-29-466Z`, 11 providers, one file per provider

All 11 providers (MIDIsss, Pianovera, Internet Archive, MIDI Collection,
Animezen, MAESTRO, Lakh MIDI, Mutopia, Wikimedia Commons, GitHub, FreeMIDI)
were queried for every query. *Files / pages* counts distinct downloadable
files after identical files are merged, then page-only listings. Every listed
download passed the binary check and the parser, was saved to the Library,
reloaded with identical original bytes, refused as a duplicate on a second
import, and finished playback in Demo.

| Query | Providers with raw rows | Ranked files / pages | Downloaded, parsed, imported and played |
|---|---|---|---|
| Harry Potter | Internet Archive 4; MIDI Collection 10; FreeMIDI 6 | 14 / 6 | MIDI Collection: *Harry Potter*, 597 B, 60 notes, 34 s · Archive: *ALBUS AND GELLERT (REVISITED)*, 52,642 B, SHA-1 matched |
| Orange — Your Lie in April | Internet Archive 5; MIDI Collection 38; Lakh MIDI 1; Mutopia 2 | 3 / 0 | Archive: *Orange Your Lie In April ED*, 12,861 B, 1,901 notes, 234 s, SHA-1 matched |
| Merry-Go-Round of Life | MIDI Collection 3 | 2 / 0 | MIDI Collection: *Joe Hisaishi Merry Go Round Of Life Howls Moving Castle*, 18,164 B, 1,702 notes, 203 s |
| Canon in D | Internet Archive 5; MIDI Collection 22; Mutopia 2 | 25 / 2 | Mutopia edition 1700, 1,370 B, SHA-256 matched · Archive: *Pachelbel — Canon in D (for four flutes or floppy drives)*, 13,456 B · MIDI Collection: *Canon In D*, 7,600 B |
| River Flows in You | MIDI Collection 2; FreeMIDI 3 | 2 / 2 | MIDI Collection: *Jasper Forks River Flows In You Piano*, 617 B, 69 notes, 38 s (short variation) |
| Interstellar | Internet Archive 1; FreeMIDI 5 | 1 / 3 | Archive: *Hans Zimmer Interstellar Main Theme*, 20,491 B, 2,556 notes, 275 s, SHA-1 matched |
| Naruto | Internet Archive 4; MIDI Collection 40; Animezen 33 | 77 / 0 | Archive: *naruto*, 30,701 B · MIDI Collection: *Naruto Shippuden*, 6,759 B · Animezen: *Naruto — Sadness And Sorrow (piano)*, 6,261 B |
| One Piece | Internet Archive 13; MIDI Collection 11; Animezen 4; Mutopia 10; FreeMIDI 2 | 28 / 2 | Archive: *One Piece*, 42,441 B · Animezen: *Believe*, 14,449 B · MIDI Collection: *Aaliyah Back In One Piece*, 411 B (incidental phrase match, not an anime arrangement) |
| Für Elise | Pianovera 1; Internet Archive 2; MIDI Collection 40; Lakh MIDI 3; Mutopia 1; FreeMIDI 2 | 19 / 2 | Mutopia 7,590 B · Pianovera 20,353 B, CC0 from its page · Lakh *Fur Elise*, 15,814 B, Git blob matched · Archive (Chordzy) 8,282 B, SHA-1 matched · MIDI Collection 22,146 B |
| Tum Hi Ho | Mutopia 2, unrelated rows dropped | 0 / 0 | No usable hit returned in this run |
| Clair de Lune | Pianovera 1; Internet Archive 3; MIDI Collection 3; MAESTRO 2; Lakh MIDI 2; Mutopia 2 | 13 / 0 | Pianovera 29,839 B · MAESTRO Debussy *Prelude No. 7, Book II*, 27,497 B (matched on "clair de lune") · Lakh *Clair de lune Op. 46 Nr. 2*, 15,890 B · Archive *Clair De Lune (Simplified)*, 7,896 B · Mutopia *Suite Bergamasque: Clair de Lune*, 12,476 B · MIDI Collection *Debussy Clair De Lune*, 12,280 B |
| La Campanella | MIDI Collection 5; MAESTRO 11 | 15 / 0 | MAESTRO *"La Campanella"* (2008), 37,375 B, 4,249 notes, 275 s · MIDI Collection *La Campanella*, 105,917 B, 11,956 notes |

28 files from 7 providers in this run were binary-checked, parsed, imported
into the in-memory My Library, reloaded byte-identically, refused on duplicate
import and completed playback. The 10:14 controls plus this coverage run
produced 37 successful file journeys (32 distinct SHA-256 values) from 9
providers. The exact evidence files remain under the ignored
`test-results/midi-search/` tree.

- **Orange:** Archive found the actual *Orange* ED and ED2 MIDI files. Two
  45,889-byte ED2 copies had the same published SHA-1 and merge into one
  arrangement. Other songs from the series and unrelated "Orange" titles
  (Toradora, *Clockwork Orange*, R.E.M.'s *Orange Crush*) are not counted.
- **Wikimedia Commons** answered `cirrussearch-too-busy-error` and then stayed
  paused, so it contributed nothing. The other providers were unaffected.
- **Internet Archive's** scrape answered some queries (*Merry-Go-Round*,
  *River Flows*, *Tum Hi Ho*) with unrelated items. A repeat of the same
  query for *River Flows in You* returned 0 items from both scrape and
  Advanced Search, so no real result was hidden.
- **MIDI Collection** titles come from slugs, and some files are short
  sketches (597 B, 60 notes). The parsed note count and length on each card
  show this before import.

### One Piece relevance follow-up: run `2026-12-28T11-14-55-653Z`

All 11 providers were queried. The result included 30 ranked rows (28 direct
files and 2 page-only leads). MIDI Collection, Animezen and Internet Archive
each returned and downloaded a title beginning with *One Piece*:

| Result | Bytes | Parsed MIDI | Library, duplicate and playback |
|---|---:|---|---|
| MIDI Collection: *One Piece A Mother's Love* | 1,920 | 201 notes, solo piano, 119 s | Stored, duplicate refused, PracticeTransport finished |
| Animezen: *Believe* | 14,449 | 1,699 notes, solo piano, 171 s | Stored, duplicate refused, PracticeTransport finished |
| Internet Archive: *One Piece* | 42,441 | 3,974 notes, piano among 21 tracks, 116 s | SHA-1 matched; stored, duplicate refused, PracticeTransport finished |

This follow-up confirmed the title-prefix ranking correction: exact franchise
titles rank ahead of the earlier incidental *Aaliyah Back In One Piece*
phrase match. Lakh MIDI and GitHub declined their requests in this run;
Wikimedia Commons was busy. Other providers still returned results.

## Controls: run `2026-12-28T10-14-22-469Z`

Each control was found through search, never fetched directly, then
downloaded, checked, imported and played.

| Control | Result |
|---|---|
| MIDIsss API id 138 (*Electricity*) | 5,863 B, imported and played |
| Archive Chordzy Für Elise (CC BY 4.0) | 8,282 B via `dn711601.ca.archive.org`, SHA-1 matched |
| GitHub pinned CC0 Chopin take | 8,840 B, Git blob matched |
| Mutopia Canon edition 1700 | 1,370 B, SHA-256 matched |
| Pianovera Für Elise / Clair de Lune | 20,353 B / 29,839 B; page licence CC0 recorded |
| MAESTRO La Campanella (2008) | 37,375 B from the pinned commit |
| Lakh `Ludwig_van_Beethoven/Fur_Elise.2.mid` | 10,785 B, Git blob `f4cde33e…` matched |
| MIDI Collection song 48474 via sitemap | `/midi/MIDI/fur-elise.mid`, 9,267 B, 1,045 notes; the site's practice invitation recorded |

## Earlier runs (7 providers)

The tables below are from the first version of this engine, before
Pianovera, MIDI Collection, MAESTRO and Lakh were added and before Archive
files with unknown rights became retrievable on request while remaining
clearly labelled as rights unknown.

### Required queries: run `2026-12-28T09-24-06-800Z`

All seven providers (MIDIsss, Internet Archive, Animezen, Mutopia, Wikimedia
Commons, GitHub, FreeMIDI) were queried for every query.

| Query | Providers with rows | Results shown | In-app / page only | Downloaded file | Binary check | Parser | My Library | Playback |
|---|---|---|---|---|---|---|---|---|
| Harry Potter | Archive 4, FreeMIDI 6 | 10 | 4 / 6 | Archive *ALBUS AND GELLERT (REVISITED)*, 52,642 B, via `dn711102.ca.archive.org/0/items/…` | passed, SHA-1 matched | passed: 4,114 notes, 7 tracks, 267 s | yes, duplicate refused | finished; Demo 999 events |
| Orange — Your Lie in April | Archive 5, Mutopia 2, Commons 2 | 3 | 0 / 3 | none: 3 Archive items, no licence | — | — | — | — |
| Merry-Go-Round of Life | none | 0 | 0 / 0 | none | — | — | — | — |
| Canon in D | Archive 5, Mutopia 2, Commons 4 | 8 | 3 / 5 | Mutopia *Canon in D* (edition 1700), `CanonInD.mid`, 1,370 B | passed, SHA-256 matched the reviewed edition | passed: 138 notes, 1 track, 176 s | yes, duplicate refused | finished; Demo 138 |
| River Flows in You | Commons 1, FreeMIDI 3 | 2 | 0 / 2 | none: FreeMIDI is search only | — | — | — | — |
| Interstellar | Archive 1, FreeMIDI 5 | 4 | 0 / 4 | none: *Hans Zimmer Interstellar Main Theme* has no licence | — | — | — | — |
| Naruto | Archive 4, Animezen 33 | 37 | 33 / 4 | Animezen *Naruto — Sadness and Sorrow (piano)*, 6,261 B | passed, no published checksum | passed: 467 notes, 4 tracks, 126 s | yes, duplicate refused | finished; Demo 196 |
| One Piece | Archive 13, Animezen 4, Mutopia 10, FreeMIDI 2 | 19 | 16 / 3 | Animezen *Believe*, 14,449 B | passed, no published checksum | passed: 1,699 notes, 1 track, 171 s | yes, duplicate refused | finished; Demo 996 |
| Für Elise | Archive 2, Mutopia 1, FreeMIDI 2 | 5 | 2 / 3 | Mutopia *Für Elise* WoO 59, 7,590 B | passed, no published checksum | passed: 905 notes, 2 tracks, 130 s | yes, duplicate refused | finished; Demo 663 |
| Tum Hi Ho | Mutopia 2 (unrelated, dropped) | 0 | 0 / 0 | none | — | — | — | — |

Notes on that run:

- **Wikimedia Commons** reached its own limit:
  - *Interstellar* got `cirrussearch-too-busy-error`, shown as *Search is
    busy right now. Try again in a minute.*
  - KeyFlow then paused it, which is why the next four queries show *Paused
    for 51s / 37s / 20s / 9s*.
  - The other providers' results were unaffected.
- **Internet Archive** answered *Merry-Go-Round of Life*, *River Flows in You*
  and *Tum Hi Ho* with unrelated items in both its scrape and Advanced Search
  responses. Each card showed the "unrelated items" warning, and none of those
  items was opened.
- **MIDIsss** returned `[]` for all ten. Its catalogue is small and mostly
  musical-theatre accompaniment.
- **Results shown** can be lower than provider rows. Rows below the relevance
  floor are dropped; for example, Mutopia's two *Tum Hi Ho* rows were not
  that song.
- Only results the source permits are downloaded. *Orange* and *Interstellar*
  produced real Archive items, but they carry no licence, so they open on the
  Archive. *Harry Potter*, *River Flows in You* and *Interstellar* also list
  FreeMIDI pages, which are search only.

### Controls: run `2026-12-28T09-29-40-052Z`

One known file per integrated download route, found through a normal search,
not a fixture:

| Query | Picked result | File | Checks | Library and playback | Saved credit |
|---|---|---|---|---|---|
| Electricity | MIDIsss id 138 (documented API) | `Electricity.mid`, 5,863 B | MThd, parser: 752 notes, 1 track, 201 s | saved, duplicate refused, Demo finished (356 events) | *MIDIsss user upload #138*; terms lines |
| Für Elise | Internet Archive, Chordzy, CC BY 4.0 | `ludwig-van-beethoven_fur-elise_piano.midi`, 8,282 B via `dn711601.ca.archive.org/0/items/…` | SHA-1 matched; parser: 907 notes, 2 tracks, 135 s | saved, duplicate refused, Demo finished (662) | *Fur Elise (Piano) · Chordzy · CC BY 4.0 · archive.org/details/…* |
| Chopin Waltz | GitHub pinned, *Waltz No. 19 in A minor — take 01* | `01_01.MID`, 8,840 B at commit `39477ee…` | Git blob SHA matched; parser: 765 notes, 1 track, 200 s | saved, duplicate refused, Demo finished (733) | CC0 1.0, composer Frédéric Chopin |
| Canon in D | Mutopia edition 1700 | `CanonInD.mid`, 1,370 B | SHA-256 matched the reviewed edition | saved, duplicate refused, Demo finished (138) | full Mutopia CC BY 3.0 credit; rights prefilled |

In the same run, *Chopin Waltz* returned Mutopia's *Valse Op. 64 No. 1* and
three GitHub takes. Commons failed that query with *changed its response
format*. The cause, an image-info continuation without `gsroffset`, was then
captured and fixed (see [Commons](MIDI_PROVIDER_INTEGRATION.md#wikimedia-commons)).
The fix is covered by `engine.test.ts` and was confirmed by a live probe that
returned *Chopin Minute Waltz opening.mid*. No further full run was made after
that fix.

### How the evidence changed between runs

| Run | Queries | Downloaded and imported | What it showed |
|---|---|---|---|
| `08-49-32` | 10 | 5 | First full run. Commons was throttled on 4 queries, and the HTTP detail was hidden behind a generic message. |
| `08-54-55` | 10 | 5 | Throttling became a 60 s pause with a visible reason. Mutopia's composer-first query found *Canon in D* 1700. The *Harry Potter* download was Archive's *ALBUS AND GELLERT (REVISITED)* by German David Garcia, CC BY 3.0. Its subject reads "part of the harry potter suite inspired by J.K. Rowling's harry potter series". |
| `08-57-20` | 4 (controls) | 3 | Archive's Chordzy item wasn't found: the scrape service returned unrelated items. |
| `09-02-09` | 10 | 4 | New relevance guard: Archive flagged unrelated answers on 9 of 10 queries. |
| `09-03-53` | 4 | 3 | Chordzy found, but the download was refused: *redirected to an unexpected address*. The storage route paired the node with the item's own `dir` (`/20/items`) instead of the alternate location's (`/0/items`). |
| `09-11-26` | 4 | 3 | Exact `(host, dir)` routes fixed. The scrape answer was unrelated again, so Chordzy wasn't listed. |
| `09-24-06` | 10 | 5 | Advanced Search fallback: Archive returned real results for *Orange*, *Interstellar*, *Naruto*, *One Piece* and *Canon in D*, and a route-checked download for *Harry Potter*. |
| `09-27-05`, `09-29-40` | 4 + 4 | 4 + 4 | All four controls downloaded, verified, saved and played. Chordzy was served by `ia801602` once and `dn711601` once; both are reported routes. Credit was recorded in full. |

Before the guard existed, an unrelated Archive answer looked like a normal
result; the 08:57 control run is an example. The guard only rejects items
with no searched word in their identifier, title, creator or subject. The
*Harry Potter* item names the series in its subject, so it was correctly
accepted at 09:24 as well.

## Failure and edge cases

These were exercised with network doubles (`tests/fake-fetch.ts`) and
synthetic MIDI. Where a live run showed the same case, it is noted.

| Case | Where | Result |
|---|---|---|
| No results | Live: *Merry-Go-Round of Life*, *Tum Hi Ho*. Unit: Archive empty answer | 0 results with each source's state. An empty answer is not shown as an error. |
| One provider offline | Mounted Discover test: Commons HTTP 502 | *Wikimedia Commons: The site had a problem (HTTP 502)*. Mutopia's result was still downloaded, previewed and imported. |
| Multiple providers offline | Orchestrator test (network error + timeout); live Commons pause | Each failing source has its own message; the others' results stay. |
| Slow network | Orchestrator 50 ms deadline; download 45 s timeout | *X took too long to answer*. A slow download times out and is retried once. |
| Download interruption | `http` truncated stream; downloads `short.mid` | *The download ended early. Try again.* Fetched once more automatically; `Retry` after that. |
| Invalid MIDI | downloads: RIFF `.rmi`, truncated track, no notes, empty | `not_midi`, `truncated`, `no_notes`, `empty`, each with its own message. Nothing reaches review. |
| HTML returned as MIDI | downloads: login page, JSON error, PDF | `web_page` / `wrong_type`: *The site returned a web page instead of a MIDI file.* |
| Large MIDI file | downloads: 64 MiB `content-length`; `http` size test | *too large* before the body is read. The 8 MiB limit is shared with the picker. |
| Size or checksum mismatch | downloads: longer file, wrong SHA-1 | *The file differs from the source record. Nothing was imported.* |
| Rate limiting | downloads: HTTP 429 `Retry-After: 30`; `http` 429/120 s; Commons too-busy; live Commons | The host pauses and isn't contacted; the message shows the remaining time. |
| User cancels a download | downloads cancel test; queued cancel; mounted search cancel | State cleared, request aborted. Queued downloads never start. |
| Same file twice | downloads double tap; identical bytes (`sameAs`); mounted duplicate import; live duplicate on every import | One request. Identical bytes are marked. A second import gives *already in My Library*. |
| Unexpected redirect | `http` test; live Chordzy before the fix | *The site redirected to an unexpected address.* Nothing is fetched from the target. |
| Unrelated provider answer | Archive fallback test; live runs | Skipped with a warning; Advanced Search is tried once. |
| Part of a provider index unavailable | MIDI Collection test: one song list answers HTTP 500 | Results from the lists already read stay, with *Only 1 of 2 song lists could be read*. |
| Same file as a page-only listing | Ranking test | The downloadable copy takes the row; the listing becomes *Same file also on …*. |
| Provider format change | Orchestrator `shapeError`; Commons continuation | The real reason is shown; continuation is no longer an error. |
| App restart with a downloaded file | downloads cache test | Reused after re-checking. Expired or dropped copies are deleted. |

The mounted Discover test (`src/import/midi-lesson.ui.test.tsx`) runs the
real Expo Router tabs, studio store, parser, `ScoreReview`, `MidiPreview`,
transport and SQLite repository. Only the network, native audio, rendering
bindings and file system are doubles. It covers:

- search across all 11 providers, with 13 requests (Archive includes its
  fallback; MIDI Collection reads its sitemap and one song list), and a
  FreeMIDI listing kept in the collapsed **Source pages** group, not counted
  as a MIDI file;
- download progress, then the facts line
  `0:27 · n tracks · 97 notes · …`;
- preview of 97 scheduled notes;
- **Favourite**, then **Import** → review with 47/50/97 notes for right, left
  and both;
- **Discard**, then **Import** → **Save to library** → piece page with
  provenance captions and the discovery provenance stored;
- **Imported** / **Open in Library**, with the cache copy removed;
- Recently Discovered and Favourite MIDI after another search, then **Clear
  history**;
- the piece in Library, Learn and Play;
- a second import refused;
- cancellation aborting every provider request, while **Import downloaded
  MIDI** still opens the picker.

## Suites for the original coverage run

| Command | Result |
|---|---|
| `npx tsc --noEmit` | passed |
| `npm run lint` | passed |
| `npm test` (unit and integration, 734 tests) | 732 passed, 2 skipped, 0 failed |
| `npm run test:ui` (Jest, 16 suites, 238 tests) | 235 passed, 3 skipped, 0 failed |

## Android scope

Android engineering tested revision `2ca66487` on a **Moto Pad**, using
the isolated KeyFlow Discover Dev package `app.keyflow.discoverdev`, Metro
over USB and the tablet's own network. The device uses `expo/fetch` and
`expo-file-system` rather than the host runner's Node fetch and memory cache.

- **Search:** *Orange — Your Lie in April* returned three Internet Archive
  downloads. Ten of eleven sources responded; the warning was “MIDI Collection
  took too long to answer.” The cold-index fix in `0ae55c62` was verified
  on the host, not in this device run.
- **Download and preview:** *Orange Your Lie In April ED* was 12,861 bytes,
  SHA-256 `c85aa48f3a735132457b17eef6728d1961c103ec7fcf1bb919d1c328a44902ef`,
  matching both the 10:22:29 and 12:41:27 host originals. The two piano
  tracks contained 911 and 990 notes (1,901 total). Preview started and
  stopped native `AudioTrack`. Both tracks were toggled and restored.
- **Import and restart:** the song was saved with rights unknown. The card
  showed **Imported** and **Open in Library**, without Download or Import.
  One Library entry and its source metadata survived force-stop and cold launch.
- **Practice:** Play reached **Demo complete** with native playback, ungraded.
  Learn (Touch, Wait for Me) held the first prompt at 0% with no note input.
  Grading and audibility were not tested.

**Duration discrepancy on this revision:** Discover showed `3:54` but Library
showed `3 min 57 sec`. On both host originals the last note released at
232.784 s, the MIDI end-of-track and Demo were 234.287 s, and the generated
last measure ended at 237.143 s (beat 332). Library counted that measure's
padding, not an audio release tail. The corrected summaries use the parsed
performance end, including recorded silence and any longer edited notes.
Both host originals now show `3:54` in Discover and `3 min 54 sec` in Library,
with the same 83 measures. This change has not been retested on the tablet.

**Local evidence** relative to the Android engineering checkout (not published):
`test-results\discover-dev-2ca6648\orange-acceptance.png` and
`test-results\discover-dev-2ca6648\pad\12-*.json`.

## Reproduction

From the repository root with dependencies installed:

```powershell
node --jitless --expose-gc --import tsx .\tools\testing\midi-collection.ts # offline, cold, slow link
node --import tsx .\tools\content\search-midi.ts --live --query "Orange — Your Lie in April"
node --import tsx .\tools\content\search-midi.ts --live                 # the twelve queries, top file each
node --import tsx .\tools\content\search-midi.ts --live --each-provider # best file from every provider
node --import tsx .\tools\content\search-midi.ts --live --controls      # one known file per route
node --import tsx .\tools\content\search-midi.ts --live --query "Song"  # one query
npx tsx --test src/discovery/engine.test.ts src/discovery/sources.test.ts src/discovery/downloads.test.ts
npx jest --runTestsByPath src/import/midi-lesson.ui.test.tsx
```

The live commands contact third parties. Run them occasionally, not in loops.
Results change with catalogues and service health, so compare with
`evidence.json` rather than expecting identical counts.
