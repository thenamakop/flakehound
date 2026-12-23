# ADR 0006: Keep a test's status separate from the verdict on one failure

- Status: Accepted
- Date: 2026-12-23
- Deciders: Maulik Gupta

## Context

A developer with a red build asks: is this failure my change? A label such as `flaky` answers a different question: what is this test usually like? A test with a flaky past can also be broken by the current change. With only one label, the old flakiness would hide the new regression.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| One label per test | Simple | An old label can excuse a new failure |
| One label per failure | Answers the developer's question | No view of a test over time, and no ranking |
| A status per test and a verdict per failure | Each question gets its own answer | Two terms to explain |

## Decision

Use two layers. The **status** describes a test from its history. The **verdict** describes one failure in one run. Reports and comments lead with the verdict.

History never excuses a failure. Without evidence from the current commit, the strongest wording is "failing here, has a flaky history", with facts such as "failed 4 of 200 runs". Both that verdict and "already failing on master" need the same failure fingerprint. Details: [section 4.4](../designs/detection-model.md#44-status) and [section 4.7](../designs/detection-model.md#47-verdict).

## Consequences

- flakeverdict never says "probably not your change".
- A new kind of failure in a flaky test is reported as new.
- Statuses are worked out for each environment. "Environment-dependent" is a message next to the status, not a status.
