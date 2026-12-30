# Discover and My Library

**Discover** finds music. **My Library** opens music already on the device.
**Learn** keeps the Academy, skill tree, challenges and studies, with a
shortcut to practise imported songs when there are any.

## Navigation

`app/(tabs)/_layout.tsx` still owns the Expo Router tabs, history, transitions
and selected indicator. The visible destinations, in order, are **Home**,
**Learn**, **Library**, **Discover** and **Profile**. The old Progress and
Settings tabs share the Profile destination. Profile opens Progress; use the
two controls at the top to switch between Progress and Settings. Both original
routes (`/progress`, `/settings`) still work and highlight Profile. There is
no second navigator.

On phones the dock sits above the bottom safe area. The existing `useRail`
rule switches to a side rail at 840 usable logical pixels or in short landscape
windows at least 600 wide. `useSplit(true)` accounts for rail and safe-area
width. At 732 remaining pixels and font scale below 1.5, Library shows two
columns and Discover places popular searches beside genres. Larger text or
narrower windows return to one column. The collection is virtualized and
capped at 1,200 logical pixels, not scaled to fill the screen.

## Discover

`/discover` is a tab. Old `/import?online=midi` links redirect there. Typing,
selecting a suggested or recent query and exploring a genre do not start
internet searches. **Search online** or submitting the field runs the
[multi-provider MIDI search](MIDI_SEARCH_ARCHITECTURE.md). Browser shortcuts
under **Search elsewhere** are not hits.
The expandable **KeyFlow catalogue** is a separate offline search, with
**Playable now** and **Needs import** filters. Its titles never contribute to
the web result count.

Results arrive progressively from each source and can be filtered by source,
category, piano arrangement and hands. **Download** fetches the chosen MIDI
in-app, with progress and cancel. The file is checked and parsed, then the
card shows its real facts. **Preview** plays it with the existing transport
and falling notes; **Import** opens the usual review. Sources without a
permitted in-app file show **Open source**. Licence and credit sit behind
**Source & usage**. The original file facts survive discarding an edit, not
changing the query. An in-flight search or download and an unsaved review
stay mounted when switching tabs. Preview audio stops on blur. Cancel and
component unmount still abort requests. A downloaded but unimported file
stays in the app cache for up to seven days, so it survives a restart.
**Erase local data** also removes Discover downloads and favourites.

The newest six distinct submitted query strings are stored locally by
`studio.updateSearches` in SQLite migration 4 (`recent_searches`). No draft,
result, source link or file goes into that table. Search history is excluded
from backups and cloud progress. **Recently Discovered** shows up to three actual results downloaded,
imported or opened during this tab session. **Favourite MIDI** keeps starred results on the device.
Clear the field to return to
suggestions. **Clear history** clears the query list and viewed cards; erasing
local data or restoring a backup clears the SQLite history. Saved arrangements
keep their own provenance, including the discovery source, file, licence and
SHA-256 ([import rules](MIDI_SEARCH_ARCHITECTURE.md#import-into-my-library)).

### Mount and import contract

- `app/(tabs)/discover.tsx` mounts `<ImportCenter discover />`.
  `app/import.tsx` uses the same `src/import/ImportCenter.tsx` for the device
  picker, including optional `for` catalogue links, MusicXML, PDFs and WAV.
- In Discover mode `ImportCenter` mounts `src/discovery/MidiDiscovery.tsx`
  with `onReady`, `choose`, `picking`, `pickerError` and the review as
  `children`. `src/discovery/DiscoverLayout.tsx` supplies the tab page,
  search controls, `Suggestions` and `CatalogueMatches`. The provider
  results (`SearchResults`, `ResultCard`) belong inside `MidiDiscovery`, not
  a new route. Keep it mounted behind review and render `children` when present.
- Deliver a checked draft (`song`, `originalMidi`, `rights`) through
  `onReady`. A Discover download produces it with `importDraft`. `choose`
  starts the same MIDI picker used by **Library → Import MIDI → MIDI file**.
  Neither search results, downloads nor previews save a
  piece. Both routes use `ScoreReview`, `MidiPreview`, `studio.saveSong`
  and the existing SQLite transaction and original-byte duplicate check.
  After a Discover save the focused tab pushes `/song`; Back returns to
  Discover. A save finishing off-tab does not pull the user out of that tab.

## My Library

One list, four views: **My Songs** (default), **Continue Learning**,
**Favourites** and **Recently Added**. Continue uses the latest run by
arrangement, newest first. A completed section is not a completed piece.
Recently Added uses recorded import dates within 30 days and the current
catalogue release; editing an old piece is not a new import.

Local search never queries a provider. **Imported** narrows to personal
music. **Sort** offers title, composer, last played and shortest first.
**Filters** contains genre, source, practice status, level, hands, duration,
tempo and edition notation. The private build's 16 primary MIDI categories
are a compact counted filter, shown only when populated. Change the primary
category, hands or difficulty from the piece page. The private inventory uses
lightweight cards, not a batch parse. The tracked private index and originals
remain empty; no personal files are necessary for these screens or tests.

Only checked bundled or cached catalogue editions appear. Each work has
one catalogue card, even if the score has also been opened in the studio.
Each saved import has its own stable identity. Review-only pieces, missing
scores and metadata-only listings do not appear. All version filters apply
to the same edition. Locked course studies allow a demo, not graded practice.

Tap the title or artwork for details. On a catalogue song choose a version
before starting. **Preview score** opens the file on demand and shows its
track count; this avoids parsing files while browsing. **Set up practice**
opens that arrangement's piece details. Both display duration and tempo.
**Play Song** is an ungraded demo; **Learn Song** starts practice. Hand
choices follow the actual assignment. Unknown hands never create a fictitious
split. Microphone practice goes through the existing part and polyphony
checks. The player, timing, note renderer and evaluator are unchanged.

## Verification and limits

| Mounted exercise | Observed result |
|---|---|
| `src/screens/student.ui.test.tsx`, `src/screens/repertoire.ui.test.tsx` | Five ordered destinations, Profile segments, persistent independent queries, phone/list and tablet/grid changes, sort order, favourites, partial vs full completion and mixed availability. A catalogue-only Bollywood title is searchable in Discover, absent from Library. |
| `src/import/midi-lesson.ui.test.tsx` | Eight mocked provider requests only after submission. One selected Mutopia result uses real Bach Aria MIDI. Right/left/both previews schedule 47/50/97 notes; pause, restart, hand changes, tab switching, discard, comparison, save, history clearing and cancellation exercised. SQLite retains the source statement and original. Learn opens the saved file, Demo schedules 97 notes and the picker refuses a second copy. A separate picker run grades a touch note in Wait for Me. |
| `tests/library-practice.ui.test.tsx`, `src/import/import.ui.test.tsx` | Real edition selection, score preview, hand selection through setup, private lazy loading, edits, category filtering, saved progress and picker failure paths. |
| `src/data/repository.test.ts` | Version 3 upgrade, bounded history, reopen, backup exclusion, private deletion without resurrection, clear and erase. |

`npm run typecheck` and `npm run lint` passed. `npm test`: 713 passed,
two optional checks skipped (release evidence and Mido).
`npm run test:ui -- --runInBand --silent`: 235 passed, three JVM-gated cases skipped. Use
`npm ci` with install scripts enabled for the pinned Skia dependency patch.

The mounted tests use mocked network, picker and hardware bridges with real
app components, parser, lesson logic and in-memory SQLite. Separate host
previews rendered the tab controls, Library and Discover at 320×640, 390×844
and 1280×800 with public fixtures and adapted native bridges. These are not
Android screenshots. No live provider requests, ADB access, APK build,
installation or device audio/layout verification were part of this pass.
