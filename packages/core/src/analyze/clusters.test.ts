import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import type { History } from '../history/format.js';
import { mergeHistories, recordOnly } from '../history/merge.js';
import type { Row, RunRecord, StoredAttempt } from '../history/record.js';
import { madeRecord } from '../history/testing.js';
import { keyOf } from '../ingest/normalize.js';
import { clusterStarts, clusters } from './clusters.js';
import { DEFAULT_SETTINGS, readSettings, type Settings } from './settings.js';
import { statuses } from './status.js';

const starts = (runs: Record<string, number[]>) =>
  new Map(Object.entries(runs).map(([id, list]) => [id, new Set(list.map(String))]));

const shown = (runs: Record<string, number[]>) =>
  clusterStarts(starts(runs), DEFAULT_SETTINGS).clusters.map((c) => ({
    tests: c.tests,
    cohesion: c.cohesion.toFixed(2),
  }));

describe('the examples of design 7.4', () => {
  const A = [12, 47, 88, 130];

  test('A, B and C form one cluster, and D stays out', () => {
    const runs = { A, B: [12, 47, 88], C: [12, 47, 88, 151], D: [47, 160] };
    expect(shown(runs)).toEqual([{ tests: ['A', 'B', 'C'], cohesion: '0.70' }]);
  });

  test('a chain gives two groups, and C still names its partner', () => {
    const runs = { A, B: [...A, 151], C: [88, 130, 151] };
    expect(shown(runs)).toEqual([{ tests: ['A', 'B'], cohesion: '0.80' }]);
    const { clusters: found, also } = clusterStarts(starts(runs), DEFAULT_SETTINGS);
    expect(found[0]).toMatchObject({ id: 'A', runs: 4 });
    expect(also.get('C')).toEqual([{ id: 'B', runs: 3 }]);
    expect(also.get('B')).toEqual([{ id: 'C', runs: 3 }]);
    expect(also.has('A')).toBe(false);
  });

  test('one shared run is not enough, however similar', () => {
    expect(shown({ A: [1], B: [1] })).toEqual([]);
    expect(shown({ A: [1, 2], B: [1, 2] })).toEqual([]);
    expect(shown({ A: [1, 2, 3], B: [1, 2, 3] })).toHaveLength(1);
  });
});

test('the order of the tests never changes the clusters', async () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F'];
  const run = fc.subarray([1, 2, 3, 4, 5, 6, 7, 8]);
  await fc.assert(
    fc.property(
      fc.array(run, { minLength: names.length, maxLength: names.length }),
      fc.shuffledSubarray(names, { minLength: names.length }),
      (runs, order) => {
        const of = (list: string[]) =>
          shown(Object.fromEntries(list.map((n) => [n, runs[names.indexOf(n)] as number[]])));
        expect(of(order)).toEqual(of(names));
      },
    ),
  );
});

describe('where a failure streak starts, from a history', () => {
  const LIST = Array.from({ length: 10 }, (_, i) =>
    keyOf({ suite: 's', classname: 'c', name: `t${i}` }),
  );
  const stored: StoredAttempt = { outcome: 'failed', fingerprint: 'same', durationMs: 1 };

  interface Run {
    failing: number[];
    runId?: string;
    shard?: string;
    attempt?: number;
    commit?: string;
    list?: string[];
  }

  function history(runs: Run[]): History {
    const records = runs.map((run, n) => {
      const { failing, runId, shard, attempt = 1, commit = `c${n}`, list = LIST } = run;
      const rows: Row[] = failing.map((test) => ({
        test,
        kind: 'attempts',
        attempts: [stored],
        reported: 'failed',
      }));
      const made = madeRecord(n).record.key;
      const key = {
        ...made,
        runId: runId ?? made.runId,
        runAttempt: attempt,
        shard: shard ?? null,
      };
      const changes: Partial<RunRecord> = { key, commit: { sha: commit, from: 'checkout' } };
      return recordOnly(madeRecord(n, changes, rows, list), 1);
    });
    return mergeHistories(records as [History, ...History[]]);
  }

  const found = (runs: Run[], settings = DEFAULT_SETTINGS) =>
    clusters(statuses(history(runs), { settings }), settings).clusters;
  const apart = (failing: number[], times: number): Run[] =>
    Array.from({ length: times }, () => [{ failing }, { failing: [] }]).flat();

  test('two suspect tests that start failing together', () => {
    const [cluster] = found(apart([0, 1], 3));
    expect(cluster).toMatchObject({
      id: LIST[0],
      tests: [LIST[0], LIST[1]],
      runs: 3,
      cohesion: 1,
      common: { suite: 's', classname: 'c', fingerprint: 'same' },
    });
  });

  test('a long streak is one start, not many shared failures', () => {
    const long = Array.from({ length: 10 }, () => ({ failing: [0, 1] }));
    expect(found([...long, { failing: [] }, ...apart([0], 2), ...apart([1], 2)])).toEqual([]);
  });

  test('tests that are not flaky or suspect are no members', () => {
    expect(found(apart([0, 1], 2))).toEqual([]);
  });

  test('broken tests are no members, however often they started together', () => {
    const broken = Array.from({ length: 3 }, () => ({ failing: [0, 1] }));
    expect(found([...apart([0, 1], 2), ...broken])).toEqual([]);
  });

  test('near-total failures are left out', () => {
    const all = Array.from({ length: 8 }, (_, i) => i);
    // Three times almost everything fails twice on one commit, which confirms the failures.
    const runs = [1, 2, 3].flatMap((i): Run[] => [
      { failing: all, runId: `r${i}`, commit: `s${i}` },
      { failing: all, runId: `r${i}`, commit: `s${i}`, attempt: 2 },
      { failing: [] },
    ]);
    expect(found(runs)).toEqual([]);
    expect(found(runs, readSettings({ totalShare: 0.9 }))[0]?.tests).toHaveLength(8);
  });

  test('shards of one run count as one run', () => {
    const half = (odd: number) => LIST.filter((_, i) => i % 2 === odd);
    const runs = [1, 2, 3].flatMap((i): Run[] => [
      { failing: [0], runId: `r${i}`, shard: '1', commit: `s${i}`, list: half(0) },
      { failing: [0], runId: `r${i}`, shard: '2', commit: `s${i}`, list: half(1) },
      { failing: [] },
    ]);
    expect(found(runs)[0]).toMatchObject({ tests: [LIST[0], LIST[1]], runs: 3 });
  });
});

/** Design 7.4 as it reads: after each merge, start again from the strongest link. */
function byRestarting(
  starts: Map<string, Set<string>>,
  { clusterRuns, clusterSimilarity }: Settings,
): string[][] {
  const ids = [...starts.keys()].sort();
  const both = (a: string, b: string) =>
    [...(starts.get(a) as Set<string>)].filter((r) => starts.get(b)?.has(r)).length;
  const alike = (a: string, b: string) =>
    both(a, b) / ((starts.get(a)?.size ?? 0) + (starts.get(b)?.size ?? 0) - both(a, b));
  const links = ids
    .flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b] as const))
    .filter(([a, b]) => both(a, b) >= clusterRuns && alike(a, b) >= clusterSimilarity)
    .sort(
      ([a, b], [c, d]) => alike(c, d) - alike(a, b) || a.localeCompare(c) || b.localeCompare(d),
    );
  const linked = new Set(links.map(([a, b]) => `${a} ${b}`));
  let groups = ids.map((id) => [id]);
  for (let again = true; again; ) {
    again = false;
    for (const [a, b] of links) {
      const p = groups.find((g) => g.includes(a)) as string[];
      const q = groups.find((g) => g.includes(b)) as string[];
      if (p === q) continue;
      const pairs = p.flatMap((x) => q.map((y) => (x < y ? `${x} ${y}` : `${y} ${x}`)));
      if (2 * pairs.filter((pair) => linked.has(pair)).length <= pairs.length) continue;
      groups = [...groups.filter((g) => g !== p && g !== q), [...p, ...q]];
      again = true;
      break;
    }
  }
  return groups
    .filter((g) => g.length > 1)
    .map((g) => [...g].sort())
    .sort(([a], [b]) => (a as string).localeCompare(b as string));
}

test('the merging gives the clusters that starting again each time gives', async () => {
  // Loose thresholds give many links, and so many orders in which groups can grow.
  const settings = readSettings({ clusterRuns: 1, clusterSimilarity: 0.3 });
  const names = Array.from({ length: 14 }, (_, i) => `t${String(i).padStart(2, '0')}`);
  const run = fc.subarray([1, 2, 3, 4, 5, 6], { minLength: 1 });
  await fc.assert(
    fc.property(fc.array(run, { minLength: 8, maxLength: names.length }), (runs) => {
      const all = starts(Object.fromEntries(runs.map((list, i) => [names[i] as string, list])));
      expect(clusterStarts(all, settings).clusters.map((c) => c.tests)).toEqual(
        byRestarting(all, settings),
      );
    }),
    { numRuns: 3000, seed: 1 },
  );
}, 20_000);

// Each pair of tests costs at least 1 of the limit, so the pairs always fit in one Map (2^24).
test('the default limit cannot overflow the pair counts', () => {
  expect(DEFAULT_SETTINGS.clusterPairs).toBeLessThan(2 ** 24);
});

// 2,000 flaky tests in 2 groups cost 11,339,243 pair counts.
test('the default limit keeps the 2-group case of design 10.2 in full', () => {
  expect(DEFAULT_SETTINGS.clusterPairs).toBeGreaterThanOrEqual(11_339_243);
});

test('linking tests with the same start runs as one changes nothing', async () => {
  // A few run sets shared out among many tests, so that most tests have a twin.
  const settings = readSettings({ clusterRuns: 2, clusterSimilarity: 0.3 });
  const run = fc.subarray([1, 2, 3, 4, 5, 6], { minLength: 1 });
  const inputs = fc
    .array(run, { minLength: 1, maxLength: 5 })
    .chain((pool) => fc.array(fc.constantFrom(...pool), { minLength: 2, maxLength: 14 }));
  await fc.assert(
    fc.property(inputs, (runs) => {
      const all = starts(
        Object.fromEntries(runs.map((list, i) => [`t${String(i).padStart(2, '0')}`, list])),
      );
      const found = clusterStarts(all, settings);
      expect(found).toEqual(clusterStarts(all, settings, false));
      expect(found.clusters.map((c) => c.tests)).toEqual(byRestarting(all, settings));
    }),
    { numRuns: 3000, seed: 1 },
  );
});
