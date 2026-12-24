// The report object, version 1. `schema.json` next to it says the same for other programs.
// It holds no failure messages, and no time that does not come from a record.
import type { Cluster, Partner } from '../analyze/clusters.js';
import type { EnvironmentMessage } from '../analyze/environment.js';
import type { UnstableName } from '../analyze/families.js';
import type { Group } from '../analyze/fingerprint.js';
import type { Impact } from '../analyze/impact.js';
import type { MassState } from '../analyze/mass.js';
import type { Settings } from '../analyze/settings.js';
import type { Status, TestStatus } from '../analyze/status.js';
import type { Unjudged, Verdict } from '../analyze/verdict.js';
import type { JobKey, NoResults } from '../history/record.js';

export interface ReportTest extends TestStatus {
  /** Results that left the raw window, of every id the test has had (design 8.4). */
  older: { passed: number; failed: number; since: string } | null;
  /** Null unless the test is flaky or suspect somewhere. */
  impact: Impact | null;
  /** Tests it fails together with that are not in its cluster. */
  alsoFailsWith: Partner[];
  /**
   * One character for each entry of `Report.runs`: `p` passed, `f` failed, `b` failed and passed,
   * `x` failed in a mass failure, which does not count, `.` no result (skipped or not run).
   */
  timeline: string;
}

/** One run attempt of the raw window. Its shards count as one. */
export interface ReportRun {
  runId: string;
  runAttempt: number;
  /** Of its first record. */
  startedAt: string;
  commit: string | null;
}

export interface Counts {
  /** Tests on the lists of the raw window, without the ambiguous ones. */
  tests: number;
  noFailureSeen: number;
  noFailureSeenStable: number;
  onlySkipped: number;
  /** Their failures all belong to outages or undecided mass failures, so they have no row. */
  onlyInMassFailures: number;
  byStatus: Record<Status, number>;
  /** Entries of the current run that are not tests and have no failure (design 3.6). */
  notTests: number;
}

export interface ReportMassFailure {
  runId: string;
  runAttempt: number;
  shard: string | null;
  startedAt: string;
  ran: number;
  failed: number;
  togetherRuns: number;
  states: Record<MassState, number>;
}

export interface ReportCluster extends Cluster {
  /** The sum of its tests' scores, or null when one of them is unknown. */
  minutesPerWeek: number | null;
}

/** A current result set with entries that are not tests, or with no results at all. */
export interface ReportRunProblem {
  runId: string;
  runAttempt: number;
  shard: string | null;
  count: number;
  noResults: NoResults | null;
}

export interface Report {
  schemaVersion: 1;
  jobKey: JobKey;
  window: {
    records: number;
    runs: number;
    oldRuns: number;
    from: string | null;
    to: string | null;
  };
  settings: Settings;
  /** The run attempts of the window, oldest first. The current run is not one of them. */
  runs: ReportRun[];
  /** The tests that get a row (design 4.4), highest impact first. */
  tests: ReportTest[];
  counts: Counts;
  /** One verdict for each test that failed in the current run. */
  failures: Verdict[];
  unjudged: Unjudged[];
  failureGroups: Group<string>[];
  massFailures: ReportMassFailure[];
  clusters: ReportCluster[];
  environments: ({ id: string } & EnvironmentMessage)[];
  ambiguous: string[];
  /** Families of names that get a new id on every run (design 1.6). */
  unstableNames: UnstableName[];
  runProblems: ReportRunProblem[];
  warnings: string[];
}
