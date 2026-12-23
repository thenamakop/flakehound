// The history file of design 8.2: one item per line, each checked before it is used (design 9.2).
import { compare } from '../ingest/normalize.js';
import { isFailure, isObject, type JobKey, listName, type Row, type RunRecord } from './record.js';

const VERSION = 1;

/** Where a record stands in record order. The cutoff is one of these. */
export interface Position {
  startedAt: string;
  runId: string;
  runAttempt: number;
  shard: string | null;
  recordId: string;
}

export interface OldEvidence {
  commit: string | null;
  /** The start of the record that completed it, so that only later passes count. */
  date: string;
  fingerprint: string | null;
  /** The version of the rules that made the fingerprint. */
  rules: number;
  /** Passes in a row since then. */
  passes: number;
}

export interface OldCounts {
  passed: number;
  failed: number;
  firstSeen: string;
  evidence: OldEvidence | null;
}

export interface History {
  kind: 'full' | 'record';
  generation: number;
  jobKey: JobKey;
  /** The last record that was added to the old counts. */
  cutoff: Position | null;
  oldRuns: number;
  /** By test id. */
  old: Map<string, OldCounts>;
  /** The ids of each test list, by its name. */
  lists: Map<string, string[]>;
  records: RunRecord[];
}

export const positionOf = ({ startedAt, key, recordId }: RunRecord): Position => ({
  startedAt,
  runId: key.runId,
  runAttempt: key.runAttempt,
  shard: key.shard,
  recordId,
});

export const comparePositions = (a: Position, b: Position): number =>
  Date.parse(a.startedAt) - Date.parse(b.startedAt) ||
  compare(a.runId, b.runId) ||
  a.runAttempt - b.runAttempt ||
  compare(a.shard ?? '', b.shard ?? '') ||
  compare(a.recordId, b.recordId);

export const inRecordOrder = (records: Iterable<RunRecord>): RunRecord[] =>
  [...records].sort((a, b) => comparePositions(positionOf(a), positionOf(b)));

export function writeHistory(history: History): string {
  const records = inRecordOrder(history.records);
  const used = new Set(records.flatMap((r) => (r.tests.kind === 'none' ? [] : r.tests.testList)));
  const lists = [...used].sort(compare).map((name) => {
    const ids = history.lists.get(name);
    if (!ids) throw new Error(`the history has no test list ${name}`);
    return { name, ids };
  });
  const ids = [...new Set([...lists.flatMap((l) => l.ids), ...history.old.keys()])].sort(compare);
  const positions = new Map(ids.map((id, i) => [id, i]));
  const { kind, generation, jobKey, cutoff, oldRuns } = history;
  const lines = [
    JSON.stringify({ v: VERSION, kind, generation, jobKey, cutoff, runs: oldRuns }),
    ...ids,
    ...lists.map(({ name, ids: listed }) => {
      const bits = Buffer.alloc(Math.ceil(ids.length / 8));
      for (const id of listed) {
        const at = positions.get(id) as number;
        bits[at >> 3] = (bits[at >> 3] as number) | (1 << (at & 7));
      }
      return JSON.stringify({ list: name, bits: bits.toString('base64') });
    }),
    ...[...history.old]
      .sort(([a], [b]) => compare(a, b))
      .map(([id, counts]) => JSON.stringify({ old: positions.get(id), ...counts })),
    ...records.map((r) => JSON.stringify(r)),
  ];
  return `${lines.join('\n')}\n`;
}

// Small readers that check a value and return it with its fields in one order.
type Read<T> = (value: unknown, at: string) => T;

class Damaged extends Error {}

const wrong = (at: string, what: string): never => {
  throw new Damaged(`${at} ${what}`);
};

const text: Read<string> = (v, at) => (typeof v === 'string' ? v : wrong(at, 'is not text'));
const count: Read<number> = (v, at) =>
  Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : wrong(at, 'is not a count');
const matching =
  (pattern: RegExp, what: string): Read<string> =>
  (v, at) =>
    typeof v === 'string' && pattern.test(v) && !Number.isNaN(Date.parse(v)) ? v : wrong(at, what);
const time = matching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/, 'is not a time');
const day = matching(/^\d{4}-\d\d-\d\d$/, 'is not a date');
const oneOf =
  <const T extends string | number>(...values: T[]): Read<T> =>
  (v, at) =>
    values.includes(v as T) ? (v as T) : wrong(at, `is not ${values.join(' or ')}`);
const nullable =
  <T>(read: Read<T>): Read<T | null> =>
  (v, at) =>
    v === null ? null : read(v, at);
const array =
  <T>(read: Read<T>, least = 0): Read<T[]> =>
  (v, at) =>
    Array.isArray(v) && v.length >= least
      ? v.map((item, i) => read(item, `${at}[${i}]`))
      : wrong(at, 'is not a list, or is empty');

/** Exactly these fields, no more. */
const object =
  <S extends Record<string, Read<unknown>>>(shape: S): Read<{ [K in keyof S]: ReturnType<S[K]> }> =>
  (v, at) => {
    if (!isObject(v)) return wrong(at, 'is not an object');
    const unknown = Object.keys(v).find((key) => !Object.hasOwn(shape, key));
    if (unknown !== undefined)
      wrong(at, `has the unknown field ${JSON.stringify(unknown.slice(0, 40))}`);
    return Object.fromEntries(
      Object.entries(shape).map(([key, read]) => [key, read(v[key], `${at}.${key}`)]),
    ) as { [K in keyof S]: ReturnType<S[K]> };
  };

const jobKey = object({ workflow: nullable(text), job: nullable(text), environment: text });
const outcome = oneOf('passed', 'failed', 'error', 'skipped');
const attempts = array(
  object({ outcome, fingerprint: nullable(text), durationMs: nullable(count) }),
  1,
);
const attemptsRow = object({ test: count, kind: oneOf('attempts'), attempts, reported: outcome });
const skippedRow = object({ test: count, kind: oneOf('skipped') });
const ambiguousRow = object({ test: count, kind: oneOf('ambiguous'), outcomes: attempts });
const row: Read<Row> = (v, at) => {
  const kind = isObject(v) ? v.kind : undefined;
  if (kind === 'attempts') return attemptsRow(v, at);
  return kind === 'skipped' ? skippedRow(v, at) : ambiguousRow(v, at);
};
const reported = object({ kind: oneOf('reported'), testList: text, rows: array(row) });
const none = object({
  kind: oneOf('none'),
  reason: oneOf('no-report', 'empty-report', 'unreadable-report'),
});

const record: Read<RunRecord> = object({
  v: oneOf(1),
  recordId: text,
  key: object({ runId: text, runAttempt: count, jobKey, shard: nullable(text) }),
  source: oneOf('ci', 'local'),
  commit: nullable(object({ sha: text, from: oneOf('checkout', 'ci-variable', 'flag') })),
  localChanges: nullable(object({ diffHash: text })),
  platform: object({ os: text, arch: text }),
  drift: object({ runnerImage: nullable(text), fingerprint: nullable(text) }),
  startedAt: time,
  jobDurationMs: nullable(count),
  testTimeMs: nullable(count),
  runProblems: count,
  idRules: object({ builtin: count, repository: text }),
  fingerprintRules: count,
  tests: (v, at) => (isObject(v) && v.kind === 'none' ? none(v, at) : reported(v, at)),
});

const header = object({
  v: oneOf(VERSION),
  kind: oneOf('full', 'record'),
  generation: count,
  jobKey,
  cutoff: nullable(
    object({
      startedAt: time,
      runId: text,
      runAttempt: count,
      shard: nullable(text),
      recordId: text,
    }),
  ),
  runs: count,
});
const listLine = object({ list: text, bits: text });
const oldLine = object({
  old: count,
  passed: count,
  failed: count,
  firstSeen: day,
  evidence: nullable(
    object({
      commit: nullable(text),
      date: time,
      fingerprint: nullable(text),
      rules: count,
      passes: count,
    }),
  ),
});

export type ReadHistory = { history: History } | { skipped: string };

/** The history, or why the file can not be used. Nothing of a damaged file is used. */
export function readHistory(
  content: string,
  expected: { generation?: number; jobKey?: JobKey } = {},
): ReadHistory {
  const lines = content.split('\n');
  let line = 1;
  try {
    if (lines.pop() !== '') {
      line = lines.length + 1;
      wrong('the file', 'ends in the middle of a line');
    }
    const first: unknown = JSON.parse(lines[0] ?? 'null');
    if (isObject(first) && typeof first.v === 'number' && first.v > VERSION) {
      return { skipped: 'history was written by a newer flakeverdict; update this one' };
    }
    const head = header(first, 'the header');
    const { generation: current, jobKey: wanted } = expected;
    if (wanted && JSON.stringify(head.jobKey) !== JSON.stringify(jobKey(wanted, 'the job'))) {
      return { skipped: 'history is of another job' };
    }
    if (current !== undefined && head.generation !== current) {
      return {
        skipped: `history is of generation ${head.generation}, and the current one is ${current}`,
      };
    }
    const full = head.kind === 'full';
    if (!full && (head.cutoff || head.runs > 0)) wrong('a record-only file', 'has old counts');

    const history: History = {
      kind: head.kind,
      generation: head.generation,
      jobKey: head.jobKey,
      cutoff: head.cutoff,
      oldRuns: head.runs,
      old: new Map(),
      lists: new Map(),
      records: [],
    };
    const ids: string[] = [];
    const seen = new Set<string>();
    // Ids, then lists, then old counts, then records.
    let section = 0;
    const enter = (next: number) => {
      if (next < section) wrong('the line', 'is out of order');
      section = next;
    };
    for (line = 2; line <= lines.length; line++) {
      const source = lines[line - 1] as string;
      const value: unknown = JSON.parse(source);
      if (Array.isArray(value)) {
        enter(0);
        const three = value.length === 3 && value.every((part) => typeof part === 'string');
        if (!three || JSON.stringify(value) !== source) wrong('the id', 'is not three texts');
        if (compare(ids.at(-1) ?? '', source) >= 0) wrong('the id', 'is out of order');
        ids.push(source);
      } else if (isObject(value) && 'list' in value) {
        enter(1);
        const { list: name, bits } = listLine(value, 'the list');
        const bytes = Buffer.from(bits, 'base64');
        const listed = ids.filter((_, i) => (bytes[i >> 3] ?? 0) & (1 << (i & 7)));
        const spare = ids.length % 8 ? (bytes.at(-1) ?? 0) >> (ids.length % 8) : 0;
        if (bytes.length !== Math.ceil(ids.length / 8) || spare !== 0) {
          wrong('the list', 'does not fit the ids');
        }
        if (listName(listed) !== name) wrong('the list', 'does not have the name of its ids');
        history.lists.set(name, listed);
      } else if (isObject(value) && 'old' in value) {
        enter(2);
        if (!full) wrong('a record-only file', 'has old counts');
        const { old, ...counts } = oldLine(value, 'the counts');
        const id = ids[old] ?? wrong('the counts', 'are for a test that is not there');
        if (history.old.has(id)) wrong('the counts', 'are there twice');
        history.old.set(id, counts);
      } else {
        enter(3);
        const read = record(value, 'the record');
        if (seen.has(read.recordId)) wrong('the record', 'is there twice');
        seen.add(read.recordId);
        if (JSON.stringify(read.key.jobKey) !== JSON.stringify(head.jobKey)) {
          wrong('the record', 'is of another job');
        }
        if (read.tests.kind === 'reported') {
          const listed = history.lists.get(read.tests.testList);
          if (!listed) wrong('the record', 'names a list that is not there');
          const tests = read.tests.rows.map((r) => r.test);
          if (new Set(tests).size !== tests.length) wrong('the record', 'has two rows for a test');
          const empty = read.tests.rows.some(
            (r) => r.kind === 'attempts' && !r.attempts.some(isFailure),
          );
          if (empty) wrong('the record', 'has an attempts row without a failure');
          if (tests.some((n) => n >= (listed?.length ?? 0))) {
            wrong('the record', 'has a row beyond its list');
          }
        }
        history.records.push(read);
      }
    }
    return { history };
  } catch (error) {
    // A very deep line overflows the stack of JSON.parse.
    const expected =
      error instanceof Damaged || error instanceof SyntaxError || error instanceof RangeError;
    if (!expected) throw error;
    const reason = error instanceof Damaged ? error.message : 'the line is not JSON';
    return { skipped: `damaged history, line ${line}: ${reason}` };
  }
}
