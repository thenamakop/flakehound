// CI minutes lost per week to each flaky or suspect test (design 6). It ranks and nothing else.
import { type History, inRecordOrder } from '../history/format.js';
import { type Alias, aliasMap } from '../history/merge.js';
import { isFailure, type Row, type RunRecord } from '../history/record.js';
import { compare } from '../ingest/normalize.js';
import type { MassFailure } from './mass.js';
import type { TestStatus } from './status.js';

/** One environment: its history and what `statuses` said about it. */
export interface Scored {
  environment: string;
  history: History;
  statuses: { tests: Pick<TestStatus, 'id' | 'status'>[]; massFailures: MassFailure[] };
}

export type ImpactNote = 'test time, not job time' | 'retry time estimated';

export interface Impact {
  /** Null when a lost run has no time at all: "cost unknown". */
  minutesPerWeek: number | null;
  lostRuns: number;
  /** Failures that a runner retry turned into a pass, so that the job was not run again. */
  absorbed: number;
  notes: ImpactNote[];
  environments: string[];
}

const WEEK = 7 * 86_400_000;

function median(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const high = sorted[sorted.length >> 1];
  if (high === undefined) return null;
  return sorted.length % 2 ? high : (high + (sorted[(sorted.length >> 1) - 1] as number)) / 2;
}

/** The time of the failed attempts. Surefire writes only that of the attempt that passed (6.4). */
function retryTime(row: Row & { kind: 'attempts' }): { ms: number; estimated: boolean } {
  const passTime = row.attempts.find((a) => a.outcome === 'passed')?.durationMs ?? null;
  let ms = 0;
  let estimated = false;
  for (const attempt of row.attempts.filter(isFailure)) {
    if (attempt.durationMs === null && passTime !== null) estimated = true;
    ms += attempt.durationMs ?? passTime ?? 0;
  }
  return { ms, estimated };
}

interface Total {
  ms: number;
  unknown: boolean;
  lostRuns: number;
  absorbed: number;
  notes: Set<ImpactNote>;
}

/** The cost of each test in one environment, spread over the weeks of its window. */
function costs(
  { history, statuses }: Scored,
  current: (id: string) => string,
): { weeks: number; totals: Map<string, Total> } {
  const totals = new Map<string, Total>();
  for (const { id, status } of statuses.tests) {
    if (status !== 'flaky' && status !== 'suspect') continue;
    totals.set(id, { ms: 0, unknown: false, lostRuns: 0, absorbed: 0, notes: new Set() });
  }
  const records = inRecordOrder(history.records);
  // An outage is not the test's fault.
  const outage = new Set(
    statuses.massFailures
      .filter((m) => [...m.states.values()].some((s) => s === 'transient' || s === 'unsettled'))
      .map((m) => m.at),
  );
  const usual = median(records.flatMap((r) => r.jobDurationMs ?? []));
  const started = records.map((r) => Date.parse(r.startedAt));
  // The newest record stands for "now", so the score never reads the clock.
  const span = (started.at(-1) ?? 0) - (started[0] ?? 0);

  // The shards of one run attempt are red together (design 2.1): one real failure or run problem
  // in any of them, and none of them was lost to flakiness.
  const attempts = new Map<string, number[]>();
  records.forEach(({ key }, at) => {
    const attempt = `${key.runId} ${key.runAttempt}`;
    attempts.set(attempt, [...(attempts.get(attempt) ?? []), at]);
  });
  const listOf = (record: RunRecord) =>
    record.tests.kind === 'none' ? [] : (history.lists.get(record.tests.testList) as string[]);
  const rowsOf = (record: RunRecord) => (record.tests.kind === 'none' ? [] : record.tests.rows);

  for (const positions of attempts.values()) {
    let unexplained = false;
    const shards = positions.map((at) => {
      const record = records[at] as RunRecord;
      const list = listOf(record);
      // A shard with no results says as little as one with a run problem.
      if (record.runProblems > 0 || record.tests.kind === 'none') unexplained = true;
      const failed: string[] = [];
      for (const row of rowsOf(record)) {
        if (row.kind === 'ambiguous' && row.outcomes.some(isFailure)) unexplained = true;
        if (row.kind !== 'attempts' || !isFailure({ outcome: row.reported })) continue;
        const id = current(list[row.test] as string);
        failed.push(id);
        if (!totals.has(id)) unexplained = true;
      }
      return { record, list, failed, out: outage.has(at) };
    });
    const lost = !unexplained && shards.some(({ failed }) => failed.length > 0);
    const charged = new Set<string>();
    for (const { record, list, failed, out } of shards) {
      // It still says whether something else failed, and costs nothing itself.
      if (out) continue;
      // A shard that passed did not have to run again, so its retries are still absorbed (6.2).
      if (lost && failed.length > 0) {
        // The job of this shard had to run again.
        const job = record.jobDurationMs ?? usual;
        const duration = job ?? record.testTimeMs;
        for (const id of failed) {
          const total = totals.get(id) as Total;
          if (!charged.has(id)) total.lostRuns++;
          charged.add(id);
          if (duration === null) total.unknown = true;
          else total.ms += duration / failed.length;
          if (job === null && duration !== null) total.notes.add('test time, not job time');
        }
        // A retry inside a lost run is already part of the job time.
        continue;
      }
      for (const row of rowsOf(record)) {
        if (row.kind !== 'attempts') continue;
        // A retry stops at the first pass. Anything after it was repeated on purpose (design 3.5).
        const firstPass = row.attempts.findIndex((a) => a.outcome === 'passed');
        if (!row.attempts.some(isFailure) || firstPass !== row.attempts.length - 1) continue;
        const total = totals.get(current(list[row.test] as string));
        if (!total) continue;
        const { ms, estimated } = retryTime(row);
        total.absorbed++;
        total.ms += ms;
        if (estimated) total.notes.add('retry time estimated');
      }
    }
  }
  return { weeks: Math.max(1, span / WEEK), totals };
}

/** The scores of one test in all the given environments, added up. */
export function impact(
  environments: readonly Scored[],
  aliases: readonly Alias[] = [],
): Map<string, Impact> {
  const current = aliasMap(aliases);
  const result = new Map<string, Impact>();
  for (const one of [...environments].sort((a, b) => compare(a.environment, b.environment))) {
    const { weeks, totals } = costs(one, current);
    for (const [id, total] of totals) {
      const sum = result.get(id) ?? {
        minutesPerWeek: 0,
        lostRuns: 0,
        absorbed: 0,
        notes: [],
        environments: [],
      };
      sum.minutesPerWeek =
        total.unknown || sum.minutesPerWeek === null
          ? null
          : sum.minutesPerWeek + total.ms / 60_000 / weeks;
      sum.lostRuns += total.lostRuns;
      sum.absorbed += total.absorbed;
      sum.notes = [...new Set([...sum.notes, ...total.notes])].sort();
      sum.environments.push(one.environment);
      result.set(id, sum);
    }
  }
  return result;
}

/** Highest impact first, then most lost runs, then test id (design 6.4). Unknown cost is last. */
export function compareImpact(
  [a, one]: readonly [string, Impact | undefined],
  [b, two]: readonly [string, Impact | undefined],
): number {
  return (
    (two?.minutesPerWeek ?? -1) - (one?.minutesPerWeek ?? -1) ||
    (two?.lostRuns ?? 0) - (one?.lostRuns ?? 0) ||
    compare(a, b)
  );
}
