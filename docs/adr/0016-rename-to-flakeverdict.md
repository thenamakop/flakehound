# ADR 0016: The project is named flakeverdict

- Status: Accepted
- Date: 2026-12-24
- Deciders: Maulik Gupta

## Context

The project was named flakehound. Another flaky-test tool that reads JUnit XML already uses that name: on npm, on the GitHub Actions Marketplace and as its command.

Nothing of this project had been published under the name.

## Decision

The project is renamed to flakeverdict: the packages, the command, the Action, the `.flakeverdict/` directory, the environment variables, the artifact names and the pull request comment marker.

## Consequences

- There is no compatibility with the old name.
- The test ids, the report formats and the behaviour described in the [detection model](../designs/detection-model.md#116-pull-requests-and-rerun) are unchanged.
