# MIDI search architecture

**Discover** searches several real MIDI sources at once and downloads the
chosen file inside KeyFlow. The file then goes through the same review and
Library import as a file picked from the device. This replaces the first
discovery screen, which mostly listed websites and licence notes. Providers
and their evidence: [provider integration](MIDI_PROVIDER_INTEGRATION.md).
Live results: [download test results](MIDI_DOWNLOAD_TEST_RESULTS.md). There is
nothing to configure: [setup](MIDI_PROVIDER_SETUP.md).

```mermaid
flowchart LR
  Q[Search field] --> P[planQuery]
  P --> O[Orchestrator]
  O -->|parallel, own deadline| A[MIDIsss] & B[Pianovera] & C[Internet Archive] & D[MIDI Collection] & E[Animezen] & F[MAESTRO] & G[Lakh MIDI] & H[Mutopia] & I[Commons] & J[GitHub pinned] & K[FreeMIDI search]
  A & B & C & D & E & F & G & H & I & J & K --> R[rank: relevance, dedupe, versions]
  R --> UI[SearchResults / ResultCard]
  UI -->|Download| M[Download manager]
  M --> V[validate: header, size, checksum]
  V --> X[parseMusicFile + facts]
  X -->|Preview| PV[MidiPreview: existing transport + falling notes]
  X -->|Import| SR[ScoreReview] --> S[studio.saveSong → My Library]
```

## Using it

1. Type a song, artist, composer, anime, film or game. Typing shows
   suggestions and recent searches but sends nothing. **Search online** or
   the keyboard's search key starts the providers.
2. Results arrive as each source answers. The header shows how many sources
   responded and how many results download in-app. Filter by source, by
   category (Anime, Classical, Movie soundtracks, Games, Pop, Bollywood), by
   **Piano arrangements** or by **One-hand** / **Two-hand** once known.
   **More results** asks sources that page. A failing source shows its own
   message without hiding the others.
3. A card shows title, credit and source, format, size, rating and version
   number. **Download** fetches the file with a progress percentage and
   **Cancel download**. The card then shows facts from the actual file:
   duration, sounding tracks, notes, tempo, piano evidence, hands and an
   estimated difficulty, plus the track list.
4. **Preview** plays the downloaded file in the existing `MidiPreview`:
   the same practice transport, audio engine and falling-notes visualizer as
   review. Nothing is saved.
5. **Import** opens `ScoreReview` with the downloaded draft. Track choice,
   hand assignment, tempo and **Save to library** work exactly as for the
   device picker, followed by the piece page. The card then reads
   **Imported** / **Open in Library**. The same bytes can't be imported twice.
6. Cards without an in-app file (source page only, restricted or a
   search-only source) offer **Open source**. **Source & usage** shows the
   licence, the obligations, the SHA-256 and any matching provider checksum,
   and other providers offering identical bytes. Licence details are
   one tap away rather than the main content.
7. **Favourite** keeps a result on the device. **Recently Discovered** lists
   up to three results downloaded, previewed or opened in this session.
   **Search elsewhere** opens browser-only sites. **Import downloaded MIDI**
   still opens the Android picker.

## Modules

All live in `src/discovery/`. The UI components can be mounted on their own.

| Module | Role |
|---|---|
| `types.ts` | `MidiSearchProvider`, `MidiSearchResult`, `MidiDownloadInfo` and the access-method vocabulary. |
| `query.ts` | `planQuery`: accent/punctuation folding, filler removal (`midi`, `piano`, `download`…), a small alias table (romanisations, series ↔ song, composers) and up to three search variants. Filler-only input is rejected. `suggestions()` for typed chips. Aliases expand a query; they never create results. |
| `http.ts` | The only network path. Per-provider host and URL-shape allowlists, HTTPS only, no cookies, manual redirects checked hop by hop, per-host spacing, cooldowns, byte limits, streamed progress. |
| `providers/*.ts` | One adapter per source. `providers/index.ts` lists them and the browser-only sites. |
| `orchestrator.ts` | Runs providers in parallel, publishes progressive snapshots, caches pages, loads more, cancels. |
| `rank.ts` | Relevance, duplicate collapse and version labels. |
| `validate.ts`, `digest.ts`, `facts.ts` | Byte checks, SHA-1 / Git-blob digests, file facts for cards. |
| `downloads.ts` | Download manager and the checked file (`ReadyMidi`). |
| `draft.ts` | `importDraft`: checked file → the picker's draft shape with discovery provenance. |
| `store.ts`, `device.ts` | Favourites and Expo adapters (fetch, cache directory, JSON stores). |
| `MidiDiscovery.tsx`, `SearchResults.tsx`, `ResultCard.tsx` | Search screen, results with filters, result cards with download states and preview. |

## Provider interface

```ts
interface MidiSearchProvider {
  id: string; name: string;
  hosts: readonly string[];            // the only hosts it may contact
  paths?: readonly RegExp[];           // exact URL shapes inside those hosts
  spacingMs: number;                   // minimum gap between its requests per host
  pagination: 'none' | 'page' | 'cursor';
  search(query: string, options: MidiSearchOptions): Promise<MidiSearchResult[]>;
  getDownloadInfo?(result: MidiSearchResult, options): Promise<MidiDownloadInfo | null>;
}
```

`MidiSearchOptions` gives the provider an `AbortSignal`, its own `ProviderHttp`
(not `fetch`), the `QueryPlan`, a `paging` object (`page`, `cursor`,
`hasMore`), `progress(completed, total, matches)` for cumulative index
results and `warn()` for visible partial failures. A provider can't reach
the Library, the file system or another provider's hosts.

`MidiSearchResult` is normalized across sources: `id`, provider, title,
artist/composer, context (show or film), description, format, file name and
size, source page, `downloadable`, `previewAvailable`, `accessMethod`
(`documented_api`, `public_direct_url`, `permitted_web_integration`,
`external_page_only`, `restricted`, `unknown`), metadata confidence, licence,
usage restrictions, attribution, checksums (SHA-256, SHA-1, MD5, Git blob),
arrangement, rating, categories and hands when known.

`getDownloadInfo` re-reads current rights where the source allows it and
returns the file URL, file name, expected size, checksums and, if the file
moves, the exact **redirect routes** (host + decoded path) it may move to.
Returning `null` means there is no in-app download.

## Orchestration

- A submission runs every provider concurrently. Each has its own 20 s
  deadline. MIDI Collection publishes matches after each song list, renewing
  only its own 20 s idle timer up to a 60 s total. If a later list stalls,
  already matched files stay visible with an incomplete-search warning. The
  partial page isn't cached. A snapshot is published whenever a provider finishes, so results
  appear progressively. Each provider's state is `searching`, `done` or
  `failed`, with a message such as *Couldn't reach X*, *X took too long to
  answer*, *X: Paused for 51s after the site asked KeyFlow to slow down* or
  the source's own reason (*Wikimedia Commons changed its response format*).
- Submitting the same normalized query again joins the search in flight.
- Pages are cached in memory per query and provider for ten minutes.
  **More results** continues each provider from a copy of its cursor;
  following, failing or cancelling a page never changes a cached cursor.
- **Cancel search**, a new query or unmounting aborts every request.

## Ranking

`rank.ts` scores each result against the plan: exact or near title,
recognised context (series), credited people (+8 for a match; −12 when the
plan names a person and the result credits someone else), piano evidence and
in-app availability. Results below a relevance floor are dropped, so an
unrelated provider row doesn't become a hit. For example, Mutopia returned two
rows for *Tum Hi Ho* and none were shown. Results with identical checksums
collapse into one card with *Same file also on …*. Different files of the same
title get *Version n of m*. Titles alone never establish that two files are
identical.

## Network rules (`http.ts`)

- HTTPS only. A URL must use an allowed host of that provider and match one of
  its path shapes. Credentials are always omitted. There is no user
  authentication or cookie state, and KeyFlow sends its own User-Agent.
- Redirects use `redirect: 'manual'`. On Android, `expo/fetch` (OkHttp)
  disables following for any mode other than `follow` and returns the raw 3xx
  (`NativeRequest.kt`, `NativeResponse.kt`). Each hop is checked again.
  Metadata may only move within the provider's own path shapes. A file may only
  move to one of the exact routes its `getDownloadInfo` reported, for example
  an Internet Archive storage node and directory for that item. Any other
  target is refused (*The site redirected to an unexpected address*).
- Per-host spacing from the provider (1–2 s). HTTP 403, 429 or 503 pauses that
  host for at least 60 s, or longer if `Retry-After` asks. Commons'
  `maxlag`/too-busy errors pause it for 60 s. A paused host is not contacted
  and the provider fails fast with the remaining time.
- Spacing and cooldowns live in one HTTP client per app session
  (`device.ts`), so remounting Discover can't reset a site's limit. If the
  device clock moves backwards, schedules shift with it.
- Metadata responses are capped at 0.5–4 MiB per call. MIDI files are capped at
  8 MiB (`MAX_BYTES`) and read as a stream, never decoded as text.

## Download pipeline

`createDownloads` (one per mounted Discover) handles every file:

1. **Queue.** At most two downloads run at once. A second tap on the same
   card joins the first. Cancel works while queued or downloading.
2. **Fetch.** `getDownloadInfo` → allowlisted URL → streamed bytes with
   progress. 45 s timeout. One automatic retry after 1.5 s for network
   errors, timeouts, server errors and truncation. Not-found, refusals and
   rate limits are not retried.
3. **Validate.** `sniffMidi` refuses an empty file, one over 8 MiB, an HTML
   page or JSON error body, a blocked content type (text, JSON, XML, PDF,
   archives, images, video), a RIFF `.rmi` wrapper and anything not starting
   with `MThd`. Structure, tracks and events are left to the one real parser.
   A declared size must match: shorter is *truncated* (retryable), different
   is a *mismatch*. Any checksum the source published (SHA-256, SHA-1 or Git
   blob) must match.
4. **Parse.** `parseMusicFile` is the same parser as the picker. A truncated
   track, an unreadable file or a file with no playable notes is refused.
   `facts.ts` summarizes the parsed song for the card.
5. **Ready.** The checked bytes, SHA-256, parsed song and facts are kept.
   If another result produced identical bytes, the card notes it.

The device keeps a temporary copy in the cache directory
(`cache/discovery/{sha256}.mid`) with records in `downloads.json`, so a
downloaded file survives a restart without downloading again. At most 12
are kept, for up to seven days. The first cache lookup sweeps any other file
left in that folder. A copy is removed on import or when dropped. Favourites
are a small JSON file in document storage. **Erase local data** empties both
`discovery` folders, forgets the favourites and stops and forgets the mounted
screen's downloads (`eraseDiscovery()`, called from `studio.clear()`).

## Import into My Library

`importDraft(result, file, library)` produces exactly what the picker produces
(`song`, `originalMidi`, `rights`) and refuses bytes already in My Library
(`DuplicateMidiError`). `MidiDiscovery` passes it to `ImportCenter`'s
`onReady`, which shows `ScoreReview`. Saving uses `studio.saveSong`, the
existing SQLite transaction and original-byte duplicate check. Nothing is
written to the Library before **Save to library**.

Provenance keeps the existing fields (source URL, repository, licence,
attribution, composer) and adds an optional `discovery` snapshot to
`src/contracts/music.ts`:

- provider, publisher, title, file name, licence;
- `reviewed_hash` or `source_statement` verification;
- the final download URL, retrieval time, SHA-256 and access method;
- up to eight restriction lines.

The piece page (`app/song.tsx`) shows *Downloaded in KeyFlow {date} ·
{file} · SHA-256 {prefix}…* and the restrictions. Only the reviewed Mutopia
Canon in D edition prefills commercial, redistribution and modification
answers. Everything else stays `unknown`, as before.

## Backend

There is none. Every provider is called directly from the app over HTTPS:

- No API key or secret is needed.
- Every endpoint used allows direct client access.
- Downloads come from the provider's own file URL.
- No source needs CORS, because native fetch has none.
- No source needs a proxy to be permitted.

A Supabase Edge Function was considered and not added. It would only relay
the same public requests and add another network party, an allowlist and SSRF
surface. A future source that needs a server-held key or server-side
filtering should get its own function: an exact host allowlist, re-validated
redirects, private-address and DNS-rebinding checks, a byte limit and no
caching of third-party files.

## Privacy

Providers receive the submitted search terms (or a derived title), public
record IDs and ordinary connection metadata (IP address, User-Agent). Animezen
and GitHub index requests don't include the search text. No Library contents,
practice data, identifiers or credentials are sent. Recent searches are the
existing six-entry SQLite list (`studio.updateSearches`, migration 4), outside
backups and cloud sync. **Clear history** clears it and Recently Discovered.
Downloaded originals and favourites stay in app-private storage, outside
backups, and **Erase local data** removes them.

## Integration points

- `app/(tabs)/discover.tsx` → `<ImportCenter discover />` → `MidiDiscovery`.
  Its props are unchanged: `onReady`, `choose`, `picking`, `pickerError`,
  `children`.
- `DiscoverLayout.tsx` keeps the page, the search field placeholder
  (*Search songs, anime, movies, artists...*), `Suggestions` and
  `CatalogueMatches`. `SearchResults` and `ResultCard` mount inside
  `MidiDiscovery`.
- `createDeviceEngine()`, `favourites` and `eraseDiscovery()` in `device.ts`
  are the only Expo bindings. `MidiDiscovery` registers its engine with
  `engine.attach()` while mounted, and `studio.clear()` calls
  `eraseDiscovery()`. Tests and `tools/content/search-midi.ts` use the same
  engine with another fetcher.

## Tests

- `src/discovery/engine.test.ts` covers, with a network double
  (`tests/fake-fetch.ts`):
  - query plans and address safety;
  - redirects, cooldowns, a backwards clock, size limits and interruption;
  - all 11 providers' parsing, rights and paging, including local-match indexes
    and pinned individual-file downloads;
  - Archive's rights states, cursor copies, cached pages and cancellation;
  - Archive's unrelated-answer fallback and storage routes;
  - Commons busy/unknown errors and per-page shape checks;
  - pinned GitHub;
  - ranking;
  - the orchestrator's failures, timeouts, joins, pages, cache and
    cancellation.
- `src/discovery/downloads.test.ts` covers:
  - refusals: HTML, wrong type, not MIDI, truncated, no notes, empty, too
    large;
  - checksums and a truncation retry;
  - double taps, identical files and unsupported results;
  - retry, timeout, cancel and rate limits;
  - the concurrency queue;
  - the cache across restarts and the sweep;
  - erasing local data: running downloads, cached copies, records and
    favourites;
  - file names and favourites.
- `src/import/midi-lesson.ui.test.tsx` mounts the real router and runs:
  - search across all 11 providers, with one provider failing;
  - download, facts and preview;
  - import → review → Save → piece page;
  - Library, Learn and Play;
  - a duplicate refusal;
  - erasing local data before the next test, which removes the favourite
    and Discover files;
  - cancellation of every request, then the native picker.
