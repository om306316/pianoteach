# MIDI lab

Use an Android **debug** client with the development JS bundle, not Expo Go.
The release source set registers no lab methods. The simulation classes,
service, manifest entry and device XML live only in the debug source set;
the JVM command-line adapter lives outside the Android source sets.

Open **Settings → Developer tools**, select the route and connect. **Start**
resets the ungraded phrase; **Disconnect** stops sending and closes the test
route. On a wide display, **Inspector** returns its space to the instrument
without disconnecting, changing velocity or restarting. On a phone, use the
sliders button. Learn and Concert are local to this instrument, not a change
to the learner's saved look.

The monitor counts received events and submitted packets independently.
Open **Event history** for the last 80 rows in either stream. A single
packet can contain several events or none. Closing the history or the
inspector does not clear the buffers. **Clear event history** resets both
streams and totals, not the current gate. Velocity stays above the scrolling
commands; the manual note, channel, pedal, bend, sequence and burst controls
remain available below validation.

## What each route tests

The transport boundary is in Kotlin because Android owns the ports and
borrows the incoming buffers. `core/MidiTransport.kt` gives each connection
one `MidiStream` and a generation-scoped subscription to `InputBuffer`.
An open failure or disconnect invalidates that subscription before releasing
the receiver. Late bytes cannot enter a later lesson. TypeScript consumes
`AudioPort.onInput` rather than parsing a second copy of the bytes.

- **Hardware** uses `RealMidiTransport` in `MidiInput.kt` to subscribe to
  an Android MIDI device's output port. Only a successful
  ordinary connection reports `connected` and `port`. This is the path for
  [physical acceptance](TESTING_STRATEGY.md), including cable loss and latency.
- **Virtual** uses `VirtualMidiTransport` in the debug `MidiSession.kt`.
  It opens the private `KeyFlow MIDI Lab` device via `MidiManager`.
  It sends bytes into Android input port 0. A `MidiDeviceService` echoes the
  original bytes and timestamp to output port 0, which drives the **same**
  `MidiReceiver` as hardware. The service requires
  `android.permission.BIND_MIDI_DEVICE_SERVICE` for system binding. Device
  metadata sets `private="true"` (same UID); the lab port is excluded from
  the normal device picker and connection API.
- **Fake** bypasses Android MIDI, not the parser. `FakeMidiTransport` feeds
  production `MidiStream` and `InputBuffer`, both on Android and in the JVM
  adapter. It works without the Android MIDI feature.

Both Android lab routes use `System.nanoTime()` at send time and the ordinary
`onInputReady` → `readInput()` drain. No parallel note listener or test-only
grading path is required. A lab session reports only `simulation: "fake"` or
`simulation: "virtual"` once ready, **never** `connected` or `port`.

## Native promises

1. Stop microphone capture, disconnect any live or opening MIDI device and
   subscribe through `audio.onInput` in the foreground. Keep the subscription
   for the session. Observe `onStatus` or query `status()` for the route.
2. Await `startSimulation("virtual")` or `startSimulation("fake")`. The
   virtual route requires Android MIDI 1.0 byte streams, not UMP. Missing
   MIDI support, missing private device, failed ports or an open timeout
   reject the promise. Native code never silently switches to fake. The
   normal open timeout is five seconds; cancel a pending open with
   `stopSimulation()` before explicitly choosing another route.
3. Await `sendSimulation(bytes)` for each packet: 1–4096 integers from 0 to
   255. Resolution indicates submission, not receipt or a rendered frame.
   Allow the normal drain to deliver events before stopping. For example,
   send `[144,60,100]`, wait 300 ms, then `[144,60,0]` for middle C. Channel,
   running status, repetitions, split messages, CC64 and unsupported bytes
   all go through the [production parser](AUDIO_ENGINE.md). Pitch bend
   `[224,0,64]` does not generate a note.
4. Await `stopSimulation()` in cleanup. It is safe to repeat and does not
   disconnect a regular MIDI device. Live MIDI and microphone starts are
   blocked during simulation. Removal, input-listener loss, backgrounding,
   send failure and queue overflow end the lab session and discard pending
   input. Restart explicitly; no release notes are invented.

For an authorized test target, check `adb shell pm list features` for
`android.software.midi` and inspect `adb shell dumpsys midi` where available.
These checks do not prove delivery. Verify the reported route and actual
press/release events, then background the app while holding a key and confirm
that returning requires a fresh start. Record an unavailable virtual route
separately from any fake result.

## Standalone JVM check

Run from the repository root in PowerShell with a JDK and `kotlinc` on PATH.
This subset needs no Android SDK, Gradle, emulator, or external JSON library.

```powershell
$src = 'modules\keyflow-audio\android\src'
$core = 'java\expo\modules\keyflowaudio\core'
$files = (Get-Item "$src\main\$core\Input.kt", "$src\main\$core\MidiStream.kt", "$src\main\$core\MidiTransport.kt",
  "$src\debug\$core\FakeMidiTransport.kt", 'modules\keyflow-audio\test\MidiPipe.kt').FullName
$jar = '.\keyflow-midi-check.jar'
if (Test-Path $jar) { throw 'Choose an unused jar name.' }
try {
  kotlinc @files -include-runtime -d $jar
  if ($LASTEXITCODE) { throw 'Kotlin compilation failed.' }
  '1000 144 60 100', '1300 60 0', 'disconnect', '1400 144 62 80',
    'connect', '1500 62 0' | java -cp $jar expo.modules.keyflowaudio.test.MidiPipeKt
} finally {
  if (Test-Path $jar) { Remove-Item $jar }
}
```

The pipe starts connected. Each stdin line contains a nonnegative integer
timestamp in **milliseconds** followed by decimal unsigned bytes, or the word
`connect` or `disconnect`. Each line produces exactly one JSON array of
`Input.payload()` maps on stdout. The example yields a note-on, a note-off
with `durationMs: 300`, then four `[]` lines. A fresh connection forgets
running status, held notes, pedals and the preceding clock. Disconnected
packets, malformed envelopes and packets without emitted events yield `[]`.
Overflow beyond 128 pending events discards the batch and requires `connect`.
The host clock is supplied, not slept; this does not measure latency.

## Platform references

Android documents [device discovery and byte-stream selection](https://developer.android.com/reference/android/media/midi/MidiManager),
[input/output direction](https://developer.android.com/reference/android/media/midi/MidiDevice),
[virtual service registration](https://developer.android.com/reference/android/media/midi/MidiDeviceService)
and [receiver timestamps](https://developer.android.com/reference/android/media/midi/MidiReceiver).
The [Android MIDI service source](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/midi/java/com/android/server/midi/MidiService.java)
shows the binding permission and private-device metadata checks.
