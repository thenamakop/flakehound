# ADR 0011: Make gating opt-in and turn red green only with proof

- Status: Accepted
- Date: 2026-12-23
- Deciders: Maulik Gupta

## Context

Quarantine lets known flaky tests fail without blocking a build. Every such rule is also a way to hide a regression. A report can be old, a runner can fail for a reason that is not in the report, and a pull request can quarantine its own failure.

The first version of ADR 0005 let `flaky` fail a build by default. That is a decision about gating and not about evidence, so it is made here.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| Fail builds on new flaky tests by default | Visible at once | A new tool that breaks builds gets removed |
| Decide from the report alone | Easy to set up | A crash before the report is written looks like a success |
| Opt-in, and only with proof | Red never turns green by accident | More setup; some quarantined failures stay red |

## Decision

1. **Gating is opt-in.** Nothing in flakeverdict fails a build by default. `gate` is a separate step that the user adds.
2. **Red turns green only with all three proofs:** the runner's own result is known, the report was written after the tests began, and every reported failure has an active quarantine entry.
3. **Quarantine is read from the base commit,** never from the working tree. An entry added in a pull request counts only after it is merged. People write the entries, and each one has an expiry date.
4. **flakeverdict's own errors never change the runner's result.** If `gate` fails internally, it ends with the runner's own exit code.

Details: [section 9.6](../designs/detection-model.md#96-commands-and-settings), [section 11.1](../designs/detection-model.md#111-principles) and [section 11.2](../designs/detection-model.md#112-gate).

## Consequences

- A pull request that only adds a quarantine entry can stay red if that test fails in it. The message explains this.
- If a quarantined test fails and the runner also fails for a reason outside the report, such as a coverage limit, the build turns green. The docs say so and recommend separate steps.
- A `gate` process that is killed from outside turns the step red, because it can't choose its exit code.
- `gate` prevents mistakes. It is not a security barrier: branch protection and required reviews are.
