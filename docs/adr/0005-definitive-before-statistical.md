# ADR 0005: Use same-commit evidence first, statistics second

- Status: Accepted
- Date: 2026-12-21 (proposed), 2026-12-23 (accepted)
- Deciders: Maulik Gupta

## Context

Calling a real regression flaky can ship the regression. Missing a flaky test costs little. When the evidence is unclear, the tool must therefore not say `flaky`.

If a test passed and failed on the same commit, the change under test can't explain the difference. That does not prove that the test is at fault. The tested code can have a bug of its own, such as a race, and a runner outage followed by a passing re-run looks the same. Results from different commits are weaker still, because regressions and fixes also change outcomes.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| Same-commit evidence only | Strongest evidence | Misses tests that were never run twice on one commit |
| Statistics only | Finds more | Regressions and fixes look like flakiness |
| Same-commit evidence first, statistics as a hint | Honest labels; a re-run can settle a hint | More states to explain |

## Decision

1. **Only same-commit evidence makes a test `flaky`.** It comes from runner retries, re-runs of the same commit and `flakeverdict rerun`. The wording is always "the outcome changed on the same code; the cause may be the test, the code it tests or the environment".
2. **Statistics only make a test `suspect`,** which asks for more runs and never counts as a pass.
3. **Too little evidence is a result of its own:** `insufficient data`, shown with the number of runs still needed. A test is `stable` only after enough passes in a row.
4. **Evidence from a pull request stays in that pull request.** It decides the verdict there and never enters the shared history.

One table defines which two results may be compared. Details: [section 2.5](../designs/detection-model.md#25-when-two-results-may-be-compared), [section 4.2](../designs/detection-model.md#42-definitive-evidence) and [section 4.4](../designs/detection-model.md#44-status).

## Consequences

- The evaluation reports precision and recall separately for `flaky` and `suspect`.
- The shared history learns about flaky tests more slowly, because evidence from pull requests is left out.
- A nightly run on the default branch is the cheapest source of same-commit evidence, so the docs recommend one.
- **Corrected on 2026-12-23, the day this was accepted and before it was published.** The first text named only the test and the environment as causes. In [Luo et al. (2014)](https://doi.org/10.1145/2635868.2635920), 24% of the fixes for flaky tests changed the code under test, and 94% of those fixed a bug in it. The rules did not change.
- ADR 0009 sets the statistical rule and its numbers. ADR 0011 decides what may fail a build.
- **Measured on 2026-12-25.** On the seeded benchmark, after 200 runs that include a nightly run, `flaky` found 476 of 550 flaky results and `suspect` alone added 8, all of them flaky. `flaky` was also given to all 80 tests that failed only in four outages ([evaluation](../EVALUATION.md)).
