# ADR 0003: Accept JUnit XML as the only input format in v0.1.0

- Status: Accepted
- Date: 2026-12-21 (proposed), 2026-12-23 (accepted)
- Deciders: Maulik Gupta

## Context

Every mainstream runner can write JUnit XML: Vitest, Jest through jest-junit, pytest, cargo-nextest, Go through gotestsum, Maven Surefire and Playwright. Some also have richer JSON formats, but each one is different. Some JUnit dialects show retries, for example with `flakyFailure` and `rerunFailure`.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| JUnit XML only | One parser; works with any runner; retry markers in some dialects | Dialects vary; little metadata |
| JUnit XML and runner JSON formats | Richer data | Many parsers to maintain before the core is proven |
| A flakeverdict reporter for each runner | Exactly the data we want | Users must change their test setup, which slows adoption |

## Decision

JUnit XML only, with a dialect layer that maps each runner's conventions to one result model. An unknown runner gets general rules that can cost history but never create a false `flaky`. Details: [section 3](../designs/detection-model.md#3-dialect-mapping).

## Consequences

- Phase 2 needs real reports from every supported runner as fixtures.
- Several runners hide their retries in JUnit XML. The docs recommend runner retries only where the report shows the earlier attempts.
- Other formats are reconsidered after the evaluation in Phase 7.
