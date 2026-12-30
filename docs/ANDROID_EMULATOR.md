# KeyFlow Android emulator

`npm run android:check` checks the local environment. It does not
install SDK packages, create a device, start a guest, install the app, launch
Metro, grant permissions or capture audio. ADB may start its local server.
`npm run test:android` opts into boot, app install, launch and UI flows. See
[test boundaries](TESTING_INFRASTRUCTURE.md) and the [physical device gates](TESTING_STRATEGY.md).

## Windows ARM64 finding · 2026-12-25

**No supported stable local Android Emulator on this host.** Two independent
checks matter:

- Google's [system requirements](https://developer.android.com/studio/install)
  explicitly exclude Windows machines with ARM-based CPUs.
  [VM acceleration](https://developer.android.com/studio/run/emulator-acceleration)
  requires matching host/guest architectures and a supported hypervisor. The
  ARM64 guest row does not imply support for every ARM64 host.
- In Google's [SDK repository XML](https://dl.google.com/android/repository/repository2-4.xml),
  `remotePackage path="emulator"` with `channelRef ref="channel-0"` is
  [37.3.10 stable](https://developer.android.com/studio/releases/emulator#37-3-10),
  build 16970787. The archives are `linux_x64`, `darwin_x64`,
  `darwin_aarch64` and **`windows_x64` only** for Windows
  (`emulator-windows_x64-16970787.zip`, `host-arch=x64`).
  Even `android sdk list --platform=windows_arm64 --all emulator` lists
  the package; that is not evidence of a matching host archive. Running
  x64 SDK tools under translation does not establish VM support.

The stable [AOSP image catalog](https://dl.google.com/android/repository/sys-img/android/sys-img2-4.xml)
includes `system-images;android-37.0;default;arm64-v8a` and the equivalent
`x86_64` image (revision 6), also 37.2 (revision 8). These and `emulator`
reference **`android-sdk-license`**. [Google APIs images](https://dl.google.com/android/repository/sys-img/google_apis/sys-img2-4.xml)
for 37.0 and 37.2 (revision 8) also exist, but `google_apis;arm64-v8a`
references **`android-sdk-arm-dbt-license`**; `google_apis;x86_64` references
`android-sdk-license`. No Google APIs image is needed here.
**No new license was accepted, no emulator or guest image downloaded and
no AVD created.** Only `android-sdk-license` was present in the scoped SDK.

Read-only observations: Windows 11 build 26310, ARM64 (CIM CPU architecture
12), `HypervisorPresent=True` but `HypervisorPlatform`
[InstallState 2 (disabled)](https://learn.microsoft.com/windows/win32/cimwin32prov/win32-optionalfeature).
A running hypervisor is not proof of WHPX availability;
enabling WHP would not supply the missing host build. No feature, firmware,
driver, admin or system changes were made. Recheck without elevation:

```powershell
Get-CimInstance Win32_ComputerSystem | Select-Object SystemType, HypervisorPresent
Get-CimInstance Win32_OptionalFeature -Filter "Name = 'HypervisorPlatform'" | Select-Object InstallState
android sdk list
avdmanager list avd
adb devices
```

The scoped SDK had command-line tools 24.0 and working ADB
37.0.3-16887417, **no emulator, images, AVDs or attached targets**. One
active Windows audio capture endpoint was enumerated with `Win32_PnPEntity`;
no recording or permission check was performed. Acceleration, boot, guest
features, install, launch, screenshots, MIDI and microphone passthrough
remain **not run locally**, not failed app tests. The separate [CI job](TESTING_INFRASTRUCTURE.md#reproducibility-and-ci)
uses a native x64 Linux runner with KVM, not a translated Windows emulator
or a physical phone.

## Prepare a compatible machine

1. Use a native x64 Windows host with working WHPX, x64 Linux with KVM, or
   Apple silicon with Hypervisor.framework and native ARM64 Node. Use Node 26
   and an authorized local SDK with JDK, command-line tools 24, platform-tools
   and stable build-tools. Set `ANDROID_HOME` for the shell and put the SDK's
   `cmdline-tools/latest/bin` and `platform-tools` on PATH. Use the same
   [AVD home](https://developer.android.com/tools/variables) throughout.
   Do not change host features to work around a failed check.
2. Review licenses for the selected packages only. With
   [Android CLI](https://developer.android.com/tools/agents/android-cli/commands/sdk)
   install stable `emulator` if absent. Check `-accel-check` **before**
   downloading an image. The following is PowerShell on x64 Windows:

   ```powershell
   android sdk install emulator
   & "$env:ANDROID_HOME\emulator\emulator.exe" -accel-check
   avdmanager list avd
   ```

   On macOS/Linux run `"$ANDROID_HOME/emulator/emulator" -accel-check`.
   Require `accel: 0` and a usable hypervisor. Stop if the name
   `KeyFlow_Test` already belongs to anything other than a disposable
   KeyFlow AVD. Never overwrite an existing AVD.
3. Select **one** matching AOSP image. On x64:

   ```text
   android sdk install "system-images/android-37.0/default/x86_64"
   avdmanager create avd -n KeyFlow_Test -d pixel_7 -k "system-images;android-37.0;default;x86_64"
   ```

   On Apple silicon:

   ```text
   android sdk install "system-images/android-37.0/default/arm64-v8a"
   avdmanager create avd -n KeyFlow_Test -d pixel_7 -k "system-images;android-37.0;default;arm64-v8a"
   ```

   Answer `no` if asked to customize the profile. The SDK's legacy
   [avdmanager](https://developer.android.com/tools/avdmanager) and
   [emulator binary](https://developer.android.com/studio/run/emulator-commandline)
   allow pinning the name, package and port, unlike automatic profile selection.

## Check and deploy

Provide a local `android/app/build/outputs/apk/debug/app-debug.apk` for
`app.keyflow.piano` built with the guest ABI (or a universal debug build).
An ARM64-only APK is **not** the x64 test build. No build runs here.
Start `npm start -- --localhost` in this checkout in a separate terminal
on port 8081. In the SDK shell, select an **unused** even console port
5554–5682 or the known port of the already running `KeyFlow_Test`:

```powershell
$env:KEYFLOW_EMULATOR_SERIAL = 'emulator-5554'
npm run android:check
npm run test:android
```

For a deployment-only check without the [UI journeys](ANDROID_FLOWS.md),
replace the final command with `node .\tools\android\emulator.mjs --deploy`.

In a POSIX shell use `export KEYFLOW_EMULATOR_SERIAL=emulator-5554` instead.
Without an explicit selection, deployment can boot on a free 5554 only;
it never reuses an occupied port. Keep the selection for subsequent UI flows.
No phone, network serial, remote ADB server, automatic first device or
other AVD is a valid target. ADB operations use `-s` and check the console
AVD name before guest work. Boot waits for ADB and `sys.boot_completed=1`.
No data wipe, uninstall, snapshot restore or permission grant is performed.
Close the dedicated emulator window when finished.

The script checks the guest ABI and package features, validates debug identity
and native code with `aapt2`, and installs with `adb install -r`. With this
checkout's Metro `/status` ready it uses `adb reverse` on 8081 and an
[Expo SDK 59 development URL](https://docs.expo.dev/develop/development-builds/development-workflows/)
(`exp+keyflow://?__expo_url=…`). The automation URL disables Expo's first-run
dev menu and floating tool button, not KeyFlow's own onboarding. The launch check verifies Android activity
status and foreground focus, **not** JS readiness or offline cold launch.
The UI runner owns journeys and screenshots; `captureScreenshot(serial, path)`
only writes an actual `adb exec-out screencap -p` PNG from the selected,
booted test AVD with KeyFlow in focus.

Each `KEYFLOW_RESULT` line describes one boundary. Missing prerequisites
produce `SKIP` or `NOT RUN`; unsafe inputs and unexpected command, boot,
ABI, install or launch failures produce `FAIL` and nonzero exit.
`android.software.midi` only declares framework support, not a working virtual
port or a physical keyboard. `android.hardware.microphone` does not prove
host audio reaches the guest. Host input is
[disabled by default](https://developer.android.com/studio/run/emulator-extended-controls).
Only for a separately authorized manual test, use **Extended controls →
Microphone → Enable Host Microphone Access**, allow any host prompt and
grant the app's Android recording request through its UI. Check live input,
then stop capture and disable passthrough. Physical MIDI, room audio and
latency need their own hardware evidence.
