# ADR 0013: Leave git mode and the order-dependence hint out of v0.1.0

- Status: Accepted
- Date: 2026-12-23
- Deciders: Maulik Gupta

## Context

The project plan left two features open:

- **Git mode** checks whether a test or its imports changed between two results. Its purpose was to keep real regressions from looking like flakiness.
- **The order-dependence hint** marks a test that fails in the full suite but passes when it runs alone.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| Build both | More detail for the user | Git mode must follow imports in every language; the hint must run single tests in every runner |
| Build them for some runners | Smaller | Results depend on the runner, which is hard to explain |
| Leave both out | A smaller first version | No hint about test order |

## Decision

Both stay out of v0.1.0 and go on the roadmap. Counting failure streaks (ADR 0009) already does most of the work of git mode, because a bug and its fix make only one streak. Details: [section 12.1](../designs/detection-model.md#121-not-in-v010).

## Consequences

- An order-dependent test can still be found as `flaky` or `suspect`. Only the hint about its cause is missing.
- We would revisit git mode if the Phase 7 benchmark shows that real regressions are often called `suspect`.
- **Measured on 2026-12-25.** 0 of 50 regression results were called `suspect` at 200 runs. Each such test has only one breakage, so this is weak evidence ([evaluation](../EVALUATION.md)).
