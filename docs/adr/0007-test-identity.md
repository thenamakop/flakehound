# ADR 0007: Identify a test by three parts and never guess a retry

- Status: Accepted
- Date: 2026-12-23
- Deciders: Maulik Gupta

## Context

Every rule compares results of "the same test". Treating two tests as one can produce a false `flaky`, the expensive mistake. Treating one test as two only splits its history. JUnit has no unique test id, and the same name can appear twice in a report: as a retry, or as two different tests.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| One joined string, such as `suite::name` | Easy to read | Names can contain the separator, so two tests can get the same id |
| Three separate parts: suite, class name and name | No collisions from joining | Less convenient to type |
| Read a repeated id as a retry | Finds more flaky tests | Two tests with one name look like one flaky test |
| Read a repeated id as ambiguous unless something proves a retry | No false `flaky` from equal names | Some tests get no status until they are renamed |

## Decision

1. An id has three parts: `suite`, `classname` and `name`. The dialect layer fills them in for each runner.
2. A repeated id is a retry only with explicit evidence, such as a runner's retry marker or a different run attempt. Otherwise it is **ambiguous**: its failures are shown, and it gets no status.
3. In names, only memory addresses and temporary paths are normalized. Values such as dates and UUIDs are often fixed parameters, so they stay.
4. Renames are handled by an optional alias list. Without an alias, a renamed test starts a new history.

Details: [section 1](../designs/detection-model.md#1-test-identity) and [section 3.5](../designs/detection-model.md#35-repeated-entries).

## Consequences

- Names that contain the current time or a random value build no history until the project adds a pattern. flakeverdict detects such names and suggests one.
- Changing the normalization rules changes ids. Every record therefore stores the version of the rules.
- Suggested commands name a test by a short hash of its id, so text from a report never enters a command.
