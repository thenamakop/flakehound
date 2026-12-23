// What the raw window says about each test (design 4.1), with the results that are left out.
import { type History, inRecordOrder } from '../history/format.js';
import { type Alias, aliasMap, collisions } from '../history/merge.js';
import type { Row, RunRecord, StoredAttempt } from '../history/record.js';

/** One test in one record. */
export interface Seen {
  /** The position of the record in the window. */
  at: number;
  attempts: readonly StoredAttempt[];
  /**
   * The id was also skipped in this run attempt, so the two may be different tests. These results
   * give no definitive evidence (design 1.5).
   */
  skippedToo?: true;
}

export interface Observed {
  /** In record order. */
  records: RunRecord[];
  /** By the id a test has today, oldest first. Skips are left out, so a list can be empty. */
  tests: Map<string, Seen[]>;
  /** These get no status and no verdict (design 1.5). */
  ambiguous: Set<string>;
  /** One warning for each run attempt that can't be told apart (design 2.6). */
  collisions: string[];
  /** The id that a stored id has today (design 1.7). */
  current: (id: string) => string;
  /** Commits are ordered by their first record, so a re-run of an older one is not a later one. */
  firstOf: ReadonlyMap<string, number>;
}

const PASSED: readonly StoredAttempt[] = [
  { outcome: 'passed', fingerprint: null, durationMs: null },
];

const runAttemptKey = (record: RunRecord): string => `${record.key.runId} ${record.key.runAttempt}`;

export function observe(history: History, aliases: readonly Alias[] = []): Observed {
  const current = aliasMap(aliases);
  const records = inRecordOrder(history.records);
  const warnings = collisions(records);
  const tests = new Map<string, Seen[]>();
  const ambiguous = new Set<string>();

  const sharing = new Map<string, number>();
  for (const r of records) sharing.set(runAttemptKey(r), (sharing.get(runAttemptKey(r)) ?? 0) + 1);
  // The run attempts whose records collide.
  const colliding = new Set(
    warnings.length === 0
      ? []
      : [...sharing.keys()].filter(
          (key) => collisions(records.filter((r) => runAttemptKey(r) === key)).length > 0,
        ),
  );
  const found = new Map<string, Set<string>>();
  // By run attempt: the ids with a skip, where one can stand next to a result.
  const skips = new Map<string, Set<string>>();
  const scopes: string[] = [];

  records.forEach((record, at) => {
    if (record.tests.kind === 'none') return;
    const list = history.lists.get(record.tests.testList);
    if (!list) throw new Error(`the history has no test list ${record.tests.testList}`);
    const rows = new Map<number, Row>(record.tests.rows.map((row) => [row.test, row]));
    // One id twice in a run attempt is possible only across shards, or through an alias.
    const several = (sharing.get(runAttemptKey(record)) ?? 0) > 1;
    // Colliding records follow their own rule, so each of them is looked at alone (design 1.5).
    const scope = colliding.has(runAttemptKey(record)) ? record.recordId : runAttemptKey(record);
    const inRun = several || aliases.length > 0 ? (found.get(scope) ?? new Set<string>()) : null;
    if (inRun) found.set(scope, inRun);
    scopes[at] = scope;

    list.forEach((stored, position) => {
      const id = current(stored);
      let seen = tests.get(id);
      if (!seen) {
        seen = [];
        tests.set(id, seen);
      }
      const row = rows.get(position);
      if (row?.kind === 'skipped') {
        if (inRun) skips.set(scope, (skips.get(scope) ?? new Set<string>()).add(id));
        return;
      }
      if (row?.kind === 'ambiguous' || inRun?.has(id)) ambiguous.add(id);
      inRun?.add(id);
      if (row?.kind !== 'ambiguous') seen.push({ at, attempts: row?.attempts ?? PASSED });
    });
  });
  if (skips.size > 0) {
    for (const [id, seen] of tests) {
      for (const one of seen) {
        if (skips.get(scopes[one.at] as string)?.has(id)) one.skippedToo = true;
      }
    }
  }
  const firstOf = new Map<string, number>();
  records.forEach((record, at) => {
    const sha = record.commit?.sha;
    if (sha !== undefined && !firstOf.has(sha)) firstOf.set(sha, at);
  });
  return { records, tests, ambiguous, collisions: warnings, current, firstOf };
}
