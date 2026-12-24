# The GitHub Action

Start with the [README](../README.md#github-action). This page holds the details. There is no release yet, so use the Action by the full SHA of a commit: `thenamakop/flakeverdict@<full commit SHA>`.

## Setups

| Your tests | Setup | Example |
| --- | --- | --- |
| One job | One step, which does everything (`mode: full`, the default) | [single-job.yml](examples/single-job.yml) |
| A matrix or shards | Each test job uses `mode: collect`, which only uploads its results. One job after them uses `mode: report`, which reads the history once and writes one summary and one comment | [matrix.yml](examples/matrix.yml) |
| Known flaky tests should not turn the run red | A step with `mode: gate` after the test step, then a step that reports | [gate.yml](examples/gate.yml) |

Run the flakeverdict step also when tests failed (`if: ${{ !cancelled() }}`). Those are the runs that say the most.

In a matrix, pass `environment: ${{ toJSON(matrix) }}`, so that each environment has its own history. Without it, the operating system and architecture name the environment, and jobs that differ in anything else look the same.

## Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `mode` | `full` | `full`, `collect`, `report` or `gate` |
| `reports` | none | JUnit XML files or patterns, one per line. Needed in every mode but `report` |
| `environment` | operating system and architecture | Names the environment of a matrix job, as JSON |
| `environment-fingerprint` | none | Any text that changes when the environment does, such as a hash of the installed dependencies |
| `test-outcome` | none | `steps.<id>.outcome` of the test step (not `conclusion`). `gate` fails without it |
| `test-exit-code` | none | The exit code of the test command, so that `gate` can tell failed tests from other problems |
| `dialect` | found from the reports | `generic`, `vitest`, `jest`, `pytest`, `nextest`, `gotestsum`, `surefire` or `playwright` |
| `max-tests` | `1000000` | A larger report is rejected |
| `retention-days` | `14` | For how many days a history artifact is kept |
| `history-max-size` | `15` | The largest history file, in MB (1,000,000 bytes) before zipping |
| `comment` | `true` | Write a comment on the pull request |
| `html-report` | `false` | In `full` and `report`, upload the result as [an HTML page](#the-html-report) |
| `fail-on-new-flaky` | `false` | Make `gate` fail when this run shows a flaky test that is not quarantined |
| `github-token` | `${{ github.token }}` | The token for the GitHub API |
| `job-context` | set by itself | The id and the status of the job. Don't set it |

## Outputs

| Output | Value |
| --- | --- |
| `failed-tests` | Tests that failed in the reports of this run. A test that passed on a retry is not counted. Empty when a report could not be read |
| `flaky-tests` | Tests that are flaky in the history that was read, without the results of this run. Empty when no history was read |
| `suspect-tests` | The same for suspect tests |
| `broken-tests` | The same for broken tests |
| `history` | `saved` (a history was uploaded), `record-only` (only the results of this run were uploaded) or `not-saved`. Empty when the step stopped before that |
| `gate-result` | In `mode: gate`, why it ended as it did: `tests-passed`, `passed-with-failures`, `quarantined`, `not-quarantined`, `failed-outside-tests`, `runner-other`, `runner-stopped`, `outcome-missing`, `no-usable-report`, `partial-report`, `age-unknown`, `new-flaky` or `tool-error`. Empty in the other modes |

## Permissions

A workflow that lists `permissions` gets only what it lists. Each feature that lacks its permission is turned off with a message that names it.

| Permission | Used for | Without it |
| --- | --- | --- |
| none | The job summary, and uploading artifacts | |
| `actions: read` | Reading earlier histories, and the start time of the job | No history. `gate` can't prove how old a report is, so a quarantined failure stays red |
| `contents: read` | On a private repository: checking the commit of a history, and reading the quarantine from a commit | History is not read, and `gate` treats the quarantine as empty, so failures stay red |
| `pull-requests: write` | The pull request comment | No comment. The job summary is still written |

The token is sent only to the GitHub API. It is never printed or stored.

`pull_request_target` is not supported, because it gives the code of a pull request a chance to run with write access. The Action stops with a warning, and a step with `mode: gate` fails.

## The history

There is no server. Each run on your default branch uploads a new copy of the history as a workflow artifact, and later runs read the newest copies and merge them.

* **Only trusted runs count:** runs of the same workflow, started by `push`, `schedule` or `workflow_dispatch`, on the default branch of this repository, at a commit that is still on that branch.
* **A pull request reads the history and never changes it.** It uploads only its own results, so that a re-run of the same run can compare the attempts.
* **What is kept:** test names, results, durations and a fingerprint of each failure. Failure messages are not stored.
* **How long:** artifacts expire after 14 days (`retention-days`). Inside a history, the newest 200 runs are kept in full, and older ones as totals.
* **Storage:** every run uploads a full copy. A history of 10,000 tests and 200 runs without shards was under 1 MB zipped, measured with made-up results. GitHub limits [artifact storage](https://docs.github.com/en/billing/concepts/product-billing/github-actions) for private repositories, so a busy one may want a shorter retention.
* **Starting over:** raise `history.generation` in `.flakeverdict/config.json`, for example after a harmful dependency was removed.

Problems with the history never fail a job. The job summary says what happened.

### Why a nightly run

A test is shown as flaky when it both passed and failed on one commit. Ordinary pushes rarely run one commit twice. A scheduled run of the unchanged default branch does. It also uploads a fresh history, so a quiet project does not lose it after 14 days.

## The pull request comment

On a pull request, a comment is written when a test failed, or when a retry absorbed a failure. Once it exists, it is updated, and says "all tests passing in the latest run" when that is so. Each workflow and job that reports keeps its own comment. It holds no failure messages.

## The HTML report

With `html-report: true`, the `full` step, or the `report` job of a matrix, also uploads the result as one HTML page: an artifact of its own, `flakeverdict-report-<attempt>-<random>.html`, without a zip around it. The job summary links to it. The link needs a GitHub sign-in, and stops working when the artifact expires (`retention-days`). The pull request comment does not change.

* **It holds test names**, verdicts, counts, the environments and the pass and fail history of the listed tests. It holds **no failure messages**, because others can read the artifacts of a public repository. A test name that contains a secret is published.
* **It has no quarantine list.** The checked-out file can be edited by a pull request. `flakeverdict report --html` on your machine shows the list.
* **It is one more file each run**, kept for `retention-days`. That is why it is off by default.
* The history is never read from it. A failed upload is a warning and changes nothing else.

The page needs no network. Its policy lets no other script run.

## Quarantine

`gate` reads `.flakeverdict/quarantine.json` from a commit that the change under test can't edit: on a pull request, the base commit. Entries are added with the [command line](../README.md#known-flaky-tests), and count once they are merged.

* The test step needs `continue-on-error: true` and an `id`, and the `gate` step decides how the job ends. **Never use `continue-on-error` without the gate step:** failed tests would pass.
* Put the `gate` step before the step that reports.
* `gate` turns a failed run green only when the report was written during this job and every failure in it is quarantined. It can't see a second reason for a failed test command, such as a coverage limit, so keep those in their own steps.
* It prevents mistakes and is not a security barrier. A change can edit the workflow or the report. Branch protection and required reviews are the barrier.

## More limits

The [README](../README.md#limits) has the main ones. Also:

* Vitest, Jest and pytest do not write the earlier attempts of a retried test into their reports. To get evidence from a re-run, re-run the failed jobs.
* GitHub allows the workflow token 1,000 API requests per hour for the whole repository. A large matrix without a report job can use them up. Runs then continue without history.
* `gate` proves only that a report was written during this job, not that the test step of this job wrote it.
* GitHub Enterprise Server was not tried.
