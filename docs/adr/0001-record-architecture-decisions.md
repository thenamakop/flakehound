# ADR 0001: Record architecture decisions

- Status: Accepted
- Date: 2026-12-21
- Deciders: Maulik Gupta

## Context

flakeverdict makes decisions whose reasons are easy to forget: which XML parser, which statistics, where history lives. Interviewers and contributors ask "why?", and the answer should be written down when the decision is made.

## Decision

Record each significant decision as a short ADR in `docs/adr/`, numbered, using `0000-template.md`. ADRs are immutable once Accepted; a change of mind is a new ADR that supersedes the old one.

## Consequences

Every phase that makes a structural choice adds or updates an ADR. Proposed ADRs are resolved in the Phase 1 design review.
