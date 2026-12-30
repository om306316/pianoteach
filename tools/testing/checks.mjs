import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

export const prefix = 'KEYFLOW_RESULT ';
export const statuses = ['PASS', 'FAIL', 'SKIP', 'NOT RUN', 'REQUIRES PHYSICAL HARDWARE'];

export function hostedReleaseJob(env) {
  return env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted' &&
    env.GITHUB_REF === 'refs/heads/om306316-keyflow-android-engineering';
}

export const androidFlows = {
  A: ['Startup', 'Cold launch after debug deployment', 'Onboarding or Home; dashboard and all five tabs'],
  B: ['Library', 'Search for Validation', 'Matching MIDI row, details, 100 BPM, Wait for Me player'],
  C: ['Simulator', 'D4 before C4, then C4 D4 E4 G4', 'Wrong input stays at C4, four gates advance, no learner attempts saved'],
  D: ['Import', 'tests/fixtures/midi/validation.mid via DocumentsUI', 'Saved title, 100 BPM, C4–G4 and playable piece'],
  E: ['Touch practice', 'Explicit Touch, pause, resume, C4 D4 E4 G4', 'Completed run, elapsed time, 100% accuracy and four new attempts'],
  F: ['Persistence', 'Home key, warm resume, cold relaunch, Library and Progress', 'Finished status and identical time, attempts and accuracy'],
};

const profiles = [
  [/^tests\/midi\//, 'MIDI replay', 'Timestamped MIDI packets through the Kotlin parser and JS bridge'],
  [/^src\/data\/repository/, 'Local storage', 'Production migrations and disposable Node SQLite databases'],
  [/^src\/data\//, 'Progress sync (host)', 'Isolated accounts and a simulated cloud transport or SDK fetch'],
  [/^(src\/(?:music|import)\/|tests\/(music\/|source-to-lesson))/, 'Music import', 'Annotated files and production score transformations'],
  [/score-contract/, 'Score contract', 'MIDI pitch references and bounded score fields'],
  [/teaching/, 'Teaching', 'Curriculum scores, observed attempts and generated drills'],
  [/(engine\/|lesson\.test|transport\.test)/, 'Lesson engine', 'Deterministic score, input events and transport clock'],
  [/^modules\/keyflow-audio\//, 'Audio bridge (host)', 'Native bridge doubles and ordered input events'],
  [/^src\/visuals\//, 'Practice visuals', 'Key ranges, geometry and transport snapshots'],
  [/^src\/screens\//, 'Student workflow', 'Student state, practice history and input sequences'],
  [/^tools\/testing\//, 'Test infrastructure', 'Runner, Android and reporting fixtures'],
];

export function testCase({ file, name, status, actual, error, durationMs }, jest = false) {
  const filename = file?.startsWith('file:') ? fileURLToPath(file) : file;
  const path = filename ? relative(process.cwd(), resolve(filename)).replaceAll('\\', '/') : '';
  const source = /^(src|app|modules|tests|tools)\//.test(path) ? path : '';
  const [, category, fixture] = jest ? [null, 'UI components', 'Component interactions with platform I/O isolated']
    : profiles.find(([match]) => match.test(source)) ?? [null, 'Host integration', 'Deterministic host test case'];
  const duration = Number.isFinite(durationMs) ? ` (${durationMs.toFixed(2)} ms)` : '';
  return {
    name, status, category,
    method: jest ? 'Jest Expo + React Native Testing Library' : 'node:test via tsx',
    input: source ? `${fixture} · ${source}` : fixture,
    expected: name,
    actual: actual || ({
      PASS: `Assertions passed${duration}`, FAIL: `Test failed${duration}`,
      SKIP: 'Skipped or pending', 'NOT RUN': 'No assertion executed',
    })[status],
    error,
  };
}

export function invalidEvidence(message) {
  return { category: 'Test infrastructure', name: 'Evidence validation', status: 'FAIL',
    method: 'Parse test results', input: 'Reported records', expected: 'Well-formed test evidence',
    actual: 'Invalid or unreadable evidence', error: message };
}

export function validateRecord(row) {
  if (typeof row?.name !== 'string' || !row.name.trim() || !statuses.includes(row.status)) {
    return invalidEvidence('A result is missing its name or has an invalid status.');
  }
  return row;
}

export function resultLines(text) {
  const rows = [];
  for (const line of stripVTControlCharacters(text).split(/\r?\n/)) {
    if (!line.startsWith(prefix)) continue;
    try {
      rows.push(validateRecord(JSON.parse(line.slice(prefix.length))));
    } catch {
      rows.push(invalidEvidence('A KEYFLOW_RESULT line was not valid JSON.'));
    }
  }
  return rows;
}

export function jestResults(text) {
  const json = JSON.parse(text.split(/\r?\n/).findLast(line => line.startsWith('{') && line.includes('"testResults"')) ?? text);
  const rows = [];
  for (const suite of json.testResults) {
    const file = suite.name;
    const assertions = suite.assertionResults ?? [];
    for (const test of assertions) {
      const status = {
        passed: 'PASS', failed: 'FAIL', pending: 'SKIP', skipped: 'SKIP', disabled: 'SKIP', todo: 'SKIP',
      }[test.status];
      if (!status) {
        rows.push(invalidEvidence('Unexpected Jest assertion status.'));
        continue;
      }
      rows.push(testCase({
        file, name: test.fullName || test.title, status, durationMs: test.duration,
        error: test.failureMessages?.[0], actual: status === 'SKIP' ? `Jest: ${test.status}` : undefined,
      }, true));
    }
    if (suite.status === 'failed' && !assertions.some(test => test.status === 'failed')) {
      rows.push(testCase({ file, name: 'Jest suite initialization or teardown', status: 'FAIL',
        error: suite.message, actual: 'Suite did not finish normally' }, true));
    } else if (!assertions.length) {
      rows.push(testCase({ file, name: 'Jest test discovery', status: 'NOT RUN' }, true));
    }
  }
  if (json.success === false && !rows.some(row => row.status === 'FAIL')) {
    rows.push(invalidEvidence('Jest reported an unsuccessful run outside an individual assertion.'));
  }
  return rows;
}

export function pythonResults(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^(.+?) \.\.\. (ok|FAIL|ERROR|skipped\b.*|expected failure|unexpected success)$/.exec(line.trim());
    if (!match) continue;
    const [, name, actual] = match;
    const status = actual === 'ok' ? 'PASS' : /^(skipped|expected failure)/.test(actual) ? 'SKIP' : 'FAIL';
    rows.push({
      name, status, actual, category: 'OMR worker (host)', method: 'Python unittest discovery',
      input: 'Local worker fixtures; no live recognition', expected: 'Worker assertion succeeds',
      error: status === 'FAIL' ? `${actual}; see unittest traceback` : undefined,
    });
  }
  return rows;
}
