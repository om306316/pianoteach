import { basename } from 'node:path';
import { prefix, testCase } from './checks.mjs';

// Node also emits a "pass" event for an empty file and for enclosing suites.
// Keep TAP as the raw log; emit records only for individual outcomes.
export default async function* reporter(events) {
  const parents = [];
  for await (const { type, data } of events) {
    if (type === 'test:start') {
      parents.length = data.nesting;
      if (parents.length) parents.at(-1).hasChildren = true;
      parents.push({ name: data.name });
      continue;
    }
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const { name, details, file, entryFile, nesting } = data;
    const skipped = data.skip || data.todo;
    const failed = type === 'test:fail';
    const error = details.error;
    if (error?.failureType === 'subtestsFailed') continue;
    if (!failed && !skipped && (details.type === 'suite' || parents[nesting]?.hasChildren)) continue;
    const wrapper = !entryFile && file && basename(name) === basename(file);
    const cancelled = error?.failureType === 'cancelledByParent';
    const status = skipped ? 'SKIP' : cancelled ? 'NOT RUN' : failed ? 'FAIL' : wrapper ? 'NOT RUN' : 'PASS';
    const row = testCase({
      name: wrapper ? 'Node test file discovery' : [...parents.slice(0, nesting).map(p => p.name), name].join(' › '),
      file: entryFile ?? file, status, durationMs: details.duration_ms,
      actual: typeof skipped === 'string' ? skipped : cancelled ? 'Cancelled by parent' : undefined,
      error: status === 'FAIL' ? error?.cause?.message || error?.message : undefined,
    });
    yield `${prefix}${JSON.stringify(row)}\n`;
  }
}
