# Find MIDI online

**Discover** is a [separate tab](NAVIGATION_AND_LIBRARY_REDESIGN.md), not a Library filter.
Opening it and typing make no requests. Press **Search online** to query public
indexes and the open web. No account, key or paid API is needed for the search.
Try `Secret Base`, `Your Lie in April — Again` or `Canon in D`.

## From a search to a lesson

1. Compare the website, title, edition, instrument, known credits, file size
   and availability. A result is not necessarily playable. The artwork is a
   local KeyFlow motif; search does not load remote images or trackers.
   **Licence details** shows the actual statement or identifies missing evidence.
2. **Check MIDI & preview** retrieves just that listed file. This is not a
   claim that the bytes are valid. Cancel while the request is in flight.
   Unsupported URLs, redirects, HTML, oversized, changed, duplicate and
   unparseable files do not become songs.
3. On success, **Review import** opens with a validation report, source tracks,
   programme/instrument evidence, notes, tempo and meter changes, estimated
   notation, pitch range and difficulty. **Listen with falling notes** runs the
   existing demo transport. On a cropped keyboard, arrows above the falling
   notes identify lower and higher pitches outside the frame. Pause, resume,
   restart or stop. Use the arrangement editor to include tracks and assign
   missing hands. Select the whole score,
   left or right where those parts exist. Suggested hands are not assignments.
   Changing the selection or **Opening tempo** stops the old preview; start
   again to hear the new settings. Preview uses piano sound, not a reconstruction
   of a soundtrack's instruments. It does not record a practice session.
4. **Discard import** returns to the search. The checked card keeps facts about
   the *original*, not edits: duration to the MIDI end tick, opening BPM,
   track and note counts, range, instrument evidence, hand configuration and
   estimated difficulty. No draft or audio is cached there. Checking again
   retrieves and verifies the file again. A new query clears these comparisons.
5. **Save to library** writes the private original and reviewed piece using
   the usual SQLite transaction. Open it in My Library for offline practice.
   The original is not included in JSON backups; the processed song and
   provenance follow the existing backup rules. No upload or catalogue
   publication is triggered.

For browser-only results, **Open source** opens an external HTTPS page. Respect
its access conditions. If you obtain a permitted MIDI, return to **Import
downloaded MIDI** and choose it in Android's picker. Enter its credits in
review: a picker file isn't assumed to match the last browser page. For a
MusicXML or PDF, use **Library → Import MIDI** and select the matching format. Browser search
shortcuts are separate, even if no provider returns a result.

## Implementation

- `src/discovery/model.ts` folds accents, apostrophes and punctuation, drops
  search filler and extracts known series aliases without restricting titles
  to a catalogue. Short ambiguous titles with a specified series require
  matching context. Matching favours exact titles, context, piano and MIDI
  evidence. A browser-only piano edition can outrank a direct violin edition.
  Titles group versions; they never establish file identity.
- `providers.ts` exposes independent `MidiSearchProvider` adapters. A submitted
  query runs them in parallel. Each gets an allowlisted metadata reader, not
  the library, arbitrary network access or a download capability. See
  [provider details and limits](MIDI_PROVIDER_INTEGRATIONS.md).
- `search.ts` publishes a new snapshot after each source. It reuses identical
  in-flight work, aborts obsolete requests and excludes stale completions.
  A provider has 12 seconds, including its optional pages. Failures and
  cooldowns are shown separately from zero matches. The session caches up to
  48 successfully parsed provider/index responses for five minutes in memory.
  Large matches yield between 160-entry batches. Cards appear eight at a time.
- `network.ts` uses `expo/fetch` on device, not the buffering React Native
  polyfill. HTTPS only, no credentials, redirect mode `error`, exact final
  URL, status 200, length and streamed byte checks. Metadata is limited to
  1 MiB per response; a selected MIDI gets 20 seconds and the normal 8 MiB
  size limit. Browser destinations never become automatic fetch origins.
- `download.ts` checks file authority, the SMF header, expected size and any
  pinned SHA-256. Known source object IDs/digests and identical URLs suppress
  repeated listings. Otherwise equality cannot be known without bytes.
  SHA-256 after a check collapses identical checked originals; the private
  index and SQLite enforce import uniqueness, including restored pieces.
- `src/import/ImportCenter.tsx` shares `parseMusicFile`, `ScoreReview`, `MidiPreview` and
  `studio.saveSong` with the file picker. Tempo, velocity, note-off timing,
  channels, sustain and hand selection use the normal parser and lesson
  engine. No second MIDI parser, evaluator, streaming synth or cloud service.

The bounded search is not an exhaustive crawl. Results depend on current
indexes, spelling, permissions and network health. See [source permissions
and privacy](MIDI_SOURCE_PERMISSIONS.md) and [measured results](MIDI_SEARCH_TEST_RESULTS.md).
The [host-side staging tools](MIDI_SOURCES.md) remain separate from personal imports.
