// Many tests failing together in one record (design 4.3), and groups that keep doing so (7.5).
import { isFailure, type RunRecord } from '../history/record.js';
import { compare } from '../ingest/normalize.js';
import type { Observed, Seen } from './observe.js';
import type { Settings } from './settings.js';

/** `recurring` is a failure that would be transient, of a group that keeps failing together. */
export type MassState = 'transient' | 'confirmed' | 'unsettled' | 'recurring';

export interface MassFailure {
  /** The position of the record in the window. */
  at: number;
  /** Tests that passed or failed in it. */
  ran: number;
  /** By test id, in id order: the tests whose first attempt failed. */
  states: Map<string, MassState>;
  /** Workflow runs in which the same group failed together, this one included. */
  togetherRuns: number;
}

export interface MassFailures {
  /** In record order. */
  list: MassFailure[];
  /** Whether this failure counts as neither evidence nor a result (design 4.1). */
  leftOut: (at: number, id: string) => boolean;
}

/** The same group when the sets of failed tests are this similar (design 7.5). */
const SAME_GROUP = 0.6;

const passed = (s: Seen) => s.attempts.some((a) => a.outcome === 'passed');
const firstFailed = (s: Seen) => s.attempts[0] !== undefined && isFailure(s.attempts[0]);

/** What a pass can clear: the same operating system, architecture and local changes. */
const platformKey = ({ platform, localChanges }: RunRecord): string =>
  JSON.stringify([platform.os, platform.arch, localChanges?.diffHash ?? null]);

export const isNearTotal = (mass: MassFailure, settings: Settings): boolean =>
  mass.states.size / mass.ran >= settings.totalShare;

/** Settles each mass failure of one test by all its results. */
function settle(
  seen: readonly Seen[],
  massAt: ReadonlySet<number>,
  observed: Observed,
): Map<number, 'transient' | 'confirmed' | 'unsettled'> {
  const record = (at: number) => observed.records[at] as RunRecord;
  const order = (at: number) => {
    const sha = record(at).commit?.sha;
    return sha === undefined ? at : (observed.firstOf.get(sha) as number);
  };
  const keyOf = (at: number) => {
    const sha = record(at).commit?.sha;
    return sha === undefined ? null : `${platformKey(record(at))} ${sha}`;
  };
  // By environment and commit: the last pass, and how many records have failed since it.
  const lastPass = new Map<string, number>();
  const failing = new Map<string, number>();
  for (const one of seen) {
    const key = keyOf(one.at);
    if (key === null) continue;
    // A pass clears the earlier failures, so they confirm nothing after it. That includes a
    // failure that passed on a retry in its own record.
    if (passed(one)) {
      lastPass.set(key, one.at);
      failing.delete(key);
    } else if (one.attempts.some(isFailure)) {
      failing.set(key, (failing.get(key) ?? 0) + 1);
    }
  }

  const states = new Map<number, 'transient' | 'confirmed' | 'unsettled'>();
  seen.forEach((one, i) => {
    if (!massAt.has(one.at) || !firstFailed(one)) return;
    const key = keyOf(one.at);
    if (passed(one) || (key !== null && (lastPass.get(key) ?? -1) > one.at)) {
      states.set(one.at, 'transient');
      return;
    }
    // Another record of the same commit failed too, or a later commit did before any pass.
    let confirmed = key !== null && (failing.get(key) ?? 0) > 1;
    for (let j = i + 1; !confirmed && j < seen.length; j++) {
      const next = seen[j] as Seen;
      if (platformKey(record(next.at)) !== platformKey(record(one.at))) continue;
      if (order(next.at) < order(one.at)) continue; // a re-run of an older commit
      if (passed(next)) break;
      confirmed = next.attempts.some(isFailure);
    }
    states.set(one.at, confirmed ? 'confirmed' : 'unsettled');
  });
  return states;
}

export function massFailures(observed: Observed, settings: Settings): MassFailures {
  const none: MassFailures = { list: [], leftOut: () => false };
  // Colliding records add to nothing (design 2.6).
  if (observed.collisions.length > 0) return none;

  const ran = observed.records.map(() => 0);
  const failed = observed.records.map((): string[] => []);
  for (const [id, seen] of observed.tests) {
    if (observed.ambiguous.has(id)) continue;
    for (const one of seen) {
      ran[one.at] = (ran[one.at] as number) + 1;
      if (firstFailed(one)) (failed[one.at] as string[]).push(id);
    }
  }
  const list = observed.records.flatMap((record, at): MassFailure[] => {
    const ids = failed[at] as string[];
    const total = ran[at] as number;
    // Inside one `rerun` call the runs are planned repeats on one machine.
    // A record of `analyze` is its own run, and its run id is its record id (design 2.4).
    const planned = record.source === 'local' && record.key.runId !== record.recordId;
    const mass =
      !planned &&
      ids.length >= settings.massMinFailures &&
      ids.length / total >= settings.massShare;
    if (!mass) return [];
    const states = new Map(ids.sort(compare).map((id): [string, MassState] => [id, 'unsettled']));
    return [{ at, ran: total, states, togetherRuns: 1 }];
  });
  if (list.length === 0) return none;

  const massesOf = new Map<string, number[]>();
  list.forEach((mass, m) => {
    for (const id of mass.states.keys()) {
      const found = massesOf.get(id);
      if (found) found.push(m);
      else massesOf.set(id, [m]);
    }
  });
  for (const [id, masses] of massesOf) {
    const at = new Set(masses.map((m) => (list[m] as MassFailure).at));
    const states = settle(observed.tests.get(id) as Seen[], at, observed);
    for (const m of masses) {
      const mass = list[m] as MassFailure;
      mass.states.set(id, states.get(mass.at) as MassState);
    }
  }

  const runOf = (m: number) =>
    (observed.records[(list[m] as MassFailure).at] as RunRecord).key.runId;
  const known = new Map<number, boolean>();
  const similar = (a: number, b: number): boolean => {
    const key = a * list.length + b;
    let same = known.get(key);
    if (same === undefined) {
      const [few, many] = [list[a], list[b]]
        .map((m) => (m as MassFailure).states)
        .sort((x, y) => x.size - y.size) as [Map<string, MassState>, Map<string, MassState>];
      let both = 0;
      for (const id of few.keys()) if (many.has(id)) both++;
      same = both / (few.size + many.size - both) >= SAME_GROUP;
      known.set(key, same);
    }
    return same;
  };
  // ponytail: every pair of mass failures is compared. Index them by test if a history ever holds
  // hundreds of them.
  list.forEach((mass, a) => {
    const runs = new Set(list.flatMap((_, b) => (a === b || similar(a, b) ? [runOf(b)] : [])));
    mass.togetherRuns = runs.size;
  });

  // Near-total failures, such as a lost runner, never form a recurring group.
  const nearTotal = list.map((mass) => isNearTotal(mass, settings));
  /** Whether these mass failures hold enough that are all the same group, each of another run. */
  const recurs = (from: readonly number[], chosen: number[] = []): boolean =>
    chosen.length >= settings.recurringRuns ||
    from.some(
      (m, i) =>
        !nearTotal[m] &&
        chosen.every((c) => runOf(c) !== runOf(m) && similar(c, m)) &&
        recurs(from.slice(i + 1), [...chosen, m]),
    );
  // Many tests of one outage share their mass failures, so the answer is kept for each set.
  const inGroup = new Map<string, number[]>();
  for (const [id, masses] of massesOf) {
    if (masses.every((m) => (list[m] as MassFailure).states.get(id) !== 'transient')) continue;
    const key = masses.join();
    // Another outage of the same test is not part of a group that keeps failing.
    const recurring =
      inGroup.get(key) ??
      // With fewer different runs than a group needs, there is nothing to search.
      (new Set(masses.map(runOf)).size < settings.recurringRuns
        ? []
        : masses.filter((m) => !nearTotal[m] && recurs(masses, [m])));
    inGroup.set(key, recurring);
    for (const m of recurring) {
      const mass = list[m] as MassFailure;
      if (mass.states.get(id) === 'transient') mass.states.set(id, 'recurring');
    }
  }

  const byPosition = new Map(list.map((m) => [m.at, m.states]));
  return {
    list,
    leftOut: (at, id) => {
      const state = byPosition.get(at)?.get(id);
      return state === 'transient' || state === 'unsettled';
    },
  };
}
