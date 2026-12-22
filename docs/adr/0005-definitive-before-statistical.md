# ADR 0005: Use definitive same-commit evidence first, statistics second

- Status: Proposed (resolve in Phase 1)
- Date: 2026-12-21
- Deciders: Maulik Gupta

## Context

False positives destroy trust in a flaky-test tool faster than false negatives. A test that passed and failed on the same commit is flaky by definition (assuming the same environment). Statistical signals across commits are weaker, because real regressions and fixes also flip results.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| Definitive rule only | No false positives | Misses flakes that never got rerun on one commit |
| Statistics only (fail rate, flip rate) | Finds more | False positives from regressions and fixes |
| Definitive first, statistical "suspect" second, rerun to confirm | Honest labels; rerun turns suspects into facts | More states to explain |

## Decision (proposed)

Four labels: **flaky** (definitive, same commit and job), **suspect** (statistical: minimum samples, flip rate, Wilson interval excluding 0 and 1), **broken**, **stable**, plus **environment-dependent** when results disagree only across jobs. Only **flaky** can fail a build by default. Suspects are surfaced with the rerun budget needed to decide them.

## Consequences

The evaluation reports precision and recall separately for flaky and suspect. Thresholds (`n_min`, `f_min`) are tuned on the benchmark and documented in the design.
