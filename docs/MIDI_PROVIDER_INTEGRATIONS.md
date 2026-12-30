# MIDI provider integrations

The first eight adapters run independently after an explicit submission. No
authenticated endpoint or search key is required. A metadata result is never
an instruction to follow links. The evidence below is a snapshot, not a
promise that a third party will keep a route, quota or licence unchanged.

## Live indexes

| Provider | Public interface and search scope | How a result is interpreted |
|---|---|---|
| Mutopia | [Publisher search](https://www.mutopiaproject.org/cgibin/make-table.cgi?searchingfor=Canon%20in%20D&startat=0), `searchingfor` and `startat=0`, then `10` only if Next is offered. [Robots](https://www.mutopiaproject.org/robots.txt) and [publisher terms](https://www.mutopiaproject.org/legal.html) checked. | Bounded `result-table` cells and links identify edition, composer, instrument, source, licence, PDF, MIDI or a MIDI ZIP. Only a supported licence and standalone publisher `/ftp/` MIDI can enter the check flow. No automated ZIP extraction. |
| Wikimedia Commons | [MediaWiki search](https://www.mediawiki.org/wiki/API:Search) with generator `search`, namespace 6, `filemime:audio/midi`, ten results, [imageinfo](https://www.mediawiki.org/wiki/API:Imageinfo) URL, MIME, size, SHA-1 and selected extended metadata. [Etiquette](https://www.mediawiki.org/wiki/API:Etiquette). | Match MIDI MIME, canonical upload URL, plausible size and supported licence for a check. An uploader's licence label remains unverified. Other files require a visit. API errors such as `cirrussearch-too-busy-error` initiate a cooldown. |
| Internet Archive | [Advanced Search](https://archive.org/advancedsearch.php), JSON, title terms and `format:"MIDI"`; first 20 items. [Partial metadata reads](https://archive.org/developers/md-read.html) at `/metadata/{identifier}/files` for up to three relevant items, serially, up to 20 matching entries each. | Directory names, byte sizes and declared SHA-1 distinguish files without retrieving any of them. Remaining items are listings only. A failed directory lookup leaves the item link and a warning, not a verified file. Private entries are restricted. The item licence is not a chain of title. Browser only; no mirror or redirect chasing. |
| Kenzie Smith Piano | Public [WordPress.com REST endpoint](https://public-api.wordpress.com/rest/v1.1/sites/kenziesmithpiano.com/posts/slug:free-anime-sheet-music?fields=content) for the [arranger's index](https://kenziesmithpiano.com/free-anime-sheet-music/). | Search locally within headings (`h2` series, `h5` work). A decoded MIDI-labelled link, including `MIDI&nbsp;`, establishes a listing, not downloadable bytes. Drive viewers are not direct links. |
| AnimeMidi | Public [WordPress.com REST endpoint](https://public-api.wordpress.com/rest/v1.1/sites/animemidi.wordpress.com/posts/slug:sheet-music-midi-files?fields=content) for the [file index](https://animemidi.wordpress.com/sheet-music-midi-files/). | Table continuation rows inherit the current series. The singer column does not establish a composer. File folders do not prove which formats are available. No Drive automation. See [site FAQ](https://animemidi.wordpress.com/over/). |
| PianoSheets | [Recursive Git tree](https://api.github.com/repos/jkleinne/PianoSheets/git/trees/master?recursive=1) for [jkleinne/PianoSheets](https://github.com/jkleinne/PianoSheets); reject truncated trees. | Search file paths locally, compare Git blob identities, open GitHub pages only. The inspected index had 1,576 PDFs and no standalone MIDI. A PDF match is not a MIDI hit. |
| GitHub repositories | [REST repository search](https://docs.github.com/en/rest/search/search#search-repositories), quoted title plus `midi` in names, descriptions or README, eight candidates. | Visible name/description must still match. Not restricted to named repos. Lead only; no inference from a software licence. [Code search](https://docs.github.com/en/rest/search/search#search-code) requires authentication and is an optional browser shortcut. |
| Wiby | [Open web JSON search](https://wiby.me/json/) for the submitted phrase plus `midi`, first 12 candidates. [Application use](https://wiby.me/about/). | Titles and snippets are plain text. Keep relevant HTTPS page leads, without downloading pages or treating `.mid` strings as file proof. HTTP-only links are omitted. The results section links back to [Wiby](https://wiby.me/) as required. |

**Access budget.** KeyFlow identifies itself, spaces calls to each endpoint by
at least 1.2 seconds within a search client and uses 6.5 seconds for GitHub
repository searches (unauthenticated search: 10/minute; ordinary GitHub REST:
[60/hour per IP](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)).
It defers a source instead of queuing long waits, caches parsed results for
five minutes, and does not automatically retry. HTTP 403, 429 or 503 pauses
the site for at least a minute; a longer `Retry-After` takes precedence.
Other numeric quotas were not established; these are app limits, not an
entitlement to service. The public WordPress indexes are refreshed, not
persisted; see [Automattic's API use and privacy guidelines](https://developer.wordpress.com/docs/api/guidelines-for-responsible-use-of-automattics-apis/).

## Browser adapters, not result providers

These destinations are generated locally and opened only by a tap. None adds
to a hit count or runs a background request. The app has no automation budget
for any of them. An account, points, region, wait or price is decided by the site.

| Source | Browser route and evidence | Decision |
|---|---|---|
| MidiShow | [English site](https://www.midishow.com/en) and [download points tour](https://www.midishow.com/en/help/tour). Automated site access returned 403. | Use the site's own search. No guessed API, account handling, points or download automation. |
| Ichigo's Sheet Music | [Search](https://ichigos.com/search) uses a form posting to `/sheets`, not a presumed query-string API. [FAQ](https://ichigos.com/faq) and [legal](https://ichigos.com/legal). | MIDI and sheets may be listed. No hotlinking, copied HTML, token replay or automatic downloads. |
| FreeMIDI | [Search form](https://freemidi.org/search?q=canon) and [about](https://freemidi.org/about). | Native search via `/search?q=`. No documented permission established for automated retrieval or blanket licensing of arrangements. |
| MuseScore | [Sheet search](https://musescore.com/sheetmusic?text=canon), [terms](https://musescore.com/legal/terms), [robots](https://musescore.com/robots.txt). | Possible MIDI, MusicXML or PDF depends on the score and entitlement. No score scraping, paywall workaround or inference of download rights. |
| IMSLP | [Special:Search](https://imslp.org/wiki/Special:Search?search=canon). Its [API](https://imslp.org/wiki/IMSLP:API) lists works and people, requires disclaimer acceptance and is not a per-file MIDI search. | Browser only. Do not accept disclaimers on the learner's behalf; availability and rights vary by edition and country. |

**Fallback research.** Archive advertises RSS and JSON for its own holdings;
JSON exposes the required fields. General search-engine RSS access was not
assumed to authorize reuse. Wiby provides a documented free open-web API;
Google's quoted search is only a user-opened browser URL. No Google scraping,
Google credentials, CAPTCHA solving or headless access. There is no automated
access to pages returned by search engines.

To add a source, document the permission first. Implement a separate
`MidiSearchProvider` in `src/discovery/providers.ts`, allow only its necessary
metadata route in `network.ts`, and add a response-shape test. A new
download origin needs an independent decision and `canCheck` policy; adding
an index alone must never grant download authority.
