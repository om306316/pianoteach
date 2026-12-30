import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { join } from 'node:path';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import { guestOffline, parseWindowState, requireReleaseContext, requireUnlockedOwner, UsbPaused } from '../android/emulator.mjs';
import {
  checkStageBounds, emptySearch, fluidIncreaseTarget, idleDemo, labReady, parseHierarchy, readHierarchy, studyWorkload, touchInstruments,
  touchPoint, trendTarget,
} from '../android/flows.mjs';
import { inspectLaunch, inspectPayload } from '../android/verify-apk.mjs';
import { effectStudy, gallery, galleryFiles, keyStudies, recordings } from '../android/visual-evidence.mjs';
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
  assert.throws(() => inspectPayload(fixture('', 'Start silent study'), false), /Debug symbol/);
  assert.throws(() => inspectPayload(fixture('', 'key-travel-study'), false), /Debug symbol/);
  assert.throws(() => inspectPayload(fixture('', 'Study quality'), false), /Debug symbol/);
  assert.throws(() => inspectPayload(fixture('', 'Expand event history'), false), /Debug symbol/);
  assert.throws(() => inspectPayload(fixture('', 'Tested pitches:'), false), /Debug symbol/);
  assert.throws(() => inspectPayload(zipSync({ 'classes.dex': bridges }), false), /no embedded JS/);
  const { invocations } = simulate({}, { KEYFLOW_REQUIRE_APKS: '1' });
  assert.ok(!invocations.get('apk').args.includes('--if-present'));
});

test('the launcher must reference the splash style and isolate the Google callback', () => {
  const activity = 'E: activity (line=1)\n A: android:theme(0x01)=@0x23\n A: android:name(0x02)="app.keyflow.piano.MainActivity"';
  const callback = `
 E: intent-filter (line=2)
  E: action (line=3)
   A: android:name(0x02)="android.intent.action.VIEW"
  E: category (line=4)
   A: android:name(0x02)="android.intent.category.DEFAULT"
  E: category (line=5)
   A: android:name(0x02)="android.intent.category.BROWSABLE"
  E: data (line=6)
   A: android:scheme(0x03)="app.keyflow.piano.auth"
   A: android:host(0x04)="google"
   A: android:path(0x05)="/callback"`;
  const devScheme = '\n  E: data (line=8)\n   A: android:scheme(0x03)="exp+keyflow"';
  const manifest = activity + callback + '\n E: intent-filter (line=7)' + devScheme;
  const resources = 'Package name=app.keyflow.piano\n resource 0x23 style/Theme.App.SplashScreen\n' +
    '  windowSplashScreenAnimatedIcon(0x10)=@drawable/splashscreen_logo\n  windowSplashScreenBackground(0x11)=@color/splashscreen_background';
  inspectLaunch(manifest, resources);
  assert.throws(() => inspectLaunch(manifest.replace('@0x23', '@0x24'), resources), /splash/);
  assert.throws(() => inspectLaunch(manifest, resources.replace('splashscreen_logo', 'other')), /splash/);
  assert.throws(() => inspectLaunch(activity, resources), /Missing or ambiguous Google callback/);
  assert.throws(() => inspectLaunch(manifest + callback, resources), /Missing or ambiguous Google callback/);
  assert.throws(() => inspectLaunch(activity + callback + devScheme, resources), /own data element/);
});

test('foreground focus and visible KeyFlow splash are independent Android observations', () => {
  const focus = 'mCurrentFocus=Window{a1 u0 app.keyflow.piano/.MainActivity}\n';
  const opening = '  Window #1 Window{b6 u0 Splash Screen app.keyflow.piano}:\n    mHasSurface=true\n    isVisible=true\n';
  assert.deepEqual(parseWindowState(opening), { focused: false, splash: true });
  assert.deepEqual(parseWindowState(opening.replace('u0', 'u10')), { focused: false, splash: false });
  assert.deepEqual(parseWindowState(focus), { focused: true, splash: false });
  assert.equal(parseWindowState(focus.replace('u0', 'u10')).focused, false);
  assert.equal(parseWindowState(focus.replace('piano/', 'piano.beta/')).focused, false);
  assert.equal(parseWindowState(focus.replace('mCurrentFocus', 'old_mCurrentFocus')).focused, false);
  const hidden = opening.replace('isVisible=true', 'isVisible=false');
  const other = opening.replace('app.keyflow.piano', 'another.app');
  assert.deepEqual(parseWindowState(focus + hidden + other), { focused: true, splash: false });
});

test('API 37 null-window handoff permits the focused KeyFlow activity only on KeyFlow_Test', () => {
  const handoff = `  mCurrentFocus=null
  mFocusedApp=ActivityRecord{220067691 u0 app.keyflow.piano/.MainActivity t9}
    isKeyguardShowing=false`;
  assert.deepEqual(parseWindowState(handoff, 'KeyFlow_Test'), { focused: true, splash: false });
  for (const target of [undefined, 'Another_AVD', 'emulator-5554']) {
    assert.equal(parseWindowState(handoff, target).focused, false);
  }
  const splash = 'Window #1 Window{b6 u0 Splash Screen app.keyflow.piano}:\n  mHasSurface=true\n  isVisible=true';
  assert.deepEqual(parseWindowState(`${handoff}\n${splash}`, 'KeyFlow_Test'), { focused: true, splash: true });
  assert.deepEqual(parseWindowState(`${handoff}\n${splash}`), { focused: false, splash: true });
});

test('AVD activity fallback rejects other windows, stale records, ambiguous displays and owner/package mismatches', () => {
  const activity = 'mFocusedApp=ActivityRecord{220067691 u0 app.keyflow.piano/.MainActivity t9}';
  const other = 'mCurrentFocus=Window{cd u0 com.android.settings/.Settings}';
  const handoff = `mCurrentFocus=null\n${activity}`;
  for (const dump of [
    `${other}\n${activity}`, `${handoff}\n${other}`, `${handoff}\nmFocusedApp=null`,
    activity, handoff.replace('mFocusedApp', 'mLastFocusedApp'), handoff.replace('t9}', 't9 f}'),
    handoff.replace('u0', 'u10'), handoff.replace('piano/', 'piano.beta/'),
    handoff.replace('app.keyflow.piano', 'other.app'), handoff.replace('null', 'Window{cd u0 Permission dialog}'),
  ]) {
    assert.equal(parseWindowState(dump, 'KeyFlow_Test').focused, false, dump);
  }
});

test('physical automation stops on a locked, sleeping, ambiguous or non-owner profile', () => {
  const ready = '0\r\n  mWakefulness=Awake\r\n  showing=false';
  requireUnlockedOwner(ready);
  for (const state of [ready.replace('0', '10'), ready.replace('Awake', 'Asleep'),
    ready.replace('false', 'true'), `${ready}\n showing=true`, '0\nmWakefulness=Awake']) {
    assert.throws(() => requireUnlockedOwner(state), UsbPaused);
  }
});

const releaseJob = {
  GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted', GITHUB_REPOSITORY: 'om306316/pianoteach',
  GITHUB_REF: 'refs/heads/om306316-keyflow-android-engineering', RUNNER_OS: 'Linux', RUNNER_TEMP: 'job-temp',
  ANDROID_AVD_HOME: join('job-temp', 'avd'), KEYFLOW_EMULATOR_SERIAL: 'emulator-5554',
};

test('offline changes require the hosted development AVD with no other device or ADB override', () => {
  requireReleaseContext(releaseJob);
  for (const change of [
    { GITHUB_REF: 'refs/heads/main' }, { GITHUB_ACTIONS: undefined }, { GITHUB_REPOSITORY: 'other/fork' },
    { RUNNER_ENVIRONMENT: 'self-hosted' }, { RUNNER_OS: 'Windows' }, { ANDROID_AVD_HOME: 'existing' },
    { KEYFLOW_EMULATOR_SERIAL: 'emulator-5556' }, { KEYFLOW_USB_SERIAL: 'device' }, { ANDROID_SERIAL: 'device' },
    { ADB_SERVER_SOCKET: 'tcp:5037' }, { ANDROID_ADB_SERVER_ADDRESS: 'localhost' }, { ANDROID_ADB_SERVER_PORT: '5038' },
  ]) assert.throws(() => requireReleaseContext({ ...releaseJob, ...change }), /disposable/);
});

test('airplane mode is not offline evidence with Wi-Fi, an ambiguous default network or a reverse mapping', () => {
  const absent = { airplane: '1', wifi: 'Wifi is disabled', defaults: ['none'], reverse: '' };
  assert(guestOffline(absent));
  for (const change of [
    { airplane: '0' }, { wifi: 'Wifi is enabled' }, { defaults: ['100'] }, { defaults: [] },
    { defaults: ['none', '101'] }, { reverse: 'emulator-5554 tcp:8081 tcp:8081' },
  ]) assert(!guestOffline({ ...absent, ...change }));
});

test('only a timed-out hosted hierarchy read may repeat, once and without issuing input', () => {
  const timeout = Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
  const gate = '<hierarchy><node text="Listening" bounds="[0,0][100,50]"/></hierarchy>';
  const calls = [];
  const query = (...args) => {
    calls.push(args);
    if (calls.length === 1) throw timeout;
    return gate;
  };
  assert.deepEqual(readHierarchy(query, true), parseHierarchy(gate));
  assert.deepEqual(calls, Array(2).fill(['-tt', 'uiautomator', 'dump', '/dev/tty']));
  for (const [hosted, cause, limit] of [[false, timeout, 1], [true, new Error('disconnected'), 1], [true, timeout, 2]]) {
    let count = 0;
    assert.throws(() => readHierarchy(() => { count++; throw cause; }, hosted), cause);
    assert.equal(count, limit);
  }
});

test('Library search waits for focus on an empty editor, not the title or an old query', () => {
  const fields = parseHierarchy(`<hierarchy>
    <node package="app.keyflow.piano" text="Search" bounds="[110,115][174,140]"/>
    <node package="app.keyflow.piano" class="android.widget.EditText" content-desc="Search" text="Validation" focused="true" bounds="[110,140][490,196]"/>
    <node package="app.keyflow.piano" class="android.widget.EditText" content-desc="Search" text="Title or composer" focused="false" bounds="[110,140][490,196]"/>
    <node package="app.keyflow.piano" class="android.widget.EditText" content-desc="Search" focused="true" bounds="[110,140][490,196]"/>
  </hierarchy>`);
  assert.deepEqual(fields.filter(emptySearch).map(node => node.focused), [false, true]);
});

test('hosted Back requires a settled Touch input test, not an incoming or obscured player', () => {
  const page = `<hierarchy>
    <node package="app.keyflow.piano" text="Instruments" bounds="[240,110][670,220]"/>
    <node package="app.keyflow.piano" content-desc="Touch" clickable="true" selected="true" bounds="[50,1110][990,1390]"/>
    <node package="app.keyflow.piano" text="Touch · Not graded" bounds="[105,1618][720,1680]"/>
  </hierarchy>`;
  const ready = xml => touchInstruments(parseHierarchy(xml));
  assert(ready(page));
  assert(!ready(page.replace('selected="true"', 'selected="false"')));
  assert(!ready(page.replace('clickable="true"', 'enabled="false" clickable="true"')));
  assert(!ready(page.replace('Touch · Not graded', 'MIDI · Not graded')));
  assert(!ready(page.replace('app.keyflow.piano', 'another.app')));
  assert(!ready(page.replace('</hierarchy>', '<node package="app.keyflow.piano" content-desc="Practice controls" bounds="[920,110][1060,224]"/></hierarchy>')));
});

test('Android Touch practice hits the announced natural and black keys in the measured camera', async () => {
  const { hitKey, pianoCamera, pianoGeometry } = await import('../../src/visuals/piano.ts');
  const [keys, cue] = parseHierarchy(`UI hierarchy:
    <hierarchy><node package="app.keyflow.piano" content-desc="Piano keyboard" bounds="[36,560][1016,720]"/>
    <node package="app.keyflow.piano" content-desc="Measure 1. Play Right C4. Keyboard C4–B4" bounds="[36,100][1016,150]"/>
    </hierarchy>UI hierchary dumped to: /dev/tty`);
  const stage = { keys, target: cue.labels[0] };
  for (const [target, range, samples] of [
    [stage.target, [60, 71], [['C4', 60], ['C sharp 4', 61], ['G4', 67]]],
    ['Keyboard A0–C8', [21, 108], [['A0', 21], ['A#0', 22], ['C8', 108]]],
    ['Keyboard C-1–G9', [0, 127], [['C-1', 0], ['F#9', 126], ['G9', 127]]],
  ]) {
    const piano = pianoGeometry(range, 980, 160);
    const camera = pianoCamera(piano);
    for (const [label, pitch] of samples) {
      const [x, y] = touchPoint({ keys, target }, label);
      assert.equal(hitKey(piano, Math.round(x) - keys.left, Math.round(y) - keys.top, camera), pitch);
    }
  }
  assert.throws(() => touchPoint(stage, 'C5'), /outside announced keyboard/);
  assert.throws(() => touchPoint({ keys, target: 'Play C4' }, 'C4'), /No keyboard range/);
});

test('the hosted Fluid stepper requires a whole enabled action beside its current labelled value', () => {
  const page = `<hierarchy>
    <node package="app.keyflow.piano" content-desc="Fluid intensity: 65%" bounds="[776,428][847,452]"/>
    <node package="app.keyflow.piano" content-desc="Increase Fluid intensity" clickable="true" bounds="[1216,408][1264,456]"/>
  </hierarchy>`;
  const target = xml => fluidIncreaseTarget(parseHierarchy(xml));
  assert.equal(target(page).left, 1216);
  assert(!target(page.replace('1264,456', '1264,427')));
  assert(!target(page.replace('Fluid intensity: 65%', '65%')));
  assert(!target(page.replace('65%', '70%')));
  assert(!target(page.replace('clickable="true"', 'clickable="true" enabled="false"')));
  assert(!target(page.replace('app.keyflow.piano', 'another.app')));
});

function stageHierarchy(display, tiles, keyboard, controls) {
  const node = (name, bounds, clickable = false) =>
    `<node package="app.keyflow.piano" content-desc="${name}" clickable="${clickable}" bounds="${bounds}"/>`;
  return `<hierarchy><node package="app.keyflow.piano" bounds="${display}">
    ${node('Falling notes', tiles)}${node('Piano keyboard', keyboard)}
    ${controls.map(([name, box]) => node(name, box, true)).join('')}
  </node></hierarchy>`;
}

test('tablet Progress requires a matching chart and selection before tapping the other period', () => {
  const chart = `<hierarchy>
    <node package="app.keyflow.piano" text="Last 7 days" bounds="[136,161][360,189]"/>
    <node package="app.keyflow.piano" text="Daily high: 28 sec" bounds="[136,295][396,313]"/>
    <node package="app.keyflow.piano" text="Month" bounds="[599,176][645,197]"/>
    <node package="app.keyflow.piano" content-desc="Week" clickable="true" selected="true" bounds="[508,163][576,211]"/>
    <node package="app.keyflow.piano" content-desc="Month" clickable="true" selected="false" bounds="[584,163][660,211]"/>
  </hierarchy>`;
  const target = (xml, days = 7) => trendTarget(parseHierarchy(xml), days);
  assert.equal(target(chart).left, 584);
  assert(!target(chart, 30));
  assert(!target(chart.replace('selected="true"', 'selected="false"')));
  assert(!target(chart.replace('[584,163]', '[584,190]')));
  const month = chart.replace('Last 7', 'Last 30').replace('Daily high', '5-day high');
  assert(!target(month, 30));
  const selected = month.replace('selected="false"', 'selected="true"').replace('selected="true"', 'selected="false"');
  assert.equal(target(selected, 30).left, 508);
  assert(!target(selected.replace('5-day high', 'Daily high'), 30));
});

test('the simulator waits for the disconnected KeyFlow modal, not an empty dump or a connected source heading', () => {
  const lab = stageHierarchy('[0,0][1080,2400]', '[0,420][1080,880]', '[0,880][1080,1160]', [
    ['Close developer tools', '[910,130][1040,260]'], ['Disconnected', '[50,130][870,260]'],
    ['Android Virtual MIDI', '[50,1520][540,1650]'],
  ]);
  assert(!labReady(parseHierarchy('ERROR: null root node returned by UiTestAutomationBridge.')));
  assert(!labReady(parseHierarchy(lab.replace('Close developer tools', 'Developer tools'))));
  assert(!labReady(parseHierarchy(lab.replace('Disconnected', 'Android Virtual MIDI'))));
  assert(!labReady(parseHierarchy(lab.replaceAll('app.keyflow.piano', 'android'))));
  assert(labReady(parseHierarchy(lab)));
});

test('debug profiling waits for released packets and stops before the next tap if the triad never arrived', async () => {
  const released = Promise.withResolvers();
  const targets = [];
  const workload = studyWorkload(async name => targets.push(name), async (count, accepted) => {
    if (count === 2 && accepted === 'none') return released.promise;
    assert.deepEqual([count, accepted], [8, '3']);
    throw new Error('Only the partial chord arrived');
  });
  await workload.next();
  const next = workload.next();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(targets, ['Partial chord']);
  released.resolve();
  await next;
  await assert.rejects(workload.next(), /Only the partial chord arrived/);
  assert.deepEqual(targets, ['Partial chord', 'Play C E G']);
});

test('Back after a demo capture requires the same unplayed piece and cue in one KeyFlow hierarchy', () => {
  const piece = 'Change just the third';
  const target = 'Measure 4. Play Right C4 D sharp 4 G4. Keyboard D3–F5';
  const demo = stageHierarchy('[0,0][1080,2400]', '[0,638][1080,1748]', '[0,1748][1080,2274]', [
    [piece, '[148,146][820,202]'], ['Demo · not graded', '[148,210][430,272]'],
    ['Play', '[10,283][278,409]'], [target, '[0,506][1080,638]'],
  ]);
  const ready = xml => idleDemo(parseHierarchy(xml), piece, target);
  assert(ready(demo));
  assert(!ready(''));
  assert(!ready(demo.replace(piece, 'Two waves in six')));
  assert(!ready(demo.replace('Measure 4', 'Measure 1')));
  assert(!ready(demo.replace('Demo · not graded', 'Wait for Me')));
  assert(!ready(demo.replace('desc="Play"', 'desc="Pause"')));
  assert(!ready(demo.replaceAll('app.keyflow.piano', 'android')));
});

test('Android lab Velocity buttons stay below the phone keyboard and beside the tablet keyboard', () => {
  const phone = stageHierarchy('[0,0][1080,2400]', '[0,420][1080,880]', '[0,880][1080,1160]', [
    ['Decrease Velocity', '[770,1180][896,1306]'], ['Increase Velocity', '[916,1180][1042,1306]'],
  ]);
  const tablet = stageHierarchy('[0,24][1280,752]', '[0,176][872,544]', '[0,544][872,752]', [
    ['Decrease Velocity', '[1164,88][1212,136]'], ['Increase Velocity', '[1220,88][1268,136]'],
  ]);
  checkStageBounds(parseHierarchy(phone), 'phone-lab');
  checkStageBounds(parseHierarchy(tablet), 'tablet-lab');
  assert.throws(() => checkStageBounds(parseHierarchy(phone.replace('1180', '1140')), 'phone-lab'), /encroaches/);
  assert.throws(() => checkStageBounds(parseHierarchy(tablet.replace('1164', '860')), 'tablet-lab'), /encroaches/);
  assert.throws(() => checkStageBounds(parseHierarchy(tablet.replace('1220', '1200')), 'tablet-lab'), /overlaps/);
  assert.throws(() => checkStageBounds(parseHierarchy(phone), 'tablet-lab'), /landscape/);
});

test('Android tablet practice rejects clipped or inert controls, overlap and displaced tiles', () => {
  const xml = stageHierarchy('[0,0][1280,800]', '[0,194][1280,555]', '[0,555][1280,745]', [
    ['Back', '[12,36][60,84]'], ['Touch. Input settings', '[380,36][508,84]'],
    ['Play', '[516,32][644,88]'], ['Restart', '[648,36][696,84]'],
    ['Switch to Score', '[704,36][752,84]'], ['Metronome', '[760,36][808,84]'],
    ['Tempo', '[812,36][904,84]'], ['Part · Both hands', '[912,36][1040,84]'],
    ['Repeat section', '[1048,36][1140,84]'], ['Practice controls', '[1148,34][1268,86]'],
  ]);
  const check = fixture => checkStageBounds(parseHierarchy(fixture), 'tablet-practice');
  check(xml);
  assert.throws(() => check(xml.replace('1268', '1300')), /clipped/);
  assert.throws(() => check(xml.replace('812', '792')), /overlaps/);
  assert.throws(() => check(xml.replace('clickable="true"', 'clickable="false"')), /actionable/);
  assert.throws(() => check(xml.replace('1280,555', '1250,555')), /align/);
  assert.throws(() => check(xml.replace('0,555', '0,525')), /align/);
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
  const hosted = androidRun(apk.stdout, evidence(...rows, ui('Tablet landscape', 'T-practice')).stdout, success.startedAt,
    { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted', GITHUB_RUN_ID: '1234', GITHUB_SHA: 'abc' });
  for (const panel of ['home', 'library', 'practice']) files.add(`test-results/screenshots/T-${panel}.png`);
  assert.match(assemble(hosted, [], files).violations.join(), /T-midi-lab\.png/);
  files.add('test-results/screenshots/T-midi-lab.png');
  assert.equal(assemble(hosted, [], files).exitCode, 0);
  assert.match(assemble({ ...hosted, results: hosted.results.slice(0, -1) }, [], files).violations.join(), /Tablet landscape/);
  const offline = androidRun(apk.stdout, evidence(...rows, ui('Tablet landscape', 'T-practice'),
    ui('Offline release', 'R-updated'), ui('Offline PDF correction', 'P-complete')).stdout, success.startedAt, releaseJob);
  assert.match(assemble(offline, [], files).violations.join(), /R-resume\.png.*P-corrected\.png/);
  for (const shot of ['R-progress', 'R-saved', 'R-resume', 'R-complete', 'R-updated',
    'P-preview', 'P-draft', 'P-corrected', 'P-wrong', 'P-advanced', 'P-complete']) {
    files.add(`test-results/screenshots/${shot}.png`);
  }
  assert.equal(assemble(offline, [], files).exitCode, 0);
  assert.match(assemble({ ...offline, results: offline.results.slice(0, -1) }, [], files).violations.join(),
    /Offline PDF correction: missing required Android pass/);
  const studies = [ui('Silent visual study', 'V-study'), ui('Measure jump', 'P-seek'), ui('Offline Concert', 'V-misses')];
  const motion = Object.keys(recordings).map(name => pass(`Screen samples: ${name}`, { category: 'Android UI', frameCount: 2 }));
  const workloads = ['Concert · Stardust Medium', 'Learn'].map(mode => pass(`Unrecorded workload: ${mode} · Touch C4 D4 E4`, {
    category: 'Android UI', input: 'release', actual: { oneCorePercent: 67, hwui: { rendered: 90, janky: 0, p95Ms: 15 } },
  }));
  const visuals = androidRun(apk.stdout, evidence(...rows, ui('Tablet landscape', 'T-practice'),
    ui('Offline release', 'R-updated'), ui('Offline PDF correction', 'P-complete'), ...studies, ...motion, ...workloads).stdout,
    success.startedAt, { ...releaseJob, KEYFLOW_HOSTED_VISUALS: '1' });
  const full = new Set([...files, ...studies.map(row => row.screenshot), ...galleryFiles]);
  assert.match(assemble(visuals, [], full).violations.join(), /timestamped frames/);
  for (const clip of Object.keys(recordings)) {
    if (clip === '05-chord' || clip === '06-held-note') continue;
    const record = visuals.results.find(row => row.name === `Screen samples: ${clip}`);
    if (Object.hasOwn(keyStudies, clip)) {
      record.frameCount = 3;
      record.input = 'debug';
      record.stroke = { onset: [180, 200], changed: [0, 0.91, 0.02] };
      record.actual = { rest: '000-0-140.png', down: '001-1400-1560.png', up: '002-3400-3610.png' };
      for (const file of Object.values(record.actual)) full.add(`test-results/${gallery}/frames/${clip}/${file}`);
      continue;
    }
    if (clip === '01-falling-notes' || clip === '02-wait-for-me') {
      const wait = clip === '02-wait-for-me';
      const gates = wait ? [9, 16, 21, 26, 31] : [5];
      const frame = i => `${String(i).padStart(3, '0')}-${i * 300}-${i * 300 + 200}.png`;
      const centers = wait ? [
        375, 375, 310, 360, ...Array(14).fill(375), 393, 407, 427, 427, 427, 456.5, 467, 478.5, 478.5, 478.5,
        499.5, 529.5, 529.5, 529.5,
      ] : [375, 375, 375, 343, 355, 375];
      record.frameCount = centers.length + (wait ? 1 : 0);
      for (let i = 0; i < record.frameCount; i++) full.add(`test-results/${gallery}/frames/${clip}/${frame(i)}`);
      record.input = 'release';
      record.roll = { rail: 556, beatPx: 362 / 7, inputs: wait ? [250, 2950, 5050, 6550, 8050, 9550] : [250], centers };
      if (wait) record.roll.wrongFlanks = Array.from({ length: gates[1] - gates[0] + 1 }, () => [0, 0]);
      record.actual = { from: frame(wait ? 2 : 3), gates: gates.map(frame) };
      continue;
    }
    full.add(`test-results/${gallery}/frames/${clip}/000-0-122.5.png`);
    full.add(`test-results/${gallery}/frames/${clip}/001-180.3-265.png`);
    if (Object.hasOwn(effectStudy, clip)) {
      record.input = 'release';
      record.actual = { counts: [0, 37], selection: { peak: 1, frame: '001-180.3-265.png', highlights: 37 } };
    } else if (clip.endsWith('-background')) {
      record.input = 'release';
      record.actual = [{ rules: 0, glints: 0 }, { rules: 0, glints: 47 }];
    }
  }
  const transition = visuals.results.find(row => row.name === 'Screen samples: 08-learn-concert');
  transition.input = 'release';
  transition.actual = { samples: 115840, changed: 48076, warm: 7298 };
  const chord = visuals.results.find(row => row.name === 'Screen samples: 05-chord');
  const times = ['31-312.3', '434.1-884.6', '989.4-1401.3', '1527.6-1950.3', '2054.9-2326.1', '2372-2936.9'];
  for (const clip of ['05-chord', '06-held-note']) {
    times.forEach((time, i) => full.add(`test-results/${gallery}/frames/${clip}/00${i}-${time}.png`));
  }
  chord.input = 'debug';
  chord.frameCount = times.length;
  chord.actual = {
    before: '002-989.4-1401.3.png', peak: '004-2054.9-2326.1.png', decay: '005-2372-2936.9.png', counts: [14, 19, 13],
  };
  const held = visuals.results.find(row => row.name === 'Screen samples: 06-held-note');
  held.input = 'debug';
  held.frameCount = times.length;
  held.chord = { before: 2, acceptedMs: [1736.2, 1772.5], flanks: [[0], [0], [0], [1], [14], [0]], firstKeyChanges: [1] };
  held.actual = { ...chord.actual, counts: [14] };
  const missing = /05-chord joint C4\/E4\/G4/;
  assert.match(assemble(visuals, [], full).violations.join(), missing);
  // All six originals had moving pixels and a passing receipt, but zero bright flanks.
  chord.chord = { before: 2, acceptedMs: [1736.2, 1772.5], flanks: times.map(() => [0, 0, 0]) };
  assert.match(assemble(visuals, [], full).violations.join(), missing);
  chord.chord.flanks[3] = [17, 12, 18];
  assert.match(assemble(visuals, [], full).violations.join(), missing);
  chord.chord.flanks[4] = [14, 19, 13];
  assert.equal(assemble(visuals, [], full).exitCode, 0);
  const black = visuals.results.find(row => row.name === 'Screen samples: 18-ebony');
  black.stroke.changed[2] = 0.87;
  assert.match(assemble(visuals, [], full).violations.join(), /18-ebony held and released/);
  black.stroke.changed[2] = 0.02;
  held.chord.firstKeyChanges = [4];
  assert.match(assemble(visuals, [], full).violations.join(), /06-held-note key/);
  held.chord.firstKeyChanges = [1];
  const sky = visuals.results.find(row => row.name === 'Screen samples: 14-learn-background');
  sky.actual[0].rules = 1;
  assert.match(assemble(visuals, [], full).violations.join(), /14-learn-background clear field/);
  sky.actual[0].rules = 0;
  const wrong = visuals.results.find(row => row.name === 'Screen samples: 02-wait-for-me').roll.wrongFlanks;
  wrong[2][1] = 6;
  assert.match(assemble(visuals, [], full).violations.join(), /02-wait-for-me forward/);
  wrong[2][1] = 0;
  // Each archived 51872515485 reversal must fail by itself, despite an
  // unchanged PASS receipt, complete frame set and correct eventual gates.
  for (const [clip, index, reversed] of [
    ['01-falling-notes', 4, 323.5], ['02-wait-for-me', 19, 375], ['02-wait-for-me', 24, 427],
  ]) {
    const { centers } = visuals.results.find(row => row.name === `Screen samples: ${clip}`).roll;
    const valid = centers[index];
    centers[index] = reversed;
    assert.deepEqual(assemble(visuals, [], full).violations,
      [`Hosted visual study: missing ${clip} forward G4 body travel and gate alignment.`]);
    centers[index] = valid;
  }
  const dust = visuals.results.find(row => row.name === 'Screen samples: 03-stardust');
  dust.actual.selection.frame = '000-0-122.5.png';
  assert.match(assemble(visuals, [], full).violations.join(), /03-stardust off-tile/);
  dust.actual.selection.frame = '001-180.3-265.png';
  transition.actual.warm = 0;
  assert.match(assemble(visuals, [], full).violations.join(), /Learn-to-Concert runway/);
  transition.actual.warm = 7298;
  const stale = new Set(full);
  stale.delete(`test-results/${gallery}/frames/05-chord/${chord.actual.peak}`);
  stale.add(`test-results/${gallery}/frames/05-chord/004-2055-2326.1.png`);
  assert.match(assemble(visuals, [], stale).violations.join(), missing);
  const learn = visuals.results.find(row => row.name === workloads[1].name);
  learn.actual.hwui.p95Ms = null;
  assert.match(assemble(visuals, [], full).violations.join(), /Learn .* missing release CPU or HWUI/);
  learn.actual.hwui.p95Ms = 15;
  full.delete(`test-results/${gallery}/recordings/05-chord.apng`);
  assert.match(assemble(visuals, [], full).violations.join(), /05-chord\.apng/);
  transition.status = 'NOT RUN';
  assert.match(assemble(visuals, motion, full).violations.join(), /Screen samples: 08-learn-concert/);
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
