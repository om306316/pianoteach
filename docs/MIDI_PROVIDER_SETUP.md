# MIDI provider setup

There is nothing to configure. MIDI search and download need no account, API
key, environment variable, server or Supabase function. A fresh checkout and
`npm install` are enough. This page records why, and what would change if a
future source needed configuration. Related:
[architecture](MIDI_SEARCH_ARCHITECTURE.md),
[providers](MIDI_PROVIDER_INTEGRATION.md) and
[test results](MIDI_DOWNLOAD_TEST_RESULTS.md).

## Configuration

| Setting | Value | Where |
|---|---|---|
| Environment variables | None | — |
| API keys or secrets | None | No provider requires one. Don't add keys to the app; anything in the bundle is public. |
| Backend | None | Providers are called directly over HTTPS from the device. |
| Enabled providers | MIDIsss, Pianovera, Internet Archive, MIDI Collection, Animezen, MAESTRO, Lakh MIDI, Mutopia, Wikimedia Commons, GitHub (pinned), FreeMIDI (search only) | `src/discovery/providers/index.ts` → `providers` |
| Browser-only links | MidiShow, Synthz, Pianotify | same file → `browserOnly` |
| User-Agent | `KeyFlow/0.1 (+https://github.com/om306316/pianoteach)` | `src/discovery/http.ts` → `USER_AGENT` |
| Search deadline per provider | 20 s; completed MIDI Collection lists renew that source's idle budget, up to 60 s total | `createOrchestrator({ timeoutMs })` |
| Search page cache | 10 min, in memory | `createOrchestrator({ cacheMs })` |
| Download timeout, retries, concurrency | 45 s, 1 retry after 1.5 s, 2 at once | `createDownloads({ timeoutMs, retries, retryDelayMs, concurrency })` |
| Downloaded-file cache | 12 files, 7 days, `cache/discovery/` | `createDownloads({ keep, ttlMs })`, `device.ts` |
| MIDI size limit | 8 MiB, shared with the file picker | `MAX_BYTES` in `src/music/common.ts` |

Each provider's hosts, URL shapes and request spacing are in its own
module in `src/discovery/providers/`:

| Provider | Hosts | Spacing |
|---|---|---|
| MIDIsss | `midisss.com` | 1.5 s |
| Pianovera | `pianovera.com` | 1.5 s |
| Internet Archive | `archive.org`, plus storage nodes only as exact redirect routes for one file | 1.0 s |
| MIDI Collection | `midicollection.com` | 1.5 s |
| Animezen | `animezen.net` (index and pages cached 12 h) | 1.5 s |
| MAESTRO | `huggingface.co` (pinned index and individual MIDI files) | 1.5 s |
| Lakh MIDI | `api.github.com`, `raw.githubusercontent.com` (one repository, one commit; tree cached 24 h) | 2.0 s |
| Mutopia | `www.mutopiaproject.org` | 1.2 s |
| Wikimedia Commons | `commons.wikimedia.org`, `upload.wikimedia.org` | 1.2 s |
| GitHub | `api.github.com`, `raw.githubusercontent.com` (one repository, one commit; tree cached 24 h) | 2.0 s |
| FreeMIDI | `freemidi.org` | 2.0 s |

HTTP 403, 429 and 503 pause a host for at least 60 s, or longer if
`Retry-After` asks. Commons `maxlag` and too-busy errors pause it for 60 s.

## Provider-specific notes

- **MIDIsss:** public documented API; no key. Rate limits aren't published,
  so KeyFlow sends at most two searches per query, 1.5 s apart.
- **Pianovera:** static public index cached for 12 h; the selected piece's
  page is read for its actual file URL and licence. No account or API key.
- **Internet Archive:** public read APIs; no key or S3 credentials. Only
  documented item metadata and individual-file download endpoints are used.
  Download eligibility does not change item rights; an unstated licence stays
  unknown.
- **MIDI Collection:** only its robots-advertised sitemap shards and the
  selected song's own page are used. The disallowed `?q=` search and
  `/play-remote` are never requested. Sitemap responses are kept in memory;
  the site marks them `no-store`.
- **MAESTRO:** the index and individual files use a pinned public Hugging Face
  revision. Its dataset is CC BY-NC-SA 4.0; no API key is needed.
- **Lakh MIDI:** one pinned Git tree request is cached for 24 h, then only an
  individually selected raw file is fetched and checked against its Git blob.
  The dataset licence does not establish rights for each composition.
- **GitHub:** unauthenticated REST allows 60 requests/hour per IP. KeyFlow
  makes one tree request per pinned repository per 24 h. **Do not** add a
  GitHub token to the app. To add a reviewed repository, add an entry with
  owner, repo, **commit SHA**, licence and restrictions to `repositories` in
  `providers/github.ts`, with a test.
- **Wikimedia Commons:** no key. `maxlag=5` and the User-Agent follow the API
  etiquette. Busy errors are normal at times; they pause Commons only.
- **Animezen, Mutopia, FreeMIDI:** public pages within their robots rules; no
  configuration.

## Android

Nothing extra is needed beyond the existing app. Requests use `expo/fetch`,
which is part of `expo`, and files use `expo-file-system`. No manifest
permission is added: `INTERNET` is already present for the app's other
online features, and downloads are kept in app-private storage. Cleartext
HTTP is not used.

## If a future source needs a secret

Don't ship the secret. Add a server-side relay, such as a Supabase Edge
Function, that holds the key and exposes only that provider's search. It
should:

- allow exactly one upstream host;
- validate every redirect against that host and path;
- refuse private, loopback and link-local addresses, including after DNS
  resolution;
- cap response size and time;
- strip cookies;
- never cache or re-host third-party files unless the source permits it.

The app would then treat the relay as that provider's only host. Document the
new environment variables here and in the function's own README.
