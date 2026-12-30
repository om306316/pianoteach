# KeyFlow Android audio

`modules/keyflow-audio` contains the Android MIDI receiver, local synthesizer,
click and single-note microphone detector. Use an Android development build,
not Expo Go. There are no downloaded instruments, models or runtime services.
Host checks below do not establish device compatibility or latency.

## Boundary with the runtime

- `index.ts` exports `audio: AudioPort` and `audioAvailable: boolean`. The
  boolean means the native module loaded, **not** that any device, permission
  or input is available. Importing without native code is safe; calls needing
  it fail explicitly, and teardown is safe. There is no fallback clock or fake
  connection. `KeyflowAudio` uses [Expo autolinking](https://docs.expo.dev/modules/autolinking/) and the
  [Kotlin module DSL](https://docs.expo.dev/modules/module-api/) on SDK 59 /
  RN 0.89.1, not the [beta 2.0 API](https://docs.expo.dev/modules/v2/migrate/from-v1/).
- `nowMs()`, short playback commands and the bounded input drain are synchronous.
  Session changes and snapshots run on a control handler off the UI thread.
  The TS adapter shares one native input subscription across listeners and
  supplies unique event IDs and the shared `noteName` convention.
- Runtime subscribes to `onInput` and `onStatus` before reading `status()` and
  `devices()`. Inventory changes notify `onStatus` even if the selected port is
  unchanged; refresh `devices()` then. Snapshot reads do not emit events.
  `connect` and `startMicrophone` resolve only when open, reject on failure.
  Async loss/failure publishes the actual remaining state and actionable `error`.
- Runtime routes only the selected source straight to the lesson. It owns
  permission prompts, sound policy and transport; native code never grants
  credit or automatically echoes input. On blur, interruption or input loss,
  pause, clear held keys/pedal and `silence()`; stop capture on leaving its
  screen. Do not manufacture note-offs for scoring a disconnect.
- Use `System.nanoTime()` converted to fractional milliseconds for `nowMs()`,
  touch, lesson ticks and event comparisons. Preserve valid MIDI timestamps;
  use receipt time for missing/invalid ones and prevent backwards movement
  within a stream. Preserve packet order on ties. Apply latency calibration
  only in the evaluator. No Unix time, JS timer origin or suspend-inclusive clock.

## Keyboard session

1. Check `FEATURE_MIDI` and [MidiManager](https://developer.android.com/reference/android/media/midi/MidiManager).
   Without that capability `devices()` returns `[]`, `connect()` explains why,
   and microphone status remains usable. Use USB host/OTG and
   Android's MIDI driver, not raw USB access. On API 33+ list and register
   callbacks for `TRANSPORT_MIDI_BYTE_STREAM`; below 33 use `getDevices()` and
   the handler callback overload. Never interpret UMP as MIDI 1.0 bytes.
2. Enumerate, register one foreground `DeviceCallback`, then reconcile to
   cover hotplug races. Return device ID as a string, name, actual transport
   and `TYPE_OUTPUT` ports by **port number**, not array position. Prefer USB.
   Exposed Bluetooth MIDI ports work through the same inventory as USB.
   **Check paired Bluetooth devices** is a separate, explicit action. On
   Android 12+ it requests `BLUETOOTH_CONNECT` (Nearby devices); older versions
   use `BLUETOOTH` through API 30. It lists only bonded LE/dual-mode devices
   not already exposed, using temporary opaque IDs, not hardware addresses.
   No scanning, pairing, raw BLE packets, network or persisted device list.
3. Revalidate ID and port, asynchronously `openDevice`, then
   [openOutputPort](https://developer.android.com/reference/android/media/midi/MidiDevice)
   and connect a [MidiReceiver](https://developer.android.com/reference/android/media/midi/MidiReceiver).
   Only then publish `connected` and `port`. One session generation owns each
   open. Opening an existing port times out after five seconds. A user-selected
   paired candidate instead uses `MidiManager.openBluetoothDevice` and the
   first byte-stream output. Android may create a proxy for a non-instrument:
   the candidate remains unconfirmed until a decoded note or pedal arrives
   within 20 seconds. The user can cancel. A timeout, null device/port,
   replacement, removal or cancellation settles the pending call once.
   Leaving the port picker cancels an unconfirmed open, not a confirmed
   connection whose device list is still refreshing during onboarding.
   Late handles and stale events are discarded. Host lifecycle tests use
   local handles and do not establish that a physical keyboard works.
4. Disconnect the receiver, close port then device and reset parser/held state
   on teardown. Disconnect is idempotent. On unplug, report loss and keep
   watching while subscribed in foreground. Reconnect explicitly from a fresh
   list: IDs may change and identical device names are not identities.

### Stream decoding

Parse exactly `offset` through `offset + count` (exclusive) before the borrowed
buffer expires. Carry partial messages and channel running status across calls;
consume one data byte for program/channel pressure and two for other channel
messages. Ignore interleaved real-time bytes without disturbing framing.
System common and SysEx cancel running status; skip payloads without storing
them. Recover on the next valid status, discard orphan data, reset on flush.

Emit `note_on`, explicit `note_off` (retain release velocity) and zero-velocity
note-on as `note_off`, preserving channel 0–15, pitch and velocity 0–127.
MIDI confidence is 1. Track onset by channel and key for `durationMs` on
matched release. CC64 values at least 64 mean pedal down; emit changes per
channel without delaying physical releases. CC120/123 release that channel's
active keys; CC121 resets its pedal. Only musical transitions cross to JS.
Each source buffers at most 128 events and signals on empty-to-nonempty;
the adapter drains immediately, not on a render frame. Overflow invalidates
the affected session and reports an error instead of losing releases silently.

## Microphone (single notes only)

After an explicit runtime `RECORD_AUDIO` grant, recheck permission and foreground
state. Use [AudioRecord](https://developer.android.com/reference/android/media/AudioRecord)
on its own worker, mono PCM16, unprocessed if supported or voice recognition
otherwise. Try 16, 44.1 and 48 kHz and use the recorder's actual rate.
Read small hops into a reusable window. Anchor samples to
[TIMEBASE_MONOTONIC](https://developer.android.com/reference/android/media/AudioTimestamp)
when available, otherwise estimate the window center from read time.

`MicrophoneAudioSource` implements `AudioFrameSource`: `read(block)` fills
one reusable mono PCM16 hop at `sampleRate` and sets `endNs` to the end of
that block. It assembles short Android reads and stops on cancellation.
`forEachHop` clears the block on exit. The host-only `WavFixtureAudioSource`
uses the same interface, loop and `PitchStream.accept` call, with times from
the sample offset instead of Android. There is no fixture input in the app.

`PitchStream` uses roughly 64 ms windows, 12 ms hops and
[YIN](https://doi.org/10.1121/1.1458024) with an interpolated period minimum.
The search band is 55–2200 Hz, not the entire 88-key range. Map to the
nearest semitone at A4 = 440 Hz. Use bounded periodicity confidence
(not an accuracy probability) and level-derived velocity (not key pressure).
An attack requires three consecutive frames of the same rounded pitch.
A periodic room tone can score highly in YIN even when nobody is playing,
so the detector also checks the change in DC-removed RMS (PCM16 units):

- At 512 RMS (about -36 dBFS) and above, confidence must reach 0.82.
  No level jump is required, allowing strong legato pitch changes.
- Below 512, require confidence 0.90, at least 65 RMS, and at least 2.2
  times the estimated room floor. A doubling relative to six hops earlier
  (about 72 ms) at or above 65 RMS opens an eight-hop window for the pitch
  to settle. Each qualifying rise renews that window.
- The detector retains six level values and one floor estimate per stream.
  It initializes from the first full window, capped at 192 RMS (zero for
  a strong start). It moves 16% toward the capped level per idle hop and
  35% toward lower levels. A rise, held note or strong input cannot raise
  the floor. An existing soft tone at startup or a soft legato change
  without a distinct rise may go undetected.

Holding requires confidence 0.65 and at least the larger of 32 RMS and
1.5 times the room floor. A 45 ms dropout tolerance limits retriggers.
An expired dropout is released before evaluating even a return of the
same pitch. A stable change emits `note_off` before the next onset.
`durationMs` estimates audible sustain, **not** physical key length. Harmonics,
overlaps, quiet decays, room noise and speaker bleed can cause mistakes.
Use MIDI for chords. App playback and clicks are muted during microphone
practice. If Android backgrounds KeyFlow for the permission dialog, tap
**Test microphone** or **Play** again on return. Granting permission alone
does not restart an interrupted recording.
Permission failures, Android silencing (API 29+) and read errors surface to
the caller. No PCM goes to JS, files, logs, sync or uploads.

**Diagnosing zero notes.** In **Instruments → Microphone → Test microphone**,
the test listener attaches before capture. Only while the focused test is
listening, the UI reads the native detector's snapshot every 400 ms. It
distinguishes initial wait, stalled frames (over 1.5 s), digital silence,
signal below the minimum attack level, sound without a stable note, detected
attacks without a received event and delivered notes. The level and session
peak are DC-removed RMS in dBFS (display floor -96), not acoustic SPL. The
peak and detector counters reset with each recorder. They do not grade
notes. Check level before concluding that a missing pitch is a detector
error; a permission grant or an active recorder does not prove audibility.

`node tools/testing/native.mjs all` includes a deterministic 16 kHz
regression with one minute of drifting hum, octave changes, slow swells
and noise bursts (peak window RMS -39 dBFS). It requires no idle attacks,
then seven balanced single notes over the continuing hum, including two
quiet attacks and a repeat. Separate tests cover quiet strikes from MIDI
34 to 96 at 16, 44.1 and 48 kHz. These are generated signals, not captured
room audio or a measurement of recognition accuracy on a device.

## Playback and cleanup

Use one streaming [AudioTrack](https://developer.android.com/reference/android/media/AudioTrack.Builder)
at the route's native rate, requesting low latency on API 26+ (not guaranteed).
An audio worker mixes up to 256 velocity-sensitive score voices in reusable
blocks, with soft limiting, a 3 ms attack and a 65 ms release. Positive
`durationMs` auto-releases; zero holds until
`stop(note)` or `silence()`. A separate click voice supports accents even
when piano monitoring is off. `silence()` invalidates the generation, including
any queued sound.

**App piano Demo** submits the entire selected score before playback, not
per-note commands from a timer. A native sample clock drives independent attack
and release cursors, including the click grid. The transport reads the played
head, not the number of frames buffered. See the [playback architecture](MIDI_PLAYBACK_ARCHITECTURE.md)
for preflight, seek, loop and interruption behavior.

**Hear other hand** uses positive-duration `playBacking` commands, not
learner note-ons. `PianoCommands` queues up to 1,024 live commands in order,
without coalescing by pitch. An overflow reports an error. The synth can
mix a played key and its accompaniment at the same pitch; a release or
reattack affects only that owner. A loop releases
its voices with `stopBacking()` without interrupting the player's chord.
Pausing or leaving silences both owners. The [host mixer check](../modules/keyflow-audio/test/AudioHostTest.kt)
compares the surviving owner's PCM with a solo render, including under
voice pressure. This does not test a device speaker or routing.

Request [audio focus](https://developer.android.com/media/optimize/audio-focus)
for playback; report interruptions. On activity background/destroy or module
destruction, invalidate pending work, stop capture/playback, release focus,
close MIDI and unregister callbacks. A late module checks the React activity's
current lifecycle on the main thread, without overriding subsequent lifecycle
events. Foreground refreshes inventory but does not restart capture or reopen
ports. Releasing the last input listener stops recording.

Revisit [Oboe](https://developer.android.com/games/sdk/oboe/low-latency-audio)
if hardware latency or underruns warrant C++/JNI and NDK validation. It offers
AAudio callbacks and device workarounds. Defer [ONNX Runtime Mobile](https://onnxruntime.ai/docs/tutorials/mobile/):
no licensed, validated pitch model or measured accuracy, memory and latency
advantage over the on-device baseline.

## Reproducing the host checks

Run from the repository root with `kotlinc` and a JDK on PATH (tested with
Kotlin 2.5 and JDK 21). Include debug **core** for the separate MIDI pipe
entry point; select the audio suite by class name, not `java -jar`.

```powershell
$m = 'modules\keyflow-audio'
$src = "$m\android\src\main\java\expo\modules\keyflowaudio"
$debugCore = "$m\android\src\debug\java\expo\modules\keyflowaudio\core"
$jar = 'test-results\.host\keyflow-host.jar'
$main = 'expo.modules.keyflowaudio.test.AudioHostTestKt'
New-Item -ItemType Directory -Force 'test-results\.host' | Out-Null
kotlinc "$src\core" $debugCore "$m\test" -Werror -include-runtime -d $jar
if ($LASTEXITCODE) { throw 'Host compilation failed' }
java -cp $jar $main
```

The no-argument run prints `KEYFLOW_RESULT ` followed by JSON for parser,
buffer, pitch, hysteresis, synth, individual WAVs and a monophonic summary.
Failures produce `FAIL` records and a nonzero exit. The [test runner](TESTING_INFRASTRUCTURE.md)
adds host and log details. For TS and native discovery with app tooling installed:

```powershell
.\node_modules\.bin\tsx.cmd --test "$m\src\bridge.test.ts"
.\node_modules\.bin\eslint.cmd $m
.\node_modules\.bin\tsc.cmd --ignoreConfig --noEmit --strict --noImplicitReturns `
  --noFallthroughCasesInSwitch --esModuleInterop --skipLibCheck --target esnext `
  --module preserve --moduleResolution bundler --customConditions react-native --types node `
  "$m\index.ts" "$m\src\native.android.ts" "$m\src\bridge.test.ts"
.\node_modules\.bin\expo-modules-autolinking.cmd resolve --platform android --json
```

The microphone source also compiled against a host `android-all.jar`.
This optional check does not build or run Android:

```powershell
kotlinc "$src\core" "$src\Microphone.kt" "$src\AudioMetrics.kt" `
  -classpath $env:ANDROID_ALL_JAR -Werror -d 'test-results\.host\mic-check.jar'
```

### Synthetic WAV regression

The [CC0 fixtures](../tests/fixtures/audio/LICENSE.txt) are original test
signals, not recordings or app assets. The [schedule](../tests/fixtures/expected/audio.txt)
specifies sample rate, file length, uniform noise peak and
`MIDI:startMs:durationMs:gain` per tone. Gain scales the harmonic envelope
before mixing; it is not measured sound pressure. Rebuild the checked-in
WAVs with `python tests\fixtures\audio\generate.py` (standard library only).
The generator uses neither the app synth nor the detector. JVM tests read
the actual WAV bytes with Java Sound, validate rate, length and levels, and
pad only the last partial hop with zeros.

- Fourteen clips cover isolated C4/D4/E4/G4/A4, three C4 levels, short and
  long holds, a five-note phrase including gapless changes, repeated C4,
  silence, noise alone and noisy A4. Each detected attack can match one
  unused target of the same MIDI pitch within 60 ms in that file. Unmatched
  detections count as FP and unused targets as FN. A wrong pitch counts as
  both, verified by intentionally labeling C4 as D4 in an isolated run.
  Each matched duration must be within 72 ms. These deterministic regression
  tolerances allow for the window and hop; they are not device targets.
- The summary reports hits per scheduled note, onset confidence, onset and
  duration mean absolute error, and timing distributions. **Decision delay**
  is the end of the hop emitting `note_on` minus scheduled onset, not the
  backdated event timestamp. **Host processing** times `PitchStream.accept`
  and its callback with `System.nanoTime` on every hop, including silence.
  It excludes WAV decoding, audio I/O, JS and drawing. Median and p95 use
  nearest rank. JVM scheduling and warm-up affect these measurements.
- A fifteenth WAV mixes C4 and G4. Only balanced single-voice output is
  checked, **not chord recognition**. It produced a spurious C3 with high
  confidence, illustrating why polyphony is unsupported. This clip is
  excluded from the monophonic totals. Fixture hits do not estimate live
  recognition accuracy. Neither emulator microphone passthrough nor physical
  capture, permission handling or room acoustics are exercised here.

### PCM through Wait for Me

The [mounted practice test](../src/visuals/practice.ui.test.tsx) runs
one continuous Kotlin `PitchStream` per input, including the gaps. The
[JVM adapter](../modules/keyflow-audio/test/PcmPipe.kt) drains the production
`InputBuffer` on its ready signal and serializes `Input.payload()`. The host
clock advances to the end of each hop, **not** the earlier timestamp of a
detected note. Only nonempty drains wake `createAudioPort`. The detector
and bridge receive no expected pitches. `PracticeTransport` evaluates
only the detected events against the normal validation lesson.

The default 16 kHz sequence starts with `silence.wav` and `noise.wav`,
then plays the D4 part of `phrase.wav` (420-840 ms), silence, C4, quiet C4,
the same D4 excerpt, silence, E4 (840-1200 ms), silence and G4. The test
checks the locked tile at the strike line, the cue, held keys and progress
after real detections. An observer stays attached for the final key-up
after `PracticeTransport` finishes on the G4 attack. See the
[host command](TESTING_INFRASTRUCTURE.md#run-the-lab). This is not the WAV
importer, Android `AudioRecord`, real-time bridge scheduling or GPU drawing.

For the **optional** independent comparison, use the University of Iowa
[Steinway B recordings](https://theremin.music.uiowa.edu/MISpiano.html)
by Evan Mazunik under the [studio's reuse terms](https://theremin.music.uiowa.edu/MIS.html).
Keep them local, outside the app and CI. From each `Piano.mf.<note>.aiff`,
take the first 52,920 stereo frames, including the initial quiet portion.
At the original 44,100 Hz, average the signed 16-bit channels, rounding
down. Begin with 21,168 zero frames, then append **D4, C4, C4, D4, E4, G4**
with 15,876 zero frames after each clip. No tuning, normalization or
resampling. Write a standard 44-byte-header mono PCM16 WAV (433,944 frames)
to `test-results/acoustic/steinway.wav`. With `KEYFLOW_STEINWAY=1` and
the JVM enabled, the test requires SHA-256
`08c92604745654eab29acee4e3ec38ed68ffe3f1df93399b4df4066874d6a449`
and runs the same assertions. These are separated excerpts of four
individual notes, not a recorded performance or a polyphonic test.

### Phase 6: optional CC0 acoustic recording

This is a separate local JVM check, not a synthetic fixture or an Android
microphone test. [Versilian Studios](https://versilian-studios.com/vcsl/)
lists the recorded Kawai grand in its Versilian Community Sample Library.
Both the [publisher's repository](https://github.com/sgossner/VCSL/blob/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/README.md)
and its [CC0 1.0 Universal license](https://github.com/sgossner/VCSL/blob/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/LICENSE)
cover the bank. No external audio is bundled. The only download is one
805,560-byte isolated sustain, SHA-256
`b668befa5fe6f9b547523de070955148f8367c64315eac5f327744fe34761f16`.

Despite `A5` in the file name, the [publisher's SFZ mapping](https://github.com/sgossner/VCSL/blob/dfcf4a4918771eee884b96ad4493de82ef84daf6/Chordophones/Zithers/Grand%20Piano%2C%20Kawai.sfz#L1252-L1253)
sets `pitch_keycenter=93`: **A6** in KeyFlow's middle-C-is-C4 convention.
The raw and mapped versions share the same audio blob. Independently, a
Hann-windowed spectrum of 50–550 ms peaked near 1,757 Hz around the nominal
1,760 Hz. The test uses the published MIDI key, not an inferred target.

With `$m`, `$src` and `$debugCore` set as above, run from the repository root:

```powershell
$dir = 'test-results\acoustic'
New-Item -ItemType Directory -Force $dir | Out-Null
$name = 'GPiano_sus_A5_v3_rr1_Player.wav'
$base = 'https://raw.githubusercontent.com/sgossner/VCSL/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e'
if (!(Test-Path -LiteralPath "$dir\$name")) {
  curl.exe --fail --silent --show-error --max-time 30 --max-filesize 805560 `
    --output "$dir\$name" "$base/Chordophones/Zithers/Grand%20Piano%2C%20Kawai/Sustains/$name"
  if ($LASTEXITCODE) { throw 'Recording download failed' }
}
$acousticJar = "$dir\acoustic-check.jar"
kotlinc "$src\core" $debugCore "$m\test" -Werror -include-runtime -d $acousticJar
if ($LASTEXITCODE) { throw 'Acoustic test compilation failed' }
java -cp $acousticJar expo.modules.keyflowaudio.test.AcousticPianoTest
```

The test verifies length and SHA-256 before decoding; a one-byte change
failed the integrity check. It averages the stereo channels, preserves all
201,379 frames at 44.1 kHz, and sends them through `PitchStream` without
applying SFZ gain, offsets or tuning. The run emitted exactly one MIDI 93
attack at 40.11 ms (confidence 0.965) and release at 881.38 ms. These are
file-relative estimates, not measured latency. The bank does not annotate
key duration or acoustic onset. One edited studio note cannot establish
accuracy in a room, with another piano or across dynamics.

The opt-in test writes `test-results\logs\external-acoustic.json` separately
from the 15 synthetic cases. The report collector imports this saved evidence
until removed. Neither the app nor the normal host suite fetches the sample.

### Optional raw PCM probe

`java -cp $jar $main --pcm16` accepts raw 16 kHz mono signed little-endian
PCM on stdin and prints individual events rather than running the suite.
The probe used [University of Iowa recordings](https://theremin.music.uiowa.edu/MISpiano.html)
by Evan Mazunik on a Steinway B, under the [studio's reuse terms](https://theremin.music.uiowa.edu/MIS.html).
None of those recordings are distributed. The first 1.6 seconds of `Piano.mf.<note>.aiff`
for C2, E3, C4, G4, A4, C6 and C7 were downmixed equally and resampled from
44.1 kHz in memory. A C6 decay initially retriggered; the separate sustain
energy gate fixed it. Each excerpt then produced one onset at its labeled
pitch. On the full 29.984 s A4 clip the detector emitted one onset at 232 ms
and one release at 3016 ms. These are offsets from the file start, not latency
measurements or annotated key times. These smoke checks include a tuning
example; they are not a blind accuracy or microphone test.

## Remaining acceptance gates

See the [integration log](../DEVELOPMENT_STATUS.md) for Android build/install evidence. Exercise both
pre-33 and newer configurations where possible: USB chords, pedal, unplug
during open/hold, replacement, timeout, reconnect, BLE visibility/loss,
late activity subscription, permission denial, no-MIDI handset, background
and focus interruptions. Verify pitch, noise rejection and audible release
on a physical piano. Measure callback-to-JS age separately from physical
onset-to-feedback, reporting sample counts, median and p95 by device/route.
The native-only `KeyflowAudio.diagnostics()` returns process counters for
timestamp repairs, input overflows, output underruns on track release and
cleanup failures. MIDI under 30 ms and microphone under 250 ms are targets,
not measurements.
