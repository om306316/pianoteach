import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir, machine } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { hostedReleaseJob } from '../testing/checks.mjs';

const root = resolve(import.meta.dirname, '..', '..');
const { android, slug } = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo;
const windows = process.platform === 'win32';
const portable = join(homedir(), '.keyflow', 'sdk');
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || (existsSync(portable) ? portable : undefined);
const executable = name => windows ? `${name}.exe` : name;
export const adbPath = sdk ? join(sdk, 'platform-tools', executable('adb')) : 'adb';
const emulator = sdk && join(sdk, 'emulator', executable('emulator'));
const avd = 'KeyFlow_Test';
const guestFeatures = ['android.software.midi', 'android.hardware.microphone'];
export const applicationId = android.package;
export const apkPath = variant => join(root, 'android', 'app', 'build', 'outputs', 'apk', variant, `app-${variant}.apk`);
const apk = apkPath('debug');
const metro = 'http://127.0.0.1:8081';
export const devUrl = `exp+${slug}://?__expo_url=${encodeURIComponent(metro)}` +
  '&__expo_disable_onboarding=1&__expo_disable_auto_launch=1&__expo_disable_fab=1';

function report(name, method, input, expected, actual, status, error) {
  console.log('KEYFLOW_RESULT ' + JSON.stringify({
    name, category: 'Android emulator', method, input, expected, actual, status, error,
  }));
}

function run(file, args, timeout = 15000) {
  return execFileSync(file, args, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout, windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  }).trim();
}

function validateSerial(serial) {
  const port = Number(/^emulator-(\d{4})$/.exec(serial)?.[1]);
  if (!(port >= 5554 && port <= 5682 && port % 2 === 0)) {
    throw new Error('KEYFLOW_EMULATOR_SERIAL must be emulator-<even console port 5554–5682>');
  }
  if (process.env.ADB_SERVER_SOCKET || process.env.ANDROID_ADB_SERVER_ADDRESS) {
    throw new Error('Use the local default ADB server only');
  }
}

function devices() {
  return new Map(run(adbPath, ['devices']).split(/\r?\n/)
    .filter(line => /^emulator-\d+\s/.test(line)).map(line => line.split(/\s+/)));
}

function adb(serial, ...args) {
  return run(adbPath, ['-s', serial, ...args]);
}

function verifyTarget(serial) {
  validateSerial(serial);
  if (adb(serial, 'emu', 'avd', 'name').split(/\r?\n/)[0] !== avd) {
    throw new Error(`Refusing to use any AVD except ${avd}`);
  }
  return avd;
}

export function findTestEmulator() {
  const serial = process.env.KEYFLOW_EMULATOR_SERIAL;
  if (!serial) return null;
  validateSerial(serial);
  if (devices().get(serial) !== 'device') return null;
  verifyTarget(serial);
  return adb(serial, 'shell', 'getprop', 'sys.boot_completed') === '1' ? serial : null;
}

export function parseWindowState(dump, verifiedAvd) {
  const lines = dump.split(/\r?\n/).map(line => line.trim());
  const windows = lines.filter(line => line.startsWith('mCurrentFocus='));
  const apps = lines.filter(line => line.startsWith('mFocusedApp='));
  const current = windows.length === 1 ? windows[0] : '';
  // API 37 can temporarily leave the window null during the Expo activity handoff.
  // Never infer foreground from an activity on USB or over another window.
  const focused = /^mCurrentFocus=Window\{\S+ u0 ([\w.]+)\/[\w.$]+\}$/.exec(current)?.[1] === applicationId ||
    (verifiedAvd === avd && current === 'mCurrentFocus=null' && apps.length === 1 &&
      /^mFocusedApp=ActivityRecord\{\S+ u0 ([\w.]+)\/[\w.$]+ t\d+\}$/.exec(apps[0])?.[1] === applicationId);
  const splash = dump.split(/^\s*Window #\d+ /m).some(block =>
    block.split('\n', 1)[0].includes(` u0 Splash Screen ${android.package}}`) &&
    /\bmHasSurface=true\b/.test(block) && /\bisVisible=true\b/.test(block));
  return { focused, splash };
}

export function windowState(serial) {
  const verifiedAvd = serial.startsWith('emulator-') ? verifyTarget(serial) : undefined;
  return parseWindowState(adb(serial, 'shell', 'dumpsys', 'window'), verifiedAvd);
}

export class UsbPaused extends Error {}

export function requireUnlockedOwner(state) {
  if (!/^0\r?\n/.test(state) || !/\bmWakefulness=Awake\b/.test(state) ||
      !/\bshowing=false\b/.test(state) || /\bshowing=true\b/.test(state)) {
    throw new UsbPaused('Stopped: the USB owner profile must be awake and unlocked');
  }
}

export function verifyUsb(serial) {
  if (!serial || serial !== process.env.KEYFLOW_USB_SERIAL || !/^[a-z0-9_-]+$/i.test(serial) ||
      serial.startsWith('emulator-') || process.env.KEYFLOW_EMULATOR_SERIAL || process.env.ADB_SERVER_SOCKET ||
      process.env.ANDROID_ADB_SERVER_ADDRESS || run(adbPath, ['-d', 'get-serialno']) !== serial) {
    throw new Error('Explicit, unambiguous local USB serial required');
  }
  requireUnlockedOwner(adb(serial, 'shell',
    'am get-current-user; dumpsys power | grep mWakefulness=; dumpsys window policy | grep showing='));
}

export function captureScreenshot(serial, path, usb = false) {
  if (usb) verifyUsb(serial);
  else if (!serial || serial !== findTestEmulator()) {
    throw new Error('Capture requires the selected booted test AVD');
  }
  if (!windowState(serial).focused) throw new Error('KeyFlow must be in focus');
  const png = execFileSync(adbPath, ['-s', serial, 'exec-out', 'screencap', '-p'], {
    timeout: 15000, maxBuffer: 32 * 1024 * 1024, windowsHide: true,
  });
  if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      png.subarray(-8).toString('hex') !== '49454e44ae426082') {
    throw new Error('ADB did not return a complete PNG');
  }
  if (usb && !windowState(serial).focused) throw new Error('KeyFlow lost focus during capture');
  writeFileSync(path, png);
}

function host() {
  // A translated x64 Node process is not proof of a native x64 Windows host.
  let arch = machine().toLowerCase();
  if (windows) {
    const info = JSON.parse(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
      $ErrorActionPreference = 'Stop'
      $whp = Get-CimInstance Win32_OptionalFeature -Filter "Name = 'HypervisorPlatform'"
      [pscustomobject]@{
        arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
        whp = $whp.InstallState
        hypervisor = (Get-CimInstance Win32_ComputerSystem).HypervisorPresent
      } | ConvertTo-Json -Compress
    `]));
    arch = info.arch.toLowerCase();
    report('Windows Hypervisor Platform', 'Read-only CIM', 'HypervisorPlatform',
      'InstallState 1 (enabled)', `InstallState ${info.whp}, HypervisorPresent=${info.hypervisor}`,
      info.whp === 1 ? 'PASS' : 'SKIP');
  }
  const arm = ['arm64', 'aarch64'].includes(arch);
  const supported = arm ? process.platform === 'darwin' :
    ['x64', 'x86_64'].includes(arch) && ['darwin', 'linux', 'win32'].includes(process.platform);
  report('Emulator host', 'Native architecture vs stable SDK host archives (see ANDROID_EMULATOR.md)',
    `${process.platform} ${arch}`, 'Supported native host', supported ? 'Supported' :
      'No supported native emulator archive for this host', supported ? 'PASS' : 'SKIP');
  return { supported, abi: arm ? 'arm64-v8a' : 'x86_64' };
}

function setting(file, key) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const separator = line.indexOf('=');
    if (separator > 0 && line.slice(0, separator).trim() === key) return line.slice(separator + 1).trim();
  }
}

function inspectSdk({ supported, abi }) {
  const installed = Boolean(emulator && existsSync(emulator));
  const revision = installed && setting(join(sdk, 'emulator', 'source.properties'), 'Pkg.Revision');
  report('Android Emulator', 'SDK inventory', 'emulator', 'Installed binary',
    installed ? revision || 'Installed' : 'Not found in configured SDK', installed ? 'PASS' : 'SKIP');
  const home = process.env.ANDROID_EMULATOR_HOME || process.env.ANDROID_USER_HOME || join(homedir(), '.android');
  const avds = process.env.ANDROID_AVD_HOME || join(home, 'avd');
  const dir = setting(join(avds, `${avd}.ini`), 'path') || join(avds, `${avd}.avd`);
  const image = setting(join(dir, 'config.ini'), 'image.sysdir.1');
  const imagePath = image && sdk && resolve(sdk, image);
  const matches = imagePath && basename(imagePath) === abi && existsSync(join(imagePath, 'system.img'));
  const reference = join('system-images', 'android-37.0', 'default', abi);
  const referenceInstalled = sdk && existsSync(join(sdk, reference, 'system.img'));
  report('Android system image', 'SDK inventory', reference, `Installed ${abi} system image`,
    matches ? image : referenceInstalled ? reference : 'No reference or matching AVD image',
    matches || referenceInstalled ? 'PASS' : 'SKIP');
  const listed = installed && supported && run(emulator, ['-list-avds']).split(/\r?\n/).includes(avd);
  report('Dedicated test AVD', 'AVD config and emulator -list-avds', avd, `Listed AVD with ${abi} image`,
    image ? `${image}; listed=${Boolean(listed)}` : 'No test AVD configuration',
    listed && matches ? 'PASS' : 'SKIP');
  if (!installed || !supported) {
    report('VM acceleration', 'emulator -accel-check', avd, 'Usable hypervisor',
      'No supported installed host emulator', 'NOT RUN');
    return false;
  }
  const probe = spawnSync(emulator, ['-accel-check'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (probe.error) throw probe.error;
  const check = `${probe.stdout}\n${probe.stderr}`.trim();
  if (!/accel:\s*\d+/.test(check)) throw new Error(`Invalid acceleration response: ${check}`);
  const accelerated = probe.status === 0 && /accel:\s*0\b/.test(check);
  report('VM acceleration', 'emulator -accel-check', avd, 'Usable hypervisor',
    check, accelerated ? 'PASS' : 'SKIP');
  return listed && matches && accelerated;
}

async function waitFor(check, seconds, description) {
  const deadline = Date.now() + seconds * 1000;
  do {
    if (check()) return;
    await sleep(1000);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${description}`);
}

async function boot(serial) {
  const child = spawn(emulator, [
    '-avd', avd, '-port', serial.slice('emulator-'.length), '-accel', 'on', '-no-snapshot',
  ], { detached: true, stdio: 'ignore' });
  await once(child, 'spawn');
  child.unref();
  await waitFor(() => {
    if (child.exitCode) throw new Error(`Emulator exited with code ${child.exitCode}`);
    return devices().has(serial);
  }, 120, `${serial} registration`);
}

function inspectGuest(serial, abi) {
  const actual = adb(serial, 'shell', 'getprop', 'ro.product.cpu.abi');
  if (actual !== abi) throw new Error(`Guest ABI ${actual} does not match ${abi}`);
  report('Guest ABI', 'getprop ro.product.cpu.abi', serial, abi, actual, 'PASS');
  const features = adb(serial, 'shell', 'pm', 'list', 'features').split(/\r?\n/);
  for (const feature of guestFeatures) {
    const available = features.includes(`feature:${feature}`);
    report(feature, 'pm list features', serial, 'Guest declares feature',
      available ? 'Declared; not a hardware test' : 'Not declared', available ? 'PASS' : 'SKIP');
  }
}

export function buildTools() {
  if (!sdk) throw new Error('Set ANDROID_HOME to inspect the APK');
  const tools = join(sdk, 'build-tools');
  const version = readdirSync(tools).filter(name => /^\d+\.\d+\.\d+$/.test(name))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0];
  if (!version) throw new Error('Install stable Android SDK build-tools to inspect the APK');
  return { version, aapt: join(tools, version, executable('aapt2')), signer: join(tools, version, 'lib', 'apksigner.jar') };
}

function install(serial, abi) {
  const badging = run(buildTools().aapt, ['dump', 'badging', apk]);
  const native = badging.match(/^native-code:.*$/m)?.[0];
  if (!badging.includes(`package: name='${android.package}'`) ||
      !/^application-debuggable\b/m.test(badging) || !native?.includes(`'${abi}'`)) {
    throw new Error(`Expected debuggable ${android.package} with ${abi}; ${native || 'no native code'}`);
  }
  verifyTarget(serial);
  const output = run(adbPath, ['-s', serial, 'install', '-r', apk], 180000);
  if (!/^Success\s*$/m.test(output)) throw new Error(`Debug install failed: ${output}`);
  report('Debug APK install', 'aapt2 dump badging; adb install -r', 'app-debug.apk',
    `Debug ${android.package} (${abi})`, `Installed on ${serial}`, 'PASS');
  // Expo's API 37 dev launcher waits for this prompt even with adb reverse.
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted' &&
      Number(adb(serial, 'shell', 'getprop', 'ro.build.version.sdk')) >= 37) {
    verifyTarget(serial);
    const permission = 'android.permission.ACCESS_LOCAL_NETWORK';
    adb(serial, 'shell', 'pm', 'grant', '--user', '0', android.package, permission);
    report('Hosted development server permission', 'pm grant --user 0', permission,
      'Allow the dev launcher to contact Metro', `Granted on disposable ${avd} only`, 'PASS');
  }
}

export function requireReleaseContext(env) {
  assert(hostedReleaseJob(env) && env.GITHUB_REPOSITORY === 'om306316/pianoteach' &&
    env.RUNNER_OS === 'Linux' && env.RUNNER_TEMP &&
    env.ANDROID_AVD_HOME === join(env.RUNNER_TEMP, 'avd') && env.KEYFLOW_EMULATOR_SERIAL === 'emulator-5554' &&
    !env.KEYFLOW_USB_SERIAL && !env.ANDROID_SERIAL && !env.ADB_SERVER_SOCKET &&
    !env.ANDROID_ADB_SERVER_ADDRESS && !env.ANDROID_ADB_SERVER_PORT,
  'Offline deployment requires the disposable development-branch GitHub-hosted AVD');
}

function releaseTarget(serial) {
  requireReleaseContext(process.env);
  assert(process.platform === 'linux' && serial === 'emulator-5554' && findTestEmulator() === serial,
    'Expected the explicitly selected, booted KeyFlow_Test AVD');
  assert.equal(adb(serial, 'shell', 'getprop', 'ro.product.cpu.abi'), 'x86_64');
  assert.equal(adb(serial, 'shell', 'am', 'get-current-user'), '0');
}

function networkState(serial) {
  const dump = adb(serial, 'shell', 'dumpsys', 'connectivity');
  return {
    airplane: adb(serial, 'shell', 'settings', 'get', 'global', 'airplane_mode_on'),
    wifi: adb(serial, 'shell', 'cmd', 'wifi', 'status').split(/\r?\n/)[0],
    defaults: [...dump.matchAll(/^\s*Active default network:\s*(\S+)\s*$/gm)].map(match => match[1]),
    reverse: adb(serial, 'reverse', '--list'),
  };
}

export function guestOffline(state) {
  return state.airplane === '1' && /^wi-?fi is disabled$/i.test(state.wifi) &&
    state.defaults.length === 1 && state.defaults[0] === 'none' && state.reverse === '';
}

export async function verifyOffline(serial) {
  releaseTarget(serial);
  await assert.rejects(fetch(`${metro}/status`, { signal: AbortSignal.timeout(3000), redirect: 'error' }),
    error => error.cause?.code === 'ECONNREFUSED', 'Metro port must refuse connections');
  const state = networkState(serial);
  assert(guestOffline(state), `Offline state not confirmed: ${JSON.stringify(state)}`);
  console.log('KeyFlow_Test offline:', JSON.stringify(state), 'Metro port refused');
}

export async function installOfflineRelease(serial) {
  releaseTarget(serial);
  const file = apkPath('release');
  const badging = run(buildTools().aapt, ['dump', 'badging', file]);
  assert(badging.includes(`package: name='${applicationId}'`) && !/^application-debuggable\b/m.test(badging) &&
    /^native-code:.*'x86_64'/m.test(badging), 'Expected the verified x86_64 KeyFlow release');
  assert.match(adb(serial, 'shell', 'dumpsys', 'package', applicationId), /\bDEBUGGABLE\b/);
  adb(serial, 'shell', 'am', 'force-stop', '--user', '0', applicationId);
  adb(serial, 'reverse', '--remove', 'tcp:8081');
  adb(serial, 'shell', 'svc', 'wifi', 'disable');
  adb(serial, 'shell', 'svc', 'data', 'disable');
  adb(serial, 'shell', 'cmd', 'connectivity', 'airplane-mode', 'enable');
  await waitFor(() => {
    const state = networkState(serial);
    if (guestOffline(state)) return true;
    console.log('Waiting for KeyFlow_Test offline:', JSON.stringify(state));
    return false;
  }, 20, 'guest airplane mode, Wi-Fi off, no default network or reverse');
  await verifyOffline(serial);
  const output = run(adbPath, ['-s', serial, 'install', '--user', '0', '-r', file], 180000);
  assert.match(output, /^Success\s*$/m, 'Release must replace debug in place, without clearing saved lessons');
  const path = /^package:(\/data\/app\/[\w/=.~+-]+\/base\.apk)$/.exec(
    adb(serial, 'shell', 'pm', 'path', '--user', '0', applicationId))?.[1];
  assert(path, 'Could not identify the installed KeyFlow base APK');
  const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
  assert.equal(adb(serial, 'shell', 'sha256sum', path).split(/\s+/)[0], digest, 'Installed APK differs from release');
  assert.doesNotMatch(adb(serial, 'shell', 'dumpsys', 'package', applicationId), /\bDEBUGGABLE\b/);
  console.log('Installed release SHA-256:', digest);
}

async function launch(serial) {
  let ready = false;
  try {
    const response = await fetch(`${metro}/status`, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    const project = response.headers.get('x-react-native-project-root');
    ready = response.ok && project && !relative(root, decodeURI(project)) &&
      (await response.text()).trim() === 'packager-status:running';
  } catch {
    // Metro is optional and may still be starting.
  }
  if (!ready) {
    report('Dev client launch', 'Metro /status', metro, 'KeyFlow Metro server ready',
      'No ready Metro for this checkout; run npm start -- --localhost', 'NOT RUN');
    return;
  }
  verifyTarget(serial);
  const reverse = adb(serial, 'reverse', '--list');
  if (!/\btcp:8081\s+tcp:8081\s*$/m.test(reverse)) {
    adb(serial, 'reverse', '--no-rebind', 'tcp:8081', 'tcp:8081');
  }
  const output = adb(serial, 'shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW',
    '-d', `'${devUrl}'`, android.package);
  if (!/^Status:\s*ok\b/im.test(output)) throw new Error(`Development URL launch failed: ${output}`);
  let consecutive = 0;
  await waitFor(() => {
    consecutive = windowState(serial).focused ? consecutive + 1 : 0;
    return consecutive >= 2;
  }, 30, `${android.package} stable foreground activity`);
  report('Dev client launch', 'ADB reverse, am start -W, dumpsys window', devUrl,
    'KeyFlow foreground activity', `${android.package} in focus; UI readiness tested separately`, 'PASS');
  return serial;
}

export async function checkEmulator(deploy = false) {
  const selected = process.env.KEYFLOW_EMULATOR_SERIAL;
  const serial = selected ?? 'emulator-5554';
  validateSerial(serial);
  const environment = host();
  const prepared = inspectSdk(environment);
  let targets;
  try {
    const version = run(adbPath, ['version']).split(/\r?\n/)[1];
    targets = devices();
    report('ADB', 'adb version; adb devices', 'Local platform-tools', 'Responsive ADB',
      `${version}; ${targets.size} emulator transport(s)`, 'PASS');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    report('ADB', 'adb version', 'Local platform-tools', 'Responsive ADB', 'Not installed', 'SKIP');
  }
  const existing = targets?.has(serial);
  let reason;
  if (!prepared || !targets) reason = 'Missing host, SDK, acceleration or test AVD prerequisite';
  else if (existing && !selected) reason = 'Port 5554 occupied; explicitly select the test emulator';
  else if (!existing && !deploy) reason = 'No selected active test AVD; --deploy required to boot';
  else if (!deploy && !findTestEmulator()) reason = 'Test emulator not ready';

  if (reason) {
    report('Guest boot and ABI', 'ADB boot property and ABI', avd, 'Booted matching test AVD', reason, 'NOT RUN');
    for (const feature of guestFeatures) {
      report(feature, 'pm list features', avd, 'Guest declares feature', reason, 'NOT RUN');
    }
  } else {
    if (!existing) await boot(serial);
    run(adbPath, ['-s', serial, 'wait-for-device'], 120000);
    verifyTarget(serial);
    await waitFor(() => adb(serial, 'shell', 'getprop', 'sys.boot_completed') === '1', 180, 'Android boot');
    report('Guest boot', 'ADB wait-for-device, emu avd name, sys.boot_completed', serial,
      `Booted ${avd}`, `${avd} boot complete`, 'PASS');
    inspectGuest(serial, environment.abi);
  }
  report('Host microphone passthrough', 'Manual Extended Controls opt-in', avd,
    'Authorized host input reaches the app', 'No audio permission or capture attempted', 'NOT RUN');
  if (!reason && !deploy) reason = 'Check only; --deploy required';
  if (!reason && !existsSync(apk)) reason = 'No app-debug.apk; build it separately';
  if (reason) {
    report('Debug APK install', 'adb install -r', 'app-debug.apk', 'Installed debug build', reason, 'NOT RUN');
    report('Dev client launch', 'Metro and ADB', devUrl, 'KeyFlow foreground activity', reason, 'NOT RUN');
    return;
  }
  install(serial, environment.abi);
  return launch(serial);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--deploy')) {
    throw new Error('Usage: node tools/android/emulator.mjs [--deploy]');
  }
  await checkEmulator(args.includes('--deploy'));
}

if (import.meta.main) {
  main().catch(error => {
    report('Android emulator check', 'SDK / ADB', avd, 'Successful requested checks',
      'Stopped; subsequent checks not run', 'FAIL', error.message);
    process.exitCode = 1;
  });
}
