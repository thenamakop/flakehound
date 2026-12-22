export { ReportError } from './ingest/errors.js';
export type {
  Attempt,
  Dialect,
  Failure,
  Limits,
  Outcome,
  ParsedJob,
  ParseOptions,
  ReportInfo,
  ReportSource,
  RunProblem,
  TestResult,
  Warning,
} from './ingest/model.js';
export {
  type NormalizeOptions,
  type NormalizeRule,
  normalizeTestId,
  SUITE_SEPARATOR,
  type TestId,
} from './ingest/normalize.js';
export { DEFAULT_LIMITS, parseJUnit } from './ingest/parse.js';

export const version = '0.0.0';
