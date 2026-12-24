// What a report says to a person, once for every output. Text from outside flakeverdict is only ever
// a `Name`, a `Line.text` or a message, and each output escapes those with its one function.
import { createHash } from 'node:crypto';
import { failureRate } from '../analyze/confidence.js';
import { SUITE_SEPARATOR } from '../ingest/normalize.js';
import { byEntry, idOf, isExpired, type QuarantineEntry } from '../quarantine/file.js';
import type { Report, ReportTest } from './model.js';

/** Outside text: a test name, a file, an environment, a warning that quotes a report. */
export interface Name {
  name: string;
  /** Shown after a name that had to be cut. */
  short?: string;
}

/** Fixed words of flakeverdict, and outside text. */
export type Span = string | Name;

export interface Item {
  spans: Span[];
  /** Shorter lines below the item. */
  details?: Span[][];
  /** Failure text. Shown in a job summary and a terminal, never in a comment. */
  message?: string;
  /** What a comment shows instead of `spans`, where a name may hold failure text. */
  inComment?: Span[];
}

export interface Section {
  title: string;
  /** For a table: the columns that each item's `spans` fill. */
  columns?: string[];
  cells?: Span[][][];
  items: Item[];
  /** How many items a page shows before it asks for the rest. */
  fold?: number;
}

export interface Content {
  /**
   * What is wrong, then the rest: the two count lines of a page. Null without history. `status` is
   * empty where the words are about no one status.
   */
  answer: { lead: { text: string; status: string }[]; rest: string } | null;
  /** The job, its runs and their first and last date. */
  about: Span[];
  /** Never left out. */
  head: Span[][];
  /** The line of `head` that counts history. A page leaves it out: its count lines say it. */
  history?: Span[];
  /** Most important first. A size limit leaves out items from the end. */
  sections: Section[];
}

export interface Shown {
  report: Report;
  /** The tests in the reports of this run, which history counts know nothing of. */
  run?: { tests: number; failed: number; skipped: number };
  /** By test id, the message of its failure in this run. */
  messages?: ReadonlyMap<string, string>;
  /** By test id, the results of this run that share it (design 1.5). */
  ambiguous?: ReadonlyMap<string, { results: number; files: string[] }>;
  /** Entries of this run that are not tests and failed (design 3.6). */
  problems?: readonly { suite: string; name: string; message: string }[];
  /** The quarantine file and today's date, for the report that lists its entries. */
  quarantine?: { entries: readonly QuarantineEntry[]; today: string };
}

/** An entry that stops counting within this many days is about to expire (*tunable*). */
const EXPIRES_SOON = 14;

/** Expired first, then those about to expire, because they need somebody. */
function quarantineItems({ entries, today }: NonNullable<Shown['quarantine']>): Item[] {
  const rank = (entry: QuarantineEntry) => {
    if (isExpired(entry, today)) return 0;
    const days = (Date.parse(entry.expiresAt) - Date.parse(today)) / 86_400_000;
    return days <= EXPIRES_SOON ? 1 : 2;
  };
  return [...entries]
    .sort((a, b) => rank(a) - rank(b) || byEntry(a, b))
    .map((entry) => {
      const { expiresAt, owner, reason, file } = entry;
      const state = [
        `expired on ${expiresAt}`,
        `about to expire on ${expiresAt}`,
        `active until ${expiresAt}`,
      ][rank(entry)] as string;
      return {
        spans: [testName(idOf(entry)), `: ${state}`],
        details: [
          ['owner ', outside(owner)],
          ['reason: ', outside(reason)],
          ...(file === null ? [] : [['file ', outside(file)]]),
        ],
      };
    });
}

/** A test is named in a command by this, never by text from a report (design 9.3). */
export const shortId = (id: string): string =>
  createHash('sha256').update(id).digest('hex').slice(0, 12);

export function testName(id: string): Name {
  const [suite, classname, name] = JSON.parse(id) as [string, string, string];
  const parts = [suite, classname === suite ? '' : classname, name]
    .filter((part) => part !== '')
    .map((part) => part.replaceAll(SUITE_SEPARATOR, ' > '));
  return { name: parts.join(' > '), short: shortId(id) };
}

const count = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;
const outside = (name: string): Name => ({ name });

/** The first tests of a group or a cluster, and how many are left out. */
function names(ids: readonly string[]): Span[][] {
  const lines = ids.slice(0, 10).map((id): Span[] => [testName(id)]);
  return ids.length > 10 ? [...lines, [`and ${count(ids.length - 10, 'other')}`]] : lines;
}

/** The failure rate, or only the counts when a long streak suggests a real bug (design 5.3). */
function rate(test: ReportTest, confidence: number): string {
  const runs = test.passes + test.failures;
  const failed = `failed ${test.failures} of ${count(runs, 'run')}`;
  if (test.longestStreak >= 3) return `${failed}, ${test.longestStreak} of them in a row`;
  const claim = failureRate(test.failures, runs, confidence);
  if (claim.kind !== 'range') return failed;
  return `${failed} (${percent(claim.low)} to ${percent(claim.high)})`;
}

/** Never "about 0": that reads as no cost, next to a run that was lost. */
function perWeek(minutes: number): string {
  const shown = Number(minutes.toFixed(1));
  return shown === 0 ? 'under 0.1 min per week' : `about ${shown} min per week`;
}

function cost(test: ReportTest, environment: string): string[] {
  const { impact } = test;
  if (!impact) return [];
  const lost = count(impact.lostRuns, 'lost run');
  const time =
    impact.minutesPerWeek === null
      ? `cost unknown (${lost})`
      : `${perWeek(impact.minutesPerWeek)} (${lost})`;
  // The failures and runs of the line are of this environment only; the cost is not.
  const added = impact.environments.some((other) => other !== environment)
    ? ', added up over all environments'
    : '';
  const absorbed =
    impact.absorbed > 0 ? [`${count(impact.absorbed, 'failure')} absorbed by retries`] : [];
  return [[`${time}${added}`, ...impact.notes].join(', '), ...absorbed];
}

function testDetail(test: ReportTest, report: Report): Span[] {
  const { confidence } = report.settings;
  const facts: Span[] = [];
  if (test.status === 'broken') {
    facts.push(`${count(test.failuresInARow, 'failure')} in a row`);
  } else if (test.status === 'insufficient data') {
    facts.push(
      `${count(test.passesInARow, 'pass', 'passes')} in a row so far, ${test.passesInARow + test.runsNeeded} needed`,
    );
  } else {
    facts.push(rate(test, confidence));
  }
  if (test.evidence) {
    // From the history file, so it is outside text like any name.
    const { commit } = test.evidence;
    facts.push('passed and failed on ');
    facts.push(commit ? outside(commit.slice(0, 7)) : 'the same code');
    if (test.evidence.driftChecked === false) facts.push('drift not checked');
  }
  if (test.status === 'suspect') {
    facts.push(`${test.streaks} separate failure streaks`);
  }
  if (test.changedWithDrift) {
    facts.push('outcome changed together with the runner image or environment');
  }
  if (test.older && test.older.failed > 0) {
    const runs = test.older.passed + test.older.failed;
    facts.push(
      `before this window: failed ${test.older.failed} of ${count(runs, 'run')} since ${test.older.since}`,
    );
  }
  facts.push(...cost(test, report.jobKey.environment));
  // "passed and failed on " is one fact with the commit that follows it.
  const spans: Span[] = facts.flatMap((fact, i) => {
    const before = facts[i - 1];
    return i === 0 || before === 'passed and failed on ' ? [fact] : ['; ', fact];
  });
  if (test.status === 'suspect') {
    spans.push(`; to decide: flakeverdict rerun --test ${shortId(test.id)}`);
  }
  for (const partner of test.alsoFailsWith.slice(0, 3)) {
    spans.push(
      '; also fails together with ',
      testName(partner.id),
      ` (${count(partner.runs, 'run')})`,
    );
  }
  const others = test.alsoFailsWith.length - 3;
  if (others > 0) spans.push(`; and ${count(others, 'other')}`);
  return spans;
}

/** The button that opens a folded list of failures. */
export const showAll = (n: number): string => `Show all ${count(n, 'failure')}`;

function answerOf({ counts, window }: Report): Content['answer'] {
  if (window.records === 0) return null;
  const lead = (['broken', 'flaky', 'suspect'] as const)
    .filter((status) => counts.byStatus[status] > 0)
    .map((status) => ({
      text: `${counts.byStatus[status].toLocaleString('en-US')} ${status}`,
      status,
    }));
  const none = {
    text: `no broken, flaky or suspect tests in ${count(window.runs, 'run')}`,
    status: '',
  };
  const { stable, 'insufficient data': few } = counts.byStatus;
  const rest = [
    ...(few > 0 ? [`${count(few, 'test')} without enough runs yet`] : []),
    ...(stable > 0 ? [`${stable.toLocaleString('en-US')} stable`] : []),
    `${count(counts.tests, 'test')} in all`,
  ];
  return { lead: lead.length > 0 ? lead : [none], rest: rest.join(', ') };
}

function aboutOf({ jobKey, window, runs }: Report): Span[] {
  const { workflow, job, environment } = jobKey;
  const first = runs[0]?.startedAt.slice(0, 10);
  const last = runs.at(-1)?.startedAt.slice(0, 10);
  const older = window.oldRuns > 0 ? ` and ${count(window.oldRuns, 'older run')}` : '';
  return [
    ...(workflow === null ? [] : ['workflow ', outside(workflow), ', ']),
    ...(job === null ? [] : ['job ', outside(job), ', ']),
    'environment ',
    outside(environment),
    window.records === 0 ? ', no history yet' : `, ${count(window.runs, 'run')}${older}`,
    ...(first ? [', ', outside(first)] : []),
    ...(first && last && last !== first ? [' to ', outside(last)] : []),
  ];
}

export function content(shown: Shown): Content {
  const { report, messages, problems = [] } = shown;
  const { window, counts, jobKey } = report;
  const message = (id: string): { message?: string } => {
    const found = messages?.get(id);
    return found ? { message: found } : {};
  };
  const prints = new Map(
    report.failureGroups.flatMap((g) => g.tests.map((t) => [t, g.fingerprint] as const)),
  );

  const head: Span[][] = [
    [
      window.records === 0
        ? 'no history yet'
        : `history: ${count(window.runs, 'run')}${window.oldRuns > 0 ? ` and ${count(window.oldRuns, 'older run')}` : ''}`,
      ', environment ',
      outside(jobKey.environment),
    ],
  ];
  const { run } = shown;
  if (run) {
    head.push([
      `these reports: ${count(run.tests, 'test')}, ${run.failed} failed, ${run.skipped} skipped`,
    ]);
  }
  const history: Span[] | undefined =
    window.records > 0
      ? [
          `in history: ${count(counts.noFailureSeen, 'test')} with no failures seen; ${counts.noFailureSeenStable.toLocaleString('en-US')} of them with enough runs to call stable`,
        ]
      : undefined;
  if (history) head.push(history);
  if (counts.onlySkipped > 0) head.push([`${count(counts.onlySkipped, 'test')} only skipped`]);
  if (counts.notTests > 0) {
    head.push([`${count(counts.notTests, 'entry', 'entries')} that are not tests`]);
  }

  const failures: Section = {
    fold: 10,
    // With no failure in these reports, what is listed here failed before they were written.
    title:
      run?.failed === 0
        ? 'Failures from earlier attempts or retries of this run'
        : 'Failures in this run',
    items: [
      ...report.failures.map(
        (f): Item => ({
          spans: [testName(f.id), ': ', outside(f.text)],
          details: [
            ...f.facts.map((fact): Span[] => [outside(fact)]),
            ...(prints.has(f.id)
              ? [['same error as others: ', outside(prints.get(f.id) as string)]]
              : []),
          ],
          // A group shows its message once, below.
          ...(prints.has(f.id) ? {} : message(f.id)),
        }),
      ),
      ...report.unjudged.map((u): Item => {
        const files = shown.ambiguous?.get(u.id)?.files ?? [];
        return {
          spans: [
            testName(u.id),
            u.reason === 'ambiguous'
              ? `: ambiguous identity, ${count(u.results, 'result')} share this id`
              : ': no verdict, the records of this run collide',
          ],
          details: files.map((file): Span[] => ['in ', outside(file)]),
          ...message(u.id),
        };
      }),
    ],
  };

  const groups: Section = {
    title: 'Grouped by error',
    items: report.failureGroups.map((group) => ({
      spans: [
        `${group.tests.length} tests failed with the same error (`,
        outside(group.fingerprint),
        ')',
      ],
      details: names(group.tests),
      ...message(group.tests[0] as string),
    })),
  };

  const runProblems: Section = {
    title: 'Run problems',
    items: [
      ...problems.map((p) => ({
        spans: [outside([p.suite, p.name].filter(Boolean).join(' > '))],
        // A runner can write the error into the name, so a comment has the suite only.
        inComment: [p.suite ? outside(p.suite) : 'a problem outside any test'],
        ...(p.message ? { message: p.message } : {}),
      })),
      ...report.runProblems
        .filter((p) => p.noResults !== null)
        .map((p) => ({ spans: [`no results to record: ${p.noResults}`] })),
    ],
  };

  const mass: Section = {
    title: 'Mass failures',
    items: report.massFailures.map((m) => {
      const states = Object.entries(m.states)
        .filter(([, n]) => n > 0)
        .map(([state, n]) => `${n} ${state}`);
      const unsettled = m.states.unsettled > 0 ? ': a real break or an outage; re-run to tell' : '';
      return {
        spans: [`${m.failed} of ${m.ran} tests failed together (${states.join(', ')})${unsettled}`],
      };
    }),
  };

  const tests: Section = {
    title: 'Tests',
    columns: ['Status', 'Test', 'Detail'],
    cells: report.tests.map((t) => [[t.status], [testName(t.id)], testDetail(t, report)]),
    items: [],
  };

  const clusters: Section = {
    title: 'Tests that tend to fail together and may share a cause',
    items: report.clusters.map((c) => ({
      spans: [
        `${c.tests.length} tests, cohesion ${c.cohesion.toFixed(2)}, ${count(c.runs, 'run')}`,
        ...(c.minutesPerWeek === null ? [] : [`, ${perWeek(c.minutesPerWeek)}`]),
      ],
      details: names(c.tests),
    })),
  };

  const environments: Section = {
    title: 'Environments',
    items: report.environments.map((e) => ({
      spans: [testName(e.id), ': ', outside(e.text)],
    })),
  };

  const unstable: Section = {
    title: 'Unstable names',
    items: report.unstableNames.map((u) => ({
      spans: [
        'unstable name: ',
        outside([u.suite, u.classname, u.family].filter(Boolean).join(' > ')),
        ` (${count(u.ids, 'id')})`,
      ],
      details: [
        ...u.samples.map((sample): Span[] => ['such as ', outside(sample)]),
        u.suggestion
          ? ['add to identity.normalize: ', outside(JSON.stringify(u.suggestion))]
          : ['add an identity.normalize pattern for the value that changes'],
      ],
    })),
  };

  const ambiguous: Section = {
    title: 'Ambiguous identity',
    items: report.ambiguous.map((id) => {
      const found = shown.ambiguous?.get(id);
      return {
        spans: [
          testName(id),
          found ? `: ${count(found.results, 'result')} in this run` : ': in an earlier run',
        ],
        details: (found?.files ?? []).map((file): Span[] => ['in ', outside(file)]),
      };
    }),
  };

  const quarantine: Section = {
    title: 'Quarantine',
    items: shown.quarantine ? quarantineItems(shown.quarantine) : [],
  };

  const warnings: Section = {
    title: 'Warnings',
    items: report.warnings.map((w) => ({ spans: [outside(w)] })),
  };

  return {
    answer: answerOf(report),
    about: aboutOf(report),
    head,
    ...(history ? { history } : {}),
    sections: [
      failures,
      runProblems,
      mass,
      groups,
      tests,
      clusters,
      environments,
      unstable,
      ambiguous,
      quarantine,
      warnings,
    ].filter((s) => s.items.length > 0 || (s.cells?.length ?? 0) > 0),
  };
}
