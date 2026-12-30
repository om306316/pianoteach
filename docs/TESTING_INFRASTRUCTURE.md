# KeyFlow: repeatable verification

The learner and the laboratory share one parser, input normalizer, evaluator
and renderer. A passing test is evidence for the boundary it crossed, not
the next one. The [device checklist](TESTING_STRATEGY.md) remains separate.

## Ownership and interfaces

The integration lead owns dependencies, the developer screen, app wiring,
native test launcher, CI and the final build. Seven testing roles extend the
implementation lanes without creating a second app:

1. Test architecture: `tools/testing/run.mjs` and report collection.
2. Android environment: `tools/android/emulator.mjs`, SDK/image capability,
   opt-in deployment to a disposable emulator and startup checks.
3. MIDI: `modules/keyflow-audio` MIDI sources, Android debug service,
   test-only JVM packet ingress. Never simulate a `connected` hardware port.
4. Music engine: `src/engine` and deterministic acceptance cases.
5. Audio: native microphone, pitch tests, `tests/fixtures/audio` and waveform truth.
6. UI: `tools/android/flows.mjs` for A-F, plus component and geometry tests.
7. Independent QA: `tests` integration, regression and final audit. Music
   owns the MIDI, XML, PDF and corresponding truth files under `tests/fixtures`.

**Three MIDI paths.** `MidiTransport` attaches one fresh production
`MidiStream` to a generation of `InputBuffer` for each connection. Hardware
and private loopback use the same Android `MidiReceiver`. Fake replaces
packet delivery, not decoding. The [native adapters](MIDI_LAB.md) invalidate
the stream even when only one of two required ports opened. This keeps
late packets out of a later lesson. Debug-only `startSimulation("virtual" | "fake")`,
`sendSimulation(bytes: number[])` and `stopSimulation()` return promises.
Virtual sends MIDI 1.0 bytes through `MidiDeviceService` and Android's port;
fake injects at parser ingress. `DeviceStatus.simulation` is distinct from
`connected`. Both are isolated from real connections, stop on interruption,
and use the production `readInput` drain. Only a debug client and a development
JS bundle can start them. The host adapter replays timestamped packet lines
through that same Kotlin parser and buffer into `createAudioPort`, then
`PracticeTransport` and `PracticeStage`. The test lesson is **KeyFlow MIDI
Validation**, 100 BPM, four quarter notes (60, 62, 64, 67). No direct edits
to tiles, keys, grades or the student's library from a simulator.

**What the button test proves.** `src/dev/MidiLab.ui.test.tsx` presses the
real controls, saves the timestamped byte packets and checks that sending
alone has not earned credit. It passes that transcript to the Kotlin JVM
pipe, then delivers the resulting drains to the production bridge. A wrong
D4 leaves C4 waiting. The test checks every subsequent cue, remaining tile
count, held-key indicator, note-off log and completion at G4. Skia drawing
and Expo notifications are host doubles, not Android pixels or port traffic.
The separate SQLite replay saves a completed graded run; the simulator
screen itself deliberately does not write learner history.

**Microphone replay.** Actual PCM16 hops go through `PitchStream`, the
native input buffer and the production JS bridge into the practice
transport and mounted stage. Silence and noise precede a wrong D4; a
repeated C4 tests the next locked target. The default input uses only
original fixtures. The [optional Steinway replay](AUDIO_ENGINE.md#pcm-through-wait-for-me)
uses locally prepared recordings, never a download during the test. Neither
path injects note names or measures physical microphone accuracy.

### External USB exercises

In a development build, choose
MIDI and connect the intended Android USB input port, with microphone and
simulation off. In Instruments, select **USB checks > warmup** for the wrong-D4
and C4-D4-E4-G4 check. Use Back between studies, not a new Android VIEW
intent: a foreground transition closes MIDI. Other selections are `harmony` (intervals,
inversions and sevenths), `retry` (incomplete or mistimed chords), `holds`
(strict duration and pedal), `motion` (arpeggios, repeats and syncopation)
and `hands` (overlapping bass and harmony). They use the ordinary practice
transport, silent output and a two-beat count-in. **Not saved** means no
learner checkpoint or grade. Only the focused exercise records a bounded
development trace of received MIDI and evaluator transitions (`KFTAB`).
Keep it private. These scores do not send notes; verify input against the
sender, not just the port name. A laptop sending to a tablet in peripheral
mode does not verify a keyboard on a USB host adapter.

### Test boundaries

Pure tests use `tsx` and Node's test runner. SQLite
uses production migrations with Node's disposable SQLite adapter. Jest Expo
and React Native Testing Library drive native components, with platform I/O
and drawing isolated. A host Kotlin jar exercises production parsers and
sample analysis without requiring Android framework mocks. Audio fixtures
are PCM, not a list of pitch detections. The combined run targets only a
dedicated test emulator. A [separate USB command](ANDROID_FLOWS.md#authorized-usb-test-phone)
requires an explicitly authorized and unlocked test phone. Capture images
only from the actual running app.

**Mounted repertoire preflight.** Run
`npm run test:ui -- --runInBand --runTestsByPath tests/library-practice.ui.test.tsx`.
The test parses the packaged score bytes, seeds a disposable SQLite library,
then uses Search, piece details, hand selection and Wait for Me. A silent
test port replays the file's notes, not the evaluator's expected answers.
It checks the opening cues, incomplete Canon chord, completion, listener
cleanup and reloaded grades for three Canon arrangements and Bach BWV 846.
This exercises saved pieces, not yet the bundled catalogue cards or Android
MIDI delivery.

**Reports.** `test-results/summary.json` and `summary.md` must distinguish
`PASS`, `FAIL`, `SKIP`, `NOT RUN`, and `REQUIRES PHYSICAL HARDWARE`.
Record name, category, method, input, expected, actual, environment, status,
log, optional screenshot and error. Scripts can emit individual test records
as a line prefixed `KEYFLOW_RESULT ` then JSON with those fields. The runner
supplies the host and log path. Keep executable products, raw logs,
coverage, screenshots and measurements out of version control.

## Tool selection

Use the existing MIT-licensed Expo SDK 59 toolchain. `jest-expo` 59.0.2,
Jest 30.5.2, `@react-native/jest-preset` 0.89.1 and
`@testing-library/react-native` 14.1.1 with `test-renderer` 1.3.0 match the
[Expo workflow](https://docs.expo.dev/develop/unit-testing/) and installed
React Native. `tsx` 4.23.16 loads TypeScript on the Node host. Neither suite
ships in the application. No new runtime dependency for tests.

- [Android SDK emulator](https://developer.android.com/studio/run/emulator-acceleration)
  and [ADB](https://developer.android.com/tools/adb) provide the real Android
  target and device logs. Check host support, acceleration, guest ABI and
  `android.software.midi` separately. An ARM64 system image alone does not
  establish Windows ARM64 emulator support.
- [UI Automator](https://developer.android.com/training/testing/other-components/ui-automator)
  can cross into the document picker. [Espresso](https://developer.android.com/training/testing/espresso)
  requires additional test instrumentation and idling integration for React
  Native. [Maestro](https://docs.maestro.dev/get-started/what-is-maestro)
  is also cross-app, but adds a separate CLI/runtime. Prefer the installed SDK
  and accessibility hierarchy for the small, controlled test device.
- Android's platform [MIDI service](https://developer.android.com/reference/android/media/midi/MidiDeviceService)
  has been available since API 23. See [Android's MIDI test procedure](https://source.android.com/docs/core/audio/midi_test).
  Archived samples are reference material, not shipped dependencies.
- Capture, YIN-based detection and the alternatives considered are described
  in [Audio](AUDIO_ENGINE.md). [Emulator controls](https://developer.android.com/studio/run/emulator-extended-controls)
  can opt into a host microphone on supported hosts. A WAV never establishes
  Android permission, microphone calibration or room accuracy.
- Host CPU, heap and latency distributions describe software, not onset to
  pixels. Use Android frame timelines and system traces for device results;
  [HWUI profiling](https://developer.android.com/topic/performance/rendering/inspect-gpu-rendering)
  alone is not an end-to-end Skia or audio latency measurement.

## Run the lab

Use [the root setup](../README.md#run-without-a-phone) first. `npm run test:all`
discovers the suites and runs independent stages even if one fails. It does
not compile or install an APK, download an instrument, turn on the microphone,
start a remote build or submit private material. A dedicated emulator can be
selected explicitly for deployment after building. Raw artifacts stay in
the ignored `test-results` directory.

| Command | Boundary |
| --- | --- |
| `npm test` | Node tests: units, integration, storage, lesson, import, bridge, offline [repertoire verification](../content/README.md#workflow) and test utilities |
| `npm run test:unit` / `npm run test:integration` | Separately select source/module tests or cross-module host cases including `tools/content/*.test.ts` |
| `npm run test:music` | Music files, score contracts, engine, review transforms and visual mappings |
| `npm run test:midi` | Compile Kotlin; play timestamped packets into the production bridge and evaluator; verify SQLite completion |
| `npm run test:audio` | JVM parser, synth and scheduled PCM waveforms plus the separate TypeScript melody importer |
| `npm run test:ui` | Jest Expo / React Native Testing Library; Kotlin MIDI and PCM replays require the compiled host jar below |
| `npm run test:performance` | Parser, evaluator, simulated hour, dense files, repeat imports and repeated component navigation |
| `npm run test:apk` | Require both existing APKs; check signatures, application IDs, ABIs, optional hardware, disabled backup, launcher splash links, DEX, resources and release Hermes |
| `npm run android:check` | Read-only inventory, acceleration and guest capability checks |
| `npm run test:android` | Opt-in development build install, launch and [A-F journeys](ANDROID_FLOWS.md) on the explicitly selected disposable AVD |
| `npm run test:all` | TypeScript, ESLint, all host suites, coverage, optional evidence, existing APK inspection and Android preflight |
| `npm run test:report` | Reassemble the saved runner output and external records; **does not rerun tests** |

PowerShell example for the full report with compiled artifacts:

```powershell
$env:KEYFLOW_REQUIRE_NATIVE = '1'
$env:KEYFLOW_REQUIRE_APKS = '1'
npm run test:all
```

Without those settings, unavailable Java/Kotlin or missing APKs are skipped.
A compiler or test failure is never converted to a skip. The host compiler
looks for a JDK and the unpacked Kotlin CLI, not an Android device. Use
`JAVA_HOME` and `KOTLIN_HOME`, `%USERPROFILE%\.keyflow\jdk` and `kotlinc`
or PATH. Python with Pillow runs the isolated worker tests. No Audiveris
installation or service is needed for them.

The combined command compiles and runs Kotlin before Jest. It enables the
MIDI button and PCM replays only after native checks pass. To isolate them during
development, compile the jar before setting the readiness flag:

```powershell
node .\tools\testing\native.mjs all
if ($LASTEXITCODE) { throw 'Host Kotlin tests did not pass' }
$env:KEYFLOW_JVM_READY = '1'
try {
  npm run test:ui -- --runInBand --runTestsByPath .\src\dev\MidiLab.ui.test.tsx .\src\visuals\practice.ui.test.tsx
} finally {
  Remove-Item Env:KEYFLOW_JVM_READY
}
```

**Device opt-in.** Only on a [compatible host](ANDROID_EMULATOR.md), prepare
`KeyFlow_Test`, build its matching ABI, start this project's Metro on port
8081, then set `KEYFLOW_EMULATOR_SERIAL=emulator-5554` (or the actual selected
serial) and `KEYFLOW_DEPLOY=1` before `npm run test:all`. The collector requires
verified boot, install and foreground launch before it runs the UI flows.
Label every Android result by the actual input route, even if a working fake
route followed an unavailable virtual port. Real hardware is always separate.

**Optional real fixtures.** After following the [recording download](AUDIO_ENGINE.md#phase-6-optional-cc0-acoustic-recording)
and [private OMR prerequisites](MUSIC_IMPORT_AND_OMR.md#reproduction), add only
the options needed to the same shell. Use a local TLS certificate valid for
127.0.0.1 and a private key **outside the checkout and logs**. The two
historical inputs are optional; the evaluator checks their SHA-256 values.

```powershell
$env:KEYFLOW_ACOUSTIC = '1'       # requires the pinned CC0 file, no network
$env:KEYFLOW_OMR_AUDIVERIS = $audiveris
$env:KEYFLOW_OMR_JAVA = $java     # optional Java 25 executable for a portable installation
$env:KEYFLOW_OMR_CERT = $cert
$env:KEYFLOW_OMR_KEY = $key
$env:KEYFLOW_OMR_DUFF = $duff
$env:KEYFLOW_OMR_ALOUETTE = $alouette
npm run test:all
```

The CLI setting enables Python/PyMuPDF rendering of the clean, piano and
low-resolution PDFs at 150 dpi plus any selected pinned scans (Duff at
300 dpi, Alouette at 175 dpi). For each page the local authenticated
HTTPS worker runs the real recognizer. A parseable draft must retain its page,
have no invented confidence and reach the first **Wait for Me** gate. A
separate exact-match check scores pitch, staff, onset, duration, bar lengths
and meter against manual truth. On controlled pages, a third check requires
a measured grade and a source center less than 2.5 PDF points from each
annotated head. The piano page also checks both opening clefs and a half rest.
Opening practice does **not** pass recognition. No review record is approved
and no song is saved by this measurement. The [300 dpi repeat](MUSIC_IMPORT_AND_OMR.md#reproduction)
is separate from the combined run.

## Local Windows ARM64 profile

Only the provisioned worktree has `.keyflow-local\debug.ps1`, outside Git.
From the root after Android prebuild, in a non-CI PowerShell 7 shell, run
**one** command at a time:

```powershell
pwsh -NoProfile -File .\.keyflow-local\debug.ps1
pwsh -NoProfile -File .\.keyflow-local\debug.ps1 -Task testDebugUnitTest
pwsh -NoProfile -File .\.keyflow-local\debug.ps1 -Task assembleDebugAndroidTest
```

The first command runs `:app:assembleDebug`. The other two select Gradle
debug tasks, not the Kotlin host suite or a device run. The profile accepts
no release task. It sets `-PreactNativeArchitectures=arm64-v8a`, `--parallel`,
`--build-cache`, a reusable daemon with a 90-second idle timeout and two
native build jobs. With at least 30 GiB free it allows 10 Gradle workers,
8 GiB for Gradle and 3 GiB for the Kotlin daemon. At 24 to under 30 GiB it
uses four workers and 6/2 GiB; below that it declines to start. These are
heap ceilings, not RAM reservations. Keep the toolset near or below 20-22 GiB,
leave at least 8 GiB free and reduce load if the host starts paging. Do not
overlap Gradle with Jest or a busy emulator. There is no supported local AVD
to configure here. No system PATH, global Gradle, CI or release changes are
needed. A fresh checkout uses [ordinary Android build commands](../README.md#build-android).

`jest.config.js` checks for the **presence** of this ignored profile, never
executes it. With neither `CI` nor `GITHUB_ACTIONS` set, `test:ui`,
`test:performance` and `test:all` use up to 50% of available processors
(six here) for Jest. Jest can still run one small suite serially. Unmarked
checkouts and CI use one worker. To force a serial comparison, use
`npm run test:ui -- --runInBand` or `npm run test:all -- --runInBand`.
The runner still compiles Kotlin before the UI replay and collects coverage.
The [local comparison](../DEVELOPMENT_STATUS.md#local-build-measurements)
records incremental Gradle tasks, timings and memory observations. The
[combined run](../DEVELOPMENT_STATUS.md#verification-results) distinguishes
checks executed now, separately retained OMR records and missing device evidence.

## Evidence and exit codes

- `summary.md` and `summary.json` contain one row per check, result fields,
  error details when relevant and links to available evidence. `logs/runner.json`
  records the last executed run. `logs/external-*.json` are separately supplied
  measurements, **not necessarily rerun**. Identical category/name/status
  records supplied by the current execution take precedence. Distinct failed
  attempts remain visible. Count checks, not unique pages, devices or learners.
- Exit 1 means at least one failure, including imported evidence, or an unmet
  required gate. Missing prerequisites are `SKIP` and dependent exercises are
  `NOT RUN` or `SKIP`; physical acceptance uses `REQUIRES PHYSICAL HARDWARE`.
  A green host job says nothing about those gates. Keep historical evidence
  with its tested build. Use a fresh checkout for a clean host-only comparison.
- `logs/` contains raw runner, deployment and measurement details. `coverage/`
  contains Jest's JSON summary and LCOV, not whole-product or Kotlin coverage.
  `performance/host.json` records individual distributions and resource deltas.
  Deltas include GC and warm-up; they are not leak proofs. Java and Node are
  timed separately; the Node replay clock excludes JVM launch and packet decoding.
- `screenshots/` holds focused KeyFlow emulator captures; `screenshots/device/`
  is reserved for separately authorized physical handset captures and
  `screenshots/tablet/` for physical tablet captures. Hosted tablet-size
  images are `T-*.png` from an AVD, never physical tablet results.
  Keep downloaded jobs under `test-results/ci/<run-id>/` and preserve
  the original summaries before including observations in `test:report`.
  Keep physical and hosted observations in separate external reports with
  explicit environments. A peripheral-mode USB exercise cannot close the
  USB-host piano gate, nor can a microphone meter close the accuracy gate.
  Never substitute a web page, component snapshot or drawn image for Android.
  The runtime splash, Android Fake MIDI, virtual port and HWUI counters have
  separate result rows. Neither an APK resource nor a JVM test can pass them.
  Inspect logs before sharing: raw tool output may contain local filesystem paths.

## Reproducibility and CI

The [workflow](../.github/workflows/keyflow.yml) uses standard `ubuntu-latest`
[GitHub-hosted runners](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
in this public repository. Both jobs use `npm ci`, JDK 21 with the runner's
JDK 17 toolchain and Expo prebuild, then assemble debug and release for one ABI.
ARM64 runs `npm run test:all` with Python, Pillow and a SHA-256-checked
[Kotlin CLI](https://github.com/JetBrains/kotlin/releases/tag/v2.5.0).
Host checks still run on a compilation failure.

The x86_64 job checks both APKs, boots a disposable accelerated AOSP API 37
`KeyFlow_Test` guest and launches the debug build with a loopback Metro server.
`npm run test:android` exercises [A-F](ANDROID_FLOWS.md) on the emulator.
After landscape checks, the development-branch job also stops Metro and
verifies the [offline release](ANDROID_FLOWS.md#offline-release-on-the-hosted-avd)
against the same guest's saved lesson. It requires both offline checkpoint
recovery and a PDF preview, paired MusicXML correction and playable result.
The hosted [visual study](ANDROID_FLOWS.md#studio-and-concert-evidence)
requires silent Fake MIDI, a measure jump and offline Touch journeys.
`test-results/realistic-piano-vfx/` contains PNGs, timestamped source
frames, APNGs and workload manifests. The report checks C4 and C-sharp
front-wall travel and return, projected G4 motion, the clear particle
field, and joint post-acceptance C4/E4/G4 emission and decay. The two
matched release Touch workloads require CPU and HWUI measurements.
Runway presentation is separate: a missing or ambiguous SurfaceFlinger
layer yields no measurement, not an HWUI substitute. Inspect the frames
as well as the gates: a changing frame is not necessarily a correct impact.
No screen recording or device connection is needed locally.
`node tools/testing/run.mjs --android-report` reads that job's fresh
`logs/apk.log` and `logs/android.log`. Missing deployment, skipped routes,
absent journey screenshots and failed assertions fail the job. Service tests,
microphone passthrough and physical acceptance are not enabled. Only summaries,
test logs and the focused emulator captures are uploaded, for one day, not
APKs, personal recordings, historical score scans, credentials or build caches.

For the [verified run](../DEVELOPMENT_STATUS.md#hosted-android-and-combined-report),
`gh run download 51816514500 --dir test-results\ci\51816514500` retrieves
both jobs while the artifacts are available. Match each job to the run's
head SHA. The host report's coverage and benchmark links refer to files
on the runner, not extra uploads. In the local archive these views were
regenerated from `logs/jest.log` (Istanbul `coverageMap` and matching Git
sources) and `logs/performance.log` (`KEYFLOW_RESULT` records). See
`derived.json` in the run directory. The original summaries were not edited.
`logs/external-ci.json` in the local test root imports the hosted builds and
emulator, not a second copy of every host assertion. Use `npm run test:report`
to include these records without rerunning tests or connecting a device.

| Selected tool | Compatibility, license and trade-off |
| --- | --- |
| [Node](https://nodejs.org/api/test.html) 26.13, [tsx](https://tsx.is/) 4.23.16, TypeScript 6.0.3, ESLint 9.39.5 | Node test runner and SQLite avoid a second test database. Node, tsx and ESLint are MIT; TypeScript is Apache-2.0. Host only. |
| [React Native Testing Library](https://callstack.github.io/react-native-testing-library/) 14.1.1 with [Jest](https://jestjs.io/) 30.5.2 and Expo's SDK 59 preset | Maintained MIT component tools aligned with React 19 and RN 0.89.1 by the locked dependency set. Real route interaction on the host, no Android drawing or native linking. |
| [Kotlin](https://kotlinlang.org/docs/command-line.html) 2.5.0 and [Temurin](https://adoptium.net/) 21 | Apache-2.0 compiler and GPLv2 + Classpath Exception JVM. The host jar uses production Kotlin directly. The Android plugin still owns its Kotlin version. x64 tools ran under Windows ARM64 translation. |
| [Android SDK](https://developer.android.com/tools/releases/platform-tools) platform-tools 37.0.3 and build-tools 37.0.0 | SDK license; maintained platform commands for UI hierarchy, package metadata and signature checks. No extra application dependency. Host emulator support and guest ABI are separate checks. |
| [Pillow](https://python-pillow.org/) 11.3.0, optional [PyMuPDF](https://pymupdf.readthedocs.io/) 1.26.5 and [Audiveris](https://github.com/Audiveris/audiveris) 5.11.0 | Pillow uses the HPND license; PyMuPDF is AGPL/commercial and Audiveris AGPL. External Python tools and private recognition only; no recognizer, license key or recording in the Android app. |
