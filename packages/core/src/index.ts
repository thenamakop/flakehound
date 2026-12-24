export { type AnalyzeOptions, analyze } from './analyze/analyze.js';
export {
  type RerunState,
  rerunBudget,
  rerunState,
  runsNeeded,
  upperLimit,
} from './analyze/confidence.js';
export { type UnstableName, unstableNames } from './analyze/families.js';
export {
  DEFAULT_SETTINGS,
  readSettings,
  type Settings,
  SettingsError,
} from './analyze/settings.js';
export type { Verdict } from './analyze/verdict.js';
export { type Compacted, compactHistory } from './history/compact.js';
export { type History, readHistory, writeHistory } from './history/format.js';
export { type Alias, aliasMap, mergeHistories, recordOnly } from './history/merge.js';
export {
  environmentOf,
  isFailure,
  type JobKey,
  type NewRecord,
  type RunInfo,
  type RunRecord,
  toRecord,
} from './history/record.js';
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
  keyOf,
  type NormalizeOptions,
  type NormalizeRule,
  normalizeTestId,
  SUITE_SEPARATOR,
  type TestId,
} from './ingest/normalize.js';
export { DEFAULT_LIMITS, parseJUnit } from './ingest/parse.js';
export {
  type Exported,
  type ExportFormat,
  type ExportOptions,
  exportQuarantine,
} from './quarantine/export.js';
export {
  byEntry,
  formatQuarantine,
  idOf,
  isDate,
  isExpired,
  parseQuarantine,
  type QuarantineEntry,
  QuarantineError,
} from './quarantine/file.js';
export {
  type Decision,
  type FailureState,
  type GateInput,
  type GateReason,
  gate,
  type ReportState,
  type RunnerState,
  testsFailed,
} from './quarantine/gate.js';
export { type Match, matchFailures, type ReportedFailure } from './quarantine/match.js';
export { type Shown, type Span, shortId, testName } from './report/content.js';
export { codeSpan, cutText, forTerminal } from './report/escape.js';
export { BANNER, type HtmlOptions, renderHtml } from './report/html.js';
export { type MarkdownForm, renderMarkdown } from './report/markdown.js';
export type {
  Counts,
  Report,
  ReportCluster,
  ReportMassFailure,
  ReportRunProblem,
  ReportTest,
} from './report/model.js';
export { renderTerminal } from './report/terminal.js';

export const version = '0.0.0';
