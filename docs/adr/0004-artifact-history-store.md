# ADR 0004: Keep CI history in workflow artifacts by default

- Status: Proposed (resolve in Phase 1)
- Date: 2026-12-21
- Deciders: Maulik Gupta

## Context

Detection needs history across runs. A server or database means hosting, secrets and cost, which kills adoption for open-source projects. GitHub workflow artifacts persist per run (default retention 90 days, configurable) and can be downloaded by later runs with the workflow token, subject to the current artifact API (to be verified in Phase 5).

## Options considered

| Option | Pros | Cons |
| --- | --- | --- |
| Workflow artifacts, history carried forward run to run | Zero infrastructure; private to the repo | Retention limits; must find "the previous" run; artifact size |
| Actions cache | Simple API | Eviction is not under our control; caches are scoped per branch |
| A dedicated git branch | Durable, inspectable | Needs `contents: write`; noisy history; risky on forks |
| Self-hosted server | Unlimited history, dashboards | Infrastructure, the opposite of the goal |

## Decision (proposed)

Artifacts, one compact NDJSON history per workflow and job key, carried forward from the latest completed run on the base branch, with a size cap and compaction. The history interface stays pluggable so a server store can be added later.

## Consequences

Phase 5 must handle a missing or expired history gracefully, and document retention. Very long histories are compacted to per-test aggregates beyond a window.
