# MIDI notation and derived score MIDI

Two pure helpers connect KeyFlow's two kinds of source without making either pretend to be
the other:

- `src/music/midiNotation.ts` estimates printable notation for a parsed MIDI performance.
- `src/music/scoreMidi.ts` derives a Standard MIDI File from a notated (MusicXML/MXL or
  finalized reviewed) score, re-reads it with the production `readMidi`, and returns that
  canonical performance with every written detail restored.

Both helpers are pure TypeScript, with no Node-only runtime APIs or I/O. They use the existing
`Song` contract. No generated score or MIDI file is added to the catalogue or download cache.

## Estimated notation from MIDI

```ts
import { estimateMidiNotation, withMidiNotation } from './src/music/midiNotation';

const annotated = withMidiNotation(midiSong);             // non-MIDI songs are returned unchanged
const { song, report, notationWarnings } = estimateMidiNotation(midiSong); // throws for non-MIDI songs
```

**A MIDI file does not contain its published sheet music.** It records when keys were
pressed and released, not how a score spelled, beamed, voiced or barred them. The result is
always an estimate:

- It is labelled. `metadata.warnings[0]` is `ESTIMATED_NOTATION`.
- `ScoreView` shows "Estimated from MIDI" below the staves and prefixes its accessibility
  label with it. A score too short for that footer (under 80 px) shows a compact "Estimated"
  mark in its top corner instead, drawn over the notes, so the estimate is visible at any height.
- Further warnings, placed straight after it so the 200-warning limit can never hide them:
  - `NOTATION_DETAIL_LIMITED` when rests or clef changes were left out to stay bounded (always second);
  - `ESTIMATED_STAVES` when staves come from register or the analyzer;
  - `ESTIMATED_KEY` when there is no key to read, or `MIXED_TRANSPOSITION` when parts were
    transposed by different amounts so the file's key cannot be used;
  - `HAND_ANALYSIS_FAILED` when the selection has no matching playable source track
    (`report.handAnalysisError` explains why placement uses register alone);
  - `ASSUMED_METER` when bars assume 4/4.

### What it writes and what it never touches

It writes only notation fields:
- per note: `staff`, `voice`, `spelling`, `accidental`, `dots`, `tuplet`, `tied`;
- per track: `rests` and `clefs`;
- `measures`, when the song has none (derived from the file's meter map, exactly as
  `performanceMeasures` does).

It never changes:
- note IDs, `midiNote`, `startBeat`, `durationBeats`, `velocity`, `channel`;
- tick and source fields (`startTick`, `endTick`, `sourceMidiNote`, `program`, `releaseOrder`, …);
- `measure`, existing measures, hands, the song's key fields, `metadata.midi` or pedals.

Playback is never quantized, and the engine reads none of the fields it writes. Re-running is
idempotent: notation fields and its own warnings are stripped and recomputed. Call it again
after any learner edit that changes pitches, hands or timing.

| Element | How it is estimated |
|---|---|
| Bars | The song's measures, or the file's meter map. A pickup is not guessed: bare SMF has no pickup, so catalogue MIDI relies on `alignPickup` (from catalogue `pickupBeats`) supplying measures first. |
| Grid | Per quarter-beat window, the simplest subdivision (1, ½, ⅓, ¼, ⅙, ⅛, 1/12, 1/16) that explains the attacks. Used only to read values, never to move playback. |
| Key | See [Key and transposition](#key-and-transposition). Later key changes apply. |
| Staves | Per note, in order of evidence: the note's own marked hand (crossings included), the part's marked hand, then the analyzer's `suggestedHand` when `handSource === 'estimated'`. Only notes with none of these are placed by a passage-by-passage register split, steered by the marked notes around them. Both hands present → two staves (right on 1, left on 2). Never a fixed middle-C split. Estimated hands are never written to `note.hand` or `track.hand`. |
| Voices | Attacks with one written end form a chord. A part that is still sounding keeps its own voice, so no rest is written under a held note. Up to 4 voices per staff. |
| Values | A release within a quarter of the attack interval closes up to the next attack (legato). A longer gap is a written rest. Values that cross a barline are tied. Dots, double dots and triplets are recognised; anything else is counted in `report.approximateValues`. |
| Rests | The first voice of each staff fills every bar. Other voices fill only bars where they play. Rests are aligned to the beat and never cross a barline. At most 100,000 per song: rests inside bars where a voice plays come first; one bar rest per empty bar is then added for every staff or for none, so a blank bar always means the same thing. Anything left out is counted in `report.restsOmitted`. |
| Spelling | Line-of-fifths window around the key. A chromatic passing note keeps the letter it comes from (G–G♯–A, A–A♭–G). A chromatic neighbour is a letter step from its main note (E–D♯–E). Whole tones step one letter; chords prefer stacked letters. |
| Accidentals | Printed against the key and the bar's earlier accidentals on that staff. |
| Clefs | Per staff, by dynamic programming over the bars that have notes. One or two ledger lines are cheap; more grow quickly; each change costs 8. A staff that would need 5,000 or more changes keeps the single clef that suits it best (`report.clefChangesOmitted`). |

### Key and transposition

The import review transposes a part by moving `midiNote` while `sourceMidiNote` and the
file's key events in `metadata.midi.keySignatures` stay. After any non-octave shift it clears
the song's `keySignature` and `keyChanges`. The estimate therefore keeps the two pitch spaces
apart:

1. **Which key events.** The song's stated keys when present, otherwise the file's own key
   events from `metadata.midi`, timed exactly as `readMidi` times them.
2. **Which pitch space.** The file's key events (and stated keys identical to them) are in the
   file's pitch space. A stated key that differs from the file's was set later and already fits
   the current pitches. A key estimated from the current pitches (Krumhansl–Kessler) also fits
   them. Only file-space keys are moved.
3. **How far.** Each part's shift is the one (modulo octaves) shared by most of its traced
   notes (`midiNote − sourceMidiNote`), so a few corrected pitches do not count. If all parts
   agree, file-space keys move once by that shift (`report.key.source === 'transposed'`,
   `report.key.semitones`). An octave keeps the key.
4. **Uncertain.** If parts were transposed by different amounts, or no shift dominates a part,
   no file key fits them all. The key is estimated from the current pitches and
   `MIXED_TRANSPOSITION` says so.

The estimate never writes a key back to the song, so re-estimating, or transposing the
estimated song again, can never move a key twice: transposing +2 then +3 gives exactly the
spelling of transposing +5.

### Bounds

Every step is linear or `n log n` in the number of notes, bars with notes and parts, so dense
unisons and huge sparse files stay bounded:
- register split per onset by prefix sums and binary search (not every split point × chord);
- neighbouring-chord lookups by binary search over each chord's distinct pitches;
- chord letter agreement from per-chord counts of (pitch class, letter), updated as spelling
  changes;
- clef dynamic programming only over bars that have notes;
- each voice jumps from a held chord's attack to its release bar by binary search. Only
  the gaps at the edges need rests. Empty bars are counted as ranges and expanded only
  if they fit the remaining budget, not allocated once per part per bar;
- the rest and clef budgets above, with `report.detailLimited` and `NOTATION_DETAIL_LIMITED`.

Notes and timing are never trimmed. No recursion, and no spreading of large arrays into
function arguments, so it runs on a small stack.

Measured on the development host (`src/music/midiNotation.test.ts`):
- 40,000 notes in ten 4,000-note chords (every key from C1 to G7 struck fifty times): 0.5–0.8 s.
  The previous version took 13.2 s.
- 100,000 notes in 200 sparse parts over 4,000 bars: about 1.4–1.8 s. Output: 100,000 rests
  (the previous version wrote 900,000) and one clef per part, warned as limited.
- The same tests pass with `node --stack-size=128` (in-process, about an eighth of the default stack).

These bounds, the key and transposition rules (repeat, double transposition, mixed parts, a
corrected pitch), marked crossings and partly-marked parts, and the visible analyzer failure
are covered in `src/music/midiNotation.test.ts`. The tick-precision guard and 60,000-unison
matching are covered in `src/music/scoreMidi.test.ts`. The compact mark on a score too short
for the footer is covered in `src/visuals/practice.ui.test.tsx`.

To exercise the 33 held parts over 4,096 bars with a small old-space limit, and the complete
notation and writer suites with a reduced stack, run from the repository root:

```powershell
node --max-old-space-size=48 --import tsx --test --test-name-pattern='long sparse holds' src\music\midiNotation.test.ts
node --stack-size=128 --import tsx src\music\midiNotation.test.ts
node --stack-size=128 --import tsx src\music\scoreMidi.test.ts
```

The score view draws an estimated note's value from its voice's next note or rest, or the
barline, rather than from the performed length (`writtenLength` in `scoreLayout.ts`). Voice
onsets and bar starts are sorted once per timeline and cached, so each head is a binary search.
Printed scores keep the existing calculation unchanged.

### Measured against printed scores

How the evaluation was built:
- All 39 non-MIDI catalogue scores (5,222 notes) were converted to MIDI with
  `performanceFromScore`.
- The bytes were read back with `readMidi`, so only what an SMF carries survives: track
  names, channels, key signatures, meters and exact durations.
- That MIDI was estimated, and each note was compared with the printed note at the same
  onset, pitch and duration. "Before" is the existing renderer on the same bare MIDI song.

| Measure | Before | Estimate |
|---|---|---|
| Spelling letter and alteration | sharps only for black keys | **5,207 / 5,222 (99.71%)** |
| Treble or bass staff as drawn | 4,895 (93.74%) | **5,112 (97.89%)** |
| Drawn value (head, stem, flags, dots, triplet), bare MIDI without supplied pickup bars | 4,704 (90.08%) | **4,977 / 5,222 (95.31%)** |
| Drawn value when printed bars, including pickups, are supplied | Not measured | **5,134 / 5,222 (98.31%)** |

Remaining differences:
- 10 printed F♭ in Liszt's *Liebestraum* modal-mixture bars are spelled E.
- Stave choices differ where a printed left hand plays in the tenor register (Alouette 1929).
- Unbarred pickups put ties at the wrong places.

These figures are for score-derived MIDI with exact durations, not live performances with
rubato. Playback follows the file's tempo map. The estimator works in beats and does not
infer a beat from expressive timing.

The checks over all 81 publisher MIDI files (Mutopia) confirm:
- every song stays schema-valid;
- playback fields are unchanged;
- the `both`/`left`/`right` lesson events and `metadata.midi` are identical;
- every note has staff, voice and spelling, and every part has a clef;
- a second run changes nothing.

It runs in 1–31 ms per piece on the development host.

The bounded version (key, hand and budget hardening) produces exactly the same notation as
the first version on all 81 catalogue MIDI files: 75,748 notes, 8,323 rests, 343 clefs, the
same keys and staves. It also gives the same figures on the 39 printed scores. It differs only
in the edge cases above.

### Known limitations

- The score view draws a reduced two-stave layout. It has no beams, no key signature
  (printed accidentals are relative to the estimate's key, `report.key`) and no multi-voice
  stems.
- Pickups and anacruses are not inferred from bare MIDI.
- Tuplets other than triplets, and values needing ties within a bar, are shown at the nearest
  plain value (counted in `approximateValues`).
- Marked hand crossings are kept. Crossings in unmarked music are only as good as the register
  split, which is labelled for review.
- A part transposed differently from the others gets an estimated key for the whole song, not
  one key per part.
- When a non-octave transposition has cleared the song's keys and a review timing edit has also
  inserted or removed time, the file's later key events keep their original tick positions;
  the opening key is unaffected.
- Ornaments, grace notes, arpeggiation, dynamics marks and articulation are not inferred.

### MusicXML export (investigated, not implemented)

An estimated song carries enough to write a MusicXML part:
- divisions from the grid;
- `<pitch>` from spelling;
- `<staff>`/`<voice>`/`<backup>` from staves and voices;
- `<rest>`, `<clef>`, `<tie>`, `<dot>`, `<time-modification>`;
- key and meter.

A writer is not included. It would need:
- tie-splitting of in-bar values that have no single note value;
- beaming;
- encoding the "generated from MIDI" status in `<identification>` (`<encoding>`/`<miscellaneous>`);
- a round trip through `parseMusicFile`.

Any export must state that it was generated from a MIDI performance, not taken from a
publication.

## Derived MIDI for notated scores

```ts
import { performanceFromScore } from './src/music/scoreMidi';

const { bytes, song, report } = performanceFromScore(scoreSong); // throws for sourceType 'midi'
```

`bytes` is a Standard MIDI File written on the device from the score's parsed events. It is
never a handwritten sequence or a sample. `song` is what `readMidi(bytes)` reads, matched note
by note back to the score:
- note IDs and track IDs;
- staff, voice, hand, measure, spelling, accidentals, dots, tuplets, ties, fingering, dynamics;
- bars and labels, repeats, pickup, rests, clefs;
- key and meter changes and exact source tempos.

`song.metadata.midi` holds the file evidence: track directory, ticks and SHA-256.
`sourceType` stays the score's, so the score remains the notation source of truth.

| Property | Behaviour |
|---|---|
| Resolution | The least common multiple of every rhythm's exact denominator, raised to a multiple ≥ 480 PPQ when it fits. A rhythm with no exact tick throws rather than rounding. |
| Precision | A beat may differ from its exact tick by at most 256 units in the last place of its own magnitude, and never by more than 2⁻³² beat. Distinct positions with denominators ≤ 32,767 are at least 1/32,767² ≈ 9.3 × 10⁻¹⁰ beat apart, so no two ticks can merge at any position. A relative tolerance (10⁻⁹ × beat, used before) took beat 100,000 + 1/16,384 as beat 100,000 at 480 PPQ and silently lost the offset. Its exact tick does not fit a MIDI file, so it is now refused. Beat 8,000 + 1/16,384 is kept exactly at 16,384 PPQ. |
| Tracks | One MTrk per part. IDs `t1…tK` keep their positions, so song tracks, the raw directory and `projectMidi` agree. Tempo, meter, key and bar-label markers go in the first track. Format 0 for one part, otherwise 1. |
| Channels | Written note, track and pedal channels are kept. An unmarked part gets its own channel (never 10). A spare channel is used only when a note is nested inside a longer note of the same key, which FIFO pairing would otherwise mis-pair. Spare channels repeat the part's programs and pedal. |
| Same-tick order | Text, tempo, meter, key, marker, program, releases, pedal, attacks. A pedal pressed exactly at a release does not catch it, matching the score. `sustainedReleases` is identical before and after. |
| Velocity | Written velocities are kept. Unmarked notes are written at the practice default of 80 (`defaultedVelocities`). 0 becomes 1 (`raisedVelocities`). |
| Matching | Identical read-back events (same ticks, key, channel and velocity) match the score's notes in written order through indexed queues, so tens of thousands of unisons stay linear. 60,000 unisons round-trip in about 1 s; the previous version took 11.9 s. |
| Tempo | Whole microseconds per quarter. Where that rounds (e.g. 90.5 BPM), `roundedTempos` reports it and `song.tempoChanges` keeps the exact source BPM. |
| Keys | Major and minor go in the file. Other modes stay only in the song (`keysOnlyInSong`). |
| Provenance | Text event `DERIVED_MIDI_NOTICE` + title + source file name, and a copyright event with the source's attribution and licence. |

Beats in the returned song are tick-exact (`tick / PPQ`). Triplet onsets can therefore differ
from the score's accumulated floats in the last bit (< 1e-12), never by a tick.

All 39 non-MIDI catalogue scores (5,222 notes) round-trip, through both `parseMusicFile` and
`loadBundledArrangement`, with:
- identical note IDs and pitches, exact attack and release ticks, and the original written
  velocities, channels and notation;
- 4,798 notes without a written velocity played at 80, not interpreted as written dynamics;
- identical practice events;
- identical sustain releases, bars and exact tempos;
- no spare channels;
- `projectMidi` track IDs in the directory.

Each score takes 1–25 ms. This is covered by `tests/score-midi-catalogue.test.ts`.

**Rights.** Derived bytes are a local performance of the source score, not publisher MIDI
or a new grant of rights. Do not ship, sync or redistribute them separately, and do not put
them in the APK or source locks. Credit stays with the score's record. Regenerate them
rather than storing them.

## Runtime integration

- **Catalogue.** `arrangementSong` checks the format, applies the edition's hand assignments,
  credits and pickup, then estimates notation for publisher MIDI. For printed scores it uses
  `performanceFromScore(score).song`. The checked original is still the only distributed file.
  A failed conversion stops loading instead of switching to an unverified performance.
- **Private MIDI.** The review draft and SQLite song keep editable performance notes, parser
  warnings and original tick evidence. They do not store estimated rests, clefs, hands or
  selection-specific notices. `makeScoreTimeline` estimates the current draft or selected
  voices, including after a reopen. Changing a track, hand, pitch or rhythm changes the
  displayed score, not the source events.
- **Notices.** The review score and validation report share a projection and reuse the current
  `inspectMidi` result. A missing playable track match is an explicit result; invalid timing
  and unexpected analysis errors propagate. `notationWarnings` holds just the current
  limitations, separate from the parser warnings returned by `sourceWarnings`. Piece details
  show notices for the selected score, not the original full arrangement. Score practice
  abbreviates mixed transposition, omitted detail and failed analysis on screen, with the
  full text in its accessibility label.
- **Practice.** `lessonScore` projects the evaluator's selected voices, including separate
  unisons and clipped melody or section releases. Both `ScoreView` and the direct `ScorePane`
  in `PracticeStage` label MIDI notation as estimated on screen and in accessibility text. It is
  memoized by song and selection, not rebuilt on playhead ticks. Tiles still use `makeTimeline`
  with the evaluator's events. `measureGrid` ignores estimated rests; neither note lengths,
  the analysis end, nor the practice clock comes from engraved values.
- **Other private imports.** `finalizeScore` validates edits and requires confirmation for
  review-only sources before converting MusicXML/MXL, recognized PDF pages or a WAV melody.
  It checks the re-read performance with `createLesson` before saving. An unrepresentable
  rhythm shows the error in review, leaving the draft editable. Only the returned `Song` is
  saved; its MIDI hash is not an imported original. Existing saves are not converted on load.
- **Hands.** Only a MIDI source with file evidence, or a score explicitly marked with
  `handPolicy: 'assigned'`, requires stated hands. Estimated staves do not assign credit.
  A derived performance retains the written hands and existing fallback for unmarked
  non-MIDI parts. Legacy lessons, drills and checkpoints keep their selection semantics.

## Tests

- `src/music/midiNotation.test.ts`: voices under held notes, rests and ties at bar lines and
  a meter change, key-aware and figure-aware spelling and accidentals, transposition,
  estimated key and assumed meter, clefs from evidence, register split, analyzer staves,
  triplets, idempotence and unchanged playback.
- `src/music/scoreMidi.test.ts`: pickup, repeat, triplets, tie, same-start unison, exact and
  rounded tempos, a pedal change at a release, meter and key change, program, dynamics,
  provenance, SHA-256, nested-note spare channel, default velocities and refusals.
- `tests/score-midi-catalogue.test.ts`: independently parsed source bytes vs. the runtime
  loader, all printed and MIDI arrangements, source voices vs. graded strikes.
- `src/visuals/visuals.test.ts`, `src/visuals/practice.ui.test.tsx` and
  `src/import/midi-lesson.ui.test.tsx`: filtered notation, visible and accessible estimates,
  edited and two-hand Aria journeys through SQLite, Wait, Continuous and Demo, and a mixed-key
  Aria selection whose notices change with its tracks but not with the playhead.
- `src/import/review.test.ts`, `src/import/import.ui.test.tsx` and `src/data/repository.test.ts`:
  conversion after correction, exact-tick refusal and retry, private original deduplication.
