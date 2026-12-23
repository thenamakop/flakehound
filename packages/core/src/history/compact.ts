// Records past the raw window become old counts (design 8.5), and a file stays under its limit (8.6).
import { massFailures } from '../analyze/mass.js';
import { observe } from '../analyze/observe.js';
import type { Settings } from '../analyze/settings.js';
import { type Evidence, statusOf } from '../analyze/status.js';
import {
  comparePositions,
  type History,
  inRecordOrder,
  type OldCounts,
  type OldEvidence,
  positionOf,
  writeHistory,
} from './format.js';
import type { Alias } from './merge.js';
import { isFailure, type RunRecord } from './record.js';

export interface Compacted {
  history: History;
  /** The file to store, or null when it is too large even at its smallest: history is off. */
  content: string | null;
  bytes: number;
  /** Runs in the raw window. */
  runs: number;
  messages: string[];
}

const megabytes = (bytes: number): string => `${Number((bytes / 1_000_000).toFixed(1))}`;
const runsOf = (records: readonly RunRecord[]) => new Set(records.map((r) => r.key.runId));

/** Where the raw window of the newest `count` runs starts. Attempts and shards of a run are one. */
function windowStart(records: readonly RunRecord[], count: number): number {
  const seen = new Set<string>();
  for (let i = records.length - 1; i >= 0; i--) {
    const { runId } = (records[i] as RunRecord).key;
    if (seen.has(runId)) continue;
    if (seen.size === count) return i + 1;
    seen.add(runId);
  }
  return 0;
}

const toOld = (evidence: Evidence | null): OldEvidence | null => {
  const latest = evidence?.fingerprints.at(-1);
  if (!evidence || !latest) return null;
  const { commit, date, passesSince } = evidence;
  return { commit, date, ...latest, passes: passesSince };
};

export function compactHistory(
  history: History,
  options: { settings: Settings; aliases?: readonly Alias[] },
): Compacted {
  const { settings, aliases = [] } = options;
  const { cutoff } = history;
  // A run that finishes after the window has passed it by is not counted.
  const records = inRecordOrder(history.records).filter(
    (r) => !cutoff || comparePositions(positionOf(r), cutoff) > 0,
  );
  // Everything is settled over all records before any of them is moved.
  const observed = observe({ ...history, records }, aliases);
  const mass = massFailures(observed, settings);
  const evidenceOf = new Map<string, OldEvidence[]>();
  for (const [stored, { evidence }] of history.old) {
    if (!evidence) continue;
    const id = observed.current(stored);
    evidenceOf.set(id, [...(evidenceOf.get(id) ?? []), evidence]);
  }

  // Old counts stay under the id that was stored (design 1.7). One record of a renamed test says
  // which of its ids it has.
  const members = new Map<string, string[]>(); // by the id a renamed test has today
  if (aliases.length > 0) {
    for (const stored of new Set([...history.lists.values(), [...history.old.keys()]].flat())) {
      const id = observed.current(stored);
      if (stored !== id) members.set(id, [...(members.get(id) ?? [id]), stored]);
    }
  }
  const onList = new Map<string, ReadonlySet<string>>();
  const listOf = (record: RunRecord) =>
    record.tests.kind === 'none' ? [] : (history.lists.get(record.tests.testList) as string[]);
  const storedAs = (at: number, id: string): string => {
    const names = members.get(id);
    const record = records[at] as RunRecord;
    if (!names || record.tests.kind === 'none') return id;
    const name = record.tests.testList;
    const listed = onList.get(name) ?? new Set(listOf(record));
    onList.set(name, listed);
    return names.find((stored) => listed.has(stored)) ?? id;
  };
  const completedAt = new Map(records.map((r, at) => [r.startedAt, at]));

  /** The history with a raw window of the newest `window` runs. */
  function moved(window: number): History {
    const start = windowStart(records, window);
    const leaving = records.slice(0, start);
    const staying = records.slice(start);
    const last = leaving.at(-1);
    const old = new Map(history.old);

    const listed = new Map<string, string>(); // each stored id on a leaving list, and its first day
    for (const record of leaving) {
      for (const stored of listOf(record)) {
        if (!listed.has(stored)) listed.set(stored, record.startedAt.slice(0, 10));
      }
    }
    for (const id of new Set([...listed.keys()].map(observed.current))) {
      const names = members.get(id) ?? [id];
      const zero = (stored: string, day: string): OldCounts =>
        old.get(stored) ?? { passed: 0, failed: 0, firstSeen: day, evidence: null };
      // Ambiguous ids and colliding records add to nothing, and take nothing away.
      if (observed.ambiguous.has(id) || observed.collisions.length > 0) {
        for (const stored of names) {
          const day = listed.get(stored);
          if (day !== undefined) old.set(stored, zero(stored, day));
        }
        continue;
      }
      const seen = observed.tests.get(id) ?? [];
      const known = evidenceOf.get(id) ?? [];
      const leftOut = (at: number) => mass.leftOut(at, id);
      const of = (part: typeof seen) => statusOf(id, part, observed, settings, known, leftOut);
      const part = seen.filter((s) => s.at < start);
      const counted = of(part);
      // A pair with one result on each side would be lost, so it is stored as it is now.
      const failedOnce = known.length > 0 || seen.some((s) => s.attempts.some(isFailure));
      const whole = failedOnce ? of(seen).evidence : null;
      const later = whole && last && Date.parse(whole.date) >= Date.parse(last.startedAt);
      const evidence = toOld(later ? { ...whole, passesSince: 0 } : counted.evidence);
      // The evidence goes under the name of the record that completed it, or stays where it was.
      let holder: string | undefined;
      if (evidence) {
        const at = completedAt.get(evidence.date);
        holder =
          at === undefined
            ? names.find((stored) => history.old.get(stored)?.evidence?.date === evidence.date)
            : storedAs(at, id);
      }
      for (const stored of names) {
        const day = listed.get(stored) ?? (stored === holder ? evidence?.date.slice(0, 10) : null);
        const before = old.get(stored);
        if (!before && (day === undefined || day === null)) continue;
        const own =
          names.length === 1 ? counted : of(part.filter((s) => storedAs(s.at, id) === stored));
        const counts = zero(stored, day ?? '');
        old.set(stored, {
          passed: counts.passed + own.passes,
          failed: counts.failed + own.failures,
          firstSeen: counts.firstSeen,
          evidence: stored === (holder ?? id) ? evidence : null,
        });
      }
    }

    const current = new Set(staying.flatMap(listOf).map(observed.current));
    // A test on no list in the raw window goes, and so do its old counts. A window in which no
    // run listed any test says nothing about which ones are gone.
    for (const stored of current.size > 0 ? old.keys() : []) {
      if (!current.has(observed.current(stored))) old.delete(stored);
    }
    const kept = runsOf(staying);
    const gone = [...runsOf(leaving)].filter((run) => !kept.has(run));
    return {
      ...history,
      kind: 'full',
      cutoff: last ? positionOf(last) : cutoff,
      oldRuns: history.oldRuns + gone.length,
      old,
      lists: new Map(
        staying.flatMap((r) =>
          r.tests.kind === 'none' ? [] : [[r.tests.testList, listOf(r)] as const],
        ),
      ),
      records: staying,
    };
  }

  const measure = (compacted: History) => {
    const content = writeHistory(compacted);
    return { history: compacted, content, bytes: Buffer.byteLength(content) };
  };
  const most = Math.min(settings.windowRuns, runsOf(records).size);
  const limit = settings.historyMaxBytes;
  let best = measure(moved(most));
  if (best.bytes > limit) {
    // The most runs that fit, and never fewer than the minimum.
    const least = Math.min(settings.historyMinRuns, most);
    let low = least;
    let high = most - 1;
    let fits: typeof best | null = null;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const tried = measure(moved(middle));
      if (tried.bytes <= limit) {
        fits = tried;
        low = middle + 1;
      } else high = middle - 1;
    }
    if (!fits) {
      const smallest = moved(least);
      // Then the old counts of tests that never failed.
      const old = [...smallest.old].filter(([, c]) => c.failed > 0 || c.evidence);
      fits = measure({ ...smallest, old: new Map(old) });
    }
    best = fits;
  }

  const runs = runsOf(best.history.records).size;
  if (best.bytes > limit) {
    const reason = `history is off: ${runs} runs need ${megabytes(best.bytes)} MB and the limit is ${megabytes(limit)} MB; raise history-max-size`;
    return { ...best, content: null, runs, messages: [reason] };
  }
  const messages =
    runs < most
      ? [
          `history holds ${runs} of ${settings.windowRuns} runs because of the size limit; raise history-max-size`,
        ]
      : [];
  return { ...best, runs, messages };
}
