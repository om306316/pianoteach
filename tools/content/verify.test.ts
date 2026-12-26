import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { verifyAll } from './lib/verify';

const report = verifyAll();

test('the content set is non-empty', () => {
  assert.ok(report.totals.arrangementsVerified > 0);
});

for (const check of report.checks) {
  test(check.name, () => {
    assert.deepEqual(check.failures.slice(0, 10), [], `${check.failures.length} failure(s)`);
  });
}
