/** Wrong use of the command line: exit code 2. */
export class UsageError extends Error {
  override name = 'UsageError';
}

/** An input file is missing, damaged or over a limit: exit code 3. */
export class InputError extends Error {
  override name = 'InputError';
}
