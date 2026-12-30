# From MIDI bytes to playing keys

The [diagnosis](MIDI_PLAYBACK_DIAGNOSIS.md) reproduces the losses on the old
path. The repair is for **Demo with App piano**, in both Learn and Concert.
Concert is a view, not the clock. Switching views must not replace a take.

## One score, two kinds of release

1. `src/music/midi.ts` reads the SMF track deltas at the file's PPQ. It
   retains source IDs, channel, track, velocity, start/end ticks, tempo,
   meter and controllers. A note-on with velocity zero is a key-up.
   Overlapping equal pitches within a track/channel pair FIFO. A program
   change does not silence or replace the app's one piano timbre.
2. `src/engine/timeline.ts` integrates each tempo segment from the
   previous segment's exact endpoint. File tempos accept the full positive
   three-byte range (1–16,777,215 microseconds per quarter), independently
   of the manual tempo stepper. A tempo override scales the map,
   not just its first tempo. Measure, track and hand filters operate
   before scheduling. MIDI Demo uses the file end, including intentional
   trailing rest, rather than extending a partial final measure to the
   next bar. A longer reviewed note still plays through its end. The
   assessment boundary is unchanged.
3. A lesson unison needs one physical answer. `playbackNotes` expands
   `selectedVoices` into **all** selected source instances. The ordered
   rows retain note ID, track ID, channel and source ticks when present,
   pitch, velocity, `startMs`, physical `endMs` and sounding `releaseMs`.
   The duration is `endMs - startMs`; only CC64 can defer the gate beyond
   key-up. `sustainedReleases` uses channel and event order, bounded by the
   selected section. Tiles and levers stop at key-up, not pedal-up.
4. A press and lift on the same tick remain a pair. A CC64 down **before**
   that lift can turn it into a sounding voice; one after it cannot.
   The roll shows a point in its own lane rather than a fabricated hold.
   A grade requires the onset but no hold proof for a zero-time key.
5. The private preload stores the original file unchanged. Its piano
   arrangement excludes GM percussion (channel 10) from **both** play
   and practice, without renumbering the other source notes or removing
   controllers. Raw SMF replay and preloaded piano replay therefore have
   different, explicitly counted denominators.

## Schedule once, render by sample

`PracticeTransport` sends one `PlaybackScore` through `createAudioPort`
when starting or resuming. `packScore` sorts a second index by sounding
release then row. Each row of the Float64 buffer contains six values:
pitch, velocity, onset, sounding release, the event index at this
**release rank**, and physical key-up. All three times are in score
milliseconds. The release index is a permutation, not the row's own ID.
The beat grid has a run per bar/tempo segment and an optional count-in.
`KeyflowAudioModule` copies the borrowed buffers before the call returns.
There is no per-note Expo round trip, timer refill window or second synth.

`AudioOutput` opens one low-latency-requested, mono PCM16 AudioTrack at
the route's sample rate. The dedicated writer owns `ScorePlayer`, `Synth`
and its reusable block (96–512 frames; default 192). It primes two blocks
or the available capacity before starting a score. Partial nonblocking
writes retry exactly the unwritten suffix. When full, only the producer
waits briefly; it never advances past unsent samples. Focus, route
creation, cancellation and cleanup are outside the mixer. No JS, React,
Skia, sort, per-note allocation or monitor acquisition in the render loop
of `ScorePlayer`.

`ScorePlayer` rounds **absolute** elapsed times to the nearest frame.
It renders up to the next attack, release, click, restoration or section
boundary, even inside a block. At a tie it releases old gates before new
attacks; all attacks at one frame start before the next sample is mixed.
The identity is `(generation, pass, row)`, never pitch. The row points back
to the complete source record. A scheduled row has a per-pass gate marker:
current pass for opened/restored, negative current pass for released.
Releases act on exactly that voice. An unpedalled instantaneous pair,
including one at the final tick, attacks then closes at that frame before
any sample is mixed. It leaves no decay voice behind. The piano has a velocity-sensitive
attack and natural 65 ms release, not an added hold to conceal gaps.

**Pedal resonance is not a second note-off.** A held key never times out.
For a key lifted under CC64, the synth multiplies the string's amplitude
by the cube of the fraction remaining in an eight-second decay from
key-up. Pedal-up still closes its gate at the exact source frame. If
pedal-up comes first, the normal release also applies. If the decay
reaches zero first, only the now-silent mixer slot is reusable. The
gate marker stays open until the original release row arrives; that row
does not look up the pitch or stop a newer strike. Seeking restores the
same age and gain, not another attack, and needs no oscillator for a
silent gate. The eight seconds describe this piano's envelope, not a
maximum note duration or a change to the file.

**Limits.** A plan holds 1–100,000 selected notes and up to 256 simultaneous
score voices **including release envelopes**. Both bridge and native plan
check overlap before starting the writer, using the earlier of release
plus 65 ms and key-up plus eight seconds. Instantaneous pairs occupy a
slot only for the edges. The first unsupported note is identified in the
preflight error; there is no quietest-voice replacement. At the route's
actual rate the writer checks that every positive gate and loop period span at least
one audio frame before mixing. A MIDI ending at tick zero has no playable
time interval; Demo explains this instead of padding it to a bar.
An unsupported plan fails explicitly, not via voice stealing, delayed
onsets or truncation. These are allocation limits, not a guarantee that a
particular device sustains this workload.

## Playback and display position

- The transport samples the unsigned, wrap-aware **played** frame counter.
  Route setup and prefill contribute no time. Count-in uses the entry
  tempo. Native clicks and toggles share the score's generation. JS may
  arrive after a whole note: its job is to read position, not issue that
  note. Silent display and graded input use the monotonic lesson clock;
  gated other-hand accompaniment is separate from scheduled Demo.
- Pausing a take first stops its route and captures its head. On focus
  loss, only the same generation can recover its last played position.
  A cancelled startup leaves no sounding or pressed keys. Subsequent
  generations reject stale controls. Demo measure seeks are made while paused.
  Resume skips expired instances and reconstructs **only** gates spanning
  entry, using their elapsed oscillator phase and envelope age, including
  pedal-only tails. An attack exactly at entry is not a restoration.
- At a loop boundary the previous pass ends, its tails are cleared and
  both index cursors restart without another count-in. Each boundary is
  rounded from the absolute period multiple; fractional frames do not
  accumulate into drift. At a natural end the last release can decay.
- `DemoKeys` projects pressed and sounding pitches from the selected
  rows. `usePlayhead` advances score milliseconds between samples, maps
  them back through the piecewise tempo map for the sheet cursor and
  freezes during startup/pause. `rollPage` selects sustained bodies,
  halos, trailing ink and upcoming notes on the display runtime. The
  independent `tileWindow` query is used in host playback audits.
  If React falls behind, `demoPage` refills scheduled key travel and
  contacts without moving the audio cursor. Simultaneous
  pitches keep individual bodies without a connecting line. Only
  decorative effects are budgeted. A missed physical display refresh
  cannot be replayed; the next frame represents the current position.

## Playing along and practicing a section

Concert Demo with App piano mixes live touch keys into the same output
without making them score rows, physical assessment input or saved
progress. The running score has a separate pool for all 128 touch pitches;
a finger cannot steal a scheduled voice or lift its same-pitch gate.
Paused touches use the live monitor while the score route is closed.
Locking the keyboard releases fingers and removes touch highlights, not
the score's own levers. The lock belongs to the take and survives pause,
resume and seek. Silent stays silent.

**Practice controls → Playback → Sustain** is a saved App piano setting,
off by default. It affects only notes the player sounds by touch or MIDI,
including touch while Concert Demo is paused. It never sends a pedal
event to the lesson: the real lift still ends the pressed highlight and
can fail a strict hold. Microphone, external sound and Silent do not
produce monitored piano notes. There is no separate free-play route.

The writer transfers each live lift to a separate decaying string. A new
press of the same pitch is a fresh attack. Turning the setting off damps
only those released strings; a held key, backing, click and a score's own
CC64 gates are independent. The command is bound to the running score
generation, or to the live monitor while paused or learning. A pause,
seek, loop boundary, keyboard lock or exit clears pedal voices, not the
preference. A Demo loop resets them on the audio boundary, not on a JS
poll. Up to 128 released strings can resonate concurrently, separate
from the 256 score slots and 128 touch keys. Beyond that a live lift gets
the normal release until space frees up; no score voice is taken. Unlike
a held key, each released string continues to decay below PCM audibility.

In Wait and Continuous, [ten-second jumps](LESSON_ENGINE.md#clock-and-transport)
use the current mapped position, including the Wait gate, not JS elapsed
time. A live jump settles only time already played, retires the old audio
and input generation, discards stale highlights and starts from the
destination. Both the tile and sheet cursors sample the new position.
Backing does not chase notes in the skipped interval. A paused jump
remains paused. Rewinding replaces grades for the replayed passage.

## Observability

`AudioMetrics.lastScore` reports generation, route rate, scheduled,
triggered, restored, released, peak voices, worst sample lateness, maximum
block render time and the track underrun counter when the writer exits.
`retiredResonances` counts strings that reached zero under an open pedal;
`silentRestores` is a subset of `restored`, not an attack or a missed note.
Debug builds log the summary under `KeyFlowPlayback`. For local release
measurements only, `-PkeyflowPlaybackMetrics=true` enables this summary,
live attack/sustain command counts and `KeyFlowTiles` when the number
of recorded Demo bodies changes (including overscan and the swept pitch
range, not screen pixels or every display frame).
The counters do not log MIDI bytes, titles or audio. A stopped pass may
contain queued future rows and rendered-but-not-played frames. Only
compare all four totals for a full
drain; check individual boundaries for cuts. A zero sample-index error
does **not** rule out a late device write, underrun or speaker latency.

`npm run test:midi` builds the Kotlin host and compares actual gate edges
and file-only PCM to an independent SMF reader. It accounts for raw
positive-velocity attacks before pairing, including same-tick notes and
separately identified unmatched events. See
`test-results/midi-playback/summary.json` and each `<name>.events.json`
for reference, per-generation rows, gates, visual identities and errors.
With an explicitly selected local test pack, `KEYFLOW_TEST_MIDI_ORDINALS`
accepts comma-separated one-based positions. The independent reader
receives the original bytes in memory; the host returns only an activity
mask and gate facts, not a saved private recording. `private-summary.json`
uses ordinal labels. No device or audio output is opened by these renders.
