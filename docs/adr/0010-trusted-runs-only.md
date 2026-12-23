# ADR 0010: Let only trusted runs feed the shared history

- Status: Accepted
- Date: 2026-12-23
- Deciders: Maulik Gupta

## Context

Code in a pull request runs the tests, so it can write any result. If such results entered the shared history, a pull request could make a test look flaky and prepare an excuse for a later regression. A branch name alone proves nothing, because a fork can also have a branch with the default branch's name.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| Every run writes history | Learns fastest | A pull request can plant results |
| A "trusted" flag in the file | Easy to check | Whoever writes the file sets the flag |
| Check the producing run when reading | Can't be forged from inside the file | Needs API requests |

## Decision

A history is used only if the run that uploaded it passes every check. flakeverdict asks GitHub for these facts and never reads them from the file:

1. the event is `push`, `schedule` or `workflow_dispatch`;
2. the branch is the default branch, and the commit is on it now;
3. the head repository is this repository;
4. it is a run of the same workflow.

Pull request runs read the history and never add to it. Their own records are read only by re-runs of the same workflow run. Details: [section 8.3](../designs/detection-model.md#83-which-histories-are-read) and [section 9.7](../designs/detection-model.md#97-what-this-does-not-protect-against).

## Consequences

- Merged code is trusted. A harmful dependency could still upload a false history, and raising `history.generation` resets it.
- A false history can change labels. It can't turn a red build green (ADR 0011).
- History on other CI systems is not shared in v0.1.0, because these checks need GitHub.
