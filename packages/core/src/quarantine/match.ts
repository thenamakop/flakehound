// Which failures of one job the quarantine covers (design 9.6 and 11.2). Every doubt means that it
// does not: a failure that stays red costs a re-run, and one that turns green can ship a bug.
import { type Alias, aliasMap } from '../history/merge.js';
import { isFailure } from '../history/record.js';
import type { ParsedJob, TestResult } from '../ingest/model.js';
import { keyOf } from '../ingest/normalize.js';
import { idOf, isExpired, type QuarantineEntry } from './file.js';

export type Match =
  | { kind: 'quarantined'; entry: QuarantineEntry }
  | { kind: 'not-quarantined' }
  | { kind: 'expired'; expiresAt: string }
  | { kind: 'ambiguous'; results: number }
  | { kind: 'other-file'; file: string | null }
  | { kind: 'jest-no-file' };

export interface ReportedFailure {
  /** The id that the test has today. */
  id: string;
  file: string | null;
  match: Match;
}

export interface MatchOptions {
  /** The date as YYYY-MM-DD. */
  today: string;
  aliases?: readonly Alias[];
  /** The tests to judge. The default is those that ended in a failure. */
  which?: (test: TestResult) => boolean;
}

const failed = (test: TestResult): boolean =>
  test.kind === 'single' ? isFailure({ outcome: test.reported }) : test.results.some(isFailure);

/** One for each test that `which` picks. */
export function matchFailures(
  job: ParsedJob,
  entries: readonly QuarantineEntry[],
  { today, aliases = [], which = failed }: MatchOptions,
): ReportedFailure[] {
  const current = aliasMap(aliases);
  const byId = new Map<string, QuarantineEntry[]>();
  for (const entry of entries) {
    const id = current(idOf(entry));
    byId.set(id, [...(byId.get(id) ?? []), entry]);
  }
  // How many tests of this job have each id today.
  const sharing = new Map<string, number>();
  for (const test of job.tests) {
    const id = current(keyOf(test.id));
    sharing.set(id, (sharing.get(id) ?? 0) + 1);
  }
  const jest = job.reports.some((report) => report.dialect === 'jest');

  return job.tests.filter(which).map((test) => {
    const id = current(keyOf(test.id));
    const file = test.kind === 'single' ? test.file : null;
    const match = ((): Match => {
      const shared = sharing.get(id) ?? 1;
      if (test.kind === 'ambiguous') return { kind: 'ambiguous', results: test.results.length };
      if (shared > 1) return { kind: 'ambiguous', results: shared };
      const same = byId.get(id);
      if (!same) return { kind: 'not-quarantined' };
      // Without the file, a Jest id does not say which test it is (design 9.6).
      if (jest && file === null) return { kind: 'jest-no-file' };
      const here = same.filter((entry) => entry.file === file);
      const [first] = here;
      if (!first) return { kind: 'other-file', file: (same[0] as QuarantineEntry).file };
      const active = here.find((entry) => !isExpired(entry, today));
      return active
        ? { kind: 'quarantined', entry: active }
        : { kind: 'expired', expiresAt: first.expiresAt };
    })();
    return { id, file, match };
  });
}
