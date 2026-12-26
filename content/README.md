# KeyFlow content set

Everything the app can bundle as repertoire: the catalogue, the lawfully usable scores, and the licensing record. The app code does not live here; see [`docs/KEYFLOW_REPERTOIRE_CATALOGUE.md`](../docs/KEYFLOW_REPERTOIRE_CATALOGUE.md) for the formats and [`docs/CONTENT_LICENSING.md`](../docs/CONTENT_LICENSING.md) for the rights.

| Generated (do not edit) | Purpose |
|---|---|
| `catalogue.json` | 247 discoverable songs and their playable arrangements |
| `licensing-manifest.json` | one record per bundled file: source, licence, attribution, restrictions, SHA-256, verification |
| `scores.json` | `{ arrangementId: base64 of the exact file bytes }` for offline bundling |
| `arrangements/<songId>/…` | the files (`.mid` from Mutopia, `.musicxml` KeyFlow simplifications) |
| `CREDITS.md`, `CATALOGUE_TABLES.md`, `verification-report.json` | reports |

| Curated inputs (edit these) | Purpose |
|---|---|
| `sources/songs.public-domain.json` | metadata for the playable and derivation-source songs |
| `sources/songs.catalogue-only.json` | metadata-only entries (copyrighted works, public-domain compositions without an edition) with search hints |
| `sources/taxonomy.json` | categories, collections, Bollywood sub-sections, levels |
| `sources/mutopia-picks.json` | the Mutopia pieces to download |
| `sources/mutopia-lock.json` | generated lock: URLs, retrieval date, hashes, licence key, header |
| `sources/raw/` | public-domain files used only as sources for simplifications (not offered for playback) |
| `sources/derivations.json` / `derivations-lock.json` | recipes for KeyFlow simplifications / their outputs |
| `sources/difficulty-references.json` / `difficulty-model.json` | anchor levels and the fitted difficulty model |

## Workflow

All commands run from the repository root and need only Node (`npm ci` once).

1. **Add a metadata-only song:** append an entry to `sources/songs.catalogue-only.json` (category, title, composer/artist, movie/album, year, `hints`, and `bollywood` sections for Bollywood). No notes, artwork or lyrics, ever.
2. **Add a lawful Mutopia piece:** add it to `sources/mutopia-picks.json` and its metadata to `sources/songs.public-domain.json`, then `node tools/content/fetch-mutopia.mjs`. The tool verifies the licence, records the hashes and refuses anything that is not public domain or Creative Commons.
3. **Add a simplified arrangement:** add a recipe to `sources/derivations.json` (public-domain source only), then `npx tsx tools/content/derive.ts`.
4. **Re-fit difficulty** after adding anchors: `npx tsx tools/content/calibrate.ts`.
5. **Rebuild:** `npx tsx tools/content/build.ts` regenerates the catalogue, manifest, `scores.json`, credits and tables.
6. **Verify:** `npx tsx tools/content/verify.ts` (or `npx tsx --test tools/content/verify.test.ts`). A failure means the content set must not ship.

Content that came from somewhere other than Mutopia needs its own fetch path and its own rights record before it may be added; see the checklist in `docs/CONTENT_LICENSING.md`.
