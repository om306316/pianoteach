# MIDI playback diagnosis: the first lost event

Baseline: `3023c772f9df3c8ea8923f1ed904062c3040b442`, **before any playback
or connector edits**. The earlier collection artwork change is unrelated.
The investigation so far consists of source inspection, local test adapters,
offline synth renders and a mounted Concert capture. No change to the
installed app, device access or audible playback was involved.

## Reproduction: Für Elise, Original score

This is `beethoven-fur-elise-woo-59--score`, **not** either teaching
arrangement. The [Mutopia 931 file](../content/arrangements/beethoven-fur-elise-woo-59/beethoven-fur-elise-woo-59--score.mid)
and the app bundle have the same 7,590 bytes, SHA-256
`1c12c21c7bbf4cf163896732672648a69d497636059837abd153c71abe50215a`.
An independent JDK Standard MIDI File reading and KeyFlow agree on 905
notes (517 upper, 388 lower), 384 PPQ, 60,096 ticks and 833,333 us per
quarter. The performance lasts 130,416.6145 ms. There is no CC64 or program
change causing a cut here. Times below are score milliseconds, after the
two-beat count-in.

* The **first divergence** is `t2:n1`, E5, ticks 0-96. Its first sample
  should start at 0 ms. The first eligible 16 ms JS pulse is 1,680 ms
  after Play, **13.334 ms late**. The transport orders only the remainder
  of its 208.33325 ms. The app still reaches the right end time.
* With ideal 16 ms JS pulses, 905 attacks reach the synth, but 899 gates
  are shorter than written by more than one 48 kHz sample. Onset error
  p95/max: 15.338/15.851 ms. There are 465 intervals longer than a sample
  with no open gate while the source has one. A gate gap is **not**
  necessarily silent: the synth's 65 ms release often covers it.
* With temporary JS stalls, **900/905** attacks reach the synth. These
  valid notes have ended by the next pulse and never get a command:

| Track:ID | MIDI | Ticks | On ms | Key up ms |
|---|---:|---|---:|---:|
| t2:n106 | 65 | 13780-13801 | 29904.502 | 29950.075 |
| t2:n107 | 69 | 13802-13823 | 29952.245 | 29997.818 |
| t2:n123 | 70 | 15925-15935 | 34559.448 | 34581.149 |
| t2:n125 | 67 | 15984-16032 | 34687.486 | 34791.653 |
| t2:n195 | 71 | 20592-20640 | 44687.482 | 44791.649 |

  The stressed PCM contains eight all-zero spans of at least 1 ms **within**
  source activity, including 44.979 ms starting at 44,752.376 ms. These
  include late starts; they exclude intentional rests. Neither the count
  nor the duration is a measurement of Android buffer underruns.

**Repeats are a separate source issue.** The [publisher lock](../content/sources/mutopia-lock.json)
records six `volta` declarations and no `unfoldRepeats` directive for
the LilyPond source (`tools/content/fetch-mutopia.mjs` counts declarations,
not missing MIDI notes). The MIDI has a linear event stream with no
repeat markers. Its first 16 upper-track pitches already recur at ticks
8448, 22272, 30336 and 55680. KeyFlow receives the whole supplied 104-bar
performance plus pickup. This does not establish that every engraved
repeat has been unfolded. Do not invent extra passes, or blame a missing
written repeat for the five dropped events that **are** in these bytes.

## Trace on the unmodified build

1. `src/music/midi.ts` reads format 0/1 PPQ, accumulates track-local delta
   ticks, assigns `n…` IDs and pairs note-offs (including zero-velocity
   note-ons) FIFO by channel and pitch within each track. It retains
   ticks, track, velocity, tempo, meter, pedal and program evidence. Invalid
   or unsupported input has existing limits/warnings. The repertoire loader
   checks the file, assigns known hands and aligns pickup bars. Notation
   estimates are not a playback clock.
2. `src/engine/timeline.ts` integrates piecewise tempo segments, scales the
   whole map for a tempo override and selects hands, tracks and bars.
   Equal-time, equal-pitch unisons correctly form **one grading target**
   with all its `selectedVoices`. Sustain extends the sound per channel
   using CC64 order, not physical key time. No source onset or written
   release drift was found in the nine files below.
3. `src/practice/usePractice.ts` calls `pulse` every 16 ms for Demo.
   `lesson.ts` advances its index across every due onset using native
   monotonic time. `PracticeTransport.scoreVoices` then discards voices
   already expired, replaces earlier attacks in a pitch-keyed map and
   calls `play` only for the remaining duration of one voice per pitch.
   A delayed callback therefore shortens, bunches or omits notes. Even
   on time, both voices of a unison are reduced to one audio attack.
   Pause/seek and iteration changes rebuild or clear this map; replaying
   missed attacks in a burst on resume would not fix the loss.
4. `modules/keyflow-audio/src/bridge.ts` forwards immediate commands.
   `AudioOutput` drains synchronized `PianoCommands` at the start of
   each AudioTrack block. The latter has just one pending slot per pitch
   and owner, not a timestamped queue. `Synth.play` releases older voices
   of the same pitch, even under pedal. At 24 voices it can reuse a still
   sounding slot. The 10/32/64-note chord probes sent all commands but
   only 10/24/24 gates survived into PCM. There are no samples to load
   or program-change resets: the app uses one procedural piano.
5. `src/visuals/timeline.ts` expands the selected voices and indexes
   sounding intervals. `Tiles.tsx` culls outside a time window and pitch
   range; its body list has no density quota. The 24-group/128-tile
   budgets in `scene.ts` are for effects, not the body list or audio.
   `projectDemo` prepares separate physical key strokes; `keyDepth` and
   the clipped roll use the display projection. A JS stall can prevent
   React from presenting every intervening state. The projection also
   stops at a tempo boundary until a JS sample arrives even though the
   roll is measured in score milliseconds. In Träumerei the modeled
   60 Hz runway lag peaked at 12.287 ms normally and 50 ms with stalls.
   The 1.25-unit gradient joining equal-time note centers is a distinct
   layer, unrelated to the fixed rail, sheet, camera or pitch labels.

## Independent playback comparison

The file-only JDK 21 `MidiSystem.getSequence` reader (no sequencer or
output) stable-merges ticks, integrates integer microseconds, and follows
separate per-channel pedal states. The app path is the original bundle,
`loadBundledArrangement`, `newRun` with both hands and no tempo override,
`PracticeTransport` and `createAudioPort`. A controlled native boundary
records every call. The production Kotlin `PianoCommands` and `Synth`
then render those commands to mono PCM files at 48 kHz in 192-frame
blocks. A host observer reads the actual voice gates after each block.
App piano, no metronome; no Silent substitute. The nominal pulse is 16 ms.
The stress trace substitutes a 112 ms interval starting 352 ms into
each 2 s, plus two such intervals at 31,568 and 36,224 ms from Play for
the exposed Für Elise ornaments.

| MIDI | Source | Native, nominal | Native, stalled | Nominal early gate ends (>1 sample) |
|---|---:|---:|---:|---:|
| Für Elise, original | 905 | 905 | 900 | 0 |
| Bach Aria BWV 515 | 97 | 96 | 96 | 0 |
| The Entertainer, IE live 2007 | 2655 | 2655 | 2643 | 142 |
| Schumann Träumerei | 339 | 339 | 339 | 0 |
| Chopin Prelude Op. 28 No. 7 | 168 | 168 | 168 | 26 |
| Satie Gymnopédie No. 1 | 282 | 282 | 282 | 0 |
| Grieg In the Hall of the Mountain King | 1453 | 1453 | 1452 | 73 |
| Beethoven Pathétique, Adagio | 1629 | 1628 | 1628 | 0 |
| Chopin Étude Op. 25 No. 1 | 2213 | 2213 | 2201 | 546 |
| **Total** | **9741** | **9739** | **9709** | **787** |

The nominal losses include Pathétique `n197` (69,965.250-69,978.271 ms)
and one of Bach `t2:n2` / `t3:n49`, pitch 62 on different channels at
tick 384. The old pitch-only command cannot distinguish the latter two.
In live Joplin, 92 distinct onset intervals collapse into other attacks'
blocks; `n60` should ring until 11,493.169 ms but is released at 11,389.2.
Velocity matched for the attacks that survived. Both profiles projected
9,741 key strokes and the same number of tile geometries, with written
edges matching to 0.000001 ms. These are projection checks, not a claim
that a physical screen displayed every frame. Separately a mounted Skia
Satie replay produced an on-screen chord link and a 1,992 ms audio command
for a 2,000 ms chord.

Local receipts: `test-results/concert-flow/before-3023c77/` (method,
summary, per-file dispatch, gates, event discrepancies, PCM and projection
traces), `test-results/concert-flow/baseline-chords/`, and
`test-results/contact/flow-before-3023c77/` (mounted CanvasKit stills).
These tests reproduce actual loss without needing a GPU stall, GC pause
or Android underrun. They neither establish nor rule out those additional
device effects. Route start, AudioTrack writes, acoustic latency, thermal
pressure and physical display timings remain unmeasured here.

## Follow-up: legal tempo extremes and same-tick releases

An additional private, two-track file exposed two independent reader
problems. These are **not** the cause of the losses in the original
Für Elise above.

1. The 480 PPQ file initially failed import: 37 of its 1,400 tempo
   events encode less than 60,000 microseconds per quarter. The first,
   33,333 at tick 64,800, is legal. The reader and storage contract had
   incorrectly applied a manual BPM limit to the unsigned three-byte
   file field. At `4f5815e` all tempo boundaries agree with integer
   tick integration to within 0.000000002 ms.
2. **Before fixing note pairing**, that revision scheduled only 6,365
   of 6,513 attacks. The parser explicitly discarded pairs whose release
   tick equalled the press tick, *before* resolving CC64. The first is
   `t2:n3476` at tick 1,600 (3,571.430 ms). The pedal was down from
   tick 1,442 to 2,401 (5,359.377 ms at pedal-up). A re-strike, `n3477`,
   also begins at 1,600 and lifts at 2,351. It is not a substitute for
   the missing voice. An independent ordered JDK reading finds **148**
   such pairs, **147** with positive pedal-only sounding time. The last
   kind of pair, without any sounding interval, still has two real edges:
   there is no sample between them and no reason to invent one.

The initial host oracle also excluded those 148 pairs. Comparing the
raw attack count to its paired rows exposed the shared assumption; a
clean replay of the smaller set was not a pass. The corrected comparison
must include the same-tick pairs in both readers, and distinguish only
genuinely unmatched source events from scheduler loss.

## Follow-up: held keys versus ringing strings

At `d865d4c`, all 735 private files imported, but the App piano preflight
refused four. The largest case had 1,183 overlapping gates under CC64
and only eight depressed keys. The other cases peaked at 855, 325 and
260 gates. This was an explicit refusal before playback, **not** four
failed imports or evidence that their note-ons were absent. The synth's
held level never fell to zero, so an open damper kept a mixer slot for
every re-strike, even over a very long passage.

A synthetic 1,177-strike file reproduced the refusal. Dropping CC64,
shortening the source gate, or recycling the oldest audible voice would
all hide the defect. A trial 5.5-second post-lift decay also left exposed
source activity with no string. The [revised mixer](MIDI_PLAYBACK_ARCHITECTURE.md)
instead separates controller release from the finite acoustic decay of
a lifted string. The [results](MIDI_PLAYBACK_TEST_RESULTS.md) distinguish
whole-library preflight from sample-by-sample replay.
