// Release status for the repertoire: every required check, not only practice. Pure, so the committed
// status can be recomputed by tests and a stale or partial run never reads as release evidence.
import type { OnlineCoverage } from './online';
import type { PracticeReport } from './report';
import type { Register } from './rights';

export interface UiRun {
  ran: boolean;
  ok: boolean;
  command: string;
  summary: string;
}

export interface ReleaseCheck {
  id: 'rights' | 'provenance' | 'online' | 'loader' | 'renderer' | 'practice' | 'ui';
  label: string;
  ok: boolean;
  detail: string;
}

export interface ReleaseStatus {
  schemaVersion: 1;
  // QA readiness only. It never stands for approval to distribute.
  scope: 'qa';
  ready: boolean;
  checks: ReleaseCheck[];
  // Recorded for the owner; they do not block QA, but they are never reported as permissions granted.
  ownerDecisions: number;
  withUncertainties: number;
}

export const UI_COMMAND = 'npx jest tests/repertoire.ui.test.tsx --ci';

export function releaseStatus(input: {
  failures: readonly string[];
  register: Register;
  practice: PracticeReport;
  coverage: OnlineCoverage;
  ui: UiRun;
}): ReleaseStatus {
  const { failures, register, practice, coverage, ui } = input;
  const t = register.totals;
  const bundled = register.arrangements.filter(e => e.delivery === 'bundled').map(e => e.arrangementId).sort();
  const played = practice.arrangements.filter(a => a.passed).map(a => a.id).sort();
  const list = (ids: string[]) => ids.length > 3 ? `${ids.slice(0, 3).join(', ')} and ${ids.length - 3} more` : ids.join(', ');
  const checks: ReleaseCheck[] = [
    {
      id: 'rights', label: 'Rights and provenance audit', ok: failures.length === 0 && t.rejected === 0,
      detail: failures.length ? `${failures.length} failures, ${t.rejected} arrangements rejected` : `${t.sourceVerified} of ${t.arrangements} arrangements traced to their locked source, rights basis supported`,
    },
    {
      id: 'provenance', label: 'Provenance record per arrangement', ok: t.withProvenance === t.arrangements,
      detail: `${t.withProvenance} of ${t.arrangements}`,
    },
    {
      id: 'online', label: 'Online re-check of every current source lock', ok: coverage.ok,
      detail: coverage.ok ? `${coverage.current} of ${coverage.targets} sources re-checked on ${coverage.checkedOn} against their current locks`
        : [
          coverage.missing.length && `${coverage.missing.length} not re-checked (${list(coverage.missing)})`,
          coverage.stale.length && `${coverage.stale.length} re-checked against an older lock (${list(coverage.stale)})`,
          coverage.failed.length && `${coverage.failed.length} failed (${list(coverage.failed)})`,
          coverage.unsupported.length && `${coverage.unsupported.length} with no source-specific verifier (${list(coverage.unsupported)})`,
        ].filter(Boolean).join('; '),
    },
    {
      id: 'loader', label: 'Production loader (src/repertoire/arrangements.ts)', ok: !practice.provisional,
      detail: practice.provisional ? `${practice.loader}: provisional stand-in` : practice.loader,
    },
    { id: 'renderer', label: 'Score-time tile renderer', ok: practice.renderer === 'score time', detail: `${practice.renderer} renderer` },
    {
      id: 'practice', label: 'Every bundled arrangement played to completion',
      ok: played.length === bundled.length && played.every((id, i) => id === bundled[i]) && practice.totals.failed === 0,
      detail: `${played.length} of ${bundled.length} bundled arrangements passed`,
    },
    {
      id: 'ui', label: 'Mounted app tests', ok: ui.ran && ui.ok,
      detail: ui.ran ? `${ui.command}: ${ui.summary}` : `not run in this invocation (run with --release: ${ui.command})`,
    },
  ];
  return {
    schemaVersion: 1, scope: 'qa', ready: checks.every(c => c.ok), checks,
    ownerDecisions: t.ownerDecisions ?? 0, withUncertainties: t.withUncertainties ?? 0,
  };
}
