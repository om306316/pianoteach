# KeyFlow

KeyFlow is an offline-first Android piano teacher. Start with **Touch**,
choose **The two-black-key landmark** in Learn and press Play. In **Wait for
Me**, the first tile stops at C4. Try D4 first: the lesson should stay at C4.
Play C4, D4, E4 and G4 as each reaches the line. Practice records the result;
Demo and the development MIDI lab do not.

The app includes 25 original studies, a placement check, targeted drills,
hand and measure selection, tempo controls, loops, graded holds and progress
history. Import your own MIDI, MusicXML/MXL or short PCM melody WAV from
Library. Printed PDFs need [recognition and human review](docs/MUSIC_IMPORT_AND_OMR.md);
the app does not treat a successful conversion as evidence of accuracy.

**Discover** is an optional [multi-source MIDI search](docs/MIDI_SEARCH_ARCHITECTURE.md).
Search any song, show, film, game or composer, download a permitted MIDI inside
KeyFlow, preview it with falling notes and import it through the usual review,
or open the source page when it can't be downloaded in-app. **My Library** searches only
music on this device. Choose **Import MIDI** for the device picker or other
formats. **Profile** contains Progress and Settings. See the
[navigation guide](docs/NAVIGATION_AND_LIBRARY_REDESIGN.md).

For a song, search **Library** for **Canon in D**. Choose **Melody, right
hand**, then **Learn Song**. Passing the whole arrangement suggests the
left-hand bass line, then the matching 13-bar two-hand edition. The
11-bar and 57-bar Noctave arrangements follow. Practicing a section
saves your progress without advancing that step.

For a single right-hand melody, find **Sakura Sakura** under **Library →
Filters → Genre → Beginner Favourites** or filter by **Level 3 · Beginner** and **One hand**.
**One hand** and **Two hands** describe the arrangement; **Left** and
**Right** also find parts you can practice separately. The 1888 print has
no tempo marking. The initial 120 BPM is a playback default; lower
**Tempo** before starting if needed. **Playable now**
filters the [repertoire](docs/PERSONALIZED_REPERTOIRE.md) to verified
local scores and eligible imports. Titles without a score offer an import,
not a demo.

To play along with the other hand, open a two-hand piece such as **Aria**
and select **Right** or **Left**. With **Touch** or **MIDI** input, open
**Practice controls → Playback**, choose **App piano** and turn on
**Hear other hand**. Tap **Apply controls**, then **Play** or **Resume**.
Only your part is scored. In **Wait for Me** the accompaniment waits for
you; in **Continuous Play** it follows the score. This is off by default
and needs both parts assigned in the selected tracks and measures.

To listen without playing, choose **Play Song**, then **Play**.
**App piano** plays the selected notes; **Silent** shows the performance
without sound. Changing between Learn and Concert alone never starts a song.

For a tablet on a music stand, start in landscape with **Auto Fit**
and a MIDI connection for chords and sustained parts. Keep the microphone
for one note at a time. The player stays awake while in focus and follows
window resizing without locking orientation. Landscape hides the Android
system bars; swipe from an edge to show them temporarily.

Tap **Keyboard zoom** beside the target cue without pausing. **Auto Fit**
follows the selected music and hands, **Focused** favors wider keys,
**Balanced** favors more of the phrase, and **Full Keyboard** shows A0–C8.
Automatic views can show more keys to keep a whole passage in sight.
If a held key delays a move, **Follow paused** means the camera is
waiting for a clear gap, not that playback has stopped.
Your preferred mode is remembered. Swipe the cue or falling notes to pan,
use **+** or **−** to zoom, and choose **Reset to song range** to follow
again. Edge arrows name notes outside the view; their pitch never changes.
**Practice controls → Display** also offers **Two octaves** and separate
Small, Medium and Large keyboard sizes. See the
[adaptive viewport](docs/ADAPTIVE_KEYBOARD_VIEWPORT.md).

**Learn** keeps the labels and target clear. Switch to **Concert** on the
practice toolbar without restarting the piece. In **Practice controls →
Visualizer**, tap a look to preview it silently. Try **Cinematic Concert**
for crystal notes or **Classic Studio** for plain ones. Every look keeps
notes falling straight down at a constant width above the keys. **Advanced**
lets you mix note materials, particles, lighting and backgrounds before
applying. Tap the preview to replay it. Choose **Minimal Black** for a
plain background, or **Minimal** to turn off scenery motion and impacts too.
Stardust is the initial Concert look. In graded practice, only an accepted note or chord
lights up the contact edge. Longer notes make longer tiles. Each one
slides into the keys over its written duration, with particles along
the edge rather than a burst that replaces the note. In Wait for Me,
the roll stops at the next note until you play it correctly.
Contrast, reduced motion and Low effects
keep the [instrument](docs/KEYFLOW_VISUALIZER_ENGINE.md) in Learn
visuals without losing your Concert settings.

In a multi-bar piece, open **Practice controls → Playback** to jump to a
measure and resume there. A jump keeps your attempts, skips no notes as
misses and does not earn full-song credit. Changing the section instead
starts a new run.

The [acceptance checklist](DEVELOPMENT_STATUS.md#functional-acceptance-checklist)
separates Android phone, tablet, emulator and host results. Laptop-to-tablet
USB MIDI worked in peripheral mode; this is **not** a physical piano on
an OTG adapter. Room microphone errors and two inaccurate historical scans
remain limitations. Use MIDI for reliable grading and review recognized
music before practicing.

## Source and music credits

See the [arrangement credits](content/CREDITS.md), [per-file sources and
licence links](content/qa/QA_REPORT.md#arrangements) and [licensing notes](docs/CONTENT_LICENSING.md).
Each edition retains its own terms. Publishing this source snapshot does
not grant a new licence for KeyFlow originals. Private imports and local
test artifacts are not included. Historical revision IDs and evidence paths
in the engineering notes refer to the original development checkouts.

## Run without a phone

Use Node 26 and npm 11. Full host checks also need JDK 21, the
[Kotlin 2.5 CLI](https://github.com/JetBrains/kotlin/releases/tag/v2.5.0)
and Python with Pillow. Set `JAVA_HOME` and `KOTLIN_HOME` to installation
roots or put their executables on PATH. No account, cloud, emulator, audio
device or API key is needed.

```powershell
npm ci
npm test
$env:KEYFLOW_REQUIRE_NATIVE = '1'
npm run test:all
```

Keep install scripts enabled. `postinstall` applies the pinned
[Skia recorder fix](docs/KEYFLOW_ANIMATION_PERFORMANCE.md#changing-a-live-recording).
`patch-package` is an install dependency so production-only installs also
patch the native entry Metro reads. It is not imported by the app.

Open `test-results\summary.md` or `test-results\summary.json`. The report
also includes local `logs\external-*.json` evidence, if present. **Recorded
failures count**: an inaccurate Audiveris result makes the combined command
exit 1 even when all deterministic tests pass. [Testing infrastructure](docs/TESTING_INFRASTRUCTURE.md)
lists individual commands, optional inputs and how to read the results.

For a fast MIDI check, `npm run test:midi` compiles the real Kotlin decoder
and replays raw packets into the lesson engine. `npm run test:all` also
presses the development lab's controls and checks the rendered lesson
against the decoded events. Neither test uses an Android MIDI port.
Google's stable emulator does not support this Windows ARM64 host. Use the
[compatible-host setup](docs/ANDROID_EMULATOR.md) and `npm run test:android`
for real Android screenshots and the virtual MIDI check.

## Build Android

Use a **development build**, not Expo Go. The app uses local Kotlin modules
for MIDI/audio and printed music. Expo SDK 59 generates `android` from
`app.json`, `modules` and the locked npm packages. Do not put product fixes
or credentials into the generated project.

The default build includes the complete [offline catalogue](docs/KEYFLOW_REPERTOIRE_CATALOGUE.md#at-a-glance).
Leave `KEYFLOW_CONTENT_PACK` and `EXPO_PUBLIC_KEYFLOW_CONTENT_URL` unset
unless preparing a [separate download build](docs/SONG_CONTENT_PIPELINE.md).

Install Android SDK platform 37.1, build-tools 37.0.0, platform-tools, NDK
28.2.13676358 and CMake 3.22.1. Make JDKs 21 and 17 available to Gradle.
Use `ANDROID_HOME` for the SDK, `JAVA_HOME` for 21, and add `platform-tools`
and Java's `bin` to PATH. On the provisioned Windows ARM64 machine only, these
PowerShell settings use the existing private toolchain for **this shell**:

```powershell
$base = Join-Path $env:USERPROFILE '.keyflow'
$env:JAVA_HOME = "$base\jdk"
$env:KOTLIN_HOME = "$base\kotlinc"
$env:ANDROID_HOME = "$base\sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:ANDROID_USER_HOME = "$base\android-home"
$env:GRADLE_USER_HOME = "$base\gradle"
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\cmdline-tools\latest\bin;$env:Path"
$jdk17 = "$base\jdk17"
```

From the repository root, after `npm ci`, run `npm run prebuild:android`.
On this long Windows path the stock Ninja failed. The ignored
`android\local.properties` selects the private CMake copy with ARM64 Ninja
1.13.2. If regenerating, restore the `cmake.dir` property with your absolute
CMake root and doubled backslashes. Do not replace the SDK copy or commit
local paths.

On the **provisioned Windows ARM64 checkout only**, the ignored
[local debug profile](docs/TESTING_INFRASTRUCTURE.md#local-windows-arm64-profile)
builds an ARM64 APK without installing it or starting Metro:

```powershell
pwsh -NoProfile -File .\.keyflow-local\debug.ps1
```

For a fresh checkout, or to reproduce the original single-ABI debug and
release verification, use the SDK shell above and the following commands.
The ABI override is for these local artifacts, not a distribution setting.

```powershell
# Set $jdk17 to the local JDK 17 root if using another machine.
$env:CMAKE_BUILD_PARALLEL_LEVEL = '3'
$abi = 'arm64-v8a'    # use x86_64 for a native x64 AVD
$flags = @('-p', 'android', "-PreactNativeArchitectures=$abi",
  "-Porg.gradle.java.installations.paths=$jdk17,$env:JAVA_HOME",
  '-Porg.gradle.java.installations.auto-download=false',
  '-Dorg.gradle.jvmargs=-Xmx6g -XX:MaxMetaspaceSize=1536m -Dfile.encoding=UTF-8',
  '-Pkotlin.compiler.execution.strategy=in-process',
  '--no-daemon', '--max-workers=4', '--console=plain')
$env:NODE_ENV = 'development'
.\android\gradlew.bat @flags :app:assembleDebug
if ($LASTEXITCODE) { throw 'Debug assembly failed' }
$env:NODE_ENV = 'production'
.\android\gradlew.bat @flags :app:assembleRelease
if ($LASTEXITCODE) { throw 'Release assembly failed' }
Remove-Item Env:NODE_ENV
npm run test:apk
```

Outputs: `android\app\build\outputs\apk\debug\app-debug.apk` and
`android\app\build\outputs\apk\release\app-release.apk`. The generated
release variant embeds production JS but uses the template **debug signing
key**. It is for local verification, not distribution. Both variants share
the application ID `app.keyflow.piano`.

## Install and play

For a development target with the SDK configured, `npm run android -- --device`
builds, installs and starts Metro. Alternatively, run
`npm start -- --localhost` and use the [dedicated emulator procedure](docs/ANDROID_EMULATOR.md)
or, in another SDK shell, explicitly select an authorized **test** phone:

```powershell
adb devices
$serial = 'REPLACE_WITH_AUTHORIZED_SERIAL'
adb -s $serial install --user 0 -r .\android\app\build\outputs\apk\debug\app-debug.apk
adb -s $serial reverse --no-rebind tcp:8081 tcp:8081
$url = node --input-type=module -e "import {devUrl} from './tools/android/emulator.mjs'; console.log(devUrl)"
adb -s $serial shell am start --user 0 -W -a android.intent.action.VIEW -d "'$url'" app.keyflow.piano
```

To exercise an authorized test phone, use the [explicit USB flow runner](docs/ANDROID_FLOWS.md#authorized-usb-test-phone).
It saves a library item and Touch progress; do not run it on personal data.
To check offline cold start, install the matching release-variant APK on
the test target, disconnect from the network, and launch KeyFlow from its
icon without Metro. Back up any important local library first.

- **Simulator (debug only):** open Profile → Settings → Developer tools, choose
  Android Virtual MIDI or Fake MIDI, connect and select Start validation.
  Try Send wrong note, then C4, D4, E4 and G4. Check the source heading:
  a fallback to Fake MIDI does not verify Android port delivery.
- **MIDI:** connect a USB host/OTG keyboard, select MIDI and its actual
  output port in Instruments. Verify Input test, simultaneous notes, pedal,
  loss and reconnect before grading a piece. For Bluetooth, pair the keyboard
  in Android first. Select an exposed MIDI port or tap **Check paired Bluetooth
  devices**, allow Nearby devices on Android 12+, select the keyboard and
  play a key within 20 seconds. A paired name alone does not confirm MIDI.
  KeyFlow does not scan or pair devices. Use
  [wireless debugging](https://developer.android.com/tools/adb#wireless)
  if USB host mode occupies the connector.
- **Microphone:** grant recording access only when choosing to listen.
  Detection is monophonic and on-device. In Instruments, check the input level
  and play one clear note; use MIDI for chords. Touch and MIDI
  need no microphone permission. Import uses the system document picker.
- **Account (optional):** open **Profile → Sign in with Google**. If no
  project is bundled, [connect your own Supabase project](docs/DATABASE_SCHEMA.md#google-sign-in-on-android)
  from that button without rebuilding. Email/password and optional progress
  sync are in **Profile → Settings**. Signing in never starts sync.
- **Privacy:** SQLite holds student data locally. Network use for private
  page recognition and [Supabase progress sync](docs/DATABASE_SCHEMA.md)
  is optional and separate. For a LAN recognition host on Android 17 or
  later, confirm the pages and allow Nearby devices access. Desktop exports
  need no network permission. Backups are unencrypted; keep them private.

See the [architecture](docs/ARCHITECTURE.md), [lesson engine](docs/LESSON_ENGINE.md),
[MIDI lab](docs/MIDI_LAB.md), [audio engine](docs/AUDIO_ENGINE.md) and
[physical acceptance checklist](docs/TESTING_STRATEGY.md#physical-android-checklist).