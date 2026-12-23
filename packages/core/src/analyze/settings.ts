// The numbers the analysis can be set to, all *tunable* in the design.

export interface Settings {
  /** p: the smallest failure rate worth finding (design 5.1). */
  failureRate: number;
  /** c: how sure a claim is (design 5.1). */
  confidence: number;
  /** `rerun` calls a test failing when this pass rate would have shown a pass (design 5.5). */
  rerunPassRate: number;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  failureRate: 0.02,
  confidence: 0.95,
  rerunPassRate: 0.2,
};

export class SettingsError extends Error {
  override name = 'SettingsError';
}

const SHARES: (keyof Settings)[] = ['failureRate', 'confidence', 'rerunPassRate'];

/** The given settings on top of the defaults, or an error that names the one that is wrong. */
export function readSettings(given: Partial<Settings> = {}): Settings {
  const settings = { ...DEFAULT_SETTINGS, ...given };
  for (const key of SHARES) {
    const value = settings[key];
    if (!(value > 0 && value < 1)) {
      throw new SettingsError(`${key} must be more than 0 and less than 1, not ${value}`);
    }
  }
  return settings;
}
