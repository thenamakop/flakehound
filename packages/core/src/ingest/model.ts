// The result model of design 2.2. Failure fingerprints are added by the analysis (ticket 12).
import type { ReportError } from './errors.js';
import type { NormalizeRule, TestId } from './normalize.js';

export type Outcome = 'passed' | 'failed' | 'error' | 'skipped';

export interface Failure {
  type: string;
  /** The message attribute. At most `maxMessageLength`; in memory only. */
  message: string;
  /** The element text. `message` and `body` together are at most `maxMessageLength`. */
  body: string;
  /** Set when the text was dropped while reading (`onFailure`): all that is left of it. */
  fingerprint?: string | null;
}

export type Attempt =
  | { outcome: 'passed'; durationMs: number | null }
  | { outcome: 'failed' | 'error'; durationMs: number | null; failure: Failure }
  | { outcome: 'skipped' };

export type TestResult =
  | {
      kind: 'single';
      id: TestId;
      file: string | null;
      attempts: [Attempt, ...Attempt[]];
      reported: Outcome;
      /** Run several times on purpose (design 3.5): evidence, but no sample result. */
      repeated?: true;
    }
  | { kind: 'ambiguous'; id: TestId; files: string[]; results: Attempt[] };

export type Dialect =
  'generic' | 'vitest' | 'jest' | 'pytest' | 'nextest' | 'gotestsum' | 'surefire' | 'playwright';

/** An entry that is not a test (design 3.6). It counts as a failure for `gate`. */
export interface RunProblem {
  report: string;
  suite: string;
  name: string;
  outcome: 'failed' | 'error';
  failure: Failure;
}

export interface ReportInfo {
  report: string;
  dialect: Dialect;
  /** Why this dialect was chosen. */
  reason: string;
}

export interface Warning {
  report: string;
  message: string;
}

export interface ParsedJob {
  /** Sorted by id. */
  tests: TestResult[];
  problems: RunProblem[];
  /** Entries that are not tests and have no failure (design 3.6). Counted, never warned about. */
  notTests: number;
  /** One entry for each report that was read. */
  reports: ReportInfo[];
  warnings: Warning[];
  /** Reports that were rejected as a whole. */
  rejected: ReportError[];
  /** At most 100. */
  missing: Missing[];
}

/** A suite, or a whole report, that counts more failures and errors than it shows. */
export interface Missing {
  report: string;
  /** null for the counts at the top of the report. */
  suite: string | null;
  declared: number;
  shown: number;
}

export interface Limits {
  maxFileBytes: number;
  maxDepth: number;
  maxAttributeLength: number;
  maxMessageLength: number;
  maxTests: number;
  maxIdLength: number;
  /** Result elements (failures, errors, reruns, skips) of one test case. */
  maxResults: number;
  /** Attributes of one element. */
  maxAttributes: number;
  /** Failure text of one job after which each further failure keeps only its start. */
  maxTotalTextLength: number;
}

export interface ReportSource {
  /** Used in messages only. The reader never opens it. */
  name: string;
  data: AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
}

export interface ParseOptions {
  dialect?: Dialect;
  checkoutDir?: string;
  rules?: readonly NormalizeRule[];
  limits?: Partial<Limits>;
  /**
   * A failed Vitest entry named like a `describe` block, with no clean test after it, is either that
   * block's hook or a test of the same name (design 3.6). Default: `run-problem`.
   */
  unclearVitestEntry?: 'run-problem' | 'failed-test';
  /**
   * When given, each failure of a test is fingerprinted as it is read and its text is dropped
   * (design 10.3). This sees the text first, so that the caller can keep what it will show.
   */
  onFailure?: (failure: Failure, fingerprint: string | null) => void;
}
