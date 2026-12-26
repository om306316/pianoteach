import { isAbsolute, relative, resolve } from 'node:path';
import { isDeepStrictEqual, stripVTControlCharacters } from 'node:util';
import {
  chordFrames, clearSky, concertVisible, effectStudy, gallery, galleryFiles, impactFrame, keyFrames, keyStudies, recordings, rollFrames,
} from '../android/visual-evidence.mjs';
import { androidFlows, invalidEvidence, statuses, validateRecord } from './checks.mjs';

const physical = 'REQUIRES PHYSICAL HARDWARE';

// Host replay, a declared Android feature and an actual device exercise
// represent different boundaries. Never use the first two to close the third.
function boundary(row) {
  const external = row.source?.startsWith('external-');
  if (row.category === 'Test infrastructure') return;
  if ((external || row.source === 'apk') && row.gate) return row.gate;
  if (row.source?.startsWith('omr-')) return 'live-omr';
  if (['acoustic', 'external-acoustic'].includes(row.source)) return 'acoustic';
  if (row.source === 'external-build') return 'build';
  if (external && /(?:live OMR|HTTPS.*Audiveris)/i.test(`${row.name} ${row.method}`)) return 'live-omr';
  if (external && /live Supabase|Supabase.*live/i.test(`${row.category} ${row.name}`)) return 'live-supabase';
  if (!['emulator', 'deploy', 'flows'].includes(row.source) && !external) return;
  if (/microphone passthrough|emulator mic/i.test(row.name)) return 'emulator-mic';
  if (row.source !== 'flows' && !(external && /(?:android|emulator|flow)/i.test(`${row.source} ${row.category}`))) return;
  if (row.name === 'Native splash window') return 'android-splash';
  if (row.name === 'HWUI frame diagnostics') return 'android-frames';
  if (row.name === 'Tablet landscape') return 'android-tablet';
  if (row.name === 'Fake MIDI route') return 'android-fake';
  if (/virtual MIDI|MIDI.*virtual/i.test(row.name)) return 'virtual-midi';
  const match = /^(?:.*?\bflow\s+)?([A-F])\b/i.exec(row.name);
  if (match) return `flow-${match[1].toUpperCase()}`;
}

function missingBoundaries(rows, run) {
  const covered = new Set(rows.map(boundary));
  const gaps = [];
  function add(gate, name, category, method, input, expected, status, actual, environment) {
    if (!covered.has(gate)) gaps.push({ gate, name, category, method, input, expected, status, actual, environment, source: 'gap' });
  }
  for (const [gate, variant] of [['build', 'debug'], ['release', 'release']]) {
    add(gate, `Android ${variant} APK`, 'Android build', 'Verify assembled APK', `${variant} build`,
      'Signed APK with correct simulator isolation', 'SKIP', 'No APK inspection result supplied.', run.host);
  }
  const reason = run.deployed ? 'No result for this exercise was reported.'
    : run.deployRequested ? 'Dedicated emulator deployment and launch were not confirmed.'
    : 'Device execution is opt-in; KEYFLOW_DEPLOY=1 was not requested.';
  for (const [letter, [title, input, expected]] of Object.entries(androidFlows)) {
    add(`flow-${letter}`, `Flow ${letter}: ${title}`, 'Android UI', 'ADB / UI Automator / screencap', input, expected,
      'NOT RUN', reason, 'KeyFlow_Test emulator');
  }
  add('android-splash', 'Native splash window', 'Android UI', 'WindowManager visibility during a cold launch',
    'Debug app start', 'Visible KeyFlow splash surface', 'NOT RUN', reason, 'KeyFlow_Test emulator');
  add('android-frames', 'HWUI frame diagnostics', 'Android UI', 'ADB dumpsys gfxinfo',
    'Running KeyFlow process', 'Measured frame counters', 'NOT RUN', reason, 'KeyFlow_Test emulator');
  add('android-tablet', 'Tablet landscape', 'Android UI', 'UI Automator and screenshots',
    '1280x800 dp on a disposable hosted guest', 'Reachable controls, aligned lanes and working Velocity buttons',
    'NOT RUN', run.requireTablet ? reason : 'Requires the dedicated GitHub-hosted Android flow.', 'KeyFlow_Test emulator');
  add('android-fake', 'Fake MIDI route', 'Android MIDI', 'Developer tools on Android, no MIDI port',
    'Validation lesson MIDI packets', 'Native fake ingress advances the on-device lesson', 'NOT RUN', reason, 'KeyFlow_Test emulator');
  add('virtual-midi', 'Android Virtual MIDI route', 'Android MIDI', 'Send through MidiDeviceService and the Android port',
    'Validation lesson MIDI packets', 'The production input drain advances the lesson', 'NOT RUN', reason, 'KeyFlow_Test emulator');
  add('emulator-mic', 'Emulator microphone passthrough', 'Android audio', 'Opt into host microphone forwarding',
    'Authorized single-note audio', 'Android capture reaches the app', 'NOT RUN', 'No emulator capture result.', 'KeyFlow_Test emulator');
  for (const [gate, name, method, input, expected] of [
    ['usb', 'Real USB MIDI', 'Connect, play and unplug via USB OTG', '61-key keyboard, chords and pedal', 'Correct note events and disconnect recovery'],
    ['ble', 'Real Bluetooth MIDI', 'Pair, play, disconnect and reconnect', 'Bluetooth MIDI keyboard', 'Correct input and recovery on reconnect'],
    ['microphone', 'Physical microphone', 'Grant, capture and stop in a room', 'Live single notes, silence and noise', 'Valid pitch estimates and no background capture'],
    ['feedback', 'End-to-end feedback timing', 'Capture onset to visible feedback with synchronized measurements',
      'Physical MIDI and microphone input', 'Check distributions against MIDI <30 ms and microphone <250 ms targets'],
  ]) add(gate, name, 'Physical device', method, input, expected, physical,
    'Host tests and emulators are not physical measurements.', 'Android handset and instrument');
  add('live-omr', 'Live OMR', 'OMR', 'Submit an authorized page through the HTTPS worker', 'Annotated original print',
    'Compare recognized events against independent truth', 'NOT RUN', 'No live worker result supplied.', 'User-controlled recognizer');
  add('acoustic', 'Kawai grand isolated A6', 'Acoustic piano (host)', 'Run the JVM detector on a pinned recording',
    'Local CC0 WAV', 'One MIDI 93 attack', 'SKIP', 'No optional recording result supplied.', run.host);
  add('live-supabase', 'Live Supabase isolation', 'Progress sync', 'Exercise migrated RLS and account boundaries',
    'Two disposable accounts and anonymous access', 'Only the owner can read or mutate progress',
    'NOT RUN', 'No provisioned integration result supplied.', 'Authorized Supabase project');
  return gaps;
}

function clean(value) {
  if (value == null) return '';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return stripVTControlCharacters(text).replace(/\s+/g, ' ').trim()
    .replace(/(?:\b(?:file|content):\/\/|\b[a-z]:[\\/]|\\\\|(?:^|[\s"'=(\[:])(?:~[\\/]|\.{2}[\\/]|\/[^/\s]+\/)).*/i, ' [path omitted]')
    .replace(/\b(?:bearer\s+|(?:password|token|secret|authorization)\s*[:=]\s*)\S+/gi, '[credential omitted]')
    .slice(0, 1600);
}

function artifact(value, group, files) {
  if (typeof value !== 'string') return null;
  const path = (isAbsolute(value) ? relative(resolve('test-results'), value) : value).replaceAll('\\', '/')
    .replace(/^(?:\.\/)?(?:test-results\/)?/, '');
  const name = path.includes('/') ? path : `${group}/${path}`;
  if (!name.startsWith(`${group}/`) || !/^[\w ./-]+$/.test(name) || name.split('/').includes('..')) return null;
  const key = `test-results/${name}`;
  return files.has(key) ? key : null;
}

function normalize(row, host, files) {
  const { name, category, method, input, expected, status, actual, environment, error } = row;
  const screenshot = artifact(row.screenshot, 'screenshots', files);
  return {
    name: clean(name), category: clean(category) || 'Other checks', status,
    method: clean(method) || 'Script-reported check', input: clean(input) || 'See evidence',
    expected: clean(expected) || clean(name), actual: clean(actual) || 'See evidence',
    environment: clean(environment) || host, source: clean(row.source),
    log: artifact(row.log, 'logs', files) ?? artifact(row.fallbackLog, 'logs', files),
    ...(screenshot && { screenshot }), ...(row.gate && { gate: clean(row.gate) }),
    ...(error || status === 'FAIL' ? { error: clean(error) || 'Check failed; see the recorded result.' } : {}),
  };
}

export function externalRecords(filename, text) {
  const source = filename.replace(/\.json$/, '');
  const fallbackLog = `logs/${filename}`;
  try {
    const rows = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (!Array.isArray(rows)) throw new Error();
    return rows.map(row => ({ ...validateRecord(row), source, fallbackLog }));
  } catch {
    return [{ ...invalidEvidence('Expected an external JSON array of result records.'), source, fallbackLog }];
  }
}

export function assemble(run, external = [], files = new Set()) {
  const host = clean(run.host);
  const key = row => JSON.stringify([row.category, row.name, row.status]);
  const direct = new Set(run.results.map(key));
  const rows = [...run.results, ...external.filter(row => !direct.has(key(row)))];
  const results = [...rows, ...missingBoundaries(rows, run)].map(row => normalize(row, host, files));
  const totals = Object.fromEntries(statuses.map(status => [status, 0]));
  for (const row of results) totals[row.status]++;
  const violations = [];
  if (run.requireNative && !run.nativeReady) violations.push('KEYFLOW_REQUIRE_NATIVE=1: native verification did not complete.');
  if (run.requireAndroid) {
    if (!run.deployed) violations.push('Dedicated KeyFlow_Test boot, installation and launch were not confirmed.');
    function requirePass(source, name, screenshot = source === 'flows') {
      const row = results.find(result => result.source === source && result.name === name);
      if (row?.status !== 'PASS') violations.push(`${name}: missing required Android pass.`);
      else if (screenshot && !row.screenshot) violations.push(`${name}: missing Android screenshot.`);
    }
    for (const variant of ['debug', 'release']) requirePass('apk', `Android ${variant} APK`);
    for (const name of ['VM acceleration', 'Guest ABI', 'android.software.midi']) requirePass('deploy', name);
    for (const [id, [title]] of Object.entries(androidFlows)) requirePass('flows', `Flow ${id}: ${title}`);
    for (const name of ['Fake MIDI route', 'Android Virtual MIDI route']) requirePass('flows', name);
    if (run.requireTablet) {
      requirePass('flows', 'Tablet landscape');
      for (const name of ['home', 'library', 'practice', 'midi-lab']) {
        if (!files.has(`test-results/screenshots/T-${name}.png`)) {
          violations.push(`Tablet landscape: missing T-${name}.png screenshot.`);
        }
      }
    }
    if (run.requireOffline) {
      requirePass('flows', 'Offline release');
      requirePass('flows', 'Offline PDF correction');
      for (const name of ['R-progress', 'R-saved', 'R-resume', 'R-complete', 'R-updated',
        'P-preview', 'P-draft', 'P-corrected', 'P-wrong', 'P-advanced', 'P-complete']) {
        if (!files.has(`test-results/screenshots/${name}.png`)) {
          violations.push(`Offline release: missing ${name}.png screenshot.`);
        }
      }
    }
    if (run.requireVisuals) {
      requirePass('flows', 'Silent visual study');
      requirePass('flows', 'Measure jump');
      requirePass('flows', 'Offline Concert');
      for (const clip of Object.keys(recordings)) {
        const name = `Screen samples: ${clip}`;
        requirePass('flows', name, false);
        const record = run.results.find(row => row.source === 'flows' && row.name === name);
        const folder = `test-results/${gallery}/frames/${clip}/`;
        const frames = [...files].filter(file => file.startsWith(folder) &&
          /^\d{3}-\d+(?:\.\d)?-\d+(?:\.\d)?\.png$/.test(file.slice(folder.length))).sort();
        if (frames.length < 2 || frames.length !== record?.frameCount ||
          frames.some((file, i) => Number(file.slice(folder.length, folder.length + 3)) !== i)) {
          violations.push(`Hosted visual study: missing ${clip} timestamped frames.`);
          continue;
        }
        const samples = frames.map(file => file.slice(folder.length + 4, -4).split('-').map(Number));
        if (clip === '01-falling-notes' || clip === '02-wait-for-me') {
          const travel = rollFrames(clip, samples, record.roll);
          if (record.input !== 'release' || !travel || !isDeepStrictEqual(record.actual, travel)) {
            violations.push(`Hosted visual study: missing ${clip} forward G4 body travel and gate alignment.`);
          }
        } else if (Object.hasOwn(keyStudies, clip)) {
          const selection = keyFrames(samples, record.stroke);
          if (record.input !== 'debug' || !selection || !isDeepStrictEqual(record.actual, selection) ||
            !Object.values(selection).every(file => files.has(folder + file))) {
            violations.push(`Hosted visual study: missing ${clip} held and released front wall.`);
          }
        } else if (clip === '05-chord' || clip === '06-held-note') {
          const selection = chordFrames(samples, record.chord, clip === '05-chord' ? 3 : 1);
          if (record.input !== 'debug' || !selection || !isDeepStrictEqual(record.actual, selection) ||
            ![selection.before, selection.peak, selection.decay].every(file => files.has(folder + file))) {
            violations.push(clip === '05-chord' ? 'Hosted visual study: missing 05-chord joint C4/E4/G4 flank emission and decay.'
              : 'Hosted visual study: missing 06-held-note key and post-acceptance emission and decay.');
          }
        } else if (clip.endsWith('-background') && (record.input !== 'release' || !clearSky(samples, record.actual))) {
          violations.push(`Hosted visual study: missing ${clip} clear field and floating particles.`);
        } else if (Object.hasOwn(effectStudy, clip)) {
          const selection = impactFrame(samples, record.actual?.counts);
          if (record.input !== 'release' || !selection || !isDeepStrictEqual(record.actual.selection, selection) ||
            !files.has(folder + selection.frame)) {
            violations.push(`Hosted visual study: missing ${clip} off-tile highlights.`);
          }
        } else if (clip === '08-learn-concert' && (record.input !== 'release' || !concertVisible(record.actual))) {
          violations.push('Hosted visual study: missing Learn-to-Concert runway change.');
        }
      }
      for (const mode of ['Concert · Stardust Medium', 'Learn']) {
        const name = `Unrecorded workload: ${mode} · Touch C4 D4 E4`;
        requirePass('flows', name, false);
        const row = run.results.find(r => r.source === 'flows' && r.name === name);
        const { oneCorePercent, hwui } = row?.actual ?? {};
        if (row?.input !== 'release' || !Number.isFinite(oneCorePercent) || oneCorePercent < 0 ||
          !Number.isInteger(hwui?.rendered) || hwui.rendered <= 0 || !Number.isInteger(hwui.janky) ||
          hwui.janky < 0 || hwui.janky > hwui.rendered || !Number.isFinite(hwui.p95Ms) || hwui.p95Ms < 0) {
          violations.push(`${name}: missing release CPU or HWUI measurements.`);
        }
      }
      for (const file of galleryFiles) {
        if (!files.has(file)) violations.push(`Hosted visual study: missing ${file}.`);
      }
    }
  }
  const artifacts = [...files].filter(path => /^test-results\/(?:screenshots\/[A-FPRSTV]-[\w.-]+\.png|performance\/[\w ./-]+|coverage\/(?:lcov-report\/index\.html|coverage-summary\.json|lcov\.info))$/.test(path));
  if (run.requireVisuals) artifacts.push(...galleryFiles.filter(path => files.has(path)));
  return {
    startedAt: run.startedAt, finishedAt: run.finishedAt, generatedAt: new Date().toISOString(),
    environment: { host, versions: Object.fromEntries(Object.entries(run.versions).map(([k, v]) => [clean(k), clean(v)])) },
    totals, violations, exitCode: totals.FAIL || violations.length ? 1 : 0, artifacts, results,
  };
}

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replace(/[\\|`*_[\]]/g, '\\$&');
const link = (path, title) => `[${title}](${encodeURI(path.slice('test-results/'.length))})`;

export function markdown(report) {
  const lines = [
    '# KeyFlow verification', '',
    `**Host:** ${escape(report.environment.host)}  `,
    `**Tools:** ${Object.entries(report.environment.versions).map(([key, value]) => escape(`${key} ${value}`)).join(' · ')}  `,
    `**Run:** ${report.startedAt} → ${report.finishedAt} · **Report:** ${report.generatedAt}`, '',
    statuses.map(status => `**${status}: ${report.totals[status]}**`).join(' · '), '',
    'Counts cover reported checks, not a release verdict. Skipped and unrun checks are not passes. External records are supplied separately from this run.',
    ...report.violations.map(text => `\n**Required gate:** ${text}`), '',
  ];
  if (report.artifacts.length) lines.push('**Local artifacts** (files alone are not test results): ' +
    report.artifacts.map(path => link(path, escape(path.slice('test-results/'.length)))).join(' · '), '');
  for (const [category, rows] of Map.groupBy(report.results, row => row.category)) {
    lines.push(`## ${escape(category)}`, '',
      '| Status | Check | Method | Input | Expected | Actual / error | Environment | Evidence |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const row of rows) {
      const evidence = [row.log && link(row.log, 'Log'), row.screenshot && link(row.screenshot, 'Screenshot'),
        row.source.startsWith('external-') && 'External'].filter(Boolean).join(' · ');
      const actual = row.error ? `${row.actual} · ${row.error}` : row.actual;
      const values = [row.status, row.name, row.method, row.input, row.expected, actual, row.environment];
      lines.push(`| ${values.map(escape).join(' | ')} | ${evidence || '—'} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
