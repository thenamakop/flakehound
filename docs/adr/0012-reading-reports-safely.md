# ADR 0012: Read reports strictly and choose the XML parser by fixed criteria

- Status: Accepted
- Date: 2026-12-23
- Deciders: Maulik Gupta

## Context

Reports are untrusted input. XML has features that can read files or use up memory, and damaged reports can hide failures. Real reports also contain harmless defects: colored output puts forbidden control characters into them, and Windows PowerShell 5.1 writes UTF-16 when `>` redirects output.

Phase 2 chooses the parser with a prototype. The criteria are fixed first, so that the result doesn't shape them.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| Repair whatever can be repaired | Few rejected reports | A silent repair can drop failures |
| Reject every defect | Simple and strict | One color code discards a whole report |
| Reject all but a few defects that can't hide a failure | Safe and practical | Each exception needs a rule and a test |

## Decision

**Reading:**

- A report with a `DOCTYPE`, or over a size limit, is rejected as a whole.
- Characters that XML 1.0 forbids are replaced with `�` and counted. Any other XML error rejects the report.
- UTF-8 is accepted, and UTF-16 with a byte order mark. A report whose declaration names a different encoding is rejected, with one exception: UTF-16 with a byte order mark that says UTF-8 is accepted with a note.

**The parser must:**

1. stream, and stay under 150 MB of memory for 10,000 tests in a 100 MB file;
2. let flakeverdict reject a `DOCTYPE` before anything is expanded, and never open files or network addresses;
3. report malformed XML with line and column, and never repair it silently;
4. let the limits on depth and attribute length stop it while it reads;
5. be plain JavaScript with a permissive license, at most one dependency and no open security advisory.

Speed decides between parsers that pass, then bundle size. Details: [section 9.2](../designs/detection-model.md#92-reading-files-safely) and [section 10.3](../designs/detection-model.md#103-memory-while-reading-reports).

## Consequences

- The prototype must show with a test that the parser reports a `DOCTYPE` before any entity declared in it is used.
- The candidates are `sax` and `saxes`. If neither passes, the maintainer decides again. flakeverdict does not write its own parser.
- A rejected report is an error of the tool or its input, so the runner's result stands (ADR 0011).
- Two names that become equal after a replacement are ambiguous (ADR 0007).
