// The numbers the analysis can be set to, all *tunable* in the design.
import { runsNeeded } from './confidence.js';

export interface Settings {
  /** p: the smallest failure rate worth finding (design 5.1). */
  failureRate: number;
  /** c: how sure a claim is (design 5.1). */
  confidence: number;
  /** `rerun` calls a test failing when this pass rate would have shown a pass (design 5.5). */
  rerunPassRate: number;
  /** `broken` after this many failures in a row (design 4.4). */
  brokenAfter: number;
  /** `suspect` at this many failure streaks (design 4.5). */
  suspectStreaks: number;
  /** A mass failure has at least this many failed tests, and this share of those that ran (4.3). */
  massMinFailures: number;
  massShare: number;
  /** A group that fails together in this many workflow runs is recurring (design 7.5). */
  recurringRuns: number;
  /** A mass failure of this share or more never counts towards a recurring group. */
  totalShare: number;
  /** The environment-dependent check looks at this many commits (design 4.6). */
  environmentCommits: number;
  /** Two tests are linked when they started failing together in this many runs (design 7.4). */
  clusterRuns: number;
  /** And when the runs in which both did are this share of those in which either did. */
  clusterSimilarity: number;
  /**
   * Clustering counts each pair of tests once for each run in which both started to fail. Past
   * this many, only the tests with the highest impact are clustered (design 10.2).
   */
  clusterPairs: number;
  /** Runs that stay as records (design 8.5). */
  windowRuns: number;
  /** `history-max-size`, before zipping (design 8.6). */
  historyMaxBytes: number;
  /** The size limit never takes the raw window below this many runs. */
  historyMinRuns: number;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  failureRate: 0.02,
  confidence: 0.95,
  rerunPassRate: 0.2,
  brokenAfter: 3,
  suspectStreaks: 3,
  massMinFailures: 5,
  massShare: 0.2,
  recurringRuns: 3,
  totalShare: 0.8,
  environmentCommits: 3,
  clusterRuns: 3,
  clusterSimilarity: 0.6,
  // ponytail: two groups sharing 30% of all results take over 5 s at this limit (design 10.2).
  // Count pairs per commit group before pairing, when a real suite gets there.
  clusterPairs: 12_500_000,
  windowRuns: 200,
  historyMaxBytes: 15_000_000,
  historyMinRuns: 10,
};

export class SettingsError extends Error {
  override name = 'SettingsError';
}

const SHARES: (keyof Settings)[] = [
  'failureRate',
  'confidence',
  'rerunPassRate',
  'massShare',
  'totalShare',
  'clusterSimilarity',
];
const COUNTS: (keyof Settings)[] = [
  'brokenAfter',
  'suspectStreaks',
  'massMinFailures',
  'recurringRuns',
  'environmentCommits',
  'clusterRuns',
  'clusterPairs',
  'windowRuns',
  'historyMaxBytes',
  'historyMinRuns',
];

/** The given settings on top of the defaults, or an error that names the one that is wrong. */
export function readSettings(given: Partial<Settings> = {}): Settings {
  const settings = { ...DEFAULT_SETTINGS, ...given };
  for (const key of SHARES) {
    const value = settings[key];
    if (!(value > 0 && value < 1)) {
      throw new SettingsError(`${key} must be more than 0 and less than 1, not ${value}`);
    }
  }
  for (const key of COUNTS) {
    const value = settings[key];
    if (!(Number.isInteger(value) && value >= 1)) {
      throw new SettingsError(`${key} must be a whole number of 1 or more, not ${value}`);
    }
  }
  // The window grows to the number of passes that a stable claim needs (design 5.2).
  const enough = runsNeeded(settings.failureRate, settings.confidence);
  if (!Number.isSafeInteger(enough)) {
    throw new SettingsError(
      `failureRate ${settings.failureRate} is too small: it needs more runs than can be counted`,
    );
  }
  return { ...settings, windowRuns: Math.max(settings.windowRuns, enough) };
}
