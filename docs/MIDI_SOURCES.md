# MIDI source discovery and safe staging

Host-side tooling for finding MIDI files, downloading only explicitly
approved ones, and preparing them for content review. It lives in
`tools/content/midi.ts` (CLI) and `tools/content/midi/`. Nothing here ships in
the app or runs on a phone; learners' own files still go through the
on-device import centre ([SONG_INGESTION_PIPELINE.md](SONG_INGESTION_PIPELINE.md#user-imports)).

Ground rules:

- **The MIDI file is the source of truth.** Notes come only from the
  production `parseMusicFile` (`src/music`), never from hand-written note
  lists. The Python Mido reader is an audit, not a second converter.
- **Discovery is not permission.** A candidate is a lead until a reviewed lock,
  an authorized entry or an explicit owner approval pins its bytes.
- **Staging is not admission.** Every staged manifest says
  `admission.status: staged-not-admitted` and
  `admission.redistribution: not-determined`. A download never marks a file
  redistributable. Admission to `content/` still follows
  [CONTENT_LICENSING.md](CONTENT_LICENSING.md), the
  [register](CONTENT_LICENSING_REGISTER.md) and its
  [release rule](CONTENT_LICENSING_REGISTER.md#release-rule).
- **Repository licences are not music licences.** A GitHub repository's
  software licence, a dataset's compilation licence or a collection default is
  recorded as context, never applied to an individual file.

## Commands

```text
npx tsx tools/content/midi.ts discover [--source all|mutopia|authorized|commons|github|local]
    [--query TEXT] [--online] [--github ID] [--collection ID] [--path FILE_OR_DIR]
    [--research-only] [--authorized FILE] [--limit N] [--json] [--save FILE]
npx tsx tools/content/midi.ts inspect-mutopia ID [--json]
npx tsx tools/content/midi.ts fetch CANDIDATE_ID [--candidates FILE] [--approvals FILE]
    [--authorized FILE] [--out DIR] [--retries N] [--timeout MS] [--json]
npx tsx tools/content/midi.ts import FILE_OR_DIR [--research-only] [--out DIR] [--json]
npx tsx tools/content/midi.ts crosscheck SHA256|FILE [--out DIR] [--python PATH] [--json]
npx tsx tools/content/midi.ts list [--out DIR] [--json]
```

- `discover` is offline (Mutopia lock, authorized entries, local files)
  unless `--online` adds Commons and the pinned GitHub sources. `--save`
  writes a candidates file for `fetch --candidates`; it must be outside the
  repository or under `.keyflow-local/`.
- `fetch` downloads one candidate. Lock and authorized candidates carry their
  own authority; a saved lead also needs a matching entry in `--approvals`.
  Candidate files can never grant authority themselves (`loadCandidates`
  forces `authority.download: false`).
- `import` stages local `.mid`/`.midi` files without any network access.
- `crosscheck` compares the production reader with Mido for a staged SHA-256
  (also re-running the parser to confirm the staged Song is reproducible) or
  any MIDI path.
- Exit codes: `0` success, `1` usage, `2` permanent or policy failure
  (including a cross-check mismatch), `3` transient (retry later),
  `130` cancelled (Ctrl+C aborts downloads, retries and backoff waits).
- `GITHUB_TOKEN` or `GH_TOKEN` is used, never logged or stored, for the
  GitHub tree API, which otherwise hits the shared-IP rate limit. Raw file
  and Commons requests need no token.

## Sources

Each source has its own adapter in `tools/content/midi/sources/`. Every
candidate reports title, composer, arranger, source URL, download URL, file
format, licence (status, scope, SPDX, statement, conditions), rights class,
verification status with evidence, expected hashes and download authority.

| Adapter | Reads | Verification | Download authority |
|---|---|---|---|
| `mutopia` | `content/sources/mutopia-lock.json` (reviewed picks) | `publisher-locked`, lock SHA-256 + piece page | Yes for direct `.mid` files; ZIP members have no download URL (see below) |
| `mutopia` (`inspect-mutopia`) | A live piece page | `publisher-stated` | No: lead plus a ready `mutopia-picks.json` entry |
| `authorized` | `registry.json` `authorized[]` or `--authorized FILE` | `owner-authorized`, with grant evidence | Yes, for that exact HTTPS URL and pinned hash only |
| `commons` | Wikimedia Commons search + `imageinfo`/`extmetadata` | `publisher-stated` (file-page licence) | No |
| `github` | Commit-pinned trees or catalogues in `registry.json` | `mirror-claim` | No |
| `local` | Files on disk | `user-supplied` | Not applicable: read from disk |

### Mutopia

Mutopia remains the main public-domain and Creative Commons publisher source,
and `tools/content/fetch-mutopia.mjs` remains its admission workflow:

1. `inspect-mutopia ID` reads the live piece page and prints the edition,
   instrument, licence and a candidate `mutopia-picks.json` entry. Non-keyboard
   editions are flagged.
2. After review, add the pick and run `node tools/content/fetch-mutopia.mjs`.
   The lock it writes, with hashes and the LilyPond header, is the approval.
3. Locked direct MIDI files can then be fetched and staged by this CLI for
   auditing: `fetch mutopia:<id>`.

Mutopia licences map to `public_domain` or `creative_commons` with the
conditions `attribution`, `licence-notice`, `indicate-changes` and, for
BY-SA, `share-alike`. Only the exact unported wording ("Public Domain",
"Creative Commons Attribution[-ShareAlike] N.N") is classified that way:

- NonCommercial or NoDerivs variants become `other_licensed` with SPDX
  (for example `CC-BY-NC-SA-4.0`) and `noncommercial` / `no-derivatives`
  conditions, never generic BY.
- Ported ("… 3.0 Germany") or unrecognised wording, or a listing key that
  disagrees with the text, stays `unclassified` with `review-required`.

Locked candidates state `MUTOPIA_LOCKED_STATEMENT` (listing plus the LilyPond
header recorded in the lock); all 86 lock entries classify cleanly.
`inspect-mutopia` states `MUTOPIA_PAGE_STATEMENT` and its evidence note begins
"Page only, LilyPond header not checked": `fetch-mutopia.mjs` checks the
header at admission. A page licence it cannot map yields no ready pick.

Picks served only inside a ZIP (for example 276, *Moonlight Sonata*) have
`downloadUrl: null`; `fetch-mutopia.mjs` handles those members.

### Wikimedia Commons

Searches `filemime:audio/midi` files and records the file page's own licence:
CC0 → `public_domain`; `PD-*` → `public_domain` with a
`jurisdiction-specific` condition; CC BY/BY-SA → `creative_commons`; NC, ND
and copyleft licences → `other_licensed`. Commons has no structured composer
or arranger, so both stay `null` until a reviewer reads the description.
`imageinfo` appends `utm_*` analytics parameters to upload URLs; only those
are removed. MediaWiki reports overload (`cirrussearch-too-busy-error`) as
HTTP 200 with an error body; the adapter raises a transient error (exit `3`)
instead of reporting an empty search.

### GitHub indexes

Sources are listed in `tools/content/midi/registry.json`, each pinned to a
commit. Download URLs are `raw.githubusercontent.com` paths at that commit.

- **LaDoger/music-library** at `ecb8652…`: reads `data/items/*.json`. Item
  fields such as `verified`, `licence_status` and `editable_license` are the
  mirror's claims and are recorded as `claimed` licences with class
  `unclassified`. Files whose Git blob ID equals a locked repository file are
  marked byte-identical and related to the publisher candidate. See
  [the register](CONTENT_LICENSING_REGISTER.md#ladoger-distinguish-copies-reconstructions-and-recordings).
- **marmooo/classical-midi-db** at `6847e71…`: `docs/collections.json` holds
  collection-level licences (SPDX IDs or URLs) mixing CC, public-domain and
  custom terms; per-file `docs/json/<collection>/en.json` records have no
  licence, edition or arranger. Collections are reported as
  non-downloadable `collection` candidates, and files under `--collection`
  as leads with a `collection`-scope claimed licence. For example its
  `piano-midi.de/liz_liebestraum.mid` mirrors Bernd Krüger's file, which is
  held for musical and HTTP reasons (see [CLASSICAL_REPERTOIRE.md](CLASSICAL_REPERTOIRE.md)).
- **tactilegalactic/public-domain-midi** at `09b3960…`: reads the top-level
  `catalog.json` array (1,014 records; categories such as `classical piano`
  (600), `classical orchestra`, `national anthem`, `nursery rhyme`). Each
  record's `provenance` (`provider`, `license` `Public Domain` or `CC0-1.0`,
  `licenseUrl`, `licenseEvidence`, `licenseScope`, `contributor`,
  `sourceEdition`, `changes`, `sha256`, `bytes`, `evidenceFile`) is kept as a
  `claimed`, `file`-scope licence with class `unclassified`; the source page,
  licence page, upstream download and evidence file become evidence links.
  Its LICENSE limits MIT to packaging scripts, tests and workflow
  configuration, so neither MIT nor the claims grant anything. Composer
  strings that carry arrangement credits are flagged; `arranger` is set only
  from `creditedArranger`. Records not catalogued as piano are flagged, and
  categories are labels, not a parse. A catalogue SHA-256 equal to a locked
  file, or a Mutopia `sourceUrl`, relates the lead to `mutopia:<id>` (for
  example `mutopia-1888.mid` equals the locked Grieg file). Records that do
  not match the layout are skipped with a notice.

  ```text
  npx tsx tools/content/midi.ts discover --online --source github --github tactilegalactic \
    --collection "classical piano" --query sakura --limit 10
  ```

  `--collection` matches a category case-insensitively (an unknown one lists
  the categories); `--query` searches title, composer, description, file,
  provider, contributor, source edition and categories. Matches are sorted by
  title and `--limit` (default 10) applies, with `note: Showing N of M …` on
  stderr. Only `catalog.json` is read (no token needed); MIDI files are not
  downloaded. Example lead: `dittrich-sakura.mid`, "Sakura — Cherry
  Blossoms", composer "Traditional Japanese; arranged by Rudolf Dittrich",
  contributor Tom Potter (Daisyfield), claimed Public Domain, source edition
  Dittrich, *Nippon Gakufu*, 1894: `mirror-claim`, lead only.

GitHub reports no repository licence for LaDoger or marmooo. New
repositories need a reviewed registry entry and, if their layout differs, a
new adapter.

### Authorized downloads

An authorized entry is one exact HTTPS file with written permission:
`authorization {grantedBy, recordedBy, recordedAt, scope, evidence[]}`, a
licence, attribution, rights class (not `user_imported` or `unclassified`)
and pinned bytes (`sha256`, `sha1` or `gitBlobSha1`). It is not a wildcard,
site or collection. The checked-in list is empty.

### Local files

`discover --source local --path` and `import` read `.mid`/`.midi` files (no
symbolic links, at most 8 MiB, depth 4, 500 files). Files are
`user_imported` with the condition `personal-use`, or `research_only` with
`research-only` when `--research-only` is given. Neither can become
redistributable through this tool.

## Approvals

To stage a lead (GitHub, Commons or an uninspected Mutopia page), add an
approval to a JSON file passed with `--approvals`:

```json
{
  "schemaVersion": 1,
  "approvals": [{
    "candidateId": "github:LaDoger/music-library@ecb8652209c437b82c4b4cbadddc20044dc82243:files/scores/grieg_peer_gynt_mountain_king.mid",
    "downloadUrl": "https://raw.githubusercontent.com/LaDoger/music-library/ecb8652209c437b82c4b4cbadddc20044dc82243/files/scores/grieg_peer_gynt_mountain_king.mid",
    "approvedBy": "…", "approvedAt": "2026-12-26",
    "decision": "stage-for-review",
    "basis": "owner-decision",
    "rightsClass": "public_domain",
    "licence": { "status": "stated", "scope": "file", "spdx": "LicenseRef-Public-Domain", "name": "Public Domain",
      "url": "https://www.mutopiaproject.org/legal.html", "statedBy": "Mutopia Project piece listing for id 1888", "conditions": [] },
    "attribution": "In the Hall of the Mountain King by Edvard Grieg, arranged by Edvard Grieg, typeset by Coyau, Mutopia Project (Public Domain)",
    "evidence": [{ "kind": "piece-page", "url": "https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1888", "note": "…" }],
    "expected": { "sha256": "0c256a809b5af1faef81b6aad6106088a71d76b12435d5f0775d4ceee60c917e", "bytes": 15156 }
  }]
}
```

The only decision is `stage-for-review`. An approval must match the
candidate's ID and download URL, cite evidence and pin a hash; conflicting
hashes between candidate and approval are refused before any request.
`basis` is required:

- `owner-decision`: a real rights decision by the content owner. It must
  carry `rightsClass`, `licence` and `attribution`. These replace the
  discovery claim in that source record (status `owner-authorized`); the claim
  is kept in its notes.
- `verification-test`: permission to download only to test the tooling. It
  carries a `purpose` and no rights fields. The source keeps the discovered
  claim, class and verification status (for example `mirror-claim` /
  `unclassified`); its authority reads "Verification-test approval … not an
  owner decision or permission", and its evidence is tagged likewise. It can
  never produce `owner-authorized` or a rights class.

```json
{ "candidateId": "…", "downloadUrl": "…", "approvedBy": "…", "approvedAt": "2026-12-26",
  "decision": "stage-for-review", "basis": "verification-test", "purpose": "duplicate-provenance check",
  "evidence": [{ "kind": "piece-page", "url": "…", "note": "…" }], "expected": { "sha256": "…" } }
```

Approvals and candidates files belong under `.keyflow-local/` and are not
committed.

## Downloader

`tools/content/midi/download.ts` guarantees:

- **URLs**: HTTPS only, no credentials, default port, no fragment, no
  `..`/`.` segments or encoded separators, a `.mid`/`.midi` path and no query
  unless an exact rule names it. Each source has its own allow rules
  (Mutopia FTP prefix, Commons upload prefix, commit-pinned GitHub raw paths,
  exact authorized URLs).
- **Redirects** are followed manually, at most 3, and each target is
  re-checked against the same rules.
- **Responses**: full files only. Exactly HTTP 200 is accepted; 206 or any
  `Content-Range` header is refused (`partial-content`) even if the body
  parses, and other 2xx statuses are refused. `text/html` is refused.
- **Bytes**: a `Content-Length` over the cap (8 MiB) is refused before reading
  and the stream is capped while reading; a body shorter than its
  `Content-Length` is a transient `partial`. Empty files, HTML or XML (after
  BOM and whitespace), RIFF/RMID wrappers and invalid SMF are refused
  (header length 6, format 0–2, declared track count, chunk bounds, an
  end-of-track event closing every `MTrk`, no trailing bytes).
- **Hashes**: SHA-256, SHA-1 and Git blob SHA-1 are computed and every pinned
  value must match.
- **Retries**: 408, 425, 429, 500, 502, 503, 504, timeouts (30 s per attempt),
  network failures and truncated bodies retry up to 3 times with backoff
  (750 ms doubling, capped at 30 s, or `Retry-After`). Other statuses, policy,
  content and hash failures are permanent. Internal defects are reported as
  permanent `internal` errors, never retried as network failures.
- **Cancellation**: an aborted signal is checked before every request, before
  the first read, during streaming and backoff, and again after the download
  before anything is staged.

## Staging

Default output: `.keyflow-local/midi/` (ignored). Any directory inside the
repository other than `.keyflow-local/` is refused. Both the written path and
its real location are checked, following links and junctions in every
existing ancestor. A staging directory or subdirectory that is itself a link
is refused, as is `.keyflow-local` (or a folder outside the repository) that
resolves into tracked files such as `content/`. Filesystem errors other than
an expected missing path (for example `ELOOP`, `ENOTDIR`, `EACCES`) are
reported, not treated as "not staged".

```text
original/<sha256>.mid          exact downloaded or imported bytes
processed/<sha256>.song.json   Song from parseMusicFile, validated by songSchema
analysis/<sha256>.json         analyzeMidi output
manifest/<sha256>.json         provenance, rights and admission state
crosscheck/<sha256>.report.json  Mido audit, when run
```

Writes are content-addressed, atomic (temporary file plus rename, rolled back
on failure) and serialized with a lock file. Existing originals are never
overwritten.

A second source for the same bytes is appended as an alias (`alias-added`).
Repeating the same evidence is `already-recorded`; retrieval details (time,
HTTP metadata, final URL, matched hashes) are ignored for that comparison, so
a repeat fetch is idempotent. Any other difference is kept as its own source
record: a different claim, licence, condition, rights class or decision. For
example, the same local file imported for personal use and then with
`--research-only` keeps both records.

Manifests are `schemaVersion: 2`. A schema-1 manifest is refused with
`outdated-manifest`: stage the original again into a fresh directory.

Before an alias is added, and before `crosscheck SHA256` reports anything, the
staged record is verified. The checks cover:

- the manifest's SHA-256 and its recorded relative paths;
- the original's SHA-256, SHA-1, Git blob SHA-1 and size;
- the processed Song file's SHA-256, `songSchema` validity and Song ID;
- the analysis file's SHA-256.

A missing or changed file, or a mismatched manifest, fails with
`corrupt-store` (exit `2`). Re-parsing the original is never a substitute:
`crosscheck` compares the staged Song with Mido, and reports separately
whether the current parser still reproduces it (`processed.reproducible`).

`processed.trackCount` counts the Song's tracks;
`processed.playableTrackCount` counts only tracks with notes. A track holding
only program or controller events is not playable, and a file with no notes
is refused as `unplayable`.

The manifest records, per source: adapter, title, composer, arranger,
source, download and final URLs, file name, retrieval time, HTTP status,
content type, ETag, Last-Modified, redirects, attempts, licence,
attribution, rights class, verification and evidence, authority and the
hashes that matched. The processed Song contains no rights data.

### Rights classes

`public_domain`, `creative_commons`, `other_licensed`, `user_imported`,
`research_only` and `unclassified`. The manifest's `rights.effectiveClass`
comes from the strongest verification tier present (publisher-locked >
owner-authorized > publisher-stated > mirror-claim = user-supplied >
unverified); within that tier the most restrictive class wins, and every
condition of that tier applies. A weaker alias cannot loosen it.

`rights.conflicts` lists every disagreement for owner review, and
`rights.conflict` is true when any exists. Disagreements are either different
classes across sources ("Rights classes differ: …") or different terms (SPDX,
licence name or conditions) within one class ("Different creative_commons
terms: …"). A conflict is never resolved toward the more permissive reading.

### Analysis

For every staged file the CLI calls `analyzeMidi(song)` from `src/music` and
records its output verbatim: per-track piano classification
(`silent`/`possible`/`piano`/`mixed`/`non-piano`/`percussion`), `suggestedHand`, `handSource`
(`marked`/`estimated`/`unknown`), `role` and evidence. Difficulty is stored
as `difficultyEstimate` with `difficultyBasis: automatic-estimate`; it is not
a curated level.

## Mido cross-check

`tools/content/midi/mido_dump.py` reads the file independently with
[Mido](https://pypi.org/project/mido/) and emits the same field names as
KeyFlow's `MidiSource`. `crosscheck.ts` compares header, track directory,
tempos, time and key signatures, markers, program, control and pitch-bend
events, every note's ticks, channel, velocities and program, millisecond
times (within 0.001 ms, against `mido.tick2second` and `MidiFile.length`) and
dropped-note counts against KeyFlow's warnings.

Library choice (PyPI, December 2026):

| Library | Model | Dependencies | Use here |
|---|---|---|---|
| mido 1.3.3 (MIT) | Raw messages with delta ticks per track | `packaging` | **Chosen**: reads events and timing directly |
| pretty_midi 0.2.11.post0 | Notes and controls in seconds | numpy, mido, six, importlib_resources | Second-based and merged; hides ticks |
| miditoolkit 1.0.1 | Tick-based note and event collections | matplotlib, mido, numpy | Higher-level objects; heavier, still built on Mido |

Both alternatives parse with Mido and add interpretation layers, so Mido is
the most direct reference. It is a host tool only: never shipped, never
needed for phone imports.

Setup (hash-pinned; the venv is ignored):

```text
python -m venv .keyflow-local/midi-venv
.keyflow-local/midi-venv/Scripts/python -m pip install --require-hashes -r tools/content/midi/requirements.txt
.keyflow-local/midi-venv/Scripts/python -m unittest discover -s tools/content/midi -p "test_*.py" -v
```

The CLI finds Python via `--python`, then `KEYFLOW_MIDO_PYTHON`, then
`.keyflow-local/midi-venv`. On macOS or Linux use `bin/python`.

## Worked example

Real runs on 2026-12-26 against already-approved public-domain files:

```text
fetch mutopia:78
staged: 2c96998eabb6e77007ec4278cf4747f4dfa7df19436401eaedc8062c6164a04f (1024 bytes, SMF format 1, 3 tracks)
  sources:   mutopia:78 [publisher-locked, public_domain]
  integrity: bytes, sha256 matched after 1 attempt(s)

crosscheck 2c96998e…
MATCH 2c96998e…: KeyFlow 97 notes, Mido 97 notes, 3 tracks.

fetch mutopia:1888
staged: 0c256a809b5af1faef81b6aad6106088a71d76b12435d5f0775d4ceee60c917e (15156 bytes, SMF format 1, 3 tracks)
crosscheck 0c256a80…
MATCH 0c256a80…: KeyFlow 1453 notes, Mido 1453 notes, 3 tracks.   (700 control changes, 2 tempos identical)
```

Both downloads are byte-identical to the repository copies
(`content/arrangements/bach-aria-bwv-515/bach-aria-bwv-515--score.mid` and
the Grieg score). `analyzeMidi` reported BWV 515 t2 as an estimated
right-hand melody and t3 as an estimated left-hand accompaniment, and Grieg
t2/t3 as marked right and left hands.

Duplicate provenance: `discover --online --source github --github ladoger
--query "mountain king"` found two leads without authority, including
`grieg_peer_gynt_mountain_king.mid`, byte-identical (blob
`52cc26ae29fc2c9e5b240e0bffa6427bc90c7dfe`) to Mutopia 1888. Fetching it was
refused without an approval (exit `2`).

The run that then fetched it was a **tooling verification demo**, not an
owner decision. It returned `alias-added`: one original, two sources,
`rights.effectiveClass: public_domain` based on `mutopia:1888`, and the
mirror's "verified=yes, licence_status=clean" kept only as a note. That demo
predates the approval `basis` field, so its schema-1 manifest labelled the
mirror alias `owner-authorized`. The store has been moved aside to
`.keyflow-local/midi-demo-5484659-superseded/` with a NOTICE saying it is not
permission. Current tooling refuses that manifest (`outdated-manifest`) and
that approval (no `basis`). Today such a check would use
`basis: verification-test`, and the alias would stay `mirror-claim` /
`unclassified`.

Offline schema-2 run on 2026-12-26 (temporary folder, Grieg score from
`content/`):

```text
import <grieg score>                  staged … (1453 notes, 2 playable of 2 tracks …)
import <grieg score> --research-only  alias-added …
  rights:    research_only from local:0c256a80… | conditions: personal-use, research-only
  CONFLICT:  Rights classes differ: user_imported (local:0c256a80…) vs research_only (local:0c256a80…).
import <grieg score> --research-only  already-recorded …
crosscheck 0c256a80…                  ok processed.reproducible; ok staged.integrity; … MATCH (1453 / 1453 notes)
(analysis file deleted) crosscheck    corrupt-store: The staged analysis is missing: … (exit 2)
```

All 81 approved publisher MIDIs (lock role `playable`) were compared offline
with the production reader and Mido 1.3.3:

- 81/81 MATCH, with 1,701/1,701 checks;
- 75,748 notes in each reader, with matching attack and release ticks;
- maximum absolute note endpoint difference of 7.276e-11 ms and maximum
  difference from `MidiFile.length` of 5.239e-9 ms (tolerance: 0.001 ms);
- 248 parsed tracks, of which 164 carry notes;
- no exceptions.

Three files (Mutopia 37, 463, 2035) warn about unmatched releases, which Mido
also counts.

## Tests

- `npx tsx --test tools/content/midi.test.ts`: SMF validation, URL policy,
  retries and permanent errors, 200-only full downloads, redirects, size,
  hashes, cancellation (before the request, after headers, mid-stream,
  during backoff and before staging), atomic staging, duplicates and rights
  (evidence-level aliases, personal versus research imports, same-class term
  conflicts, idempotent repeats), staged integrity (changed Song, missing
  analysis, mismatched or schema-1 manifest, CLI `crosscheck`), playable track
  counts, link/junction staging and filesystem errors, owner versus
  verification-test approvals, Mutopia licence variants and page-only
  evidence, the tactilegalactic catalogue, adapters on real formats, Commons
  API errors, the CLI end to end and the Mido cross-check (skipped when the
  venv is missing).
- The Python command above for `mido_dump.py`.

## Limitations

- KeyFlow follows the SMF rule that meta and SysEx events cancel running
  status; Mido keeps it. Files relying on running status across meta events
  are rejected by KeyFlow, so the two readers cannot agree on them.
- Mido is a reference, not ground truth; both readers pair notes first in,
  first out per channel and pitch.
- Commons composer and arranger, and every mirror's metadata, need human
  review. GitHub discovery reads one pinned tree or catalogue; layouts other
  than LaDoger items, marmooo collections and the tactilegalactic catalogue
  need a new adapter. tactilegalactic category and licence claims are not
  verified against each upstream page by this tool.
- Discovery does not bulk-download. Mutopia ZIP members, MusicXML and PDFs
  stay with `fetch-mutopia.mjs` and the content pipeline.
- Nothing here admits content, changes `content/`, or decides redistribution.
