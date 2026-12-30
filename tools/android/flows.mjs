import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { XMLParser } from 'fast-xml-parser';
import { tsImport } from 'tsx/esm/api';
import { androidFlows, resultLines } from '../testing/checks.mjs';
import {
  adbPath, applicationId as app, captureScreenshot, checkEmulator, devUrl, findTestEmulator,
  installOfflineRelease, requireReleaseContext, UsbPaused, verifyOffline, verifyUsb, windowState,
} from './emulator.mjs';
import { effectStudy, hostedVisuals, requireVisualJob } from './visual-evidence.mjs';

const root = resolve(import.meta.dirname, '..', '..');
const deploy = process.argv.length === 3 && process.argv[2] === '--deploy';
const resumePractice = process.argv.length === 4 && process.argv[2] === '--usb' && process.argv[3] === '--resume-ef';
const usb = resumePractice || (process.argv.length === 3 && process.argv[2] === '--usb');
const hostedDeploy = deploy && !usb && process.env.GITHUB_ACTIONS === 'true' &&
  process.env.RUNNER_ENVIRONMENT === 'github-hosted';
const visualJob = process.env.KEYFLOW_HOSTED_VISUALS === '1';
const owner = usb ? ['--user', '0'] : [];
const screenshots = join(root, 'test-results', 'screenshots', usb ? 'device' : '');
const picker = /^com\.(android|google\.android)\.documentsui$/;
const title = 'KeyFlow MIDI Validation';
const phrase = ['C4', 'D4', 'E4', 'G4'];
const [{ pianoGeometry, pianoCamera, keyProfile, labelFrame }, { noteName }] = await Promise.all([
  tsImport('../../src/visuals/piano.ts', import.meta.url),
  tsImport('../../src/contracts/music.ts', import.meta.url),
]);
const pitches = new Map(Array.from({ length: 128 }, (_, pitch) => [noteName(pitch), pitch]));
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
let visuals;

function verify() {
  if (paused) throw paused;
  if (usb) return verifyUsb(serial);
  assert(serial && serial === process.env.KEYFLOW_EMULATOR_SERIAL && findTestEmulator() === serial,
    'Expected the explicitly selected, booted KeyFlow_Test AVD');
}

function adb(...args) {
  assert(serial && (usb ? serial === process.env.KEYFLOW_USB_SERIAL :
    serial === process.env.KEYFLOW_EMULATOR_SERIAL && /^emulator-\d{4}$/.test(serial)));
  try {
    return execFileSync(adbPath, ['-s', serial, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 15000, maxBuffer: 8 * 1024 * 1024,
    });
  } catch (error) {
    if (error.code === 'ETIMEDOUT') {
      const operation = args[0] !== 'shell' ? args[0] : args[1] === '-tt' ? 'uiautomator dump' :
        args[1] === 'input' ? `input ${args[2]}` : args[1].split(' ')[0];
      error.message = `ADB ${operation} timed out after 15 seconds`;
    }
    throw error;
  }
}

const shell = (...args) => adb('shell', ...args.map(String)).toString().trim();

function shot(name) {
  const file = join(screenshots, `${name}.png`);
  if (visuals) visuals.still(name, file);
  else captureScreenshot(serial, file, usb);
  lastShot = relative(root, file).replaceAll('\\', '/');
}

function failureShot(name) {
  lastShot = undefined;
  try {
    shot(`${name}-failure`);
  } catch (error) {
    if (error instanceof UsbPaused) paused = error;
    if (visuals) console.warn(`${name}: ${error.message.startsWith('Capture refused:') ? error.message : 'No verified failure capture'}`);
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
          enabled: node.enabled !== 'false', focused: node.focused === 'true',
          selected: node.selected === 'true', scrollable: node.scrollable === 'true',
          checked: node.checkable === 'true' ? node.checked === 'true' : undefined });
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

export function readHierarchy(query, hosted) {
  // UI Automator can spend ten seconds waiting for idle before walking a busy
  // window. Only the read may be repeated, never a tap, swipe or MIDI command.
  const read = () => parseHierarchy(query('-tt', 'uiautomator', 'dump', '/dev/tty'));
  try {
    return read();
  } catch (error) {
    if (!hosted || error.code !== 'ETIMEDOUT') throw error;
    console.warn('Hosted UI Automator dump timed out; reading a fresh hierarchy once');
    return read();
  }
}

function refresh(pkg) {
  screen = [];
  if (usb && !matches(usbForeground(), pkg)) return;
  screen = readHierarchy(shell, hostedDeploy || !!visuals);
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
    const labels = screen.filter(n => n.pkg === app || (!visuals && picker.test(n.pkg))).flatMap(n => n.labels);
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

async function choose(name) {
  const option = await wait(name, { direction: 1, enabled: true });
  if (!option.selected) tap(option);
  await wait(node => node.selected && node.labels.includes(name), { enabled: true });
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
  if (first) {
    try {
      shot('A-opening');
    } catch (error) {
      // The startup observation may be the null-window handoff, not a drawable KeyFlow window.
      if (!visuals || !error.message.startsWith('Capture refused:')) throw error;
      report('Opening capture', app, 'Unambiguous foreground window', 'NOT RUN', error.message);
    }
  }
  const landing = await wait(/^(Where are you starting\?|Home)$/, { tries: 22 });
  const fresh = landing.labels.includes('Where are you starting?');
  if (fresh) {
    assert(first, 'Onboarding returned after saved practice');
    if (hostedDeploy) shot('A-onboarding');
    await press('Skip');
    await press('Go to Home', 1);
  }
  for (const tab of ['Home', 'Learn', 'Library', 'Discover', 'Profile']) await wait(tab);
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

export function trendTarget(nodes, days) {
  const visible = nodes.filter(node => node.pkg === app && node.enabled);
  const weekly = days === 7;
  if (!visible.some(node => node.labels.includes(`Last ${days} days`)) ||
      !visible.some(node => node.labels.some(text => text.startsWith(weekly ? 'Daily high:' : '5-day high:')))) return;
  const chips = visible.filter(node => node.clickable && (node.labels.includes('Week') || node.labels.includes('Month')));
  if (chips.length !== 2 || !chips.some(node => node.selected && node.labels.includes(weekly ? 'Week' : 'Month'))) return;
  return chips.find(node => !node.selected && node.labels.includes(weekly ? 'Month' : 'Week') &&
    node.right - node.left >= 48 && node.bottom - node.top >= 48);
}

async function tabletTrend(days) {
  // The tab may still be moving when its heading appears. Don't reuse pre-capture coordinates or tap a text child.
  screen = [];
  await wait(`Last ${days} days`);
  return wait(node => node.clickable && node === trendTarget(screen, days));
}

async function stage(pitch, measure = 1) {
  const cue = new RegExp(`^Measure ${measure}\\. Play (?:Right )?${pitch}\\. Keyboard `);
  const target = label(await wait(cue), cue);
  const keys = await wait('Piano keyboard');
  const tiles = await wait('Falling notes');
  assert(tiles.bottom <= keys.top + 1 && Math.abs(tiles.left - keys.left) <= 1 &&
    Math.abs(tiles.right - keys.right) <= 1, 'Expected a tile runway above and aligned with the keyboard');
  return { target, keys, tiles };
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

export function labReady(nodes) {
  return ['Close developer tools', 'Disconnected'].every(text =>
    nodes.some(node => node.pkg === app && node.enabled && node.labels.includes(text)));
}

async function openSimulator(requested) {
  await press('Developer tools');
  if (!hostedDeploy) return press(requested);
  // The cold debug modal owns another window. Wait through empty or stale
  // hierarchies without scrolling Settings or repeating a connection.
  await wait(node => node.labels.includes(requested) && labReady(screen), { enabled: true, tries: 15 });
  await choose(requested);
}

async function profile(section) {
  await press('Profile');
  await press(section, -1);
}

async function simulator(requested) {
  await profile('Progress');
  const before = await progress();
  await profile('Settings');
  if (hostedDeploy && requested === virtual) {
    await wait('Developer tools');
    shot('A-settings');
  }
  await openSimulator(requested);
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
  await press('Expand event history', 1);
  await wait(new RegExp(`${source} NOTE_ON D4 62 `), { direction: 1 });
  await wait(new RegExp(`${source} NOTE_OFF D4 62 `), { direction: -1 });
  await gate(0);
  capture('wrong-still-C4');
  await press('Collapse event history', -1);
  for (const [i, pitch] of phrase.entries()) {
    await press(`Send ${pitch}`, i === 0 ? -1 : 1);
    await gate(i + 1);
    capture(`after-${pitch}`);
  }
  await press('Disconnect simulator', -1);
  await wait('Disconnected');
  await press('Close developer tools');
  await profile('Progress');
  assert.deepEqual(await progress(), before, 'Developer simulation changed learner progress');
  return { source, actual: `${source}; D4 on/off confirmed at 0/4, C4 → D4 → E4 → G4 → 4/4 complete, Progress unchanged${phone}` };
}

async function openPlayer() {
  await wait('Piece details');
  await wait(title);
  await wait(/\b100 BPM\b/, { direction: 1 });
  await wait(/C4–G4/, { direction: 1 });
  await press('Learn Song', 1);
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
    await wait('Import MIDI');
    shot('D-library');
  }
  await press('Import MIDI');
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
    if (find('Library') && find('Profile')) break;
    input('keyevent', 'KEYCODE_BACK');
  }
  await wait('Library');
  return `${size} bytes selected via Android picker, C4 D4 E4 G4 on beats 0–3; ${title} saved, 100 BPM, player opened`;
}

export function emptySearch(node) {
  return node.pkg === app && node.enabled && node.type === 'android.widget.EditText' && node.labels.length > 0 &&
    node.labels.every(text => text === 'Search' || text === 'Title or composer');
}

async function search(query = 'Validation', piece = title) {
  await press('Library');
  await wait('Search', { direction: -1 });
  if (find('Clear')) await press('Clear');
  // Crossing tabs can expose the field before the new window accepts keys.
  // Only retry focus on an empty field; never replay text into a partial query.
  screen = [];
  let field = await wait(emptySearch);
  for (let attempt = 0; !field.focused && attempt < 2; attempt++) {
    tap(field);
    field = await wait(emptySearch);
  }
  assert(field.focused, 'Library search did not acquire text focus');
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

function announcedPiano({ keys, target }) {
  const range = /Keyboard ([A-G]-?\d+)–([A-G]-?\d+)$/.exec(target);
  assert(range, 'No keyboard range in the current cue');
  const low = pitches.get(range[1]), high = pitches.get(range[2]);
  assert(low <= high, 'Invalid announced keyboard range');
  return pianoGeometry([low, high], keys.right - keys.left, keys.bottom - keys.top);
}

// Project the center at the depth actually touched, not at the strike rail.
export function touchPoint(field, pitch) {
  const { keys } = field;
  const geometry = announcedPiano(field);
  const key = geometry.byPitch.get(pitches.get(pitch.replace(' sharp ', '#')));
  assert(key, `${pitch} outside announced keyboard`);
  const camera = pianoCamera(geometry);
  const point = labelFrame(key, key.height * (key.black ? 0.5 : 0.77), 0, camera);
  return [keys.left + point.left + point.width / 2, keys.top + point.top];
}

// Use hierarchy-derived coordinates, but never wait for accessibility idle during a burst.
async function tapStep(name, duration) {
  const { left, right, top, bottom } = await wait(name, { enabled: true });
  return { input: ['tap', Math.round((left + right) / 2), Math.round((top + bottom) / 2)], duration };
}

function keyStep(field, pitch, duration = 1600, hold = 720) {
  const point = touchPoint(field, pitch).map(Math.round);
  return { input: ['swipe', ...point, ...point, hold], duration };
}

// These measurements are only for the fixed 160-dpi hosted tablet. Use
// the measured panels, never the touch coordinates, to locate a key wall.
function region({ target, keys, tiles }, pitch) {
  const geometry = announcedPiano({ target, keys });
  const camera = pianoCamera(geometry);
  const key = geometry.byPitch.get(pitch);
  const { rest, lip } = keyProfile(key, true, true);
  const wall = labelFrame(key, rest + 0.2 * lip, 0, camera);
  const rail = p => keys.left + camera.rear + geometry.byPitch.get(p).center * camera.keys[0];
  return {
    keys, tiles, x: rail(pitch), spacing: rail(62) - rail(60), columns: [60, 62, 64, 67].map(rail), roll: camera.roll,
    wall: {
      left: keys.left + wall.left + 0.27 * wall.width, right: keys.left + wall.left + 0.73 * wall.width,
      top: keys.top + wall.top, bottom: keys.top + labelFrame(key, rest + 0.55 * lip, 0, camera).top,
    },
  };
}

async function studyResult(count, accepted, travel = false) {
  screen = [];
  const index = accepted === 'none' ? 0 : accepted.split('+').length;
  const timeouts = travel ? 0 : 1;
  await wait(`${travel ? 'Key travel' : 'Silent harmony'} · 60 BPM · ${index}/3 · WAITING_FOR_INPUT`);
  await wait(`Study events ${count}/${count} · duplicate IDs 0 · mismatches 0 · held 0`);
  const receipt = /^Accepted ([\d+]+|none) · timeouts (\d+) · receipt p50\/p95 ([\d.]+)\/([\d.]+) ms$/;
  const [, voices, expired, p50, p95] = receipt.exec(label(await wait(receipt), receipt));
  assert.equal(voices, accepted);
  assert.equal(Number(expired), timeouts);
  const measured = { received: count, sent: count, duplicateIds: 0, mismatches: 0, held: 0, timeouts,
    accepted, receiptMs: { p50: Number(p50), p95: Number(p95) } };
  if (!index) return;
  const time = /^Last onset (\d+)–(\d+) ms · accepted in ([\d.]+) ms$/;
  const [, start, end, age] = time.exec(label(await wait(time), time));
  return { onset: [Number(start), Number(end)], measured: { ...measured, attackToAcceptanceMs: Number(age) } };
}

// The lab disables its pads until the release packet completes. Resolve the
// next enabled target only after the previous send and its grade are visible.
export async function* studyWorkload(step, receipt) {
  yield step('Partial chord', 1300);
  await receipt(2, 'none');
  yield step('Play C E G', 2450);
  await receipt(8, '3');
  yield step('Sustain C4', 3500);
  await receipt(10, '3+1');
  yield step('Burst 100', 1700);
}

async function silentStudy() {
  await press('Key travel study', -1);
  for (const [clip, pitch, button, cue, total, accepted] of [
    ['17-ivory', 60, 'Hold C4', 'C4', 2, '1'],
    ['18-ebony', 61, 'Hold C#4', 'C sharp 4', 4, '1+1'],
  ]) {
    const field = await stage(cue);
    const attach = await visuals.record(clip, [await tapStep(button, 4000), { duration: 1750 }],
      region(field, pitch));
    const { onset, measured } = await studyResult(total, accepted, true);
    attach(onset, measured);
  }
  await stage('D4');
  await press('Start silent study', -1);
  await stage('C4 E4 G4');
  await press('Partial chord');
  await studyResult(2, 'none');
  for (const [clip, trigger, duration, cue, total, accepted] of [
    ['05-chord', 'Play C E G', 2400, 'C4 E4 G4', 8, '3'],
    ['06-held-note', 'Sustain C4', 3400, 'C4', 10, '3+1'],
  ]) {
    const field = await stage(cue);
    // The strict hold spends most of the input window waiting for proof. Keep
    // sampling the same untouched gate through the accepted burst and its tail.
    const attach = await visuals.record(clip, [await tapStep(trigger, duration), { duration: 4000 }],
      region(field, 60));
    const { onset, measured } = await studyResult(total, accepted);
    attach(onset, measured);
  }
  const burst = await stage('D4'); // The stage never reaches completion during the sampled effects.
  await visuals.record('19-rapid', [await tapStep('Burst 100', 2600)], { tiles: burst.tiles });
  await studyResult(110, '3+1');
  await press('Start silent study');
  await stage('C4 E4 G4');
  const attach = await visuals.profile('Fake MIDI · Stardust Medium · partial, triad, hold, 100-event burst',
    studyWorkload(tapStep, studyResult));
  const { measured } = await studyResult(110, '3+1');
  attach(measured);
  await stage('D4');
  shot('V-study');
  report('Silent visual study', 'Ungraded Fake MIDI · production evaluator, not an instrument',
    'Timeout without success, then strict triad and C4; all 110 events received in order and released',
    'PASS', measured, lastShot);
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
  await press('All notes', 1);
  if (capture) {
    await wait('Keyboard zoom', { direction: 1 });
    shot('E-controls');
    if (visuals) {
      await press('Playback');
      await choose('Silent');
    }
  }
  await press('Apply controls', 1);
}

export function touchInstruments(nodes) {
  const visible = nodes.filter(node => node.pkg === app && node.enabled);
  return visible.some(node => node.labels.includes('Instruments')) &&
    visible.some(node => node.clickable && node.selected && node.labels.includes('Touch')) &&
    visible.some(node => node.labels.includes('Touch · Not graded')) &&
    !visible.some(node => node.labels.includes('Practice controls'));
}

async function backFromInstruments(capture) {
  await wait(/^Play the on-screen keys\./);
  if (hostedDeploy) {
    shot(capture);
    // Discard bounds from the incoming screen transition before leaving the input test.
    screen = [];
    await wait(node => node.clickable && node.labels.includes('Back') && touchInstruments(screen), { enabled: true });
    input('keyevent', 'KEYCODE_BACK');
  } else {
    await press('Back');
  }
  await wait('Touch. Input settings');
  await wait('Practice controls');
}

async function practice(before) {
  await press(/\. Input settings$/);
  await press('Touch');
  await backFromInstruments('E-instruments');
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
  await profile('Progress');
  assert.deepEqual(await verifyProgress(), saved, 'Progress changed on warm resume');
  shot('F-resumed');
  await launch(false);
  await search();
  await wait(/\bFinished\b/, { direction: 1 });
  shot('F-finished');
  await profile('Progress');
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
  if (visualJob) visuals = hostedVisuals(serial, 'release');
  await coldRelease();
  await profile('Progress');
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
  await press('Import MIDI');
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
  await press('Learn Song', 1);
  await wait('Wait for Me');
  console.log('Before offline printed practice HWUI:', diagnostics());
  await press('Play');
  await sleep(450);
  shot('P-approach');
  await wait('Pause');
  const first = await stage('G4');
  shot('P-locked');
  const [x, y] = touchPoint(first, 'F#4');
  input('swipe', x, y, x, y, 300);
  await stage('G4');
  await wait('0% through · 0% accurate');
  shot('P-wrong');
  const { page1 } = JSON.parse(readFileSync(join(root, 'tests', 'fixtures', 'expected', 'pdf.json'), 'utf8'));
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

async function seekPrintedMeasure() {
  await press('Play again', 1);
  await press('Play');
  await wait('Pause');
  await playKey('G4');
  await stage('A4');
  await wait('8% through · 100% accurate');
  await press('Practice controls');
  await press('Playback');
  const track = await wait('Practice position');
  // Four bars: the second stop is one third of the way across, not the middle.
  input('tap', track.left + (track.right - track.left) / 3, (track.top + track.bottom) / 2);
  await press('Jump to bar 2');
  await wait(/^Measure 2\. Paused · (?:Right )?D5\. Keyboard /);
  await wait('Bar 2 · Beat 1 · 60 BPM');
  await wait('31% through · 100% accurate');
  shot('P-seek');
  await press('Resume');
  await wait('Pause');
  await playKey('D5', 2);
  await stage('C5', 2);
  await wait('38% through · 100% accurate');
  await press('Pause');
  return 'G4 graded; scrubbed from A4 to paused bar 2 at D5. Resumed D5 → C5, 38% through, 100% accurate.';
}

async function preset(name) {
  await press('Practice controls');
  await press('Visualizer');
  await choose(name);
  await press('Apply controls', 1);
  await wait('Switch to Learn');
  await press('Resume');
  await wait('Pause');
}

export function fluidIncreaseTarget(nodes) {
  const value = nodes.find(n => n.pkg === app && n.labels.includes('Fluid intensity: 65%'));
  return value && nodes.find(n => n.pkg === app && n.clickable && n.enabled && n.labels.includes('Increase Fluid intensity') &&
    n.right - n.left >= 48 && n.bottom - n.top >= 48 && n.top < value.bottom && n.bottom > value.top);
}

async function customLook() {
  await press('Practice controls');
  await press('Visualizer');
  await choose('Aurora Dream');
  shot('V-presets');
  await press('Advanced', 1);
  await choose('Note material · Plasma');
  await wait('Tile colour', { direction: 1 });
  shot('V-notes');
  await press('Customize · Particles', -1);
  await choose('Impact · Fluid');
  // The pinned preview can leave just the tops of the buttons in the viewport.
  screen = [];
  tap(await wait(node => node === fluidIncreaseTarget(screen), { direction: 1, enabled: true }));
  await wait('Fluid intensity: 70%');
  shot('V-particles');
  await press('Customize · Scene', -1);
  await choose('Background · Fluid Dream');
  await choose('Strike line · Gold');
  shot('V-scene');
  await choose('Lighting · Cosmic Purple');
  shot('V-lights');
  for (const checked of [false, true]) {
    await press('Scenery depth', 1);
    await wait(node => node.labels.includes('Scenery depth') && node.checked === checked);
  }
  await choose('High');
  const replay = 'Replay silent Aurora Dream preview';
  const preview = await wait(replay);
  await visuals.record('15-preview', [await tapStep(replay, 3200)], { tiles: preview });
  screen = [];
  await press('Apply controls');
  await wait('Switch to Learn');
  await press('Resume');
  await wait('Pause');
  await stage('D4');
  await wait('25% through · 100% accurate');
  shot('V-mixed');

  // Re-open the saved draft. Composing a second look must not move the gate.
  await press('Practice controls');
  await press('Visualizer');
  await press('Advanced', 1);
  await wait(node => node.selected && node.labels.includes('Note material · Plasma'), { direction: 1 });
  await press('Customize · Particles', -1);
  await wait(node => node.selected && node.labels.includes('Impact · Fluid'), { direction: 1 });
  await press('Customize · Scene', -1);
  await wait(node => node.selected && node.labels.includes('Background · Fluid Dream'), { direction: 1 });
  await wait(node => node.selected && node.labels.includes('Strike line · Gold'), { direction: 1 });
  await wait(node => node.selected && node.labels.includes('Lighting · Cosmic Purple'), { direction: 1 });
  await wait(node => node.selected && node.labels.includes('High'), { direction: 1 });
  await choose('Low');
  await press('Customize · Notes', -1);
  await choose('Note material · Stardust');
  await press('Customize · Scene', -1);
  await choose('Background · Minimal Black');
  await press('Apply controls');
  await press('Resume');
  await wait('Pause');
  await stage('D4');
  shot('V-minimal');
}

async function continuousEvidence() {
  await press('Practice controls');
  await press('Playback');
  await choose('Continuous Play');
  await press('Apply and restart', 1);
  await wait('Continuous Play');
  const { tiles } = await stage('C4');
  shot('V-continuous');
  await visuals.record('16-continuous', [await tapStep('Play', 4000), { duration: 2200 }], { tiles });
  screen = [];
  await wait('Practice complete');
  await wait('0 correct · 0 wrong · 4 missed · 0 extra');
  await wait(/^Continuous Play · /);

  // Profile count-in and forward travel separately from the mostly stationary Wait gates.
  await press('Play again', 1);
  await wait('Continuous Play');
  const replay = await stage('C4');
  await visuals.profile('Concert · Low · Continuous Play', [await tapStep('Play', 2400)], replay.tiles);
  screen = [];
  await wait('Practice complete');
  await wait('0 correct · 0 wrong · 4 missed · 0 extra');
  await wait(/^Continuous Play · /);
  shot('V-misses');
}

async function acceptedEffects(clips) {
  // Intermediate attacks leave the next gate mounted throughout each sampled effect.
  for (const [index, clip] of clips.entries()) {
    const pitch = phrase[index];
    await preset(effectStudy[clip].look);
    const field = await stage(pitch);
    const focus = region(field, [60, 62, 64][index]);
    await visuals.record(clip, [keyStep(field, pitch, 4000)], focus);
    screen = [];
    await stage(phrase[index + 1]);
  }
  await wait('75% through · 100% accurate');
}

async function concertEvidence() {
  await coldRelease();
  await wait(node => node.left === 0 && node.top === 0 && node.right === 1280 && node.bottom === 800);
  await profile('Settings');
  await wait(node => node.selected && node.labels.includes('Silent'), { direction: 1 });
  tap(await search());
  await openPlayer();
  await wait('Touch. Input settings');
  await configureTiles(false);
  await wait('Switch to Concert');
  const preview = await stage('C4');
  const { tiles } = preview;
  const learnField = region(preview, 60);
  await visuals.record('01-falling-notes', [await tapStep('Play', 3000)],
    { tiles, trackX: learnField.columns[3], roll: learnField.roll });
  screen = [];
  await wait('Pause');
  await stage('C4');
  shot('V-learn');
  await visuals.record('14-learn-background', [{ duration: 2400 }], { tiles });
  await visuals.record('08-learn-concert', [await tapStep('Switch to Concert', 4000), { duration: 1200 }], { tiles });
  screen = [];
  await wait('Switch to Learn');
  await wait('Pause');
  await stage('C4');
  shot('V-concert');
  await visuals.record('07-background', [{ duration: 2100 }], { tiles });
  await acceptedEffects(['03-stardust', '04-golden-shatter', '09-crystal']);

  await preset('Stardust');
  await press('Restart');
  const start = await stage('C4');
  await wait('Switch to Learn');
  const waitField = region(start, 60);
  await visuals.record('02-wait-for-me', [
    await tapStep('Play', 3000), keyStep(start, 'D4', 1900),
    ...phrase.map(key => keyStep(start, key, key === 'G4' ? 3200 : 1800)),
  ], { ...waitField, trackX: waitField.columns[3] });
  screen = [];
  await wait('Practice complete');
  await wait('80% accuracy');
  await wait('4 correct · 1 wrong · 0 missed · 0 extra');
  shot('V-wait');

  await press('Play again', 1);
  await press('Play');
  await wait('Pause');
  await stage('C4');
  await acceptedEffects(['10-plasma', '11-ember', '12-fluid']);

  // Same gated workload in both modes, without capture, encoding or hierarchy polling.
  await preset('Stardust');
  for (const mode of ['Concert · Stardust Medium', 'Learn']) {
    if (mode === 'Learn') await press('Switch to Learn');
    await press('Restart');
    await press('Play');
    await wait('Pause');
    await wait(mode === 'Learn' ? 'Switch to Concert' : 'Switch to Learn');
    const field = await stage('C4');
    await visuals.profile(`${mode} · Touch C4 D4 E4`, phrase.slice(0, 3).map(pitch => keyStep(field, pitch)), field.tiles);
    screen = [];
    await stage('G4');
    await wait('75% through · 100% accurate');
    await press('Pause');
    await wait(/Measure 1\. Paused/);
  }
  // Keep this visual check out of both profiling windows.
  await press('Restart');
  await press('Play');
  await wait('Pause');
  await wait('Switch to Concert');
  const learn = await stage('C4');
  await visuals.record('13-learn-key', [keyStep(learn, 'C4', 2400, 1200)], region(learn, 60));
  screen = [];
  await stage('D4');
  await press('Pause');
  for (const [name, id] of [
    ['Classic Studio', 'classic'], ['Cinematic Concert', 'cinematic'], ['Cosmic', 'cosmic'],
    ['Golden Performance', 'performance'], ['Aurora Dream', 'aurora'], ['Minimal', 'quiet'],
  ]) {
    await preset(name);
    await stage('D4');
    await wait('25% through · 100% accurate');
    shot(`V-${id}`);
  }
  await customLook();
  await continuousEvidence();
  await verifyOffline(serial);
  return 'Offline Silent Touch: live Learn → Concert; independent Stardust, Golden, Crystal, Plasma, Ember and Fluid gates; ' +
    'full Wait: wrong D4, then C4 D4 E4 G4 to 80% completion. Three gates per unrecorded comparison. ' +
    'Plasma on Fluid Dream with Gold rail and High quality, then Low Stardust on Minimal Black at D4. ' +
    'Continuous Play without input: 4 misses on both the captured and unrecorded passes.';
}

async function offlineRelease() {
  requireReleaseContext(process.env);
  if (visualJob) requireVisualJob();
  serial = findTestEmulator();
  verify();
  const exercises = [
    ['Offline release', 'Embedded release and saved debug lesson',
      'Two offline cold starts, preserved Progress, checkpoint resume and completion', offlineLesson],
    ['Offline PDF correction', 'Original clean.pdf and deliberately imperfect page 1 XML',
      'Local preview, corrected opening and all 13 printed notes playable offline', offlinePrint],
  ];
  if (visualJob) exercises.push(
    ['Measure jump', 'Corrected four-bar PDF lesson', 'Scrub to bar 2 without restarting or losing grades', seekPrintedMeasure],
    ['Offline Concert', title, 'Switch modes, change looks and verify real Wait gates',
      () => atTabletSize(concertEvidence).finally(visuals.runtime)],
  );
  for (const [name, fixture, expected, exercise] of exercises) {
    lastShot = undefined;
    try {
      const actual = await exercise();
      report(name, fixture, expected, 'PASS', actual, lastShot);
    } catch (error) {
      failureShot(name === 'Offline release' ? 'R' : name === 'Offline Concert' ? 'V' : 'P');
      report(name, fixture, expected, 'FAIL', 'Offline exercise stopped at an unmet condition', lastShot, error.message);
      return;
    }
  }
}

export function idleDemo(nodes, piece, target) {
  const labels = new Set(nodes.filter(node => node.pkg === app && node.enabled).flatMap(node => node.labels));
  return [piece, target, 'Demo · not graded', 'Play', 'Falling notes', 'Piano keyboard'].every(text => labels.has(text)) &&
    !labels.has('Pause') && !labels.has('Resume');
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
    await press('Play Song', -1);
    await wait('Demo · not graded');
    await wait('Play');
    await wait('Falling notes');
    const keys = await wait('Piano keyboard');
    const cue = `Measure ${bar}. Play ${pitches}. Keyboard `;
    const target = (await wait(node => node.labels.some(text => text.startsWith(cue)))).labels.find(text => text.startsWith(cue));
    if (layout === 'tablet') {
      const piano = announcedPiano({ keys, target });
      assert(piano.whites.length < 36, 'A short study should use wider keys than the old tablet fit');
      for (const pitch of name === 'triads' ? [60, 63, 67] : [48, 60]) assert(piano.byPitch.has(pitch));
    }
    shot(`S-${layout}-${name}`);
    // Do not tap coordinates cached during the player transition. Recheck the
    // unplayed demo after capture and route Android Back through usePractice.
    screen = [];
    await wait(node => node.clickable && node.labels.includes('Back') && idleDemo(screen, piece, target), { enabled: true });
    input('keyevent', 'KEYCODE_BACK');
    await wait('Piece details', { direction: -1 });
    await wait(piece);
    await press('Back');
    await wait('Library');
  }
}

async function tabletScreens() {
  await launch(false);
  await wait(node => node.left === 0 && node.top === 0 && node.right === 1280 && node.bottom === 800);
  assert(find('Home').bottom <= find('Profile').top, 'Expected the tablet navigation rail');
  shot('T-home');
  await press('Learn');
  await wait('Learning path');
  shot('T-learn');
  await profile('Progress');
  await tabletTrend(7);
  await progress();
  shot('T-progress');
  tap(await tabletTrend(7));
  await tabletTrend(30);
  shot('T-month');
  tap(await tabletTrend(30));
  await tabletTrend(7);
  const row = await search();
  shot('T-library');
  tap(row);
  await openPlayer();
  await configureTiles(false);
  const field = await stage('C4');
  const piano = announcedPiano(field);
  assert(piano.whites.length <= 18, 'A short phrase should at least double the old tablet key width');
  for (const pitch of phrase) touchPoint(field, pitch);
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
  await backFromInstruments('T-instruments');
  await press('Back');
  await wait('Piece details', { direction: -1 });
  await press('Back');
  await profile('Settings');
  await openSimulator(fake);
  await press('Connect simulator');
  await press('Start validation');
  await gate(0);
  await wait(fake);
  const lab = await checkVelocity('tablet-lab');
  shot('T-midi-lab');
  const expanded = await stage('C4');
  await press('Collapse MIDI inspector');
  await wait('Expand MIDI inspector');
  await gate(0);
  const collapsed = await stage('C4');
  assert(collapsed.keys.right - collapsed.keys.left > expanded.keys.right - expanded.keys.left + 200,
    'Collapsing the inspector did not return space to the piano');
  assert(!find('Disconnect simulator') && !find('Increase Velocity'), 'Collapsed controls are still interactive');
  shot('T-midi-full');
  await press('Expand MIDI inspector');
  await wait('Disconnect simulator');
  await gate(0);
  assert.equal((await stage('C4')).keys.right, expanded.keys.right);
  const point = touchPoint(await stage('C4'), 'C4');
  input('swipe', ...point, ...point, 200);
  await gate(1);
  if (visuals) await silentStudy().finally(visuals.runtime);
  await press('Disconnect simulator', -1);
  await wait('Disconnected');
  await press('Close developer tools');
  // Persist Silent only after testing the idle tablet's full set of enabled controls.
  if (visuals) await choose('Silent');
  await studyTiles('tablet');
  await profile('Progress');
  assert.deepEqual(await verifyProgress(), saved, 'Tablet inspection changed learner Progress');
  return { screenshot, actual: `1280×800 dp; ${player}, ${piano.byPitch.size} keys, all four views; ${lab}; C4 touch advanced to D4, ` +
    'C4 D#4 G4 and two-hand study previews on phone and tablet, Progress unchanged' };
}

function wm(key, ...args) {
  assert((hostedDeploy || visuals) && !usb, 'Display overrides require a GitHub-hosted emulator deployment');
  verify();
  return shell('wm', key, ...args);
}

function displaySetting(key) {
  const output = wm(key);
  const physical = new RegExp(`^Physical ${key}: (\\S+)`, 'm').exec(output)?.[1];
  assert(physical, `Cannot read Android display ${key}`);
  return { physical, override: new RegExp(`^Override ${key}: (\\S+)`, 'm').exec(output)?.[1] };
}

async function atTabletSize(exercise) {
  const changes = [];
  const errors = [];
  let result;
  try {
    for (const [key, value] of [['density', '160'], ['size', '1280x800']]) {
      const { physical, override } = displaySetting(key);
      if ((override ?? physical) === value) continue;
      assert(!override, `Refusing to replace an existing ${key} override`);
      changes.push([key, value]);
      wm(key, value);
      assert.equal(displaySetting(key).override, value, `Android did not apply ${key}`);
    }
    result = await exercise();
  } catch (error) {
    errors.push(error.message);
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
  if (errors.length) throw new Error(errors.join('; '));
  return result;
}

async function tabletLandscape() {
  let result;
  let error;
  lastShot = undefined;
  try {
    await studyTiles('phone');
    result = await atTabletSize(tabletScreens);
  } catch (cause) {
    error = cause.message;
    failureShot('T');
  }
  report('Tablet landscape', 'KeyFlow_Test · 1280×800 at 160 dpi · saved MIDI validation piece',
    'Login-free Home, Library, separate practice controls, aligned tiles and keys, working lab Velocity and C4',
    error ? 'FAIL' : 'PASS', result?.actual ?? 'Tablet check stopped', result?.screenshot ?? lastShot, error);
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
    if (visualJob) {
      assert(hostedDeploy, 'Visual QA cannot run against an existing client or USB target');
      requireVisualJob();
    }
    if (args.length && !deploy && !usb) throw new Error('Usage: node tools/android/flows.mjs [--deploy | --usb [--resume-ef]]');
    // A prerequisite SKIP is a clean exit, not permission to use an old app on an existing AVD.
    serial = usb ? process.env.KEYFLOW_USB_SERIAL : deploy ? await checkEmulator(true) : findTestEmulator();
    if (usb) verify();
    if (!serial) reason = deploy ? 'No verified debug installation and launch' : 'No explicitly selected booted KeyFlow_Test AVD';
    else {
      if (deploy) process.env.KEYFLOW_EMULATOR_SERIAL = serial;
      verify();
      if (visualJob) visuals = hostedVisuals(serial, 'debug');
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
      // Simulator failures were captured per route, before a later route navigated away.
      if (id !== 'C') failureShot(id);
      return result('FAIL', 'Flow stopped at an unmet condition', error.message);
    }
  }

  if (resumePractice) {
    if (problem) throw new Error(problem);
    const played = await run('E', async () => {
      assert(windowState(serial).focused && /\bDEBUGGABLE\b/.test(shell('dumpsys', 'package', app)),
        'Open the debug Home screen with the validation piece already imported');
      await profile('Progress');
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
    if (failure) {
      lastShot = failure.screenshot;
      throw new Error(failure.error);
    }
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
    await profile('Progress');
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
