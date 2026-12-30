# Preparing optional score downloads

**The normal build is fully offline.** Leave `KEYFLOW_CONTENT_PACK`, `KEYFLOW_PRIVATE_PACK` and
`EXPO_PUBLIC_KEYFLOW_CONTENT_URL` unset. All playable arrangements in the
[current inventory](KEYFLOW_REPERTOIRE_CATALOGUE.md#at-a-glance) are local.
The [content workflow](../content/README.md) builds the complete catalogue,
rights manifest and `scores.json`. The verifier needs every score, even
editions intended for download. Never trim those files in place or set a
catalogue flag and assume it removes the bytes.

The [ingestion guide](SONG_INGESTION_PIPELINE.md#remote-arrangements)
covers loading, checking and caching scores in the app. This guide covers
the separate build and staging step. It does not publish anything.

## Private MIDI preload (local builds only)

This is separate from public score downloads. Use a disposable local
PowerShell session. The [private builder](../tools/content/privatePack.ts)
reads `.mid` and `.midi` from the selected folder and its `tuneonmusic-midi`
child (including `manifest.json` when present), plus MIDI entries inside
`midi.zip`. It never changes the originals. Re-run it after adding music.

```powershell
$env:KEYFLOW_CONTENT_PACK = $null
$env:EXPO_NO_DOTENV = '1'
$env:EXPO_OFFLINE = '1'
$inputs = @("$HOME\Downloads")
if (Test-Path .\content-packs\private-rules.json) { $inputs += '.\content-packs\private-rules.json' }
$private = node --import tsx .\tools\content\privatePack.ts @inputs
if ($LASTEXITCODE -or !$private) { throw 'No private pack produced' }
Get-Content -LiteralPath ".\content-packs\$private\report.json"
$env:KEYFLOW_PRIVATE_PACK = $private
npm run export:android -- --output-dir ".\.keyflow-local\$private" --max-workers 2
```

Each run creates a fresh ignored `content-packs/private-XXXXXX` directory.
Review `duplicates`, `pending`, `failed`, `unfiled`, `categories` (one primary
per imported file), `shelves` (overlapping) and `linked` before building.
The category counts must sum to `imported`. A pending parser fix means the **unaltered**
original should be reconsidered by the next run. Accepted files are deduplicated
by SHA-256 and checked by the MIDI parser, analysis and lesson engine. Neither
unknown titles nor estimated genres cause a catalogue link.

Optional `content-packs/private-rules.json` is a local object keyed by the
lowercase SHA-256 of the original bytes. A rule may supply `title`, `shelves`
(Library genre IDs, including `world` and `piano`), `primaryCategory` (one
[category ID](../src/contracts/music.ts) from `midiCategorySchema`),
`categorySuggested` (boolean), `match` (a reviewed import-only
catalogue ID) or `review: true` for an ambiguous name instead of `match`.
These file-specific associations do not change the published catalogue or grant
rights. Keep this file for subsequent builds. No private input belongs in the
tracked `src/import/private-*.json` placeholders: they must remain `[]` and `{}`.

Each compact card gets one `metadata.primaryCategory` from a reviewed override,
then the source category, then a genre shelf. Without a specific match the
builder suggests Piano Instrumentals. Check the original tracks, instruments
and title before accepting or overriding a suggestion. This field is separate
from `metadata.libraryShelves`. On upgrade KeyFlow fills missing categories
on existing cards, even for files already in the install ledger. It keeps
previous choices, explicitly cleared shelves, deletions, practice history and
original bytes. No reimport or clearing app data is necessary.

The export above produces Android JavaScript, not an APK. To assemble a local
APK, keep the variable in the build shell and force the Android bundle task
to rerun as described below. **Never publish the pack, APK, export, Metro
cache, backup or OTA update from this build.** The private APK contains
recoverable copies of the music. Do not use a cloud build. Close the shell
and force a fresh build with both pack selectors unset before doing public work.

## Make a local pack

Run from the repository root with the locked dependencies installed. Pass
**arrangement IDs**, not song IDs, file paths or URLs. This example exercises
two optional MIDI editions, not a proposed change to the offline starter.

```powershell
node --import tsx --test .\tools\content\verify.test.ts .\tools\content\pack.test.ts
if ($LASTEXITCODE) { throw 'Content checks failed' }

$ids = @('bach-aria-bwv-515--score',
         'beethoven-moonlight-sonata-op-27-2--score')
$pack = node --import tsx .\tools\content\pack.ts @ids
if ($LASTEXITCODE -or !$pack) { throw 'No content pack produced' }
Get-ChildItem -Recurse -LiteralPath ".\content-packs\$pack"
```

The [packer](../tools/content/pack.ts) checks the selection and runs
`verifyAll()` on the complete canonical inventory before writing anything.
It rejects an empty list, duplicates, unknown IDs and ineligible editions
as a unit. Editions that supply an Academy lesson must remain offline.
Metro rejects older packs missing any of those scores, too.
Only verified, hash-matched public-domain or CC0 files with
`allowed` redistribution and licensed CC BY or BY-SA files with
`allowed_with_conditions` qualify. A composition alone, a Public Domain
Mark on a scan, an owner's pending decision, research, held material or a
personal import cannot authorize staging.

Each run creates a **new**, ignored `content-packs/<pack-name>/` directory.
The same inputs and ID set produce the same file bytes, regardless of order.

- `bundle/catalogue.json` retains every song, ID, hash, credit and licence.
  Only the selected arrangements gain `delivery: "remote"`.
  `bundle/scores.json` omits their base64 entries and retains all others.
- `public/` contains only the selected, unmodified files at their exact
  `scoreFile.path` and `credits.json` with their full manifest records.
  Preserve `.mid`, `.musicxml` or `.mxl` as supplied. The app selects
  the parser and cache extension from that path, not from the ID or
  `sourceFormat` (both MusicXML formats use `musicxml`).
- `pack.json` is written last. It pins the canonical inputs and the two
  bundle files by SHA-256. Discard incomplete packs; generate a fresh one
  if the content, permissions or selection change.

## Select the app input

For an offline production export, keep `$pack` from the previous step in
a disposable PowerShell session. The example URL is deliberately
nonfunctional. Expo embeds it in the app: never put credentials, tokens,
query strings or fragments in it.

```powershell
if (!$pack) { throw 'Select a verified pack first' }
$env:KEYFLOW_CONTENT_PACK = $pack
$env:EXPO_PUBLIC_KEYFLOW_CONTENT_URL = 'https://scores.invalid/editions/v1'
$env:NODE_ENV = 'production'
$env:EXPO_OFFLINE = '1'
$env:EXPO_NO_DOTENV = '1'
npm run export:android -- --output-dir ".\test-results\split-$pack" --max-workers 2
if ($LASTEXITCODE) { throw 'Android export failed' }
```

This writes an Android JS bundle, **not an APK**. Check the whole export
for the absence of each selected file as raw bytes and base64. Every
other payload and both selected editions' catalogue credits must remain
in the bundle. The [pack tests](../tools/content/pack.test.ts)
use a local fetch substitute and a fresh offline store to verify explicit
download and cache reuse without contacting the example URL. Opening a
song or a practice link never requests a download.

For an authorized split APK, set up the [Android build prerequisites and `$flags`](../README.md#build-android),
select the same pack and **replace the fixture URL** with an approved,
versioned, public HTTPS base before assembly:

```powershell
.\android\gradlew.bat @flags :app:assembleRelease --rerun-tasks --no-build-cache
if ($LASTEXITCODE) { throw 'Release assembly failed' }
```

[Metro configuration](../metro.config.js) validates the pack and redirects
only the Library's `content/catalogue.json` and `content/scores.json`
imports. The URL alone does not select a pack. The Android bundle task
does not track these JSON files or environment variables as source inputs:
force a rebuild when changing packs, URLs **or returning to offline**.
To return to offline, close the disposable shell, check that neither
content variable is set in the new build shell or dotenv files, then run
the same fresh release build. Do not reuse a prior APK. Check the embedded
payload and offline Library behavior before release.

## Publication boundary

Only the **contents of `public/`** are candidates for a separately authorized
storage release. Never expose the pack root, `bundle/`, the canonical
`content/` tree or learner data. The bucket prefix must map to the base URL:
for example, `public/content/arrangements/<song>/<score>.mid` maps to
`<base>/content/arrangements/<song>/<score>.mid`, not `<base>/public/...`.
Keep existing version prefixes immutable and compare each object's length
and SHA-256 with the matching catalogue entry before distributing an app.

Staging is not rights clearance. Check the [release rule](CONTENT_LICENSING_REGISTER.md#release-rule)
and [edition terms](CONTENT_LICENSING.md). Present the supplied attribution,
source and exact licence link alongside conditional files wherever shared;
preserve the BY-SA notice for adaptations. A credits file alone does not
replace visible credits. Review territories and store terms separately.
