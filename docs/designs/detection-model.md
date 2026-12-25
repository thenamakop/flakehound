# Detection and data model

* **Status:** Reviewed and accepted
* **Date:** 2026-12-23

## Overview

flakeverdict reads JUnit XML from any test runner and helps a developer with a red build answer one question: is this failure my change?

It answers in two layers:

* **Status** describes a test from its history: flaky, suspect, broken, stable, or insufficient data.
* **Verdict** describes one failure in one run: new failure on this PR, failing here with a flaky history, failed together and passed on re-run, flaky on this commit, or already failing on master.

One rule outranks the others. Calling a real regression flaky can ship the regression, while missing a flake costs little. When the evidence is unclear, flakeverdict says so and does not say `flaky`.

This document replaces sections 5 and 6 of the project plan, and section 7 where it differs (section 12). Numbers marked *tunable* are defaults. Phase 7 varied seven of them on the benchmark and kept all seven: 3 failure streaks, 3 failures in a row, a smallest failure rate of 2%, a confidence of 95%, and the numbers 5, 20% and 3 for mass failures ([evaluation](../EVALUATION.md)). No tried value was clearly better, which does not show that these are the best ones. The benchmark could not judge the numbers 5, 20% and 3, because its four outages are identical and it has no group of truly flaky tests that fail together. It could not measure what a lower number of streaks costs, because no healthy test in it breaks twice. The other *tunable* numbers were not varied.

## 1. Test identity

### 1.1 Why it matters

Every later rule compares results of "the same test". Two mistakes are possible, and they cost different amounts:

* **Two tests treated as one.** One passes, the other fails, and together they look like one flaky test. This is a false `flaky`, the expensive mistake.
* **One test treated as two.** Its history is split, and flakeverdict learns more slowly. This is the cheap mistake.

The rules below prefer the cheap mistake.

### 1.2 The id

A test id has three parts: `suite`, `classname` and `name`. The dialect layer (section 3) fills them in for each runner. If a runner keeps a distinguishing value somewhere else, such as a browser project name, the dialect layer adds it to `suite`.

The parts are stored separately. The lookup key is the JSON text of the three-element array, for example `["unit","src/cart.test.ts","adds an item"]`. Joining the parts with a separator such as `::` is not safe, because test names can contain the separator and two different tests could then produce the same key.

The source file is stored next to the id when it is known, but it is not part of the id.

### 1.3 Normalization

Each part goes through these steps, in this order:

1. **Paths.** Where the dialect says a part is a file path, `\` becomes `/` and the checkout directory is removed from the front. This gives a test the same id on Windows and Linux. Stray whitespace is removed first, so that it can't hide the checkout directory. Test names are never treated as paths.
2. **Text.** Convert to Unicode NFC, collapse each run of whitespace into one space, and trim.
3. **Repository rules.** Apply the optional `identity.normalize` patterns from `.flakeverdict/config.json`, in the order written.
4. **Built-in rules.** Replace memory addresses and temporary paths. Names use a much shorter list than failure fingerprints, as the table below shows.
5. **Length.** Cut a part longer than 1,000 characters (*tunable*) and add a hash of the full text, so two long names that differ only at the end stay different.

Where a part holds nested suites, the steps apply to each suite's name, and the joined text is cut again. A name with more than 30 combining marks in a row is not converted to NFC in step 2, because that would take quadratic time. No real text has such a run.

| Built-in rule | Matches | Becomes | Names | Failure fingerprints |
| --- | --- | --- | --- | --- |
| Memory address | `0x` and 9 to 16 hexadecimal digits (any number of digits in fingerprints) | `<addr>` | yes | yes |
| Temporary path | Paths under `/tmp`, `/var/tmp`, `/var/folders`, or a Windows `Temp` directory | `<tmp>` | yes | yes |
| UUID | 8-4-4-4-12 hexadecimal digits | `<uuid>` | no | yes |
| Timestamp | An ISO 8601 date with a time | `<time>` | no | yes |
| Other paths, line numbers, numbers | See section 7 | See section 7 | no | yes |

A temporary path is not looked for right after `>`, such as after a replaced address. This way, normalizing an id a second time changes nothing with the built-in rules.

The two lists differ because the values mean different things in each place. In a test name, a timestamp or UUID is often a fixed parameter, as in date-parsing tests, and replacing it would merge different tests. In a failure message, the same value is almost always noise.

| Name in the report | Name in the id | Why |
| --- | --- | --- |
| `test_tz[2024-03-10T02:30:00Z]` | `test_tz[2024-03-10T02:30:00Z]` | Fixed parameter, kept |
| `test_tz[2024-11-03T01:30:00Z]` | `test_tz[2024-11-03T01:30:00Z]` | A different test, so a different id |
| `test_repr[<Foo object at 0x7f3a1c2b4d90>]` | `test_repr[<Foo object at <addr>>]` | The address changes every run, and the id doesn't |
| `test_mask[0xFFFFFFFF]` | `test_mask[0xFFFFFFFF]` | A 32-bit constant, kept |
| `test_x[1]` | `test_x[1]` | Ordinary parameter, kept |

The address rule starts at 9 digits so that 32-bit constants keep their value.

**Known costs.**

* A name that contains the current time or a random UUID gets a new id on every run, so it builds no history until the repository adds a `normalize` pattern. The unstable-name warning (section 1.6) suggests one.
* Two tests that differ only in a constant of 9 or more hexadecimal digits, such as `0xDEADBEEFCAFE`, are merged and become ambiguous (section 1.5). The warning names the rule that merged them.
* Memory addresses of 8 digits or fewer, as on 32-bit platforms, are not recognized.

Changing the rules changes ids. Each run record therefore stores the version of the built-in rules and a hash of the repository rules. When these differ from the current ones, flakeverdict warns that affected tests start with a fresh history.

### 1.4 What counts as a retry

Two results for one id are attempts of the same test only when there is explicit evidence:

| Evidence | Example |
| --- | --- |
| A runner retry marker | A `flakyFailure` element inside a passing test |
| Different CI attempts | The same run id with `run_attempt` 1 and 2 |
| Different CI runs of the same commit | A push run and a nightly run |
| Different rerun iterations | Iterations 3 and 4 of one `flakeverdict rerun` |

A dialect may treat repeated entries as retries only if the runner documents that it writes retries that way. Section 3 lists any dialect that does.

### 1.5 Ambiguous identity

An id is **ambiguous** when it appears more than once in the same run id, attempt and job key without the evidence above. All report files and all shards of that job count together.

**A skip next to a result.** A skip is not an appearance: many sharded suites list the tests that a shard did not select as skipped. It can still hide two tests under one id, when each shard skips the other one's, or when an alias (section 1.7) joins a test to one that still exists and is skipped. So in a run attempt where an id has a skip in one place and a result in another, that attempt gives **no definitive evidence** for the id, not even from a retry. Its results still count for status and the sample.

Once an id is ambiguous in any run in the raw window, it is ambiguous for the whole window in that environment. The current run counts, so a test that is ambiguous in it gets no status in its report. Checking only the affected run is not enough. Suppose tests A and B share an id, a filter runs only A in one run, and only B in the next run of the same commit. If A passes and B fails, the pair looks like one flaky test.

For an ambiguous id:

* Failures are shown, labelled "ambiguous identity", with the number of results that share the id.
* It gets no status and no verdict, and is never called flaky.
* Records that collide (section 2.6) follow the rules there instead.
* A failure still counts as a failure. A quarantine entry for an ambiguous id does not apply, because it would also hide the other test. `gate` prints a warning that says so.
* The summary lists ambiguous ids with a count and, where known, the source files.

### 1.6 Unstable names

Some names contain a value that changes every run and that the built-in rules do not recognize, such as `order 1734870000 is saved`. Each run then creates a new id, and none of them builds a history.

flakeverdict groups ids into **families**. A family has the same `suite` and `classname`, and the same `name` after two changes: everything from the first `[` or `(` is removed, and the failure-fingerprint rules replace the volatile values that are left. Here every number is replaced, including the short ones that fingerprints keep, so `user 17 logs in` and `user 18 logs in` are one family. In the example, the family is `order <n> is saved`. Families are used only for this check and never as an id.

A family is flagged as an unstable name when, across the last 10 runs, it has more than 20 ids that appear in exactly one run, and those ids are spread over at least 3 runs (all *tunable*). The spread keeps a new test with 25 parameters from being flagged on its first run.

A single test with a random name adds only one new id per run, so it never reaches 20. A second trigger covers it: a family is also flagged when it appears in at least 5 of the last 10 runs and none of its ids appears in more than one run (*tunable*).

The summary and `flakeverdict doctor` then show the family, a few sample names and a suggested `identity.normalize` pattern. Nothing is changed automatically.

Names that differ in ordinary words, such as `creates user Asha` and `creates user Ben`, are not detected.

### 1.7 Renames

A renamed test starts with a fresh history, and its old id ages out at compaction. To keep the history, add an alias from the old id to the new one:

```json
{
  "identity": {
    "normalize": [{ "pattern": "order \\d+", "replace": "order <n>" }],
    "aliases": [
      {
        "from": ["unit", "src/cart.test.ts", "adds item"],
        "to": ["unit", "src/cart.test.ts", "adds an item"]
      }
    ]
  }
}
```

Aliases are applied in memory when results are compared, and never when results are stored. Records and old counts keep the original id. A chain of aliases is followed to its end. A loop is a configuration error that names the ids involved. If both the old and the new id appear in the same run, the result is ambiguous under section 1.5.

Most projects need neither setting.

## 2. Result and run model

### 2.1 From report files to history

```text
report files ──► dialect layer ──► test results ──► run record ──► analysis
(one job)        (section 3)       (in memory)      (immutable)    (status, verdict)
                                                        │
                                                        └──► history (section 8)
```

One call of flakeverdict reads all the report files of one job and produces one **run record**. A project with several report files in a job should pass them all to one call.

| Term | Meaning |
| --- | --- |
| Attempt | One execution of one test, including a runner's retries |
| Run | One CI workflow run, as seen by one job. Its re-runs and shards count as the same run |
| Run attempt | The CI's own number for a re-run of that run |
| Iteration | One execution of the command by `flakeverdict rerun`. A record of a `rerun` call keeps it in the `runAttempt` field |
| Job key | Workflow, job and environment together |
| Run record | Everything one job reported in one run attempt |

### 2.2 Test results

```ts
type Outcome = "passed" | "failed" | "error" | "skipped";

interface Failure {
  fingerprint: string;         // section 7
  message: string;             // at most 64 KB; in memory only, see 2.4
}

type Attempt =
  | { outcome: "passed"; durationMs: number | null }
  | { outcome: "failed" | "error"; durationMs: number | null; failure: Failure }
  | { outcome: "skipped" };

type TestResult =
  | { kind: "single"; id: TestId; file: string | null; attempts: [Attempt, ...Attempt[]]; reported: Outcome }
  | { kind: "ambiguous"; id: TestId; files: string[]; results: Attempt[] };
```

* Attempts are in the order they ran, as far as the report shows it.
* `reported` is what the runner decided. It is usually the outcome of the last attempt, but not always: cargo-nextest can be set to fail a test that passed on retry. `gate` uses `reported`, so a test the runner failed is never treated as passed.
* A test that failed and then passed on a runner retry has two attempts: `failed`, then `passed`.
* `failed` and `error` stay separate for display. Every rule in this document treats both as a **failure**.
* `skipped` is neither a pass nor a failure. It never counts as a run of the test.
* `ambiguous` holds results that share an id without retry evidence (section 1.5). They have no order and no final outcome.

### 2.3 Run identity

```ts
interface RunKey {
  runId: string;               // CI run id, or a random id for one rerun call
  runAttempt: number;          // CI run attempt, or the rerun iteration
  jobKey: { workflow: string | null; job: string | null; environment: string };
  shard: string | null;
}
```

**Environment.** The user passes `environment: ${{ toJSON(matrix) }}`. flakeverdict removes the shard keys, sorts the remaining keys and uses the resulting JSON text. Without the input, or if nothing is left after removal, it uses the operating system and architecture.

**Workflow and job.** `workflow` is the file path in `GITHUB_WORKFLOW_REF`, without the repository and the ref. `job` is `GITHUB_JOB`, which is the job's id in the file and not its display name. Renaming the file or the job id, or changing a matrix value, gives a new job key and a new history (section 8.8).

**Shard.** The shard is the text of the removed keys: `shard`, `shardIndex`, `shardTotal`, `split`, `partition` and `node_index`. Shards of one job share a job key, so their evidence is pooled. `shardTotal` is on the list because it says how many shards there are, and going from 4 to 5 shards should not start a new history.

**Workflow.** Because the workflow is part of the job key, a nightly run only adds evidence to the same history when `schedule` is a trigger of the existing test workflow. A separate nightly workflow has its own history. In a public repository, GitHub [turns off scheduled runs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) after 60 days without repository activity, and flakeverdict's docs say so.

### 2.4 Run record

```ts
interface RunRecord {
  v: 1;
  recordId: string;            // random, created once; `analyze` makes it from the reports, so that the same reports count once, and uses it as the run id too
  key: RunKey;
  source: "ci" | "local";
  commit: { sha: string; from: "checkout" | "ci-variable" | "flag" } | null;
  localChanges: { diffHash: string } | null;     // set when the tree was dirty
  platform: { os: string; arch: string };
  drift: { runnerImage: string | null; fingerprint: string | null };
  startedAt: string;           // ISO 8601, UTC
  jobDurationMs: number | null;
  testTimeMs: number | null;   // sum of the test times in the report
  runProblems: number;         // entries that are not tests (section 3.6)
  idRules: { builtin: number; repository: string };   // section 1.3
  fingerprintRules: number;    // section 7.2
  tests:
    | { kind: "reported"; testList: string; rows: Row[] }
    | { kind: "none"; reason: "no-report" | "empty-report" | "unreadable-report" };
}

type Row =
  | { test: number; kind: "attempts"; attempts: StoredAttempt[]; reported: Outcome }
  | { test: number; kind: "skipped" }
  | { test: number; kind: "ambiguous"; outcomes: StoredAttempt[] };

interface StoredAttempt { outcome: Outcome; fingerprint: string | null; durationMs: number | null }
```

**Commit.** `commit` is the commit that was really checked out, read with `git rev-parse HEAD`. If that fails, `GITHUB_SHA` is used. `GITHUB_SHA` alone is not enough: on a pull request it is a merge commit, which is wrong when the workflow checks out the head of the pull request instead. On the command line, `--sha` sets the commit.

**Drift.** Two values are recorded where they exist: the runner image version, and the optional `environment-fingerprint` input. The input takes any text, such as a hash of the resolved dependencies. The Ubuntu images set the image version as `ImageVersion`. Phase 5 checks Windows and macOS.

**Passes are not stored one by one.** `testList` names a sorted list of every id in the report, including skipped ones. Lists are stored once and shared by all records that ran the same tests. `test` is a position in that list. A row exists only for a test with at least one failure, a skip, or an ambiguous id. Every test on the list without a row passed on its first attempt.

This keeps counts honest. Merging histories is a union of whole records, and the window drops whole records, so a pass is never counted twice and leaves the count when its run leaves the window.

**What is left out on purpose:**

* **Failure messages.** They can contain secrets, and GitHub documents masking for logs and job summaries only, not for files in an artifact (section 9.4). The record holds only fingerprint hashes. Reports and pull request comments show message text from the current run's report files only.
* **A "trusted" flag.** Whoever writes a record could set it. Trust is decided when a record is read, from the event, branch, head repository and commit of the workflow run that produced it (sections 8 and 9).
* **Durations of tests that passed first time.** Only attempts in a row keep a duration, because the impact score needs the time of retries (section 6).

**When there are no results.** If tests never ran or the report is missing, the record has `kind: "none"`. No test gets a pass or a failure from it. If the runner itself disappears, flakeverdict does not run either, so there is no record at all. The Action can only find that gap later through the CI's API.

### 2.5 When two results may be compared

This table is the only route to definitive evidence. Rows are checked from top to bottom, and the first match applies.

| The two results | Use |
| --- | --- |
| Either is ambiguous, or comes from colliding records (section 2.6) | Never compared |
| Same report, with a runner retry marker or repeated entries that section 3.5 accepts | Definitive |
| Two iterations of one `flakeverdict rerun` call | Definitive |
| Either is local | Never compared across calls, or with CI |
| Either commit is unknown, or the commits differ | Statistics only (section 4) |
| Same commit, workflow and job, different environment | Environment-dependent check only, never flaky |
| Same commit and job key, but a different operating system, architecture or `diffHash`. One side with local changes and one without also counts as different | Statistics only |
| Same commit and job key, and a drift value recorded on both sides differs | Statistics only, with the fact "outcome changed together with the runner image or environment" |
| Same commit and job key, different run id or run attempt | Definitive. Adds "drift not checked" if a drift value is missing |
| Anything else | Statistics only |

The operating system, the architecture and the local changes are compared because the `environment` input replaces the default environment. With only a Node version in the input, a pass on Linux and a failure on macOS would otherwise look like the same setup. `localChanges` covers tracked files only.

The report shows the fact only for a test with no pair that can be compared. With one, the test is `flaky` and the image is not the explanation.

Pull request runs test a merge commit, so their results never share a commit with a run on the default branch.

### 2.6 Colliding records

Two records **collide** when they have the same `runId`, `runAttempt` and `jobKey`, the same `shard` or none on either side, and different `recordId`s. The usual cause is a matrix job without the `environment` input: the Node 22 and Node 24 jobs look like one job that ran twice.

Two records with the same `recordId` are copies of one record, and one is dropped.

For colliding records:

* **One collision is enough for the whole raw window,** and the current run counts. No record of that job key is compared, for flakiness or anything else, and none adds to a status. Checking only the colliding records is not enough: if one of two matrix jobs is cancelled, its partner leaves a record that looks normal but may come from the other environment.
* Their failures are still shown, and still count as failures.
* flakeverdict prints a warning with the fix:

```text
2 result sets from job "test" in run 1658821493 (attempt 1) look identical.
flakeverdict can't tell which environment each came from, so it ignored them for history.
Fix: add this input to the flakeverdict step:
    environment: ${{ toJSON(matrix) }}
If this job calls flakeverdict more than once, pass all report files to one call instead.
```

**Cost.** Until the input is added, such a project builds no history, and its tests show "insufficient data". Adding it changes the job key, so a clean history starts at once. A collision is visible only once both records can be read, so the first run may not show the warning. The quickstart example therefore includes the `environment` line.

**Could the input fill itself in?** Not settled, so Phase 5 checks it with a real matrix run. An input default of `${{ toJSON(matrix) }}` in `action.yml` would remove the setup step. GitHub's [metadata syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/metadata-syntax#inputsinput_iddefault) page describes a default only as a string, and the [context availability](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability) table lists workflow keys but not action metadata. The runner's own [schema](https://github.com/actions/runner/blob/main/src/Runner.Worker/action_yaml.json) does allow `matrix` there. It works: in a real run (24 December 2026) the default held the matrix as JSON. The default is **not in `action.yml` yet**: adding it changes the job key, and with it the history, of every matrix job that sets no input. A job without a matrix would send `null`, which counts as no input.

**For Phase 5.** Artifact names must be unique within a run. The history artifact name must therefore differ for every matrix job even when the input is missing, so that a collision causes a warning and never a failed upload.

### 2.7 Example

A 4-test job on its first attempt. One test failed and then passed on a runner retry, one was skipped, and two passed. The suite is `cart`, the tests in `cart.test.ts` are `adds`, `checkout`, `empties` and `gifts`, and the failed attempt said `expected 500 to be 200` with the type `AssertionError`:

```json
{
  "v": 1,
  "recordId": "6f0c1b1e-6a55-4f0e-9a0e-0d8a5b8f2c11",
  "key": {
    "runId": "1658821493",
    "runAttempt": 1,
    "jobKey": { "workflow": ".github/workflows/ci.yml", "job": "test", "environment": "{\"node\":\"24\"}" },
    "shard": "{\"shardIndex\":2,\"shardTotal\":4}"
  },
  "source": "ci",
  "commit": { "sha": "ffac537e6cbbf934b08745a378932722df287a53", "from": "checkout" },
  "localChanges": null,
  "platform": { "os": "Linux", "arch": "X64" },
  "drift": { "runnerImage": "20261214.1", "fingerprint": null },
  "startedAt": "2026-12-22T14:03:11Z",
  "jobDurationMs": 184000,
  "testTimeMs": 151200,
  "runProblems": 0,
  "idRules": { "builtin": 1, "repository": "none" },
  "fingerprintRules": 1,
  "tests": {
    "kind": "reported",
    "testList": "eba1e3510b565597",
    "rows": [
      { "test": 1, "kind": "attempts", "attempts": [
        { "outcome": "failed", "fingerprint": "2e0d0188532dae50", "durationMs": 5020 },
        { "outcome": "passed", "fingerprint": null, "durationMs": 310 }
      ], "reported": "passed" },
      { "test": 3, "kind": "skipped" }
    ]
  }
}
```

Tests 0 and 2 have no row, so they passed. Test 1 is definitive evidence from this record alone.

### 2.8 Rules that must always hold

These become property-based tests in Phase 3:

1. An id appears once in a test list, and at most one row points to it.
2. Every `attempts` row has at least one failure. A test that passed on its first attempt never has a row.
3. Passes, failures, skips and ambiguous ids add up to the length of the test list.
4. Merging a history with itself changes nothing, and the order of merging does not matter as long as nothing is compacted in between. With compaction in between, a record can be lost but is never counted twice (section 8.4).
5. A stored record is never changed. Corrections happen when records are read.

## 3. Dialect mapping

### 3.1 What a dialect does

Runners agree on the JUnit element names and little else. A **dialect** turns one runner's report into the test results of section 2. It decides four things:

1. which values form `suite`, `classname` and `name`;
2. which part, if any, is a file path;
3. which elements are attempts of the same test;
4. which entries are not tests at all.

The facts below come from each project's documentation and reporter source on its development branch, read on 2026-12-22. The latest releases that day were Vitest 5.1.2, jest-junit 17.0.0, pytest 9.2.0, pytest-rerunfailures 16.7, cargo-nextest 0.9.154, gotestsum 1.13.0, Maven Surefire 3.7.0 and Playwright 1.66.1. Phase 2 checked the rows in 3.2, 3.3 and 3.6 against reports written by the real tools, on 2026-12-23. The reports and their commands are in `packages/core/test/fixtures/`.

### 3.2 Identity by runner

| Runner | `suite` | `classname` | `name` | Path part |
| --- | --- | --- | --- | --- |
| [Vitest](https://github.com/vitest-dev/vitest/blob/main/packages/vitest/src/node/reporters/junit.ts) | Suite name (the file path) | File path | Describe titles and test title, joined with ` > ` | `suite`, `classname` |
| [Jest (jest-junit)](https://github.com/jest-community/jest-junit#readme) | `file` attribute if present, otherwise the suite name (the first describe title) | Describe titles and test title | Same as `classname` | `file` |
| [pytest](https://github.com/pytest-dev/pytest/blob/main/src/_pytest/junitxml.py) | Suite name (`pytest`) | Dotted module and class | Function name and parameters | none |
| [cargo-nextest](https://github.com/nextest-rs/nextest/blob/main/site/src/docs/machine-readable/junit.md) | Test binary id | Test binary id | Test path | none |
| [Go (gotestsum)](https://github.com/gotestyourself/gotestsum/blob/main/internal/junitxml/report.go) | Package | Package | Test name, with subtests after `/` | none |
| [Maven Surefire](https://maven.apache.org/surefire/maven-surefire-plugin/examples/rerun-failing-tests.html) | Test class | Test class | Method name and parameters | none |
| [Playwright](https://github.com/microsoft/playwright/blob/main/packages/playwright/src/reporters/junit.ts) | Suite name (the file) and `hostname` (the browser project) | File | Describe titles and test title, joined with ` › ` | `suite`, `classname` |
| Generic | Names of all enclosing suites, outermost first | As written | As written | none |

Three details matter:

* **`hostname` is used for Playwright only.** Playwright writes the project name there. Without it, the same test in Chromium and Firefox would share an id. Other runners write the machine name, which changes from run to run.
* **Jest reports have no file path by default.** Two files that both contain `utils > works` produce the same id and become ambiguous. The setup guide recommends `addFileAttribute: "true"`.
* **A Jest test outside every `describe` has the suite name `undefined`.** Its `classname` and `name` also start with a space. Such tests in two files collide without `addFileAttribute`.
* **Vitest leaves out its project name by default.** One file run in two projects becomes ambiguous. The setup guide recommends a `suiteNameTemplate` that includes `{displayName}`.

### 3.3 Retries by runner

| Runner | How a retried test appears | Can flakeverdict see it? |
| --- | --- | --- |
| cargo-nextest | `flakyFailure` or `flakyError` if it passed in the end; `rerunFailure` or `rerunError` if not | Yes |
| Maven Surefire | The same four elements, when `rerunFailingTestsCount` is above 0 | Yes |
| Playwright | The same four elements, but only with `includeRetries: true` | Only with that option. By default, a test that failed and then passed looks like a plain pass |
| Go (gotestsum) | Separate entries with the same name, one per execution | See section 3.5 |
| Vitest | Only the final result | **No** |
| Jest | Only the final result | **No** |
| pytest with pytest-rerunfailures | One extra entry per rerun, with the same name and no failure element. The last entry has the result | **No.** The earlier failures are not written. The repeated id is ambiguous (section 1.5) and is never read as attempts |

**What the setup guide recommends.** Turn on runner retries only where the report shows the earlier attempts: cargo-nextest, Maven Surefire, gotestsum, and Playwright with `includeRetries: true`. For Vitest, Jest and pytest, use job re-runs, the nightly run and `flakeverdict rerun` instead. On GitHub Actions the re-run must be "Re-run failed jobs": "Re-run all jobs" removes what the earlier attempt uploaded (section 8.3).

The guide also carries a warning: **retries that are already turned on in Vitest, Jest or pytest hide flaky tests from flakeverdict.** The test fails, passes on retry, and the report shows a pass. `doctor` can't detect this from a Vitest or Jest report.

Real reports showed that Vitest's retry option and `jest.retryTimes` leave no trace. pytest-rerunfailures does: a rerun test appears more than once, and the suite's `tests` attribute is smaller than the number of entries. The entries look like passes, so a test that fails on every rerun is ambiguous too, not broken.

**The repeats stay ambiguous.** An empty entry normally means a pass, so reading the repeats as attempts would label tests `flaky` falsely. When a pytest report shows this pattern, `doctor` says that pytest-rerunfailures hides the earlier failures, and to get evidence from job re-runs or `flakeverdict rerun` instead.

### 3.4 Reading attempts

These rules apply to every dialect, including the generic one:

| The test case contains | Attempts | `reported` |
| --- | --- | --- |
| No failure, error, skip or retry element | One pass | passed |
| `skipped` | One skip | skipped |
| One or more `failure` or `error` elements | **One** failed attempt | failed |
| `flakyFailure` or `flakyError` only | One failure per element, then a pass | passed |
| `failure` or `error`, plus `rerunFailure` or `rerunError` | The main failure, then one failure per rerun element | failed |
| `failure`, plus `flakyFailure` or `flakyError` | One failure per flaky element, then a pass | **failed** |
| Any other mix | One failed attempt, with a warning | failed |

* **Several `failure` elements are not retries.** Vitest and Jest write one per failed assertion. The fingerprint comes from the first.
* **A pass that the runner fails.** cargo-nextest writes `failure` and `flakyFailure` together when it is set to fail flaky tests. The evidence is definitive, and the test still counts as failed.
* `failed` and `error` keep the type the runner wrote.

### 3.5 Repeated entries

A repeated id is ambiguous (section 1.5) unless its dialect has a rule here.

**pytest: a failure and an error for one test.** When a test fails and its cleanup also fails, pytest writes two entries with the same name: one with `failure`, one with `error`. This exact pair in one report is read as one failed attempt. Both halves are failures, so the pair can never look flaky.

**Go: one entry per execution.** gotestsum writes a separate entry for each execution when it re-runs failed tests, and `go test -count=2` does the same. Nothing marks them as retries. Go does guarantee that names are unique within a package: the [testing package](https://pkg.go.dev/testing) documents a unique name for every subtest, with a number added when needed, and the compiler rejects two functions with the same name. A repeated name in one package entry is therefore the same test.

Repeated entries count as attempts only when all of these hold:

* the report is confidently identified as gotestsum's, or the user set `dialect: gotestsum`;
* the entries are in the same `testsuite` element (one package) of the same report.

Otherwise the usual rule applies, and the id is ambiguous. The same name in two reports stays ambiguous, because the reports may come from builds with different tags.

Attempts are kept in document order. gotestsum writes failures first, then skips, then passes, so this is not the order they ran in. Because the report doesn't show the runner's decision, `reported` is failed if any entry failed.

The order matters for the sample (section 4.1), which uses first attempts. With `go test -count=10`, a test that fails 5% of the time has a failure in about 40% of the runs, and that failure is always listed first. The rule is therefore:

* **At least one failure and two or more passes:** the test was repeated on purpose, because gotestsum stops re-running a test after its first pass. The entries are definitive evidence but add no result to the sample. No failure rate is shown, only the number of runs with a failure.
* **Anything else** adds one result to the sample: failed if any entry failed, otherwise passed.

`-count=2` with one failure and one pass looks exactly like a retry and is read as one. The opposite also happens: gotestsum re-runs each failing subtest on its own, so when two subtests of one test fail and then pass, their parent has one failure and two passes. It is then read as a repeated test. It keeps its evidence and only loses one result in the sample.

### 3.6 Entries that are not tests

Some runners report a problem outside any test as if it were a test case:

| Runner | Entry | Meaning |
| --- | --- | --- |
| Vitest | Suite `vitest unhandled errors` | An error outside any test |
| Vitest | An entry named after a file or a describe block | The file failed to load, or a hook failed |
| Jest | `classname` is `Test suite failed to run` | The file failed to load. Written only with `reportTestSuiteErrors: "true"` |
| Jest | Name starts with `Test execution failure`, after a leading space | An `afterAll` hook failed. A failed `beforeAll` is not written this way (see below) |
| pytest | Error message `collection failure`, or `classname` `pytest` with name `internal` | A file could not be collected, or pytest itself failed |
| Go | `TestMain` | The package failed outside its tests |
| cargo-nextest | Suite starts with `@setup-script:` | A setup script |
| Any | A `failure`, `error` or retry element directly in a `testsuite` or `testsuites` element | A failure that belongs to no test case. It takes the enclosing suite's name, if there is one |

Vitest writes the entry of a failed hook after every test of its file and names it after the block: the whole title of an outermost block, and the inner title alone of a nested one. A failed entry with the title of any block in its file, at any level, is therefore treated as a hook. A title that holds ` > ` more than 7 times is not found this way. A test can have the same name. Such an entry is a test when a test that passed or was skipped comes after it. If none does, the two can't be told apart, and flakeverdict reads it as a failed hook: the build stays red and nothing is claimed about a test.

An entry of a kind in this table that has no failure or error, such as a setup script that passed, has nothing to show. flakeverdict counts these in the report's counts and does not warn about them. An entry that no row names, such as a `skipped` element outside a test case, is of an unknown kind. flakeverdict ignores it and says how many there were in one warning for each report file.

Some failed setup hooks are not in that table, because the runner writes them as a failed test. flakeverdict reads them as tests:

| Runner | A failed setup hook or fixture appears as |
| --- | --- |
| Jest | `beforeAll`: a `failure` on the test in the block |
| Playwright | `beforeAll` or `afterAll`: an `error` on the test in the block |
| Maven Surefire | `@BeforeAll`: an `error` on a test called `initializationError` |
| pytest | A fixture: an `error` on the test that used it |

The reports behind this table have one test in each block, so what a longer block shows is not checked.

The entries in the table are **run problems**. They are shown, and they count as failures for `gate`. They have no id, no status and no verdict, and are never called flaky. They are left out of the number of tests that ran, which section 4 uses for mass failures.

### 3.7 Choosing the dialect

Reports do not name the runner that wrote them. flakeverdict looks for signs that only one runner writes, set from real reports:

| Dialect | Sign |
| --- | --- |
| `vitest` | The root is `testsuites` with `name="vitest tests"` |
| `jest` | The root is `testsuites` with `name="jest tests"` |
| `pytest` | The root is `testsuites` with `name="pytest tests"` |
| `nextest` | The root is `testsuites` with a `uuid` attribute |
| `gotestsum` | A `go.version` property before the first test |
| `surefire` | The root's `xsi:noNamespaceSchemaLocation` ends with `surefire-test-report.xsd` |
| `playwright` | The root is `testsuites` with an empty `id` and an empty `name` |

The root names of Vitest, Jest and pytest can be changed in their settings. Such a report matches no sign.

If no sign matches, or two dialects match, the generic dialect is used. It understands the retry elements in section 3.4 but has none of the exceptions in 3.2, 3.5 and 3.6. The result is fewer histories and more ambiguous ids, never a false `flaky`. A `dialect` option sets the runner by hand, and `doctor` shows which dialect was chosen for each file and why.

### 3.8 When the report and the runner disagree

A runner can fail although its report has no failure:

* cargo-nextest with `flaky-fail-status = "success"`;
* Maven Surefire with `failOnFlakeCount`;
* Jest, when a file fails to load and `reportTestSuiteErrors` is off;
* Playwright, when a file fails to load or global setup fails: the report is empty;
* any crash or coverage limit outside the tests.

If `gate` looked only at the report, it would turn such a red build green, which must never happen. `gate` therefore takes the runner's own result as an input, with the rules in section 11.

### 3.9 Recommended settings

| Runner | Setting | Why |
| --- | --- | --- |
| Jest | `addFileAttribute: "true"` | Gives tests in different files different ids |
| Jest | `reportTestSuiteErrors: "true"` | Shows files that failed to load |
| Vitest with several projects | `suiteNameTemplate` with `{displayName}` | Keeps projects apart |
| Playwright | `includeRetries: true` | Makes retries visible |
| cargo-nextest | A `junit` path in the CI profile | Turns the report on |

Changing one of these settings can change ids, and those tests then start with a fresh history.

## 4. Classification rules

### 4.1 Observations

An **observation** is one outcome of one test in one environment. Statuses are worked out separately for each test and job key, from the trusted records in the raw window, ordered by start time, then run id, then run attempt.

Some results are left out first:

* skips;
* ambiguous ids and colliding records (sections 1.5 and 2.6);
* run problems (section 3.6);
* failures in an unsettled or transient mass failure (section 4.3).

Two views of the same records are used:

| View | What it contains | Used for |
| --- | --- | --- |
| **Evidence** | Every attempt | Definitive evidence |
| **Sample** | Only the first attempt of each test, and only from run attempt 1. Section 3.5 has the rule for repeated Go tests | Failure rates, streaks, `suspect`, `broken` and `stable` |

The sample leaves out retries because they happen only after a failure. Counting them would distort the failure rate. In `flakeverdict rerun`, every iteration is a planned repeat, so every iteration counts.

### 4.2 Definitive evidence

A test has definitive evidence when two results that section 2.5 calls definitive include at least one pass and at least one failure. The wording is always: "the outcome changed on the same code; the cause may be the test, the code it tests or the environment".

Published definitions use the same idea. [Luo et al. (2014)](https://doi.org/10.1145/2635868.2635920) call a test flaky when its "outcome is non-deterministic with respect to a given software version", and [Google (2016)](https://testing.googleblog.com/2016/05/flaky-tests-at-google-and-how-we.html) when it has "both a passing and a failing result with the same code". This design's wording names the tested code as a cause for a reason: in the first study, 24% of the fixes for flaky tests changed the code under test, and 94% of those fixed a bug in it. Neither definition requires the same environment. The stricter comparison rules in section 2.5 are this design's own choice.

The evidence expires once the test passes *N* times in a row in the sample after it. *N* is the runs-needed number from section 5: 149 at the defaults of p = 0.02 and c = 0.95. Any failure starts the count again.

### 4.3 Mass failures

A **mass failure** is one record in which the number of tests whose first attempt failed is at least

```text
max(5, 20% of the tests that ran)
```

Tests that ran are those that passed or failed. Skips and run problems don't count. Each shard is checked on its own, because each shard has its own machine.

A mass failure is **unsettled**, **transient** or **confirmed**. Each failed test in it is settled separately, by all results of that test with the same job key, operating system, architecture and `diffHash`. A pass on Linux says nothing about a failure on Windows.

| Results of that test | The failure is |
| --- | --- |
| It passed on the same commit in the same record or a later one, such as a runner retry or a re-run | **Transient**. It is not evidence and not in the sample |
| It has not passed on that commit since, and it failed in another record without passing there: a re-run, another run of the commit, or a later commit without a pass in between | **Confirmed**. It counts as a normal failure |
| Anything else | **Unsettled**. It counts as neither pass nor fail |

**A failed runner retry is not a second failure.** It runs seconds later, while the outage may still be going on. Only another record counts. The result can change when a new record arrives: if a re-run during the outage fails too and a third attempt passes, the failures become transient.

**A later failure confirms a break only if the test did not pass in between.** Otherwise any failure months later would turn an old outage into a confirmed failure. The same holds the other way round: a failure from before a pass on the same commit confirms no failure after it. If one outage spans several commits and nobody re-runs them, the tests do show `broken` until they pass again. A commit that really breaks many tests looks exactly the same, and hiding that would be the worse mistake.

Settling each test separately handles mixed cases. If an outage hits a run that also has a real regression, the regression fails again and counts, while the other tests are cleared.

**A pass before the failure does not clear it.** If a certificate expires and breaks 40 tests on an unchanged commit, they passed earlier and fail in every run from then on. That is a confirmed failure.

**Transient describes a pattern, not a proven cause.** A change that adds a race to 8 tests looks the same: they fail together and pass on re-run. The text for users says so (section 4.7), and it shows how often the same group has failed together in the raw window, including near-total failures.

A job that failed before any test ran is shown as "no tests ran: a broken build or an outage". It has no test results, so it changes no status.

**Which rule wins.** Tests in a mass failure that pass on a runner retry follow this section and are not called "flaky on this commit". Inside one `flakeverdict rerun` call this section does not apply, because the runs are planned repeats on one machine (section 5.5).

**Recurring groups.** If the same group of tests fails together in 3 or more workflow runs, it is a **recurring group** that may share a cause, not a series of outages. The failures that also have a pass on the same commit then count as definitive evidence, instead of being cleared as transient. Re-runs of one workflow run count once: an author who re-runs a job twice during one outage would otherwise turn the whole group flaky. Section 7.5 defines when two groups are the same.

**Near-total failures never count toward a recurring group.** When a runner dies, every test fails, so three outages always produce the same group: the whole suite. A mass failure in which at least 80% of the tests that ran failed is therefore left out of this rule. The cost is that a small suite sharing one broken fixture keeps showing transient mass failures instead of a recurring group.

The numbers 5, 20%, 3 and 80% are options (*tunable*).

### 4.4 Status

The first rule that matches decides the status:

| Order | Status | Rule |
| --- | --- | --- |
| 1 | **broken** | The last *k* = 3 results in the sample are failures (*tunable*), and the test has not passed since: no record from the first of them onward has a pass on one of their commits or on a later commit |
| 2 | **stable** | The last *N* results in the sample are passes, and there is no definitive evidence that has not expired |
| 3 | **flaky** | There is definitive evidence that has not expired |
| 4 | **suspect** | The sample has at least 3 separate failure streaks (*tunable*) |
| 5 | **insufficient data** | Everything else |

* **Broken comes before flaky** because a flaky test can also break. Showing `broken` keeps the regression visible, and the earlier flaky evidence is shown next to it.
* **An earlier pass does not block `broken`.** When a certificate expires, a test that passed on a commit in the morning fails on it from then on. A pass after the failures started does block it, because the test can still pass. This includes passes that add nothing to the sample, such as those of a Go test repeated on purpose. Commits are ordered by their first record, so a re-run of an older commit, from before the break, does not block it.
* **Stable needs no fresh evidence against it.** Re-runs are not in the sample, so without this condition a test could be called `stable` right after it failed in a re-run.
* **Stable is a measured claim.** It means "if this test fails at random, it very likely does so less than 2% of the time". It never means "not flaky".
* **Suspect is never treated as a pass.** It comes with the number of runs needed and a suggested `flakeverdict rerun` command.

**What users see.** Most tests in a new project have no failures and too few runs, so listing each one would bury the report under thousands of rows. Tests are therefore shown like this:

| Test | Shown as |
| --- | --- |
| No failure in the raw window | Never listed one by one. One line counts them: "N tests with no failures seen; M of them with enough runs to call stable" |
| At least one failure that counts, status `insufficient data` | Its own row: "n passes in a row so far, N needed" |
| `broken`, `flaky` or `suspect` | Its own row |
| Failures only inside transient mass failures | Not listed. Each mass failure is one line with its number of tests |
| Only skipped | Counted in one line |

A skip is not a failure, so it never gives a test its own row.

### 4.5 Why suspect counts streaks

This is a deliberate change from section 6.2 of the project plan. The plan calls a test suspect when it has at least 10 results, its outcome flips in at least 20% of neighbouring pairs, and the Wilson interval for its failure rate excludes 0 and 1. This design uses at least 3 separate failure streaks instead, counted per environment and inside the raw window. The 3 is *tunable*.

The plan's rule has three problems:

1. **The Wilson condition does nothing.** The interval excludes 0 and 1 for every test with at least one pass and one failure. This was checked for every combination up to 300 results.
2. **It flags an ordinary regression.** `PPPFFPPPPP` is one bug and its fix. It has 2 flips in 9 pairs, a rate of 0.22, so it would be suspect.
3. **More data makes it worse at finding rare flakes.** The flip rate settles near 2p(1 − p), which stays under 0.2 for any test that fails less than about 11% of the time.

A **failure streak** is an unbroken series of failures. A bug and its fix make one streak however long the bug lasts. A flaky test makes many short ones.

The table below gives the chance that a test which fails at random with probability p is called suspect after n results. It assumes that runs are independent and that p does not change. Real flaky tests often fail in bunches, which makes fewer streaks, so Phase 7 measures the real rates.

| p | Rule | n = 10 | n = 20 | n = 50 | n = 100 | n = 200 |
| --- | --- | --- | --- | --- | --- | --- |
| 0.01 | Plan | 7.7% | 1.2% | 0.0% | 0.0% | 0.0% |
| 0.01 | 3 streaks | 0.0% | 0.1% | 1.2% | 7.6% | 31.8% |
| 0.02 | Plan | 14.9% | 4.4% | 0.2% | 0.0% | 0.0% |
| 0.02 | 3 streaks | 0.0% | 0.5% | 7.1% | 31.2% | 75.9% |
| 0.05 | Plan | 33.5% | 20.6% | 6.6% | 1.3% | 0.1% |
| 0.05 | 3 streaks | 0.6% | 5.7% | 43.2% | 87.3% | 99.7% |
| 0.10 | Plan | 56.4% | 51.1% | 44.2% | 38.3% | 31.5% |
| 0.10 | 3 streaks | 3.5% | 26.0% | 86.9% | 99.8% | 100.0% |
| 0.20 | Plan | 82.1% | 87.0% | 94.7% | 98.6% | 99.9% |
| 0.20 | 3 streaks | 17.7% | 70.9% | 99.8% | 100.0% | 100.0% |

**What this costs.** With fewer than about 50 results, the streak rule finds less than the plan's rule. Finding flakes early is not its job: retry markers, re-runs of the same commit and `flakeverdict rerun` cover short histories. A test that was really broken and fixed three times in the window is also called suspect. That is acceptable, because `suspect` asks for more runs and excuses nothing.

A minimum number of results is no longer needed, because three separate streaks already need at least five results. The Wilson interval is still used, to show how uncertain a failure rate is (section 5).

### 4.6 Environment-dependent tests

This check compares environments of the same workflow and job. It looks at the last 3 commits (*tunable*) on which the test ran in both environments. With fewer than 3 there is no result.

A test is **environment-dependent** when it failed every time in one environment and passed every time in the others on those commits. The message gives the counts: "fails on windows-latest: 3 of 3; passes elsewhere: 0 of 6 failed".

The check adds a message and never sets a status. The rules in section 4.4 decide that, and they usually give `broken` in the failing environment. A test that fails only sometimes, and only on Windows, is simply `flaky` or `suspect` there, because status is worked out per environment.

If each system has its own job, such as `test-linux` and `test-windows`, the jobs are never compared.

### 4.7 Verdict

Each test with a failure in the current run gets a verdict. The first match applies. "Default branch" means the trusted history for the same job key.

| Order | Condition | Verdict |
| --- | --- | --- |
| 1 | Its failure is part of a transient mass failure | **Failed together, passed on re-run**: "an outage or an intermittent fault; this change is not ruled out" |
| 2 | It has definitive evidence on this commit, from this run or its re-runs | **Flaky on this commit** |
| 3 | Its status is `broken` on the default branch, with the same failure fingerprint | **Already failing on master** (shown with the real branch name) |
| 4 | Its failure is part of an unsettled mass failure | **Unsettled mass failure**: "a real break or an outage; re-run to tell" |
| 5 | It has unexpired definitive evidence in history, with the same failure fingerprint | **Failing here, has a flaky history** |
| 6 | Anything else | **New failure on this PR** ("New failure" outside pull requests) |

Ambiguous ids, colliding records and run problems get no verdict and are listed separately.

* **A verdict never changes the build result.** Every failure stays red unless section 11 allows a quarantine entry to apply.
* **Facts from history are shown with the verdict,** without a conclusion: "failed 4 of 200 runs on master, same failure fingerprint". For a suspect test, or one that failed only in the latest run on master, the verdict stays "new failure" and the fact is listed. Where the latest failure on master has the same fingerprint, the words are not "new failure", which would contradict that fact, but "failed on master before with the same failure". The verdict itself, its code in the report and the rules do not change.
* **A different fingerprint is treated as new.** If a test is broken on master for one reason and fails here for another, the verdict is "new failure on this PR", with the fact "already failing on master with a different failure". The same holds for flaky tests: "flaky before, but with a different failure". This keeps a new bug from hiding behind an old one.
* **Which fingerprints are compared.** For `broken`, the latest failure in the sample. For flaky evidence, any failure that is part of the evidence. If the current run has several failed attempts, each of them must match.

### 4.8 Worked examples

`P` is a pass and `F` a failure, oldest first, on the default branch and with no definitive evidence unless stated.

| History | Status | Why |
| --- | --- | --- |
| `PPPFFPPPPP` | insufficient data | One streak; 5 passes in a row so far, 149 needed |
| `PPPPPPPFFF` | broken | The last 3 failed |
| `FFFFFPPPPP` | insufficient data | One streak, then fixed |
| 200 results, 3 single failures far apart, 47 passes since the last | suspect | Three streaks |
| 149 passes | stable | No failure in the last 149 |
| 149 passes, then a re-run of the last commit fails | flaky | Definitive evidence comes from the re-run |
| On one commit: a pass, then 4 runs that fail | broken | The pass came before the failures |
| 60 passes; on one commit the push run failed and the nightly run passed; 20 passes since | flaky | Definitive evidence, 20 of 149 passes toward expiry |
| The same, then `FFF` on three new commits | broken | Broken comes first; the flaky evidence is shown too |

| Failure in a pull request run | Verdict |
| --- | --- |
| Fails, then passes on a cargo-nextest retry, and is not part of a mass failure | Flaky on this commit |
| Fails, and the test has flaky evidence from last week with the same fingerprint | Failing here, has a flaky history |
| Fails with a new fingerprint, and the test has flaky evidence from last week | New failure on this PR. The flaky history is listed as a fact |
| The same, then passes when the job is re-run | Flaky on this commit |
| Fails, and is broken on master with the same fingerprint | Already failing on master |

**An outage that contains one real regression.** A pull request breaks `checkout > applies discount`. During its test job, the database also goes down for a minute.

1. The first attempt runs 100 tests, and 40 fail. The limit is max(5, 20% of 100) = 20, so this is a mass failure. All 40 get the verdict "unsettled mass failure": "a real break or an outage; re-run to tell".
2. The author re-runs the job. 39 of the 40 pass on the same commit. Their failures were transient. They are not evidence of flakiness and change no status.
3. `checkout > applies discount` fails again, so its failures are real. Its verdict becomes "new failure on this PR".

If the runner also retries each test 3 times during the outage, nothing changes: the failed retries belong to the same record.

The report shows one line for the mass failure and one row for the regression. Settling the group as a whole would have hidden the regression or reported 40 problems.

## 5. Confidence and runs needed

### 5.1 No single confidence score

flakeverdict never shows one "confidence: 87%" number. It has three kinds of evidence, and each supports a different claim:

| Evidence | What may be claimed | How it is shown |
| --- | --- | --- |
| Definitive (section 4.2) | The outcome changed on the same code | "Definitive", with the two runs. No percentage |
| A failure count from history | A range for the failure rate | "Failed 4 of 200 runs (2.0%; 95% interval 0.8% to 5.0%)" |
| Only passes, or only failures | A limit on the failure rate | "No failure in 149 runs: fails less than 2% of the time, at 95% confidence" |

Two settings control the numbers: *p* = 0.02, the smallest failure rate worth finding, and *c* = 0.95, the confidence (both *tunable*).

### 5.2 Runs needed

To see at least one failure of a test that fails with probability p per run, with confidence c, the number of runs is:

```text
N = ceil( ln(1 − c) / ln(1 − p) )
```

| p (failure rate per run) | c = 0.90 | c = 0.95 | c = 0.99 |
| --- | --- | --- | --- |
| 0.20 | 11 | 14 | 21 |
| 0.10 | 22 | 29 | 44 |
| 0.05 | 45 | 59 | 90 |
| 0.02 | 114 | 149 | 228 |
| 0.01 | 230 | 299 | 459 |

At the defaults N is 149. The same N is used in three places, so they can't disagree: the passes in a row that make a test `stable`, the passes in a row that expire definitive evidence, and the largest rerun budget.

If the settings give an N larger than the raw window of 200 runs, the window grows to N. If the size cap (section 8) then keeps fewer than N runs, no test can become `stable`, and `doctor` says so.

### 5.3 A test with passes and failures

The range is the Wilson score interval ([Wilson, 1927](https://doi.org/10.1080/01621459.1927.10502953), p. 211) for k failures in n runs, with observed rate p̂ = k/n. z is 1.96 for c = 0.95:

```text
center = (p̂ + z²/(2n)) / (1 + z²/n)
half   = z · sqrt( p̂(1 − p̂)/n + z²/(4n²) ) / (1 + z²/n)
```

| Failures | Runs | Observed rate | Interval |
| --- | --- | --- | --- |
| 1 | 10 | 10.0% | 1.8% to 40.4% |
| 3 | 20 | 15.0% | 5.2% to 36.0% |
| 10 | 100 | 10.0% | 5.5% to 17.4% |
| 4 | 200 | 2.0% | 0.8% to 5.0% |
| 0 | 50 | 0.0% | 0.0% to 7.1% |

With 10 runs the range is so wide that the rate means little. That is the reason to show the range and not only the rate.

[Brown, Cai and DasGupta (2001)](https://doi.org/10.1214/ss/1009213286) compared several intervals and recommend this one, or the Jeffreys interval, for small samples. They also found that it is less reliable when the true rate is very close to 0 or 1. The range for a very rare flake is therefore approximate.

**The interval describes a test. It never decides a status.** Section 4 decides statuses by definitive evidence and by counting streaks. The two fit together because they answer different questions: streaks ask "does this look random?", and the interval asks "if it is random, how often does it fail?".

The interval is therefore shown only for `flaky` and `suspect` tests, and only when no failure streak in the window has *k* = 3 or more failures. A long streak suggests a real bug, and mixing its failures into a rate would describe neither the bug nor the flake. In that case only the count is shown: "failed 9 of 200 runs, 7 of them in a row".

### 5.4 A test with only passes or only failures

For n passes and no failure, the failure rate is below this limit, with confidence c:

```text
limit = 1 − (1 − c)^(1/n)
```

This is the runs-needed formula solved for p, so a `stable` claim always matches N. The Wilson interval must not be used here, because it answers a two-sided question and gives a different number:

| Passes in a row | One-sided bound | Upper end of the Wilson interval |
| --- | --- | --- |
| 10 | 25.9% | 27.8% |
| 50 | 5.8% | 7.1% |
| 149 | 2.0% | 2.5% |
| 200 | 1.5% | 1.9% |

If both were used, a test could be called "below 2%" in one place and "up to 2.5%" in another.

For n failures and no pass, the same reasoning gives the lowest likely failure rate, (1 − c)^(1/n):

| Failures in a row | Fails at least |
| --- | --- |
| 3 | 36.8% |
| 5 | 54.9% |
| 14 | 80.7% |

Three failures in a row, the rule for `broken`, only show that a test fails at least about 37% of the time. So `broken` can be wrong for a very flaky test. That is accepted, because `broken` excuses nothing, and one later pass on the same commit corrects it.

### 5.5 `flakeverdict rerun`

Each selected test is decided separately, and `rerun` stops when all are decided. In this section, a run is one iteration:

| What happened | Result | When |
| --- | --- | --- |
| At least one pass and one failure | **Flaky**, definitive | At once |
| No failure | **Not reproduced here**: "fails less than x% of the time on this machine, at 95% confidence" | After the test's budget |
| No pass | **Fails every time here** | After 14 runs, the number needed to see one pass if the test passed 20% of the time (*tunable*) |
| Stopped before any of the above | **Undecided**, with the runs so far and the limit they support | At the time limit, at `--max-runs`, or when the user stops it |

The command also gets the two values as the environment variables `FLAKEVERDICT_RUN_INDEX` and `FLAKEVERDICT_RUN_DIR`.

**Budget.** For a test with failures in history, the budget uses the low end of its interval as p, because planning with the observed rate would often stop too soon. The budget is never more than N:

| History | Low end of the interval | Budget |
| --- | --- | --- |
| 3 of 20 | 5.2% | 56 |
| 10 of 100 | 5.5% | 53 |
| 4 of 200 | 0.8% | 149 |

A test with no usable history gets N runs. The counts come from the sample in section 4.1.

**Time limit.** A full budget can take hours for a slow test, so a rerun is limited by time as well as by runs:

| Option | Limits | Default |
| --- | --- | --- |
| `--max-time` | The whole rerun | `30m` (*tunable*) |
| `--max-runs` | The number of runs | The largest budget among the selected tests |
| `--timeout` | One run | None; `--max-time` still applies |

After the first run, `rerun` prints an estimate:

```text
about 43 s per run; the full budget of 149 runs would take about 1 h 47 min
--max-time is 30 min, so about 41 runs will fit
```

The first run is often slower than the rest because caches are empty, so the estimate is updated from the median as runs finish.

No new run starts if it is not expected to finish within the limit. A run that is still going at the limit is stopped, and its results are thrown away. A run stopped by `--timeout` is reported as "run 12 timed out". It counts as neither a pass nor a failure for any test, because the report can't show which test was stuck.

At the end, `rerun` says what was decided and what was not:

```text
3 tests decided, 1 undecided after 41 runs in 30 min
  undecided: checkout > applies discount
    no failure in 41 runs: fails less than 7.0% of the time here, at 95% confidence
    to finish: 108 more runs, about 1 h 17 min
```

**Exit code.** `rerun` exits with **4** when at least one selected test is undecided. The project plan uses 0 (success), 1 (policy failure), 2 (usage error) and 3 (unreadable input), so 4 is new. When every test is decided, the exit code is 0 whatever the results were, unless the user asked for a policy that fails. In a CI step, code 4 makes the step fail, so the docs show how to allow it.

* **Stopping early is safe here.** One pass and one failure on the same code is proof, however many runs it took. The other two results stop at a number fixed in advance.
* **No failure rate is reported from a rerun that stopped at the first failure,** because stopping there makes the rate look too high. The output says "failed on run 7".
* **"Not reproduced here" is not "stable".** A test that fails only under CI load may never fail on a laptop. The result changes no status, and local results never enter shared history.

### 5.6 What the numbers assume

* **Runs are independent, and the failure rate stays the same.** Failures that come in bunches, such as a slow service for an afternoon, make every range here too narrow.
* **Each number is about one test.** Out of 100 tests that really fail 2% of the time, about 5 will still pass 149 times in a row.
* **Evidence can expire while a test is still flaky:**

| p | Chance |
| --- | --- |
| 0.01 | 22.4% |
| 0.02 | 4.9% |
| 0.05 | 0.0% |

This is the chance that a flaky test passes one given stretch of 149 runs and loses its label. Over a long history there are many such stretches, so a rare flake will lose its label at some point. The same holds for becoming `stable`. For p = 0.01 the chance is high, but the new claim is still true: that test does fail less than 2% of the time. The next failure on a commit that also has a pass brings the label back.

Reports link to a short page with these assumptions.

## 6. Impact score

### 6.1 What it is for

The impact score puts the most expensive flaky tests first. It estimates the **CI minutes lost per week** to a flaky test: jobs that had to run again, and time spent on retries.

It ranks tests and never affects a status, a verdict or `gate`. Only `flaky` and `suspect` tests have a score.

### 6.2 Which failures cost time

A failed run is **lost to flakiness** when both of these hold:

* the runner reported at least one test as failed (`reported`, section 2.2);
* every test it reported as failed is now `flaky` or `suspect`, and there are no run problems.

A failure is **absorbed** when the test passed on a runner retry in a run that was not lost, or in a shard of a lost run in which nothing failed: that shard's job did not have to run again. A retry stops at the first pass, so a test with a result after its first pass was repeated on purpose (section 3.5), and nothing was absorbed. The job did not have to run again, but the failed attempt still took time. The row also shows "8 failures absorbed by retries".

A run that also had a real failure would have been red anyway, so no test is charged its job time. The time of the retries in it still counts: it was spent whatever else failed, and nothing is counted twice.

A record with a transient or unsettled mass failure costs nothing. An outage is not the test's fault.

Shards of one run attempt are judged together: a real failure, a run problem or no results at all in any of them means that none was lost to flakiness. In a lost run, the job of each shard that failed is charged, and the retries in the shards that passed are absorbed.

### 6.3 Formula

This is a deliberate change from section 6.5 of the project plan, which uses failure rate × runs per week × median job duration. This design adds up the runs that were really lost, shares each one between the tests that caused it, and adds the time spent on retries:

```text
impact(test) = ( lost + retried ) / weeks

lost    = sum, over the lost runs in which the test failed, of
          job duration / number of tests that failed in that run
retried = sum of the durations of the test's failed attempts that were absorbed
```

Retry time inside a lost run is not added, because the job duration already contains it.

For a single flaky test that always fails alone, both formulas give the same number. They differ when tests fail together, when a run also had a real failure, and when a retry absorbs the failure. The example has 200 runs over 4 weeks, and every job takes 12 minutes:

| Test | What happened | Plan | This design |
| --- | --- | --- | --- |
| A | Fails alone in 4 runs | 12 | 12 |
| B | Fails together with C in 6 runs | 18 | 9 |
| C | Fails together with B in 6 runs | 18 | 9 |
| D | Fails in 5 runs, 3 of them next to a real failure | 15 | 6 |
| E | Fails in 8 runs, always passes on a runner retry (45 s each) | 24 | 1.5 |
| F | Fails in 4 runs next to a real failure, always passes on a runner retry (60 s each) | 12 | 1 |
| G | In the 4 runs of A, passes on a runner retry (60 s) in another shard, which passed | 12 | 1 |
| Total | Really lost: 39.5 | 111 | 39.5 |

With this formula the scores add up to the time that was really lost. Tests in a cluster (section 7) are ranked as one entry with the sum of their scores, so sharing the cost does not push a large cluster down the list.

### 6.4 Inputs

**Weeks.** The time from the start of the oldest record in the raw window to the start of the newest, and at least one week. The newest record is the reference point, so the analysis never reads the clock, and the same history always gives the same score. The one-week minimum keeps two days of history from being stretched into a weekly number.

**Job duration.** `jobDurationMs` from the run record. If a record has none, the median of the known durations for the same job key is used. If none is known, `testTimeMs` is used instead and the score is labelled **"test time, not job time"**. Test time leaves out setup, and it can be longer than the job when tests run in parallel. Rankings stay in minutes either way. Phase 5 checks whether the Action can get the real job duration.

If a report has no times at all, the score is shown as "cost unknown" with the number of lost runs, and the test is ranked last.

**Retry time.** The `time` of each failed attempt:

| Runner | Time of a failed attempt |
| --- | --- |
| cargo-nextest | On each `flakyFailure` and `rerunFailure` element |
| Playwright with `includeRetries` | On each `flakyFailure` and `rerunFailure` element |
| Go (gotestsum) | On each repeated entry |
| Maven Surefire | **Not written.** The report has only the time of the attempt that passed |

Real reports confirmed all four rows. Playwright writes the first failed attempt as `failure` or `error`, after the `rerunFailure` elements of the later ones.

For Surefire, the time of the attempt that passed is used for each failed attempt, and the score is labelled **"retry time estimated"**. The job did not run again, so charging the whole job would overstate the cost. If no attempt has a time, the retry adds nothing to the score.

**Several environments.** The scores of one test in all its environments are added together. The row lists the environments.

**Order.** Highest impact first, then most lost runs, then test id. The order is therefore always the same for the same history. In a pull request comment, verdicts come first, and impact only orders tests within one verdict.

### 6.5 What the number leaves out

* **Pull request runs.** Only trusted runs on the default branch are in the history, but most time is lost on pull requests. The score is labelled "on master" (with the real branch name), and the real cost is higher.
* **People's time.** Waiting for a re-run usually costs more than the CI minutes.
* **Money.** Runner prices differ, so minutes are not converted.
* **Certainty.** A score based on one or two lost runs is a rough guess. The number of lost runs is always shown next to it: "about 12 min per week (4 lost runs)", and "under 0.1 min per week" where the number would round to 0. The score and its lost runs are of all environments, the failure rate next to them is of one, so a line whose sum holds another environment ends with "added up over all environments".

The score assumes that each lost run was repeated once. It does not check whether someone did.

## 7. Fingerprints and clusters

### 7.1 Two questions

| Question | Answered by |
| --- | --- |
| Is this the same failure as before? | The **fingerprint** of one failure |
| Do these tests fail together? | A **cluster** of tests |

A fingerprint is used in the "already failing on master" verdict (section 4.7), in facts such as "same failure fingerprint", and to group failures in one report. A cluster is used for display and for ranking. Neither one makes a test flaky.

### 7.2 From failure to fingerprint

1. **Remove color codes.** These are the ANSI codes for color and style (SGR), such as `[31m`, that follow the raw ESC character, the `�` that replaced it (section 9.2), or the text `#x1B`, which pytest writes in its place. This holds for every dialect. This step comes first, so that a colored line is still recognized as empty or as a runner marker.
2. **Choose the text.** Take the failure's `type` and `message`. If the message is empty, or is a fixed word that the runner always writes (gotestsum always writes `Failed`), use the body of the element instead.
3. **Cut it.** Skip empty lines and runner markers such as `=== RUN` and `--- FAIL`. Stop at the first stack frame, or after 10 lines (*tunable*).
4. **Normalize it** with the rules below.
5. **Hash it.** The fingerprint is the first 16 hexadecimal digits of the SHA-256 of the result.

More than one line is needed because the first line can say very little. A Jest failure starts with `expect(received).toBe(expected)` for almost every assertion, and the values come later. With one line, two different bugs in a test would look the same.

| Rule, in this order | Becomes |
| --- | --- |
| The checkout directory at the start of a path | removed |
| The thread number in a Rust panic message, `thread 'name' (753)`, which differs in every run | `(<n>)` |
| UUID | `<uuid>` |
| Date with a time, or a time of day | `<time>` |
| Temporary path | `<tmp>` |
| Memory address (`0x` and any number of digits) | `<addr>` |
| Any other absolute path, also written as a `file://` address | `<path>/` and the file name |
| Line and column after a file name, which ends in a known source or data extension | `:<line>` |
| 12 to 64 hexadecimal digits with at least one letter and one digit, such as a commit id | `<hex>` |
| A number with a unit such as `ms` or `MB`, or a whole number of 4 digits or more that follows no letter (`TS2304` is kept). After a letter, 9 digits or more are replaced too, because they are an id or a timestamp | `<n>` |

| Failure | Text that is hashed |
| --- | --- |
| `Timed out after 5003ms waiting for http://localhost:41237/cart` | `Timed out after <n> waiting for http://localhost:<n>/cart` |
| `cart_test.go:42: got 3, want 4` | `cart_test.go:<line>: got 3, want 4` |
| `expected 1180.00 to equal 1100.00` | The same text; decimals are kept |
| `cannot open C:\Users\ci\work\shop\data\a.json` | `cannot open <path>/a.json` |
| `bad object ffac537e6cbbf934b08745a378932722df287a53` | `bad object <hex>` |

**A colored and an uncolored run of the same failure** get the same fingerprint, for example when only CI turns colors on:

| Message in the report | Text that is hashed | Fingerprint |
| --- | --- | --- |
| `expected 500 to be 200` | `expected 500 to be 200` | `b27a7e42ca964b09` |
| `expected �[31m500�[39m to be �[32m200�[39m` | `expected 500 to be 200` | `b27a7e42ca964b09` |
| `expected #x1B[31m500#x1B[39m to be #x1B[32m200#x1B[39m` (pytest) | `expected 500 to be 200` | `b27a7e42ca964b09` |

This holds for failure text of up to 4,096 characters. Longer text is cut before the codes are removed, so that a job past its text allowance gives the same fingerprint (section 9.2). A Windows path with a space in a folder name is replaced only up to that folder.

Only the fingerprint ignores the codes. Reports and comments show the text as it is, escaped, so nothing is hidden.

**Decimals and whole numbers of up to 3 digits are kept when they have no unit.** `expected 500 to be 200` and `expected 404 to be 200` are different failures. If both became `expected <n> to be <n>`, a new bug could be shown as "already failing on master". The cost is that a flaky count, such as 2 items and then 3, gives two fingerprints. The second one is then shown as "new failure on this PR", which is the safer mistake.

Whole numbers of 4 digits or more are usually ports, ids or timestamps, so they are replaced. Two bugs that differ only in such a number, such as `expected 1180` and `expected 1240`, therefore share a fingerprint.

**When fingerprints can't be compared.** A failure without any text has no fingerprint, and it never matches another one. Two fingerprints made with different versions of the rules are not comparable. Both cases count as "unknown", never as "same", so the verdict falls back to "new failure" and the reason is shown.

### 7.3 Grouping failures in one report

Failures in one run with the same fingerprint are shown as one group: "23 tests failed with the same error", then the message and the test names. This needs no history, so it works on the first day. Before hashing, a test's own name inside its message is replaced with `<test>`, so that messages that differ only in the name form one group. A name after `/` or `\` is part of a path and stays.

A shared fingerprint is not proof of a shared cause. Short messages such as `Timed out` can come from unrelated bugs. The group is a way to read the report, and each test keeps its own verdict.

### 7.4 Clusters across runs

A cluster is a set of `flaky` or `suspect` tests that tend to fail in the same runs.

**What is compared.** For each test, the set of runs in which a failure streak **started**, in the sample of section 4.1. A bug that breaks two tests for ten runs in a row makes one start for each test, not ten shared failures. Mass failures that took down at least 80% of the tests are left out. Shards of one job count as one run.

**The rule.** Two tests are linked when both of these hold (*tunable*):

* they started failing together in at least 3 runs;
* their similarity is at least 0.6. The similarity is the number of runs in which both started failing, divided by the number of runs in which either did.

A link alone is not enough to join a cluster, because links can form a chain. A test joins only if it is linked to **more than half** of the tests already in the cluster.

"At least half" would not be enough: when C meets the cluster {A, B} and is linked only to B, that is exactly half. The order also matters. Adding tests one at a time gave different clusters for different orders in 720 of 1,000 random cases with 5 tests. Building from the strongest link down gave the same clusters for every order in all 1,000.

**How clusters are built:**

1. Every test starts alone.
2. Take the links from the highest similarity to the lowest. Ties go by test id order.
3. If a link connects two different groups, count the pairs with one test in each group. Merge the groups if more than half of those pairs are linked.
4. After a merge, start again from the strongest link. Stop when no link causes a merge.

For a single test and a group, step 3 is the "more than half" rule. A group of one test is not shown as a cluster.

**First example.** The failure starts are in runs A = {12, 47, 88, 130}, B = {12, 47, 88}, C = {12, 47, 88, 151} and D = {47, 160}.

| Pair | Failures together | Similarity | Linked |
| --- | --- | --- | --- |
| A and B | 3 | 0.75 | yes |
| A and C | 3 | 0.60 | yes |
| B and C | 3 | 0.75 | yes |
| A and D | 1 | 0.20 | no |

A, B and C form a cluster with a cohesion of 0.70. D shares one run with them, which is not enough. Without the minimum of 3, two tests that each failed once, in the same run, would have a similarity of 1.0.

**Chain example.** The failure starts are in runs A = {12, 47, 88, 130}, B = {12, 47, 88, 130, 151} and C = {88, 130, 151}.

| Pair | Failures together | Similarity | Linked |
| --- | --- | --- | --- |
| A and B | 4 | 0.80 | yes |
| B and C | 3 | 0.60 | yes |
| A and C | 2 | 0.40 | no |

A and B merge first. C is linked to one of the two, which is not more than half, so it stays alone. The result is two groups, {A, B} and {C}. C is ranked as a single test.

**Cohesion** is the average similarity of all pairs in a cluster. It is shown next to the cluster: "3 tests, cohesion 0.70". In the chain example, {A, B} has 0.80, and one cluster of all three would have had 0.60.

**Links by chance.** The chance that two unrelated tests with the same failure rate p are linked:

| p | 10 runs | 20 runs | 50 runs | 200 runs |
| --- | --- | --- | --- | --- |
| 0.05 | 0.00% | 0.00% | 0.00% | 0.00% |
| 0.10 | 0.01% | 0.04% | 0.01% | 0.00% |
| 0.20 | 0.36% | 0.22% | 0.00% | 0.00% |
| 0.30 | 1.75% | 0.28% | 0.00% | 0.00% |

With a short history and very flaky tests, some links will be accidental. With 200 runs they practically never are.

**Tests with the same start runs** have the same links to every other test, and are all linked to each other. So they are linked as one, with their number as its weight. This changes no cluster; it only keeps a large group of tests that always fail together from costing one link for every pair.

**What is shown.** The tests, how often they failed together, and what they have in common: the same fingerprint, file, suite or environment. The wording is "these tests tend to fail together and may share a cause". flakeverdict does not name the cause.

A cluster is ranked as one entry with the sum of its impact scores (section 6). Its id is the id of its first test in sort order, so it stays the same as long as that test is a member.

**Limit.** B fails together with both A and C, but it can be in only one cluster. The row for C therefore still says "also fails together with B (3 runs)".

### 7.5 Recurring mass failures

When a mass failure comes back, section 4.3 treats it as flakiness instead of an outage. This rule is stricter than the one for clusters, because it creates evidence:

* Two mass failures are the **same group** when their sets of failed tests have a similarity of at least 0.6.
* The group is **recurring** when at least 3 mass failures, each from a different workflow run, are all the same as each other. Mass failures of 80% or more never count.
* Only tests that failed in at least 3 of them are affected.
* Only failures that also have a pass on the same commit become definitive evidence. A confirmed failure stays confirmed.

## 8. History storage, merging and compaction

### 8.1 Where history lives

There is no server. Every trusted run uploads its own copy of the history as a workflow artifact, and later runs read the most recent copies and merge them. Nothing is locked, and no file is ever changed after it is uploaded.

| Term | Meaning |
| --- | --- |
| History file | Everything known about one job key: run records, test lists and old counts |
| Raw window | The newest 200 runs (*tunable*), kept as full run records |
| Old counts | Totals per test for runs that have left the raw window |
| Record-only file | The records of one run and their test lists, without any history. Used when a run could not read the history (section 8.7) and for pull requests |

There is one history file per job key, so each matrix environment has its own. Shards of a job share one job key, and each shard uploads a file with the records of all shards that it knows about.

On the command line, `--history <file>` names a local file in the same format. Records with `source: "local"` are allowed only there. The Action never reads or writes them.

### 8.2 File format

The file is text with one item per line, always in this order:

| Lines | Content |
| --- | --- |
| Header | Format version, `kind` (`full` or `record`), generation (section 8.3), job key, the cutoff (section 8.4) and the number of runs in the old counts |
| Test ids | Every id once, sorted. Its line number is its position |
| Test lists | A name, which is a hash of the ids in the list, and one bit per test id |
| Old counts | One line per test |
| Run records | As in section 2.4, sorted by start time, run id, run attempt, shard and record id |

The same content always gives the same file, byte for byte.

**Why lists use one bit per test.** Adding or renaming one test creates a new list. Storing each list in full would repeat 10,000 names for every such run: 246.95 MB in the measured example, instead of 0.35 MB.

Measured with 10,000 tests and 200 runs, with 100 tests that fail 5% of the time, 20 that fail 20% of the time, 100 skipped tests, several real breaks and outages in which every test failed:

| History | File | Zipped |
| --- | --- | --- |
| One job, 1 test replaced per run | 6.69 MB | 0.72 MB |
| One job, 20 tests replaced per run | 7.35 MB | 0.93 MB |
| 4 shards, split again on every run | 8.66 MB | 1.75 MB |

### 8.3 Which histories are read

**Trust is decided here, when reading.** Only artifacts from trusted runs are used. The Action asks the GitHub API about the run that produced the artifact, and all of these must hold:

1. its event is `push`, `schedule` or `workflow_dispatch`;
2. its branch is the default branch;
3. its head repository is this repository;
4. it is a run of the same workflow;
5. its commit is on the default branch now.

For condition 5, the last 100 commits of the default branch are the fast path, with one request per search. A run that meets the other four conditions and whose commit is not among them is checked with the [compare API](https://docs.github.com/en/rest/commits/commits#compare-two-commits), which says whether the commit is an ancestor of the default branch. Only a run that holds a full history is checked this way. A record-only file of a run outside the last 100 commits is left out: one lost record only makes an answer slower.

A check answers yes, no or not known:

* **Yes** (the branch is ahead of the commit, or the same): the run is trusted, its record-only files too.
* **No** (behind, diverged, or GitHub has no such commit): the run is not trusted.
* **Not known** (the request limit, a server error, no network, or no time left): the run is not trusted, and its history counts as one that could not be read.

While no full history has been read, up to 20 runs are checked (*tunable*), 5 at a time. Once one has been read, the limit is 5 in one search. So after a force push that removes many commits, a new history starts, and the summary says how many runs had commits that are gone. It does not start if one check is not known.

The records in the file get two more checks:

* **A record of the run that uploaded the file must have that run's commit.** Otherwise it is dropped. A manual or nightly run can check out another branch, and its results don't belong in this history. The Action also leaves such a run out when it writes, and says so.
* **Nothing may be from the future.** A record that starts after the artifact was created is dropped. A file whose cutoff is later than that is skipped. Without this rule, one bad file with a cutoff in the year 9999 would win every merge. The Action takes the start time from GitHub's clock, as `gate` does (section 11.2), so a wrong clock on a self-hosted runner does no harm.

Condition 5 also covers a tag with the same name as the default branch. A tag push does show that name as its branch (a real run, 24 December 2026), so condition 5 is what tells the two apart. With a tag and a branch of one name, `commits/<name>`, `commits?sha=` and `compare` with the bare name all answered with the branch. That was observed and is not promised, so flakeverdict asks with the full ref, `refs/heads/<branch>`, which all three accept, also where the branch name holds a slash. After a force push to the default branch, runs of the removed commits no longer count.

**Resetting a history.** `history.generation` in `.flakeverdict/config.json` is a number, 1 by default. Files with another generation are ignored. Raising it starts a clean history, for example after a harmful dependency was removed. The number is part of the key in an artifact's name (section 8.7), so the artifacts of an older generation do not show the key: the search reads none of them for it, and does not wait for them.

`pull_request_target` runs fail the first condition. The branch name alone is not enough: a fork can also have a branch called `master`, but its runs have a different event and head repository. Nothing inside the file is used to decide trust.

**Finding them:**

1. Ask for the last 100 runs of this workflow on the default branch, once for each of the three trusted events. That is three API calls, and it leaves out pull requests from forks, which would otherwise fill the list if their branch has the same name. Failed runs are included, because they hold the failures. Runs that have not finished are included too, because their test job may have uploaded its history already.
2. Keep the trusted ones, the one that started last first. A run that was run again counts from `run_started_at`, the start of its latest attempt, so the history that a re-run of an older run saved is read. Where GitHub gives no such time, `created_at` counts.
3. For each run, look for the full and record-only artifacts of this job key, from every run attempt. If the run has histories from report jobs (section 10.4), all of them are read: there is one for each attempt and each report job.
4. Stop after 5 runs with a usable **full** history (*tunable*), or after looking at 20 runs. If those 20 have no full history, keep looking through all 100, unless the key is new (below).
5. Read the full histories first, up to 5 at a time. Record-only files found on the way are used too, except those whose record a full history that was read already holds. In a matrix that leaves out almost all of them.

**Earlier attempts of the current run are always read,** in every kind of run and before the steps above. A failure in attempt 1 and a pass in attempt 2 is the best evidence there is, and the run list may not show it yet. A report job has read the records of its test jobs already and doesn't download them again.

**"Re-run all jobs" removes the earlier attempt's artifacts.** GitHub deletes them, so the re-run can't compare with them (observed on real runs, 24 December 2026; [community discussion 17854](https://github.com/orgs/community/discussions/17854)). "Re-run failed jobs" keeps them, and then a test that failed and passed on the re-run is flaky on this commit. In the first case the earlier results are there only if another run had saved them into its history in between. A re-run therefore says that no results of an earlier attempt were found when, for a job key, all of these hold:

* the run attempt is above 1, and the list of this run's artifacts was read;
* the list has no artifact of an earlier attempt for the key (an expired one is not counted). A report job's artifact counts for the keys it holds, and for every key when it can't be read;
* neither a record of this run nor one in a history that was found has this run's id and a lower attempt.

It is one line, whatever the number of keys: with no job named when it is true of all of them, and else with 5 names and "and N more". It claims no more than that, because an earlier attempt may also have uploaded nothing, or its files may have expired. It is in the job summary, in a warning and in the pull request comment (section 11.6), and changes no exit code, output or verdict. On the default branch "Re-run all jobs" also loses the first attempt's record for the history.

**A new job key is recognised.** A matrix value or a job that was just added has no history anywhere. Without a rule, the search would look for one in 100 runs, run out of time, and do the same on the next run. So with a report job, a key counts as new when 20 runs in a row, going back in time, don't show it at all, and the report job's history was read in at least 5 of them (*tunable*). Then the search stops looking for it, it may start a history, and the records found on the way go into it. Any sign of the key starts the count again from that run: a full history, a record in a report job's history, or an artifact with the key in its name. A run that is still going, or was cancelled, and does not show the key is not counted, as it may not have got to upload anything. A history that could not be read or checked before the count was complete, or was listed and not reached, blocks it, since it may hold the key. What fails after that doesn't count against it. The price is that a key that was missing from 20 runs in a row starts again.

**A new project starts at once.** If the newest 20 **finished** runs have no flakeverdict artifact of any kind, the search ends there and a new history starts. Cancelled runs and runs in progress don't count toward these 20, because a burst of pushes could otherwise hide an existing history. The search asks about 10 runs at a time. If it reaches the time limit (section 10.4) after 20 runs in a row that don't show the job key, and it saw no full history, not even one that could not be read or was not reached, a new one starts as well. Otherwise a large project could time out on every run and never get a history. The price is that a history further back than the search got is lost. That only makes answers slower, while a search that never ends would mean no history at all.

**Why not one search through all artifacts?** The API can list the artifacts of a repository, but it holds the files of every workflow. On one busy public project, 300 artifacts covered only 1.7 hours, so a search would miss a history from the day before.

**Record-only files don't count toward the 5.** If they did, a streak of failed downloads would push every full history out of reach. In the simulation, 8 failed reads in a row then made the history start again and lost 52.9% of all records. Stopping at 20 runs has the same problem with a longer streak: 30 failed reads in a row lost 53.5%. With the rule above, the same streaks lost 0.0% and 0.1%.

If there is no full history in 100 runs, a new one starts from the record-only files that were found. The longer search costs one API request per run, and happens only when there is no full history in the newest 20.

**Why 5 and not 1.** Runs overlap. A run that starts before another one finishes can't see its results, so if each run read only the latest history, those results would be dropped. A simulation of 4,000 runs, in which the test job takes 8 to 16 minutes and the rest of the run takes up to the time shown, lost this share of run records:

| Runs per hour | Rest of the run | Latest 1 | Latest 5 | Latest 10 |
| --- | --- | --- | --- | --- |
| 2 | 5 min | 8.5% | 0.0% | 0.0% |
| 6 | 5 min | 20.7% | 0.0% | 0.0% |
| 6 | 30 min | 60.3% | 0.4% | 0.0% |
| 20 | 30 min | 84.2% | 2.1% | 0.0% |

A lost record means that one run is missing from history. It never makes a wrong claim, only a slower one.

**Other environments.** The check in section 4.6 compares environments, so it needs their histories too. For those, only the newest history of each environment is read.

### 8.4 Merging

Merging takes any number of history files for one job key:

1. **Old counts come from one full file only:** the one with the latest cutoff. A record-only file is never used for this. The **cutoff** is the position, in record order, of the last record that was added to the old counts. If cutoffs are equal, the file that counted more runs is used, and after that the one whose old counts have the higher hash, so the choice never depends on the order.
2. **Records at or before that cutoff are dropped.** They are already in the old counts.
3. **The remaining records are put together,** from full and record-only files, one copy of each `recordId`.
4. **Aliases** (section 1.7) and the collision check (section 2.6) are applied to the result in memory. The stored records and old counts keep their original ids. For a test with an alias, the old counts of both ids are added up when they are shown.

De-duplication uses `recordId`. Two records with the same run id, run attempt, job key and shard but different `recordId`s are a collision, not copies.

**Why old counts are never added together.** Two history files have most of their old runs in common, so adding them would count those runs twice. In 300 random merges, adding them gave too many runs in 221.

The same 300 cases confirmed that:

* merging a history with itself changes nothing;
* the order and the grouping of merges don't matter, as long as nothing is compacted in between;
* no run is ever counted twice.

A record that was missing from the chosen file and is older than its cutoff is not counted at all. That is the cheap mistake. It also means that the order matters once compaction happens between two merges: one order can drop a record that another order would have kept. In the same 300 cases this happened in 5, and no run was counted twice in any of them.

### 8.5 The raw window and old counts

The current run is added as one more record-only file in the merge above, and then the history is compacted. Records are read from the newest to the oldest until 200 different run ids have been seen. Everything older moves into the old counts, and the cutoff moves with it. **The cutoff never moves back.** A run that finishes after 200 newer ones is at or before the cutoff, so step 2 of the merge drops it, and the summary says so. Attempts and shards of one run count as one run.

**Settle first, then compact.** Mass failures, recurring groups and definitive evidence (section 4) are worked out over all records before any record is moved. The old counts store the result.

Each test on a compacted list has one line of old counts:

| Field | Meaning |
| --- | --- |
| `passed`, `failed` | Results in the sample (section 4.1) |
| `firstSeen` | Date of the first result |
| `evidence` | The latest definitive evidence that has not expired: commit, the start time of the record that completed it, failure fingerprint with the version of its rules, and passes in a row since then. Usually empty |

* **Statuses use the raw window.** Old counts are used for two things only: facts such as "failed 12 of 1,340 runs since June", and evidence that has not expired yet.
* **Evidence outlives the window** when a test runs rarely. It still expires after *N* passes in a row, counting the passes in both parts. Only passes that started after the stored time count against it.
* **A test that is on no list in the raw window is removed,** together with its old counts. An old id is kept while the test that its alias points to is on a list. This is how renamed and deleted tests disappear. If no run in the window listed any test, nothing is removed.
* **A pair that is split by the cutoff is missed:** if one result is in the old counts and the other in the raw window, they are no longer compared. This needs a re-run more than 200 runs later.

### 8.6 Size limit

The limit is set by `history-max-size` (*tunable*). When a file is too large, flakeverdict removes:

1. the oldest runs in the raw window, which move into the old counts;
2. if that is not enough, the old counts of tests that have never failed;
3. if that is not enough either, the history is not uploaded. The run uploads its record-only file, and the summary says "history is off: 10 runs need 21 MB and the limit is 15 MB; raise history-max-size". Step 1 always keeps at least 10 runs (*tunable*), so a history that is too small to be useful is never written.

If fewer than *N* runs are left, no test can become `stable`. `doctor` and the job summary then say so: "history holds 90 of 200 runs because of the size limit; raise history-max-size".

The default is **15 MB, measured before zipping**. That is about twice the larger one-job measurement (7.35 MB), and 1.5 to 2 MB as an artifact. The size of a zip depends on the version of the compression library, so a limit on the zip could make two machines keep different runs from the same history.

The job summary always shows the current size: "history: 6.7 of 15 MB, 200 runs".

At 15 MB, the full window fits about 22,000 to 47,000 tests. The low number assumes that failures grow with the number of tests, and the high one that they stay as measured above. This is an estimate from the measured parts, not a measurement. Larger projects need a higher limit.

**The zip of a report job's artifact** holds one history for each job key. So the download may be 4 × `history-max-size` for each job key of the run, and at most 256 MB (*tunable*). An artifact over that is skipped, with a message that names the limit, and counts as a history that could not be read. At the sizes measured in section 8.2, 256 MB holds about 270 environments without shards (0.72 to 0.93 MB each) and about 140 with 4 shards (1.75 MB each). A matrix has at most 256 jobs.

### 8.7 Writing

A trusted run reads, merges, adds its record, compacts and uploads at the end of the job. Doing these steps together keeps short the time in which another run can be missed.

* **The artifact name** is `flakeverdict-history-<hash of the job key>-<run attempt>-<recordId>`. The hash has two parts: one of the workflow, the job and `history.generation`, and one of the environment. The random `recordId` makes it unique even when two matrix jobs look the same, so an upload can't fail because of its name (section 2.6).
* **A trusted run that can't read the history uploads a record-only file,** named `flakeverdict-run-...`, instead of a history. This happens when the API fails, or when none of the full histories it found can be read or checked (section 8.3). If at least one was read, it uploads a full history as usual.
* **A record-only artifact of a job that had passed** when it was uploaded ends in `-passed`. The report job can't see the status of the test jobs, and needs it for the line "all tests passing" (section 11.6).
* **Pull request runs also upload a record-only file,** and never a history. Only a re-run of the same workflow run reads it, to compare attempts, and after "Re-run all jobs" there is nothing left to read (section 8.3). What it holds is evidence for that pull request only. In the report of that re-run, the first attempt also counts as a run of the pull request: "history: 7 runs" and "failed 3 of 7 runs" include it, while a verdict that compares with master does not. The trust check in section 8.3 keeps it out of the shared history, whatever its name or content.
* **With a report job** (section 10.4), the test jobs upload record-only files, and the report job does the steps above once for all job keys. Its artifact is named `flakeverdict-history-all-<run attempt>-<recordId>` and holds one history file for each job key. If it can't read the history, it uploads the run's records as a record-only artifact.
* **The HTML report** (input `html-report`, section 9.4) is an artifact of its own, `flakeverdict-report-<run attempt>-<random>.html`, uploaded without a zip. The history search accepts no such name. A failed upload is a warning.
* **Permissions.** Reading needs `actions: read`. Without it, flakeverdict works without history and says how to add it.

**What record-only files change.** The overlap simulation was repeated with 10% of the runs unable to read the history, using 1,200 runs and a raw window of 30 runs:

| Runs per hour | Rest of the run | Lost if nothing is uploaded | Lost with record-only files |
| --- | --- | --- | --- |
| 2 | 5 min | 9.8% | 0.0% |
| 6 | 5 min | 9.8% | 0.0% |
| 6 | 30 min | 10.3% | 0.4% |
| 20 | 30 min | 12.0% | 2.8% |

After every simulated run, the script also checked that no record was counted twice, in the old counts or between them and the raw window. It never was.

**Retention.** History artifacts are kept for **14 days**. The `retention-days` input changes this. Every run uploads a full copy, so the docs give this formula:

```text
storage = runs per day × environments × shards × retention days × size per file

size per file: about 1 MB without shards, about 2 MB with shards
```

| 20 runs a day, 6 environments, no shards | 14 days | 90 days |
| --- | --- | --- |
| Formula, 1 MB per file | 1.68 GB | 10.80 GB |
| Measured example, 0.72 MB per file | 1.21 GB | 7.78 GB |

Every shard uploads its own copy, and a file with several shards is larger: 1.75 MB for 4 shards in section 8.2. The same project with 4 shards would need 11.76 GB for 14 days, so sharded projects should use the report job (section 10.4), which uploads one artifact per run. The [GitHub Free plan](https://docs.github.com/en/billing/concepts/product-billing/github-actions) includes 500 MB of artifact storage, so busy private projects need a shorter retention.

The docs recommend 14 days together with the nightly run. A nightly run makes a new copy every day, so a project starts again from an empty history only when it has had no trusted run for 14 days.

### 8.8 When something is wrong

History problems never fail a job, and flakeverdict always says what happened:

| Problem | What happens |
| --- | --- |
| No history found | "no history yet" on a first run. Otherwise "no trusted run in the last 14 days, starting fresh" |
| No history for this job, but other jobs of the workflow have one | "no history for job 'unit-tests'; the workflow has history for 'test'. Was the job renamed, or a matrix value changed?" Only the Action can say this: `doctor` can't see artifacts |
| The upload fails, for example because the artifact storage is full | "history was not saved: <reason>". The next run continues from an older copy |
| One file is damaged or too large to read safely | It is skipped with a warning, and the other files are used |
| A file has a newer format version | It is skipped: "history was written by a newer flakeverdict; update this one". This run uploads a record-only file, so an old version never replaces newer data. After a downgrade, history stays off until the version is raised again or the generation is changed |
| The API fails or times out before the search could tell that the job key has no history (section 8.3), or no history that was found can be read or checked | The run continues without history and uploads a record-only file |
| With a report job, the job key is new | "job 'test' (...) is in none of the last 20 runs, starting a new one", or "no full history of job 'test' (...), starting a new one with 3 earlier records" |
| Every history that was found is of a commit that is no longer on the default branch | "the commits of 6 runs with a history are no longer on main, starting a new one" |

The last row matters. If a run that could not read the history uploaded a nearly empty one, five such runs in a row would erase everything.

## 9. Escaping and other security rules

### 9.1 What is trusted

| Input | Trusted? | Why |
| --- | --- | --- |
| JUnit files, test names, failure messages | Never | Any pull request can put any text in them |
| History artifacts from trusted runs (section 8.3) | For their meaning, not their format | The code of a trusted run wrote them, and its commit is on the default branch. They are still checked and escaped like any other file |
| Record-only artifacts from a pull request | Only for that pull request | Its author controls the content |
| `.flakeverdict/` files on the default branch | Yes | They were merged |
| `.flakeverdict/` files changed in a pull request | See section 9.6 | The author may be hiding a failure |
| Command-line options and Action inputs | Yes | They come from the workflow |

### 9.2 Reading files safely

**XML.** Any file with a `DOCTYPE` is rejected. This removes external files and entity expansion completely. Only the five built-in entities and numeric character references are decoded. The parser never opens a file or a network address named in the XML.

**Illegal characters.** XML 1.0 forbids most control characters, even when written as `&#x1B;`, but colored test output can put them in a report. Each one is replaced with `�`, and a note gives the number. Any other XML error still rejects the report. Replacing can't hide a failure, because the structure of the file must be valid either way. If two names become equal, the id is ambiguous (section 1.5).

**Encodings.** A report must be UTF-8, with or without a byte order mark, or UTF-16 with one. It is rejected if

* it uses another encoding, or has bytes that are not valid in the one detected;
* its XML declaration names a different encoding than the one detected. The message names both. There is one exception: UTF-16 with a byte order mark whose declaration says UTF-8 is accepted with a note. Windows PowerShell 5.1 writes such a file when `>` redirects a report, and the byte order mark leaves no doubt about the encoding.

flakeverdict never guesses, because a wrong guess would silently change test names and split their history.

**Limits** (all *tunable*):

| Limit | Default |
| --- | --- |
| Size of one report file | 512 MB |
| Depth of XML elements | 100 |
| Length of one attribute or element name | 1 MB |
| Attributes of one element | 1,000 |
| Failures, errors, reruns and skips of one test case | 1,000 |
| Length of one entity reference | 1,000 characters |
| Text kept from one failure | 64 KB |
| Failure text kept in full in one job | 32 MB; after that, 4 KB from each further failure |
| Tests in one job | 1,000,000. Beyond it, the error says: "report.xml has more than 1,000,000 tests, so it was rejected; split the job or raise max-tests". Failures outside any test case count too, and so does each further failure, error, rerun or skip of one test case |
| Length of an id part (section 1.3) | 1,000 characters |
| History file after unzipping | 4 × `history-max-size`, so 60 MB |

Lengths of attributes, failure text and id parts are counted in characters (UTF-16 code units). The limit on the file size also keeps any one piece of text that the parser holds below the longest string that Node can make.

A comment, CDATA section or processing instruction of any length is read. Only its start is held, so it costs no memory. A fingerprint (section 7.2) is made from at most the first 4,096 characters of a failure's text, so it does not change when a job's text is cut to that.

Long failure text is cut. **A report that breaks any other limit is rejected as a whole.** Reading only the first part could hide the failures in the rest. The run record then says `unreadable-report`, and the job summary names the file and the limit. A rejected report is a tool error: flakeverdict warns, and the test runner's own result stands. It never turns a red build green (section 11).

**Artifacts.** flakeverdict reads only files with the names it expects from the zip. It never writes unzipped files to a path taken from the zip. It counts bytes while unzipping and stops at the limit, because the size written in a zip can be false. Every line is checked against the format before it is used.

**Names as keys.** Test names are used as keys only in a `Map`, never as properties of an object, so a test called `__proto__` is an ordinary test.

### 9.3 Escaping output

Text is stored as it is and escaped once, when it is written. Each kind of output has one function for this, and no other code writes untrusted text:

| Output | Rule |
| --- | --- |
| Job summary and pull request comment | The Markdown rule below |
| HTML report | Data is stored as JSON in a script element with `<` written as `\u003c`, and shown with `textContent`, never as HTML. A Content-Security-Policy blocks all network access and every script except the report's own |
| Terminal and CI log | Control characters, including color codes and line breaks, are made visible. On GitHub Actions, the workflow command rule below also applies |
| JSON | The standard serializer |
| Warnings and errors shown by GitHub (annotations) | The documented escaping for workflow commands: `%`, line breaks, and in properties also `:` and `,` |
| Commands that flakeverdict suggests | They never contain text from a report. A test is named by its short id, the first 12 hexadecimal digits of the hash of its lookup key: `flakeverdict rerun --test 3f9a1c0d52e8` |
| Step outputs | Only numbers, fixed words and paths chosen by flakeverdict. Never text from a report |
| Runner filters from `quarantine export` | Escaped for that runner's filter syntax and written to a file, never put into a command |

**Characters that hide or reorder text,** such as right-to-left overrides and zero-width spaces, are replaced with a visible mark in every output for people. Otherwise a name could look like a different test. JSON keeps the original.

**Markdown.** Untrusted text is written as code, **without numeric character codes**. GitHub hides secrets in a job summary by looking for the secret's exact text in the file. The [runner's source](https://github.com/actions/runner/blob/main/src/Runner.Worker/FileCommandManager.cs) shows this, line by line. If `_` were written as `&#95;`, the search would miss the secret, and the page would still show it.

| Text | Written as |
| --- | --- |
| Name, file path or other short text | A code span. The fence is one backtick longer than the longest run of backticks in the text, with one space inside the fence on each side. Markdown removes these two spaces. Without them, a name that starts or ends with a backtick would merge with the fence, and the rest of the name would be live Markdown. Line breaks become spaces, and a table bar is written as `\|` |
| Failure message (job summary only) | A code block. The fence is one backtick longer than the longest run of backticks in the message, and at least 3, so a message can't close the block early |

Both were tested with [GitHub's own Markdown renderer](https://docs.github.com/en/rest/markdown/markdown). The names and messages contained mentions, issue references, images, links, HTML, headings, table bars and long runs of backticks:

| | Kept their place | Active content | Secret still in the file as plain text |
| --- | --- | --- | --- |
| 24 names in a table, 5 of them with a backtick at the start or end | 24 of 24 | None | Yes, so masking can find it |
| 4 messages in code blocks | 4 of 4 | None | Yes, so masking can find it |

A secret that contains a table bar is the one case that a code span changes. Tests hold these cases. In a real run (24 December 2026) a dummy secret in a message and in a test name was masked in the job summary and in the log, and was plain in the test name in the history artifact.

**Size limits.** Cutting text can split a secret, and masking then misses the first half. Text in a job summary is therefore cut only at a line break, or at a space if a single line is too long. If there is neither, the text is left out and the summary says so.

| Output | Limit | When it is reached |
| --- | --- | --- |
| One message in the job summary | 2,000 characters | Cut, with a visible "truncated" marker |
| One name | 1,000 characters in the summary, 200 in a comment | Cut, with the short id after it |
| Job summary | 1,000,000 bytes, because GitHub allows [1 MiB per step](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#step-isolation-and-limits) | Messages are left out first, then the least important rows: "and 340 more" |
| Pull request comment | 60,000 characters. GitHub's own limit was believed to be 65,536 characters. A real run stored comments of 65,537 characters whole (24 December 2026), so it is higher; ours stays | The least important rows are left out: "and N more" |

**Workflow commands.** GitHub Actions reads lines such as `::error::` or `::add-mask::` in a log as commands. A test name could use this to fake an error or hide text. flakeverdict therefore prints report text only between a [`stop-commands`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#stopping-and-starting-workflow-commands) line with a random token and the line that ends it. JSON output is the exception, because those two lines would stop a program from reading it. No line of the JSON starts with `::`, and `##[`, which starts a command anywhere in a line, is written as `##\u005b`.

### 9.4 Secrets

A failure message can contain a secret, such as a connection string. GitHub's documentation says this about masking:

| Place | Masked? | Source |
| --- | --- | --- |
| Workflow logs | Yes, but not guaranteed | [Secrets](https://docs.github.com/en/actions/concepts/security/secrets#automatically-redacted-secrets) |
| Job summaries | Yes, if the secret is in the file as plain text (section 9.3) | [Workflow commands](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#adding-a-job-summary) |
| Files in artifacts | **Not mentioned** | No promise found in the pages above or in the [secure use reference](https://docs.github.com/en/actions/reference/security/secure-use) |
| Comments sent through the API | **Not mentioned** | Same |

flakeverdict treats "not mentioned" as "not masked". This was read in the documentation and, for summaries, in the runner's source. A real run (24 December 2026) confirmed it for a job summary, the log and a test name in an artifact. Comments were not tried. flakeverdict can't mask secrets itself, because an action can't list the repository's secrets.

The history already stores no messages, only fingerprints (section 2.4). A fingerprint is a hash, so the text can't be read from it. A short or guessable message can still be confirmed by hashing guesses.

**Where failure messages appear:**

| Output | Messages |
| --- | --- |
| Job summary and log | Yes. GitHub masks both |
| Pull request comment | **Never.** It shows the test name, the verdict with its facts, a short fingerprint id and a link to the job summary. A problem outside any test is shown by its suite only, because a runner can write the error into the name |
| HTML report uploaded by the Action | **Never** (input `html-report`, default `false`) |
| HTML report from the command line (`report --html`) | Yes, unless `--no-messages` is given. The page starts with a banner: "contains raw failure messages; don't publish this file" |

The Action has no input that adds them. A report job never has the messages, which stay in the test jobs, and others can read the artifacts of a public repository. The Action's page has no quarantine list either: the checked-out file can be edited by the change under test, and reading it from the base commit needs more requests where the checkout is shallow. The page is uploaded without a zip as `flakeverdict-report-<attempt>-<random>.html`, a name that the history search does not accept.

The defaults differ because of who can read the file. An uploaded report on a public repository can be read by others, while a local file stays on the user's machine. A workflow that runs the command-line tool itself and uploads the result should use `--no-messages`, and the docs say so.

Test names are shown everywhere. A name that contains a secret will be published, and the docs say so.

### 9.5 Token and permissions

| Feature | Permission |
| --- | --- |
| Job summary | None |
| Reading history, and the start time of the job | `actions: read` |
| Checking the commit of a history (section 8.3) on a private repository, and reading `.flakeverdict/` from a merged commit (section 9.6) | `contents: read` |
| Pull request comment | `pull-requests: write` |

* Each feature that lacks its permission is turned off with a message that names the permission. The rest keeps working.
* The token is sent only to the GitHub API. It is never printed, stored, or sent on when a download is redirected to another address.
* **Pull requests from forks** get a read-only token. flakeverdict then writes only the job summary and says why there is no comment.
* **`pull_request_target` is not supported.** The Action stops with a warning, because this event gives untrusted code a chance to run with write access. A step with `mode: gate` fails instead.
* **Editing a comment.** flakeverdict changes only a comment that has its hidden marker and was written by the account that the token belongs to. Anyone can write a comment that contains the marker.
* **The marker** is `<!-- flakeverdict:v1 <hash> -->`. The hash is made from the workflow file and the job id; in `report` mode, those of the report job. Two workflows on one pull request therefore keep two comments, each updated on its own. The environment is not part of it, so matrix jobs without a report job share one comment (section 10.4).

### 9.6 Commands and settings

**Commands.** `rerun --cmd` and `gate` run the command that the user wrote. The only values put into it are `{runDir}` and `{runIndex}`, which flakeverdict creates itself. Test names are never put into a command.

**Slow patterns.** An `identity.normalize` pattern can be written so that it takes extremely long on some names. This can only slow down the job of the person who wrote it. Names are cut before the built-in rules, and `doctor` times each pattern on long sample names.

**Quarantine entries** are written by people only. flakeverdict never adds, renews or suggests to merge one by itself. Each entry in `.flakeverdict/quarantine.json` has the three-part `id`, the source `file` if the report names one, a `reason`, an `owner`, `addedAt` and `expiresAt`. The expiry date is required.

**An entry must match the file too.** `gate` sees the report of one shard, so it can't know that a test in another shard has the same id. An entry therefore applies only if its `file` equals the file in the report, or if neither has one. For Jest without `addFileAttribute`, an id does not say which file a test is in, so no entry applies, and the message names the setting.

**Where `gate` reads `.flakeverdict/` from.** A pull request can break a test and add a quarantine entry for it in the same change. An alias can do the same less visibly, by giving the broken test the id of a test that is already quarantined. Every form of `gate` therefore reads the files from a commit that the change can't edit, and **never from the working tree**:

| `gate` runs on | Commit |
| --- | --- |
| A pull request | The base commit named in the event |
| A merge queue | The base commit named in the event (not checked on a real run: a merge queue needs an organization) |
| The default branch | The commit of the run |
| Any other branch or tag | The newest commit of the default branch, read through the API |
| Another CI system, or a local machine | The commit given with `--base <commit>`. Without it, the quarantine counts as empty, and the message says how to add it |

* **From git objects.** If the checkout contains the commit, `gate` uses `git show <commit>:.flakeverdict/...` with `GIT_NO_REPLACE_OBJECTS=1`. Without that setting, a test could run `git replace` and make the same commit show other content. If the checkout doesn't contain it, the API is used (section 10.4).
* **Before the tests.** `flakeverdict gate -- <command>` fixes the commit id before it starts the command, and reads the files at that point if the checkout contains the commit. If it needs the API, it asks only after a test has failed, or, with `--fail-on-new-flaky`, after a test passed only on a retry. That is safe, because the content of a commit id can't change.
* **The rules apply before the match.** `identity.normalize` and `aliases` of that commit decide the ids. Where the files come from the API after the reports were read, the reports are read a second time with them.
* **If the files can't be read,** the quarantine counts as empty. If one of the two can't be read, neither is used.
* **A missing file through the API.** GitHub can answer 404 also where the token may not read the repository. The Action therefore takes a 404 as "no such file" only if it can read the commit itself with the same token. Otherwise the message says that the quarantine could not be read, and names `contents: read`. A private repository answered 403, not 404, for a file and for a commit without `contents: read` (a real run, 24 December 2026).
* **A re-run uses the same event,** so an entry that was removed in the meantime can still apply until the pull request gets a new commit. Its expiry date still counts.

**Leaving tests out of a run.** `quarantine export` writes the active entries for cargo-nextest (one filterset expression) or pytest (a plugin that deselects exact node ids, because `--deselect` matches by prefix). A line that is too wide would silently skip a healthy test, so an entry is named exactly or left out with the reason: no file for pytest, or an id that the name rules changed. With `--base` the list is read as `gate` reads it, and if it can't be read no file is written. An id keeps each run of spaces in a name as one space, so the plugin compares node ids the same way, and where two collected tests then look alike it leaves both running. cargo-nextest rejects a `binary_id` that matches no binary, so an entry for a removed test binary stops the run until it is removed.

New entries and aliases therefore count only after they are merged into the base branch. A pull request that targets another unmerged branch uses that branch's entries. A pull request to the default branch reads the default branch's own files. One gap stays: GitHub does not run the checks again when the base of a pull request is changed, so a result made with the entries of another branch stays until the next run. The example workflow for `gate` therefore also runs on `edited`.

This affects pull requests that only add a quarantine entry. If the flaky test fails in that same pull request, the result stays red, and `gate` explains it:

```text
this failure would be quarantined once the entry is on the base branch;
merging this PR with this test red is expected
```

The docs describe this flow: add the entry in its own small pull request, have someone review it, and merge it although this test is red.

### 9.7 What this does not protect against

* **A pull request can fake its own report.** Its code runs the tests, so it can write any result, including a false "flaky on this commit". Reviewers should not treat a verdict as proof that a change is safe.
* **A pull request can change the workflow.** It can remove the `gate` step. `gate` prevents mistakes and is not a security barrier. Branch protection and required reviews are.
* **Code in the same job can always defeat `gate`.** Tests run on the same machine, so harmful code can change the report, the git program or `gate` itself. The rules in section 9.6 stop mistakes and simple tricks, not a determined attacker.
* **Merged code is trusted.** A harmful dependency that runs in a trusted run can upload a false history, and later runs copy it. After removing the dependency, raise `history.generation` (section 8.3). A false history can change labels, but it can't turn a red build green, because history never does that.

## 10. Performance budgets

### 10.1 How the numbers were made

Reading reports, analysis and clustering were measured on the product (Node 24.21.0, worst of three runs, each in its own process). The other values come from prototypes. **The prototype values were measured on Node 24.24.0.** All on a development laptop. CI runners can be slower. The values show whether a budget is realistic. Phases 4 to 6 measure the rest.

Each prototype value is the worse of two runs. The same scripts were first run on Node 26.13.0. Most times were close, but peak memory with many tests was about 25% higher on Node 24: 253 MB instead of 202 MB for 505,000 tests. The Node 26 numbers are not used.

The synthetic history is the one from section 8.2: 10,000 tests, 200 runs, one job.

### 10.2 Every budget in the project plan

| Budget (plan section 8) | Value | Node | Kind | Fits? |
| --- | --- | --- | --- | --- |
| 100 MB JUnit file read with flat memory; speed published | 0.63 s and 110 MB of memory for 10,000 tests | 24.21 | Measured, reader | Yes, with the new wording in 10.3 |
| 1,000,000 results analyzed in under 5 s | 0.54 s and 364 MB; 0.98 s and 507 MB for the full window of 2,000,000 | 24.21 | Measured, product | Yes |
| Under 15 s added to a job with 10,000 tests | 0.83 s of local work, leaving about 14 s for the network | 24.24 | Local part measured. On a real runner the whole step took 3 s (24 December 2026) | Likely (10.4) |
| HTML report under 2 MB for 10,000 tests × 100 runs | 0.06 MB of data for 158 listed tests, and at most 1 MB of messages | 24.24 | Measured, data only | Yes, with the limits in 10.5 |
| No console errors in the HTML report | | | Phase 6 | Not a size or speed |
| `flakeverdict --version` p50 published | 69 ms, median of 10; an empty Node script takes 53 ms; 105 ms through the npm shim on Windows. Runs on the same laptop differed by up to 18 ms | 24.21 | Measured, installed package | No limit is set |
| Correctness, coverage, security, platforms | | | Phases 2 to 8 | Not affected by storage |

**Why analysis is cheap.** Passes are not stored one by one (section 2.4). 2,000,000 results become 200 records with rows only for tests that did not simply pass.

**Clusters are the slowest part when very many tests are flaky.** Each case is 10,000 tests over 200 runs with one run being judged. A pair count is one pair of tests in one run in which both started to fail.

| Flaky tests | How they fail | Pair counts | Clustering alone | Whole analysis | Peak memory |
| --- | --- | --- | --- | --- | --- |
| 1,000 | 20 groups of 50 | | 0.07 s | | |
| 5,000 | 100 groups of 50 | 5.5 million | 1.25 s | 2.31 s | 728 MB |
| 2,000 | 2 groups of 1,000 | 11,339,243 | 1.59 s | 2.52 s | 837 MB |
| 4,500 | each on its own | 8.7 million | | 4.8 to 5.0 s | 972 MB |
| 5,500 | each on its own; 5,289 clustered | 13.0 million | | 5.8 to 6.3 s | 978 MB |
| 3,940 | 2 groups of 1,970, each always all together, in 3 runs | 11.6 million | | 1.96 s | 514 MB |

The two rows in which each test fails on its own give the range of 3 and 4 runs on Node 24.21.0. They cover 2,000,000 results, twice the size in the plan's 5 second budget.

**The limit is 12,500,000 pair counts,** so that the case of 2,000 tests in 2 groups is clustered in full. Past the limit, only the tests with the highest impact are clustered, and the report says so: "clustered 500 of 2,000 flaky tests".

**Tests that always fail together are cheap to cluster** (section 7.4). In the last row above they are linked as two, and the case with 1,000,000 results takes 1.12 s. When every one of them was linked on its own, it took 9.87 s. The pair counts are still counted per test, so the limit leaves the same tests out.

### 10.3 Memory while reading reports

**Memory grows with the number of unique tests, not with the size of the file.** Logs and long messages cost almost nothing, because they are read and dropped. Every test id has to be kept, to find ids that appear twice.

| Report (Node 24.21) | Tests | Size | Time | Speed | Peak memory |
| --- | --- | --- | --- | --- | --- |
| Small | 10,000 | 1.66 MB | 0.13 s | 13 MB/s | 84 MB |
| Large logs | 10,000 | 105.01 MB | 0.63 s | 166 MB/s | 110 MB |
| Only short tests | 505,000 | 84.75 MB | 4.59 s | 19 MB/s | 606 MB |
| The limit | 1,000,000 | 167.94 MB | 9.59 s | 18 MB/s | 1,011 MB |

**Budget:** under 150 MB of memory for 10,000 tests in a 100 MB file. Each further test costs about 800 to 1,050 bytes, so a job at the limit needs about 1 GB. This replaces "flat memory" in the project plan.

**The whole path** is reading, building the run record and analysis. It needs more than reading alone. Since each failure is given its fingerprint while the report is read, and its text is then dropped, long failures no longer add up (worst of three runs, library calls):

| Job | Peak after reading | Peak, nothing stored yet | Peak, one run stored |
| --- | --- | --- | --- |
| 1,000,000 tests, 10,000 failures | 857 MB | 1,445 MB | 2,220 MB |
| 50,000 tests, all with 5,000 characters of failure text | 334 MB | | 511 MB |
| 100,000 such tests | 678 MB | | 856 MB |
| 250,000 such tests | 1,186 MB | | 1,597 MB |

With the text kept, 250,000 long failures peaked at 1,428 MB while read and 2,979 MB in all. 1,000,000 long failures were not run.

The `analyze` command itself was measured too, on the same jobs (worst of three runs, table output):

| Job | No history | One run stored |
| --- | --- | --- |
| 50,000 long failures | 485 MB, 3.55 s | 657 MB, 4.54 s |
| 250,000 long failures | 1,718 MB, 16.78 s | Over the history size limit, so no run is stored |
| 1,000,000 tests, 10,000 failures | 1,181 MB, 8.21 s | Over the history size limit, so no run is stored |

For the two large jobs, the first run with `--history` peaked at 1,725 MB and 1,935 MB while it found that the history does not fit (one run each).

A job with more than 1,000,000 tests is rejected with a clear input error (section 9.2). The earlier limit of 500,000 was too low: a 100 MB file with only short tests has about 596,000.

In the prototype, `sax` 2.0.0 needed 0.17 s where `saxes` 6.0.0 needed 0.46 s for the file with large logs, with similar memory.

**Choosing the parser.** Phase 2 builds a prototype with each candidate. A parser must pass all of these:

1. It streams and stays within the memory budget above.
2. It lets flakeverdict reject a `DOCTYPE` before anything is expanded, and it never opens files or network addresses. **The prototype must show with a test that the parser reports a `DOCTYPE` before any entity declared in it is used.**
3. It reports malformed XML with line and column and never repairs it silently.
4. The limits on depth and attribute length (section 9.2) can stop it while it reads.
5. It is plain JavaScript with a permissive license, at most one dependency and no open security advisory.

Among the parsers that pass, speed decides, then bundle size. The age of the last release does not rule a parser out. If neither `sax` nor `saxes` passes, the choice goes back to the maintainer. flakeverdict does not write its own parser.

The prototype chose `saxes` ([ADR 0014](../adr/0014-saxes-xml-parser.md)). `saxes` collects each CDATA section and comment whole, so the reader shortens what it holds while it reads (section 9.2).

### 10.4 Time and requests in the Action

Local work for one job with 10,000 tests:

| Step | Time (Node 24.24) |
| --- | --- |
| Read the report | 0.05 s |
| Unzip, read and merge 5 histories | 0.24 s |
| Add the run and compact | 0.09 s |
| Analyze | 0.21 s |
| Write and zip | 0.25 s |
| **Total** (measured as a whole) | **0.83 s** |

The downloads are 5 × 0.72 MB = 3.6 MB for one job, and 20 × 1.75 MB = 35 MB with 4 shards. The requests of a step get 10 s of network time together (*tunable*). The time counts only while a request is open: reading the reports, git, unzipping and merging don't use it up. After that, flakeverdict continues without history and uploads a record-only file (section 8.7), unless it had already searched 20 runs in a row that don't show the job key, without seeing a full history of it. In that case it starts a new one (section 8.3).

A report job reads the results of its own test jobs with a limit of their own, 60 s (*tunable*), 10 downloads at a time. If some can't be read, the summary, the comment and the history are made from the others, and they say "results from 20 of 24 test jobs; 4 could not be read". The output `failed-tests` is then empty, and the comment never says that all tests are passing.

**Requests are the tighter limit.** GitHub allows the workflow token [1,000 API requests per hour for the whole repository](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api). The table below was counted from the design, not measured, so it does not depend on the Node version:

| Environments | Shards | Requests per job | Requests per run | Runs per hour at 1,000 requests | With one report job |
| --- | --- | --- | --- | --- | --- |
| 1 | 1 | 20 | 20 | 50 | 52 |
| 1 | 4 | 35 | 140 | 7 | 40 |
| 6 | 1 | 25 | 150 | 6 | 34 |
| 6 | 4 | 40 | 960 | 1 | 15 |

This is the usual case. Each count includes one request for the start of the job, which gives the duration of the job and a time from GitHub's clock. A re-run adds one request to list its earlier attempts. The report job of a re-run of one test job adds 3: that list, the new record, and the history that the report job of the first attempt saved. The first run in a new project adds up to 15, because it looks at 20 runs instead of 5. The first run of a new matrix value or job, with a report job, adds 31: the lists and the histories of 15 more runs, and its own record. A search adds one request for each run with a full history whose commit is not among the last 100 of the default branch: at most 5, and at most 20 while it has read no full history (section 8.3). The comment also needs one GraphQL query, which has a limit of its own.

With 6 environments and 4 shards, one run per hour would use almost the whole limit, and other actions in the repository share it. Reaching the limit is safe, because jobs fall back to record-only files, but history would hardly ever be read. There are therefore two ways to set up the Action:

| Project | Setup |
| --- | --- |
| One job (quickstart) | The flakeverdict step does everything (`mode: full`, the default) |
| Matrix or shards (recommended there, on its own docs page) | Each test job runs flakeverdict with `mode: collect`, which only uploads its record-only file. One final job with `mode: report` reads the history once, merges all records, writes one summary and one comment, and uploads one artifact with a history file for each job key |

The final job needs 17 requests per run, and one more for each test job, to download its record. It downloads the records of earlier runs only where no full history holds them. Each test job needs one, for its own start time. That gives the last column. `gate` comes on top of that. The matrix setup also stops matrix jobs from overwriting each other's comment, and shards no longer multiply the storage in section 8.7. The cost is one more job in the workflow file, and results that appear only when all test jobs have finished.

**`gate` stays in each test job,** because it needs that job's own result. It needs `.flakeverdict/` from the commit that section 9.6 names:

1. If the checkout contains that commit, it reads the files from git. This costs no request.
2. Otherwise it uses the API: 2 requests per job for the two files, 1 more to read the commit when one of them is not there, and 1 more for the newest commit on another branch than the default.

`gate` asks only when a test failed, or, with `fail-on-new-flaky`, when a test passed only on a retry. If every failure is quarantined and the test step failed, or if a test would be called new flaky, one more request reads the start time of the job (section 11.2). In the worst case, with 6 environments and 4 shards and a failure in every job, a project without `config.json` makes 161 requests per run, or 6 runs per hour. With the base commit in the checkout it is 89 requests, or 11 runs per hour.

`gate` uses the commit id from the pull request event and not the name `origin/<base>`. Tests that ran earlier in the same job can move a branch name in the checkout, but with `GIT_NO_REPLACE_OBJECTS=1` they can't change what a commit id shows. `actions/checkout` fetches [only one commit by default](https://github.com/actions/checkout#readme), so the docs page shows how to fetch the base commit too.

Both setups ran on a real matrix (24 December 2026). Between 5 and 20 requests of the repository's limit were used from before a run of two test jobs and a report job to after it, with whatever else ran in that time.

### 10.5 Size of the HTML report

Only tests with a failure of their own get a row (section 4.4). One row takes about 373 bytes, including the results of 100 runs. These sizes were measured on Node 24.24. If the page's own code takes 0.2 MB, which is an assumption, 2 MB has room for about 4,800 rows, or about 2,100 when messages use their full 1 MB. Listing all 9,900 tests would take 2.86 MB. That is less than 9,900 × 373 bytes, because a row without its own failures is shorter. When there are more rows than fit, the least important ones are left out and counted, as in the job summary.

**The timeline** comes from two fields of the report object. `runs` lists the run attempts of the raw window, oldest first; the shards of one attempt share an entry. Each listed test has `timeline`, one character for each of them: `p` passed, `f` failed, `b` failed and passed, `x` failed in a mass failure that does not count, `.` no result. A skip and a test that did not run look the same. The current run is not in it.

**Messages have their own limit.** Up to 64 KB is kept from each failure (section 9.2), so about 30 long messages would fill the whole report. In the HTML report:

* each message is cut to 2,000 characters and ends with a visible "truncated" marker;
* after 1 MB of messages in total, no more are added, and the report says "messages of 120 failures left out".

The full text is still in the runner's own report.

**The whole file** is at most 2,000,000 bytes. Where more rows and items than that are given, the last ones are left out and counted. A page with several reports, one for each job key, has one limit for all of them, so the later reports lose their rows first, as in the job summary.

## 11. Failure modes and what the user sees

### 11.1 Principles

* **Nothing fails a build by default.** `gate` is a separate step that the user adds.
* **In the Action, only `gate` can fail a build or excuse a failure.** Every other step reports and ends with success. On the command line, `analyze` and `rerun` also use codes 2 to 5. A CI step that runs them directly then fails even if all tests passed, and the docs show how to allow that. No command except `gate` can turn a red build green.
* **An error in flakeverdict never turns a red build green.**
* **Every message says what happened, what it means for the result, and what to do next.**

| Exit code | Meaning |
| --- | --- |
| 0 | Success. For `gate`: the build may pass |
| 1 | Policy failure. For `gate`: the build must stay or become red |
| 2 | Wrong use of the command line, or a missing or wrong input of the Action |
| 3 | An input file is missing, damaged or over a limit |
| 4 | `rerun` stopped with at least one test undecided |
| 5 | flakeverdict itself failed. For `gate`: only if the runner's result is not known |

The Action's reporting step always ends with success and shows problems as warnings, with one exception: an input with a wrong value fails the step with 2 before any work. A mistyped `mode: gate` must not end with success. An Action step with `gate` uses the codes in the next table.

**flakeverdict's own errors.** `analyze`, `rerun`, `report` and `doctor` end with 5, because Node's usual code after a crash is 1, which means "policy failure" here. `gate` is different: it prints the error and ends with the test runner's own exit code, never adjusted for quarantine. In the Action, where only the outcome is known, it ends with 1 for `failure` and 0 for `success`. It uses 5 only when the result is not known at all. An error in `gate` therefore changes nothing in either direction.

There is one exception. A `gate` process that is killed from outside, for example because memory ran out, can't choose its code. The step is then red even if the tests passed.

### 11.2 `gate`

Quarantine turns a red result green only when all three of these hold:

1. the runner's result is known;
2. the report is proven to be **fresh**, which means it was written after the tests began;
3. the report has at least one failure, and every reported failure has an active quarantine entry.

There are three ways to use it. The docs recommend the first:

| Way | Runner's result | How freshness is proven |
| --- | --- | --- |
| `flakeverdict gate -- <test command>` | `gate` runs the command itself | It notes the time before it starts the command |
| Action step with `mode: gate` and `test-outcome` (example below) | From the input | The start time of the job, read with one API request |
| `flakeverdict gate --runner-exit <code>` | From the option | Only with `--started-at <ISO time>`. Without it, quarantine is advice only |

The command line works without `continue-on-error`: the exit code of `gate` is the result of the step. A step in the Action can't change the result of an earlier step, so there the test step needs `continue-on-error: true`, and `gate` decides:

```yaml
permissions:
  contents: read
  actions: read

steps:
  - uses: actions/checkout@v7

  - name: Test
    id: tests
    continue-on-error: true
    run: pnpm test

  - name: Gate
    if: ${{ !cancelled() }}
    uses: thenamakop/flakeverdict@v0
    with:
      mode: gate
      reports: reports/*.xml
      test-outcome: ${{ steps.tests.outcome }}

  - name: Report
    if: ${{ !cancelled() }}
    uses: thenamakop/flakeverdict@v0
    with:
      reports: reports/*.xml
      environment: ${{ toJSON(matrix) }}
```

* **`gate` comes before the report step.** The report step reads the status of the job, and with `continue-on-error` the job still looks passed until `gate` has failed it. In the other order, a failure outside the tests could leave the comment saying that all tests pass.
* **`continue-on-error` hides every test failure until `gate` runs.** Use it only together with the gate step. Without that step, a failed test run is green.
* **`outcome`, not `conclusion`.** With `continue-on-error`, GitHub reports `conclusion` as `success` even when the tests failed.
* **A wrong step id gives an empty value,** not an error. `gate` therefore fails when `test-outcome` is empty or not a known value, because it can't prove the test result. It also fails for `cancelled` and `skipped`, because then the tests did not finish.
* **`if: ${{ !cancelled() }}`** makes both steps run when an earlier step failed. Without it, the reporting step would miss failures wherever `continue-on-error` is not set, and the history would hold mostly passes.
* **`test-exit-code` is optional.** It forwards the exit code of the test command, so that `gate` can tell failed tests from other problems (11.3, point 4). `outcome` alone can't show that.

A report that is older than the start time is rejected. Freshness matters on self-hosted runners, where files from an earlier job can still be there. If the test command crashes before it writes a report, `gate` would otherwise read the old one and hide the crash.

* **Clocks.** The start time of the job comes from GitHub's clock, and the time of the file from the runner's. The Action compares the two clocks, using the `Date` header of the same API response, and corrects the difference.
* **Limit of the Action.** It proves only that the file was written during this job. A report from an earlier step of the same job, or one that is checked in to the repository, still looks fresh. Running the command through `gate` has no such gap.
* **The job's own entry.** The Action finds it through [`job.check_run_id`](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#job-context), which it takes, with the job status, from the input `job-context` (default `${{ job.check_run_id }} ${{ job.status }}`). If the id is missing, or the API has no such job, freshness counts as not proven. A real run filled the input, and the API answered for that id (24 December 2026).

**A report must show every failure that it counts.** A suite that holds no other suites declares `failures` and `errors`. It is compared with what it shows: the test cases that hold a failure, plus the test cases that hold an error, plus such elements directly in the suite. A case that holds both counts twice, because a runner can declare it once under each. Several elements of one kind in one case count once. When a suite declares more than it shows, a failure is missing from the report, and the missing one may not be quarantined. So, unless the runner passed, the report counts like one of several that was rejected: quarantine does not apply. It changes nothing for a passed run. No suite in the reports of the eight runners that the tests hold declares more than it shows.

**The counts at the top count too.** A `testsuites` element can declare `failures` and `errors` of its own. When they add up to more than the whole report shows, and no suite is named already, a failure is missing in the same way. One reporter adds these up in its own manner: gotestsum's `errors` at the top also counts lines that a build wrote, so in a Go report, one with a `go.version` property, only `failures` at the top is compared. A lost error that such a report counts only there is not seen.

The table below refers to four rules:

1. The runner's result is an explicit input.
2. If the runner failed and the report shows no failure, the result stays red.
3. Without the runner's result, `gate` can only add red.
4. Red turns green only under the three conditions at the start of this section.

| Failure mode | What the user sees | Exit code | Can the runner's result change? |
| --- | --- | --- | --- |
| Rule 1: the runner passed and its result was given | "tests passed" | 0 | No |
| Rule 1: the runner failed, and a reported failure is not quarantined | The failures that are not quarantined, each with its verdict | 1 | No, stays red |
| Rule 2: the runner failed, but the report shows no failure | "the runner failed outside the reported tests" | 1 | No, stays red |
| Rule 3: the runner's result was not given, and a failure is reported | The failures, and "add --runner-exit so that quarantine can apply" | 1 | Only by adding red |
| Rule 3: the runner's result was not given, and only quarantined tests failed | "quarantine is shown as advice only, because the runner's result was not given" | 1 | Only by adding red |
| Rule 3: the runner's result was not given, and nothing failed | "no failures reported; the runner's result was not given" | 0 | No |
| Rule 4: the runner failed, and every reported failure is quarantined | "result changed to pass: all N reported failures are quarantined. Report files read: M. Any other failure cause in this step is hidden." | 0 | **Yes, red to green** |
| Rule 4, known gap: as above, and the runner also failed for a reason that is not in the report | The same message. `gate` can't see the second reason | 0 | **Yes, red to green, wrongly** (11.3) |
| Rule 4: the runner's exit code means something other than "tests failed", or the command was killed | "the runner reported a problem other than failed tests, so quarantine does not apply" | 1 | No, stays red |
| Action: `test-outcome` is empty or not a known value | "test-outcome is missing, so the test result can't be proven. Check the step id in steps.<id>.outcome" | 2 | Only by adding red |
| Action: `test-outcome` is `cancelled` or `skipped` | "the test step did not finish, so there is no result to check" | 1 | Only by adding red |
| Rejected report | "report.xml was rejected: <reason>. Quarantine does not apply". The code depends on the runner: passed, failed, not given | 0, 1, 3 | No. Only by adding red if not given |
| Old report | "report.xml is older than this test run, so it was rejected". Same order | 0, 1, 3 | No. Only by adding red if not given |
| Several reports, and one is old or was rejected, or one name or pattern matches no file | Results from the others, and that file by name. Quarantine does not apply. The code is for no other failure, in the same order | 0, 1, 3 | No. Only by adding red if not given |
| A suite, or the top of a report, declares more failures and errors than is shown, and the runner did not pass | "report.xml declares 2 failures and errors in the suite unit and shows 1, so a failure is missing from the report. Quarantine does not apply", or "declares 2 failures and errors at its top". The code is as for several reports with one rejected | 1, 3 | No. Only by adding red if not given |
| The report's age is unknown, and every reported failure is quarantined | "quarantine is shown as advice only, because the report could be from an earlier run; use `flakeverdict gate -- <command>` or --started-at" | 1 | No, stays red |
| No report found | "no report matches reports/*.xml". The code depends on the runner: passed, failed, not given | 0, 1, 3 | No. Only by adding red if not given |
| The runner passed, but the report shows a failure | "the runner passed, but the report has N failures; is it an old file?" | 0 | No, stays green |
| A new flaky test, with `--fail-on-new-flaky` | "new flaky test: ..., and --fail-on-new-flaky is set". This wins over quarantine | 1 | **Yes, green to red,** because the user asked for it |
| `--fail-on-new-flaky`, and `.flakeverdict/` could not be read from the merged commit | "fail-on-new-flaky was not checked, because quarantine could not be read", and why. It is not known whether a flaky test is new | As without the option | No |
| `gate` itself has an error | "flakeverdict failed: <reason>. Quarantine was not applied" | The runner's own code. If it is not known, 5 | No. Only by adding red if not known |

These cases decide whether a failure counts as quarantined:

| Failure mode | What the user sees | Exit code | Can the runner's result change? |
| --- | --- | --- | --- |
| The quarantine entry has expired | "quarantine for ... expired on 2026-12-01" | 1 | No, stays red |
| The entry was added in this pull request | "this failure would be quarantined once the entry is on the base branch; merging this PR with this test red is expected" | 1 | No, stays red |
| `.flakeverdict/` can't be read from the merged commit, or the quarantine file is damaged | "quarantine could not be read, so it was treated as empty" | 1 if a test failed | No, stays red |
| The failing test has an ambiguous id | "quarantine does not apply: 2 tests share this id" | 1 | No, stays red |
| The entry names another source file, or the report can't show the file (section 9.6) | "quarantine does not apply: the entry is for src/a.test.ts" | 1 | No, stays red |
| The merged commit is not known, outside GitHub Actions | "quarantine was not applied; add --base <commit>" | 1 if a test failed | No, stays red |
| A run problem, such as a file that failed to load | "problem outside any test: ...". It has no id, so it can't be quarantined | 1 | No, stays red |

**A new flaky test** is one with definitive evidence in this job's own report, for example a pass on a runner retry, and no quarantine entry. This needs no history. The entry is that of the merged commit. When its files could not be read, the check is not made, so an error of GitHub or git can't turn a passed run red. A quarantine file that does not exist was read: it is empty. Without a merged commit, outside GitHub Actions and without `--base`, nothing failed to be read, so the check is made against no entry.

**Order of checks.** A missing or unusable `test-outcome` comes first, then errors in `gate` itself, then the runner's result, the reports, `--fail-on-new-flaky`, and quarantine last. A command that can't be started ends with 2, and one that is killed keeps the build red.

The first failure mode table was checked with a script that tries all 504 combinations of runner result, report state, failures, policy and internal error. Each has a defined result. Red turned to green in 2 of them, both with all three conditions. An internal error with a known runner result never changed it, in 180 combinations. An empty, unknown, `cancelled` or `skipped` outcome was never green, in 144.

### 11.3 The known gap in rule 4

If a quarantined test fails and the runner also fails for a reason that is not in the report, such as a coverage limit, both causes share one exit code. The build turns green and the second cause is hidden.

1. From one exit code, `gate` can't tell the two causes apart, and the documentation says so plainly.
2. The quickstart and the docs put coverage, lint and other limits in separate steps from the test command. The `gate` docs explain why.
3. Whenever `gate` changes a result to pass, it prints the message from the table and writes it to the job summary. The message says how many report files were read.
4. Where a runner's exit codes separate the causes, `gate` turns a result green only for the "tests failed" code. In the Action this needs the `test-exit-code` input. The codes seen in real runs:

| Runner | Failed tests | Other problems | Can `gate` tell them apart? |
| --- | --- | --- | --- |
| cargo-nextest | 100 | 101 build, 105 setup script, 4 no tests, 2 usage | Yes |
| pytest | 1 | 2 collection error, 3 internal error, 4 usage, 5 no tests, **1 pytest-cov threshold** | Only without a coverage threshold |
| Vitest | 1 | 1 for load errors, unhandled errors, coverage threshold, configuration | No |
| Jest | 1 | 1 for load errors, coverage threshold, configuration | No |
| Go (gotestsum) | 1 | 1 for build errors and unknown packages | No |
| Maven Surefire | 1 | 1 for compile errors and `failOnFlakeCount` | No |
| Playwright | 1 | 1 for load errors, global setup, usage | No |

**A report pattern can't show that a report is missing.** In a monorepo, `packages/*/junit.xml` still matches when one package crashes before it writes its report. If the other reports hold only quarantined failures, the build turns green and the crash is hidden. Name each report file: a named file that is missing keeps quarantine out. The documentation and `gate --help` say so.

### 11.4 Reports and results

Here the exit code is that of `analyze` on the command line. The Action shows the same text as a warning and ends with 0. The last column is about the Action. In a CI step that runs `analyze` directly, code 3 adds red.

| Failure mode | What the user sees | Exit code | Can the runner's result change? |
| --- | --- | --- | --- |
| Oversized report | "report.xml has more than 1,000,000 tests, so it was rejected; split the job or raise max-tests" | 3 | No |
| Damaged report, or one with a `DOCTYPE` | File, line and reason. Other files are still used | 3 | No |
| A suite declares more failures and errors than it shows | `gate` says so and applies no quarantine, unless the runner passed (section 11.2). `analyze` and the history use the results that are there | 0 | No |
| Illegal characters in a report | "report.xml: 14 illegal characters were replaced with �" | 0 | No |
| Unsupported or contradictory encoding | "report.xml is UTF-8, but its XML declaration says ISO-8859-1". Other files are still used | 3 | No |
| No report, or a report without tests | "no test results found", and the pattern that was used | 3 | No |
| Unknown runner | "runner not recognized, using general rules; set dialect to improve this" | 0 | No |
| Ambiguous ids | "ambiguous identity" with a count and the source files | 0 | No |
| Unstable names | "unstable name", with a suggested `normalize` pattern | 0 | No |
| Matrix jobs that look the same | The warning from section 2.6, with the line to add | 0 | No |
| Not enough runs | "n passes in a row so far, N needed" | 0 | No |
| An unsettled mass failure | "a real break or an outage; re-run to tell" | 0 | No |
| Invalid `.flakeverdict/config.json`, such as an alias loop | File and reason. The run is shown without these settings and is not added to history, because its ids could be wrong | 3 | No |

### 11.5 History

History problems never change an exit code:

| Failure mode | What the user sees | Exit code | Can the runner's result change? |
| --- | --- | --- | --- |
| First run | "no history yet", and the results of this run | 0 | No |
| The job was renamed, or a matrix value changed | "no history for job 'unit-tests'; the workflow has history for 'test'" | 0 | No |
| The upload of the history failed | "history was not saved: <reason>" | 0 | No |
| Still over the size limit with 10 runs | "history is off: ...; raise history-max-size" | 0 | No |
| This run checked out another commit or branch | "this run was not added to history, because it tested another commit". With a report job, the test jobs still send their results, and the report job shows them | 0 | No |
| After a re-run, two records of one attempt have the same job key and shard, as matrix jobs without `environment` do | Which job ran again is not known, so none of their records is left out. `failed-tests` is empty, and the summary says so and names the `environment` input | 0 | No |
| History expired | "no trusted run in the last 14 days, starting fresh", and advice to add a nightly run | 0 | No |
| A new matrix value or job, with a report job | "job ... is in none of the last 20 runs, starting a new one", or, when records of it were found, "no full history of job ..., starting a new one with 3 earlier records" | 0 | No |
| History can't be downloaded, read or checked | "history unavailable: <reason>. This run was saved and will be added later". A run that can't write the history, such as a pull request, says instead "The results of this run count for re-runs of this run only" | 0 | No |
| The commits of all histories were removed from the default branch | "the commits of 6 runs with a history are no longer on main, starting a new one" | 0 | No |
| Request limit reached | The same, with a link to the matrix setup (section 10.4) | 0 | No |
| Missing `actions: read` | "add actions: read to use history" | 0 | No |
| Written by a newer version | "history was written by a newer flakeverdict; update this one" | 0 | No |
| Over the size limit | "history holds 90 of 200 runs because of the size limit; raise history-max-size" | 0 | No |

### 11.6 Pull requests and `rerun`

**When a pull request gets a comment:**

| Latest run | No comment yet | A comment exists |
| --- | --- | --- |
| At least one test failed | Write one | Update it |
| No test failed, but a retry absorbed a flaky failure | Write one | Update it |
| Everything passed | Write nothing | Replace its text with one line: "all tests passing in the latest run" |

A comment is never deleted, so the discussion around it stays readable. The "all tests passing" line is written only when the reports could be read and the runner is not known to have failed. In the Action, that also needs the job status from `job-context` (section 11.2): without it, the line is not written. Otherwise an existing comment is left as it is. With a report job the line also says how many test jobs sent results, because a job that sent nothing can't be noticed otherwise. An environment that sent results in the newest history of a report job, and sent none now, is named below it and in the summary, without saying why: many projects run a smaller matrix on pull requests, so it is a note and no warning. One line names up to 5, then "and N more". This note is left out where the results of a job could not be read, and the "all tests passing" line is not written then either.

A re-run that finds nothing of an earlier attempt (section 8.3) says so under the "all tests passing" line, which then does not stand alone. It does not write a new comment for that. Each comment starts with the file of its workflow and the id of its job, both as code and cut like any name, because several workflows and jobs comment on one pull request. Each comment names the commit and the run it describes. If an update fails, the old comment could be wrong, so the job summary starts with a warning: "the pull request comment could not be updated; it still describes commit ffac537".

As in 11.4, a CI step that runs `rerun` directly fails with the codes below.

| Failure mode | What the user sees | Exit code | Can the runner's result change? |
| --- | --- | --- | --- |
| Pull request from a fork, or no permission to comment | The job summary only, with the reason | 0 | No |
| `pull_request_target` | "this event is not supported", with a link to the reason. Nothing is analyzed | 0; with `mode: gate`, 2 | Only by adding red |
| The comment can't be updated | A warning at the top of the job summary | 0 | No |
| Writing the comment fails in an unexpected way | A warning, and the job summary as usual | 0 | No |
| Comment too large | The most important rows, and "and N more" | 0 | No |
| Summary too large | The most important rows, and "and 340 more" | 0 | No |
| A test job of a matrix sent no record | "results from 23 test jobs", and, where its environment sent results in the newest history, "no results in this run from job `test` (`{"node":22}`), which sent results in the newest history" | 0 | No |
| The record of a test job can't be read | "results from 20 of 24 test jobs; 4 could not be read", and no `failed-tests` output | 0 | No |
| `rerun` reached its time or run limit | "3 tests decided, 1 undecided after 41 runs in 30 min" | 4 | No |
| The command of `rerun` or `gate` can't be started | The command and the system's error | 2 | No |
| The `rerun` command writes no report | "run 1 wrote no report to <path>", and `rerun` stops | 3 | No |

### 11.7 Known limits

These are accepted, and the user documentation lists them:

* **"Re-run all jobs" hides what the earlier attempt saw.** GitHub deletes its artifacts, so a test that failed and then passed on one commit is not found, unless another run had saved the first attempt's record in between. On the default branch that record is lost for the history too. "Re-run failed jobs" keeps it (section 8.3).
* **A `gate` process that is killed from outside turns the step red,** even if the tests passed (section 11.1). It can't choose its exit code. This is the safe direction.
* **The Action proves only that a report was written during this job.** A report from an earlier step of the same job, or one that is checked in to the repository, still looks fresh (section 11.2). `flakeverdict gate -- <test command>` does not have this gap and is recommended.
* **100 runs that saved only record-only files, without a reset of `history.generation`,** keep a new history from starting while the key shows in them and the time runs out (section 8.3). It ends when those runs expire, 14 days by default.
* **Large matrices can use up the API requests** (section 10.4). In the worst case, with 6 environments and 4 shards, the matrix setup allows 7 runs per hour on pull requests, or 11 when the checkout contains the base commit. Without the matrix setup it is 1. When the limit is reached, runs continue without history and nothing is lost for good.
* **The count of entries that are not tests is not stored in history** (section 3.6). A report built only from stored records shows 0 for it.
* **Git LFS set up only in the repository** (`git lfs install --local`). When flakeverdict asks git for local changes, a filter that only the repository names is not run, because a repository can name any program there, so an LFS file could be reported as changed, and the run would then count as made from a tree with local changes. It did not happen on a GitHub runner with `lfs: true` in the checkout (24 December 2026).
* **A Go job whose re-run passed counts as a lost run.** A gotestsum report does not show what the runner decided, so a test with one failed entry counts as failed (section 3.5). With `--rerun-fails` the job may well have passed, and the impact score (section 6.2) then charges the whole job time instead of the time of the re-run. It can overstate what such a test costs, and it changes no status.

## 12. Scope

### 12.1 Not in v0.1.0

These are entries for the roadmap:

| Feature | Plan section | Why not now |
| --- | --- | --- |
| `--git` mode: check whether a test or its imports changed between two results | 6.2 | It was meant to keep real regressions from looking like flakiness. Counting failure streaks (section 4.5) already does most of that, because a bug and its fix make only one streak |
| Order-dependence hint: a test that fails only when the full suite runs | 6.7 | It needs runs of single tests, and `rerun` can't do that for every runner |
| History on other CI systems, such as GitLab or Jenkins | 2 | flakeverdict can't check there which runs to trust. Single reports, `rerun` and `gate --base` work anywhere. Results saved with `--history` count as local, so two CI runs of one commit are never compared. The docs say so |
| Settings for the environment: an `environment-key` that replaces the default, and a list of further matrix keys to ignore | none | The `environment` input already names the environment, and nobody has needed more |

### 12.2 Carried over from section 7 of the plan

These parts of the plan stay valid and are not repeated here:

* **The command list (7.1):** `analyze`, `rerun`, `gate`, `quarantine add/remove/list/export`, `report --html` and `doctor`. This document adds options and exit codes 4 and 5.
* **The HTML report (7.3):** one file with inline CSS, JavaScript and data, no network requests, and a strict Content-Security-Policy. Its views are the summary, ranked flaky and suspect tables, pass and fail timeline per test, clusters and quarantine status. It works with a keyboard and has light and dark themes. This document adds what it lists (section 4.4), its size limits (section 10.5) and its rule for messages (section 9.4). It lists the quarantine entries as expired, about to expire (14 days or less, *tunable*) or active.

Everything else in section 7 is replaced: the steps of the Action (sections 8 and 10.4), its security rules (section 9), and the rules for `gate` and quarantine (sections 9.6 and 11.2).
