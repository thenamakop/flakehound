# Evaluation

This page shows how well flakeverdict finds flaky tests. We measured it on a benchmark where the flaky tests are known, because we made them from a seed.

## The answer

The history measured here has one run for each commit, plus a second, nightly run for every fourth commit. The numbers are after 200 runs, on seeds 201 to 205. A **result** is one test in one seed. There are 420 tests, so five seeds give 2,100 results, and 550 of them belong to flaky tests.

**It found 476 of the 550 flaky results** with the status `flaky`, and 484 with `flaky` or `suspect`.

| Flaky test | Called `flaky` | `flaky` or `suspect` |
|---|---|---|
| Fails 1% of runs | 80 of 150 | 86 of 150 |
| Fails 5% of runs | 148 of 150 | 150 of 150 |
| Fails 20% of runs | 150 of 150 | 150 of 150 |
| Depends on test order, fails 1 in 3 | 48 of 50 | 48 of 50 |
| Depends on timing, fails 1 in 10 | 50 of 50 | 50 of 50 |

**It missed 74 results:** 35 called `stable`, 29 `insufficient data`, 8 `suspect` and 2 `broken`. 70 of the 74 are tests that fail 1% of runs.

**It wrongly accused every outage test.** All 80 tests that fail only in an outage are called `flaky`, in every seed: 400 of 400 results. None of the other 1,150 results of tests that must not be accused is called `flaky` or `suspect`. Those are 230 different tests that behave the same in every seed, each seen five times.

| `flaky` | With the outage tests | Without them |
|---|---|---|
| Precision | 54.3% | 100.0% |
| Recall | 86.5% | 86.5% |
| F1 | 66.8% | 92.8% |

With the outages counted, the simple rule "passed and failed" has a slightly higher F1 than `flaky` (67.0% against 66.8%). Without them it is lower (89.7% against 92.8%), because it accuses every fixed test and every regression.

## Setup

* CPU: Intel Core i9-14900HX, 24 cores, 32 threads. At most 16 executions at once.
* OS: Windows 11 Home Single Language, build 26300. We have not run the benchmark on another system.
* Node 24.21.0, pnpm 12.18.0, Git 2.56.0, Vitest 5.1.2, Python 3.13.12 with pytest 8.3.5, Rust 1.99.1 with cargo-nextest 0.9.154.
* Measured on 2026-12-25. The reported numbers use seeds 201 to 205. We measured the settings and `rerun` on seeds 1 to 5.
* One seed is 315 executions of the suites, so five seeds are 1,575. The reported run took 719 s.

The 420 tests are spread over three suites (Vitest, pytest and cargo-nextest) that form one CI job.

| Category | Tests | Behaviour | Flaky? |
|---|---|---|---|
| stable | 200 | always pass | no |
| random | 30 each at 1%, 5% and 20% | fail by a seeded draw | yes |
| order | 10 | fail when another test ran first, 1 in 3 | yes |
| timing | 10 | miss a deadline, 1 in 10 | yes |
| broken | 10 | always fail | no |
| fixed | 10 | fail before commit 30 | no |
| regression | 10 | fail in commits 60 to 69 | no |
| outage | 80 | fail only in an outage | no |

## Method

One execution runs the three suites once, for one seed, one simulated commit and one draw. A separate script compares every outcome with what the seed says it must be, and one difference stops the run. flakeverdict's own reader reads the JUnit files, and they become run records as CI would write them.

We compare three shapes of history at the same number of runs, so at the same CI cost. Here, a re-run counts as a run.

| Shape | What 200 runs are |
|---|---|
| (a) one run per commit | commits 1 to 200 |
| (b) plus a nightly run | commits 1 to 160, and a second run of every fourth commit |
| (c) every commit run twice | commits 1 to 100, each with a re-run |

**One run per commit can never give `flaky`.** That status needs a pass and a failure on the same commit. The most such a history can say is `suspect`. Shape (c) gives `flaky` the most chances, because every commit has a second run.

**Outages.** In the first run of commits 20, 48, 76 and 89, the 80 outage tests fail together. In shape (b), commits 20, 48 and 76 also get a nightly run, in which these tests pass. Commit 89 gets none. We chose these commits before we had any benchmark result. While placing them, we looked at what the detector did with made-up records of seeds 101 and 102, so no number uses those two seeds.

**Settings.** We varied seven settings one at a time on seeds 1 to 5, and judged them in shape (b) at 200 runs. Four views count: `flaky`, and `flaky` or `suspect`, each with and without outages. We would have proposed a value only if it met all three of these conditions:

* In at least one view, precision or recall was better than with the default in every one of the five seeds.
* Neither was worse in any seed in any view.
* It accused no category that the default leaves alone.

We left the three settings about mass failures (`massMinFailures`, `massShare` and `recurringRuns`) out of this rule, because four identical outages cannot decide them.

**No tried value was clearly better under this rule**, so the defaults stayed. This does not show that they are the best ones. Four tried values accused no outage test:

* `recurringRuns` 5 switches off the rule for recurring groups here, because there are only four outages. On this benchmark it costs no recall. The benchmark cannot judge it, because it has no group of truly flaky tests that fail together. That is what the rule is there to find, so its loss cannot show here.
* `confidence` 0.8, `failureRate` 0.05 and `failureRate` 0.1 cost recall. They forget evidence sooner, and the outages happen to lie far enough back. That is not the same as telling an outage apart from flakiness.

See the [settings tables](../bench/tables/settings/settings.md).

**Frozen first.** We committed the settings as [`bench/frozen-settings.json`](../bench/frozen-settings.json) (commit `0c9c7a9`, 12:42:56) before the reported run started (12:43:10). We ran the reported seeds once. We changed no setting, test or category afterwards. We added the table of runs until called afterwards, from the data of that run.

**Scoring.** TP counts the flaky results that were called, FP the called results that are not flaky, and FN the flaky results that were not called. Precision is TP / (TP + FP). Recall is TP / (TP + FN) over all flaky results, including those of tests that never failed. F1 is 2 TP / (2 TP + FP + FN). The intervals are Wilson intervals at 95% (for F1, the interval of TP / (TP + FP + FN) turned into F1). They cover new random draws for this mix of tests, not another mix or a real project. A † marks an interval that rests on tests which repeat in every seed, so it is too narrow.

## Tables

All of these are for seeds 201 to 205 unless marked. The full tables, for every shape and number of runs, are in [`bench/tables/reported/`](../bench/tables/reported/results.md).

### Main numbers, shape (b), 200 runs

| Rule | Precision with outages | Precision without | Recall | F1 with outages | F1 without |
|---|---|---|---|---|---|
| `flaky` | 54.3% (51.0 to 57.6) † | 100.0% (99.2 to 100.0) | 86.5% (83.4 to 89.1) | 66.8% (63.9 to 69.5) † | 92.8% (91.0 to 94.3) |
| `flaky` or `suspect` | 54.8% (51.5 to 58.0) † | 100.0% (99.2 to 100.0) | 88.0% (85.0 to 90.5) | 67.5% (64.7 to 70.2) † | 93.6% (91.9 to 95.0) |
| Failed at least once | 49.0% (46.1 to 52.0) † | 77.9% (74.6 to 80.9) | 96.2% (94.2 to 97.5) | 64.9% (62.2 to 67.6) † | 86.1% (83.9 to 88.0) |
| Passed and failed | 51.4% (48.4 to 54.5) † | 84.1% (81.0 to 86.8) | 96.2% (94.2 to 97.5) | 67.0% (64.3 to 69.6) † | 89.7% (87.8 to 91.4) |
| Flip rate | 100.0% (98.2 to 100.0) † | 100.0% (98.2 to 100.0) | 39.1% (35.1 to 43.2) | 56.2% (52.0 to 60.4) † | 56.2% (52.0 to 60.4) |

| Rule | TP | FP with outages | FP without | FN |
|---|---|---|---|---|
| `flaky` | 476 | 400 | 0 | 74 |
| `flaky` or `suspect` | 484 | 400 | 0 | 66 |
| Failed at least once | 529 | 550 | 150 | 21 |
| Passed and failed | 529 | 500 | 100 | 21 |
| Flip rate | 215 | 0 | 0 | 335 |

For `flaky`, recall ran from 80.9% to 90.0% over the five seeds. Precision was 100.0% in every seed without outages, and ran from 52.7% to 55.3% with them.

At run 200, 8 results have the status `suspect`. All 8 are flaky tests, so `suspect` alone accuses nobody, with or without outages, and adds 8 to the 476 that `flaky` found.

The three simple rules look at every result in the history. "Flip rate" needs at least 10 results, and calls a test flaky when its result changes in 20% or more of the steps from one result to the next.

### Category against status, shape (b), 200 runs

"Right" counts the results with the status that the history supports.

| Category | Results | `broken` | `flaky` | `suspect` | `insufficient data` | `stable` | Right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 0 | 1000 | 1000 |
| random 1% | 150 | 0 | 80 | 6 | 29 | 35 | 80 |
| random 5% | 150 | 0 | 148 | 2 | 0 | 0 | 148 |
| random 20% | 150 | 0 | 150 | 0 | 0 | 0 | 150 |
| order | 50 | 2 | 48 | 0 | 0 | 0 | 48 |
| timing | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 0 | 50 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 400 | 0 | 0 | 0 | 0 |

![Chart of wrongly accused results by category. flaky accuses 400 of 400 outage results and none of the stable, broken, fixed or regression results. The rule passed and failed accuses all outage, fixed and regression results.](images/wrongly-accused.svg)

**Why the outage tests are accused.** When many tests fail together and pass again on the same commit, flakeverdict treats the failures as an outage and does not count them ([design 4.3](designs/detection-model.md#43-mass-failures)). When the same group fails together in 3 or more workflow runs, it is a recurring group, and those failures count as evidence ([design 7.5](designs/detection-model.md#75-recurring-mass-failures)). The benchmark's four outages fail the same 80 tests, so flakeverdict treats them as flakiness.

### Runs until called

![Chart of the share of flaky tests called flaky against the number of runs. Tests that fail 20% of runs: 90 of 150 after 10 runs and all 150 after 200. Tests that fail 5%: 32 of 150 after 10 runs, 148 after 200. Tests that fail 1%: 5 of 150 after 10 runs, 80 after 200.](images/recall-by-runs.svg)

The chart shows the status at each number of runs. The table gives the median run in which a test was **first** called. A test never called counts as later than every run. `suspect` counts only tests that were shown as `suspect` at some run. A test that went straight to `flaky` is not among them.

| Shape | Category | Tests | Median to `flaky` | Not `flaky` by 200 | Median to `suspect` | Not `suspect` by 200 |
|---|---|---|---|---|---|---|
| a | random 1% | 150 | not by 200 | 150 | not by 200 | 103 |
| a | random 5% | 150 | not by 200 | 150 | 52 | 0 |
| a | random 20% | 150 | not by 200 | 150 | 17 | 0 |
| a | order | 50 | not by 200 | 50 | 11 | 0 |
| a | timing | 50 | not by 200 | 50 | 30 | 0 |
| b | random 1% | 150 | 155 | 64 | not by 200 | 137 |
| b | random 5% | 150 | 35 | 2 | not by 200 | 94 |
| b | random 20% | 150 | 10 | 0 | not by 200 | 112 |
| b | order | 50 | 5 | 0 | not by 200 | 40 |
| b | timing | 50 | 20 | 0 | not by 200 | 34 |
| c | random 1% | 150 | 73 | 22 | not by 200 | 150 |
| c | random 5% | 150 | 12 | 0 | not by 200 | 150 |
| c | random 20% | 150 | 4 | 0 | not by 200 | 150 |
| c | order | 50 | 4 | 0 | not by 200 | 50 |
| c | timing | 50 | 8 | 0 | not by 200 | 50 |

A test can lose the status again, because evidence expires after 149 passes. In shape (b), 86 of the tests that fail 1% of runs had been called `flaky` by run 200, and 80 still were.

### Theory

Independent random failures predict how many tests should have failed, or be `flaky` or `suspect`, by a given run. We made 90 such comparisons, and 0 fell outside the central 99% of their binomial distribution (about 1 would by chance). On seeds 1 to 5, with `rerun` included, 2 of 98 fell outside. Both came from the random draws of the generator, not from the detector.

First `flaky` in shape (b), tests out of 150 and the share expected:

| By run | 1% | expected | 5% | expected | 20% | expected |
|---|---|---|---|---|---|---|
| 10 | 5 | 3.9% | 32 | 18.1% | 90 | 53.8% |
| 20 | 13 | 7.7% | 52 | 32.9% | 120 | 78.6% |
| 50 | 29 | 17.3% | 88 | 61.2% | 145 | 97.4% |
| 100 | 50 | 30.9% | 123 | 84.2% | 149 | 99.9% |
| 200 | 86 | 53.7% | 148 | 97.8% | 150 | 100.0% |

### `rerun` (seeds 1 to 5)

We called `flakeverdict rerun` once for each seed, five calls in all. Each call ran the suites until every flaky test was decided, and on to its budget for the rest. The table gives the runs until a flaky test was decided. Compare them with the fixed budget of 149 that `rerun` replaces.

| Failure rate | Tests | Median | Mean | Most | Expected median | Expected mean |
|---|---|---|---|---|---|---|
| 5% | 150 | 16 | 20.9 | 127 | 14 | 20.0 |
| 20% | 150 | 4 | 5.1 | 25 | 4 | 5.2 |

`rerun` saves runs for tests that fail. It decides a flaky test as soon as it has both a pass and a failure, and a test that always fails after 14 runs. A test that never fails, with no failure in its history, still needs all 149. The test command runs again while any selected test is undecided, so each of the five calls ran it 149 times.

## On another project

We also ran `rerun` with `--max-runs 20` on tokentally, a TypeScript command-line project: 79 Vitest tests on Windows. None failed, so all 79 stayed undecided, and for each `rerun` says that it "fails less than 13.9% of the time here, at 95% confidence". That does not show that none of them is flaky.

## Limits

* Made-up flakiness is not real flakiness. The benchmark's failures are independent from run to run at a fixed rate. Real ones often come in bunches and depend on load and on what ran before.
* One author wrote both the tests and the detector.
* Precision depends on the mix of tests. Here 110 of 420 tests are flaky. A real project has far fewer, so the same mistakes would weigh more.
* Tests that must not be accused behave the same in every seed, so five seeds say no more about them than one.
* No truly flaky tests fail together as a group. The rule for recurring groups is there to find those, so what is lost by switching it off cannot show here.
* We placed the outages on purpose, on the same 80 tests four times. Another timing or another group would change the outage results.
* One CI job on one machine, on Windows only.

## Reproduce

You need Git, Node 24, pnpm, Python 3 with pytest, and Rust with cargo and [cargo-nextest](https://nexte.st/). To reproduce the reported numbers, run these from a clone of this repository:

```sh
pnpm install
pnpm build
node bench/run.mjs --group reported
node bench/lib/theory.mjs bench/results/reported - bench/tables/reported
node bench/lib/runs-until.mjs bench/results/reported bench/tables/reported
node bench/lib/charts.mjs
git diff --stat -- bench/tables/reported docs/images
```

The last command compares what you made with the tracked tables and charts. No output means the same result.

The run prints a hash of the run records of each seed. On the machine above, seed 201 gave `70a029f7be377e960e0234e91748c36a8972a3cd296a2b1f81f68ab09b96868b`.

To reproduce the settings and `rerun` tables, from seeds 1 to 5, run:

```sh
node bench/run.mjs --group settings
node bench/run.mjs --group settings --sweep
node bench/rerun.mjs
node bench/lib/theory.mjs bench/results/settings bench/results/settings/rerun/<folder> bench/tables/settings
node bench/lib/settings-tables.mjs bench/results/settings bench/tables/settings
node bench/lib/runs-until.mjs bench/results/settings bench/tables/settings
```

`rerun.mjs` prints the name of its folder.
