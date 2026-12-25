# Results

Counts are pooled over the seeds: one unit is one test in one seed. Recall is over every flaky test, also one that never failed. "Without" outages leaves the outage tests out of the counts; the outage runs stay in the history. Intervals are Wilson intervals at 95% (for F1, those of TP / (TP + FP + FN) put through 2J / (1 + J)); beside each are the lowest and highest seed. They cover new random draws for this mix of tests. They don't cover another mix, other outage times or real projects. Stable, broken, fixed, regression and outage tests do the same in every seed, so the seeds are copies for them, and the outage tests are close to one event. Intervals marked † are too narrow for this reason.

## Shape (b), 200 runs: plus a nightly run

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 471 | 400 | 79 | 54.1% (50.8% to 57.4%; seeds 52.7% to 55.3%) † | 85.6% (82.5% to 88.3%; seeds 80.9% to 90.0%) | 66.3% (63.4% to 69.1%; seeds 63.8% to 68.5%) † | 4 / 35 / 11 / 29 |
| `flaky` | without | 471 | 0 | 79 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) | 85.6% (82.5% to 88.3%; seeds 80.9% to 90.0%) | 92.3% (90.4% to 93.8%; seeds 89.4% to 94.7%) | 4 / 35 / 11 / 29 |
| `flaky` or `suspect` | with | 482 | 400 | 68 | 54.6% (51.3% to 57.9%; seeds 53.5% to 56.3%) † | 87.6% (84.6% to 90.1%; seeds 83.6% to 93.6%) | 67.3% (64.5% to 70.1%; seeds 65.2% to 70.3%) † | 4 / 35 / 0 / 29 |
| `flaky` or `suspect` | without | 482 | 0 | 68 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) | 87.6% (84.6% to 90.1%; seeds 83.6% to 93.6%) | 93.4% (91.7% to 94.8%; seeds 91.1% to 96.7%) | 4 / 35 / 0 / 29 |
| failed at least once | with | 533 | 550 | 17 | 49.2% (46.2% to 52.2%; seeds 48.6% to 49.8%) † | 96.9% (95.1% to 98.1%; seeds 94.5% to 99.1%) | 65.3% (62.6% to 67.9%; seeds 64.2% to 66.3%) † |  |
| failed at least once | without | 533 | 150 | 17 | 78.0% (74.8% to 81.0%; seeds 77.6% to 78.4%) | 96.9% (95.1% to 98.1%; seeds 94.5% to 99.1%) | 86.5% (84.3% to 88.4%; seeds 85.2% to 87.6%) |  |
| passed and failed | with | 533 | 500 | 17 | 51.6% (48.5% to 54.6%; seeds 51.0% to 52.2%) † | 96.9% (95.1% to 98.1%; seeds 94.5% to 99.1%) | 67.3% (64.6% to 69.9%; seeds 66.2% to 68.3%) † |  |
| passed and failed | without | 533 | 100 | 17 | 84.2% (81.2% to 86.8%; seeds 83.9% to 84.5%) | 96.9% (95.1% to 98.1%; seeds 94.5% to 99.1%) | 90.1% (88.2% to 91.8%; seeds 88.9% to 91.2%) |  |
| flip rate | with | 213 | 0 | 337 | 100.0% (98.2% to 100.0%; seeds 100.0% to 100.0%) † | 38.7% (34.7% to 42.9%; seeds 37.3% to 40.0%) | 55.8% (51.6% to 60.0%; seeds 54.3% to 57.1%) † |  |
| flip rate | without | 213 | 0 | 337 | 100.0% (98.2% to 100.0%; seeds 100.0% to 100.0%) | 38.7% (34.7% to 42.9%; seeds 37.3% to 40.0%) | 55.8% (51.6% to 60.0%; seeds 54.3% to 57.1%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| outage | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 0 | 1000 | 1000 |
| random-1 | 150 | 0 | 77 | 9 | 29 | 35 | 77 |
| random-5 | 150 | 0 | 148 | 2 | 0 | 0 | 148 |
| random-20 | 150 | 1 | 149 | 0 | 0 | 0 | 149 |
| order | 50 | 3 | 47 | 0 | 0 | 0 | 47 |
| timing | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 0 | 50 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 400 | 0 | 0 | 0 | 0 |

## Shape (a), 10 runs: one run per commit

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) † | 4 / 0 / 41 / 505 |
| `flaky` | without | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) | 4 / 0 / 41 / 505 |
| `flaky` or `suspect` | with | 41 | 0 | 509 | 100.0% (91.4% to 100.0%; seeds 100.0% to 100.0%) † | 7.5% (5.5% to 10.0%; seeds 5.5% to 10.9%) | 13.9% (10.5% to 18.1%; seeds 10.3% to 19.7%) † | 4 / 0 / 0 / 505 |
| `flaky` or `suspect` | without | 41 | 0 | 509 | 100.0% (91.4% to 100.0%; seeds 100.0% to 100.0%) | 7.5% (5.5% to 10.0%; seeds 5.5% to 10.9%) | 13.9% (10.5% to 18.1%; seeds 10.3% to 19.7%) | 4 / 0 / 0 / 505 |
| failed at least once | with | 297 | 100 | 253 | 74.8% (70.3% to 78.8%; seeds 73.3% to 76.5%) † | 54.0% (49.8% to 58.1%; seeds 50.0% to 59.1%) | 62.7% (59.1% to 66.3%; seeds 59.5% to 66.7%) † |  |
| failed at least once | without | 297 | 100 | 253 | 74.8% (70.3% to 78.8%; seeds 73.3% to 76.5%) | 54.0% (49.8% to 58.1%; seeds 50.0% to 59.1%) | 62.7% (59.1% to 66.3%; seeds 59.5% to 66.7%) |  |
| passed and failed | with | 297 | 0 | 253 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) † | 54.0% (49.8% to 58.1%; seeds 50.0% to 59.1%) | 70.1% (66.5% to 73.5%; seeds 66.7% to 74.3%) † |  |
| passed and failed | without | 297 | 0 | 253 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) | 54.0% (49.8% to 58.1%; seeds 50.0% to 59.1%) | 70.1% (66.5% to 73.5%; seeds 66.7% to 74.3%) |  |
| flip rate | with | 268 | 0 | 282 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) † | 48.7% (44.6% to 52.9%; seeds 43.6% to 52.7%) | 65.5% (61.7% to 69.2%; seeds 60.8% to 69.0%) † |  |
| flip rate | without | 268 | 0 | 282 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) | 48.7% (44.6% to 52.9%; seeds 43.6% to 52.7%) | 65.5% (61.7% to 69.2%; seeds 60.8% to 69.0%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 0 | 0 | 150 | 0 | 0 |
| random-5 | 150 | 0 | 0 | 0 | 150 | 0 | 0 |
| random-20 | 150 | 0 | 0 | 22 | 128 | 0 | 0 |
| order | 50 | 4 | 0 | 19 | 27 | 0 | 0 |
| timing | 50 | 0 | 0 | 0 | 50 | 0 | 0 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (a), 20 runs: one run per commit

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) † | 1 / 0 / 162 / 387 |
| `flaky` | without | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) | 1 / 0 / 162 / 387 |
| `flaky` or `suspect` | with | 162 | 0 | 388 | 100.0% (97.7% to 100.0%; seeds 100.0% to 100.0%) † | 29.5% (25.8% to 33.4%; seeds 27.3% to 32.7%) | 45.5% (41.0% to 50.1%; seeds 42.9% to 49.3%) † | 1 / 0 / 0 / 387 |
| `flaky` or `suspect` | without | 162 | 0 | 388 | 100.0% (97.7% to 100.0%; seeds 100.0% to 100.0%) | 29.5% (25.8% to 33.4%; seeds 27.3% to 32.7%) | 45.5% (41.0% to 50.1%; seeds 42.9% to 49.3%) | 1 / 0 / 0 / 387 |
| failed at least once | with | 377 | 500 | 173 | 43.0% (39.7% to 46.3%; seeds 42.2% to 43.8%) † | 68.5% (64.5% to 72.3%; seeds 66.4% to 70.9%) | 52.8% (49.7% to 56.0%; seeds 51.6% to 54.2%) † |  |
| failed at least once | without | 377 | 100 | 173 | 79.0% (75.2% to 82.4%; seeds 78.5% to 79.6%) | 68.5% (64.5% to 72.3%; seeds 66.4% to 70.9%) | 73.4% (70.3% to 76.3%; seeds 71.9% to 75.0%) |  |
| passed and failed | with | 377 | 400 | 173 | 48.5% (45.0% to 52.0%; seeds 47.7% to 49.4%) † | 68.5% (64.5% to 72.3%; seeds 66.4% to 70.9%) | 56.8% (53.6% to 60.0%; seeds 55.5% to 58.2%) † |  |
| passed and failed | without | 377 | 0 | 173 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 68.5% (64.5% to 72.3%; seeds 66.4% to 70.9%) | 81.3% (78.5% to 83.9%; seeds 79.8% to 83.0%) |  |
| flip rate | with | 228 | 0 | 322 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 41.5% (37.4% to 45.6%; seeds 38.2% to 46.4%) | 58.6% (54.5% to 62.7%; seeds 55.3% to 63.4%) † |  |
| flip rate | without | 228 | 0 | 322 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 41.5% (37.4% to 45.6%; seeds 38.2% to 46.4%) | 58.6% (54.5% to 62.7%; seeds 55.3% to 63.4%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 0 | 0 | 150 | 0 | 0 |
| random-5 | 150 | 0 | 0 | 7 | 143 | 0 | 0 |
| random-20 | 150 | 0 | 0 | 103 | 47 | 0 | 0 |
| order | 50 | 1 | 0 | 46 | 3 | 0 | 0 |
| timing | 50 | 0 | 0 | 6 | 44 | 0 | 0 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (a), 50 runs: one run per commit

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) † | 4 / 0 / 295 / 251 |
| `flaky` | without | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) | 4 / 0 / 295 / 251 |
| `flaky` or `suspect` | with | 295 | 0 | 255 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) † | 53.6% (49.5% to 57.8%; seeds 49.1% to 60.0%) | 69.8% (66.2% to 73.2%; seeds 65.9% to 75.0%) † | 4 / 0 / 0 / 251 |
| `flaky` or `suspect` | without | 295 | 0 | 255 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) | 53.6% (49.5% to 57.8%; seeds 49.1% to 60.0%) | 69.8% (66.2% to 73.2%; seeds 65.9% to 75.0%) | 4 / 0 / 0 / 251 |
| failed at least once | with | 450 | 500 | 100 | 47.4% (44.2% to 50.5%; seeds 46.2% to 47.9%) † | 81.8% (78.4% to 84.8%; seeds 78.2% to 83.6%) | 60.0% (57.0% to 62.9%; seeds 58.1% to 60.9%) † |  |
| failed at least once | without | 450 | 100 | 100 | 81.8% (78.4% to 84.8%; seeds 81.1% to 82.1%) | 81.8% (78.4% to 84.8%; seeds 78.2% to 83.6%) | 81.8% (79.2% to 84.2%; seeds 79.6% to 82.9%) |  |
| passed and failed | with | 450 | 450 | 100 | 50.0% (46.7% to 53.3%; seeds 48.9% to 50.5%) † | 81.8% (78.4% to 84.8%; seeds 78.2% to 83.6%) | 62.1% (59.1% to 65.0%; seeds 60.1% to 63.0%) † |  |
| passed and failed | without | 450 | 50 | 100 | 90.0% (87.1% to 92.3%; seeds 89.6% to 90.2%) | 81.8% (78.4% to 84.8%; seeds 78.2% to 83.6%) | 85.7% (83.3% to 87.8%; seeds 83.5% to 86.8%) |  |
| flip rate | with | 221 | 0 | 329 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 40.2% (36.2% to 44.3%; seeds 36.4% to 43.6%) | 57.3% (53.1% to 61.4%; seeds 53.3% to 60.8%) † |  |
| flip rate | without | 221 | 0 | 329 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 40.2% (36.2% to 44.3%; seeds 36.4% to 43.6%) | 57.3% (53.1% to 61.4%; seeds 53.3% to 60.8%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 0 | 3 | 147 | 0 | 0 |
| random-5 | 150 | 0 | 0 | 54 | 96 | 0 | 0 |
| random-20 | 150 | 0 | 0 | 150 | 0 | 0 | 0 |
| order | 50 | 4 | 0 | 46 | 0 | 0 | 0 |
| timing | 50 | 0 | 0 | 42 | 8 | 0 | 0 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (a), 100 runs: one run per commit

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) † | 5 / 0 / 385 / 160 |
| `flaky` | without | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) | 5 / 0 / 385 / 160 |
| `flaky` or `suspect` | with | 385 | 0 | 165 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 70.0% (66.0% to 73.7%; seeds 68.2% to 73.6%) | 82.4% (79.5% to 84.8%; seeds 81.1% to 84.8%) † | 5 / 0 / 0 / 160 |
| `flaky` or `suspect` | without | 385 | 0 | 165 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 70.0% (66.0% to 73.7%; seeds 68.2% to 73.6%) | 82.4% (79.5% to 84.8%; seeds 81.1% to 84.8%) | 5 / 0 / 0 / 160 |
| failed at least once | with | 498 | 550 | 52 | 47.5% (44.5% to 50.5%; seeds 47.4% to 47.6%) † | 90.5% (87.8% to 92.7%; seeds 90.0% to 90.9%) | 62.3% (59.5% to 65.1%; seeds 62.1% to 62.5%) † |  |
| failed at least once | without | 498 | 150 | 52 | 76.9% (73.5% to 79.9%; seeds 76.7% to 76.9%) | 90.5% (87.8% to 92.7%; seeds 90.0% to 90.9%) | 83.1% (80.7% to 85.3%; seeds 82.8% to 83.3%) |  |
| passed and failed | with | 498 | 500 | 52 | 49.9% (46.8% to 53.0%; seeds 49.7% to 50.0%) † | 90.5% (87.8% to 92.7%; seeds 90.0% to 90.9%) | 64.3% (61.5% to 67.1%; seeds 64.1% to 64.5%) † |  |
| passed and failed | without | 498 | 100 | 52 | 83.3% (80.1% to 86.1%; seeds 83.2% to 83.3%) | 90.5% (87.8% to 92.7%; seeds 90.0% to 90.9%) | 86.8% (84.5% to 88.7%; seeds 86.5% to 87.0%) |  |
| flip rate | with | 216 | 0 | 334 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 39.3% (35.3% to 43.4%; seeds 38.2% to 40.0%) | 56.4% (52.2% to 60.5%; seeds 55.3% to 57.1%) † |  |
| flip rate | without | 216 | 0 | 334 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 39.3% (35.3% to 43.4%; seeds 38.2% to 40.0%) | 56.4% (52.2% to 60.5%; seeds 55.3% to 57.1%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 0 | 14 | 136 | 0 | 0 |
| random-5 | 150 | 0 | 0 | 128 | 22 | 0 | 0 |
| random-20 | 150 | 3 | 0 | 147 | 0 | 0 | 0 |
| order | 50 | 2 | 0 | 48 | 0 | 0 | 0 |
| timing | 50 | 0 | 0 | 48 | 2 | 0 | 0 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (a), 200 runs: one run per commit

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) † | 3 / 32 / 452 / 63 |
| `flaky` | without | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) | 3 / 32 / 452 / 63 |
| `flaky` or `suspect` | with | 452 | 0 | 98 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) † | 82.2% (78.8% to 85.2%; seeds 78.2% to 84.5%) | 90.2% (88.1% to 92.0%; seeds 87.8% to 91.6%) † | 3 / 32 / 0 / 63 |
| `flaky` or `suspect` | without | 452 | 0 | 98 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) | 82.2% (78.8% to 85.2%; seeds 78.2% to 84.5%) | 90.2% (88.1% to 92.0%; seeds 87.8% to 91.6%) | 3 / 32 / 0 / 63 |
| failed at least once | with | 531 | 550 | 19 | 49.1% (46.1% to 52.1%; seeds 48.6% to 49.8%) † | 96.5% (94.7% to 97.8%; seeds 94.5% to 99.1%) | 65.1% (62.4% to 67.7%; seeds 64.2% to 66.3%) † |  |
| failed at least once | without | 531 | 150 | 19 | 78.0% (74.7% to 80.9%; seeds 77.6% to 78.4%) | 96.5% (94.7% to 97.8%; seeds 94.5% to 99.1%) | 86.3% (84.1% to 88.2%; seeds 85.2% to 87.6%) |  |
| passed and failed | with | 531 | 500 | 19 | 51.5% (48.5% to 54.5%; seeds 51.0% to 52.2%) † | 96.5% (94.7% to 97.8%; seeds 94.5% to 99.1%) | 67.2% (64.5% to 69.8%; seeds 66.2% to 68.3%) † |  |
| passed and failed | without | 531 | 100 | 19 | 84.2% (81.1% to 86.8%; seeds 83.9% to 84.5%) | 96.5% (94.7% to 97.8%; seeds 94.5% to 99.1%) | 89.9% (88.0% to 91.6%; seeds 88.9% to 91.2%) |  |
| flip rate | with | 218 | 0 | 332 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 39.6% (35.6% to 43.8%; seeds 38.2% to 41.8%) | 56.8% (52.5% to 60.9%; seeds 55.3% to 59.0%) † |  |
| flip rate | without | 218 | 0 | 332 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 39.6% (35.6% to 43.8%; seeds 38.2% to 41.8%) | 56.8% (52.5% to 60.9%; seeds 55.3% to 59.0%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 0 | 1000 | 1000 |
| random-1 | 150 | 0 | 0 | 55 | 63 | 32 | 0 |
| random-5 | 150 | 0 | 0 | 150 | 0 | 0 | 0 |
| random-20 | 150 | 1 | 0 | 149 | 0 | 0 | 0 |
| order | 50 | 2 | 0 | 48 | 0 | 0 | 0 |
| timing | 50 | 0 | 0 | 50 | 0 | 0 | 0 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 0 | 50 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 0 | 400 | 400 |

## Shape (b), 10 runs: plus a nightly run

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 169 | 0 | 381 | 100.0% (97.8% to 100.0%; seeds 100.0% to 100.0%) † | 30.7% (27.0% to 34.7%; seeds 23.6% to 34.5%) | 47.0% (42.5% to 51.5%; seeds 38.2% to 51.4%) † | 1 / 0 / 6 / 374 |
| `flaky` | without | 169 | 0 | 381 | 100.0% (97.8% to 100.0%; seeds 100.0% to 100.0%) | 30.7% (27.0% to 34.7%; seeds 23.6% to 34.5%) | 47.0% (42.5% to 51.5%; seeds 38.2% to 51.4%) | 1 / 0 / 6 / 374 |
| `flaky` or `suspect` | with | 175 | 0 | 375 | 100.0% (97.9% to 100.0%; seeds 100.0% to 100.0%) † | 31.8% (28.1% to 35.8%; seeds 25.5% to 36.4%) | 48.3% (43.8% to 52.8%; seeds 40.6% to 53.3%) † | 1 / 0 / 0 / 374 |
| `flaky` or `suspect` | without | 175 | 0 | 375 | 100.0% (97.9% to 100.0%; seeds 100.0% to 100.0%) | 31.8% (28.1% to 35.8%; seeds 25.5% to 36.4%) | 48.3% (43.8% to 52.8%; seeds 40.6% to 53.3%) | 1 / 0 / 0 / 374 |
| failed at least once | with | 289 | 100 | 261 | 74.3% (69.7% to 78.4%; seeds 72.2% to 75.6%) † | 52.5% (48.4% to 56.7%; seeds 47.3% to 56.4%) | 61.6% (57.8% to 65.1%; seeds 57.1% to 64.6%) † |  |
| failed at least once | without | 289 | 100 | 261 | 74.3% (69.7% to 78.4%; seeds 72.2% to 75.6%) | 52.5% (48.4% to 56.7%; seeds 47.3% to 56.4%) | 61.6% (57.8% to 65.1%; seeds 57.1% to 64.6%) |  |
| passed and failed | with | 289 | 0 | 261 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) † | 52.5% (48.4% to 56.7%; seeds 47.3% to 56.4%) | 68.9% (65.2% to 72.4%; seeds 64.2% to 72.1%) † |  |
| passed and failed | without | 289 | 0 | 261 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) | 52.5% (48.4% to 56.7%; seeds 47.3% to 56.4%) | 68.9% (65.2% to 72.4%; seeds 64.2% to 72.1%) |  |
| flip rate | with | 259 | 0 | 291 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) † | 47.1% (43.0% to 51.3%; seeds 43.6% to 50.0%) | 64.0% (60.1% to 67.8%; seeds 60.8% to 66.7%) † |  |
| flip rate | without | 259 | 0 | 291 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) | 47.1% (43.0% to 51.3%; seeds 43.6% to 50.0%) | 64.0% (60.1% to 67.8%; seeds 60.8% to 66.7%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 11 | 0 | 139 | 0 | 11 |
| random-5 | 150 | 0 | 16 | 0 | 134 | 0 | 16 |
| random-20 | 150 | 0 | 99 | 2 | 49 | 0 | 99 |
| order | 50 | 1 | 33 | 4 | 12 | 0 | 33 |
| timing | 50 | 0 | 10 | 0 | 40 | 0 | 10 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (b), 20 runs: plus a nightly run

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 250 | 0 | 300 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) † | 45.5% (41.3% to 49.6%; seeds 40.0% to 49.1%) | 62.5% (58.5% to 66.3%; seeds 57.1% to 65.9%) † | 3 / 0 / 11 / 286 |
| `flaky` | without | 250 | 0 | 300 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) | 45.5% (41.3% to 49.6%; seeds 40.0% to 49.1%) | 62.5% (58.5% to 66.3%; seeds 57.1% to 65.9%) | 3 / 0 / 11 / 286 |
| `flaky` or `suspect` | with | 261 | 0 | 289 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) † | 47.5% (43.3% to 51.6%; seeds 40.9% to 50.9%) | 64.4% (60.4% to 68.1%; seeds 58.1% to 67.5%) † | 3 / 0 / 0 / 286 |
| `flaky` or `suspect` | without | 261 | 0 | 289 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) | 47.5% (43.3% to 51.6%; seeds 40.9% to 50.9%) | 64.4% (60.4% to 68.1%; seeds 58.1% to 67.5%) | 3 / 0 / 0 / 286 |
| failed at least once | with | 369 | 100 | 181 | 78.7% (74.7% to 82.1%; seeds 77.8% to 80.0%) † | 67.1% (63.1% to 70.9%; seeds 63.6% to 72.7%) | 72.4% (69.2% to 75.4%; seeds 70.0% to 76.2%) † |  |
| failed at least once | without | 369 | 100 | 181 | 78.7% (74.7% to 82.1%; seeds 77.8% to 80.0%) | 67.1% (63.1% to 70.9%; seeds 63.6% to 72.7%) | 72.4% (69.2% to 75.4%; seeds 70.0% to 76.2%) |  |
| passed and failed | with | 369 | 0 | 181 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 67.1% (63.1% to 70.9%; seeds 63.6% to 72.7%) | 80.3% (77.3% to 83.0%; seeds 77.8% to 84.2%) † |  |
| passed and failed | without | 369 | 0 | 181 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 67.1% (63.1% to 70.9%; seeds 63.6% to 72.7%) | 80.3% (77.3% to 83.0%; seeds 77.8% to 84.2%) |  |
| flip rate | with | 236 | 0 | 314 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) † | 42.9% (38.8% to 47.1%; seeds 40.9% to 46.4%) | 60.1% (55.9% to 64.0%; seeds 58.1% to 63.4%) † |  |
| flip rate | without | 236 | 0 | 314 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) | 42.9% (38.8% to 47.1%; seeds 40.9% to 46.4%) | 60.1% (55.9% to 64.0%; seeds 58.1% to 63.4%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 17 | 0 | 133 | 0 | 17 |
| random-5 | 150 | 0 | 40 | 1 | 109 | 0 | 40 |
| random-20 | 150 | 2 | 126 | 8 | 14 | 0 | 126 |
| order | 50 | 1 | 47 | 1 | 1 | 0 | 47 |
| timing | 50 | 0 | 20 | 1 | 29 | 0 | 20 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (b), 50 runs: plus a nightly run

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 354 | 0 | 196 | 100.0% (98.9% to 100.0%; seeds 100.0% to 100.0%) † | 64.4% (60.3% to 68.3%; seeds 57.3% to 72.7%) | 78.3% (75.2% to 81.1%; seeds 72.8% to 84.2%) † | 4 / 0 / 20 / 172 |
| `flaky` | without | 354 | 0 | 196 | 100.0% (98.9% to 100.0%; seeds 100.0% to 100.0%) | 64.4% (60.3% to 68.3%; seeds 57.3% to 72.7%) | 78.3% (75.2% to 81.1%; seeds 72.8% to 84.2%) | 4 / 0 / 20 / 172 |
| `flaky` or `suspect` | with | 374 | 0 | 176 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 68.0% (64.0% to 71.8%; seeds 61.8% to 77.3%) | 81.0% (78.0% to 83.6%; seeds 76.4% to 87.2%) † | 4 / 0 / 0 / 172 |
| `flaky` or `suspect` | without | 374 | 0 | 176 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 68.0% (64.0% to 71.8%; seeds 61.8% to 77.3%) | 81.0% (78.0% to 83.6%; seeds 76.4% to 87.2%) | 4 / 0 / 0 / 172 |
| failed at least once | with | 456 | 500 | 94 | 47.7% (44.5% to 50.9%; seeds 45.7% to 48.7%) † | 82.9% (79.5% to 85.8%; seeds 76.4% to 86.4%) | 60.6% (57.6% to 63.4%; seeds 57.1% to 62.3%) † |  |
| failed at least once | without | 456 | 100 | 94 | 82.0% (78.6% to 85.0%; seeds 80.8% to 82.6%) | 82.9% (79.5% to 85.8%; seeds 76.4% to 86.4%) | 82.5% (79.9% to 84.8%; seeds 78.5% to 84.4%) |  |
| passed and failed | with | 456 | 450 | 94 | 50.3% (47.1% to 53.6%; seeds 48.3% to 51.4%) † | 82.9% (79.5% to 85.8%; seeds 76.4% to 86.4%) | 62.6% (59.7% to 65.5%; seeds 59.2% to 64.4%) † |  |
| passed and failed | without | 456 | 50 | 94 | 90.1% (87.2% to 92.4%; seeds 89.4% to 90.5%) | 82.9% (79.5% to 85.8%; seeds 76.4% to 86.4%) | 86.4% (84.0% to 88.4%; seeds 82.4% to 88.4%) |  |
| flip rate | with | 220 | 0 | 330 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 40.0% (36.0% to 44.1%; seeds 38.2% to 41.8%) | 57.1% (52.9% to 61.3%; seeds 55.3% to 59.0%) † |  |
| flip rate | without | 220 | 0 | 330 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 40.0% (36.0% to 44.1%; seeds 38.2% to 41.8%) | 57.1% (52.9% to 61.3%; seeds 55.3% to 59.0%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 40 | 0 | 110 | 0 | 40 |
| random-5 | 150 | 0 | 83 | 9 | 58 | 0 | 83 |
| random-20 | 150 | 2 | 144 | 4 | 0 | 0 | 144 |
| order | 50 | 2 | 48 | 0 | 0 | 0 | 48 |
| timing | 50 | 0 | 39 | 7 | 4 | 0 | 39 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (b), 100 runs: plus a nightly run

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 422 | 400 | 128 | 51.3% (47.9% to 54.7%; seeds 49.4% to 53.2%) † | 76.7% (73.0% to 80.1%; seeds 70.9% to 82.7%) | 61.5% (58.4% to 64.5%; seeds 58.2% to 64.8%) † | 6 / 0 / 21 / 101 |
| `flaky` | without | 422 | 0 | 128 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) | 76.7% (73.0% to 80.1%; seeds 70.9% to 82.7%) | 86.8% (84.4% to 88.9%; seeds 83.0% to 90.5%) | 6 / 0 / 21 / 101 |
| `flaky` or `suspect` | with | 443 | 400 | 107 | 52.6% (49.2% to 55.9%; seeds 50.3% to 54.3%) † | 80.5% (77.0% to 83.6%; seeds 73.6% to 86.4%) | 63.6% (60.6% to 66.5%; seeds 59.8% to 66.7%) † | 6 / 0 / 0 / 101 |
| `flaky` or `suspect` | without | 443 | 0 | 107 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) | 80.5% (77.0% to 83.6%; seeds 73.6% to 86.4%) | 89.2% (87.0% to 91.1%; seeds 84.8% to 92.7%) | 6 / 0 / 0 / 101 |
| failed at least once | with | 497 | 550 | 53 | 47.5% (44.5% to 50.5%; seeds 46.1% to 48.4%) † | 90.4% (87.6% to 92.6%; seeds 85.5% to 93.6%) | 62.2% (59.4% to 65.0%; seeds 59.9% to 63.8%) † |  |
| failed at least once | without | 497 | 150 | 53 | 76.8% (73.4% to 79.9%; seeds 75.8% to 77.4%) | 90.4% (87.6% to 92.6%; seeds 85.5% to 93.6%) | 83.0% (80.6% to 85.2%; seeds 80.3% to 84.8%) |  |
| passed and failed | with | 497 | 500 | 53 | 49.8% (46.8% to 52.9%; seeds 48.5% to 50.7%) † | 90.4% (87.6% to 92.6%; seeds 85.5% to 93.6%) | 64.3% (61.4% to 67.0%; seeds 61.8% to 65.8%) † |  |
| passed and failed | without | 497 | 100 | 53 | 83.2% (80.0% to 86.0%; seeds 82.5% to 83.7%) | 90.4% (87.6% to 92.6%; seeds 85.5% to 93.6%) | 86.7% (84.4% to 88.6%; seeds 83.9% to 88.4%) |  |
| flip rate | with | 217 | 0 | 333 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 39.5% (35.5% to 43.6%; seeds 39.1% to 40.0%) | 56.6% (52.4% to 60.7%; seeds 56.2% to 57.1%) † |  |
| flip rate | without | 217 | 0 | 333 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 39.5% (35.5% to 43.6%; seeds 39.1% to 40.0%) | 56.6% (52.4% to 60.7%; seeds 56.2% to 57.1%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| outage | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 60 | 0 | 90 | 0 | 60 |
| random-5 | 150 | 0 | 119 | 20 | 11 | 0 | 119 |
| random-20 | 150 | 2 | 148 | 0 | 0 | 0 | 148 |
| order | 50 | 4 | 46 | 0 | 0 | 0 | 46 |
| timing | 50 | 0 | 49 | 1 | 0 | 0 | 49 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 400 | 0 | 0 | 0 | 0 |

## Shape (c), 10 runs: every commit run twice

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 273 | 0 | 277 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) † | 49.6% (45.5% to 53.8%; seeds 45.5% to 53.6%) | 66.3% (62.5% to 70.0%; seeds 62.5% to 69.8%) † | 0 / 0 / 0 / 277 |
| `flaky` | without | 273 | 0 | 277 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) | 49.6% (45.5% to 53.8%; seeds 45.5% to 53.6%) | 66.3% (62.5% to 70.0%; seeds 62.5% to 69.8%) | 0 / 0 / 0 / 277 |
| `flaky` or `suspect` | with | 273 | 0 | 277 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) † | 49.6% (45.5% to 53.8%; seeds 45.5% to 53.6%) | 66.3% (62.5% to 70.0%; seeds 62.5% to 69.8%) † | 0 / 0 / 0 / 277 |
| `flaky` or `suspect` | without | 273 | 0 | 277 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) | 49.6% (45.5% to 53.8%; seeds 45.5% to 53.6%) | 66.3% (62.5% to 70.0%; seeds 62.5% to 69.8%) | 0 / 0 / 0 / 277 |
| failed at least once | with | 284 | 100 | 266 | 74.0% (69.3% to 78.1%; seeds 72.2% to 75.0%) † | 51.6% (47.5% to 55.8%; seeds 47.3% to 54.5%) | 60.8% (57.1% to 64.4%; seeds 57.1% to 63.2%) † |  |
| failed at least once | without | 284 | 100 | 266 | 74.0% (69.3% to 78.1%; seeds 72.2% to 75.0%) | 51.6% (47.5% to 55.8%; seeds 47.3% to 54.5%) | 60.8% (57.1% to 64.4%; seeds 57.1% to 63.2%) |  |
| passed and failed | with | 284 | 0 | 266 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) † | 51.6% (47.5% to 55.8%; seeds 47.3% to 54.5%) | 68.1% (64.4% to 71.6%; seeds 64.2% to 70.6%) † |  |
| passed and failed | without | 284 | 0 | 266 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) | 51.6% (47.5% to 55.8%; seeds 47.3% to 54.5%) | 68.1% (64.4% to 71.6%; seeds 64.2% to 70.6%) |  |
| flip rate | with | 252 | 0 | 298 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) † | 45.8% (41.7% to 50.0%; seeds 40.9% to 51.8%) | 62.8% (58.9% to 66.7%; seeds 58.1% to 68.3%) † |  |
| flip rate | without | 252 | 0 | 298 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) | 45.8% (41.7% to 50.0%; seeds 40.9% to 51.8%) | 62.8% (58.9% to 66.7%; seeds 58.1% to 68.3%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 19 | 0 | 131 | 0 | 19 |
| random-5 | 150 | 0 | 50 | 0 | 100 | 0 | 50 |
| random-20 | 150 | 0 | 124 | 0 | 26 | 0 | 124 |
| order | 50 | 0 | 48 | 0 | 2 | 0 | 48 |
| timing | 50 | 0 | 32 | 0 | 18 | 0 | 32 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (c), 20 runs: every commit run twice

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 368 | 0 | 182 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 66.9% (62.9% to 70.7%; seeds 59.1% to 71.8%) | 80.2% (77.2% to 82.8%; seeds 74.3% to 83.6%) † | 0 / 0 / 0 / 182 |
| `flaky` | without | 368 | 0 | 182 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 66.9% (62.9% to 70.7%; seeds 59.1% to 71.8%) | 80.2% (77.2% to 82.8%; seeds 74.3% to 83.6%) | 0 / 0 / 0 / 182 |
| `flaky` or `suspect` | with | 368 | 0 | 182 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 66.9% (62.9% to 70.7%; seeds 59.1% to 71.8%) | 80.2% (77.2% to 82.8%; seeds 74.3% to 83.6%) † | 0 / 0 / 0 / 182 |
| `flaky` or `suspect` | without | 368 | 0 | 182 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 66.9% (62.9% to 70.7%; seeds 59.1% to 71.8%) | 80.2% (77.2% to 82.8%; seeds 74.3% to 83.6%) | 0 / 0 / 0 / 182 |
| failed at least once | with | 371 | 100 | 179 | 78.8% (74.9% to 82.2%; seeds 76.7% to 80.0%) † | 67.5% (63.4% to 71.2%; seeds 60.0% to 72.7%) | 72.7% (69.5% to 75.6%; seeds 67.3% to 76.2%) † |  |
| failed at least once | without | 371 | 100 | 179 | 78.8% (74.9% to 82.2%; seeds 76.7% to 80.0%) | 67.5% (63.4% to 71.2%; seeds 60.0% to 72.7%) | 72.7% (69.5% to 75.6%; seeds 67.3% to 76.2%) |  |
| passed and failed | with | 371 | 0 | 179 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 67.5% (63.4% to 71.2%; seeds 60.0% to 72.7%) | 80.6% (77.6% to 83.2%; seeds 75.0% to 84.2%) † |  |
| passed and failed | without | 371 | 0 | 179 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 67.5% (63.4% to 71.2%; seeds 60.0% to 72.7%) | 80.6% (77.6% to 83.2%; seeds 75.0% to 84.2%) |  |
| flip rate | with | 232 | 0 | 318 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) † | 42.2% (38.1% to 46.3%; seeds 36.4% to 47.3%) | 59.3% (55.2% to 63.3%; seeds 53.3% to 64.2%) † |  |
| flip rate | without | 232 | 0 | 318 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) | 42.2% (38.1% to 46.3%; seeds 36.4% to 47.3%) | 59.3% (55.2% to 63.3%; seeds 53.3% to 64.2%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 30 | 0 | 120 | 0 | 30 |
| random-5 | 150 | 0 | 96 | 0 | 54 | 0 | 96 |
| random-20 | 150 | 0 | 147 | 0 | 3 | 0 | 147 |
| order | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| timing | 50 | 0 | 45 | 0 | 5 | 0 | 45 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (c), 50 runs: every commit run twice

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 448 | 0 | 102 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) † | 81.5% (78.0% to 84.5%; seeds 76.4% to 86.4%) | 89.8% (87.6% to 91.6%; seeds 86.6% to 92.7%) † | 0 / 0 / 0 / 102 |
| `flaky` | without | 448 | 0 | 102 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) | 81.5% (78.0% to 84.5%; seeds 76.4% to 86.4%) | 89.8% (87.6% to 91.6%; seeds 86.6% to 92.7%) | 0 / 0 / 0 / 102 |
| `flaky` or `suspect` | with | 448 | 0 | 102 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) † | 81.5% (78.0% to 84.5%; seeds 76.4% to 86.4%) | 89.8% (87.6% to 91.6%; seeds 86.6% to 92.7%) † | 0 / 0 / 0 / 102 |
| `flaky` or `suspect` | without | 448 | 0 | 102 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) | 81.5% (78.0% to 84.5%; seeds 76.4% to 86.4%) | 89.8% (87.6% to 91.6%; seeds 86.6% to 92.7%) | 0 / 0 / 0 / 102 |
| failed at least once | with | 450 | 500 | 100 | 47.4% (44.2% to 50.5%; seeds 45.9% to 48.7%) † | 81.8% (78.4% to 84.8%; seeds 77.3% to 86.4%) | 60.0% (57.0% to 62.9%; seeds 57.6% to 62.3%) † |  |
| failed at least once | without | 450 | 100 | 100 | 81.8% (78.4% to 84.8%; seeds 81.0% to 82.6%) | 81.8% (78.4% to 84.8%; seeds 77.3% to 86.4%) | 81.8% (79.2% to 84.2%; seeds 79.1% to 84.4%) |  |
| passed and failed | with | 450 | 400 | 100 | 52.9% (49.6% to 56.3%; seeds 51.5% to 54.3%) † | 81.8% (78.4% to 84.8%; seeds 77.3% to 86.4%) | 64.3% (61.3% to 67.2%; seeds 61.8% to 66.7%) † |  |
| passed and failed | without | 450 | 0 | 100 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) | 81.8% (78.4% to 84.8%; seeds 77.3% to 86.4%) | 90.0% (87.9% to 91.8%; seeds 87.2% to 92.7%) |  |
| flip rate | with | 224 | 0 | 326 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 40.7% (36.7% to 44.9%; seeds 38.2% to 43.6%) | 57.9% (53.7% to 62.0%; seeds 55.3% to 60.8%) † |  |
| flip rate | without | 224 | 0 | 326 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 40.7% (36.7% to 44.9%; seeds 38.2% to 43.6%) | 57.9% (53.7% to 62.0%; seeds 55.3% to 60.8%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 59 | 0 | 91 | 0 | 59 |
| random-5 | 150 | 0 | 140 | 0 | 10 | 0 | 140 |
| random-20 | 150 | 0 | 150 | 0 | 0 | 0 | 150 |
| order | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| timing | 50 | 0 | 49 | 0 | 1 | 0 | 49 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (c), 100 runs: every commit run twice

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 495 | 0 | 55 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) † | 90.0% (87.2% to 92.2%; seeds 85.5% to 93.6%) | 94.7% (93.2% to 96.0%; seeds 92.2% to 96.7%) † | 0 / 0 / 0 / 55 |
| `flaky` | without | 495 | 0 | 55 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) | 90.0% (87.2% to 92.2%; seeds 85.5% to 93.6%) | 94.7% (93.2% to 96.0%; seeds 92.2% to 96.7%) | 0 / 0 / 0 / 55 |
| `flaky` or `suspect` | with | 495 | 0 | 55 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) † | 90.0% (87.2% to 92.2%; seeds 85.5% to 93.6%) | 94.7% (93.2% to 96.0%; seeds 92.2% to 96.7%) † | 0 / 0 / 0 / 55 |
| `flaky` or `suspect` | without | 495 | 0 | 55 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) | 90.0% (87.2% to 92.2%; seeds 85.5% to 93.6%) | 94.7% (93.2% to 96.0%; seeds 92.2% to 96.7%) | 0 / 0 / 0 / 55 |
| failed at least once | with | 496 | 500 | 54 | 49.8% (46.7% to 52.9%; seeds 48.7% to 50.7%) † | 90.2% (87.4% to 92.4%; seeds 86.4% to 93.6%) | 64.2% (61.3% to 66.9%; seeds 62.3% to 65.8%) † |  |
| failed at least once | without | 496 | 100 | 54 | 83.2% (80.0% to 86.0%; seeds 82.6% to 83.7%) | 90.2% (87.4% to 92.4%; seeds 86.4% to 93.6%) | 86.6% (84.3% to 88.5%; seeds 84.4% to 88.4%) |  |
| passed and failed | with | 496 | 450 | 54 | 52.4% (49.2% to 55.6%; seeds 51.4% to 53.4%) † | 90.2% (87.4% to 92.4%; seeds 86.4% to 93.6%) | 66.3% (63.5% to 69.0%; seeds 64.4% to 68.0%) † |  |
| passed and failed | without | 496 | 50 | 54 | 90.8% (88.1% to 93.0%; seeds 90.5% to 91.2%) | 90.2% (87.4% to 92.4%; seeds 86.4% to 93.6%) | 90.5% (88.5% to 92.2%; seeds 88.4% to 92.4%) |  |
| flip rate | with | 220 | 0 | 330 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 40.0% (36.0% to 44.1%; seeds 38.2% to 42.7%) | 57.1% (52.9% to 61.3%; seeds 55.3% to 59.9%) † |  |
| flip rate | without | 220 | 0 | 330 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 40.0% (36.0% to 44.1%; seeds 38.2% to 42.7%) | 57.1% (52.9% to 61.3%; seeds 55.3% to 59.9%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| outage | 0/400 (0.0% to 1.0%) † | 0/400 (0.0% to 1.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 96 | 0 | 54 | 0 | 96 |
| random-5 | 150 | 0 | 149 | 0 | 1 | 0 | 149 |
| random-20 | 150 | 0 | 150 | 0 | 0 | 0 | 150 |
| order | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| timing | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (c), 200 runs: every commit run twice

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 532 | 400 | 18 | 57.1% (53.9% to 60.2%; seeds 56.5% to 57.9%) † | 96.7% (94.9% to 97.9%; seeds 94.5% to 100.0%) | 71.8% (69.1% to 74.3%; seeds 70.7% to 73.3%) † | 0 / 0 / 0 / 18 |
| `flaky` | without | 532 | 0 | 18 | 100.0% (99.3% to 100.0%; seeds 100.0% to 100.0%) | 96.7% (94.9% to 97.9%; seeds 94.5% to 100.0%) | 98.3% (97.4% to 98.9%; seeds 97.2% to 100.0%) | 0 / 0 / 0 / 18 |
| `flaky` or `suspect` | with | 532 | 400 | 18 | 57.1% (53.9% to 60.2%; seeds 56.5% to 57.9%) † | 96.7% (94.9% to 97.9%; seeds 94.5% to 100.0%) | 71.8% (69.1% to 74.3%; seeds 70.7% to 73.3%) † | 0 / 0 / 0 / 18 |
| `flaky` or `suspect` | without | 532 | 0 | 18 | 100.0% (99.3% to 100.0%; seeds 100.0% to 100.0%) | 96.7% (94.9% to 97.9%; seeds 94.5% to 100.0%) | 98.3% (97.4% to 98.9%; seeds 97.2% to 100.0%) | 0 / 0 / 0 / 18 |
| failed at least once | with | 532 | 550 | 18 | 49.2% (46.2% to 52.1%; seeds 48.6% to 50.0%) † | 96.7% (94.9% to 97.9%; seeds 94.5% to 100.0%) | 65.2% (62.5% to 67.8%; seeds 64.2% to 66.7%) † |  |
| failed at least once | without | 532 | 150 | 18 | 78.0% (74.7% to 81.0%; seeds 77.6% to 78.6%) | 96.7% (94.9% to 97.9%; seeds 94.5% to 100.0%) | 86.4% (84.2% to 88.3%; seeds 85.2% to 88.0%) |  |
| passed and failed | with | 532 | 500 | 18 | 51.6% (48.5% to 54.6%; seeds 51.0% to 52.4%) † | 96.7% (94.9% to 97.9%; seeds 94.5% to 100.0%) | 67.3% (64.5% to 69.9%; seeds 66.2% to 68.8%) † |  |
| passed and failed | without | 532 | 100 | 18 | 84.2% (81.1% to 86.8%; seeds 83.9% to 84.6%) | 96.7% (94.9% to 97.9%; seeds 94.5% to 100.0%) | 90.0% (88.1% to 91.7%; seeds 88.9% to 91.7%) |  |
| flip rate | with | 213 | 0 | 337 | 100.0% (98.2% to 100.0%; seeds 100.0% to 100.0%) † | 38.7% (34.7% to 42.9%; seeds 37.3% to 40.9%) | 55.8% (51.6% to 60.0%; seeds 54.3% to 58.1%) † |  |
| flip rate | without | 213 | 0 | 337 | 100.0% (98.2% to 100.0%; seeds 100.0% to 100.0%) | 38.7% (34.7% to 42.9%; seeds 37.3% to 40.9%) | 55.8% (51.6% to 60.0%; seeds 54.3% to 58.1%) |  |

Wrongly accused:

| Category | `flaky` | `flaky` or `suspect` | failed at least once | passed and failed | flip rate |
|---|---|---|---|---|---|
| stable | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † | 0/1000 (0.0% to 0.4%) † |
| broken | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † |
| fixed | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| regression | 0/50 (0.0% to 7.1%) † | 0/50 (0.0% to 7.1%) † | 50/50 (92.9% to 100.0%) † | 50/50 (92.9% to 100.0%) † | 0/50 (0.0% to 7.1%) † |
| outage | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 400/400 (99.0% to 100.0%) † | 0/400 (0.0% to 1.0%) † |

Category against status:

| Category | Tests | broken | flaky | suspect | insufficient data | stable | right |
|---|---|---|---|---|---|---|---|
| stable | 1000 | 0 | 0 | 0 | 1000 | 0 | 1000 |
| random-1 | 150 | 0 | 132 | 0 | 18 | 0 | 132 |
| random-5 | 150 | 0 | 150 | 0 | 0 | 0 | 150 |
| random-20 | 150 | 0 | 150 | 0 | 0 | 0 | 150 |
| order | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| timing | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 400 | 0 | 0 | 0 | 0 |
