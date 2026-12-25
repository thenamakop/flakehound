# flakeverdict

**Find the tests that lie.** flakeverdict reads the JUnit XML your test runner already writes, separates *flaky* tests (pass and fail on the same code) from *broken* ones, tells you how confident it is, and reruns suspects until each one is decided or a limit is reached.

> Status: **pre-alpha, in active development.** Nothing is published yet. The command line works from a clone, and the [GitHub Action](#github-action) by the SHA of a commit. The [plan](https://github.com/thenamakop/flakeverdict/blob/master/docs/PLAN.md) has the full design and roadmap.

## Why

A flaky test fails for reasons unrelated to the change under test: a race, a timeout, shared state, the order tests ran in. Teams learn to click "re-run" and stop trusting red builds, which defeats the point of CI. Google has reported that flaky tests cause 4.56% of its test failures, and Microsoft about 5% for Windows and Dynamics ([both cited by Alshammari et al.](https://par.nsf.gov/servlets/purl/10273428)). They often fail together: in a study of 810 flaky tests in 24 Java projects, 75% belonged to a cluster of tests whose failures co-occur ([Parry et al., 2025](https://eprints.whiterose.ac.uk/id/eprint/236252/1/3756681.3756945.pdf)).

Most tools for this are hosted services. flakeverdict is open source, needs no server or database, and works with any test runner that can write JUnit XML.

## What it does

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

The core rule: if the same test both passed and failed on the same commit, it is flaky. Everything statistical (suspects, confidence, rerun budgets) builds on that, and the [evaluation](https://github.com/thenamakop/flakeverdict/blob/master/docs/EVALUATION.md) measures precision and recall on a benchmark of tests with known, seeded flakiness. On that benchmark, after 200 CI runs that include a nightly run, flakeverdict calls 86.5% of the flaky results `flaky` (476 of 550). Most of the misses are tests that fail only 1% of the time. It accuses no stable, broken, fixed or regression test, but it does call all 80 tests that failed together in four outages `flaky`: precision is 54.3% with those tests and 100.0% without them.

## GitHub Action

The Action runs after your tests. It reads the JUnit XML, keeps a history in workflow artifacts, writes a job summary and keeps one comment on the pull request. It needs no server and no database.

There is no release yet. Use it by the full SHA of a commit: a branch or a tag can be moved to other code later, and the Action is given your workflow token, while a full SHA always names the same code.

For one test job ([docs/examples/single-job.yml](https://github.com/thenamakop/flakeverdict/blob/master/docs/examples/single-job.yml)):

```yaml
# One job runs the tests, so one step does everything.
# Replace <full commit SHA> with the commit of the release that you use.
name: Tests
on:
  push:
    branches: [main]
  pull_request:
  # A nightly run of the same code is what shows that a test is flaky.
  schedule:
    - cron: "17 3 * * *"

permissions:
  contents: read # the code, and the commit of a history on a private repository
  actions: read # earlier histories, and the start of the job
  pull-requests: write # the comment

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
        with:
          persist-credentials: false # the tests need no token in the checkout
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7
        with:
          node-version: 24
      - run: npm ci
      - run: npx vitest run --reporter=default --reporter=junit --outputFile=junit.xml
      # Also after failed tests: those are the runs that say the most.
      - uses: thenamakop/flakeverdict@<full commit SHA>
        if: ${{ !cancelled() }}
        with:
          reports: junit.xml
```

Change `main` to your default branch, because history is only read from runs of that branch, and change the test steps to yours. The nightly run matters: a test that passes one night and fails the next on the same commit is flaky.

Other setups: a [matrix with one report job](https://github.com/thenamakop/flakeverdict/blob/master/docs/examples/matrix.yml), and [quarantine with `gate`](https://github.com/thenamakop/flakeverdict/blob/master/docs/examples/gate.yml). Inputs, outputs, permissions and how history is kept: [docs/github-action.md](https://github.com/thenamakop/flakeverdict/blob/master/docs/github-action.md).

### What you see

The job summary and the comment give a verdict for each failure, and list the flaky tests. These lines are cut from a real pull request comment:

- ` tests/shop.test.js > shop > pays `: ` flaky on this commit `
  - ` failed 2 of 6 runs on master, same failure fingerprint `

| Status | Test | Detail |
| --- | --- | --- |
| flaky | ` tests/shop.test.js > shop > pays ` | failed 3 of 7 runs (15.8% to 75.0%); passed and failed on ` 00b6182 `; about 0.2 min per week (3 lost runs) |
| flaky | ` tests/database.test.js > database > opens a connection ` | failed 2 of 7 runs (8.2% to 64.1%); passed and failed on ` 00b6182 `; about 0.1 min per week (2 lost runs) |

### Limits

* **Use "Re-run failed jobs".** It keeps the first attempt. "Re-run all jobs" makes GitHub delete it, so a test that failed and then passed is not seen.
* **A secret in a test name is stored unmasked** in the history artifact.
* **The `gate` example also runs when a pull request's description is edited.** That runs the tests again and can turn a flaky failure green. Skipping the job is no fix, because GitHub counts a skipped job as passed.
* **A pull request from a fork gets no comment,** only the job summary.
* **In a matrix, use one report job.** A test job that never ran its `collect` step may go unnoticed.
* **Merge queues and pull requests from forks were not tried** on real GitHub.

## The HTML report

One page with what failed, what is flaky and how often, and a pass and fail timeline for each listed test. It needs no server and no network.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/thenamakop/flakeverdict/master/docs/images/report-dark.png">
  <img src="https://raw.githubusercontent.com/thenamakop/flakeverdict/master/docs/images/report-light.png" alt="The HTML report: 1 broken and 11 flaky tests of 640, a filter by name and status, and a table with each listed test's failure count and a timeline of its runs">
</picture>

From a clone or an installed command, with report files, a history, or both. `--history` is only read, so a history downloaded from a workflow artifact is enough:

```sh
flakeverdict report --html report.html --history history.ndjson
```

The page holds failure messages unless `--no-messages` is given, and says so at the top. **Don't publish a page with messages**: they can hold secrets, and nothing masks them there.

In the GitHub Action, set `html-report: true`:

```yaml
      - uses: thenamakop/flakeverdict@<full commit SHA>
        if: ${{ !cancelled() }}
        with:
          reports: junit.xml
          html-report: true
```

The run then also uploads the page, and the job summary links to it. It holds test names and no failure messages: [details](https://github.com/thenamakop/flakeverdict/blob/master/docs/github-action.md#the-html-report).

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

### Leaving quarantined tests out of the run

`gate` runs every test and excuses the quarantined failures. cargo-nextest and pytest can also skip them:

```sh
# cargo-nextest: the file is one filterset expression
flakeverdict quarantine export --format nextest --out quarantine.filter --base "$(git rev-parse origin/main)"
cargo nextest run -E "$(cat quarantine.filter)"

# pytest: the file is a small plugin. Keep it in the project root and run from there
flakeverdict quarantine export --format pytest --out quarantine_deselect.py --base "$(git rev-parse origin/main)"
python -m pytest -p quarantine_deselect
```

With `tests::checkout` quarantined, of two tests, the cargo-nextest file holds this, and the run leaves the test out:

```text
not ((binary_id(=shop) & test(=tests::checkout)))

    Starting 1 test across 1 binary (1 test skipped)
        PASS [   0.018s] (1/1) shop tests::search
     Summary [   0.018s] 1 test run: 1 passed, 1 skipped
```

The same for `test_checkout` with pytest:

```text
test_shop.py .                                                           [100%]

======================= 1 passed, 1 deselected in 0.04s =======================
```

* **On a pull request, give `--base`.** Without it the list is read from the working tree, so a change could leave out the very test that it breaks. A skipped test tells nothing: prefer `gate` where you can.
* **Exact names only.** An entry that the runner's syntax can't name exactly is reported and its test still runs. pytest needs the file of each test, which its reports hold with `junit_family=xunit1`.
* **A removed test binary stops cargo-nextest** ("operator didn't match any binary IDs"). `flakeverdict quarantine remove <id>` fixes it. An entry for a removed test in a binary that is still there does nothing.
* **Only active entries.** Run the export before each test run, so that an expired entry stops counting.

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
  quarantine add <id> <reports...> Record a known flaky test (also: remove <id>, list, export)
  doctor [reports...]              Say why there is no answer yet, or why a name or setting fails
  report [files...] --html <file>  Write the result as one HTML page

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
  export                 Write the active entries as a list that a runner leaves out
    --format <runner>    nextest or pytest
    --out <file>         For pytest a module name such as quarantine_deselect.py
    --base <commit>      Read the list from this commit, as gate does. Use it on pull requests
    Run pytest from the folder that holds the file: python -m pytest -p quarantine_deselect
    Run nextest with: cargo nextest run -E "$(cat <file>)"
  gate reads .flakeverdict/quarantine.json from the base commit, so an entry counts once merged.

doctor:
  --history <file>      Look at this history. Can repeat
  --dialect, --max-tests, --out  As for analyze
  doctor changes nothing. It exits with 3 if a report, the config or a history is damaged.

report:
  --html <file>         The page to write. It needs no network to open
  --history <file>      Read this history file. It is not changed
  --no-messages         Leave out failure messages, for a page that others can read
  --sha, --dialect, --max-tests  As for analyze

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

**pytest-rerunfailures:** its reports don't say why a test was rerun, so flakeverdict treats rerun tests as ambiguous and can't classify them. Turn reruns off for the runs flakeverdict reads, and get evidence from CI job re-runs ("Re-run failed jobs" on GitHub) or `flakeverdict rerun` instead.

## Roadmap

| Phase | Deliverable | Status |
| --- | --- | --- |
| 0 | Workspace, CI, repository hygiene | Done |
| 1 | Reviewed detection-model design and decisions | Done |
| 2 | Safe, streaming, dialect-aware JUnit ingestion | Done |
| 3 | Detection engine with explicit confidence | Done |
| 4 | CLI: analyze, rerun, gate, quarantine | Done |
| 5 | GitHub Action with artifact-based history | Done |
| 6 | HTML report and quarantine gate | Done |
| 7 | Evaluation on a seeded benchmark, plus dogfooding | Planned |
| 8 | Documentation, demo and v0.1.0 release candidate | Planned |

## Design documents

- [Project plan](https://github.com/thenamakop/flakeverdict/blob/master/docs/PLAN.md)
- [Architecture decision records](https://github.com/thenamakop/flakeverdict/blob/master/docs/adr/)

## License

[MIT](https://github.com/thenamakop/flakeverdict/blob/master/LICENSE) © 2026 Maulik Gupta
