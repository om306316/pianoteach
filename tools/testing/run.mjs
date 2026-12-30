import { spawnSync } from 'node:child_process';
import { globSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { machine, release } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { gallery } from '../android/visual-evidence.mjs';
import { hostedReleaseJob, invalidEvidence, jestResults, pythonResults, resultLines } from './checks.mjs';
import { assemble, externalRecords, markdown } from './report.mjs';

const root = resolve(import.meta.dirname, '..', '..');
const output = join(root, 'test-results');
const logs = join(output, 'logs');
const reporter = new URL('./node-reporter.mjs', import.meta.url).href;

export function discoverTests(cwd = root) {
  const find = patterns => globSync(patterns, { cwd, exclude: ['**/node_modules/**'] }).sort();
  return {
    node: find([
      'src/**/*.test.ts', 'modules/**/*.test.ts', 'tests/*.test.ts', 'tests/music/**/*.test.ts',
      'tools/content/*.test.ts', 'tools/testing/*.test.mjs',
    ]),
    midi: find('tests/midi/*.test.ts'),
    jest: find(['app', 'src', 'modules', 'tests'].map(dir => `${dir}/**/*.ui.test.tsx`)),
    python: find('tools/omr/**/test_*.py'),
  };
}

function environment() {
  const versions = {};
  for (const name of ['expo', 'react-native', 'typescript', 'eslint', 'tsx', 'jest', 'jest-expo', '@testing-library/react-native']) {
    try {
      const file = join(root, 'node_modules', name, 'package.json');
      versions[name] = JSON.parse(readFileSync(file, 'utf8')).version;
    } catch {
      versions[name] = 'unavailable';
    }
  }
  return { host: `${process.platform} ${release()} ${machine()} · Node ${process.version} (${process.arch})`, versions };
}

const stages = {
  types: ['TypeScript', 'Static checks', 'tsc --noEmit', 'tsconfig.json project', 'No type errors'],
  lint: ['ESLint', 'Static checks', 'Expo ESLint configuration', 'app, src, modules, tests, tools', 'No lint errors'],
  node: ['Node host tests', 'Host integration', 'node:test via tsx', 'Source, module and integration cases', 'Individual host assertions'],
  jest: ['Jest Expo', 'UI components', 'Jest with coverage', 'UI test files', 'Individual component assertions'],
  python: ['OMR worker tests', 'OMR worker (host)', 'Python unittest discovery', 'tools/omr/test_*.py', 'Individual worker assertions'],
  acoustic: ['Kawai grand isolated A6', 'Acoustic piano (host)', 'Run the JVM detector on a pinned recording', 'Local CC0 WAV', 'One MIDI 93 attack'],
  native: ['Kotlin host tests', 'Native host', 'JVM test launcher', 'Production parsers and audio fixtures', 'Kotlin assertions complete'],
  midi: ['MIDI packet replay', 'MIDI replay', 'node:test via tsx', 'JVM parser and timestamped packets', 'Production transport assertions'],
  performance: ['Performance measurements', 'Performance', 'Host benchmarks', 'Kotlin and JS workloads', 'Collect software performance measurements'],
  apk: ['Android artifacts', 'Android build', 'Verify assembled APKs', 'Debug and release', 'Correct identity, signature and simulator isolation'],
  emulator: ['Android capability check', 'Android emulator', 'Read-only SDK and ADB check', 'Local emulator environment', 'Report host and guest capabilities'],
  deploy: ['Deploy debug client', 'Android emulator', 'Opt-in installation and launch', 'KeyFlow_Test AVD', 'Verify dedicated emulator and app launch'],
  flows: ['Android UI automation', 'Android UI', 'ADB and UI Automator', 'Deployed KeyFlow_Test AVD', 'Report individual flow results'],
};

const prints = { clean: 150, piano: 150, 'low-res': 150, duff: 300, alouette: 175 };
for (const name of Object.keys(prints)) {
  stages[`omr-${name}`] = [`Live OMR: ${name}`, 'OMR', 'Private HTTPS Audiveris worker', `${name}.pdf`, 'Playable draft and exact transcription'];
}

function execute({ id, command, args, env }) {
  console.log(`Checking ${stages[id]?.[0] ?? 'Python prerequisites'}…`);
  const result = spawnSync(command, args, {
    cwd: root, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', ...env },
    encoding: 'utf8', windowsHide: true, maxBuffer: 128 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const { status, signal, error, stdout = '', stderr = '' } = result;
  const failure = error?.code ?? signal;
  writeFileSync(join(logs, `${id}.log`), `${stdout ?? ''}\n${stderr ?? ''}\nExit: ${failure ?? status}\n`);
  return { status, failure, stdout: stdout ?? '', stderr: stderr ?? '' };
}

function stage(id, status, actual, error) {
  const [name, category, method, input, expected] = stages[id];
  return { name, category, method, input, expected, status, actual, error, source: id };
}

function interpret(id, result) {
  const { stdout, stderr, status, failure } = result;
  const text = `${stdout}\n${stderr}`;
  const cleanExit = status === 0 && !failure;
  const skipped = status === 2 && ['native', 'emulator', 'deploy', 'flows'].includes(id);
  const diagnostic = text.match(/(?:error TS\d+|error\s+|Error:)[^\r\n]*/i)?.[0];
  const problem = failure ? `Process error: ${failure}` : `Exited with code ${status}`;
  if (id === 'types' || id === 'lint') {
    return [cleanExit ? stage(id, 'PASS', 'Completed with no errors') : stage(id, 'FAIL', problem, diagnostic)];
  }
  let rows;
  try {
    if (id === 'jest') rows = jestResults(stdout);
    else if (id === 'python') rows = pythonResults(text);
    else rows = resultLines(text);
  } catch {
    rows = [invalidEvidence(`Could not parse ${stages[id][0]} output. Check the raw log.`)];
  }
  if (!cleanExit && !skipped && !rows.some(row => row.status === 'FAIL')) {
    rows.push(stage(id, 'FAIL', problem, diagnostic || 'The process did not complete successfully.'));
  }
  if (!rows.length) {
    const status = skipped || id === 'python' ? 'SKIP' : 'NOT RUN';
    rows.push(stage(id, status, skipped ? 'Prerequisite unavailable.' : 'No individual test results were emitted.'));
  }
  return rows;
}

export function nodeArgs(files) {
  return ['--import', 'tsx', '--test', '--test-reporter=tap', '--test-reporter-destination=stderr',
    `--test-reporter=${reporter}`, '--test-reporter-destination=stdout', ...files];
}

function dedicatedTarget(rows) {
  const passed = name => rows.find(row => row.name === name && row.status === 'PASS');
  const guest = passed('Guest boot');
  if (!guest || !/\bKeyFlow_Test\b/.test(guest.actual) || !/^emulator-\d{4}$/.test(guest.input)) return;
  if (passed('Debug APK install') && passed('Dev client launch')) return guest.input;
}

export function androidRun(apkLog, deviceLog, startedAt, env = process.env) {
  const { host, versions } = environment();
  const origin = env.GITHUB_ACTIONS === 'true' ? `GitHub Actions ${env.GITHUB_RUN_ID} · ${env.GITHUB_SHA} · ` : '';
  const rows = resultLines(deviceLog);
  const serial = dedicatedTarget(rows);
  const device = `${origin}KeyFlow_Test emulator${serial ? ` · ${serial}` : ' · deployment unconfirmed'}`;
  return {
    host: origin + host, versions, startedAt, finishedAt: new Date().toISOString(),
    deployRequested: true, deployed: !!serial, requireAndroid: true,
    requireTablet: env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted',
    requireOffline: hostedReleaseJob(env),
    requireVisuals: hostedReleaseJob(env) && env.KEYFLOW_HOSTED_VISUALS === '1',
    results: [
      ...resultLines(apkLog).map(row => ({ ...row, source: 'apk', log: 'logs/apk.log' })),
      ...rows.map(row => ({ ...row, source: row.category === 'Android UI' ? 'flows' : 'deploy',
        environment: device, log: 'logs/android.log' })),
    ],
  };
}

export function collect({ files = discoverTests(), launch = execute, env = process.env, jestInBand = false } = {}) {
  const run = {
    ...environment(), startedAt: new Date().toISOString(), deployRequested: env.KEYFLOW_DEPLOY === '1',
    requireNative: env.KEYFLOW_REQUIRE_NATIVE === '1', deployed: false, nativeReady: false, results: [],
  };
  function check(id, args, options = {}) {
    let output;
    try {
      output = launch({ id, command: process.execPath, args, ...options });
    } catch {
      output = { failure: 'launcher unavailable', status: null, stdout: '', stderr: '' };
    }
    if (id === 'native') {
      const versions = /kotlinc-jvm ([^\s]+) \(JRE ([^\s)]+)/.exec(`${output.stdout}\n${output.stderr}`);
      if (versions) [run.versions.kotlin, run.versions.jre] = versions.slice(1);
    }
    const rows = interpret(id, output).map(row => ({
      ...row, source: id, fallbackLog: `logs/${id}.log`,
      environment: row.environment || (id === 'flows' ? `KeyFlow_Test · ${options.env.KEYFLOW_EMULATOR_SERIAL}` : undefined),
    }));
    run.results.push(...rows);
    return { rows, ok: output.status === 0 && !output.failure && !rows.some(row => row.status === 'FAIL') };
  }
  function skipped(id, reason, status = 'SKIP') {
    run.results.push(stage(id, status, reason));
  }
  function nodeTests(id, list) {
    if (list.length) check(id, nodeArgs(list));
    else skipped(id, 'No matching test files.', 'NOT RUN');
  }

  check('types', [join('node_modules', 'typescript', 'bin', 'tsc'), '--noEmit']);
  check('lint', [join('node_modules', 'eslint', 'bin', 'eslint.js'), 'app', 'src', 'modules', 'tests', 'tools']);
  nodeTests('node', files.node);
  const native = check('native', [join('tools', 'testing', 'native.mjs'), 'all']);
  run.nativeReady = native.ok && native.rows.length > 0 && native.rows.every(row => row.status === 'PASS');
  if (files.jest.length) {
    check('jest', [join('node_modules', 'jest', 'bin', 'jest.js'), ...(jestInBand ? ['--runInBand'] : []), '--json', '--ci',
      '--coverage', `--coverageDirectory=${join('test-results', 'coverage')}`,
      '--coverageReporters=json-summary', '--coverageReporters=lcov', '--coverageReporters=json'],
    { env: { KEYFLOW_JVM_READY: run.nativeReady ? '1' : '0' } });
  } else skipped('jest', 'No UI tests discovered.', 'NOT RUN');

  let python = 'python';
  if (!files.python.length) skipped('python', 'No test_*.py files discovered.');
  else {
    const probe = () => launch({ id: 'python-check', command: python,
      args: ['-c', 'import platform; print(platform.python_version()); from PIL import Image, __version__; print(__version__)'] });
    let ready;
    try {
      ready = probe();
      if (ready.failure === 'ENOENT') {
        python = 'python3';
        ready = probe();
      }
    } catch {
      ready = { status: null };
    }
    const versions = ready.stdout?.match(/\d+\.\d+\.\d+/g);
    run.versions.python = versions?.[0] ?? 'unavailable';
    run.versions.pillow = versions?.[1] ?? 'unavailable';
    if (ready.status === 0) {
      check('python', ['-m', 'unittest', 'discover', '-s', join('tools', 'omr'), '-p', 'test_*.py', '-v'], { command: python });
    } else {
      run.results.push({ ...stage('python', 'SKIP', 'Python or Pillow unavailable.'), log: 'logs/python-check.log' });
    }
  }

  if (run.nativeReady) {
    nodeTests('midi', files.midi);
    check('performance', ['--import', 'tsx', join('tools', 'testing', 'performance.ts')]);
    if (env.KEYFLOW_ACOUSTIC === '1') check('acoustic', [join('tools', 'testing', 'native.mjs'), 'acoustic']);
  } else {
    skipped('midi', 'Native verification did not complete successfully.');
    skipped('performance', 'Native verification did not complete successfully.');
  }

  if (env.KEYFLOW_OMR_AUDIVERIS) {
    if (!env.KEYFLOW_OMR_CERT || !env.KEYFLOW_OMR_KEY) {
      run.results.push(invalidEvidence('Live OMR needs KEYFLOW_OMR_CERT and KEYFLOW_OMR_KEY for loopback TLS.'));
    } else {
      for (const [name, dpi] of Object.entries(prints)) {
        const pdf = name === 'duff' ? env.KEYFLOW_OMR_DUFF : name === 'alouette' ? env.KEYFLOW_OMR_ALOUETTE : undefined;
        if (!pdf && (name === 'duff' || name === 'alouette')) continue;
        check(`omr-${name}`, [join('tools', 'omr', 'verify_print.py'), name, '--dpi', String(dpi),
          '--audiveris', env.KEYFLOW_OMR_AUDIVERIS, '--work', join('test-results', 'omr-tests'),
          '--cert', env.KEYFLOW_OMR_CERT, '--key', env.KEYFLOW_OMR_KEY,
          '--report', join('test-results', 'logs', 'external-omr.json'),
          ...(env.KEYFLOW_OMR_JAVA ? ['--java', env.KEYFLOW_OMR_JAVA] : []), ...(pdf ? ['--pdf', pdf] : []),
        ], { command: python });
      }
    }
  }

  check('apk', [join('tools', 'android', 'verify-apk.mjs'), ...(env.KEYFLOW_REQUIRE_APKS === '1' ? [] : ['--if-present'])]);
  const emulator = join('tools', 'android', 'emulator.mjs');
  check('emulator', [emulator], { env: { KEYFLOW_DEPLOY: '0' } });
  if (run.deployRequested) {
    const deploy = check('deploy', [emulator, '--deploy']);
    const reported = new Set(deploy.rows.map(row => row.name));
    if (reported.has('Guest boot')) reported.add('Guest boot and ABI');
    run.results = run.results.filter(row => row.source !== 'emulator' || row.status === 'FAIL' || !reported.has(row.name));
    const serial = deploy.ok && dedicatedTarget(deploy.rows);
    if (serial) {
      run.deployed = true;
      check('flows', [join('tools', 'android', 'flows.mjs')], { env: { KEYFLOW_EMULATOR_SERIAL: serial } });
    }
  }
  run.finishedAt = new Date().toISOString();
  return run;
}

export function assembleFiles(run, directory = output) {
  const files = new Set();
  const external = [];
  const patterns = ['logs/**/*', 'screenshots/**/*', 'performance/**/*', 'coverage/coverage-summary.json',
    'coverage/lcov-report/index.html', 'coverage/lcov.info'];
  if (run.requireVisuals) patterns.push(`${gallery}/**/*`);
  for (const path of globSync(patterns, { cwd: directory }).sort()) {
    const file = join(directory, path);
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue;
    const key = `test-results/${path.replaceAll('\\', '/')}`;
    files.add(key);
    if (/^test-results\/logs\/external-[\w.-]+\.json$/.test(key)) {
      external.push(...externalRecords(basename(path), readFileSync(file, 'utf8')));
    }
  }
  return assemble(run, external, files);
}

function main(args) {
  process.chdir(root);
  if (args.length === 1 && args[0] === '--list') {
    console.log(JSON.stringify(discoverTests(), null, 2));
    return;
  }
  if (args.length && (args.length !== 1 || !['--report-only', '--android-report', '--runInBand'].includes(args[0]))) {
    console.error('Usage: node tools/testing/run.mjs [--list | --report-only | --android-report | --runInBand]');
    process.exitCode = 2;
    return;
  }
  for (const name of ['logs', 'screenshots', 'performance', 'coverage', 'omr-tests']) {
    mkdirSync(join(output, name), { recursive: true });
  }
  const saved = join(logs, 'runner.json');
  let run;
  if (args[0] === '--report-only') {
    if (!lstatSync(saved, { throwIfNoEntry: false })?.isFile()) {
      const now = new Date().toISOString();
      run = { ...environment(), startedAt: now, finishedAt: now, results: [{
        name: 'Host suite', category: 'Test infrastructure', status: 'NOT RUN', source: 'report',
        actual: 'No saved runner results. Only imported evidence is available.',
      }] };
    } else run = JSON.parse(readFileSync(saved, 'utf8'));
    if (process.env.KEYFLOW_REQUIRE_NATIVE === '1') run.requireNative = true;
  } else {
    if (args[0] === '--android-report') {
      const apk = join(logs, 'apk.log');
      const device = join(logs, 'android.log');
      const started = lstatSync(apk).birthtime.toISOString();
      run = androidRun(readFileSync(apk, 'utf8'), lstatSync(device, { throwIfNoEntry: false })?.isFile()
        ? readFileSync(device, 'utf8') : '', started);
    } else run = collect({ jestInBand: args[0] === '--runInBand' });
    writeFileSync(saved, `${JSON.stringify(run, null, 2)}\n`);
  }
  const report = assembleFiles(run);
  writeFileSync(join(output, 'summary.json'), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(output, 'summary.md'), markdown(report));
  console.log('test-results/summary.md', report.totals);
  for (const issue of report.violations) console.error(issue);
  process.exitCode = report.exitCode;
}

if (import.meta.main) main(process.argv.slice(2));
