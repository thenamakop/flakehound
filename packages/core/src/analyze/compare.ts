// Which two results may be compared (design 2.5). This is the only route to definitive evidence.
import type { RunRecord } from '../history/record.js';

export type Comparison =
  | { use: 'never' }
  /** `driftChecked` is false when no drift value is recorded on both sides. */
  | { use: 'definitive'; driftChecked: boolean }
  /** The environment-dependent check only, never flaky. */
  | { use: 'environment' }
  | { use: 'statistics'; fact?: string };

const definitive = (driftChecked: boolean): Comparison => ({ use: 'definitive', driftChecked });
const STATISTICS: Comparison = { use: 'statistics' };

/**
 * The records of two results, checked from the top of the table. `unusable` says that one of the
 * results is ambiguous or comes from colliding records.
 */
export function compareRecords(a: RunRecord, b: RunRecord, unusable = false): Comparison {
  if (unusable) return { use: 'never' };
  if (a.recordId === b.recordId) return definitive(true); // a retry within one report
  const local = [a, b].filter((r) => r.source === 'local').length;
  // Two iterations of one `flakeverdict rerun` call.
  if (local === 2 && a.key.runId === b.key.runId) return definitive(true);
  if (local > 0) return { use: 'never' };
  if (!a.commit || !b.commit || a.commit.sha !== b.commit.sha) return STATISTICS;

  const [x, y] = [a.key.jobKey, b.key.jobKey];
  if (x.workflow !== y.workflow || x.job !== y.job) return STATISTICS;
  if (x.environment !== y.environment) return { use: 'environment' };
  const sameSetup =
    a.platform.os === b.platform.os &&
    a.platform.arch === b.platform.arch &&
    a.localChanges?.diffHash === b.localChanges?.diffHash;
  if (!sameSetup) return STATISTICS;

  const drift = [
    [a.drift.runnerImage, b.drift.runnerImage],
    [a.drift.fingerprint, b.drift.fingerprint],
  ].filter(([one, two]) => one !== null && two !== null);
  if (drift.some(([one, two]) => one !== two)) {
    return {
      use: 'statistics',
      fact: 'outcome changed together with the runner image or environment',
    };
  }
  const sameAttempt = a.key.runId === b.key.runId && a.key.runAttempt === b.key.runAttempt;
  return sameAttempt ? STATISTICS : definitive(drift.length > 0);
}
