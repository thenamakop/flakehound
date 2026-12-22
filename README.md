# flakehound

**Find the tests that lie.** flakehound reads the JUnit XML your test runner already writes, separates *flaky* tests (pass and fail on the same code) from *broken* ones, tells you how confident it is, and reruns suspects until it knows.

> Status: **pre-alpha, in active development.** Nothing is published yet. This README describes the planned v0.1.0; the [plan](docs/PLAN.md) has the full design and roadmap.

## Why

A flaky test fails for reasons unrelated to the change under test: a race, a timeout, shared state, the order tests ran in. Teams learn to click "re-run" and stop trusting red builds, which defeats the point of CI. Published studies put flaky tests behind roughly 1 in 20 test failures at large companies, and they tend to fail together in clusters that share one root cause.

Most tooling for this is a hosted service. flakehound is a small, open-source, zero-infrastructure alternative that works with any test runner that can emit JUnit XML.

## What it does (planned v0.1.0)

| Capability | How |
| --- | --- |
| Ingest results from any runner | Safe, streaming JUnit XML parser with dialect support for Vitest, Jest, pytest, cargo-nextest, Go (gotestsum), Maven Surefire and Playwright, including retry and `flakyFailure` markers |
| Classify every test | **flaky** (passed and failed on the same commit), **suspect** (statistical evidence across commits), **broken** (fails consistently), **stable** |
| Say how sure it is | Wilson confidence intervals on failure rates and the number of reruns needed to catch a flake of a given rate |
| Confirm locally | `flakehound rerun` runs your test command until each suspect is confirmed or cleared, with early stopping |
| Report on pull requests | A GitHub Action that keeps history in workflow artifacts (no server, no database), writes a job summary and one updatable PR comment |
| Stop the bleeding | A quarantine file: known-flaky failures stop failing the build, but stay visible and expire |
| Show the picture | A single self-contained HTML report with per-test pass/fail timelines and failure clusters |

## How it works

```
 test runner ──► JUnit XML ──► ingest ──► normalized results ──► history (NDJSON)
                                                                     │
                    PR comment ◄── job summary ◄── classify + score ◄┘
                    HTML report ◄──────────────────────┘
                    rerun loop ──► more evidence ──► confirmed / cleared
```

The core rule is simple and hard to argue with: if the same test both passed and failed on the same commit, it is flaky. Everything statistical (suspects, confidence, rerun budgets) builds on top of that, and the [evaluation](docs/PLAN.md#9-evaluation-plan) measures precision and recall on a benchmark of tests with known, seeded flakiness.

## Planned usage

CLI:

```sh
npm i -g @thenamakop/flakehound

# classify results from one or more runs
flakehound analyze "reports/**/*.xml"

# rerun a command until every suspect is confirmed or cleared (95% confidence)
flakehound rerun --cmd "pnpm vitest run --reporter=junit --outputFile={runDir}/junit.xml" \
  --junit "{runDir}/junit.xml" --max-runs 60
```

GitHub Action:

```yaml
- uses: thenamakop/flakehound@v0
  if: always()
  with:
    junit-paths: "reports/**/*.xml"
```

## Runner notes

**pytest-rerunfailures:** its reports don't say why a test was rerun, so flakehound treats rerun tests as ambiguous and can't classify them. Turn reruns off for the runs flakehound reads, and get evidence from CI job re-runs or `flakehound rerun` instead.

## Roadmap

| Phase | Deliverable |
| --- | --- |
| 0 | Workspace, CI, repository hygiene |
| 1 | Reviewed detection-model design and decisions |
| 2 | Safe, streaming, dialect-aware JUnit ingestion |
| 3 | Detection engine with explicit confidence |
| 4 | CLI: analyze, rerun, gate, quarantine |
| 5 | GitHub Action with artifact-based history |
| 6 | HTML report and quarantine gate |
| 7 | Evaluation on a seeded benchmark, plus dogfooding |
| 8 | Documentation, demo and v0.1.0 release candidate |

## Design documents

- [Project plan](docs/PLAN.md)
- [Architecture decision records](docs/adr/)

## License

[MIT](LICENSE) © 2026 Maulik Gupta
