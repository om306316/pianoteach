# MIDI provider integration

Which sources KeyFlow searches, how each was verified, what it may download
in-app, and what was investigated but not integrated. Everything was checked
live from this host on 2026-12-28 with spaced requests and KeyFlow's own
User-Agent. Third-party routes, catalogues and terms can change; this is a
snapshot, not a promise. Engine design: [search architecture](MIDI_SEARCH_ARCHITECTURE.md).
Per-query results: [download test results](MIDI_DOWNLOAD_TEST_RESULTS.md).

## Summary

| Provider | Status | Search | File retrieval | Rights basis for in-app download |
|---|---|---|---|---|
| [MIDIsss](https://midisss.com/api_explain.php) | **Implemented** | Documented API `api.php?action=search&q=` | Documented API `api.php?action=get_midi&id=` | [Terms](https://midisss.com/terms.php): user uploads for personal and educational use |
| [Pianovera](https://pianovera.com/en/midi/) | **Implemented** (permitted web integration) | Static public index, cached 12 h, matched locally | The selected piece's page → its JSON-LD `contentUrl` `.mid` | [Legal](https://pianovera.com/en/legal.html) and FAQ: each file's licence (CC0, PD or CC) is on its page; read at download |
| [Internet Archive](https://archive.org/developers/) | **Implemented** | Scrape API, with Advanced Search as a one-request fallback | `/metadata/{id}` then `/download/{id}/{file}` → item's storage node | Item `licenseurl` when stated; Archive documents automated and individual-file retrieval; unstated rights remain *unknown* |
| [MIDI Collection](https://midicollection.com/) | **Implemented** (permitted web integration) | The `robots.txt`-advertised `/sitemap.xml` song lists, matched locally in memory | One `/song/{id}/{slug}` page → its `/midi/…/*.mid` link | The song page invites downloading the free file "for practice. No account needed"; no licence stated |
| [Animezen](https://animezen.net/midis) | **Implemented** (permitted web integration) | Index and collection pages' JSON-LD | Track `.mid` URL | Each collection page invites visitors to "download it for your own synth"; no licence stated |
| [MAESTRO v3.0.0](https://magenta.tensorflow.org/datasets/maestro) | **Implemented** (pinned dataset copy) | Dataset index JSON at a pinned Hugging Face commit, cached 24 h | `huggingface.co/…/raw/{commit}/{year}/{file}.midi` | Dataset licence CC BY-NC-SA 4.0 (Google Magenta) |
| [Lakh MIDI, clean](https://colinraffel.com/projects/lmd/) | **Implemented** (pinned GitHub mirror) | Git tree of `imsparsh/Lakh-MIDI-Dataset-Clean` at a pinned commit, compact index cached 24 h | `raw.githubusercontent.com` at that commit, Git blob checked | Dataset CC BY 4.0 (Colin Raffel); individual song rights unknown |
| [Mutopia Project](https://www.mutopiaproject.org/) | **Implemented** | Publisher search table `make-table.cgi` | Standalone `/ftp/…/*.mid` | Publisher licence per edition: Public Domain, CC BY, CC BY-SA |
| [Wikimedia Commons](https://commons.wikimedia.org/) | **Implemented** | MediaWiki API, generator `search`, `filemime:audio/midi` | `upload.wikimedia.org` file URL | File's licence label: CC0, CC BY, CC BY-SA |
| GitHub, pinned | **Implemented** (one reviewed repository) | Git tree API at a pinned commit | `raw.githubusercontent.com` at that commit | Repository's own licence for the files: CC0 dedication |
| [FreeMIDI](https://freemidi.org/) | **Search only** | Public search page `/search?q=` | None: the file button needs a browser session | Results are kept apart as source pages |
| MidiShow, Synthz, Pianotify | **Browser only** | None | None | Listed under **Search elsewhere** with the reason |
| BitMidi, Online Sequencer, HamieNET, MIDIWorld, MIDIsite, Kenzie, OpenScore Lieder, unlicensed GitHub repositories | **Investigated, not integrated** | — | — | See below |

No in-app provider needs an account, an API key or a server. KeyFlow never
logs in, solves CAPTCHAs, forges referrers, replays cookies, scrapes disallowed
paths or works around paywalls, points or rate limits. Robots rules were read for
each site and are respected, but an allowed path is not treated as
permission: in-app retrieval needs the separate basis in the table (a licence,
documented automated download, or the site's own invitation to download its
files). Retrieval is not a licence to use or redistribute a composition. Where
no licence is stated, the file is labelled *rights unknown; check before use or
sharing*, and that label goes into its Library provenance.

**What "download in-app" means.** The file is fetched once and kept on this
device with its source, licence and credit. This does not grant the learner
permission to use or redistribute the file. KeyFlow has no sharing or
publishing path for imported files. Every card's **Source &
usage** shows the obligations, for example *Credit the creator when sharing*,
*No commercial use* or *Do not share or publish it*.

## Implemented providers

### MIDIsss

- **Verified:** `api_explain.php` documents `search` and `get_midi`. Search
  returns `[{id, name, notes, average_rating}]`; nothing matching gives
  `" []"` (leading space). `get_midi&id=138` returned HTTP 200 `audio/midi`,
  `Content-Disposition: filename="Electricity.mid"`, 5,863 bytes starting
  `MThd`. `robots.txt` contains only a content-signal preamble, no
  `Disallow`. CORS is limited to `conductormode.com`, which doesn't affect
  native requests.
- **Terms:** files are user uploads "for personal and educational use only".
  Commercial use is prohibited unless the original creator permits it.
  MIDIsss does not verify uploaders' rights. These three lines are shown on
  every card and saved with an import.
- **Behaviour:** at most two searches per query (the phrase, then the best
  variant), up to 60 rows each, 1.5 s apart. The file name comes from
  `Content-Disposition`. Ratings and notes are shown. Results are downloadable.
- **Catalogue:** small and mostly musical-theatre accompaniment. All ten
  required queries returned `[]`; *harry*, *potter*, *canon* and *mozart*
  do too. The control *Electricity* (id 138, "Piano") was found, downloaded,
  imported and played.

### Internet Archive

- **Verified:**
  - [Scrape API](https://archive.org/developers/) `services/search/v1/scrape`
    (`count=100`, `cursor`) and [Advanced Search](https://archive.org/advancedsearch.php)
    (`output=json`).
  - `metadata/{id}`: `dir`, `workable_servers`, `alternate_locations`,
    `files[name, format, size, md5, sha1, private]` and rights fields.
  - `download/{id}/{file}` returns 302 to a storage node. Chordzy's Für Elise
    went to `dn711601.ca.archive.org/0/items/{id}/…`. That is the item's
    alternate location, with its own directory, not the item's `dir`
    (`/20/items/{id}` on `ia801602.us.archive.org`). The target returned
    `audio/midi` with the listed size and SHA-1.
  - `robots.txt` disallows only `/control/` and `/report/`.
- **Rights:**
  - **Restricted, never downloaded:** dark, login-only, lending, print-disabled,
    access-restricted or private files.
  - **Denied, never downloaded:** rights text that withholds permission or
    contradicts the licence link (for example *All rights reserved*).
  - **Unknown, retrievable on request:** no recognised licence URL, even if the
    uploader typed a rights phrase. The Internet Archive documents
    automated access ([bots](https://archive.org/developers/bots.html)) and
    individual file downloads ([how to download files](https://help.archive.org/help/how-to-download-files/)),
    so a learner-selected file may be fetched. This does not establish a right
    to use it: its rights stay *unknown*, and any uploader statement is shown
    as the uploader's, not as a licence.
  - **Licensed, downloadable:** a recognised Creative Commons, CC0 or Public
    Domain Mark URL.
  - Every case keeps the creator, licence and item link as credit, whether or
    not the file downloads.
  - Before a download the item is read again. The decision, size and SHA-1 must
    still match. The redirect must go to one of that item's reported
    `(server, dir)` routes with the exact file path and no query string.
- **NC and ND licences** permit verbatim, non-commercial use. KeyFlow allows
  that file for private practice and shows *No commercial use* / *Do not
  share modified versions*. (Commons doesn't accept NC/ND uploads; there, such
  a label is treated as a mislabelled file and stays on its page.)
- **Search:**
  - Each query becomes `(…variants…) AND format:(MIDI)`.
  - Four items are opened per page; each shows up to 12 MIDI files, preferring
    file names that match the query.
  - A failed item read shows a warning and a link card. An oversized item
    becomes a link card.
  - The cursor is copied, never mutated.
- **Observed defect and mitigation (2026-12-28):**
  - The scrape service repeatedly answered with unrelated items. The same 14
    "canon" items came back for *Naruto* and *Für Elise*, then the single
    item `hip-hop_arc010` for `("fur elise" OR "für elise") AND format:(MIDI)`.
  - Seconds later, Advanced Search answered that query correctly with 3
    items: Chordzy's, `for-elise-by-beethoven-2` and a Roland demo disk.
  - KeyFlow now opens only items whose identifier, title, creator or subject
    contains a searched word.
  - If a first page has none, it asks Advanced Search once (`rows=100`), with
    the same check.
  - If both are unrelated, the card shows *Internet Archive answered with
    items unrelated to this search, so they were skipped. Try again shortly.*
    No unrelated item is opened.
- **Limits:** 1 s spacing, 1 MiB per search page, 2 MiB per item record.

### Animezen

- **Verified:**
  - `robots.txt` allows `/`. It disallows `/api/`, `/_next/`, `/static/`,
    `/*?*` and `/*/midis`, which leaves `/midis` itself allowed.
  - `/midis` embeds JSON-LD `CollectionPage.hasPart` with 178 collections and
    1,105 tracks; visible aliases come from `midiItemAlias`.
  - Each collection page embeds `MusicAlbum.track[{name, url}]` and states:
    "Preview any track in the browser or download it for your own synth."
  - A track URL returned 200 `audio/midi` starting `MThd`.
  - The About page describes a fan archive built on Jessi's Anime-Archive
    (1998–2007), with no licence.
- **Use:** KeyFlow uses only the index, collection pages and track files. No
  API, query strings or scripts. In-app download is offered only while the
  invitation is present on the collection page. It is labelled
  `permitted_web_integration`, with *No licence is stated for this fan-archive
  file. Do not share or publish it.*
- **Behaviour:** the index and pages are cached for 12 h. At most two
  matching collections are opened per search, 1.5 s apart. No search text is
  sent.

### Mutopia Project

- **Verified:** `cgibin/make-table.cgi?searchingfor=…&startat=` returns a
  results table. Each edition has ten cells, with the licence in the tenth,
  plus `piece-info.cgi?id=` and `/ftp/…` file links. The [legal page](https://www.mutopiaproject.org/legal.html)
  and robots were reviewed for the first version. This version uses the same
  routes. Edition 1700 returned 1,370 bytes with the SHA-256 in the
  [licensing register](CONTENT_LICENSING_REGISTER.md).
- **Rights:** only standalone `/ftp/…/*.mid` files with Public Domain, CC BY
  or CC BY-SA statements download. ZIPs and other licences don't.
  [Canon in D edition 1700](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1700)
  matched by page, URL, licence and SHA-256 is the only file whose
  commercial, redistribution and modification answers are prefilled.
- **Behaviour:** Mutopia requires every word across its fields. KeyFlow tries
  a composer-focused query first (*pachelbel canon*, *beethoven fur elise*),
  then the plain title. It pages with `startat`, 1.2 s apart.

### Wikimedia Commons

- **Verified:** the [MediaWiki API](https://www.mediawiki.org/wiki/API:Search)
  with `generator=search`, `gsrnamespace=6` and `filemime:audio/midi`, plus
  `prop=imageinfo` for URL, MIME, size, SHA-1 and selected `extmetadata`.
  `maxlag=5` is sent as [API etiquette](https://www.mediawiki.org/wiki/API:Etiquette)
  asks.
- **Rights:** download only if the MIME is MIDI, the URL is a canonical
  `upload.wikimedia.org/wikipedia/commons/…` MIDI and the label is CC0,
  CC BY or CC BY-SA. A generic public-domain label, unknown label or NC/ND
  label opens the file page. Labels are uploader statements, and the card says
  so. SHA-1 is checked after download.
- **Observed:**
  - Commons often answered `cirrussearch-too-busy-error`. KeyFlow pauses the
    host for 60 s and shows *Search is busy right now* or *Paused for Ns*.
  - In two control runs the *Chopin Waltz* search failed with an invalid
    response. The second time it was the top-level shape check: *Wikimedia
    Commons changed its response format*. A later probe captured the cause:
    `{"continue":{"iistart":"2019-10-19T02:19:24Z","continue":"||"},"query":{…}}`.
    That is an image-info continuation with no `gsroffset` and no
    `batchcomplete`, which the schema had required. Such replies are now
    accepted; the probe's one file, *Chopin Minute Waltz opening.mid*, is
    listed.
  - Each file entry is checked separately, so a hidden or deleted file is
    skipped rather than failing the search.

### GitHub, pinned repository

- **Verified:** [craftonautJP/imperfect-piano-performances](https://github.com/craftonautJP/imperfect-piano-performances)
  at commit `39477ee7dd2fe256c0c5547ff95f8083717b52ee`. The README dedicates
  the included piano performances to the public domain (CC0 1.0); the
  LICENSE file is the Unlicense. The recursive tree is untruncated and lists
  three `.MID` files (8,840, 8,654 and 2,082 bytes) in Chopin title folders.
  Unauthenticated REST is limited to 60 requests/hour per IP.
- **Use:** only that repository at that commit. Raw URLs must contain the
  pinned SHA. The tree is cached for 24 h. Git blob SHA-1 is verified after
  download. Results are labelled *Practice take · recorded piano
  performance*. Repository search, code search and software licences are not
  used as evidence.

### FreeMIDI (search only)

`robots.txt` allows `/`, and `/search?q=` is a public page. Its `getter-{id}`
button only works inside a browser session: without one it answers 302 with
a new `PHPSESSID` cookie. No documented permission for automated retrieval was
found. KeyFlow parses search results only. They are `external_page_only` and
appear under the collapsed **Source pages** group, never counted as MIDI files.
Requests are 2 s apart.

### Pianovera

- **Verified:** `/en/midi/` is a static index of 75 pieces (about 107 KB): one
  `<article class="card midi-card">` per piece with title, composer, level,
  note count, an optional licence chip and a direct `/assets/partitions/{slug}/{slug}.mid`
  (two use `/midi/files/{name}.mid`). Each `/en/midi/{slug}/` page carries
  JSON-LD `MusicComposition.associatedMedia {contentUrl, encodingFormat:
  audio/midi, license}`. Für Elise and Clair de Lune state CC0 and answered
  HEAD 200 `audio/midi` (20,353 and 29,839 bytes). `robots.txt` allows `/`
  except `/dl/` and `/go/`. [Legal](https://pianovera.com/en/legal.html): files
  are Mutopia engravings or the site's own scores, licence per page.
- **Use:** the index is cached 12 h and matched by title and composer; the
  site's own keywords (French titles) only when nothing matches by name. A
  download reads that one page, takes its `contentUrl` (exact path shape) and
  its licence, which replace the listing's summary on the card and in the
  Library. Listing durations disagree with the files (Für Elise: 2:10 on the
  index, 3:31 on its page), so only the parsed duration is shown. 1.5 s spacing.

### MIDI Collection

- **Verified:** `robots.txt` disallows `/*?q=`, `/play-remote` and `/cleanup`
  and advertises `/sitemap.xml`. That index lists `sitemap-songs-1…7.xml`,
  each about 222 KB gzip, 1.88 MB XML and 25,000 `/song/{id}/{slug}` URLs,
  sent with `Cache-Control: no-store`. `/song/48474/fur-elise` links one
  `<a href="/midi/MIDI/fur-elise.mid" download>` and says "Download the free
  MIDI file … slow it down for practice. No account needed"; the file is
  9,267 bytes `audio/sp-midi`. `/song/45207/harry-potter` also exists.
- **Use:** each song list is compacted in batches and matched locally as
  it arrives. Completed lists stay in memory for an hour (never written to
  the device). The search publishes progress and matches after each list:
  every searched word must be a slug word, or the joined phrase must appear in
  a run-together slug (`riverflowsinyou`). A shard that fails leaves the
  others usable with a warning. A download reads only that song's page for
  its `/midi/…` link. Titles come from slugs, so confidence is low; licence
  unknown. The site search is never requested. 1.5 s spacing; the current
  index needs up to 8 cold requests, stopping early at 40 candidates.

### MAESTRO v3.0.0

- **Verified:** `huggingface.co/datasets/ddPn08/maestro-v3.0.0/raw/67e586b1dcf5925c94a6729fcd5eb7f23d504fac/maestro-v3.0.0.json`
  (369,237 bytes) holds 1,276 performances as columns `canonical_composer`,
  `canonical_title`, `year`, `midi_filename`, `duration`. The same pinned
  `raw/` prefix plus `midi_filename` answered 200 `audio/midi` with no
  redirect, for example 37,375 bytes for a 2008 La Campanella, with
  `X-Repo-Commit` equal to the pin. Licence CC BY-NC-SA 4.0 from
  [Magenta](https://magenta.tensorflow.org/datasets/maestro).
- **Use:** index cached 24 h, matched on title and composer words, at most 40
  rows. Cards say *Recorded piano performance* and *Piano-e-Competition
  {year}*. Only the pinned commit and `{year}/{file}.midi` paths are allowed.

### Lakh MIDI, clean subset

- **Verified:** `imsparsh/Lakh-MIDI-Dataset-Clean` at
  `10c79f6fa87a56e8a3ebe7e6ac2d97caf307b138`. The recursive tree is 4,932,759
  bytes, untruncated, 19,433 entries with 17,232 `Artist/Title.mid` files (the
  largest 415,121 bytes). `Ludwig_van_Beethoven/Fur_Elise.2.mid` at the
  pinned raw URL returned `audio/midi`, 10,785 bytes, matching Git blob
  `f4cde33e…`. The dataset is CC BY 4.0 (Colin Raffel); no rights are stated
  for individual songs, and the mirror's software licence is not one.
- **Use:** the tree is fetched once (its own 6 MiB bound) and reduced to a
  compact artist/title index cached 24 h. Results show the artist and the
  dataset credit; individual file rights are unknown, so use only with
  permission. Downloads must be
  the pinned commit and match the Git blob and size. It shares GitHub's
  host spacing and 60 requests/hour unauthenticated limit with the GitHub
  provider.

## Additional provider evaluation

These are sources found beyond the original priority list, plus the user-added
Pianotify candidate. Search access, binary availability, authentication,
published throttling and rights are evaluated separately; a public page or
robots allowance alone does not establish permission to retrieve or use a
file. "Unknown" means it was not verified, not that the provider has no
restriction.

| Provider | Search mechanism | Direct MIDI retrieval | Authentication | Rate limits | Licence metadata | Integration status | Reason |
|---|---|---|---|---|---|---|---|
| Pianovera | Static `/en/midi/` index; local title/composer match | Selected detail page supplies exact `.mid` URL | None observed | No published numeric limit; 1.5 s app spacing | Per-edition page states CC0, PD or another CC licence | Implemented | Rights are read from the selected score page; only that linked file is fetched |
| Pianotify | Public browse page; automated search not used | No permitted automated file route | Public browsing; automated access prohibited | No automated requests | No verified per-file grant | Browser link only | Terms prohibit scraping/bulk downloads; robots disallows `/search`, `/api` and `/download/` |
| MAESTRO v3.0.0 | Pinned public dataset JSON, matched locally | Pinned raw URL for selected performance | None observed | No published numeric limit; 1.5 s app spacing and 24 h index cache | Dataset CC BY-NC-SA 4.0 | Implemented | Reproducible index and individual file; the dataset licence is retained |
| GitHub CC0 performance repository | Git tree API at a pinned commit | Pinned raw file; Git blob verified | None; unauthenticated API | 60 requests/hour per IP | Repository README dedicates these performances to CC0 1.0 | Implemented for this repository only | Rights and file contents were reviewed; not generalized to other repositories |
| Mutopia Project | Publisher `make-table.cgi` search | Standalone `.mid` edition file | None observed | No published numeric limit; 1.2 s app spacing | Per-edition Public Domain, CC BY or CC BY-SA | Implemented | Only MIDI editions with a supported licence are downloadable |
| Wikimedia Commons | Documented MediaWiki search API | Canonical `upload.wikimedia.org` MIDI URL | None observed | API `maxlag=5`; 1.2 s app spacing and 60 s busy-host cooldown | Per-file metadata; only CC0, CC BY or CC BY-SA are enabled | Implemented | File MIME, URL, checksum and licence label are checked before download |
| Lakh MIDI Clean mirror | Pinned Git recursive tree, matched locally | Pinned raw file; size and Git blob verified | None; unauthenticated GitHub API | 60 requests/hour per IP, shared with GitHub source | Dataset CC BY 4.0; individual song rights unknown | Implemented | Bounded pinned index; unknown individual rights remain visible |
| MIDI Collection | Public sitemap shards, matched locally; its search endpoint is not used | Selected song page links the `.mid` file | None; song page says no account needed | No published numeric limit; 1.5 s app spacing; up to eight initial sitemap requests | No licence stated; page invites download "for practice" | Implemented as permitted web integration | Only selected linked files are resolved; title/rights uncertainty stays visible |
| MIDIsite | Public `POST /` search page | No MIDI binary found; one query returned remote pages only | None observed | No published numeric limit; no automated integration | No verified licence metadata | Investigated, not integrated | Searches did not produce a usable file endpoint |
| BitMidi | Public catalogue pages | File path is under `/uploads/` | None observed | Not established | No verified licence metadata | Not integrated | `robots.txt` disallows the directory containing files |
| Online Sequencer | Public site probe | No permitted endpoint verified | Unknown | Not established; site returned a bot challenge | No verified file-level licence | Not integrated | Do not bypass the access challenge |
| HamieNET | Public site and robots probe | No permitted endpoint verified | Unknown | Not established; `robots.txt` disallows `/api/` | No verified file-level licence | Not integrated | Search API route is disallowed |
| MIDIWorld | Public search pages | No usable MIDI result verified for the test titles | None observed | No published numeric limit found | No verified file-level licence | Not integrated | Search found no useful multi-word or Potter matches; FAQ describes a narrower catalogue |
| Kenzie Smith Piano | Public listing pages | Listings link to Google Drive; no documented anonymous file API | Drive access depends on link permissions; not verified | Not established | No explicit per-file licence observed | Not integrated | A free listing is not a licence or a verified direct-download flow |
| OpenScore Lieder | Public collection index | No MIDI; 1,462 MusicXML files observed | None observed | Not established | Not verified per file here | Not integrated as a MIDI source | The collection is MusicXML, not a MIDI provider; use the existing MusicXML importer |
| Unlicensed GitHub repositories (`AnhPhuN/mira-piano-midi`, `Schepherd/PianoMidi`, `jaxs19s/jaxs-midi`) | Public repository trees | Individual raw MIDI files exist | None; public raw URLs | GitHub unauthenticated limit: 60 requests/hour per IP | No licence or download permission found | Not integrated | Availability and repository software licences do not establish rights for the included songs |
| MidiShow | Public site probe | Downloads use site accounts and points | Site account required for downloads | Not established | Not verified per file | Browser link only | `/` and `robots.txt` returned a Cloudflare challenge; KeyFlow will not bypass it |
| Synthz | Public download route probe | Route redirects without same-site `Referer` | No account observed | Not established | Not verified per file | Browser link only | KeyFlow will not forge a referrer to satisfy the route |
| FreeMIDI | Public `/search?q=` page | Download button needs a browser session; no documented automated route | Search is public; file route sets a `PHPSESSID` | No published numeric limit; 2 s app spacing for search | No verified file-level licence | Search only | Source pages stay separate and are not counted as downloadable MIDI |

Other first-generation links (AnimeMidi, PianoSheets, GitHub repository
search, Wiby, Ichigo's, MuseScore and IMSLP) were also checked: observed
listings were Drive/WordPress pages, PDFs, general web leads or browser
shortcuts rather than a permitted direct MIDI integration. The current UI
keeps permitted in-app files primary and source-page links secondary.

The first-generation Discover also listed Kenzie Smith Piano and AnimeMidi
(Drive or WordPress listings, no direct files), PianoSheets (PDFs only),
GitHub repository search, Wiby (open-web leads) and browser shortcuts for
Ichigo's, MuseScore and IMSLP. None returned downloadable files, so they were
removed from the result list.

## Adding a provider

1. Record the permission: documented API, terms or the site's own download
   invitation, and robots. Robots alone is not permission.
2. Add `src/discovery/providers/{id}.ts` implementing `MidiSearchProvider`.
   Declare only the hosts and exact URL shapes it needs and a spacing.
   Return `downloadable: true` only with a rights basis. Implement
   `getDownloadInfo`, with redirect routes only if the source reports them.
3. Register it in `providers/index.ts`. Add response-shape, rights and paging
   tests to `engine.test.ts` or `sources.test.ts` with synthetic data.
4. Run `tools/content/search-midi.ts --live --query "…"` modestly and record
   what was observed in [test results](MIDI_DOWNLOAD_TEST_RESULTS.md).
