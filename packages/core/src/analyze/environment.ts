// A test that always fails in one environment and passes in the others (design 4.6).
import type { History } from '../history/format.js';
import type { Alias } from '../history/merge.js';
import { isFailure, type RunRecord, type StoredAttempt } from '../history/record.js';
import { compare } from '../ingest/normalize.js';
import { massFailures } from './mass.js';
import { observe } from './observe.js';
import type { Settings } from './settings.js';

export interface EnvironmentMessage {
  /** The one it fails in, as the job key names it. */
  environment: string;
  text: string;
}

/** What one record says: the test failed every time, passed every time, or neither. */
type Result = 'failed' | 'passed' | 'mixed';

const resultOf = (attempts: readonly StoredAttempt[]): Result => {
  if (attempts.every(isFailure)) return 'failed';
  return attempts.every((a) => a.outcome === 'passed') ? 'passed' : 'mixed';
};

const jobOf = ({ jobKey }: History): string => JSON.stringify([jobKey.workflow, jobKey.job]);

/**
 * One history for each environment. Only those of the first one's workflow and job are compared.
 * The check adds a message and never sets a status.
 */
export function environmentDependent(
  histories: readonly History[],
  options: { settings: Settings; aliases?: readonly Alias[] },
): Map<string, EnvironmentMessage> {
  const found = new Map<string, EnvironmentMessage>();
  const [own] = histories;
  if (!own) return found;
  const started = new Map<string, number>(); // by commit: the first record of it anywhere
  // By test id, then environment, then commit.
  const tests = new Map<string, Map<string, Map<string, Result[]>>>();

  const compared = histories.filter((h) => jobOf(h) === jobOf(own));
  // One environment has nothing to be compared with.
  if (compared.length < 2) return found;
  for (const history of compared) {
    const observed = observe(history, options.aliases);
    if (observed.collisions.length > 0) continue;
    const mass = massFailures(observed, options.settings);
    const { environment } = history.jobKey;
    for (const [id, seen] of observed.tests) {
      if (observed.ambiguous.has(id)) continue;
      for (const one of seen) {
        const record = observed.records[one.at] as RunRecord;
        const sha = record.commit?.sha;
        if (sha === undefined || record.source === 'local' || mass.leftOut(one.at, id)) continue;
        const at = Date.parse(record.startedAt);
        started.set(sha, Math.min(at, started.get(sha) ?? at));
        const environments = tests.get(id) ?? new Map<string, Map<string, Result[]>>();
        tests.set(id, environments);
        const commits = environments.get(environment) ?? new Map<string, Result[]>();
        environments.set(environment, commits);
        const results = commits.get(sha);
        if (results) results.push(resultOf(one.attempts));
        else commits.set(sha, [resultOf(one.attempts)]);
      }
    }
  }

  const count = options.settings.environmentCommits;
  for (const [id, environments] of tests) {
    for (const [environment, commits] of [...environments].sort(([a], [b]) => compare(a, b))) {
      const others = [...environments].filter(([name]) => name !== environment);
      const shared = [...commits.keys()]
        .filter((sha) => others.some(([, theirs]) => theirs.has(sha)))
        .sort((a, b) => (started.get(a) as number) - (started.get(b) as number) || compare(a, b))
        .slice(-count);
      if (shared.length < count) continue;
      const mine = shared.flatMap((sha) => commits.get(sha) as Result[]);
      const elsewhere = others.flatMap(([, theirs]) =>
        shared.flatMap((sha) => theirs.get(sha) ?? []),
      );
      if (mine.some((r) => r !== 'failed') || elsewhere.some((r) => r !== 'passed')) continue;
      found.set(id, {
        environment,
        text: `fails on ${environment}: ${mine.length} of ${mine.length}; passes elsewhere: 0 of ${elsewhere.length} failed`,
      });
      break;
    }
  }
  return found;
}
