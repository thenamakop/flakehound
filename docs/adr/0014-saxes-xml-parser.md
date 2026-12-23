# ADR 0014: Parse XML with saxes

- Status: Accepted
- Date: 2026-12-23
- Deciders: Maulik Gupta

## Context

ADR 0012 fixed five criteria before any parser was tried, named `sax` and `saxes` as candidates, and said that speed, then bundle size, decides between parsers that pass. A throwaway prototype ran both (`sax` 2.0.0 and `saxes` 6.0.0) on Node 24.21.0. The memory budget is in [section 10.3](../designs/detection-model.md#103-memory-while-reading-reports), and the reading rules are in [section 9.2](../designs/detection-model.md#92-reading-files-safely).

## Results

| Criterion (ADR 0012) | `sax` 2.0.0 | `saxes` 6.0.0 |
| --- | --- | --- |
| 1. Streams, under 150 MB for 10,000 tests in a 100 MB file | Pass: 84 MB | Pass: 91 MB |
| 2. Reports a `DOCTYPE` before anything is expanded, also when split across chunks | Pass | Pass |
| 3. Rejects malformed XML with line and column, never repairs it | **Fail:** accepted 5 of 34 bad inputs | Pass: rejected all 34 |
| 4. Depth and attribute limits stop it while it reads | Pass, built-in options | Pass, with a counter in the adapter |
| 5. Plain JavaScript, permissive license, at most one dependency, no advisory | Pass: BlueOak-1.0.0, no dependency | Pass: ISC, `xmlchars` (MIT) |

`sax` in strict mode accepted `<a x="<"/>`, `<a>]]></a>`, `< a/>` and `<a><!x></a>`, and read `<a>&AMP;</a>` as `&` without saying so.

Advisories were checked on 2026-12-23 with `pnpm audit` and the GitHub advisory database, for `sax`, `saxes` and `xmlchars`.

Speed and size did not decide, because only one parser passed. They are recorded for a later review:

| Report | `sax` | `saxes` |
| --- | --- | --- |
| 10,000 tests, 1.34 MB (median of 3 runs) | 0.04 s | 0.04 s |
| 10,000 tests with logs, 104.19 MB | 0.21 s | 0.48 s |
| 505,000 short tests, 68.73 MB | 0.93 s | 1.38 s |
| Minified bundle (gzip) | 27,932 bytes (9,968) | 28,753 bytes (8,150) |

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| `saxes` 6.0.0 | Strict about well-formed XML | No release since November 2021; no limit options; one unbounded case (below) |
| `sax` 2.0.0 | Faster, built-in limits, no dependency | Accepts malformed XML |
| A parser that builds the whole document (DOM) | Simple to use | Not tried: it keeps the whole file in memory, against criterion 1 |

## Decision

Use `saxes`, pinned to 6.0.0.

## Consequences

The adapter around the parser has to do the following. Each rule needs a test.

- Extend `SaxesParser` in a subclass. On a plain parser, the eighth handler made parsing about nine times slower (0.45 s to 3.95 s on the 104 MB report).
- A subclass is not enough for every handler. Setting a `processinginstruction` handler with `on` as well took the 105 MB report from 0.62 s to 4.9 s, so that check is a method on the subclass's prototype.
- Replace forbidden characters written as references (`&#x1B;`) by overriding `parseEntity`, and raw ones before each `write`. Both are counted. Line and column stay correct. `parseEntity` is internal to the library, which is why the version is pinned.
- Enforce the depth and attribute limits itself.
- Write in pieces of 64 KB, and between them check what `saxes` holds: shorten its text, and reject a report whose names, entity reference or attribute list grow past their limits. These are private fields of the library. A test covers each.
- Listen for text only inside elements whose text is kept. Without a handler, `saxes` does not collect text: a 100 MB `system-out` peaked at 66 MB, against 305 MB with a handler.

`saxes` collects a CDATA section, a comment and an attribute value whether or not anyone listens, and builds them from many small pieces that cost far more memory than their length. Before the adapter shortened them, a 150 MB attribute ended the process. Anything that the parser throws must still end as a rejected report, not as a crash.

The adapter also copies the strings it keeps. A short string cut from a chunk keeps the whole chunk alive: without the copies, 10,000 tests in a 105 MB report peaked at 315 MB instead of about 110 MB.

Revisit this decision if `saxes` gets a security advisory or needs a fix that is not released.
