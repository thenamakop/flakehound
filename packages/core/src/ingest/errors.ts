/** A report that is rejected as a whole, with the place of the problem when one is known. */
export class ReportError extends Error {
  override name = 'ReportError';

  constructor(
    readonly report: string,
    readonly reason: string,
    readonly line: number | null = null,
    readonly column: number | null = null,
    options?: ErrorOptions,
  ) {
    super(`${report}${line === null ? '' : `:${line}:${column}`}: ${reason}`, options);
  }
}
