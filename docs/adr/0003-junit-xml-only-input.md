# ADR 0003: Accept JUnit XML as the only input format in v0.1.0

- Status: Proposed (resolve in Phase 1)
- Date: 2026-12-21
- Deciders: Maulik Gupta

## Context

Every mainstream runner can emit JUnit XML (Vitest, Jest via jest-junit, pytest, cargo-nextest, Go via gotestsum, Maven Surefire, Playwright). Some also have richer JSON formats, but each is different. JUnit XML carries retry evidence in some dialects (`flakyFailure`, `rerunFailure`).

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| JUnit XML only | One parser, universal, retry markers available | Dialects vary; limited metadata |
| JUnit XML plus runner JSON formats | Richer data | N parsers to maintain before the core is proven |
| A flakehound-specific reporter per runner | Exactly the data we want | Users must change their test setup; slow adoption |

## Decision (proposed)

JUnit XML only, with a dialect layer that maps each runner's conventions onto one result model. Other formats are reconsidered after the evaluation.

## Consequences

Phase 2 must produce real fixtures per dialect. Anything a runner cannot express in JUnit (for example test order) is collected by `flakehound rerun` itself.
