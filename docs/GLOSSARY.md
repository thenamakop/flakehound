# Glossary

The words flakeverdict uses, with one meaning each. The [detection model](designs/detection-model.md) explains the rules behind them.

## Test results

| Term | Meaning | Avoid |
| --- | --- | --- |
| **Attempt** | One execution of one test, including a runner's retries. | try, retry result |
| **Run** | One CI workflow run, as seen by one job. Its re-runs and shards count as the same run. | build, execution |
| **Run attempt** | GitHub's number for a re-run of that run. | attempt |
| **Iteration** | One execution of the test command by `flakeverdict rerun`. | run, attempt |
| **Environment** | The matrix values of a job, or its operating system and architecture if none are given. | platform |
| **Ambiguous** | An id that appears more than once without proof of a retry. It gets no status. | duplicate |

## Status of a test

| Term | Meaning | Avoid |
| --- | --- | --- |
| **Status** | What a test is like, judged from its history: broken, stable, flaky, suspect or insufficient data. | label |
| **Flaky** | A test whose outcome changed on the same code. The cause may be the test, the code it tests or the environment. | unstable |
| **Suspect** | A test that keeps failing now and then, without proof on one commit. It needs more runs and never counts as a pass. | probably flaky |
| **Broken** | A test that fails consistently and needs a fix. | failing |
| **Stable** | A test with enough passes in a row to support a claim. It does not mean "not flaky". | passing, healthy |
| **Insufficient data** | A test with too few results for any other status. | unknown |
| **Environment-dependent** | A test that always fails in one environment and always passes in the others. This is a message next to the status, not a status. | flaky on Windows |
| **Definitive evidence** | A pass and a failure of one test on the same code. | proof of flakiness |
| **Failure streak** | An unbroken series of failures of one test. A bug and its fix make one streak. | flip |
| **Runs needed** | How many runs without a failure support a claim about a test. Inside `flakeverdict rerun` it counts iterations. | sample size |

## One failure

| Term | Meaning | Avoid |
| --- | --- | --- |
| **Verdict** | What happened in one failure of one run, for example "new failure on this PR". | status |
| **Fingerprint** | A short code for the normalized text of a failure. Two failures with the same fingerprint are treated as the same failure. | error hash |
| **Mass failure** | Many tests of one job failing together in one run attempt. It is unsettled, transient or confirmed. | outage |
| **Unsettled** | A failure in a mass failure that no later result has decided. It counts as neither pass nor fail. | pending |
| **Transient** | A failure in a mass failure whose test then passed on the same commit. This describes a pattern, not a proven cause. | environment-dependent |
| **Confirmed** | A failure in a mass failure whose test failed again without a pass in between. | broken |
| **Recurring** | A failure that would be transient, of a test in a group that keeps failing together. It counts like any other failure. | |

## Across runs

| Term | Meaning | Avoid |
| --- | --- | --- |
| **History** | The stored results of earlier trusted runs of one job in one environment. | database, cache |
| **Trusted run** | A run on the default branch of the repository itself, not from a pull request. Only trusted runs add to the history. | main run |
| **Cluster** | A set of flaky or suspect tests that tend to fail in the same runs and may share a cause. | correlated tests |
| **Impact** | The CI minutes per week that a test's flakiness really cost. | severity, score |

## Decisions about a build

| Term | Meaning | Avoid |
| --- | --- | --- |
| **Gate** | The optional step that decides whether a failed test run fails the build. | check |
| **Quarantine** | A list, written by people, of known flaky tests whose failures may be excused until an expiry date. | skip list, mute |
