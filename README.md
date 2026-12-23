# flakeverdict

**Find the tests that lie.** flakeverdict reads the JUnit XML your test runner already writes, separates *flaky* tests (pass and fail on the same code) from *broken* ones, tells you how confident it is, and reruns suspects until each one is decided or a limit is reached.

> Status: **pre-alpha, in active development.** Nothing is published yet. The command line works from a clone; the GitHub Action and the HTML report are planned. The [plan](https://github.com/thenamakop/flakeverdict/blob/master/docs/PLAN.md) has the full design and roadmap.

## Why

A flaky test fails for reasons unrelated to the change under test: a race, a timeout, shared state, the order tests ran in. Teams learn to click "re-run" and stop trusting red builds, which defeats the point of CI. Published studies put flaky tests behind roughly 1 in 20 test failures at large companies, and they tend to fail together in clusters that share one root cause.

Most tools for this are hosted services. flakeverdict is open source, needs no server or database, and works with any test runner that can write JUnit XML.

## What it does (planned v0.1.0)

| Capability | How |
| --- | --- |
| Ingest results from any runner | Safe, streaming JUnit XML parser with dialect support for Vitest, Jest, pytest, cargo-nextest, Go (gotestsum), Maven Surefire and Playwright, including retry and `flakyFailure` markers |
| Classify every test | **flaky** (passed and failed on the same commit), **suspect** (statistical evidence across commits), **broken** (fails consistently), **stable** |
| Say how sure it is | Wilson confidence intervals on failure rates and the number of reruns needed to catch a flake of a given rate |
| Confirm locally | `flakeverdict rerun` runs your test command until each test is decided or a limit is reached, and stops early when it can |
| Report on pull requests | A GitHub Action that keeps history in workflow artifacts (no server, no database), writes a job summary and one updatable PR comment |
| Quarantine known flakes | A quarantine file: known-flaky failures stop failing the build, but stay visible and expire |
| Show the history | A single self-contained HTML report with per-test pass/fail timelines and failure clusters |

## How it works

```
 test runner ──► JUnit XML ──► ingest ──► normalized results ──► history (NDJSON)
                                                                     │
                    PR comment ◄── job summary ◄── classify + score ◄┘
                    HTML report ◄──────────────────────┘
                    rerun loop ──► more evidence ──► confirmed / cleared
```

The core rule: if the same test both passed and failed on the same commit, it is flaky. Everything statistical (suspects, confidence, rerun budgets) builds on that, and the [evaluation](https://github.com/thenamakop/flakeverdict/blob/master/docs/PLAN.md#9-evaluation-plan) measures precision and recall on a benchmark of tests with known, seeded flakiness.

## Command line

You need Node 24 or later. `gate`, `quarantine` and the history also need git, 2.38 or later.

Nothing is published yet, so build and install it from a clone:

```sh
pnpm install
pnpm build
cd packages/cli
npm pack
npm install -g ./thenamakop-flakeverdict-0.0.0.tgz
```

The examples come from a project with two packages, `a` and `b`, that each write `junit.xml`:

```sh
npm test --workspaces

# classify what the reports show
flakeverdict analyze packages/a/junit.xml packages/b/junit.xml
flakeverdict analyze "packages/*/junit.xml" --format md --out summary.md

# run the tests again until each one is decided, or a limit is reached
flakeverdict rerun --cmd "npx vitest run --reporter=junit --outputFile={runDir}/junit.xml" --junit "{runDir}/junit.xml" --max-runs 200

flakeverdict doctor packages/a/junit.xml
```

### Known flaky tests

`gate` runs your tests and turns the result green only if every failure is quarantined:

```sh
flakeverdict gate packages/a/junit.xml packages/b/junit.xml --base "$(git rev-parse origin/main)" -- npm test --workspaces
```

`gate` shows a short id for each failure that is not quarantined. Pass that id, and a report that holds the test, to `quarantine add`:

```sh
flakeverdict quarantine add faa04274d57a packages/a/junit.xml --reason "fails every third run" --owner sam --expires 2027-03-31
flakeverdict quarantine list
flakeverdict quarantine remove faa04274d57a
```

In PowerShell, write `'--'` with the quotes, because PowerShell removes a bare `--` before the script that npm installs can see it:

```powershell
flakeverdict gate packages/a/junit.xml packages/b/junit.xml --base $(git rev-parse origin/main) '--' npm test --workspaces
```

* **Name each report file.** If a named file is missing, `gate` does not apply quarantine. A pattern such as `packages/*/junit.xml` can't show that a package crashed before it wrote its report.
* **Keep coverage, lint and other limits in their own steps.** `gate` sees one exit code, so it can't see a second reason for a failure.
* **An entry counts once it is on the base branch.** `gate` takes `.flakeverdict/quarantine.json` from the `--base` commit. An entry in your working tree excuses nothing, so a change can't quarantine its own failures. Merge the entry first, in its own pull request.

The GitHub Action and the HTML report are not built yet.

### Commands, options and exit codes

`flakeverdict --help`:

```text
flakeverdict: find flaky tests in JUnit reports

Usage: flakeverdict <command> [options]

Commands:
  analyze <files or patterns...>   Classify the tests in report files, a history file or both
  rerun --cmd <command> --junit <file>
                                   Run the tests again until each one is decided
  gate <reports...> -- <command>   Run the tests, and let only quarantined failures pass
  quarantine add <id> <reports...> Record a known flaky test (also: remove <id>, list)
  doctor [reports...]              Say why there is no answer yet, or why a name or setting fails
  report                           The HTML report (available in a later version)

analyze:
  --history <file>      Read this history file, and add these reports to it
  --sha <commit>        The commit that was tested (default: git HEAD)
  --dialect <runner>    generic, vitest, jest, pytest, nextest, gotestsum, surefire, playwright
  --max-tests <n>       Reject a report with more tests (default: 1000000)
  --out <file>          Write the result to a file

rerun:
  --cmd <command>       The test command. {runDir} and {runIndex} are replaced, and
                        are also in FLAKEVERDICT_RUN_DIR and FLAKEVERDICT_RUN_INDEX
  --junit <pattern>     The report it writes, with the same placeholders. Can repeat
  --test <id>           A test by its short id. Can repeat (default: the suspects
                        in the history, or else every test)
  --max-runs <n>        Stop after this many runs (default: the largest budget)
  --max-time <time>     Stop the whole call, such as 90s, 5m or 1h (default: 30m)
  --timeout <time>      Stop one run (default: none)
  --confidence <share>  Above 0 and below 1 (default: 0.95)
  --assumed-rate <share>  The failure rate that the budget looks for (default: 0.02)
  --shell <shell>       The shell for the command (default: cmd on Windows, else /bin/sh)
  --history <file>      The local history (default: .flakeverdict/rerun-history.jsonl)
  --sha <commit>        The commit that is tested (default: git HEAD)
  --dialect <runner>    As for analyze
  --out <file>          Write the result to a file

gate:
  -- <command>          Run this command and judge its reports. Quote the whole command
                        if it needs a shell, and in PowerShell write '--'
  --runner-exit <code>  Instead of a command: the exit code of tests that have already run
  --started-at <time>   When those tests began, such as 2026-01-31T12:00:00Z. Without it,
                        quarantine is advice only
  --base <commit>       Read quarantine and config from this commit (a full commit id).
                        On GitHub the event names it. Without one, nothing is quarantined
  --fail-on-new-flaky   Fail when this run shows a flaky test that is not quarantined
  --history <file>      Read it, to say whether a failure is new
  --dialect, --max-tests, --out  As for analyze
  Name each report file, as a/junit.xml b/junit.xml. A named file that is missing keeps
  quarantine out. A pattern, such as packages/*/junit.xml, can't show that one is missing.
  gate exits with the codes below. 0: the build may pass. 1: it must stay or become red.
  If flakeverdict itself fails, gate exits with the exit code of the test command.

quarantine:
  add <id> <reports...>  <id> is the short id that a report shows, and the reports hold the test
    --reason <text>      Why
    --owner <name>       Who looks after it
    --expires <date>     The first day on which the entry no longer counts, as YYYY-MM-DD
  remove <id>
  list
  gate reads .flakeverdict/quarantine.json from the base commit, so an entry counts once merged.

doctor:
  --history <file>      Look at this history. Can repeat
  --dialect, --max-tests, --out  As for analyze
  doctor changes nothing. It exits with 3 if a report, the config or a history is damaged.

report:
  --html <file>         Not available yet: exits with 2

Every command:
  --format <format>     table (default), json or md
  --no-color            No colors in the table
  --quiet               No notes about progress
  --help                This text
  --version             The version

Exit codes:
  0  success
  1  a policy failed (gate: the build must be red)
  2  wrong use of the command line
  3  an input file is missing, damaged or over a limit
  4  rerun stopped with at least one test undecided
  5  flakeverdict itself failed
  130  stopped with Ctrl+C
```

## Runner notes

**pytest-rerunfailures:** its reports don't say why a test was rerun, so flakeverdict treats rerun tests as ambiguous and can't classify them. Turn reruns off for the runs flakeverdict reads, and get evidence from CI job re-runs or `flakeverdict rerun` instead.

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

- [Project plan](https://github.com/thenamakop/flakeverdict/blob/master/docs/PLAN.md)
- [Architecture decision records](https://github.com/thenamakop/flakeverdict/blob/master/docs/adr/)

## License

[MIT](https://github.com/thenamakop/flakeverdict/blob/master/LICENSE) © 2026 Maulik Gupta
