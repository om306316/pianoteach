import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { unzipSync } from 'fflate';
import { apkPath, applicationId, buildTools } from './emulator.mjs';

const nativeLab = ['FakeMidiTransport', 'VirtualMidiTransport', 'KeyflowMidiService', 'startSimulation', 'sendSimulation', 'stopSimulation'];
const lab = [...nativeLab, 'KeyFlow MIDI Lab', 'KeyFlow MIDI Validation', 'MidiLab', 'Connect simulator',
  'Start validation', 'Send wrong note', 'Expand event history', 'Tested pitches:', 'Event age: not measured',
  'KFTAB', 'usb-check-', 'Intervals and harmony', 'usbCheck', 'USB study:',
  'silent-harmony-study', 'Start silent study', 'Study events ', 'key-travel-study', 'Key travel study',
  'Study quality', 'Study scene', 'EXPO_PUBLIC_KEYFLOW_HOSTED_STUDY'];
const bundle = 'assets/index.android.bundle';
const dex = /^classes\d*\.dex$/;

export function inspectPayload(bytes, debug) {
  const entries = unzipSync(bytes, { filter: ({ name }) => dex.test(name) || name === bundle || name.includes('keyflow_midi_lab') });
  const parts = Object.entries(entries).filter(([name]) => dex.test(name))
    .map(([, part]) => Buffer.from(part.buffer, part.byteOffset, part.byteLength));
  assert(parts.length, 'Missing application DEX');
  for (const marker of ['KeyflowAudio', 'KeyflowScore']) {
    assert(parts.some(part => part.includes(marker)), `Missing native module: ${marker}`);
  }
  const names = Object.keys(entries);
  if (debug) {
    assert(names.includes('res/xml/keyflow_midi_lab.xml'), 'Missing private MIDI device metadata');
    for (const marker of ['RealMidiTransport', ...nativeLab]) {
      assert(parts.some(part => part.includes(marker)), `Missing debug symbol: ${marker}`);
    }
  } else {
    assert(!names.some(name => name.includes('keyflow_midi_lab')), 'Release contains lab resources');
    assert(entries[bundle], 'Release has no embedded JS');
    const js = Buffer.from(entries[bundle]);
    assert.equal(js.subarray(0, 8).toString('hex'), 'c61fbc03c103191f', 'Expected Hermes bytecode');
    assert(js.includes('KeyflowAudio') && js.includes('KeyflowScore'), 'Missing production JS bridges');
    for (const marker of lab) {
      assert(!js.includes(marker) && !parts.some(part => part.includes(marker)), `Debug symbol in release: ${marker}`);
    }
  }
  return `${parts.length} DEX file${parts.length === 1 ? '' : 's'}; ${debug ? 'debug lab present' : `${entries[bundle].length} bytes of Hermes; no lab markers`}`;
}

export function inspectLaunch(manifest, resources) {
  const main = manifest.split('E: activity ').find(block =>
    block.split('E: ', 1)[0].includes(`="${applicationId}.MainActivity"`));
  const activity = main?.split('E: ', 1)[0];
  const theme = activity?.match(/:theme\([^)]+\)=@(0x[\da-f]+)/i)?.[1];
  assert(theme, 'MainActivity is missing its launch theme');
  const style = resources.split(/\r?\n\s*resource /).find(block => block.startsWith(`${theme} style/Theme.App.SplashScreen`));
  assert(style && /windowSplashScreenAnimatedIcon\([^)]+\)=@drawable\/splashscreen_logo/.test(style) &&
    /windowSplashScreenBackground\([^)]+\)=@color\/splashscreen_background/.test(style),
  'Launch theme is missing the KeyFlow splash logo or background');

  // Android combines all data elements in a filter. Expo must not add its dev scheme here.
  const callbacks = main.split('E: intent-filter ').slice(1)
    .map(block => block.split(/E: (?!action |category |data )/, 1)[0])
    .filter(block => block.includes('="app.keyflow.piano.auth"'));
  assert.equal(callbacks.length, 1, 'Missing or ambiguous Google callback on MainActivity');
  const [callback] = callbacks;
  assert.equal(callback.match(/E: data /g)?.length, 1, 'Google callback must have its own data element');
  assert.match(callback, /:scheme\([^)]+\)="app\.keyflow\.piano\.auth"/);
  assert.match(callback, /:host\([^)]+\)="google"/);
  assert.match(callback, /:path\([^)]+\)="\/callback"/);
  assert(callback.includes('="android.intent.action.VIEW"') && callback.includes('="android.intent.category.BROWSABLE"')
    && callback.includes('="android.intent.category.DEFAULT"'), 'Browser cannot return to KeyFlow');
}

function verify(file, debug) {
  const { aapt, signer, version } = buildTools();
  const jdk = process.env.JAVA_HOME || join(homedir(), '.keyflow', 'jdk');
  const local = join(jdk, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
  const run = (tool, args) => execFileSync(tool, args, {
    timeout: 60000, maxBuffer: 8 * 1024 * 1024, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  run(existsSync(local) ? local : 'java', ['-jar', signer, 'verify', file]);
  const info = run(aapt, ['dump', 'badging', file]);
  assert(info.includes(`package: name='${applicationId}'`), 'Wrong application ID');
  assert(info.includes(`launchable-activity: name='${applicationId}.MainActivity'`), 'Missing MainActivity launcher');
  assert.equal(/^application-debuggable\b/m.test(info), debug, 'Wrong debuggability');
  assert(info.includes("uses-permission: name='android.permission.ACCESS_LOCAL_NETWORK'"), 'Missing Android 17 LAN permission for private recognition');
  assert(info.includes("uses-permission: name='android.permission.BLUETOOTH_CONNECT'"), 'Missing paired Bluetooth permission');
  assert(!info.includes('android.permission.BLUETOOTH_SCAN'), 'Unexpected Bluetooth discovery permission');
  for (const feature of ['android.software.midi', 'android.hardware.usb.host', 'android.hardware.microphone',
    'android.hardware.bluetooth', 'android.hardware.bluetooth_le']) {
    assert(info.includes(`uses-feature-not-required: name='${feature}'`), `${feature} must be optional`);
  }
  const abis = info.match(/^native-code: (.+)$/m)?.[1];
  assert(abis, 'No native ABI');
  const manifest = run(aapt, ['dump', 'xmltree', '--file', 'AndroidManifest.xml', file]);
  assert.match(manifest, /:allowBackup\([^)]+\)=false/, 'Android backup must stay disabled');
  inspectLaunch(manifest, run(aapt, ['dump', 'resources', file]));
  assert.equal(manifest.includes('expo.modules.keyflowaudio.KeyflowMidiService'), debug, 'Unexpected MIDI service registration');
  if (debug) assert(manifest.includes('android.permission.BIND_MIDI_DEVICE_SERVICE'), 'Missing MIDI service permission');
  const bytes = readFileSync(file);
  const payload = inspectPayload(bytes, debug);
  return `Verified signature, ${applicationId}, ${abis}, build-tools ${version}; splash resources linked, backup disabled, ACCESS_LOCAL_NETWORK declared; ${payload}; ${bytes.length} bytes; SHA-256 ${createHash('sha256').update(bytes).digest('hex')}`;
}

if (import.meta.main) {
  const optional = process.argv[2] === '--if-present';
  for (const variant of ['debug', 'release']) {
    const debug = variant === 'debug';
    const file = apkPath(variant);
    const record = {
      name: `Android ${variant} APK`, category: 'Android build', gate: debug ? 'build' : 'release',
      method: 'Inspect existing artifact: apksigner verify, aapt2, DEX, resources and JS; no installation',
      input: basename(file), expected: `Signed ${applicationId}; ${debug ? 'debug lab enabled' : 'Hermes bundled, lab excluded'}`,
    };
    try {
      if (!existsSync(file)) {
        if (!optional) throw new Error(`Build ${basename(file)} first.`);
        record.status = 'SKIP';
        record.actual = 'No assembled APK in the local build directory.';
      } else {
        record.actual = verify(file, debug);
        record.status = 'PASS';
      }
    } catch (error) {
      record.status = 'FAIL';
      record.actual = 'Artifact verification failed';
      record.error = error.message;
      process.exitCode = 1;
    }
    console.log(`KEYFLOW_RESULT ${JSON.stringify(record)}`);
  }
}
