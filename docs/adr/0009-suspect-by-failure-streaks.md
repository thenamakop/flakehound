# ADR 0009: Call a test suspect after three failure streaks

- Status: Accepted
- Date: 2026-12-23
- Deciders: Maulik Gupta

## Context

The project plan called a test suspect if it had at least 10 results, changed its outcome in at least 20% of neighbouring pairs, and had a Wilson interval that excludes 0 and 1. The design review found three problems:

- The Wilson condition is always true for a test with at least one pass and one failure. This was checked for every combination up to 300 results.
- `PPPFFPPPPP` is one bug and its fix, but the rule flags it.
- More data makes the rule worse at finding rare flaky tests. At a failure rate of 5%, it finds 33.5% of them after 10 results and 0.1% after 200.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| Flip rate, as in the plan | Finds very flaky tests early | The three problems above |
| At least 3 separate failure streaks | A bug and its fix make one streak; gets better with more data | Finds less with fewer than about 50 results |
| Check with git whether the test changed | Could rule out real regressions | Must know every language's imports (ADR 0013) |

## Decision

A test is `suspect` when its sample has at least 3 separate failure streaks. All limits below are defaults that Phase 7 adjusts with the benchmark:

| Setting | Default | Used for |
| --- | --- | --- |
| Failure streaks | 3 | `suspect` |
| Failures in a row | 3 | `broken` |
| Smallest failure rate worth finding | 2% | Runs needed |
| Confidence | 95% | Runs needed and all intervals |
| Runs needed, which follows from the two rows above | 149 | Passes in a row for `stable`, expiry of flaky evidence, largest rerun budget |
| Raw window | 200 runs | Everything that uses statistics |

The Wilson interval stays, but only to show how uncertain a failure rate is. There is no single confidence score. Details: [section 4.5](../designs/detection-model.md#45-why-suspect-counts-streaks) and [section 5](../designs/detection-model.md#5-confidence-and-runs-needed).

## Consequences

- At a failure rate of 5%, the rule finds 43.2% of flaky tests after 50 results and 99.7% after 200. These figures assume independent runs.
- Short histories depend on same-commit evidence and `flakeverdict rerun` instead.
- A test that was really broken and fixed three times is also called `suspect`. That is acceptable, because `suspect` excuses nothing.
- The settings `n_min` and `f_min` from the plan no longer exist.
- **Measured on 2026-12-25.** 2, 4 and 5 failure streaks were tried against 3, and the default stays. The cost of a lower number could not be measured, because no healthy test in the benchmark breaks twice. The failures in a row, the failure rate and the confidence were varied and kept too. The raw window was not varied ([evaluation](../EVALUATION.md)).
