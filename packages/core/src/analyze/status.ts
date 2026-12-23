// The status of each test in one history (design 4.2, 4.4 and 4.5).
import type { History, OldEvidence } from '../history/format.js';
import type { Alias } from '../history/merge.js';
import { isFailure, type RunRecord, type StoredAttempt } from '../history/record.js';
import { compare } from '../ingest/normalize.js';
import { compareRecords } from './compare.js';
import { runsNeeded } from './confidence.js';
import type { StoredFingerprint } from './fingerprint.js';
import { type MassFailure, type MassFailures, massFailures } from './mass.js';
import { type Observed, observe, type Seen } from './observe.js';
import type { Settings } from './settings.js';

export type Status = 'broken' | 'stable' | 'flaky' | 'suspect' | 'insufficient data';

/** Unexpired definitive evidence. */
export interface Evidence {
  commit: string | null;
  date: string;
  /** Of the failures that are part of it. */
  fingerprints: StoredFingerprint[];
  /** Passes in a row since then. */
  passesSince: number;
  /**
   * False when a drift value is missing on one side of the earliest comparable pair that gave
   * the latest evidence (design 2.5). Null for evidence from the old counts, which don't hold it.
   */
  driftChecked: boolean | null;
}

export interface TestStatus {
  id: string;
  status: Status;
  /** Records of the window in which the test ran. */
  results: number;
  /** Those with a failure, whether or not they count towards a status. */
  failedResults: number;
  /** The sample: first attempts of first run attempts (design 4.1). */
  passes: number;
  failures: number;
  /** Separate series of failures in the sample. */
  streaks: number;
  /** The most failures in a row. A rate is not shown from 3 (design 5.3). */
  longestStreak: number;
  /**
   * A pass and a failure on the same code, but not the same runner image or environment, and no
   * pair that can be compared.
   */
  changedWithDrift: boolean;
  passesInARow: number;
  failuresInARow: number;
  /** Further passes in a row until the test could be called stable. */
  runsNeeded: number;
  evidence: Evidence | null;
  /** The latest failure in the sample. */
  lastFailure: StoredFingerprint | null;
}

export interface Statuses {
  /** Sorted by id. */
  tests: TestStatus[];
  ambiguous: string[];
  collisions: string[];
  massFailures: MassFailure[];
  /** What the statuses were worked out from. */
  observed: Observed;
  leftOut: MassFailures['leftOut'];
}

const passed = (a: StoredAttempt) => a.outcome === 'passed';

/** The result that one record adds to the sample, if any. */
export function sampleOf(record: RunRecord, attempts: readonly StoredAttempt[]) {
  // Every iteration of `flakeverdict rerun` is a planned repeat, so every one counts.
  if (record.source !== 'local' && record.key.runAttempt !== 1) return null;
  if (!attempts.some(isFailure)) return 'passed';
  // A failure and two passes: repeated on purpose, which only gotestsum does (design 3.5).
  return attempts.filter(passed).length >= 2 ? null : 'failed';
}

/** Results can be compared only within one commit, or one `rerun` call. */
const groupOf = (record: RunRecord): string | null => {
  if (record.source === 'local') return `rerun ${record.key.runId}`;
  return record.commit?.sha ?? null;
};

/** Where a test has not passed since it started to fail (design 4.4, rule 1). */
function brokenSince(
  seen: readonly Seen[],
  failedAt: readonly number[],
  observed: Observed,
): boolean {
  const [start] = failedAt;
  if (start === undefined) return false;
  const shaAt = (at: number) => observed.records[at]?.commit?.sha;
  const own = new Set(failedAt.map(shaAt));
  const order = (sha: string) => observed.firstOf.get(sha) as number;
  const startSha = shaAt(start);
  const startOrder = startSha === undefined ? start : order(startSha);
  return !seen.some(({ at, attempts }) => {
    const sha = shaAt(at);
    if (at < start || sha === undefined || !attempts.some(passed)) return false;
    return own.has(sha) || order(sha) > startOrder;
  });
}

/** The status that these results of one test give. */
export function statusOf(
  id: string,
  seen: readonly Seen[],
  observed: Observed,
  settings: Settings,
  old: readonly OldEvidence[],
  leftOut: (at: number) => boolean,
): TestStatus {
  const enough = runsNeeded(settings.failureRate, settings.confidence);
  const counted = observed.collisions.length === 0;
  const failuresOf = (one: Seen): StoredFingerprint[] => {
    const rules = (observed.records[one.at] as RunRecord).fingerprintRules;
    return one.attempts.filter(isFailure).map((a) => ({ fingerprint: a.fingerprint, rules }));
  };
  const distinct = (all: StoredFingerprint[]) => [
    ...new Map(all.map((f) => [`${f.rules} ${f.fingerprint}`, f])).values(),
  ];
  const [kept] = [...old].sort(
    (a, b) =>
      Date.parse(b.date) - Date.parse(a.date) ||
      a.passes - b.passes ||
      compare(a.commit ?? '', b.commit ?? '') ||
      compare(a.fingerprint ?? '', b.fingerprint ?? ''),
  );
  let evidence: Evidence | null =
    counted && kept
      ? {
          commit: kept.commit,
          date: kept.date,
          fingerprints: [{ fingerprint: kept.fingerprint, rules: kept.rules }],
          passesSince: kept.passes,
          driftChecked: null,
        }
      : null;
  // Evidence from the old counts: only results after it can add to it or end it.
  let carried = evidence ? Date.parse(evidence.date) : null;
  let passes = 0;
  let failures = 0;
  let streaks = 0;
  let longestStreak = 0;
  let changedWithDrift = false;
  // Without one, every pair was looked at, so the flag above does not depend on the order.
  let comparable = false;
  let passesInARow = 0;
  let failuresInARow = 0;
  const failedAt: number[] = [];
  let lastFailure: StoredFingerprint | null = null;
  const groups = new Map<string, { passes: number[]; fails: Seen[] }>();
  // Most tests never fail, and they can't have evidence.
  const everFailed = seen.some((s) => s.attempts.some(isFailure));

  for (const one of counted ? seen : []) {
    const record = observed.records[one.at] as RunRecord;
    // An outage, or a failure that no later result has decided, adds nothing. Its passes stay.
    const out = leftOut(one.at);
    const result = out ? null : sampleOf(record, one.attempts);
    const after = carried === null || Date.parse(record.startedAt) > carried;
    if (result === 'passed') {
      passes++;
      passesInARow++;
      failuresInARow = 0;
      if (evidence && after && ++evidence.passesSince >= enough) {
        evidence = null;
        carried = null;
      }
    } else if (result === 'failed') {
      failures++;
      if (failuresInARow === 0) streaks++;
      failuresInARow++;
      longestStreak = Math.max(longestStreak, failuresInARow);
      passesInARow = 0;
      failedAt.push(one.at);
      lastFailure = failuresOf(one)[0] ?? null;
    }

    if (!everFailed) continue;
    const mine = out ? [] : failuresOf(one);
    const hasPass = one.attempts.some(passed);
    if (mine.length > 0 && evidence && after) evidence.passesSince = 0;

    // A pass and a failure that may be compared: in this record, or with an earlier one.
    const found: StoredFingerprint[] = [];
    let paired = !one.skippedToo && mine.length > 0 && hasPass;
    // A retry inside one record ran on one machine.
    let driftChecked = paired;
    const group = one.skippedToo ? null : groupOf(record);
    if (group !== null) {
      const before = groups.get(group) ?? { passes: [], fails: [] };
      groups.set(group, before);
      const definitive = (at: number) => {
        const compared = compareRecords(observed.records[at] as RunRecord, record);
        if (compared.use === 'statistics' && compared.fact) changedWithDrift = true;
        if (compared.use === 'definitive' && compared.driftChecked) driftChecked = true;
        return compared.use === 'definitive';
      };
      if (mine.length > 0 && before.passes.some(definitive)) paired = true;
      if (hasPass) {
        // A failure makes evidence once: a further pass on its commit says nothing new, and
        // must not keep the evidence from expiring.
        before.fails = before.fails.filter((earlier) => {
          if (!definitive(earlier.at)) return true;
          found.push(...failuresOf(earlier));
          return false;
        });
        before.passes.push(one.at);
      }
      if (mine.length > 0 && !paired) before.fails.push(one);
    }
    if (paired) found.push(...mine);
    comparable ||= found.length > 0;
    if (found.length > 0 && evidence && !after) {
      // Older than what the old counts hold: the later evidence stays.
      evidence.fingerprints = distinct([...found, ...evidence.fingerprints]);
    } else if (found.length > 0) {
      carried = null;
      evidence = {
        commit: record.commit?.sha ?? null,
        date: record.startedAt,
        fingerprints: distinct([...(evidence?.fingerprints ?? []), ...found]),
        passesSince: 0,
        driftChecked,
      };
    }
  }

  const last = failedAt.slice(-settings.brokenAfter);
  const status = ((): Status => {
    if (failuresInARow >= settings.brokenAfter && brokenSince(seen, last, observed)) {
      return 'broken';
    }
    if (passesInARow >= enough && !evidence) return 'stable';
    if (evidence) return 'flaky';
    return streaks >= settings.suspectStreaks ? 'suspect' : 'insufficient data';
  })();
  return {
    id,
    status,
    results: seen.length,
    failedResults: seen.filter((s) => s.attempts.some(isFailure)).length,
    passes,
    failures,
    streaks,
    longestStreak,
    changedWithDrift: changedWithDrift && !comparable && evidence === null,
    passesInARow,
    failuresInARow,
    runsNeeded: Math.max(0, enough - passesInARow),
    evidence,
    lastFailure,
  };
}

export function statuses(
  history: History,
  options: {
    settings: Settings;
    aliases?: readonly Alias[];
    /** Ids that are ambiguous outside this history, such as in the current run (design 1.5). */
    ambiguous?: ReadonlySet<string> | undefined;
    /** Warnings about records that collide with each other there (design 2.6). */
    collisions?: readonly string[] | undefined;
  },
): Statuses {
  const observed = observe(history, options.aliases);
  for (const id of options.ambiguous ?? []) observed.ambiguous.add(id);
  observed.collisions = [...new Set([...observed.collisions, ...(options.collisions ?? [])])];
  const mass = massFailures(observed, options.settings);
  // Old counts keep the ids they were written with (design 1.7).
  const old = new Map<string, OldEvidence[]>();
  for (const [stored, { evidence }] of history.old) {
    if (!evidence) continue;
    const id = observed.current(stored);
    old.set(id, [...(old.get(id) ?? []), evidence]);
  }
  const tests = [...observed.tests]
    .filter(([id]) => !observed.ambiguous.has(id))
    .sort(([a], [b]) => compare(a, b))
    .map(([id, seen]) =>
      statusOf(id, seen, observed, options.settings, old.get(id) ?? [], (at) =>
        mass.leftOut(at, id),
      ),
    );
  return {
    tests,
    ambiguous: [...observed.ambiguous].sort(compare),
    collisions: observed.collisions,
    massFailures: mass.list,
    observed,
    leftOut: mass.leftOut,
  };
}
