// Tests that tend to start failing in the same runs (design 7.4). A cluster claims no cause.
import { isFailure, type RunRecord } from '../history/record.js';
import { compare } from '../ingest/normalize.js';
import type { Settings } from './settings.js';
import { type Statuses, sampleOf } from './status.js';

/** A test that fails together with another one that is not in its cluster. */
export interface Partner {
  id: string;
  runs: number;
}

export interface Cluster {
  /** The first of its tests in id order. */
  id: string;
  tests: string[];
  /** The average similarity of all pairs in it. */
  cohesion: number;
  /** Runs in which at least two of them started failing. */
  runs: number;
  /** What all its tests have in common. */
  common: { suite?: string; classname?: string; fingerprint?: string };
}

export interface Links {
  /** In order of their ids. */
  clusters: Omit<Cluster, 'common'>[];
  /** By test id. */
  also: Map<string, Partner[]>;
}

/** `starts` holds, for each test, the runs in which a failure streak of it started. */
export function clusterStarts(
  starts: ReadonlyMap<string, ReadonlySet<string>>,
  { clusterRuns, clusterSimilarity }: Settings,
): Links {
  const ids = [...starts.keys()].sort(compare);
  const count = ids.length;
  const startsOf = (i: number) => starts.get(ids[i] as string) as ReadonlySet<string>;
  const byRun = new Map<string, number[]>();
  for (let i = 0; i < count; i++) {
    for (const run of startsOf(i)) {
      const found = byRun.get(run);
      if (found) found.push(i);
      else byRun.set(run, [i]);
    }
  }
  const shared = new Map<number, number>(); // by pair, as one number
  for (const tests of byRun.values()) {
    for (let a = 0; a < tests.length; a++) {
      for (let b = a + 1; b < tests.length; b++) {
        const pair = (tests[a] as number) * count + (tests[b] as number);
        shared.set(pair, (shared.get(pair) ?? 0) + 1);
      }
    }
  }
  const similarity = (a: number, b: number): number => {
    const both = shared.get(Math.min(a, b) * count + Math.max(a, b)) ?? 0;
    return both / (startsOf(a).size + startsOf(b).size - both);
  };
  const links: [number, number, number][] = [];
  for (const [pair, together] of shared) {
    const a = Math.floor(pair / count);
    const b = pair % count;
    const alike = similarity(a, b);
    if (together >= clusterRuns && alike >= clusterSimilarity) links.push([a, b, alike]);
  }
  // Strongest first, ties by test id order.
  links.sort((x, y) => y[2] - x[2] || x[0] - y[0] || x[1] - y[1]);

  const group = ids.map((_, i) => i);
  const members = ids.map((_, i) => [i]);
  /** How many pairs between two groups are linked. */
  const between = ids.map(() => new Map<number, number>());
  const add = (a: number, b: number, n: number) => {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const of = between[x] as Map<number, number>;
      of.set(y, (of.get(y) ?? 0) + n);
    }
  };
  for (const [a, b] of links) add(a, b, 1);
  // After each merge it starts again from the strongest link.
  for (let again = true; again; ) {
    again = false;
    for (const [a, b] of links) {
      const p = group[a] as number;
      const q = group[b] as number;
      if (p === q) continue;
      const mine = members[p] as number[];
      const theirs = members[q] as number[];
      // A test joins only if it is linked to more than half of them.
      if (2 * ((between[p] as Map<number, number>).get(q) ?? 0) <= mine.length * theirs.length) {
        continue;
      }
      for (const i of theirs) {
        group[i] = p;
        mine.push(i);
      }
      members[q] = [];
      (between[p] as Map<number, number>).delete(q);
      for (const [other, n] of between[q] as Map<number, number>) {
        (between[other] as Map<number, number>).delete(q);
        if (other !== p) add(p, other, n);
      }
      between[q] = new Map();
      again = true;
      break;
    }
  }

  const clusters = members
    .filter((m) => m.length > 1)
    .map((m) => {
      const sorted = [...m].sort((a, b) => a - b);
      let sum = 0;
      const runs = new Map<string, number>();
      sorted.forEach((a, i) => {
        for (const b of sorted.slice(i + 1)) sum += similarity(a, b);
        for (const run of startsOf(a)) runs.set(run, (runs.get(run) ?? 0) + 1);
      });
      return {
        id: ids[sorted[0] as number] as string,
        tests: sorted.map((i) => ids[i] as string),
        cohesion: sum / ((sorted.length * (sorted.length - 1)) / 2),
        runs: [...runs.values()].filter((n) => n > 1).length,
      };
    })
    .sort((a, b) => compare(a.id, b.id));

  const also = new Map<string, Partner[]>();
  for (const [a, b] of links) {
    if (group[a] === group[b]) continue;
    for (const [one, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const id = ids[one] as string;
      const partner = {
        id: ids[other] as string,
        runs: shared.get(Math.min(a, b) * count + Math.max(a, b)) as number,
      };
      const found = also.get(id);
      if (found) found.push(partner);
      else also.set(id, [partner]);
    }
  }
  for (const partners of also.values()) partners.sort((a, b) => compare(a.id, b.id));
  return { clusters, also };
}

/** The clusters of the flaky and suspect tests of one history. Statuses are not touched. */
export function clusters(
  result: Pick<Statuses, 'tests' | 'massFailures' | 'observed' | 'leftOut'>,
  settings: Settings,
): { clusters: Cluster[]; also: Map<string, Partner[]> } {
  const { observed, leftOut } = result;
  const nearTotal = new Set(
    result.massFailures
      .filter((m) => m.states.size / m.ran >= settings.totalShare)
      .map((m) => m.at),
  );
  const starts = new Map<string, Set<string>>();
  const prints = new Map<string, Set<string>>();
  for (const { id, status } of result.tests) {
    if (status !== 'flaky' && status !== 'suspect') continue;
    const found = new Set<string>();
    const failures = new Set<string>();
    let failing = false;
    for (const one of observed.tests.get(id) ?? []) {
      if (nearTotal.has(one.at) || leftOut(one.at, id)) continue;
      const record = observed.records[one.at] as RunRecord;
      const outcome = sampleOf(record, one.attempts);
      if (outcome === null) continue;
      // Shards of one job are one run. Each iteration of `rerun` is its own.
      const { runId, runAttempt } = record.key;
      if (outcome === 'failed') {
        if (!failing) found.add(record.source === 'local' ? `${runId} ${runAttempt}` : runId);
        for (const a of one.attempts.filter(isFailure)) {
          if (a.fingerprint !== null) failures.add(a.fingerprint);
        }
      }
      failing = outcome === 'failed';
    }
    starts.set(id, found);
    prints.set(id, failures);
  }

  const linked = clusterStarts(starts, settings);
  return {
    also: linked.also,
    clusters: linked.clusters.map((cluster) => {
      const parts = cluster.tests.map((id) => JSON.parse(id) as [string, string, string]);
      const common: Cluster['common'] = {};
      const [suite, classname] = parts[0] as [string, string, string];
      if (parts.every((p) => p[0] === suite)) common.suite = suite;
      if (parts.every((p) => p[1] === classname)) common.classname = classname;
      const [first, ...rest] = cluster.tests.map((id) => prints.get(id) as Set<string>);
      const shared = [...(first as Set<string>)].filter((f) => rest.every((r) => r.has(f)));
      const [fingerprint] = shared.sort(compare);
      if (fingerprint !== undefined) common.fingerprint = fingerprint;
      return { ...cluster, common };
    }),
  };
}
