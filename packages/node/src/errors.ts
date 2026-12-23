/**
 * Set by `gate` once the result of the runner is known. From then on, an error of flakeverdict ends
 * with this code and changes nothing (design 11.1).
 */
export const fallback: { code: number | null } = { code: null };

/** Wrong use of the command line: exit code 2. */
export class UsageError extends Error {
  override name = 'UsageError';
}

/** An input file is missing, damaged or over a limit: exit code 3. */
export class InputError extends Error {
  override name = 'InputError';
}
