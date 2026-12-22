/**
 * A report that is rejected as a whole, with the place of the problem when one is known. Without a
 * place, the reason completes the sentence that starts with the report's name.
 */
export class ReportError extends Error {
  override name = 'ReportError';

  constructor(
    readonly report: string,
    readonly reason: string,
    readonly line: number | null = null,
    readonly column: number | null = null,
    options?: ErrorOptions,
  ) {
    super(
      line === null ? `${report} ${reason}` : `${report}:${line}:${column}: ${reason}`,
      options,
    );
  }
}
