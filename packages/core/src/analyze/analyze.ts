// One report from a history and, optionally, the records of the current run. The same input
// gives the same report: nothing here reads a clock, a file or a random value.
import type { History } from '../history/format.js';
import type { Alias } from '../history/merge.js';
import { isFailure, type NewRecord, type RunRecord } from '../history/record.js';
import { compare } from '../ingest/normalize.js';
import type { Report, ReportRun, ReportTest } from '../report/model.js';
import { type Cluster, clusters } from './clusters.js';
import { environmentDependent } from './environment.js';
import { unstableNames } from './families.js';
import { groupByFingerprint } from './fingerprint.js';
import { compareImpact, type Impact, impact } from './impact.js';
import { readSettings, type Settings } from './settings.js';
import { type Statuses, statuses } from './status.js';
import { verdicts } from './verdict.js';

export interface AnalyzeOptions {
  /** The records of this workflow run. They get verdicts and add nothing to any status. */
  current?: readonly NewRecord[];
  /** Histories of the other environments of this job. */
  others?: readonly History[];
  settings?: Partial<Settings>;
  aliases?: readonly Alias[];
  /** The name of the default branch. */
  branch?: string;
  pullRequest?: boolean;
}

/** The old counts by the id each test has today. */
function olderCounts(history: History, current: (id: string) => string) {
  const older = new Map<string, NonNullable<ReportTest['older']>>();
  for (const [stored, { passed, failed, firstSeen }] of history.old) {
    const id = current(stored);
    const sum = older.get(id) ?? { passed: 0, failed: 0, since: firstSeen };
    older.set(id, {
      passed: sum.passed + passed,
      failed: sum.failed + failed,
      since: firstSeen < sum.since ? firstSeen : sum.since,
    });
  }
  return older;
}

/** Which tests get a row, and what is said about the others (design 4.4). */
function listed({ tests, observed, leftOut }: Statuses) {
  const counts: Omit<Report['counts'], 'notTests'> = {
    tests: tests.length,
    noFailureSeen: 0,
    noFailureSeenStable: 0,
    onlySkipped: 0,
    onlyInMassFailures: 0,
    byStatus: { broken: 0, stable: 0, flaky: 0, suspect: 0, 'insufficient data': 0 },
  };
  const rows = tests.filter((test) => {
    const { id, status, results, failedResults } = test;
    counts.byStatus[status]++;
    if (results === 0) counts.onlySkipped++;
    if (status === 'broken' || status === 'flaky' || status === 'suspect') return true;
    if (results > 0 && failedResults === 0) {
      counts.noFailureSeen++;
      if (status === 'stable') counts.noFailureSeenStable++;
      return false;
    }
    const failureCounts = (observed.tests.get(id) ?? []).some(
      (s) => s.attempts.some(isFailure) && !leftOut(s.at, id),
    );
    if (failedResults > 0 && !failureCounts) counts.onlyInMassFailures++;
    return status === 'insufficient data' && failureCounts;
  });
  return { rows, counts };
}

/** The run attempts of the window, and the column of each record in them. */
function columns(records: readonly RunRecord[]): { runs: ReportRun[]; columnOf: number[] } {
  const runs: ReportRun[] = [];
  const at = new Map<string, number>();
  const columnOf = records.map(({ key, startedAt, commit }) => {
    const name = `${key.runId} ${key.runAttempt}`;
    let column = at.get(name);
    if (column === undefined) {
      column = runs.length;
      at.set(name, column);
      const { runId, runAttempt } = key;
      runs.push({ runId, runAttempt, startedAt, commit: commit?.sha ?? null });
    }
    return column;
  });
  return { runs, columnOf };
}

/** See `ReportTest.timeline`. */
function timeline(
  id: string,
  { observed, leftOut }: Statuses,
  columnOf: readonly number[],
  width: number,
): string {
  const found = new Array<number>(width).fill(0);
  const PASS = 1;
  const FAIL = 2;
  const OUT = 4;
  for (const { at, attempts } of observed.tests.get(id) ?? []) {
    const failed = attempts.some(isFailure) ? (leftOut(at, id) ? OUT : FAIL) : 0;
    const passed = attempts.some((a) => a.outcome === 'passed') ? PASS : 0;
    const column = columnOf[at] as number;
    found[column] = (found[column] as number) | failed | passed;
  }
  return found
    .map((f) => {
      if (f & FAIL) return f & PASS ? 'b' : 'f';
      if (f & OUT) return 'x';
      return f & PASS ? 'p' : '.';
    })
    .join('');
}

/** The tests of this run that ended in a failure. The latest record says what it looks like. */
function currentFailures(current: readonly NewRecord[], id: (stored: string) => string) {
  const found = new Map<string, string | null>();
  for (const { record, list } of current) {
    if (record.tests.kind === 'none') continue;
    for (const row of record.tests.rows) {
      if (row.kind !== 'attempts' || !isFailure({ outcome: row.reported })) continue;
      const test = id(list[row.test] as string);
      found.set(test, row.attempts.find(isFailure)?.fingerprint ?? null);
    }
  }
  return [...found]
    .sort(([a], [b]) => compare(a, b))
    .map(([test, fingerprint]) => ({ test, fingerprint }));
}

/** The order of the run, whatever order the records were given in. */
const inRunOrder = ({ record: a }: NewRecord, { record: b }: NewRecord): number =>
  compare(a.key.runId, b.key.runId) ||
  a.key.runAttempt - b.key.runAttempt ||
  compare(a.key.shard ?? '', b.key.shard ?? '') ||
  compare(a.recordId, b.recordId);

export function analyze(history: History, options: AnalyzeOptions = {}): Report {
  const { aliases = [], branch, pullRequest } = options;
  // Two records with one record id are copies of one record (design 2.6).
  const copies = new Map<string, NewRecord>();
  for (const one of options.current ?? []) {
    const copy = copies.get(one.record.recordId);
    // Copies are equal. If they are not, the choice still must not depend on the order.
    if (copy && compare(JSON.stringify(copy), JSON.stringify(one)) <= 0) continue;
    copies.set(one.record.recordId, one);
  }
  const current = [...copies.values()].sort(inRunOrder);
  const settings = readSettings(options.settings);
  const judged =
    current.length > 0
      ? verdicts(history, current, {
          settings,
          aliases,
          ...(branch === undefined ? {} : { branch }),
          ...(pullRequest === undefined ? {} : { pullRequest }),
        })
      : null;
  // What is ambiguous or colliding now counts for the whole window (design 1.5 and 2.6).
  const own = statuses(history, {
    settings,
    aliases,
    ambiguous: judged?.observed.ambiguous,
    collisions: judged?.observed.collisions,
  });
  const others = [...(options.others ?? [])].sort((a, b) =>
    compare(a.jobKey.environment, b.jobKey.environment),
  );

  const scores = impact(
    [history, ...others].map((h) => ({
      environment: h.jobKey.environment,
      history: h,
      statuses: h === history ? own : statuses(h, { settings, aliases }),
    })),
    aliases,
  );
  const rank = (id: string): [string, Impact | undefined] => [id, scores.get(id)];
  const byImpact = (a: string, b: string) => compareImpact(rank(a), rank(b));
  const grouped = clusters(own, settings, byImpact);
  const { rows, counts } = listed(own);
  const older = olderCounts(history, own.observed.current);
  const { runs, columnOf } = columns(own.observed.records);
  const tests: ReportTest[] = rows
    .map((test) => ({
      ...test,
      older: older.get(test.id) ?? null,
      impact: scores.get(test.id) ?? null,
      alsoFailsWith: grouped.also.get(test.id) ?? [],
      timeline: timeline(test.id, own, columnOf, runs.length),
    }))
    .sort((a, b) => byImpact(a.id, b.id));

  // Mass failures of the current run are settled together with the history.
  const { records } = judged?.observed ?? own.observed;
  const massFailures = (judged?.massFailures ?? own.massFailures).map((mass) => {
    const record = records[mass.at] as RunRecord;
    const states = { transient: 0, confirmed: 0, unsettled: 0, recurring: 0 };
    for (const state of mass.states.values()) states[state]++;
    return {
      runId: record.key.runId,
      runAttempt: record.key.runAttempt,
      shard: record.key.shard,
      startedAt: record.startedAt,
      ran: mass.ran,
      failed: mass.states.size,
      togetherRuns: mass.togetherRuns,
      states,
    };
  });

  // The verdicts looked at history and current together, so their count is the whole one.
  const warnings = new Set(judged?.observed.collisions ?? own.collisions);
  const { clustered, candidates } = grouped;
  if (clustered < candidates) {
    warnings.add(`clustered ${clustered} of ${candidates} flaky tests`);
  }
  const window = own.observed.records;
  // The tests of a cluster are lost in mostly the same runs, so they are not added up.
  const lostRuns = ({ tests }: Cluster) =>
    Math.max(...tests.map((id) => scores.get(id)?.lostRuns ?? 0));

  return {
    schemaVersion: 1,
    jobKey: history.jobKey,
    window: {
      records: window.length,
      runs: new Set(window.map((r) => r.key.runId)).size,
      oldRuns: history.oldRuns,
      from: window[0]?.startedAt ?? null,
      to: window.at(-1)?.startedAt ?? null,
    },
    settings,
    runs,
    tests,
    counts: {
      ...counts,
      notTests: current.reduce((sum, { notTests = 0 }) => sum + notTests, 0),
    },
    failures: judged?.verdicts ?? [],
    unjudged: judged?.unjudged ?? [],
    failureGroups: groupByFingerprint(currentFailures(current, own.observed.current)),
    massFailures,
    clusters: grouped.clusters
      .map((cluster) => {
        const costs = cluster.tests.map((id) => scores.get(id)?.minutesPerWeek ?? null);
        const unknown = costs.includes(null);
        const sum = costs.reduce<number>((total, cost) => total + (cost ?? 0), 0);
        return { ...cluster, minutesPerWeek: unknown ? null : sum };
      })
      .sort(
        (a, b) =>
          (b.minutesPerWeek ?? -1) - (a.minutesPerWeek ?? -1) ||
          lostRuns(b) - lostRuns(a) ||
          compare(a.id, b.id),
      ),
    environments: [
      // Colliding records are compared for nothing (design 2.6). The other environments still are.
      ...environmentDependent(
        [own.collisions.length > 0 ? { ...history, records: [] } : history, ...others],
        { settings, aliases },
      ),
    ]
      .filter(([id]) => !own.observed.ambiguous.has(id))
      .sort(([a], [b]) => compare(a, b))
      .map(([id, message]) => ({ id, ...message })),
    ambiguous: own.ambiguous,
    unstableNames: unstableNames([
      ...window.map((record) => ({
        runId: record.key.runId,
        ids:
          record.tests.kind === 'none'
            ? []
            : (history.lists.get(record.tests.testList) as string[]),
      })),
      ...current.map(({ record, list }) => ({ runId: record.key.runId, ids: list })),
    ]),
    runProblems: current
      .filter(({ record }) => record.runProblems > 0 || record.tests.kind === 'none')
      .map(({ record }) => ({
        runId: record.key.runId,
        runAttempt: record.key.runAttempt,
        shard: record.key.shard,
        count: record.runProblems,
        noResults: record.tests.kind === 'none' ? record.tests.reason : null,
      })),
    warnings: [...warnings],
  };
}
