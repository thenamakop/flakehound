# ADR 0008: Treat a mass failure as one event and settle it test by test

- Status: Accepted
- Date: 2026-12-23
- Deciders: Maulik Gupta

## Context

When a database or a runner goes down, many tests fail together and pass on the next attempt. By the same-commit rule in ADR 0005, every one of them would become `flaky`. A commit that really breaks many tests looks the same at first.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| No special rule | Simple | One outage marks dozens of tests as `flaky` |
| Recognize outages by their error messages | Clear for known messages | A test that depends on the network fails with the same messages |
| Settle the whole group at once | Simple | Hides a real regression inside an outage |
| Settle each test in the group by its later results | A regression inside an outage stays visible | The answer needs a later result |

## Decision

A **mass failure** is a run record in which at least max(5, 20% of the tests that ran) failed on their first attempt. Each test in it is settled separately, by results from the same job and system:

| State | When | Effect |
| --- | --- | --- |
| Unsettled | No later result decides | Counts as neither pass nor fail |
| Transient | The test then passed on the same commit | Not evidence of flakiness |
| Confirmed | The test failed again, without a pass in between | Counts as a normal failure |

If the same group fails together in 3 or more workflow runs, it is a group that may share a cause and not a series of outages. Details: [section 4.3](../designs/detection-model.md#43-mass-failures) and [section 7.5](../designs/detection-model.md#75-recurring-mass-failures).

## Consequences

- **Corrected on 2026-12-23, the day this was accepted and before it was published.** The first text said that a recurring group has a shared cause. Failing together suggests one but does not prove it. The rules did not change.
- "Transient" describes a pattern, not a proven cause. A change that adds a race to several tests looks the same, and the message says that the change is not ruled out.
- During an outage that spans several commits, tests show `broken` until they pass again.
- The benchmark in Phase 7 needs an outage category to adjust the numbers 5, 20% and 3.
- **Measured on 2026-12-25.** The benchmark has an outage category, 80 tests that fail only in four outages. The four are identical, so it can't adjust the numbers 5, 20% and 3. With the defaults, all 80 are called `flaky`, as a recurring group ([evaluation](../EVALUATION.md)).
