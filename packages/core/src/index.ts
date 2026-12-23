export { type AnalyzeOptions, analyze } from './analyze/analyze.js';
export {
  DEFAULT_SETTINGS,
  readSettings,
  type Settings,
  SettingsError,
} from './analyze/settings.js';
export { type Compacted, compactHistory } from './history/compact.js';
export { type History, readHistory, writeHistory } from './history/format.js';
export { type Alias, mergeHistories, recordOnly } from './history/merge.js';
export { type NewRecord, type RunInfo, type RunRecord, toRecord } from './history/record.js';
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
export type {
  Counts,
  Report,
  ReportCluster,
  ReportMassFailure,
  ReportRunProblem,
  ReportTest,
} from './report/model.js';

export const version = '0.0.0';
