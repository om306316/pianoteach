import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { XMLParser } from 'fast-xml-parser';
import { androidFlows, resultLines } from '../testing/checks.mjs';
import {
  adbPath, applicationId as app, captureScreenshot, checkEmulator, devUrl, findTestEmulator,
  installOfflineRelease, requireReleaseContext, UsbPaused, verifyOffline, verifyUsb, windowState,
} from './emulator.mjs';

const root = resolve(import.meta.dirname, '..', '..');
const deploy = process.argv.length === 3 && process.argv[2] === '--deploy';
const resumePractice = process.argv.length === 4 && process.argv[2] === '--usb' && process.argv[3] === '--resume-ef';
const usb = resumePractice || (process.argv.length === 3 && process.argv[2] === '--usb');
const hostedDeploy = deploy && !usb && process.env.GITHUB_ACTIONS === 'true' &&
  process.env.RUNNER_ENVIRONMENT === 'github-hosted';
const owner = usb ? ['--user', '0'] : [];
const screenshots = join(root, 'test-results', 'screenshots', usb ? 'device' : '');
const picker = /^com\.(android|google\.android)\.documentsui$/;
const title = 'KeyFlow MIDI Validation';
const phrase = ['C4', 'D4', 'E4', 'G4'];
const virtual = 'Android Virtual MIDI';
const fake = 'Fake MIDI';

function report(name, input, expected, status, actual, screenshot, error, baseline) {
  console.log('KEYFLOW_RESULT ' + JSON.stringify({
    name, category: 'Android UI', method: 'ADB / UI Automator / screencap', input, expected,
    actual, status, screenshot, error, baseline,
  }));
  if (status === 'FAIL') process.exitCode = 1;
}

let serial;
let screen = [];
let lastShot;
let paused;

function verify() {
  if (paused) throw paused;
  if (usb) return verifyUsb(serial);
  assert(serial && serial === process.env.KEYFLOW_EMULATOR_SERIAL && findTestEmulator() === serial,
    'Expected the explicitly selected, booted KeyFlow_Test AVD');
}

function adb(...args) {
  assert(serial && (usb ? serial === process.env.KEYFLOW_USB_SERIAL :
    serial === process.env.KEYFLOW_EMULATOR_SERIAL && /^emulator-\d{4}$/.test(serial)));
  return execFileSync(adbPath, ['-s', serial, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 15000, maxBuffer: 8 * 1024 * 1024,
  });
}

const shell = (...args) => adb('shell', ...args.map(String)).toString().trim();

function shot(name) {
  const file = join(screenshots, `${name}.png`);
  captureScreenshot(serial, file, usb);
  lastShot = relative(root, file).replaceAll('\\', '/');
}

function failureShot(name) {
  try {
    shot(`${name}-failure`);
  } catch (error) {
    if (error instanceof UsbPaused) paused = error;
    // Never capture a non-KeyFlow window.
  }
}

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' });

export function parseHierarchy(output) {
  const start = output.indexOf('<hierarchy');
  const end = output.lastIndexOf('</hierarchy>');
  if (start < 0 || end < start) return [];
  const nodes = [];
  function visit(node) {
    const bounds = /^\[(\d+),(\d+)]\[(\d+),(\d+)]$/.exec(node.bounds);
    if (bounds) {
      const [, left, top, right, bottom] = bounds.map(Number);
      const labels = [node['content-desc'], node.text].filter(Boolean);
      if (right > left && bottom > top) {
        nodes.push({ labels, left, top, right, bottom, pkg: node.package, type: node.class, clickable: node.clickable === 'true',
          enabled: node.enabled !== 'false', scrollable: node.scrollable === 'true' });
      }
    }
    for (const child of [node.node ?? []].flat()) visit(child);
  }
  visit(xml.parse(output.slice(start, end + '</hierarchy>'.length)).hierarchy);
  return nodes;
}

function usbForeground() {
  verify();
  return shell('dumpsys window | grep mCurrentFocus=').match(/ u0 ([\w.]+)\//)?.[1];
}

function refresh(pkg) {
  if (usb && !matches(usbForeground(), pkg)) {
    screen = [];
    return;
  }
  // Force a PTY so the dumper can write directly to /dev/tty, not a file on shared storage.
  screen = parseHierarchy(shell('-tt', 'uiautomator', 'dump', '/dev/tty'));
}

const matches = (label, selector) => typeof selector === 'string' ? label === selector : selector.test(label);
const find = (selector, pkg = app) => screen.find(node => matches(node.pkg, pkg) &&
  (typeof selector === 'function' ? selector(node) : node.labels.some(label => matches(label, selector))));
const label = (node, selector) => node.labels.find(text => matches(text, selector));

function inputFor(pkg, ...args) {
  if (usb) {
    assert((pkg === app || picker.test(pkg)) && usbForeground() === pkg,
      'Refusing input outside the expected window');
  } else verify();
  shell('input', ...args.map(value => typeof value === 'number' ? Math.round(value) : value));
  screen = [];
}
const input = (...args) => inputFor(app, ...args);

function scroll(direction, pkg) {
  const area = find(node => node.scrollable && !node.type.includes('Horizontal'), pkg);
  if (!area) return false;
  const x = (area.left + area.right) / 2;
  const inset = (area.bottom - area.top) * 0.22;
  const top = area.top + inset;
  const bottom = area.bottom - inset;
  inputFor(area.pkg, 'swipe', x, direction > 0 ? bottom : top, x, direction > 0 ? top : bottom, 430);
  return true;
}

async function wait(selector, { direction = 0, pkg = app, tries = direction ? 9 : 5, enabled = false } = {}) {
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt || !screen.length) refresh(pkg);
    const node = find(selector, pkg);
    if (node && (!enabled || node.enabled)) return node;
    if (!node && direction && attempt + 1 < tries) scroll(direction, pkg);
    await sleep(220);
  }
  if (!usb && process.env.GITHUB_ACTIONS === 'true') {
    const labels = screen.filter(n => n.pkg === app || picker.test(n.pkg)).flatMap(n => n.labels);
    console.error('Visible test UI:', JSON.stringify(labels).slice(0, 2000));
  }
  throw new Error(`Missing ${enabled ? 'enabled ' : ''}element: ${String(selector)} in ${pkg}`);
}

function tap(node) {
  assert(node.enabled, 'Cannot press a disabled element');
  inputFor(node.pkg, 'tap', (node.left + node.right) / 2, (node.top + node.bottom) / 2);
}

async function press(selector, direction = 0, pkg = app) {
  tap(await wait(selector, { direction, pkg, enabled: true }));
}

async function launch(first) {
  screen = [];
  verify();
  const output = shell('am', 'start', ...owner, '-S', '-a', 'android.intent.action.VIEW', '-d', `'${devUrl}'`, app);
  assert(!/Error:|Exception/.test(output), 'Could not start the KeyFlow development URL');
  let splash = false;
  let focused = false;
  for (let i = 0; i < 50 && !focused; i++) {
    const state = windowState(serial);
    splash ||= state.splash;
    focused = state.focused;
    if (!focused) await sleep(250);
  }
  if (first) {
    report('Native splash window', app, 'WindowManager reports a visible KeyFlow splash surface',
      splash ? 'PASS' : 'NOT RUN', splash ? 'Observed a visible Android splash window' :
        'Not observed during startup polling; the opening capture alone is not evidence');
  }
  assert(focused, 'KeyFlow never took focus');
  if (first) shot('A-opening');
  const landing = await wait(/^(Where are you starting\?|Home)$/, { tries: 22 });
  const fresh = landing.labels.includes('Where are you starting?');
  if (fresh) {
    assert(first, 'Onboarding returned after saved practice');
    if (hostedDeploy) shot('A-onboarding');
    await press('Skip');
    await press('Go to Home', 1);
  }
  for (const tab of ['Home', 'Learn', 'Library', 'Progress', 'Settings']) await wait(tab);
  await wait(/^(Start first lesson|Start lesson|Continue)$/);
  if (hostedDeploy && first) {
    shot('A-home');
    await press('Learn');
    await wait('Learning path');
    await wait('Start lesson', { direction: 1 });
    shot('A-learn');
    await press('Home');
    await wait('KeyFlow');
  }
  await wait('Streak', { direction: 1 });
  return fresh;
}

async function startup() {
  assert(windowState(serial).focused, 'Run emulator.mjs --deploy and keep KeyFlow in focus first');
  assert(/\bDEBUGGABLE\b/.test(shell('dumpsys', 'package', app)), 'Expected a debug APK');
  const fresh = await launch(true);
  shot('A-dashboard');
  return `Opening screen cleared; ${fresh ? 'first-run Skip → Go to Home' : 'returning learner'}; dashboard, streak and five tabs`;
}

const heading = /^(?:<1|\d+) (?:sec|min|hr).* practiced · (\d+) attempts · \d+-day streak$/;

async function progress() {
  const node = await wait(node => node.labels.some(text => heading.test(text) || text === 'Your first notes start here'),
    { direction: -1 });
  const text = label(node, heading);
  return { text, attempts: text ? Number(heading.exec(text)[1]) : 0 };
}

async function stage(pitch, measure = 1) {
  const cue = new RegExp(`^Measure ${measure}\\. Play (?:Right )?${pitch}\\. Keyboard `);
  const target = label(await wait(cue), cue);
  const keys = await wait('Piano keyboard');
  const tiles = await wait('Falling notes');
  assert(tiles.bottom <= keys.top + 1 && Math.abs(tiles.left - keys.left) <= 1 &&
    Math.abs(tiles.right - keys.right) <= 1, 'Expected a tile runway above and aligned with the keyboard');
  return { target, keys };
}

async function gate(index) {
  const phase = index === 4 ? 'COMPLETED' : 'WAITING_FOR_INPUT';
  await wait(`${title} · 100 BPM · ${index}/4 · ${phase}`);
  if (index < 4) await stage(phrase[index]);
  else await wait(/Measure 1\. Complete\. Keyboard /);
}

const velocityControls = ['Decrease Velocity', 'Increase Velocity'];
const practiceControls = [
  'Back', 'Touch. Input settings', 'Play', 'Restart', 'Switch to Score', 'Metronome',
  'Tempo', 'Part · Both hands', 'Repeat section', 'Practice controls',
];

export function checkStageBounds(nodes, layout) {
  const visible = nodes.filter(node => node.pkg === app);
  const window = visible[0];
  assert(window, 'No KeyFlow window');
  if (layout === 'phone-lab') {
    assert(window.bottom - window.top > window.right - window.left, 'Expected the initial portrait phone');
  } else {
    assert(window.right - window.left === 1280 && window.bottom <= 800 && window.bottom - window.top >= 700,
      'Expected a 1280×800 landscape window allowing for system bars');
  }
  function element(name) {
    const box = visible.find(node => node.labels.includes(name));
    assert(box?.enabled, `Missing or disabled ${name}`);
    assert(box.left >= window.left && box.right <= window.right && box.top >= window.top && box.bottom <= window.bottom &&
      box.right - box.left >= 48 && box.bottom - box.top >= 48, `${name} clipped or too small`);
    return box;
  }
  const keys = element('Piano keyboard');
  const tiles = element('Falling notes');
  assert(Math.abs(tiles.bottom - keys.top) <= 1 && Math.abs(tiles.left - keys.left) <= 1 &&
    Math.abs(tiles.right - keys.right) <= 1, 'Falling notes must meet and align with the keyboard');
  const names = layout === 'tablet-practice' ? practiceControls : velocityControls;
  let previous;
  for (const name of names) {
    const control = element(name);
    assert(control.clickable, `${name} is not actionable`);
    assert(!previous || previous.right <= control.left, `${name} overlaps or precedes the prior control`);
    const separate = layout === 'tablet-practice' ? control.bottom <= tiles.top :
      layout === 'tablet-lab' ? control.left >= keys.right : control.top >= keys.bottom;
    assert(separate, `${name} encroaches on the playing area`);
    previous = control;
  }
  return `${layout} keyboard ${keys.right - keys.left}×${keys.bottom - keys.top}`;
}

async function checkVelocity(layout) {
  await wait('Velocity');
  await wait('100');
  const evidence = checkStageBounds(screen, layout);
  await press('Increase Velocity');
  await wait('101');
  await press('Decrease Velocity');
  await wait('100');
  return `${evidence}, Velocity 100 → 101 → 100`;
}

async function simulator(requested) {
  await press('Progress');
  const before = await progress();
  await press('Settings');
  if (hostedDeploy && requested === virtual) {
    await wait('Developer tools');
    shot('A-settings');
  }
  await press('Developer tools');
  await press(requested);
  await press('Connect simulator', 1);
  await wait('Disconnect simulator', { direction: 1 });
  const routes = [virtual, fake].filter(route => find(route));
  assert.equal(routes.length, 1, 'Expected one connected simulator source heading');
  const [source] = routes;
  if (requested === fake) assert.equal(source, fake, 'Fake MIDI selection did not take effect');
  const capture = name => shot(`C-${source === fake ? 'fake-' : ''}${name}`);
  await press('Start validation', -1);
  await gate(0);
  const phone = hostedDeploy ? `; ${await checkVelocity('phone-lab')}` : '';
  capture('first-target');
  await press('Send wrong note', 1);
  await gate(0);
  // A 220 ms note may have released before UI Automator becomes idle. Verify the real event log.
  await wait(new RegExp(`${source} NOTE_ON D4 62 `), { direction: 1 });
  await wait(new RegExp(`${source} NOTE_OFF D4 62 `), { direction: -1 });
  await gate(0);
  capture('wrong-still-C4');
  for (const [i, pitch] of phrase.entries()) {
    await press(`Send ${pitch}`, i === 0 ? -1 : 1);
    await gate(i + 1);
    capture(`after-${pitch}`);
  }
  await press('Disconnect simulator', -1);
  await wait('Disconnected');
  await press('Close developer tools');
  await press('Progress');
  assert.deepEqual(await progress(), before, 'Developer simulation changed learner progress');
  return { source, actual: `${source}; D4 on/off confirmed at 0/4, C4 → D4 → E4 → G4 → 4/4 complete, Progress unchanged${phone}` };
}

async function openPlayer() {
  await wait('Piece details');
  await wait(title);
  await wait(/\b100 BPM\b/, { direction: 1 });
  await wait(/C4–G4/, { direction: 1 });
  await press('Start practice', 1);
  await wait('Practice controls');
  for (const selector of [title, 'Wait for Me', 'Play', 'Practice progress', /Bar 1 .*100 BPM/]) {
    await wait(selector);
  }
}

function stageDownload(fixture) {
  verify();
  const name = basename(fixture);
  assert(name === 'validation.mid' || (!usb && ['clean.pdf', 'clean-draft.xml'].includes(name)));
  const file = `/sdcard/Download/${name}`;
  const bytes = readFileSync(fixture);
  if (shell(`if [ -e ${file} ]; then echo exists; fi`) === 'exists') {
    assert(adb('exec-out', 'cat', file).equals(bytes), `Refusing to replace a different Download/${name}`);
  } else {
    adb('push', fixture, file);
  }
  shell('am', 'broadcast', ...owner, '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', `file://${file}`);
  return bytes.length;
}

async function pickDownload(filename) {
  await wait(() => true, { pkg: picker });
  if (!find(filename, picker)) {
    const drawer = /^(Show roots|Show navigation drawer|Open navigation drawer)$/i;
    if (find(drawer, picker)) await press(drawer, 0, picker);
    await press(/^Downloads?$/i, 0, picker);
  }
  await press(filename, 1, picker);
}

async function importMidi() {
  const size = stageDownload(join(root, 'tests', 'fixtures', 'midi', 'validation.mid'));
  await press('Library');
  if (hostedDeploy) {
    await wait('Search');
    await wait('Import');
    shot('D-library');
  }
  await press('Import');
  await wait('Import your own song');
  if (hostedDeploy) shot('D-import-center');
  await press(/^(Import MIDI|MIDI file)$/, 1);
  await pickDownload(/^validation\.mid(?:,|$)/i);
  await wait('Review import');
  await wait(/4 notes · C4–G4/);
  for (const [index, pitch] of phrase.entries()) {
    if (index > 0) await press('Next note', 1);
    await wait(new RegExp(`^${pitch} · Right · 1 beats?$`), { direction: -1 });
    await wait(`Starts at beat ${index}`, { direction: 1 });
    if (index === 0) shot('D-import');
  }
  await press('Save to library', 1);
  await openPlayer();
  shot('D-player');
  await press('Back');
  for (let i = 0; i < 3; i++) {
    await wait(() => true);
    if (find('Library') && find('Settings')) break;
    input('keyevent', 'KEYCODE_BACK');
  }
  await wait('Library');
  return `${size} bytes selected via Android picker, C4 D4 E4 G4 on beats 0–3; ${title} saved, 100 BPM, player opened`;
}

async function search(query = 'Validation', piece = title) {
  await press('Library');
  await wait('Search', { direction: -1 });
  if (find('Clear')) await press('Clear');
  await press(node => node.type === 'android.widget.EditText' &&
    node.labels.some(text => ['Search', 'Title or composer'].includes(text)));
  input('text', query);
  await wait(node => node.type === 'android.widget.EditText' && node.labels.some(text => text.toLowerCase() === query.toLowerCase()));
  if (/mInputShown=true|isInputViewShown\(\)=true/.test(shell('dumpsys', 'input_method'))) {
    input('keyevent', 'KEYCODE_BACK');
  }
  return wait(node => node.labels.some(text => text.includes(piece) && !/^(Favorite |Remove )/.test(text)),
    { direction: 1 });
}

async function library() {
  const row = await search();
  shot('B-search');
  tap(row);
  await wait('Piece details');
  shot('B-details');
  await openPlayer();
  shot('B-practice');
  return `${title} found by query, details and Wait for Me practice opened`;
}

// Touch uses the announced natural-key range, not a device resolution or a guessed first octave.
export function touchPoint({ keys, target }, pitch) {
  const range = /Keyboard ([A-G]\d+)–([A-G]\d+)/.exec(target);
  assert(range, 'No keyboard range in the current cue');
  const natural = name => 7 * Number(name.slice(1)) + 'CDEFGAB'.indexOf(name[0]);
  const offset = natural(pitch) - natural(range[1]);
  const count = natural(range[2]) - natural(range[1]) + 1;
  assert(offset >= 0 && offset < count, `${pitch} outside announced keyboard`);
  return [keys.left + (offset + 0.5) * (keys.right - keys.left) / count,
    keys.top + 0.8 * (keys.bottom - keys.top)];
}

let saved;
async function verifyProgress(capture = false) {
  const total = await progress();
  assert(total.attempts > 0 && !total.text.startsWith('0 sec'), 'No time or attempts in Progress');
  await press('Accuracy', 1);
  await wait('Daily note accuracy · 0–100%');
  if (capture && hostedDeploy) shot('E-trend');
  await wait('Note accuracy', { direction: 1 });
  const pattern = new RegExp(`^(\\d+) / ${total.attempts}\\s*·\\s*(\\d+)%$`);
  const score = label(await wait(pattern, { direction: 1 }), pattern);
  const [, correct, percent] = pattern.exec(score);
  assert.equal(Number(percent), Math.round(Number(correct) * 100 / total.attempts));
  assert(Number(correct) >= 4, 'Missing correct notes in Progress');
  return { ...total, score };
}

async function configureTiles(capture) {
  await press('Practice controls');
  await wait('View');
  await press('Falling notes');
  await press('All notes');
  if (capture) {
    await wait('Keyboard range');
    shot('E-controls');
  }
  await press('Apply controls', 1);
}

async function practice(before) {
  await press(/\. Input settings$/);
  await press('Touch');
  await wait(/^Play the on-screen keys\./);
  if (hostedDeploy) shot('E-instruments');
  await press('Back');
  await wait('Touch. Input settings');
  await configureTiles(true);
  await press('Play');
  await stage('C4');
  await press('Pause');
  await wait(/Measure 1\. Paused/);
  await press('Resume');
  for (const pitch of phrase) {
    const point = touchPoint(await stage(pitch), pitch);
    shot(`E-target-${pitch}`);
    if (pitch === 'G4') console.log('Practice HWUI:', diagnostics());
    input('swipe', ...point, ...point, 720);
  }
  await wait('Practice complete');
  await wait('100% accuracy');
  await wait('4 correct · 0 wrong · 0 missed · 0 extra');
  const time = /^Wait for Me · (?!0 sec)/;
  const duration = label(await wait(time), time);
  shot('E-complete');
  await press('View progress', 1);
  saved = await verifyProgress(true);
  assert.equal(saved.attempts, before.attempts + 4, 'Expected exactly four new attempts');
  shot('E-progress');
  return `${duration}, 4 correct, 100% accuracy; ${saved.text}; ${saved.score}`;
}

async function persistence() {
  await press('Home');
  await wait('KeyFlow', { direction: -1 });
  const pid = shell('pidof', '-s', app);
  assert(/^\d+$/.test(pid), 'No foreground KeyFlow process');
  input('keyevent', 'KEYCODE_HOME');
  for (let i = 0; i < 10 && windowState(serial).focused; i++) await sleep(300);
  assert(!windowState(serial).focused, 'Did not observe backgrounding');
  verify();
  const resumed = shell('am', 'start', ...owner, '-W', '-a', 'android.intent.action.MAIN',
    '-c', 'android.intent.category.LAUNCHER', '-n', `${app}/.MainActivity`);
  assert(/^Status:\s*ok\b/im.test(resumed), 'Could not resume KeyFlow');
  await wait('KeyFlow');
  assert.equal(shell('pidof', '-s', app), pid, 'The warm resume started a new process');
  await press('Progress');
  assert.deepEqual(await verifyProgress(), saved, 'Progress changed on warm resume');
  shot('F-resumed');
  await launch(false);
  await search();
  await wait(/\bFinished\b/, { direction: 1 });
  shot('F-finished');
  await press('Progress');
  assert.deepEqual(await verifyProgress(), saved, 'Progress changed after reopening');
  shot('F-reopened');
  return `Warm resume and cold reopen without setup, ${title} Finished; ${saved.text}; ${saved.score}`;
}

async function coldRelease() {
  await verifyOffline(serial);
  screen = [];
  shell('am', 'force-stop', '--user', '0', app);
  assert.equal(shell(`pidof -s ${app} || true`), '', 'KeyFlow still running before cold launch');
  const launch = shell('am', 'start', '--user', '0', '-W', '-a', 'android.intent.action.MAIN',
    '-c', 'android.intent.category.LAUNCHER', '-n', `${app}/.MainActivity`);
  assert.match(launch, /^Status:\s*ok\b/im);
  assert.match(launch, /^LaunchState:\s*COLD\b/im);
  await wait('Home', { tries: 18 });
  assert(windowState(serial).focused, 'The release never took focus');
  assert.match(shell('pidof', '-s', app), /^\d+$/);
  console.log('Cold release launcher:', launch);
}

async function playKey(pitch, measure = 1) {
  const point = touchPoint(await stage(pitch, measure), pitch);
  input('swipe', ...point, ...point, 720);
}

async function offlineLesson() {
  const rows = resultLines(readFileSync(join(root, 'test-results', 'logs', 'android.log'), 'utf8'));
  const before = rows.find(row => row.name === 'Flow F: Persistence' && row.status === 'PASS')?.baseline;
  assert(before?.attempts === 4 && before.score && before.text, 'Missing the same-job debug Progress baseline');
  await installOfflineRelease(serial);
  await coldRelease();
  await press('Progress');
  assert.deepEqual(await verifyProgress(), before, 'Progress changed during the offline upgrade');
  shot('R-progress');
  const row = await search();
  await wait(/\bFinished\b/, { direction: 1 });
  tap(row);
  await openPlayer();
  await wait('Touch. Input settings');
  await press('Play');
  await wait('Pause');
  await playKey('C4');
  await stage('D4');
  await wait('25% through · 100% accurate');
  shot('R-saved');
  await press('Back');
  await wait('Piece details', { direction: -1 });
  await wait('Resume', { direction: 1 });

  await coldRelease();
  tap(await search());
  await wait('Piece details');
  await wait('Measure 1 · 25%', { direction: 1 });
  await press('Resume', 1);
  await wait('Practice controls');
  await press('Resume');
  await wait('Pause');
  await stage('D4');
  await wait('25% through · 100% accurate');
  shot('R-resume');
  for (const pitch of phrase.slice(1)) await playKey(pitch);
  await wait('Practice complete');
  await wait('4 correct · 0 wrong · 0 missed · 0 extra');
  shot('R-complete');
  await press('View progress', 1);
  const after = await verifyProgress();
  assert.equal(after.attempts, before.attempts + 4, 'Resuming a saved run lost or duplicated attempts');
  assert.match(after.score, /^8 \/ 8\s*·\s*100%$/);
  shot('R-updated');
  await verifyOffline(serial);
  return `In-place release; airplane mode, Wi-Fi off, no default network, reverse or Metro. ` +
    `Cold launch: ${title} Finished; ${before.text}; ${before.score}. C4 saved; second cold launch resumed ` +
    `at 25% on D4, D4 E4 G4 completed; ${after.text}; ${after.score}`;
}

async function offlinePrint() {
  await verifyOffline(serial);
  const { printDraft } = await import('../../tests/music-fixtures.ts');
  const draft = join(process.env.RUNNER_TEMP, 'clean-draft.xml');
  writeFileSync(draft, printDraft, { flag: 'wx' });
  stageDownload(join(root, 'tests', 'fixtures', 'pdf', 'clean.pdf'));
  stageDownload(draft);
  await press('Library');
  await press('Import');
  await wait('Import your own song');
  await press('PDF sheet music', 1);
  await pickDownload(/^clean\.pdf(?:,|$)/i);
  await wait('Printed score');
  await wait('Original page 1, magnify', { direction: 1 });
  await wait('Remove page 1', { direction: 1 });
  shot('P-preview');
  await press('Pair page exports', 1);
  await pickDownload(/^clean-draft\.xml(?:,|$)/i);
  await wait('Review printed score');
  await wait(/13 notes/, { direction: 1 });
  await wait(/^F#4 · Right · 1 beats?$/, { direction: 1 });
  shot('P-draft');
  await press('Edit note', 1);
  await wait('Interpreted notes', { direction: -1 });
  await press('Increase Pitch · F#4', 1);
  await wait('Pitch · G4');
  await press('Apply correction', 1);
  await wait(/^G4 · Right · 1 beats?$/, { direction: -1 });
  shot('P-corrected');
  await press(/^I reviewed the notes and timing\b/, 1);
  await press('Generate lesson', 1);
  await wait('Piece details');
  await wait(/\bReviewed\b/);
  await press('Start practice', 1);
  await wait('Wait for Me');
  console.log('Before offline printed practice HWUI:', diagnostics());
  await press('Play');
  await sleep(450);
  shot('P-approach');
  await wait('Pause');
  const first = await stage('G4');
  shot('P-locked');
  // Touch the old F#4, between F4 and G4 in the black-key band.
  const x = (touchPoint(first, 'F4')[0] + touchPoint(first, 'G4')[0]) / 2;
  const y = first.keys.top + 0.3 * (first.keys.bottom - first.keys.top);
  input('swipe', x, y, x, y, 300);
  await stage('G4');
  await wait('0% through · 0% accurate');
  shot('P-wrong');
  const { page1 } = JSON.parse(readFileSync(join(root, 'tests', 'fixtures', 'expected', 'pdf.json'), 'utf8'));
  const { noteName } = await import('../../src/contracts/music.ts');
  for (const [bar, , beat, , note] of page1.notes) {
    // The next pitch cue can appear while the tile is still approaching its gate.
    await wait(`Bar ${bar} · Beat ${beat + 1} · 60 BPM`);
    await playKey(noteName(note), bar);
    if (bar === 1 && beat === 0) {
      await stage('A4');
      shot('P-advanced');
    }
  }
  await wait('Practice complete');
  await wait('13 correct · 1 wrong · 0 missed · 0 extra');
  shot('P-complete');
  console.log('Offline release HWUI:', diagnostics());
  await verifyOffline(serial);
  return 'Local page 1 preview, paired MusicXML, F#4 corrected to G4; old pitch held at 0%, G4 advanced to A4; ' +
    'four bars, 13 correct, 1 wrong, 0 missed, 0 extra. No recognition service used.';
}

async function offlineRelease() {
  requireReleaseContext(process.env);
  serial = findTestEmulator();
  verify();
  for (const [name, fixture, expected, exercise] of [
    ['Offline release', 'Embedded release and saved debug lesson',
      'Two offline cold starts, preserved Progress, checkpoint resume and completion', offlineLesson],
    ['Offline PDF correction', 'Original clean.pdf and deliberately imperfect page 1 XML',
      'Local preview, corrected opening and all 13 printed notes playable offline', offlinePrint],
  ]) {
    lastShot = undefined;
    try {
      const actual = await exercise();
      report(name, fixture, expected, 'PASS', actual, lastShot);
    } catch (error) {
      failureShot(name === 'Offline release' ? 'R' : 'P');
      report(name, fixture, expected, 'FAIL', 'Offline exercise stopped at an unmet condition', lastShot, error.message);
      return;
    }
  }
}

async function studyTiles(layout) {
  assert(hostedDeploy && !usb);
  // Inspect real curriculum selections before playback. Neither demo writes a grade.
  for (const [name, query, piece, bar, pitches] of [
    ['triads', 'third', 'Change just the third', 4, 'Right C4 D sharp 4 G4'],
    ['hands', 'waves', 'Two waves in six', 1, 'Left C3 · Right C4'],
  ]) {
    tap(await search(query, piece));
    await wait('Piece details');
    await wait(piece);
    for (let i = 1; i < bar; i++) await press('Increase From measure', 1);
    await press('Hear demo', -1);
    await wait('Demo · not graded');
    await wait('Play');
    await wait('Falling notes');
    await wait('Piano keyboard');
    const cue = `Measure ${bar}. Play ${pitches}. Keyboard `;
    const target = await wait(node => node.labels.some(text => text.startsWith(cue)));
    if (layout === 'tablet') assert(target.labels.includes(`${cue}C2–C7`), 'Expected the full keyboard');
    shot(`S-${layout}-${name}`);
    await press('Back');
    await wait('Piece details', { direction: -1 });
    await press('Back');
    await wait('Library');
  }
}

async function tabletScreens() {
  await launch(false);
  await wait(node => node.left === 0 && node.top === 0 && node.right === 1280 && node.bottom === 800);
  assert(find('Home').bottom <= find('Settings').top, 'Expected the tablet navigation rail');
  shot('T-home');
  await press('Learn');
  await wait('Learning path');
  shot('T-learn');
  await press('Progress');
  await progress();
  shot('T-progress');
  await press('Month');
  await wait('Last 30 days');
  shot('T-month');
  await press('Week');
  await wait('Last 7 days');
  const row = await search();
  shot('T-library');
  tap(row);
  await openPlayer();
  await configureTiles(false);
  const { target } = await stage('C4');
  assert.match(target, /Keyboard C2–C7$/, 'Fit should show all 61 keys on this tablet');
  const player = checkStageBounds(screen, 'tablet-practice');
  shot('T-practice');
  const screenshot = lastShot;
  await press('Switch to Score');
  await wait('Measure 1, C4');
  await wait('Piano keyboard');
  shot('T-score');
  await press('Switch to Both');
  await wait('Measure 1, C4');
  await stage('C4');
  shot('T-both');
  await press('Switch to Keyboard');
  await wait('Piano keyboard');
  await wait('Switch to Falling notes');
  shot('T-keys');
  await press('Switch to Falling notes');
  await stage('C4');
  checkStageBounds(screen, 'tablet-practice');
  // Inspect the idle player, but exercise actual touch input only in the ungraded lab.
  await press('Touch. Input settings');
  await wait('Instruments');
  shot('T-instruments');
  await press('Back');
  await wait('Practice controls');
  await press('Back');
  await wait('Piece details', { direction: -1 });
  await press('Back');
  await press('Settings');
  await press('Developer tools');
  await press(fake);
  await press('Connect simulator');
  await press('Start validation');
  await gate(0);
  await wait(fake);
  const lab = await checkVelocity('tablet-lab');
  shot('T-midi-lab');
  const point = touchPoint(await stage('C4'), 'C4');
  input('swipe', ...point, ...point, 200);
  await gate(1);
  await press('Disconnect simulator');
  await wait('Disconnected');
  await press('Close developer tools');
  await studyTiles('tablet');
  await press('Progress');
  assert.deepEqual(await verifyProgress(), saved, 'Tablet inspection changed learner Progress');
  return { screenshot, actual: `1280×800 dp; ${player}, 61 keys, all four views; ${lab}; C4 touch advanced to D4, ` +
    'C4 D#4 G4 and two-hand study previews on phone and tablet, Progress unchanged' };
}

function wm(key, ...args) {
  assert(hostedDeploy && !usb, 'Display overrides require a GitHub-hosted emulator deployment');
  verify();
  return shell('wm', key, ...args);
}

function displaySetting(key) {
  const output = wm(key);
  const physical = new RegExp(`^Physical ${key}: (\\S+)`, 'm').exec(output)?.[1];
  assert(physical, `Cannot read Android display ${key}`);
  return { physical, override: new RegExp(`^Override ${key}: (\\S+)`, 'm').exec(output)?.[1] };
}

async function tabletLandscape() {
  const changes = [];
  const errors = [];
  let result;
  lastShot = undefined;
  try {
    await studyTiles('phone');
    for (const [key, value] of [['density', '160'], ['size', '1280x800']]) {
      const { physical, override } = displaySetting(key);
      if ((override ?? physical) === value) continue;
      assert(!override, `Refusing to replace an existing ${key} override`);
      changes.push([key, value]);
      wm(key, value);
      assert.equal(displaySetting(key).override, value, `Android did not apply ${key}`);
    }
    result = await tabletScreens();
  } catch (error) {
    errors.push(error.message);
    failureShot('T');
  } finally {
    for (const [key, value] of changes.reverse()) {
      try {
        const { override } = displaySetting(key);
        if (!override) continue;
        assert.equal(override, value, `Refusing to reset another ${key} override`);
        wm(key, 'reset');
        assert(!displaySetting(key).override, `Could not reset ${key}`);
      } catch (error) {
        errors.push(error.message);
      }
    }
  }
  report('Tablet landscape', 'KeyFlow_Test · 1280×800 at 160 dpi · saved MIDI validation piece',
    'Login-free Home, Library, separate practice controls, aligned tiles and keys, working lab Velocity and C4',
    errors.length ? 'FAIL' : 'PASS', result?.actual ?? 'Tablet check stopped', result?.screenshot ?? lastShot,
    errors.join('; ') || undefined);
}

function diagnostics() {
  try {
    verify();
    const data = shell('dumpsys', 'gfxinfo', app, 'framestats');
    const frames = data.split('\n').map(line => line.trim()).filter(line =>
      /^(Total frames rendered|Janky frames|(?:50|90|95|99)th percentile):/.test(line));
    if (!frames.some(line => /^Total frames rendered:\s*[1-9]/.test(line))) return;
    return frames.join('; ');
  } catch {
    // HWUI counters are optional and not end-to-end latency or Skia frame measurements.
  }
}

async function main() {
  let reason;
  let problem;
  const args = process.argv.slice(2);
  try {
    if (args.length && !deploy && !usb) throw new Error('Usage: node tools/android/flows.mjs [--deploy | --usb [--resume-ef]]');
    // A prerequisite SKIP is a clean exit, not permission to use an old app on an existing AVD.
    serial = usb ? process.env.KEYFLOW_USB_SERIAL : deploy ? await checkEmulator(true) : findTestEmulator();
    if (usb) verify();
    if (!serial) reason = deploy ? 'No verified debug installation and launch' : 'No explicitly selected booted KeyFlow_Test AVD';
    else {
      if (deploy) process.env.KEYFLOW_EMULATOR_SERIAL = serial;
      verify();
      mkdirSync(screenshots, { recursive: true });
    }
  } catch (error) {
    if (error instanceof UsbPaused) paused = error;
    else if (!deploy && error.code === 'ENOENT') reason = 'ADB not installed';
    else problem = error.message;
  }
  async function run(id, test, blocked) {
    const [name, input, expected] = androidFlows[id];
    const result = (status, actual, error) => {
      report(`Flow ${id}: ${name}`, input, expected, status, actual, lastShot, error,
        hostedDeploy && id === 'F' && status === 'PASS' ? saved : undefined);
      return status === 'PASS';
    };
    lastShot = undefined;
    if (paused) return result('NOT RUN', paused.message);
    if (problem && id === 'A') return result('FAIL', 'Android preflight refused', problem);
    if (reason || blocked) return result('SKIP', reason || blocked);
    try {
      verify();
      return result('PASS', await test());
    } catch (error) {
      if (error instanceof UsbPaused) {
        paused = error;
        return result('NOT RUN', error.message);
      }
      failureShot(id);
      return result('FAIL', 'Flow stopped at an unmet condition', error.message);
    }
  }

  if (resumePractice) {
    if (problem) throw new Error(problem);
    const played = await run('E', async () => {
      assert(windowState(serial).focused && /\bDEBUGGABLE\b/.test(shell('dumpsys', 'package', app)),
        'Open the debug Home screen with the validation piece already imported');
      await press('Progress');
      const before = await progress();
      await library();
      return practice(before);
    });
    await run('F', persistence, !played && 'Saved Touch session required');
    return;
  }
  const ready = await run('A', startup);
  const routes = new Map();
  const lab = await run('C', async () => {
    for (const requested of [virtual, fake]) {
      if (routes.has(requested)) continue;
      lastShot = undefined;
      try {
        if (routes.get(virtual)?.status === 'FAIL') await launch(false);
        const { source, actual } = await simulator(requested);
        if (source !== requested) routes.set(requested, { status: 'SKIP', actual: `Fell back to ${source}` });
        routes.set(source, { status: 'PASS', actual, screenshot: lastShot });
      } catch (error) {
        if (error instanceof UsbPaused) throw error;
        failureShot(requested === fake ? 'C-fake' : 'C-virtual');
        routes.set(requested, { status: 'FAIL', actual: 'Simulator exercise failed', error: error.message, screenshot: lastShot });
      }
    }
    const results = [...routes.values()];
    const failure = results.find(row => row.status === 'FAIL');
    if (failure) throw new Error(failure.error);
    return results.map(row => row.actual).join('; ');
  }, !ready && 'Startup required');
  for (const route of [virtual, fake]) {
    const row = routes.get(route);
    report(`${route} route`, title, 'Exercise this specific MIDI route', row?.status ?? (paused ? 'NOT RUN' : 'SKIP'),
      row?.actual ?? paused?.message ?? reason ?? 'Startup required', row?.screenshot, row?.error);
  }
  let before;
  const imported = await run('D', async () => {
    if (!lab) await launch(false);
    await press('Progress');
    before = await progress();
    return importMidi();
  }, !ready && 'Startup required');
  const opened = await run('B', library, !imported && 'Validation import required');
  const played = await run('E', () => practice(before), !opened && 'Library playback required');
  const frames = ready && !paused && diagnostics();
  report('HWUI frame diagnostics', app, 'Android gfxinfo counters (not a performance gate)',
    frames ? 'PASS' : paused ? 'NOT RUN' : 'SKIP', frames || paused?.message || reason || 'No frame counters available');
  const persisted = await run('F', persistence, !played && 'Saved Touch session required');
  if (hostedDeploy && ready && lab && imported && opened && played && persisted) await tabletLandscape();
}

if (import.meta.main) {
  if (process.argv.length === 3 && process.argv[2] === '--offline-release') await offlineRelease();
  else await main();
}
