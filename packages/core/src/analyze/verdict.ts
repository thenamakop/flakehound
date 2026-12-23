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
}

export interface VerdictOptions {
  settings: Settings;
  aliases?: readonly Alias[];
  /** The name of the default branch. */
  branch?: string;
  pullRequest?: boolean;
}

const runs = (n: number): string => `${n} ${n === 1 ? 'run' : 'runs'}`;

function textOf(verdict: VerdictCode, branch: string, pullRequest: boolean): string {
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
  const all = mergeHistories([history, ...current.map((r) => recordOnly(r, history.generation))]);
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
  for (const [id, seen] of [...observed.tests].sort(([a], [b]) => compare(a, b))) {
    const mine = seen.filter((s) => own(observed.records[s.at] as RunRecord));
    const failed = mine.filter((s) => s.attempts.some(isFailure));
    if (observed.ambiguous.has(id)) {
      result.unjudged.push({ id, reason: 'ambiguous' });
      continue;
    }
    if (failed.length === 0) continue;
    if (observed.collisions.length > 0) {
      result.unjudged.push({ id, reason: 'colliding' });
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
        facts.push(`already failing on ${branch} with a different failure`);
      } else if (known.evidence && !flakyMatches) {
        facts.push('flaky before, but with a different failure');
      } else if (known.status === 'suspect') {
        facts.push(`suspect on ${branch}: ${known.streaks} separate failure streaks`);
      }
    }
    if (known && known.failures > 0) {
      const same = lastMatches || flakyMatches ? ', same failure fingerprint' : '';
      const total = known.passes + known.failures;
      facts.push(`failed ${known.failures} of ${runs(total)} on ${branch}${same}`);
    }
    result.verdicts.push({ id, verdict, text: textOf(verdict, branch, pullRequest), facts });
  }
  return result;
}
