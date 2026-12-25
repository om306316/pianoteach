# KeyFlow engineering status

This is an evidence log, not a claim of release readiness. **Physical MIDI,
recording quality, Android installation and sustained frame rate need a device.**
Phases 0-8 record what was known at the time. See the
[integration handoff](#9---integration-and-engineering-handoff) for the
current build, corrections, test evidence and remaining work.

## 0 - Repository and environment (2026-12-25)

- Inspected the clean `c9e8db4` checkout: only `README.md`; no existing
  dependencies, native project, tests or instructions to migrate. Kept the
  `pianoteach` repository and used a single root app.
- Windows ARM64: Node 26.13.0, npm 11.20.0, Python 3.9.13. No Java, Gradle,
  Android SDK, Android Studio, NDK, CMake, emulator or ADB found on PATH, in
  configured SDK/JDK variables or the usual installation locations at inspection.
- [Versioned Expo reference](https://docs.expo.dev/versions/v59.0.0/),
  [Expo release data](https://api.expo.dev/v2/versions/latest) and
  `npm view expo dist-tags` + `npm view expo-template-blank-typescript@latest
  dependencies` agree on stable Expo 59 (59.0.4), RN 0.89.1 and React 19.3.0.
  The unversioned docs landing page still identified itself as SDK 58.
  Use the SDK 59 bundled-native-module matrix, not independent latest tags.
- Added `docs/PRD.md`, `docs/DEVELOPMENT_PLAN.md`, `docs/ARCHITECTURE.md`,
  specialist design, lesson, music, audio, data and QA documents, shared Zod
  and TypeScript contracts under `src/contracts` and this log. Reviewed seven
  specialist plans; agreed one monotonic clock, frozen renderer boundary,
  filtered checkpoints and opt-in single-page raster OMR. No rival engines.
- Verified session-scoped Temurin 21 and Kotlin 2.5.0 with `java -version`
  and `kotlinc -version`; no system PATH edits. Retrieved a checksum-verified
  Robolectric framework jar for additional host checks, **not** an Android SDK.
  No APK or device result at this phase. Next: foundation and Android build.

### Android setup after explicit authorization

- No admin, system settings or global PATH changes. User-scoped `%USERPROFILE%\.keyflow`
  contains x64 Temurin 21, a dedicated SDK and Gradle cache. Verified archives
  against upstream metadata. Google's command-line tools 24.0 delegate to
  Android CLI; installed only stable `platform-tools` 37.0.3, platform 37.0,
  build-tools 37.0.0, NDK 28.2.13676358 and CMake 3.22.1. Accepted license
  ID **`android-sdk-license`** for these packages; no preview licenses.
- `adb version`, `aapt2 version`, `cmake --version`, `clang --version` and
  Gradle wrapper 9.4.1 `--version` ran under Windows x64 emulation.
  `adb devices` returned zero authorized targets; no emulator or system image
  installed. Physical acceptance remains open.

## 1 - Foundation

- Root `package.json`, portable `package-lock.json`, `tsconfig.json`, Expo
  config, original launch assets, Router stack and tabs, `src/design`,
  `src/screens`, `src/runtime`, ESLint and Jest Expo. Studio state and the
  error boundary are separate from device listeners and lesson timing.
- `npm install`, contract typecheck, `npm run prebuild:android` and
  `expo-modules-autolinking resolve --platform android` succeeded; both local
  modules were discovered. Online `expo install --check` recommended patches
  not published on this registry (`--fix` stopped at ETARGET); retained
  the SDK's own native matrix instead. `EXPO_OFFLINE=1 expo install --check`
  and lockfile parity passed. Final integrated checks below supersede setup checks.
- Android ARM64 development build started. No install target; validate
  cold launch, navigation and physical layout before release. Next: MIDI.
- `npm run typecheck` passed after correcting a React Native scroll ref.
  `tsx --test` on screen logic, shared contracts and bridge: 14/14 passed.
  An early full-suite run had 55 passes and one missing MusicXML module while
  the import lane was in development; final results are recorded separately.

## 2 - Physical input integration

- `modules/keyflow-audio` implements USB-first Android MIDI inventory, open
  callbacks, device output ports for input, packet parsing, sustain, timestamps,
  foreground release and explicit reconnect. Bluetooth is limited to devices
  already exposed by Android's MIDI service, not in-app pairing.
- `src/runtime/hardware.ts`, `app/devices.tsx` and `src/screens/input*` bind
  actual module status and input, including held keys, calibration and
  bounded listener-age diagnostics. No physical connection is inferred.
- Native bridge tests cover unavailable hardware, one drain per notification,
  ordered press/release and failure cleanup. Kotlin and build evidence follows.
  No authorized device on ADB, so C4 illumination, simultaneity, cable loss,
  reconnect, real latency and Bluetooth remain **unverified**, not passed.
  Next: wire the evaluator and renderer.

### Autonomous testing extension - inspection and contracts

- Re-inspected the checkout, both local Expo modules, shared contracts,
  scripts, Kotlin host checks, Jest Expo and Node suites. At this point the
  first Android build was still resolving dependencies. Latest pre-extension
  `npm test`: 64 passed, `npm run typecheck` and `npm run lint` passed.
  Jest initially passed 6/7; phase 3 fixed a reduced-motion mock in the haptics test.
- Added [test boundaries and lane ownership](docs/TESTING_INFRASTRUCTURE.md).
  Missing at inspection: reproducible native runner, raw simulated ingress,
  virtual service, waveform fixture benchmarks, Android automation and reports.
- No installed emulator or system image. Windows on ARM64 reports a hypervisor,
  but the optional `HypervisorPlatform` feature reports InstallState 2
  (disabled). ADB 37.0.3 has no target. Verify host binary and package metadata
  separately; do not enable Windows features or equate host tests with Android.

## 3 - Practice and visualizer

- `app/practice.tsx`, `src/practice`, `src/engine`, `src/visuals` connect
  Touch, microphone or MIDI to one clock and evaluator. Wait for Me, timed
  playing, ungraded demo, hands/tracks, tempo, bar loops, strict holds and
  score, tiles and keyboard views share the same playhead. Pause saves a
  filtered checkpoint; interruption releases sound and listeners.
- `npm run typecheck` and scoped ESLint passed. The transport, lesson,
  evaluator and geometry subset passed 37 tests. The haptics mock is fixed;
  `npm run test:ui -- --silent --runTestsByPath src/design/design.ui.test.tsx
  src/visuals/practice.ui.test.tsx` passed 7/7. These host tests do not
  exercise Android pixels, a physical key, hardware timing or a microphone.
- Gradle failed moving its auto-downloaded Java 17 toolchain on Windows.
  Verified its SHA-256 against Adoptium and extracted to a dedicated
  `%USERPROFILE%\.keyflow\jdk17`; retried with both local Java paths and
  auto-download off. Compilation advanced past the previous failure.
  No installed target. Next: import and review.

## 4 - Import, library and lesson creation

- `app/import.tsx`, `src/runtime/documents.ts`, `modules/keyflow-score`,
  `src/music` and `src/import` stage bounded files, parse MIDI, MusicXML/MXL
  and mono melody WAV, validate the canonical score, edit notes and tempo,
  save corrections and open the selected piece in `app/song.tsx`. No sample
  replaces a failed import. The original is never edited.
- TypeScript and ESLint passed; 23 file/contract cases, 3 correction/undo
  cases and 3 import component cases passed. These include retriable storage
  failure. Native Android storage-provider UI and a hardware lesson are not
  verified. Gradle was resolving Android dependencies. Next: PDF.

## 5 - Printed music

- `PdfSource`, `PdfPreview`, `ScoreReview` and the native PDF bridge implement
  selected pages, magnification, offline export pairing and a private HTTPS
  recognition option. Confirmation identifies the destination and pages.
  Leaving or backgrounding cancels upload work. No word OCR, supplied pitches
  or guesses about per-symbol confidence stand in for recognition.
- Five initial Python worker checks passed. [Real Audiveris comparisons](docs/MUSIC_IMPORT_AND_OMR.md#measured-print-results)
  ran through authenticated loopback HTTPS and the canonical importer. Clean
  print: 26/26 exact; before scan normalization: 0/26 low-resolution notes.
  Historical opening bars: 3/15
  (Duff), 27/35 (Alouette). These are recognition failures even though all
  pages returned parseable drafts. Manual review remains mandatory. Baseline:
  `test-results/before-scan-normalization/`; Android PdfRenderer and networking
  have not run on a device. The Android build was still running. Next: live input.

## 6 - Microphone and recording analysis

- `modules/keyflow-audio` uses `AudioRecord`, reusable mono frames and
  `PitchStream`; `src/runtime/hardware.ts` handles permission, cancellation,
  reconnect and foreground state. `src/music/wave.ts` separately transcribes
  short PCM melodies for correction. No raw recording goes to the backend.
- The JVM detector received real PCM from 14 scored synthetic files: 17/17
  matched attacks, zero false positives/negatives, mean confidence 0.977,
  duration MAE 27.57 ms, decision delay median/p95 36/60 ms. An unscored
  C4+G4 overlap produced C3. **No chord recognition.** The optional CC0
  [Kawai grand sample](docs/AUDIO_ENGINE.md#phase-6-optional-cc0-acoustic-recording)
  gave one A6, confidence 0.965. `test-results/logs/external-acoustic.json`
  records the check. Live microphone quality, input latency and emulator
  passthrough are untested. Next: teaching and persistence.

## 7 - Teaching and progress

- `src/engine/{curriculum,feedback,recommend,drill}.ts`, `app/onboarding.tsx`
  and the Learn, Home and Progress tabs bind original studies, placement,
  mastery, hand/timing statistics and targeted exercises to saved attempts.
  Tests cover skill checks, weak-measure selection and drill isolation.
- 29/29 selected host tests passed across teaching, model, local data, sync,
  transport and WAV import. 17/17 Jest tests passed across student navigation,
  runtime races and import. Android graphics and real-instrument pedagogy
  are not established by these tests. Next: storage.

## 8 - Storage and optional sync

- `src/data`, `src/runtime/studio.ts` and `backend/supabase/migrations`
  implement local SQLite migrations, session upsert, corrected score storage,
  explicit backup/restore and opt-in RLS-protected progress for bundled lessons.
  Host coverage above includes database reopen, conflict resolution, malformed
  backup rollback and simulated account isolation. No real service credentials
  were provided or required. Live Supabase, Android SQLite/SecureStore and the
  system backup picker remain unverified. No device available for installation;
  the ARM64 build reached Kotlin compilation. Next: integrated quality gates.

## 9 - Integration and engineering handoff

**Both ARM64 APKs built. Android launch and hardware acceptance remain open.**
The 2026-12-25 [combined run](#verification-results) exited 1: two historical
scores still transcribed incorrectly, and the report retains three earlier
failures. No other check failed. No hosted build, deployment or store release.

One Expo SDK 59 Android app (`app.keyflow.piano`, 0.1.0, min API 24, target 37)
and one host test lab share the [production contracts](docs/ARCHITECTURE.md).
The work is local to this checkout, based on `c9e8db4`.

### What works and where it was exercised

- **Practice.** Expo Router screens in `app` and `src/screens` use the
  Zustand runtime and SQLite repository. `src/engine` owns grading, timing,
  hand/track filters, loops and checkpoints. `src/practice` drives sound and
  `src/visuals` draws the keys, score and falling tiles from that same state.
  All 25 original studies reached their first Wait gate. Host tests exercised
  onboarding, recommendations, drills, wrong notes, chord windows, holds,
  pause/resume, Continuous, Demo, imports, saved progress and recovery. They do
  not establish phone layout, Skia frame rate or teaching effectiveness.
- **Input.** Real Android MIDI, debug-only virtual MIDI and Fake MIDI share
  the Kotlin parser and a per-connection buffer. The [lab](docs/MIDI_LAB.md)
  tested 36 packet splits, 16 channels, running status, velocity-zero
  releases, sustain, failed opens, overflow, stale receivers and reconnect.
  Five JVM-to-TypeScript replay cases passed. The rendered button test sent
  raw packets through the real Kotlin parser and production bridge, checked
  that D4 did not release C4, then advanced C4, D4, E4, G4 at 100 BPM. A
  separate replay saved a graded completion; the lab itself cannot award
  learner progress. No Android MIDI port was exercised.
- **Music.** Production MIDI, MusicXML, MXL and short PCM WAV imports feed
  the same validated song and lesson engine. The [printed score path](docs/MUSIC_IMPORT_AND_OMR.md)
  accepts local exports or selected pages via a private Audiveris host, not
  general on-device OMR. Page preview, correction, undo, explicit acceptance
  and a corrected lesson reopened from SQLite were exercised on the host
  with Android I/O isolated. No synthetic score replaces an import error.
- **Audio.** The JVM detector read 14 scored WAVs: 17/17 scheduled attacks,
  no false positives or negatives, mean confidence 0.977, onset/duration
  mean absolute errors 16.93/27.57 ms and decision median/p95 36/60 ms.
  The separate recorded Kawai note produced A6. The overlapping C4/G4
  signal produced a wrong C3 and was **not** counted as a pitch pass.
  Neither polyphonic transcription nor general MP3 import is implemented.
  See [audio scope and recording provenance](docs/AUDIO_ENGINE.md).
- **Data.** Production migrations, transactional recovery, progress merges
  and account boundaries ran on the host with Node SQLite and simulated
  service responses. Optional [Supabase sync](docs/DATABASE_SCHEMA.md)
  sends only eligible bundled-lesson summaries. Real Android SQLite,
  SecureStore, document providers and live two-account RLS remain unverified.

### Review and fixes

- Independent QA reproduced a listener left after an output error, lost
  credit during a failed playback command and a microphone left running
  after failed startup confirmation. `src/runtime` and `src/practice` now
  clean up and preserve earned work. [Independent retest](docs/TESTING_STRATEGY.md#independent-regression-retest--2026-12-25):
  15/15 passed, including backgrounded recognition, partial-page failure
  and corrected-score recovery. This was not Android instrumentation.
- `tools/omr/worker.py` softens consistently block-enlarged scans, not native
  print. The two degraded pages improved from 0/26 to 26/26 exact notes.
  Alongside clean pages (26/26) and a grand-staff exercise (10/10, including
  both clefs and the half rest), all **62/62** controlled notes and source
  highlights matched independent annotations at 150 and again at 300 dpi.
  At 300 dpi the worst center error was **1.43 PDF points** (limit 2.5).
  Evidence: `test-results/logs/print-300dpi.json`, `omr-*-worker-*dpi.json`
  and `tests/fixtures/expected/pdf.json`. These are the same five test pages
  rendered twice, not an accuracy estimate for arbitrary sheet music.
- `tools/omr/noteheads.py` supplies only unambiguous source locations.
  `ScoreReview` and `PdfPreview` link the interpreted note to the page crop
  and lowest reported **structural** score, not a probability of correctness.
  `src/music/arrangement.ts` preserves meter discrepancies before padding.
  Review flags Duff measures 2-3 (1.375 and 1.625 quarter beats vs 1.5)
  and Alouette 1-2 (4.5 and 5.5 vs 4). These cues do not repair wrong notes
  or rewrite the music. Correct complex measures in an editor and reimport.
- `PdfSource` checks Android 17 LAN consent only after the user confirms
  pages and host. Host component tests covered denial, retry, backgrounding
  and a late grant. Both manifests declare `ACCESS_LOCAL_NETWORK`; Android
  permission UI and networking were not exercised.

### Build environment and commands

Windows ARM64, 12 logical processors, Node 26.13.0, npm 11.20.0, Expo 59.0.4,
React Native 0.89.1, TypeScript 6.0.3. The private SDK has platforms 37.0 and
37.1, build-tools 37.0.0, platform-tools 37.0.3, NDK 28.2.13676358 and CMake
3.22.1. Used Temurin 21.0.13 with a local JDK 17 toolchain, Gradle 9.4.1
and Kotlin 2.3.21 for Android; the host test compiler is Kotlin 2.5.0.
The x64 build tools run under translation. The original long-path Ninja
failure was fixed with an isolated CMake copy using ARM64 Ninja 1.13.2
via ignored `android/local.properties`. AGP 9.2.1 warns that it was tested
through compile SDK 37.0, not 37.1. Gradle also reports deprecated plugin
behavior. These warnings are not suppressed or treated as device results.

The [build recipe](README.md#build-android) includes the exact JDK paths
and flags for `npm run prebuild:android`, `:app:assembleDebug` and
`:app:assembleRelease`. `npm run test:apk` verifies existing artifacts.
For an authorized target, [install and play](README.md#install-and-play)
with `npm run android -- --device` or `npm start -- --localhost` plus the
explicit ADB install/reverse/launch commands. Debug requires Metro; test
offline cold start separately with the embedded release build. Expo Go
does not contain the native modules.

**Permissions.** Microphone listening requests `RECORD_AUDIO` on demand.
Android 17 LAN recognition may request Nearby devices; internet recognition
and optional sync use `INTERNET`. Haptics use `VIBRATE`. The release manifest
also includes biometric/fingerprint declarations and an app-private receiver
permission. No broad music library access is needed; imports use the system
picker. MIDI, USB host and microphone capabilities are optional. Bluetooth
requires a port already exposed by Android; in-app pairing is not implemented.
Only the development APK also declares overlay, network-state and multicast
permissions.

**APK evidence.** Both packages passed the combined run and a separate
`npm run test:apk` afterward. `test-results/logs/apk.log` records signature
verification, ABI, splash resources, disabled automatic backup, DEX inspection
and SHA-256 of each file. Paths relative to `android/app/build/outputs/apk/`:

| File | Bytes | What was verified |
| --- | ---: | --- |
| `debug/app-debug.apk` | 136,490,677 | Debuggable, private MIDI service, its resources and both simulation transports present. Requires Metro. |
| `release/app-release.apk` | 53,035,973 | Non-debuggable, 7,850,296 bytes of embedded Hermes bytecode, no lab service, resources or simulator markers in DEX or JS. |

The release variant uses the template debug key, **not a distribution key**.
Both artifacts are local verification builds. Neither was installed.

### Local build measurements

On this checkout only, `pwsh -NoProfile -File .\.keyflow-local\debug.ps1`
selects ARM64 debug, 10 workers, an 8 GiB Gradle heap, a 3 GiB Kotlin daemon
heap and the private Gradle build cache when there is enough free RAM.
The [profile and fallback limits](docs/TESTING_INFRASTRUCTURE.md#local-windows-arm64-profile)
are separate from CI and release. The unmodified generated project still
lists four ABIs. The existing CI verification job and local release check
explicitly select ARM64, not a multi-ABI distribution build.

| Incremental `:app:assembleDebug` | Gradle time | Executed / up-to-date | Evidence in `test-results/logs/` |
| --- | ---: | ---: | --- |
| Earlier reference, 4 workers, 6 GiB, in-process Kotlin, no reusable daemon | 3m 33s | 24 / 505 | `android-debug-final.log` |
| Same settings repeated after test-script changes, including asset packaging | 3m 40s | 28 / 501 | `android-debug-reference.log` |
| Local profile, starting a daemon | 2m 01s | 24 / 505 | `android-debug-tuned.log` |
| Local profile, reusing the same daemon | 36s | 24 / 505 | `android-debug-warm.log` |

The 3m 33s reference and both tuned runs executed the same tasks. The 3m 40s
repeat also compressed assets and repackaged the APK. The last three commands
took 222.4, 123.6 and 38.0 seconds including shell startup. These are **not
clean builds**: the Kotlin tasks were already up to date, no `FROM-CACHE`
hits were reported and host load varied. The data cannot isolate the effect
of heap size or predict first-build time. The 7m 38s release assembly was not
retuned (`android-release-final.log`).

The three serial runs sampled Windows memory about every five seconds
(`android-debug-*-memory.jsonl`): minimum **31,659 MiB free**, peak 2,722 MiB
summed working sets for the monitored Java, Node and build processes
(including unrelated processes with matching names). No page-outs were seen
at the sample points. These samples are not continuous peak measurements.
The scoped Gradle daemon was verified idle and stopped before the lab run.
No emulator ran. Global settings and machine-wide environment were unchanged.

### Verification results

`npm run test:all` ran from 12:22:46 to 12:26:52 UTC on 2026-12-25
(246.22 s). The [lab instructions](docs/TESTING_INFRASTRUCTURE.md#run-the-lab)
give the prerequisites, [tool choices and versions](docs/TESTING_INFRASTRUCTURE.md#tool-selection)
and individual selectors. After the [SDK shell setup](README.md#build-android),
with the pinned WAV and the private files described in
[reproduction](docs/MUSIC_IMPORT_AND_OMR.md#reproduction), the options were:

```powershell
$env:EXPO_NO_TELEMETRY = '1'
$env:KEYFLOW_REQUIRE_NATIVE = '1'
$env:KEYFLOW_REQUIRE_APKS = '1'
$env:KEYFLOW_DEPLOY = '1'
$env:KEYFLOW_ACOUSTIC = '1'
$env:KEYFLOW_OMR_AUDIVERIS = $audiveris
$env:KEYFLOW_OMR_JAVA = $java
$env:KEYFLOW_OMR_CERT = $cert
$env:KEYFLOW_OMR_KEY = $key
$env:KEYFLOW_OMR_DUFF = $duff
$env:KEYFLOW_OMR_ALOUETTE = $alouette
npm run test:all
```

Deployment was explicitly requested, not assumed successful. Only enable
it for a [dedicated disposable AVD](docs/ANDROID_EMULATOR.md#check-and-deploy).
`test-results/summary.md` and `test-results/summary.json` include 249 checks,
not 249 independent tests of a running Android app. The exit code is **1**.
Evidence paths below are relative to `test-results/`.

| Source | PASS | FAIL | SKIP | NOT RUN | REQUIRES PHYSICAL HARDWARE |
| --- | ---: | ---: | ---: | ---: | ---: |
| Current run, `logs/runner.json` | 214 | 2 | 5 | 7 | 0 |
| Separate earlier recognition records | 2 | 3 | 0 | 1 | 0 |
| Missing device and service evidence | 0 | 0 | 0 | 11 | 4 |
| **Combined** | **216** | **5** | **5** | **19** | **4** |

- TypeScript, ESLint, 109 Node tests, 22 JVM checks, 41 Jest component
  tests, seven Python worker tests, five MIDI replays, seven performance
  workloads and the acoustic recording passed. The Node set includes 31
  lesson, 26 music import and six visual geometry cases. Jest covered tile,
  label and key alignment, ten navigation cycles and the Kotlin-backed button
  replay. `logs/{types,lint,node,native,jest,python,midi,acoustic}.log` and
  `performance/host.json` contain the observations. CI YAML was checked
  locally; GitHub Actions did not run here.
- The run reproduced two accuracy failures: **Duff 3/15** and **Alouette 27/35**.
  Both returned HTTP 200 and playable drafts. The earlier Duff timeout
  (HTTP 504 at 180.23 s, accuracy not run) and the two mismatched existing
  MXL exports remain in `logs/external-omr.json`. These are five failures
  involving two scores, not five bad pages. See the [uncorrected
  comparisons](docs/MUSIC_IMPORT_AND_OMR.md#measured-print-results).
- `before-local-profile/` preserves the prior comparison.
  The only added result was a passing worker-selection regression. The same
  41 Jest cases took **53.999 s serial** and **21.075 s with six workers**.
  Jest reported a preset `transformIgnorePatterns` warning in both runs.
  Jest-only coverage was unchanged: lines 75.35%, statements 71.93%,
  functions 68.60%, branches 64.33% (`coverage/coverage-summary.json`,
  `coverage/lcov-report/index.html`). This excludes Kotlin and device code.
  Caches and host load were not controlled.
- `logs/matrix-local.log` and `logs/matrix-local-memory.jsonl` cover this
  run. In 53 samples, six Jest workers were observed, available memory
  stayed at or above 32,230 MiB, monitored tool working sets peaked at
  3,030 MiB and sampled page-outs were zero.

### Performance on the host

`tools/testing/performance.ts` times the Kotlin parser separately from the
JS bridge and evaluator. Node uses **predecoded** JVM packets. Values are
per packet except for the import and lookup rows. They exclude Android
delivery, drawing, audio I/O and physical latency.

| Workload | Median (ms) | p95 (ms) |
| --- | ---: | ---: |
| JVM parser and drain, 1,000 measured packets | 0.0012 | 0.0048 |
| JS, 100 rapid events | 0.0125 | 0.0739 |
| JS, 1,000 rapid events | 0.0074 | 0.0195 |
| JS, 200 triads, 400 packets | 0.0143 | 0.0278 |
| JS, 12,000 events over a simulated hour | 0.0041 | 0.0067 |
| Parse and compile 150 MIDI, MusicXML and MXL imports | 1.0543 | 2.9794 |
| 1,000 tile-window lookups on a 20,000-note piece | 0.0017 | 0.0055 |

The four replay workloads lost or duplicated no events and ended with no
held keys or listeners. The simulated hour took 79.99 ms wall time, with
187 ms process CPU and +6 MiB RSS. The repeated imports took 369.18 ms
wall time, 656 ms process CPU and +56.3 MiB RSS. These short deltas include
allocation and GC, not evidence of a leak or sustained device behavior.
The large MIDI parsed in 113.67 ms and compiled/indexed in 55.25 ms.

### Remaining acceptance work

1. **Android runtime.** ADB 37.0.3 responded with no targets. The five
   skips are disabled WHP, unsupported Windows ARM64 host, missing emulator,
   system image and AVD. Stable 37.3.10 offers Windows x64 only. No emulator
   or guest image was installed and no new license was accepted. The 17
   unrun Android checks cover acceleration, boot, guest MIDI and mic features,
   microphone passthrough, install, launch, [flows A-F](docs/ANDROID_FLOWS.md),
   splash, HWUI and both Android Fake and Virtual MIDI routes. See
   `test-results/logs/deploy.log`. **Zero screenshots** in
   `test-results/screenshots/`. Use a supported host, matching APK and
   `npm run test:android`; separately check release offline startup.
2. **Physical validation.** Follow the [device checklist](docs/TESTING_STRATEGY.md#physical-android-checklist)
   for USB MIDI, Bluetooth MIDI, microphone and onset-to-visible feedback
   timing. Measure frame pacing on device. No claim of 60 fps, MIDI under
   30 ms or mic feedback under 250 ms follows from this lab.
3. **Recognition.** Keep draft review mandatory. Use corrected MusicXML
   for complex scans. Validate changes on additional independently annotated
   scores before widening support. Do not auto-correct from the test answers.
4. **Persistence and release.** Verify Android recovery, picker, SecureStore
   and permissions. Live two-account Supabase isolation was not run. Together
   with the earlier timeout's unscored comparison this accounts for the two
   other `NOT RUN` entries. Validate with an authorized disposable project
   before enabling sync. Release signing and distribution remain separate.
