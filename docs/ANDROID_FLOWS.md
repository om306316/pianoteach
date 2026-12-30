# KeyFlow Android UI flows

The A-F checks interact with the Android development build, not Expo Go.
The hosted release checks then run without a development server. No
external UI service, test server, image comparison service or hardware is
required. By default use a dedicated disposable `KeyFlow_Test` Android Virtual
Device (AVD), with synthetic data and no personal accounts. The checks
complete onboarding if needed, select Touch, add a MIDI file and a library
entry, save a practice session and restart KeyFlow. They do not wipe data
or uninstall the app. Only on the disposable GitHub-hosted AVD, deployment
grants the debug client `ACCESS_LOCAL_NETWORK` on Android 17 and later:
Expo waits for the decision before opening Metro, even over ADB reverse.
On a local emulator, answer that prompt yourself. No microphone, MIDI
or device permission is granted by the phone runner.

## Run

1. Follow [Android emulator setup](ANDROID_EMULATOR.md) on a supported host.
   Use Node 26 and the checkout's installed packages, Android SDK
   platform-tools, a matching debug APK and this checkout's Metro on
   `127.0.0.1:8081`. Use an unlocked portrait AOSP Pixel 7 profile, English,
   standard text scale, stock Android DocumentsUI and no screen reader.
   Dismiss unrelated system or dev-client overlays before running.
2. In the SDK shell, select the disposable AVD's actual serial. Leave KeyFlow
   in focus and don't interact with the emulator during the run. This command
   requires a verified boot, debug install and foreground launch before it
   drives the UI. A skipped deployment never reuses a previous app install.

   ```powershell
   $env:KEYFLOW_EMULATOR_SERIAL = 'emulator-5554'
   npm run test:android
   ```

   Only `emulator-NNNN` with an even console port from 5554 through 5682,
   verified AVD name and completed guest boot is accepted. There is no
   first-device or phone fallback. Missing prerequisites report `SKIP` or
   `NOT RUN` and produce no screenshots. Invalid selections and
   unexpected failures exit nonzero. A failed prerequisite skips dependent
   journeys; a simulator failure does not suppress independent import tests.
   To include the results in the combined report, use
   `$env:KEYFLOW_DEPLOY = '1'` and `npm run test:all` **instead**.

## Authorized USB test phone

This is a **separate opt-in**, never a fallback from the emulator command.
Use a test profile with no personal library or account. The run adds the
104-byte `validation.mid` to Downloads, imports it into the library, changes
practice options and saves real Touch progress. It refuses to overwrite
different bytes. It does not grant microphone permission, change display
settings, delete app data or test a physical MIDI keyboard.

Start this checkout's Metro and [install and open the debug client](../README.md#install-and-play).
Keep KeyFlow in front, the owner profile (user 0) awake and unlocked, and
the device connected by USB. Dismiss any Expo overlay. In a separate shell:

```powershell
$env:KEYFLOW_USB_SERIAL = 'REPLACE_WITH_AUTHORIZED_SERIAL'
node .\tools\android\flows.mjs --usb
```

If interrupted after importing the validation song, return to the debug
Home screen and run `node .\tools\android\flows.mjs --usb --resume-ef`
to retry just E and F. Report those results separately from the initial run.

Only one directly attached USB target is accepted. Its serial must match
`adb -d get-serialno`; `KEYFLOW_EMULATOR_SERIAL` must be unset. This command
does not install or unlock anything. UI input is restricted to KeyFlow and
the Android document picker. If the handset locks, remaining journeys are
`NOT RUN`. Review `test-results/screenshots/device/` locally before sharing;
even focused app captures may show a status bar. Keep USB evidence separate
from emulator evidence.

## Checks and evidence

The sequence is **A → C → D → B → E → F**. D supplies the song for B; no
hidden database edits or bundled validation entry are needed. The hosted
driver waits for the disconnected lab window and an enabled route in the
same UI hierarchy before selecting the route. It never retries a connection
or credits Fake input to Android Virtual MIDI. A refused per-route capture
leaves the screenshot absent rather than linking Settings or a later flow.
If a hosted UI Automator dump times out, the driver logs the timeout
and reads a fresh hierarchy once. It does not replay an input, connection
or MIDI packet. The local emulator and USB routes do not retry the dump.

| Flow | What to check |
| --- | --- |
| A · Startup | Cold launch the deployed debug client, poll WindowManager for the KeyFlow splash, handle `Skip` → `Go to Home` for new learners, and locate the dashboard, streak and all five tabs. Splash visibility is separate from dashboard readiness. |
| C · Simulator | Profile → Settings → Developer tools → choose Android Virtual MIDI → Connect simulator → Start validation. Verify the source heading, 100 BPM, stage geometry, and D4 note-on/off in the event history while C4 remains at 0/4. Send C4, D4, E4 and G4 individually. Check the cue and index after each, completion, disconnect and unchanged learner Progress. Repeat with Fake MIDI in a new lab session. |
| D · Import | Push `tests/fixtures/midi/validation.mid` to Android Download, or reuse the identical bytes. Refuse a conflicting file. Use Library → Import MIDI → MIDI file and the system picker; step through all four pitches and beats in review, save and check the title, range, tempo and player. |
| B · Library | Search for `Validation`, open `KeyFlow MIDI Validation`, then start Wait for Me from the details screen. |
| E · Touch practice | Choose Touch in Instruments and falling notes with all labels in Practice controls. Play, pause, resume and hold the four white keys at positions derived from the announced range and keyboard bounds. Check completion, elapsed time, four correct notes, 100% session accuracy and exactly four more attempts in Progress. The aggregate accuracy may differ for returning learners. |
| F · Persistence | Navigate Home, background with Android Home and confirm focus loss. Resume within the same process, verify Progress, then cold-reopen KeyFlow. Verify no onboarding, the saved piece's `Finished` status, and unchanged aggregate time, attempts and accuracy. |

After the portrait and landscape Instruments captures, the hosted driver
discards the incoming screen's coordinates. It requires the enabled Touch
selection, ungraded input test and Back action in one fresh KeyFlow hierarchy
without the player toolbar. It sends Android Back once and checks both
`Touch. Input settings` and `Practice controls` before proceeding. Local
and USB journeys still use the on-screen Back button.

**Hosted landscape gate.** The disposable GitHub-hosted AVD also verifies
that Velocity is below the portrait lab keyboard and can be changed both
ways. After A–F, the `--deploy` path on that guest alone switches to
1280×800 at 160 dpi. It checks the navigation rail, weekly and monthly
Progress and the saved piece. Before each period change it reads fresh
button bounds after capture, not a text child or a coordinate left over
from tab entry. The selected chip, date span and daily or five-day scale
must agree in one hierarchy for Week → Month → Week.
It checks that Auto Fit uses at most 18 white columns for the short
validation phrase and includes all four pitches. Touch coordinates come
from the announced range and projected key bed. It also checks all ten
toolbar targets outside the runway and matching keyboard bounds before
and after switching through Score, Both and Keyboard. It taps the
side-by-side lab keyboard and verifies that Progress did not change. In
both sizes it also opens two unplayed curriculum demos. Inspect
`S-{phone,tablet}-triads.png` for the C4–D#4–G4 chord in bar 4 of
**Change just the third**, and `S-{phone,tablet}-hands.png` for short
right-hand notes over the left hand in **Two waves in six**. The checks
read the cue and keyboard range, not the ink inside the Skia tiles.
After each capture the driver rechecks the same unplayed demo and cue
in a fresh hierarchy, sends Android Back once and requires that piece's
details before returning to Library. Ordinary practice still exercises
the on-screen Back button.
Display overrides made by the test are reset on exit. The job
requires `T-home.png`, `T-library.png`, `T-practice.png` and `T-midi-lab.png`
along with the separate **Tablet landscape** pass. These are resized
emulator views, not physical tablet or real keyboard evidence. USB and
local emulator invocations never set display size or density.

### Offline release on the hosted AVD

Only on the development branch, after the debug journeys and display
reset, the workflow stops its Metro process and runs
`node --import tsx tools/android/flows.mjs --offline-release`. This is not
a local or USB command. It requires the GitHub-hosted Linux runner, the
job's temporary AVD directory and the booted `KeyFlow_Test` guest on
`emulator-5554`, x86_64, user 0. It refuses alternate ADB servers and
USB selection. Only the disposable guest's network is changed.

- **R - release and recovery.** Stop KeyFlow, remove the Metro reverse,
  disable guest Wi-Fi and mobile data and enable guest airplane mode.
  Require airplane mode on, Wi-Fi disabled, no Android default network,
  no reverse entries and a refused host Metro connection. Install the
  release over debug without clearing data; verify its installed SHA-256
  against the inspected APK and check that `DEBUGGABLE` is absent. For
  each cold launch, require no prior process, `LaunchState: COLD`, a new
  process and a focused Home. Compare Progress with this job's Flow F,
  reopen the finished import, play C4, leave at D4 and cold-start again.
  Resume at 25%, finish D4-E4-G4 and verify eight correct attempts in all.
- **P - printed page.** Still offline, use DocumentsUI for the original
  `clean.pdf` and a generated MusicXML export of page 1 with an intentional
  F#4 in place of G4. Preview the page, pair the export, edit and confirm,
  then open the generated lesson. Play the old black key and require 0%
  progress. Compare `P-approach.png` during count-in with `P-locked.png`
  at the G4 gate, then `P-wrong.png`. Play the corrected notes against `expected/pdf.json`, checking
  bar, beat, cue and completion with 13 correct and one deliberate error.
  No page is submitted to a recognizer. This checks local PDF rendering
  and the paired-export workflow, **not** recognition accuracy.

The script rechecks isolation before the cold launches and after play.
The job requires both passing records, `R-{progress,saved,resume,complete,updated}.png`
and `P-{preview,draft,corrected,wrong,advanced,complete}.png`. The release
is signed for verification, not distribution.

### Studio and Concert evidence

To exercise the Nocturne piano, the branch workflow enables `KEYFLOW_HOSTED_VISUALS` only
on the disposable Linux x86_64 `KeyFlow_Test` job. It is not a flag for
testing a connected phone. Extra study controls are supplied to debug Metro
only. They use a silent Fake MIDI transport, not a real device. **Key
travel study** holds C4 and C-sharp 4 for 2,700 ms each in Cinematic
Concert, leaving the D4 gate open. A separate timed-out
partial chord precedes the strict triad, held C4 and rapid packet test.
The unrecorded debug workload checks the prior receipt, release, timeout
and acceptance counts before locating the next enabled pad. Its elapsed
time includes those UI checks. The final receipt still requires 110/110
events in order, no duplicate IDs or stuck keys and `3+1` accepted.
The job rechecks learner Progress after the ungraded lab.

The offline release switches from Learn to Concert at the same C4 gate,
exercises the six impact families and plays the validation phrase through
completion with a deliberate wrong D4. It also jumps to bar 2 on the
corrected printed lesson, resumes at D5, and exercises independent
materials, effects, lighting, quality controls and the silent preview.
Screenshots 32–37 show Classic Studio, Cinematic Concert, Cosmic, Golden
Performance, Aurora Dream and Minimal at the same D4 gate. The independent
settings check toggles Scenery depth both ways, saves Cosmic Purple lighting
and reopens the sheet before changing the look again.
Separate, unrecorded runs exercise three identical Touch gates in each
mode and Low quality Continuous Play without input. Read
`test-results/realistic-piano-vfx/{debug,release}.json` alongside
`screenshots/*.png`, `recordings/*.apng` and `frames/<clip>/*.png` in the
`keyflow-x86_64` artifact. APNGs preserve sampled Android frames at their
observed intervals, not a fixed video frame rate. Check individual frames
for the erosion front, contact origin, wrong-note behavior and release.
Changing pixels alone do not establish that an effect rendered correctly.

During a burst, the sampler writes raw frames to a unique temporary
directory on that disposable AVD. Each capture remains bracketed by
foreground checks. It transfers the frames only after the checks and
process confirmation, then removes the temporary files even on failure.
This keeps the full RGBA transfer out of the next sample's critical path.
The filenames and APNG delays measure the capture commands, not transfers.

`17-ivory` and `18-ebony` sample a narrow band of the exposed front wall
below the resting cap. The driver measures the panels, projects the wall
at the key's depth and compares it to the first PNG. The selected down
sample must be wholly inside the hold, after 200 ms, with at least 45%
of the band changed. The last sample must start more than 3 s after
onset with at most 10% changed. Screenshots 26–31 are exact copies of
the rest, down and up PNGs. `19-rapid` captures the 50-pair submission;
use the independent receipt to assess delivery, not the number of visual
flashes. A sampled frame cannot resolve every edge in a single drain.

For `01-falling-notes` and `02-wait-for-me`, `release.json` records
`roll.centers` from the unstruck G4 lane through the last complete sample
before its own press. The lane comes from the announced key range. Each
scanline now uses the same pitch center. Depth inversion is the identity
on new rolls; the sampler can still read older tilted captures. The
sampler requires broad cyan rows spanning a one-beat body, not lettering,
sparkles or a nearby key light. It allows the initial Play rewind from
preview into count-in. From that first displaced body onward, a missing
center or a rise of more than 2 px from the furthest descent fails.
`travel` names that first frame and the last sample before each input.
G4 must align to within 3 px of its expected position at C4, again at C4
after the wrong D4, then at D4, E4 and finally G4. Learn checks its final
C4 gate. Both C4 and D4 flanks must remain below the success threshold
from the last pre-error frame up to the correct input. The report
rechecks the measurements against timestamped files.
These samples cannot exclude motion between captures or establish frame rate.

For `05-chord`, `debug.json` records the estimated strict acceptance
interval, the last capture entirely before it, and new cool, locally
bright pixels in the C4, E4 and G4 flanks relative to that capture. Use
the announced range and keyboard bounds: 10-21 px either side of each
projected center, 30-137 px above the keys, excluding the adjacent D4 body. Neither
the key light nor the moving tile cores count. At least six qualifying
pixels per lane must occur **together** in a sample starting after the
interval. Select the strongest minimum across lanes; the last sample
must fall to at most a quarter of that peak in each lane. `chordFrames`
names the exact before, peak and decay PNGs. Counts are pixels, not a
particle count. The report checks the selection against the filenames.
`06-held-note` repeats this for the two-beat C4, requiring key-face
change before the acceptance interval as well as a later burst and decay.

`07-background` and `14-learn-background` hold the first gate without
input. In each outer 28% of the runway, clear of the notes and rail,
a straight edge spanning 65% of a row or column fails the clip. Require
new, isolated bright points, not just a moving wash of colour. Inspect
the full captures for the center, diffuse light and drifting motion.

Each of the six Release effects has `impact.counts` and an
`impact.selection` in `release.json`. The sampler looks for new, locally
contrasted highlights 30-214 px above the keyboard and within 68 px of
the played key, excluding **all** four validation tile columns. The
strongest sample needs at least six such pixels. The first three effect
stills use that exact sample, not `mostNewRailHighlights`, which can
peak on the next descending note. For `08-learn-concert`, the last
sample must differ from the first across more than 20% of the runway
and show changed, warm Ember Studio colors across more than 2%. A
toolbar change or a blank runway alone fails. These checks do not
replace inspecting the actual effect shape, labels and key lighting.

Workload records use one app process, CPU ticks, PSS snapshots and reset
HWUI counters without screencap. The two release windows use the same
C4, D4 and E4 presses without UI hierarchy polling. `oneCorePercent` compares process time with guest
uptime elapsed (`cpuWindowMs`), not host `wallMs`. `13-learn-key` is
captured only after these windows. HWUI counters and frame completion
times are **not** native Skia presentation timestamps. A separate
SurfaceFlinger sample requires one KeyFlow SurfaceView with the runway
source crop, its unchanged layer identity after the workload and distinct,
ordered actual-present fences within the guest interval. Do not substitute
desired vsync, a parent window or the keyboard. The ring may cover only
the tail of a run. Android 17 wraps `--list` names in
`RequestedLayerState{...}`. Strip only known numeric metadata before
matching the app surface; reject dead handles and ambiguous crops.
`eventToKeyMs` bounds a sampled key-face change,
not first-particle latency. Strict acceptance time includes the written
hold. A null measurement is unavailable; a short PSS delta is not a leak
test. Scoped log counts can reveal a shader fallback or runtime error but
cannot prove a driver supports every effect.

### Reading the evidence

Each `KEYFLOW_RESULT ` line contains a JSON result. Android Virtual MIDI
and Fake MIDI have separate records: fallback can exercise the parser and
stage, but **cannot** pass Android MIDI port coverage. A fallback counts only
for the actual Fake MIDI path. The hosted emulator job requires both routes;
`C-fake-*` captures are separate from `C-*` virtual port captures. Optional `dumpsys
gfxinfo` counters are cumulative HWUI diagnostics, not a frame-rate gate,
Skia performance measurement or physical input-to-display latency.

UI Automator reads the foreground accessibility hierarchy with bounded
polls and swipes. Labels, not screen coordinates, identify controls; the
keyboard itself is a single drawn surface. Only real `screencap` PNGs from
the focused KeyFlow window are written to `test-results/screenshots/`.
Inspect `A-opening`, `C-after-*`, `E-target-*`, `E-complete`, `F-resumed`
and `F-reopened` for visual regressions. The opening capture may be too late
for the native splash, and short key highlights can finish before a dump.
If startup polling misses the visible splash surface, that observation is
`NOT RUN`, even when the APK theme and ensuing dashboard checks pass.
Accessibility checks establish layout and target transitions, not pixel
correctness, TalkBack behavior or hardware MIDI. The debug journeys alone
do not establish offline startup.

For host-only student interaction checks:

```powershell
node .\node_modules\jest\bin\jest.js --runInBand --runTestsByPath .\src\screens\student.ui.test.tsx
```

These Jest Expo tests use real screens, router and lesson code with storage,
native input and drawing isolated. They cannot replace the device journeys.
