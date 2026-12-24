// The answer to "is this my change?" for each failure of the current run (design 4.7).
import type { History } from '../history/format.js';
import { type Alias, mergeHistories, recordOnly } from '../history/merge.js';
import { isFailure, type NewRecord, type RunRecord } from '../history/record.js';
import { compare } from '../ingest/normalize.js';
import { type StoredFingerprint, sameFailure } from './fingerprint.js';
import { type MassFailure, massFailures } from './mass.js';
import { type Observed, observe } from './observe.js';
import type { Settings } from './settings.js';
import { statuses, statusOf, type TestStatus } from './status.js';

export type VerdictCode =
  | 'transient-mass-failure'
  | 'flaky-on-this-commit'
  | 'already-failing'
  | 'unsettled-mass-failure'
  | 'flaky-history'
  | 'new';

export interface Verdict {
  id: string;
  verdict: VerdictCode;
  text: string;
  /** Counts from history. They never say what the cause is. */
  facts: string[];
}

/** A failure that gets no verdict (design 4.7). */
export interface Unjudged {
  id: string;
  reason: 'ambiguous' | 'colliding';
  /** The results of this run that share the id (design 1.5). */
  results: number;
}

export interface VerdictOptions {
  settings: Settings;
  aliases?: readonly Alias[];
  /** The name of the default branch. */
  branch?: string;
  pullRequest?: boolean;
}

const runs = (n: number): string => `${n} ${n === 1 ? 'run' : 'runs'}`;

/** `seen`: the latest failure on the branch is the same one. The verdict stays, not the words. */
function textOf(
  verdict: VerdictCode,
  { branch, pullRequest, seen }: { branch: string; pullRequest: boolean; seen: boolean },
): string {
  switch (verdict) {
    case 'transient-mass-failure':
      return 'failed together, passed on re-run: an outage or an intermittent fault; this change is not ruled out';
    case 'flaky-on-this-commit':
      return 'flaky on this commit';
    case 'already-failing':
      return `already failing on ${branch}`;
    case 'unsettled-mass-failure':
      return 'unsettled mass failure: a real break or an outage; re-run to tell';
    case 'flaky-history':
      return 'failing here, has a flaky history';
    case 'new':
      if (seen) return `failed on ${branch} before with the same failure`;
      return pullRequest ? 'new failure on this PR' : 'new failure';
  }
}

export interface Judged {
  verdicts: Verdict[];
  unjudged: Unjudged[];
  /** Of the history and the current run together, and what they were worked out from. */
  massFailures: MassFailure[];
  observed: Observed;
}

/** `history` is the trusted history. `current` holds the records of this workflow run. */
export function verdicts(
  history: History,
  current: readonly NewRecord[],
  options: VerdictOptions,
): Judged {
  const { settings, aliases = [], branch = 'the default branch', pullRequest = false } = options;
  const runIds = new Set(current.map(({ record }) => record.key.runId));
  const own = (record: RunRecord) => runIds.has(record.key.runId);
  // A run that the history has already passed by (design 8.5) is still judged, so no cutoff.
  const all = mergeHistories([
    { ...history, cutoff: null },
    ...current.map((r) => recordOnly(r, history.generation)),
  ]);
  const observed = observe(all, aliases);
  const mass = massFailures(observed, settings);
  // The run being judged is not part of what it is judged against.
  const before = statuses(
    { ...history, records: history.records.filter((r) => !own(r)) },
    { settings, aliases },
  );
  const past = new Map(before.tests.map((t) => [t.id, t]));
  const together = new Map<number, MassFailure>(mass.list.map((m) => [m.at, m]));

  const result: Judged = { verdicts: [], unjudged: [], massFailures: mass.list, observed };
  // An ambiguous row is in nobody's results, so its failures are counted from the records.
  const rows = new Map<string, { results: number; failed: boolean }>();
  for (const { record, list } of current) {
    if (record.tests.kind === 'none') continue;
    for (const row of record.tests.rows) {
      if (row.kind !== 'ambiguous') continue;
      const id = observed.current(list[row.test] as string);
      const before = rows.get(id) ?? { results: 0, failed: false };
      rows.set(id, {
        results: before.results + row.outcomes.length,
        failed: before.failed || row.outcomes.some(isFailure),
      });
    }
  }

  for (const [id, seen] of [...observed.tests].sort(([a], [b]) => compare(a, b))) {
    const mine = seen.filter((s) => own(observed.records[s.at] as RunRecord));
    const failed = mine.filter((s) => s.attempts.some(isFailure));
    if (failed.length === 0 && !rows.get(id)?.failed) continue;
    const results = mine.length + (rows.get(id)?.results ?? 0);
    if (observed.ambiguous.has(id)) {
      result.unjudged.push({ id, reason: 'ambiguous', results });
      continue;
    }
    if (observed.collisions.length > 0) {
      result.unjudged.push({ id, reason: 'colliding', results });
      continue;
    }

    const state = (at: number) => together.get(at)?.states.get(id);
    // Failures that an outage explains are not compared.
    const open = failed.filter((s) => state(s.at) !== 'transient');
    const failures: StoredFingerprint[] = open.flatMap((s) => {
      const rules = (observed.records[s.at] as RunRecord).fingerprintRules;
      return s.attempts.filter(isFailure).map((a) => ({ fingerprint: a.fingerprint, rules }));
    });
    const known: TestStatus | undefined = past.get(id);
    const allMatch = (candidates: readonly StoredFingerprint[]): boolean =>
      failures.length > 0 && failures.every((f) => candidates.some((c) => sameFailure(f, c)));
    const lastMatches = allMatch(known?.lastFailure ? [known.lastFailure] : []);
    const flakyMatches = allMatch(known?.evidence?.fingerprints ?? []);
    /** Why these can't be told apart from the current failures, or null if they can (7.2). */
    const unknown = (candidates: readonly StoredFingerprint[]): string | null => {
      const textless = (f: StoredFingerprint) => f.fingerprint === null;
      if (failures.some(textless) || candidates.every(textless)) return 'a failure has no text';
      return failures.every((f) => candidates.some((c) => c.rules === f.rules))
        ? null
        : 'the fingerprints were made by different rules';
    };
    const flakyHere = () =>
      statusOf(id, mine, observed, settings, [], (at) => mass.leftOut(at, id)).evidence !== null;

    const verdict = ((): VerdictCode => {
      if (open.length === 0) return 'transient-mass-failure';
      if (flakyHere()) return 'flaky-on-this-commit';
      if (known?.status === 'broken' && lastMatches) return 'already-failing';
      if (open.some((s) => state(s.at) === 'unsettled')) return 'unsettled-mass-failure';
      return flakyMatches ? 'flaky-history' : 'new';
    })();

    const facts: string[] = [];
    if (verdict === 'transient-mass-failure') {
      const most = Math.max(...failed.map((s) => together.get(s.at)?.togetherRuns ?? 1));
      facts.push(`these tests failed together in ${runs(most)}`);
    }
    if (known && verdict === 'new') {
      if (known.status === 'broken' && !lastMatches) {
        const why = unknown(known.lastFailure ? [known.lastFailure] : []);
        facts.push(
          why === null
            ? `already failing on ${branch} with a different failure`
            : `already failing on ${branch}; unknown whether with the same failure: ${why}`,
        );
      } else if (known.evidence && !flakyMatches) {
        const why = unknown(known.evidence.fingerprints);
        facts.push(
          why === null
            ? 'flaky before, but with a different failure'
            : `flaky before; unknown whether with the same failure: ${why}`,
        );
      } else if (known.status === 'suspect') {
        facts.push(`suspect on ${branch}: ${known.streaks} separate failure streaks`);
      }
    }
    if (known && known.failures > 0) {
      const same = lastMatches || flakyMatches ? ', same failure fingerprint' : '';
      const total = known.passes + known.failures;
      facts.push(`failed ${known.failures} of ${runs(total)} on ${branch}${same}`);
    }
    result.verdicts.push({
      id,
      verdict,
      text: textOf(verdict, { branch, pullRequest, seen: lastMatches }),
      facts,
    });
  }
  return result;
}
