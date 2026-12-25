import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import { parseWindowState, requireUnlockedOwner, UsbPaused } from '../android/emulator.mjs';
import { parseHierarchy, touchPoint } from '../android/flows.mjs';
import { inspectLaunch, inspectPayload } from '../android/verify-apk.mjs';
import { androidFlows, prefix, resultLines, jestResults, pythonResults } from './checks.mjs';
import reporter from './node-reporter.mjs';
import { assemble, externalRecords, markdown } from './report.mjs';
import { androidRun, collect } from './run.mjs';

const output = (stdout = '', status = 0) => ({ status, stdout, stderr: '' });
const evidence = (...rows) => output(rows.map(row => `${prefix}${JSON.stringify(row)}`).join('\n'));
const pass = (name, fields) => ({ name, status: 'PASS', ...fields });
const files = { node: ['src/example.test.ts'], midi: ['tests/midi/replay.test.ts'], jest: [], python: [] };

function simulate(overrides = {}, env = {}, suites = files, jestInBand = false) {
  const invocations = new Map();
  const run = collect({ files: suites, env, jestInBand, launch(call) {
    invocations.set(call.id, call);
    if (overrides[call.id]) return overrides[call.id];
    if (['types', 'lint'].includes(call.id)) return output();
    return evidence(pass(call.id));
  } });
  return { run, invocations, report: assemble(run) };
}

test('Node reporter records individual assertions, pending and empty files without passing a wrapper', async () => {
  const events = [];
  const event = (type, name, nesting, extra = {}) => events.push({ type: `test:${type}`, data: {
    name, nesting, file: 'src/demo.test.ts', details: { type: 'test' }, ...extra,
  } });
  event('start', 'parent', 0);
  event('start', 'first', 1);
  event('pass', 'first', 1);
  event('start', 'pending', 1);
  event('pass', 'pending', 1, { skip: 'not supported' });
  event('pass', 'parent', 0);
  event('start', 'src/demo.test.ts', 0);
  event('pass', 'src/demo.test.ts', 0);
  event('start', 'failure', 0);
  event('fail', 'failure', 0, { details: { error: { cause: { message: 'Wrong pitch' } } } });
  const rows = resultLines((await Array.fromAsync(reporter(events))).join(''));
  assert.deepEqual(rows.map(row => row.status), ['PASS', 'SKIP', 'NOT RUN', 'FAIL']);
  assert.equal(rows[0].name, 'parent › first');
  assert.equal(rows[1].actual, 'not supported');
  assert.equal(rows[3].error, 'Wrong pitch');
});

test('Jest and unittest preserve per-test skips, suite failures and empty discovery', () => {
  const jest = jestResults(`Coverage summary\n${JSON.stringify({ testResults: [
    { name: 'src/example.ui.test.tsx', assertionResults: [
      { fullName: 'opens', status: 'passed' }, { fullName: 'later', status: 'todo' },
      { fullName: 'failure', status: 'failed', failureMessages: ['Unexpected text'] },
    ] },
    { name: 'src/broken.ui.test.tsx', status: 'failed', message: 'Import failed', assertionResults: [] },
    { name: 'src/empty.ui.test.tsx', status: 'passed', assertionResults: [] },
  ] })}`);
  assert.deepEqual(jest.map(row => row.status), ['PASS', 'SKIP', 'FAIL', 'FAIL', 'NOT RUN']);
  const python = pythonResults("test_import (worker) ... ok\ntest_other (worker) ... skipped 'optional'\n");
  assert.deepEqual(python.map(row => row.status), ['PASS', 'SKIP']);
  const empty = simulate({ python: output('Ran 0 tests in 0.0s\nOK') }, {}, { ...files, python: ['test_worker.py'] });
  assert.equal(empty.run.results.find(row => row.source === 'python').status, 'SKIP');
});

test('native exit 2 skips dependents and only fails CI when native execution is required', () => {
  const native = { ...evidence({ name: 'Kotlin', status: 'SKIP', actual: 'Compiler unavailable' }), status: 2 };
  const suites = { ...files, jest: ['src/dev/MidiLab.ui.test.tsx'] };
  for (const strict of [false, true]) {
    const { run, report, invocations } = simulate({ native, jest: output('{"testResults":[]}') },
      { KEYFLOW_REQUIRE_NATIVE: strict ? '1' : '0' }, suites);
    assert.equal(report.exitCode, Number(strict));
    assert.equal(invocations.get('jest').env.KEYFLOW_JVM_READY, '0');
    for (const id of ['midi', 'performance']) {
      assert.ok(!invocations.has(id));
      assert.equal(run.results.find(row => row.source === id).status, 'SKIP');
    }
    assert.ok(invocations.has('emulator'));
    assert.ok(!invocations.has('deploy') && !invocations.has('flows'));
    assert.equal(report.results.find(row => row.gate === 'build').status, 'SKIP');
  }
  assert.ok(!simulate({ native: output() }).invocations.has('midi'));
  const ready = simulate({ jest: output('{"testResults":[]}') }, {}, suites);
  assert.equal(ready.invocations.get('jest').env.KEYFLOW_JVM_READY, '1');
});

test('combined verification delegates worker selection to Jest unless explicitly run in band', () => {
  const suites = { ...files, jest: ['src/screens/student.ui.test.tsx'] };
  const outputByStage = { jest: output('{"testResults":[]}') };
  const args = simulate(outputByStage, {}, suites).invocations.get('jest').args;
  const serial = simulate(outputByStage, {}, suites, true).invocations.get('jest').args;
  assert.ok(!args.some(arg => /^--(?:runInBand|maxWorkers)(?:=|$)/.test(arg)));
  assert.ok(serial.includes('--runInBand'));
  assert.deepEqual(serial.filter(arg => arg !== '--runInBand'), args);
});

test('host tooling versions are taken from the compiler and dependency probes', () => {
  const { report } = simulate({
    'python-check': output('3.12.8\r\n10.4.0\r\n'),
    python: output('test_import (worker) ... ok'),
    native: { ...evidence(pass('Audio')), stderr: 'info: kotlinc-jvm 2.3.0 (JRE 21.0.3+7-LTS)' },
  }, {}, { ...files, python: ['test_worker.py'] });
  const { kotlin, jre, python, pillow } = report.environment.versions;
  assert.deepEqual([kotlin, jre, python, pillow], ['2.3.0', '21.0.3+7-LTS', '3.12.8', '10.4.0']);
});

test('assertion and process failures fail the run without losing later independent evidence', () => {
  const { report, invocations } = simulate({
    node: evidence({ name: 'Pitch assertion', status: 'FAIL', error: 'Expected C4' }),
    native: output('JVM stopped', 1),
  });
  assert.equal(report.exitCode, 1);
  assert.equal(report.totals.FAIL, 2);
  assert.ok(invocations.has('emulator'));
  assert.ok(!invocations.has('performance'));
  const flags = simulate({ node: evidence({ name: 'Only failure', status: 'FAIL' }) });
  assert.ok(flags.invocations.has('midi') && flags.invocations.has('performance'));
  assert.equal(flags.report.exitCode, 1);
  assert.equal(simulate({ native: output(`${prefix}malformed`) }).report.exitCode, 1);
});

test('a debug-only symbol in any DEX or embedded JS rejects the release payload', () => {
  const bridges = Buffer.from('KeyflowAudio KeyflowScore');
  const header = Buffer.from('c61fbc03c103191f', 'hex');
  const fixture = (dex, js) => zipSync({
    'classes.dex': bridges, 'classes2.dex': Buffer.from(dex),
    'assets/index.android.bundle': Buffer.concat([header, bridges, Buffer.from(js)]),
  });
  assert.throws(() => inspectPayload(fixture('FakeMidiTransport', ''), false), /Debug symbol/);
  assert.throws(() => inspectPayload(fixture('VirtualMidiTransport', ''), false), /Debug symbol/);
  assert.throws(() => inspectPayload(fixture('', 'Start validation'), false), /Debug symbol/);
  assert.throws(() => inspectPayload(zipSync({ 'classes.dex': bridges }), false), /no embedded JS/);
  const { invocations } = simulate({}, { KEYFLOW_REQUIRE_APKS: '1' });
  assert.ok(!invocations.get('apk').args.includes('--if-present'));
});

test('the launcher must reference the splash style, not just include unused assets', () => {
  const manifest = 'E: activity (line=1)\n A: android:theme(0x01)=@0x23\n A: android:name(0x02)="app.keyflow.piano.MainActivity"';
  const resources = 'Package name=app.keyflow.piano\n resource 0x23 style/Theme.App.SplashScreen\n' +
    '  windowSplashScreenAnimatedIcon(0x10)=@drawable/splashscreen_logo\n  windowSplashScreenBackground(0x11)=@color/splashscreen_background';
  inspectLaunch(manifest, resources);
  assert.throws(() => inspectLaunch(manifest.replace('@0x23', '@0x24'), resources), /splash/);
  assert.throws(() => inspectLaunch(manifest, resources.replace('splashscreen_logo', 'other')), /splash/);
});

test('foreground focus and visible KeyFlow splash are independent Android observations', () => {
  const focus = 'mCurrentFocus=Window{a1 u0 app.keyflow.piano/.MainActivity}\n';
  const opening = '  Window #1 Window{b6 u0 Splash Screen app.keyflow.piano}:\n    mHasSurface=true\n    isVisible=true\n';
  assert.deepEqual(parseWindowState(opening), { focused: false, splash: true });
  assert.deepEqual(parseWindowState(focus), { focused: true, splash: false });
  assert.equal(parseWindowState(focus.replace('u0', 'u10')).focused, false);
  const hidden = opening.replace('isVisible=true', 'isVisible=false');
  const other = opening.replace('app.keyflow.piano', 'another.app');
  assert.deepEqual(parseWindowState(focus + hidden + other), { focused: true, splash: false });
});

test('physical automation stops on a locked, sleeping, ambiguous or non-owner profile', () => {
  const ready = '0\r\n  mWakefulness=Awake\r\n  showing=false';
  requireUnlockedOwner(ready);
  for (const state of [ready.replace('0', '10'), ready.replace('Awake', 'Asleep'),
    ready.replace('false', 'true'), `${ready}\n showing=true`, '0\nmWakefulness=Awake']) {
    assert.throws(() => requireUnlockedOwner(state), UsbPaused);
  }
});

test('Android Touch practice uses the announced range and actual accessibility bounds', () => {
  const [keys, cue] = parseHierarchy(`UI hierarchy:
    <hierarchy><node package="app.keyflow.piano" content-desc="Piano keyboard" bounds="[36,560][1016,720]"/>
    <node package="app.keyflow.piano" content-desc="Measure 1. Play Right C4. Keyboard C4–B4" bounds="[36,100][1016,150]"/>
    </hierarchy>UI hierchary dumped to: /dev/tty`);
  const stage = { keys, target: cue.labels[0] };
  assert.deepEqual(touchPoint(stage, 'C4'), [106, 688]);
  assert.deepEqual(touchPoint(stage, 'G4'), [666, 688]);
  assert.throws(() => touchPoint(stage, 'C5'), /outside announced keyboard/);
  assert.throws(() => touchPoint({ keys, target: 'Play C4' }, 'C4'), /No keyboard range/);
});

test('live verification is opt-in, runs both paper qualities and preserves failures independently of host replay', () => {
  const normal = simulate();
  assert.ok(!normal.invocations.has('omr-clean') && !normal.invocations.has('acoustic'));
  const { invocations, report } = simulate({
    'omr-low-res': evidence({ name: 'Poor recognition', status: 'FAIL', error: 'Incorrect pitches' }),
  }, { KEYFLOW_OMR_AUDIVERIS: 'local-cli', KEYFLOW_OMR_CERT: 'cert', KEYFLOW_OMR_KEY: 'key', KEYFLOW_ACOUSTIC: '1' });
  assert.ok(invocations.has('omr-clean') && invocations.has('omr-piano') && invocations.has('omr-low-res'));
  assert.ok(!invocations.has('omr-duff') && !invocations.has('omr-alouette'));
  assert.ok(invocations.has('acoustic') && invocations.has('midi') && invocations.has('apk'));
  assert.equal(report.exitCode, 1);
  assert.equal(report.totals.FAIL, 1);
  assert.ok(!report.results.some(row => row.gate === 'live-omr'));
  assert.equal(simulate({}, { KEYFLOW_OMR_AUDIVERIS: 'cli' }).report.exitCode, 1);
});

test('Android flow execution requires opt-in and a successful dedicated boot, install and launch', () => {
  const boot = pass('Guest boot', { actual: 'KeyFlow_Test boot complete', input: 'emulator-5554' });
  const env = { KEYFLOW_DEPLOY: '1' };
  const deploy = evidence(boot, pass('Debug APK install'), pass('Dev client launch'));
  assert.ok(!simulate({ deploy }, { KEYFLOW_DEPLOY: 'true' }).invocations.has('deploy'));
  assert.ok(!simulate({ deploy: evidence(boot, pass('Debug APK install')) }, env).invocations.has('flows'));
  assert.ok(!simulate({ deploy: { ...deploy, status: 1 } }, env).invocations.has('flows'));
  const wrong = evidence({ ...boot, actual: 'Another device' }, pass('Debug APK install'), pass('Dev client launch'));
  assert.ok(!simulate({ deploy: wrong }, env).invocations.has('flows'));
  const { report, invocations } = simulate({
    deploy, flows: evidence(pass('A · Startup'), pass('C · Android Virtual MIDI')),
  }, env);
  assert.equal(invocations.get('flows').env.KEYFLOW_EMULATOR_SERIAL, boot.input);
  assert.equal(report.results.find(row => row.name === 'A · Startup').environment, `KeyFlow_Test · ${boot.input}`);
  assert.ok(!report.results.some(row => row.gate === 'flow-A' || row.gate === 'virtual-midi'));
  assert.equal(report.results.find(row => row.gate === 'flow-C').status, 'NOT RUN');
  assert.equal(report.totals['REQUIRES PHYSICAL HARDWARE'], 4);
});

test('host replay and APK checks cannot stand in for device MIDI, visible splash or frame observations', () => {
  const rows = [pass('Fake MIDI route'), pass('Native splash window'), pass('HWUI frame diagnostics')];
  const { report, run } = simulate({ midi: evidence(rows[0]), apk: evidence(rows[1]), performance: evidence(rows[2]) });
  const gates = ['android-fake', 'android-splash', 'android-frames'];
  for (const gate of gates) assert.equal(report.results.find(row => row.gate === gate).status, 'NOT RUN');
  run.results.push(...rows.map(row => ({ ...row, source: 'flows', status: 'SKIP' })));
  const skipped = assemble(run);
  assert.ok(!skipped.results.some(row => gates.includes(row.gate)));
  assert.equal(skipped.results.find(row => row.gate === 'virtual-midi').status, 'NOT RUN');
});

test('the Android job requires a real deploy, both observed MIDI routes and linked journey captures', () => {
  const apk = evidence(pass('Android debug APK', { gate: 'build' }), pass('Android release APK', { gate: 'release' }));
  const deployment = [
    pass('Guest boot', { input: 'emulator-5554', actual: 'KeyFlow_Test boot complete' }),
    ...['VM acceleration', 'Guest ABI', 'android.software.midi', 'Debug APK install', 'Dev client launch'].map(name => pass(name)),
  ];
  const ui = (name, file) => pass(name, { category: 'Android UI', screenshot: `test-results/screenshots/${file}.png` });
  const virtual = ui('Android Virtual MIDI route', 'C-after-G4');
  const flows = Object.entries(androidFlows).map(([key, [name]]) => ui(`Flow ${key}: ${name}`, `${key}-screen`));
  const rows = [...deployment, ...flows, ui('Fake MIDI route', 'C-fake-after-G4'), virtual];
  const files = new Set(rows.map(row => row.screenshot).filter(Boolean));
  const read = records => androidRun(apk.stdout, evidence(...records).stdout, '2026-12-25T00:00:00Z',
    { GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '1234', GITHUB_SHA: 'abc' });
  const success = assemble(read(rows), [], files);
  assert.equal(success.exitCode, 0);
  assert.match(success.results.find(row => row.name === virtual.name).environment, /GitHub Actions 1234.*KeyFlow_Test.*emulator-5554/);
  const fallback = read([...rows.slice(0, -1), { ...virtual, status: 'SKIP' }]);
  const imported = externalRecords('external-android.json', JSON.stringify([virtual]));
  assert.match(assemble(fallback, imported, files).violations.join(), /Android Virtual MIDI route/);
  assert.equal(assemble(read(rows.slice(1)), [], files).exitCode, 1);
  files.delete(flows[4].screenshot);
  assert.match(assemble(read(rows), [], files).violations.join(), /Flow E:.*screenshot/);
});

test('report-only assembly imports failures, escapes tables and links only available local evidence', () => {
  const { run } = simulate();
  const external = [
    ...externalRecords('external-build.json', JSON.stringify([
      pass('Debug | build', { log: 'logs/build.log', screenshot: 'test-results\\screenshots\\launch.png' }),
    ])),
    ...externalRecords('external-omr.json', JSON.stringify([{
      name: 'Live OMR', status: 'FAIL', input: 'C:\\Users\\private name\\score.pdf',
      error: 'Unable to read /home/private/score.pdf', screenshot: 'screenshots/missing.png',
      log: '../personal.log',
    }])),
  ];
  const report = assemble(run, external, new Set([
    'test-results/logs/build.log', 'test-results/screenshots/launch.png', 'test-results/logs/external-omr.json',
    'test-results/screenshots/C-first-target.png',
  ]));
  const text = markdown(report);
  assert.equal(report.exitCode, 1);
  assert.ok(!report.results.some(row => row.gate === 'build' || row.gate === 'live-omr'));
  assert.match(text, /Debug \\\| build/);
  assert.match(text, /\(screenshots\/launch\.png\)/);
  assert.match(text, /\(screenshots\/C-first-target\.png\)/);
  assert.match(text, /\(logs\/external-omr\.json\)/);
  assert.doesNotMatch(text + JSON.stringify(report), /private|personal\.log|missing\.png/);
  assert.equal(assemble(run, externalRecords('external-broken.json', 'bad')).exitCode, 1);
});
