# ADR 0004: Keep CI history in workflow artifacts

- Status: Accepted
- Date: 2026-12-21 (proposed), 2026-12-23 (accepted)
- Deciders: Maulik Gupta

## Context

Detection needs history across runs. A server or a database means hosting, secrets and cost, which is too much for most open-source projects. GitHub keeps workflow artifacts for each run, and later runs can download them with the workflow token.

Runs overlap. A run that starts before another one finishes can't see its results. In a simulation with 6 runs per hour that each take about 30 minutes after the tests, reading only the latest history lost 60.3% of the run records. Reading the latest 5 lost 0.4%.

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| Workflow artifacts, each run uploads a merged copy | No infrastructure; private to the repository; no locking | Limited retention; storage grows with the number of runs; API request limits |
| Workflow artifacts, read only the latest | Simplest | Loses records when runs overlap |
| Actions cache | Simple API | GitHub decides what is evicted; caches belong to a branch |
| A separate git branch | Durable and easy to inspect | Needs `contents: write`; noisy history; risky with forks |
| A server | Unlimited history and dashboards | Infrastructure, the opposite of the goal |

## Decision

Store one history file per job key in workflow artifacts. Each run reads the last 5 full histories, merges them without duplicates, adds its own record and uploads a new copy. A run that can't read the history uploads only its own record, so it never replaces a good history with an almost empty one. Files have a size limit, and runs older than the newest 200 are reduced to totals per test. Details: [section 8](../designs/detection-model.md#8-history-storage-merging-and-compaction).

## Consequences

- No setup is needed beyond the workflow file and the permission `actions: read`.
- An expired or missing history starts again with a message. It never fails a job.
- API requests are the tightest limit. Projects with a matrix or shards should use one report job.
- Phase 5 checks the artifact API in real runs, including re-runs.
- We would revisit this if the request limit or the storage cost proves too tight in real projects.
