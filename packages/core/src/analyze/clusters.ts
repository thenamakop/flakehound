// Tests that tend to start failing in the same runs (design 7.4). A cluster claims no cause.
import { isFailure, type RunRecord } from '../history/record.js';
import { compare } from '../ingest/normalize.js';
import { isNearTotal } from './mass.js';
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
  const sets = ids.map((id) => starts.get(id) as ReadonlySet<string>);
  const startsOf = (i: number) => sets[i] as ReadonlySet<string>;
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
  // A link is its pair, as one number. There can be millions, so they are kept by similarity and
  // sorted as plain numbers.
  const bySimilarity = new Map<number, number[]>();
  for (const [pair, together] of shared) {
    if (together < clusterRuns) continue;
    const alike = similarity(Math.floor(pair / count), pair % count);
    if (alike < clusterSimilarity) continue;
    const found = bySimilarity.get(alike);
    if (found) found.push(pair);
    else bySimilarity.set(alike, [pair]);
  }
  // Strongest first, ties by test id order.
  const links = [...bySimilarity]
    .sort(([a], [b]) => b - a)
    .flatMap(([, pairs]) => Array.from(Float64Array.from(pairs).sort()));
  const ends = (pair: number): [number, number] => [Math.floor(pair / count), pair % count];

  const group = ids.map((_, i) => i);
  const members = ids.map((_, i) => [i]);
  /** For two groups: how many pairs between them are linked, and their strongest link. */
  const between = ids.map(() => new Map<number, { linked: number; first: number }>());
  const add = (a: number, b: number, linked: number, first: number) => {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const of = between[x] as Map<number, { linked: number; first: number }>;
      const old = of.get(y);
      if (old) {
        old.linked += linked;
        old.first = Math.min(old.first, first);
      } else of.set(y, { linked, first });
    }
  };
  links.forEach((pair, i) => {
    add(...ends(pair), 1, i);
  });
  const size = (g: number) => (members[g] as number[]).length;
  // A test joins only if it is linked to more than half of them.
  const joins = (p: number, q: number) => 2 * (between[p]?.get(q)?.linked ?? 0) > size(p) * size(q);
  const merge = (p: number, q: number) => {
    for (const i of members[q] as number[]) {
      group[i] = p;
      (members[p] as number[]).push(i);
    }
    members[q] = [];
    between[p]?.delete(q);
    for (const [other, { linked, first }] of between[q] ?? []) {
      between[other]?.delete(q);
      if (other !== p) add(p, other, linked, first);
    }
    between[q] = new Map();
  };
  // The design starts again from the strongest link after each merge. Only the pairs of the merged
  // group have changed, so the next link is one of theirs, or the next one in the list.
  links.forEach((pair, i) => {
    const [a, b] = ends(pair);
    const p = group[a] as number;
    const q = group[b] as number;
    if (p === q || !joins(p, q)) return;
    merge(p, q);
    for (;;) {
      let next = -1;
      let earliest = i;
      for (const [other, { first }] of between[p] ?? []) {
        if (first < earliest && joins(p, other)) {
          next = other;
          earliest = first;
        }
      }
      if (next < 0) break;
      merge(p, next);
    }
  });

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
  for (const pair of links) {
    const [a, b] = ends(pair);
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

export interface Clusters {
  clusters: Cluster[];
  also: Map<string, Partner[]>;
  /** The flaky and suspect tests, and how many of them were clustered. */
  candidates: number;
  clustered: number;
}

/** The first of these tests, in the given order, whose pairs stay within the limit. */
function within(
  starts: ReadonlyMap<string, ReadonlySet<string>>,
  order: (a: string, b: string) => number,
  limit: number,
): Map<string, ReadonlySet<string>> {
  const kept = new Map<string, ReadonlySet<string>>();
  const inRun = new Map<string, number>();
  let pairs = 0;
  for (const id of [...starts.keys()].sort(order)) {
    const runs = starts.get(id) as ReadonlySet<string>;
    for (const run of runs) pairs += inRun.get(run) ?? 0;
    if (pairs > limit) break;
    for (const run of runs) inRun.set(run, (inRun.get(run) ?? 0) + 1);
    kept.set(id, runs);
  }
  return kept;
}

/**
 * The clusters of the flaky and suspect tests of one history. Statuses are not touched.
 * `order` puts the tests that must not be left out first.
 */
export function clusters(
  result: Pick<Statuses, 'tests' | 'massFailures' | 'observed' | 'leftOut'>,
  settings: Settings,
  order: (a: string, b: string) => number = compare,
): Clusters {
  const { observed, leftOut } = result;
  const nearTotal = new Set(
    result.massFailures.filter((m) => isNearTotal(m, settings)).map((m) => m.at),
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

  const kept = within(starts, order, settings.clusterPairs);
  const linked = clusterStarts(kept, settings);
  return {
    candidates: starts.size,
    clustered: kept.size,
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
