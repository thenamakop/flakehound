# Results

Counts are pooled over the seeds: one unit is one test in one seed. Recall is over every flaky test, also one that never failed. "Without" outages leaves the outage tests out of the counts; the outage runs stay in the history. Intervals are Wilson intervals at 95% (for F1, those of TP / (TP + FP + FN) put through 2J / (1 + J)); beside each are the lowest and highest seed. They cover new random draws for this mix of tests. They don't cover another mix, other outage times or real projects. Stable, broken, fixed, regression and outage tests do the same in every seed, so the seeds are copies for them, and the outage tests are close to one event. Intervals marked † are too narrow for this reason.

## Shape (b), 200 runs: plus a nightly run

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 476 | 400 | 74 | 54.3% (51.0% to 57.6%; seeds 52.7% to 55.3%) † | 86.5% (83.4% to 89.1%; seeds 80.9% to 90.0%) | 66.8% (63.9% to 69.5%; seeds 63.8% to 68.5%) † | 2 / 35 / 8 / 29 |
| `flaky` | without | 476 | 0 | 74 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) | 86.5% (83.4% to 89.1%; seeds 80.9% to 90.0%) | 92.8% (91.0% to 94.3%; seeds 89.4% to 94.7%) | 2 / 35 / 8 / 29 |
| `flaky` or `suspect` | with | 484 | 400 | 66 | 54.8% (51.5% to 58.0%; seeds 52.9% to 55.6%) † | 88.0% (85.0% to 90.5%; seeds 81.8% to 90.9%) | 67.5% (64.7% to 70.2%; seeds 64.3% to 69.0%) † | 2 / 35 / 0 / 29 |
| `flaky` or `suspect` | without | 484 | 0 | 66 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) | 88.0% (85.0% to 90.5%; seeds 81.8% to 90.9%) | 93.6% (91.9% to 95.0%; seeds 90.0% to 95.2%) | 2 / 35 / 0 / 29 |
| failed at least once | with | 529 | 550 | 21 | 49.0% (46.1% to 52.0%; seeds 48.4% to 49.5%) † | 96.2% (94.2% to 97.5%; seeds 93.6% to 98.2%) | 64.9% (62.2% to 67.6%; seeds 63.8% to 65.9%) † |  |
| failed at least once | without | 529 | 150 | 21 | 77.9% (74.6% to 80.9%; seeds 77.4% to 78.3%) | 96.2% (94.2% to 97.5%; seeds 93.6% to 98.2%) | 86.1% (83.9% to 88.0%; seeds 84.8% to 87.1%) |  |
| passed and failed | with | 529 | 500 | 21 | 51.4% (48.4% to 54.5%; seeds 50.7% to 51.9%) † | 96.2% (94.2% to 97.5%; seeds 93.6% to 98.2%) | 67.0% (64.3% to 69.6%; seeds 65.8% to 67.9%) † |  |
| passed and failed | without | 529 | 100 | 21 | 84.1% (81.0% to 86.8%; seeds 83.7% to 84.4%) | 96.2% (94.2% to 97.5%; seeds 93.6% to 98.2%) | 89.7% (87.8% to 91.4%; seeds 88.4% to 90.8%) |  |
| flip rate | with | 215 | 0 | 335 | 100.0% (98.2% to 100.0%; seeds 100.0% to 100.0%) † | 39.1% (35.1% to 43.2%; seeds 36.4% to 40.9%) | 56.2% (52.0% to 60.4%; seeds 53.3% to 58.1%) † |  |
| flip rate | without | 215 | 0 | 335 | 100.0% (98.2% to 100.0%; seeds 100.0% to 100.0%) | 39.1% (35.1% to 43.2%; seeds 36.4% to 40.9%) | 56.2% (52.0% to 60.4%; seeds 53.3% to 58.1%) |  |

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
| random-1 | 150 | 0 | 80 | 6 | 29 | 35 | 80 |
| random-5 | 150 | 0 | 148 | 2 | 0 | 0 | 148 |
| random-20 | 150 | 0 | 150 | 0 | 0 | 0 | 150 |
| order | 50 | 2 | 48 | 0 | 0 | 0 | 48 |
| timing | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 0 | 50 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 400 | 0 | 0 | 0 | 0 |

## Shape (a), 10 runs: one run per commit

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) † | 4 / 0 / 45 / 501 |
| `flaky` | without | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) | 4 / 0 / 45 / 501 |
| `flaky` or `suspect` | with | 45 | 0 | 505 | 100.0% (92.1% to 100.0%; seeds 100.0% to 100.0%) † | 8.2% (6.2% to 10.8%; seeds 6.4% to 10.0%) | 15.1% (11.6% to 19.5%; seeds 12.0% to 18.2%) † | 4 / 0 / 0 / 501 |
| `flaky` or `suspect` | without | 45 | 0 | 505 | 100.0% (92.1% to 100.0%; seeds 100.0% to 100.0%) | 8.2% (6.2% to 10.8%; seeds 6.4% to 10.0%) | 15.1% (11.6% to 19.5%; seeds 12.0% to 18.2%) | 4 / 0 / 0 / 501 |
| failed at least once | with | 298 | 100 | 252 | 74.9% (70.4% to 78.9%; seeds 72.6% to 76.7%) † | 54.2% (50.0% to 58.3%; seeds 48.2% to 60.0%) | 62.9% (59.2% to 66.4%; seeds 57.9% to 67.3%) † |  |
| failed at least once | without | 298 | 100 | 252 | 74.9% (70.4% to 78.9%; seeds 72.6% to 76.7%) | 54.2% (50.0% to 58.3%; seeds 48.2% to 60.0%) | 62.9% (59.2% to 66.4%; seeds 57.9% to 67.3%) |  |
| passed and failed | with | 298 | 0 | 252 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) † | 54.2% (50.0% to 58.3%; seeds 48.2% to 60.0%) | 70.3% (66.7% to 73.7%; seeds 65.0% to 75.0%) † |  |
| passed and failed | without | 298 | 0 | 252 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) | 54.2% (50.0% to 58.3%; seeds 48.2% to 60.0%) | 70.3% (66.7% to 73.7%; seeds 65.0% to 75.0%) |  |
| flip rate | with | 264 | 0 | 286 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) † | 48.0% (43.9% to 52.2%; seeds 42.7% to 52.7%) | 64.9% (61.0% to 68.6%; seeds 59.9% to 69.0%) † |  |
| flip rate | without | 264 | 0 | 286 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) | 48.0% (43.9% to 52.2%; seeds 42.7% to 52.7%) | 64.9% (61.0% to 68.6%; seeds 59.9% to 69.0%) |  |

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
| random-5 | 150 | 0 | 0 | 2 | 148 | 0 | 0 |
| random-20 | 150 | 2 | 0 | 26 | 122 | 0 | 0 |
| order | 50 | 1 | 0 | 17 | 32 | 0 | 0 |
| timing | 50 | 1 | 0 | 0 | 49 | 0 | 0 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (a), 20 runs: one run per commit

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) † | 2 / 0 / 163 / 385 |
| `flaky` | without | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) | 2 / 0 / 163 / 385 |
| `flaky` or `suspect` | with | 163 | 0 | 387 | 100.0% (97.7% to 100.0%; seeds 100.0% to 100.0%) † | 29.6% (26.0% to 33.6%; seeds 24.5% to 31.8%) | 45.7% (41.2% to 50.3%; seeds 39.4% to 48.3%) † | 2 / 0 / 0 / 385 |
| `flaky` or `suspect` | without | 163 | 0 | 387 | 100.0% (97.7% to 100.0%; seeds 100.0% to 100.0%) | 29.6% (26.0% to 33.6%; seeds 24.5% to 31.8%) | 45.7% (41.2% to 50.3%; seeds 39.4% to 48.3%) | 2 / 0 / 0 / 385 |
| failed at least once | with | 370 | 500 | 180 | 42.5% (39.3% to 45.8%; seeds 41.2% to 44.8%) † | 67.3% (63.2% to 71.1%; seeds 63.6% to 73.6%) | 52.1% (49.0% to 55.3%; seeds 50.0% to 55.7%) † |  |
| failed at least once | without | 370 | 100 | 180 | 78.7% (74.8% to 82.2%; seeds 77.8% to 80.2%) | 67.3% (63.2% to 71.1%; seeds 63.6% to 73.6%) | 72.5% (69.4% to 75.5%; seeds 70.0% to 76.8%) |  |
| passed and failed | with | 370 | 400 | 180 | 48.1% (44.5% to 51.6%; seeds 46.7% to 50.3%) † | 67.3% (63.2% to 71.1%; seeds 63.6% to 73.6%) | 56.1% (52.8% to 59.2%; seeds 53.8% to 59.8%) † |  |
| passed and failed | without | 370 | 0 | 180 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 67.3% (63.2% to 71.1%; seeds 63.6% to 73.6%) | 80.4% (77.5% to 83.1%; seeds 77.8% to 84.8%) |  |
| flip rate | with | 235 | 0 | 315 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) † | 42.7% (38.7% to 46.9%; seeds 38.2% to 46.4%) | 59.9% (55.8% to 63.9%; seeds 55.3% to 63.4%) † |  |
| flip rate | without | 235 | 0 | 315 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) | 42.7% (38.7% to 46.9%; seeds 38.2% to 46.4%) | 59.9% (55.8% to 63.9%; seeds 55.3% to 63.4%) |  |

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
| random-5 | 150 | 0 | 0 | 11 | 139 | 0 | 0 |
| random-20 | 150 | 1 | 0 | 94 | 55 | 0 | 0 |
| order | 50 | 1 | 0 | 45 | 4 | 0 | 0 |
| timing | 50 | 0 | 0 | 13 | 37 | 0 | 0 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (a), 50 runs: one run per commit

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) † | 1 / 0 / 317 / 232 |
| `flaky` | without | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) | 1 / 0 / 317 / 232 |
| `flaky` or `suspect` | with | 317 | 0 | 233 | 100.0% (98.8% to 100.0%; seeds 100.0% to 100.0%) † | 57.6% (53.5% to 61.7%; seeds 53.6% to 60.9%) | 73.1% (69.7% to 76.3%; seeds 69.8% to 75.7%) † | 1 / 0 / 0 / 232 |
| `flaky` or `suspect` | without | 317 | 0 | 233 | 100.0% (98.8% to 100.0%; seeds 100.0% to 100.0%) | 57.6% (53.5% to 61.7%; seeds 53.6% to 60.9%) | 73.1% (69.7% to 76.3%; seeds 69.8% to 75.7%) | 1 / 0 / 0 / 232 |
| failed at least once | with | 447 | 500 | 103 | 47.2% (44.0% to 50.4%; seeds 45.4% to 48.5%) † | 81.3% (77.8% to 84.3%; seeds 75.5% to 85.5%) | 59.7% (56.7% to 62.6%; seeds 56.7% to 61.8%) † |  |
| failed at least once | without | 447 | 100 | 103 | 81.7% (78.3% to 84.7%; seeds 80.6% to 82.5%) | 81.3% (77.8% to 84.3%; seeds 75.5% to 85.5%) | 81.5% (78.9% to 83.9%; seeds 77.9% to 83.9%) |  |
| passed and failed | with | 447 | 450 | 103 | 49.8% (46.6% to 53.1%; seeds 48.0% to 51.1%) † | 81.3% (77.8% to 84.3%; seeds 75.5% to 85.5%) | 61.8% (58.8% to 64.7%; seeds 58.7% to 63.9%) † |  |
| passed and failed | without | 447 | 50 | 103 | 89.9% (87.0% to 92.3%; seeds 89.2% to 90.4%) | 81.3% (77.8% to 84.3%; seeds 75.5% to 85.5%) | 85.4% (82.9% to 87.5%; seeds 81.8% to 87.9%) |  |
| flip rate | with | 223 | 0 | 327 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 40.5% (36.5% to 44.7%; seeds 38.2% to 42.7%) | 57.7% (53.5% to 61.8%; seeds 55.3% to 59.9%) † |  |
| flip rate | without | 223 | 0 | 327 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 40.5% (36.5% to 44.7%; seeds 38.2% to 42.7%) | 57.7% (53.5% to 61.8%; seeds 55.3% to 59.9%) |  |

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
| random-1 | 150 | 0 | 0 | 2 | 148 | 0 | 0 |
| random-5 | 150 | 0 | 0 | 72 | 78 | 0 | 0 |
| random-20 | 150 | 0 | 0 | 150 | 0 | 0 | 0 |
| order | 50 | 1 | 0 | 49 | 0 | 0 | 0 |
| timing | 50 | 0 | 0 | 44 | 6 | 0 | 0 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (a), 100 runs: one run per commit

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) † | 3 / 0 / 392 / 155 |
| `flaky` | without | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) | 3 / 0 / 392 / 155 |
| `flaky` or `suspect` | with | 392 | 0 | 158 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 71.3% (67.4% to 74.9%; seeds 70.0% to 71.8%) | 83.2% (80.5% to 85.6%; seeds 82.4% to 83.6%) † | 3 / 0 / 0 / 155 |
| `flaky` or `suspect` | without | 392 | 0 | 158 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 71.3% (67.4% to 74.9%; seeds 70.0% to 71.8%) | 83.2% (80.5% to 85.6%; seeds 82.4% to 83.6%) | 3 / 0 / 0 / 155 |
| failed at least once | with | 493 | 550 | 57 | 47.3% (44.3% to 50.3%; seeds 46.3% to 48.1%) † | 89.6% (86.8% to 91.9%; seeds 86.4% to 92.7%) | 61.9% (59.1% to 64.7%; seeds 60.3% to 63.4%) † |  |
| failed at least once | without | 493 | 150 | 57 | 76.7% (73.3% to 79.8%; seeds 76.0% to 77.3%) | 89.6% (86.8% to 91.9%; seeds 86.4% to 92.7%) | 82.6% (80.2% to 84.9%; seeds 80.9% to 84.3%) |  |
| passed and failed | with | 493 | 500 | 57 | 49.6% (46.5% to 52.8%; seeds 48.7% to 50.5%) † | 89.6% (86.8% to 91.9%; seeds 86.4% to 92.7%) | 63.9% (61.1% to 66.6%; seeds 62.3% to 65.4%) † |  |
| passed and failed | without | 493 | 100 | 57 | 83.1% (79.9% to 85.9%; seeds 82.6% to 83.6%) | 89.6% (86.8% to 91.9%; seeds 86.4% to 92.7%) | 86.3% (84.0% to 88.3%; seeds 84.4% to 87.9%) |  |
| flip rate | with | 219 | 0 | 331 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 39.8% (35.8% to 44.0%; seeds 37.3% to 43.6%) | 57.0% (52.7% to 61.1%; seeds 54.3% to 60.8%) † |  |
| flip rate | without | 219 | 0 | 331 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 39.8% (35.8% to 44.0%; seeds 37.3% to 43.6%) | 57.0% (52.7% to 61.1%; seeds 54.3% to 60.8%) |  |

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
| random-1 | 150 | 0 | 0 | 10 | 140 | 0 | 0 |
| random-5 | 150 | 0 | 0 | 135 | 15 | 0 | 0 |
| random-20 | 150 | 1 | 0 | 149 | 0 | 0 | 0 |
| order | 50 | 2 | 0 | 48 | 0 | 0 | 0 |
| timing | 50 | 0 | 0 | 50 | 0 | 0 | 0 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (a), 200 runs: one run per commit

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) † | 2 / 38 / 445 / 65 |
| `flaky` | without | 0 | 0 | 550 | not defined | 0.0% (0.0% to 0.7%; seeds 0.0% to 0.0%) | 0.0% (0.0% to 1.4%; seeds 0.0% to 0.0%) | 2 / 38 / 445 / 65 |
| `flaky` or `suspect` | with | 445 | 0 | 105 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) † | 80.9% (77.4% to 84.0%; seeds 78.2% to 84.5%) | 89.4% (87.3% to 91.3%; seeds 87.8% to 91.6%) † | 2 / 38 / 0 / 65 |
| `flaky` or `suspect` | without | 445 | 0 | 105 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) | 80.9% (77.4% to 84.0%; seeds 78.2% to 84.5%) | 89.4% (87.3% to 91.3%; seeds 87.8% to 91.6%) | 2 / 38 / 0 / 65 |
| failed at least once | with | 527 | 550 | 23 | 48.9% (46.0% to 51.9%; seeds 48.6% to 49.3%) † | 95.8% (93.8% to 97.2%; seeds 94.5% to 97.3%) | 64.8% (62.0% to 67.4%; seeds 64.2% to 65.4%) † |  |
| failed at least once | without | 527 | 150 | 23 | 77.8% (74.6% to 80.8%; seeds 77.6% to 78.1%) | 95.8% (93.8% to 97.2%; seeds 94.5% to 97.3%) | 85.9% (83.7% to 87.9%; seeds 85.2% to 86.6%) |  |
| passed and failed | with | 527 | 500 | 23 | 51.3% (48.3% to 54.4%; seeds 51.0% to 51.7%) † | 95.8% (93.8% to 97.2%; seeds 94.5% to 97.3%) | 66.8% (64.1% to 69.5%; seeds 66.2% to 67.5%) † |  |
| passed and failed | without | 527 | 100 | 23 | 84.1% (81.0% to 86.7%; seeds 83.9% to 84.3%) | 95.8% (93.8% to 97.2%; seeds 94.5% to 97.3%) | 89.5% (87.6% to 91.2%; seeds 88.9% to 90.3%) |  |
| flip rate | with | 218 | 0 | 332 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 39.6% (35.6% to 43.8%; seeds 37.3% to 41.8%) | 56.8% (52.5% to 60.9%; seeds 54.3% to 59.0%) † |  |
| flip rate | without | 218 | 0 | 332 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 39.6% (35.6% to 43.8%; seeds 37.3% to 41.8%) | 56.8% (52.5% to 60.9%; seeds 54.3% to 59.0%) |  |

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
| random-1 | 150 | 0 | 0 | 47 | 65 | 38 | 0 |
| random-5 | 150 | 0 | 0 | 150 | 0 | 0 | 0 |
| random-20 | 150 | 1 | 0 | 149 | 0 | 0 | 0 |
| order | 50 | 1 | 0 | 49 | 0 | 0 | 0 |
| timing | 50 | 0 | 0 | 50 | 0 | 0 | 0 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 0 | 50 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 0 | 400 | 400 |

## Shape (b), 10 runs: plus a nightly run

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 183 | 0 | 367 | 100.0% (97.9% to 100.0%; seeds 100.0% to 100.0%) † | 33.3% (29.5% to 37.3%; seeds 32.7% to 33.6%) | 49.9% (45.5% to 54.3%; seeds 49.3% to 50.3%) † | 3 / 0 / 1 / 363 |
| `flaky` | without | 183 | 0 | 367 | 100.0% (97.9% to 100.0%; seeds 100.0% to 100.0%) | 33.3% (29.5% to 37.3%; seeds 32.7% to 33.6%) | 49.9% (45.5% to 54.3%; seeds 49.3% to 50.3%) | 3 / 0 / 1 / 363 |
| `flaky` or `suspect` | with | 184 | 0 | 366 | 100.0% (98.0% to 100.0%; seeds 100.0% to 100.0%) † | 33.5% (29.6% to 37.5%; seeds 32.7% to 33.6%) | 50.1% (45.7% to 54.5%; seeds 49.3% to 50.3%) † | 3 / 0 / 0 / 363 |
| `flaky` or `suspect` | without | 184 | 0 | 366 | 100.0% (98.0% to 100.0%; seeds 100.0% to 100.0%) | 33.5% (29.6% to 37.5%; seeds 32.7% to 33.6%) | 50.1% (45.7% to 54.5%; seeds 49.3% to 50.3%) | 3 / 0 / 0 / 363 |
| failed at least once | with | 296 | 100 | 254 | 74.7% (70.2% to 78.8%; seeds 72.6% to 76.5%) † | 53.8% (49.6% to 57.9%; seeds 48.2% to 59.1%) | 62.6% (58.9% to 66.1%; seeds 57.9% to 66.7%) † |  |
| failed at least once | without | 296 | 100 | 254 | 74.7% (70.2% to 78.8%; seeds 72.6% to 76.5%) | 53.8% (49.6% to 57.9%; seeds 48.2% to 59.1%) | 62.6% (58.9% to 66.1%; seeds 57.9% to 66.7%) |  |
| passed and failed | with | 296 | 0 | 254 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) † | 53.8% (49.6% to 57.9%; seeds 48.2% to 59.1%) | 70.0% (66.3% to 73.4%; seeds 65.0% to 74.3%) † |  |
| passed and failed | without | 296 | 0 | 254 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) | 53.8% (49.6% to 57.9%; seeds 48.2% to 59.1%) | 70.0% (66.3% to 73.4%; seeds 65.0% to 74.3%) |  |
| flip rate | with | 267 | 0 | 283 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) † | 48.5% (44.4% to 52.7%; seeds 44.5% to 52.7%) | 65.4% (61.5% to 69.0%; seeds 61.6% to 69.0%) † |  |
| flip rate | without | 267 | 0 | 283 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) | 48.5% (44.4% to 52.7%; seeds 44.5% to 52.7%) | 65.4% (61.5% to 69.0%; seeds 61.6% to 69.0%) |  |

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
| random-1 | 150 | 0 | 5 | 0 | 145 | 0 | 5 |
| random-5 | 150 | 0 | 32 | 0 | 118 | 0 | 32 |
| random-20 | 150 | 1 | 90 | 1 | 58 | 0 | 90 |
| order | 50 | 2 | 38 | 0 | 10 | 0 | 38 |
| timing | 50 | 0 | 18 | 0 | 32 | 0 | 18 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (b), 20 runs: plus a nightly run

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 256 | 0 | 294 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) † | 46.5% (42.4% to 50.7%; seeds 44.5% to 48.2%) | 63.5% (59.6% to 67.3%; seeds 61.6% to 65.0%) † | 0 / 0 / 16 / 278 |
| `flaky` | without | 256 | 0 | 294 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) | 46.5% (42.4% to 50.7%; seeds 44.5% to 48.2%) | 63.5% (59.6% to 67.3%; seeds 61.6% to 65.0%) | 0 / 0 / 16 / 278 |
| `flaky` or `suspect` | with | 272 | 0 | 278 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) † | 49.5% (45.3% to 53.6%; seeds 48.2% to 50.9%) | 66.2% (62.3% to 69.8%; seeds 65.0% to 67.5%) † | 0 / 0 / 0 / 278 |
| `flaky` or `suspect` | without | 272 | 0 | 278 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) | 49.5% (45.3% to 53.6%; seeds 48.2% to 50.9%) | 66.2% (62.3% to 69.8%; seeds 65.0% to 67.5%) | 0 / 0 / 0 / 278 |
| failed at least once | with | 367 | 100 | 183 | 78.6% (74.6% to 82.1%; seeds 78.0% to 78.9%) † | 66.7% (62.7% to 70.5%; seeds 64.5% to 68.2%) | 72.2% (69.0% to 75.2%; seeds 70.6% to 73.2%) † |  |
| failed at least once | without | 367 | 100 | 183 | 78.6% (74.6% to 82.1%; seeds 78.0% to 78.9%) | 66.7% (62.7% to 70.5%; seeds 64.5% to 68.2%) | 72.2% (69.0% to 75.2%; seeds 70.6% to 73.2%) |  |
| passed and failed | with | 367 | 0 | 183 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 66.7% (62.7% to 70.5%; seeds 64.5% to 68.2%) | 80.0% (77.1% to 82.7%; seeds 78.5% to 81.1%) † |  |
| passed and failed | without | 367 | 0 | 183 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 66.7% (62.7% to 70.5%; seeds 64.5% to 68.2%) | 80.0% (77.1% to 82.7%; seeds 78.5% to 81.1%) |  |
| flip rate | with | 241 | 0 | 309 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) † | 43.8% (39.7% to 48.0%; seeds 41.8% to 46.4%) | 60.9% (56.9% to 64.9%; seeds 59.0% to 63.4%) † |  |
| flip rate | without | 241 | 0 | 309 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) | 43.8% (39.7% to 48.0%; seeds 41.8% to 46.4%) | 60.9% (56.9% to 64.9%; seeds 59.0% to 63.4%) |  |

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
| random-1 | 150 | 0 | 13 | 0 | 137 | 0 | 13 |
| random-5 | 150 | 0 | 52 | 1 | 97 | 0 | 52 |
| random-20 | 150 | 0 | 120 | 11 | 19 | 0 | 120 |
| order | 50 | 0 | 45 | 3 | 2 | 0 | 45 |
| timing | 50 | 0 | 26 | 1 | 23 | 0 | 26 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (b), 50 runs: plus a nightly run

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 353 | 0 | 197 | 100.0% (98.9% to 100.0%; seeds 100.0% to 100.0%) † | 64.2% (60.1% to 68.1%; seeds 60.9% to 67.3%) | 78.2% (75.1% to 81.0%; seeds 75.7% to 80.4%) † | 3 / 0 / 22 / 172 |
| `flaky` | without | 353 | 0 | 197 | 100.0% (98.9% to 100.0%; seeds 100.0% to 100.0%) | 64.2% (60.1% to 68.1%; seeds 60.9% to 67.3%) | 78.2% (75.1% to 81.0%; seeds 75.7% to 80.4%) | 3 / 0 / 22 / 172 |
| `flaky` or `suspect` | with | 375 | 0 | 175 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 68.2% (64.2% to 71.9%; seeds 64.5% to 71.8%) | 81.1% (78.2% to 83.7%; seeds 78.5% to 83.6%) † | 3 / 0 / 0 / 172 |
| `flaky` or `suspect` | without | 375 | 0 | 175 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 68.2% (64.2% to 71.9%; seeds 64.5% to 71.8%) | 81.1% (78.2% to 83.7%; seeds 78.5% to 83.6%) | 3 / 0 / 0 / 172 |
| failed at least once | with | 453 | 500 | 97 | 47.5% (44.4% to 50.7%; seeds 46.2% to 48.7%) † | 82.4% (79.0% to 85.3%; seeds 78.2% to 86.4%) | 60.3% (57.3% to 63.2%; seeds 58.1% to 62.3%) † |  |
| failed at least once | without | 453 | 100 | 97 | 81.9% (78.5% to 84.9%; seeds 81.1% to 82.6%) | 82.4% (79.0% to 85.3%; seeds 78.2% to 86.4%) | 82.1% (79.6% to 84.5%; seeds 79.6% to 84.4%) |  |
| passed and failed | with | 453 | 450 | 97 | 50.2% (46.9% to 53.4%; seeds 48.9% to 51.4%) † | 82.4% (79.0% to 85.3%; seeds 78.2% to 86.4%) | 62.4% (59.4% to 65.2%; seeds 60.1% to 64.4%) † |  |
| passed and failed | without | 453 | 50 | 97 | 90.1% (87.1% to 92.4%; seeds 89.6% to 90.5%) | 82.4% (79.0% to 85.3%; seeds 78.2% to 86.4%) | 86.0% (83.7% to 88.1%; seeds 83.5% to 88.4%) |  |
| flip rate | with | 231 | 0 | 319 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) † | 42.0% (37.9% to 46.2%; seeds 37.3% to 43.6%) | 59.2% (55.0% to 63.2%; seeds 54.3% to 60.8%) † |  |
| flip rate | without | 231 | 0 | 319 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) | 42.0% (37.9% to 46.2%; seeds 37.3% to 43.6%) | 59.2% (55.0% to 63.2%; seeds 54.3% to 60.8%) |  |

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
| random-1 | 150 | 0 | 29 | 1 | 120 | 0 | 29 |
| random-5 | 150 | 0 | 88 | 12 | 50 | 0 | 88 |
| random-20 | 150 | 1 | 144 | 5 | 0 | 0 | 144 |
| order | 50 | 2 | 48 | 0 | 0 | 0 | 48 |
| timing | 50 | 0 | 44 | 4 | 2 | 0 | 44 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (b), 100 runs: plus a nightly run

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 420 | 400 | 130 | 51.2% (47.8% to 54.6%; seeds 49.4% to 52.9%) † | 76.4% (72.6% to 79.7%; seeds 70.9% to 81.8%) | 61.3% (58.2% to 64.3%; seeds 58.2% to 64.3%) † | 2 / 0 / 19 / 109 |
| `flaky` | without | 420 | 0 | 130 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) | 76.4% (72.6% to 79.7%; seeds 70.9% to 81.8%) | 86.6% (84.2% to 88.7%; seeds 83.0% to 90.0%) | 2 / 0 / 19 / 109 |
| `flaky` or `suspect` | with | 439 | 400 | 111 | 52.3% (48.9% to 55.7%; seeds 50.9% to 53.5%) † | 79.8% (76.3% to 83.0%; seeds 75.5% to 83.6%) | 63.2% (60.2% to 66.1%; seeds 60.8% to 65.2%) † | 2 / 0 / 0 / 109 |
| `flaky` or `suspect` | without | 439 | 0 | 111 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) | 79.8% (76.3% to 83.0%; seeds 75.5% to 83.6%) | 88.8% (86.5% to 90.7%; seeds 86.0% to 91.1%) | 2 / 0 / 0 / 109 |
| failed at least once | with | 495 | 550 | 55 | 47.4% (44.4% to 50.4%; seeds 46.9% to 47.9%) † | 90.0% (87.2% to 92.2%; seeds 88.2% to 91.8%) | 62.1% (59.2% to 64.8%; seeds 61.2% to 62.9%) † |  |
| failed at least once | without | 495 | 150 | 55 | 76.7% (73.3% to 79.8%; seeds 76.4% to 77.1%) | 90.0% (87.2% to 92.2%; seeds 88.2% to 91.8%) | 82.8% (80.4% to 85.0%; seeds 81.9% to 83.8%) |  |
| passed and failed | with | 495 | 500 | 55 | 49.7% (46.6% to 52.9%; seeds 49.2% to 50.2%) † | 90.0% (87.2% to 92.2%; seeds 88.2% to 91.8%) | 64.1% (61.2% to 66.8%; seeds 63.2% to 65.0%) † |  |
| passed and failed | without | 495 | 100 | 55 | 83.2% (80.0% to 86.0%; seeds 82.9% to 83.5%) | 90.0% (87.2% to 92.2%; seeds 88.2% to 91.8%) | 86.5% (84.2% to 88.4%; seeds 85.5% to 87.4%) |  |
| flip rate | with | 219 | 0 | 331 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 39.8% (35.8% to 44.0%; seeds 37.3% to 42.7%) | 57.0% (52.7% to 61.1%; seeds 54.3% to 59.9%) † |  |
| flip rate | without | 219 | 0 | 331 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 39.8% (35.8% to 44.0%; seeds 37.3% to 42.7%) | 57.0% (52.7% to 61.1%; seeds 54.3% to 59.9%) |  |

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
| random-1 | 150 | 0 | 50 | 0 | 100 | 0 | 50 |
| random-5 | 150 | 0 | 123 | 18 | 9 | 0 | 123 |
| random-20 | 150 | 0 | 149 | 1 | 0 | 0 | 149 |
| order | 50 | 2 | 48 | 0 | 0 | 0 | 48 |
| timing | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 400 | 0 | 0 | 0 | 0 |

## Shape (c), 10 runs: every commit run twice

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 292 | 0 | 258 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) † | 53.1% (48.9% to 57.2%; seeds 48.2% to 55.5%) | 69.4% (65.7% to 72.8%; seeds 65.0% to 71.3%) † | 0 / 0 / 0 / 258 |
| `flaky` | without | 292 | 0 | 258 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) | 53.1% (48.9% to 57.2%; seeds 48.2% to 55.5%) | 69.4% (65.7% to 72.8%; seeds 65.0% to 71.3%) | 0 / 0 / 0 / 258 |
| `flaky` or `suspect` | with | 292 | 0 | 258 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) † | 53.1% (48.9% to 57.2%; seeds 48.2% to 55.5%) | 69.4% (65.7% to 72.8%; seeds 65.0% to 71.3%) † | 0 / 0 / 0 / 258 |
| `flaky` or `suspect` | without | 292 | 0 | 258 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) | 53.1% (48.9% to 57.2%; seeds 48.2% to 55.5%) | 69.4% (65.7% to 72.8%; seeds 65.0% to 71.3%) | 0 / 0 / 0 / 258 |
| failed at least once | with | 300 | 100 | 250 | 75.0% (70.5% to 79.0%; seeds 73.0% to 75.9%) † | 54.5% (50.4% to 58.7%; seeds 49.1% to 57.3%) | 63.2% (59.5% to 66.7%; seeds 58.7% to 65.3%) † |  |
| failed at least once | without | 300 | 100 | 250 | 75.0% (70.5% to 79.0%; seeds 73.0% to 75.9%) | 54.5% (50.4% to 58.7%; seeds 49.1% to 57.3%) | 63.2% (59.5% to 66.7%; seeds 58.7% to 65.3%) |  |
| passed and failed | with | 300 | 0 | 250 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) † | 54.5% (50.4% to 58.7%; seeds 49.1% to 57.3%) | 70.6% (67.0% to 73.9%; seeds 65.9% to 72.8%) † |  |
| passed and failed | without | 300 | 0 | 250 | 100.0% (98.7% to 100.0%; seeds 100.0% to 100.0%) | 54.5% (50.4% to 58.7%; seeds 49.1% to 57.3%) | 70.6% (67.0% to 73.9%; seeds 65.9% to 72.8%) |  |
| flip rate | with | 274 | 0 | 276 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) † | 49.8% (45.7% to 54.0%; seeds 45.5% to 53.6%) | 66.5% (62.7% to 70.1%; seeds 62.5% to 69.8%) † |  |
| flip rate | without | 274 | 0 | 276 | 100.0% (98.6% to 100.0%; seeds 100.0% to 100.0%) | 49.8% (45.7% to 54.0%; seeds 45.5% to 53.6%) | 66.5% (62.7% to 70.1%; seeds 62.5% to 69.8%) |  |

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
| random-1 | 150 | 0 | 10 | 0 | 140 | 0 | 10 |
| random-5 | 150 | 0 | 69 | 0 | 81 | 0 | 69 |
| random-20 | 150 | 0 | 134 | 0 | 16 | 0 | 134 |
| order | 50 | 0 | 48 | 0 | 2 | 0 | 48 |
| timing | 50 | 0 | 31 | 0 | 19 | 0 | 31 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (c), 20 runs: every commit run twice

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 369 | 0 | 181 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 67.1% (63.1% to 70.9%; seeds 60.9% to 71.8%) | 80.3% (77.3% to 83.0%; seeds 75.7% to 83.6%) † | 0 / 0 / 0 / 181 |
| `flaky` | without | 369 | 0 | 181 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 67.1% (63.1% to 70.9%; seeds 60.9% to 71.8%) | 80.3% (77.3% to 83.0%; seeds 75.7% to 83.6%) | 0 / 0 / 0 / 181 |
| `flaky` or `suspect` | with | 369 | 0 | 181 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 67.1% (63.1% to 70.9%; seeds 60.9% to 71.8%) | 80.3% (77.3% to 83.0%; seeds 75.7% to 83.6%) † | 0 / 0 / 0 / 181 |
| `flaky` or `suspect` | without | 369 | 0 | 181 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 67.1% (63.1% to 70.9%; seeds 60.9% to 71.8%) | 80.3% (77.3% to 83.0%; seeds 75.7% to 83.6%) | 0 / 0 / 0 / 181 |
| failed at least once | with | 371 | 100 | 179 | 78.8% (74.9% to 82.2%; seeds 77.3% to 80.0%) † | 67.5% (63.4% to 71.2%; seeds 61.8% to 72.7%) | 72.7% (69.5% to 75.6%; seeds 68.7% to 76.2%) † |  |
| failed at least once | without | 371 | 100 | 179 | 78.8% (74.9% to 82.2%; seeds 77.3% to 80.0%) | 67.5% (63.4% to 71.2%; seeds 61.8% to 72.7%) | 72.7% (69.5% to 75.6%; seeds 68.7% to 76.2%) |  |
| passed and failed | with | 371 | 0 | 179 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) † | 67.5% (63.4% to 71.2%; seeds 61.8% to 72.7%) | 80.6% (77.6% to 83.2%; seeds 76.4% to 84.2%) † |  |
| passed and failed | without | 371 | 0 | 179 | 100.0% (99.0% to 100.0%; seeds 100.0% to 100.0%) | 67.5% (63.4% to 71.2%; seeds 61.8% to 72.7%) | 80.6% (77.6% to 83.2%; seeds 76.4% to 84.2%) |  |
| flip rate | with | 244 | 0 | 306 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) † | 44.4% (40.3% to 48.5%; seeds 40.9% to 48.2%) | 61.5% (57.4% to 65.4%; seeds 58.1% to 65.0%) † |  |
| flip rate | without | 244 | 0 | 306 | 100.0% (98.5% to 100.0%; seeds 100.0% to 100.0%) | 44.4% (40.3% to 48.5%; seeds 40.9% to 48.2%) | 61.5% (57.4% to 65.4%; seeds 58.1% to 65.0%) |  |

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
| random-1 | 150 | 0 | 25 | 0 | 125 | 0 | 25 |
| random-5 | 150 | 0 | 101 | 0 | 49 | 0 | 101 |
| random-20 | 150 | 0 | 148 | 0 | 2 | 0 | 148 |
| order | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| timing | 50 | 0 | 45 | 0 | 5 | 0 | 45 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (c), 50 runs: every commit run twice

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 445 | 0 | 105 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) † | 80.9% (77.4% to 84.0%; seeds 76.4% to 85.5%) | 89.4% (87.3% to 91.3%; seeds 86.6% to 92.2%) † | 0 / 0 / 0 / 105 |
| `flaky` | without | 445 | 0 | 105 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) | 80.9% (77.4% to 84.0%; seeds 76.4% to 85.5%) | 89.4% (87.3% to 91.3%; seeds 86.6% to 92.2%) | 0 / 0 / 0 / 105 |
| `flaky` or `suspect` | with | 445 | 0 | 105 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) † | 80.9% (77.4% to 84.0%; seeds 76.4% to 85.5%) | 89.4% (87.3% to 91.3%; seeds 86.6% to 92.2%) † | 0 / 0 / 0 / 105 |
| `flaky` or `suspect` | without | 445 | 0 | 105 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) | 80.9% (77.4% to 84.0%; seeds 76.4% to 85.5%) | 89.4% (87.3% to 91.3%; seeds 86.6% to 92.2%) | 0 / 0 / 0 / 105 |
| failed at least once | with | 446 | 500 | 104 | 47.1% (44.0% to 50.3%; seeds 45.7% to 48.5%) † | 81.1% (77.6% to 84.1%; seeds 76.4% to 85.5%) | 59.6% (56.7% to 62.5%; seeds 57.1% to 61.8%) † |  |
| failed at least once | without | 446 | 100 | 104 | 81.7% (78.2% to 84.7%; seeds 80.8% to 82.5%) | 81.1% (77.6% to 84.1%; seeds 76.4% to 85.5%) | 81.4% (78.7% to 83.8%; seeds 78.5% to 83.9%) |  |
| passed and failed | with | 446 | 400 | 104 | 52.7% (49.3% to 56.1%; seeds 51.2% to 54.0%) † | 81.1% (77.6% to 84.1%; seeds 76.4% to 85.5%) | 63.9% (60.9% to 66.8%; seeds 61.3% to 66.2%) † |  |
| passed and failed | without | 446 | 0 | 104 | 100.0% (99.1% to 100.0%; seeds 100.0% to 100.0%) | 81.1% (77.6% to 84.1%; seeds 76.4% to 85.5%) | 89.6% (87.4% to 91.4%; seeds 86.6% to 92.2%) |  |
| flip rate | with | 235 | 0 | 315 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) † | 42.7% (38.7% to 46.9%; seeds 40.0% to 47.3%) | 59.9% (55.8% to 63.9%; seeds 57.1% to 64.2%) † |  |
| flip rate | without | 235 | 0 | 315 | 100.0% (98.4% to 100.0%; seeds 100.0% to 100.0%) | 42.7% (38.7% to 46.9%; seeds 40.0% to 47.3%) | 59.9% (55.8% to 63.9%; seeds 57.1% to 64.2%) |  |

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
| random-1 | 150 | 0 | 55 | 0 | 95 | 0 | 55 |
| random-5 | 150 | 0 | 140 | 0 | 10 | 0 | 140 |
| random-20 | 150 | 0 | 150 | 0 | 0 | 0 | 150 |
| order | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| timing | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 0 | 0 | 400 | 0 | 400 |

## Shape (c), 100 runs: every commit run twice

| Rule | Outages | TP | FP | FN | Precision | Recall | F1 | Missed as broken / stable / suspect / insufficient data |
|---|---|---|---|---|---|---|---|---|
| `flaky` | with | 490 | 0 | 60 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) † | 89.1% (86.2% to 91.4%; seeds 83.6% to 91.8%) | 94.2% (92.6% to 95.5%; seeds 91.1% to 95.7%) † | 0 / 0 / 0 / 60 |
| `flaky` | without | 490 | 0 | 60 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) | 89.1% (86.2% to 91.4%; seeds 83.6% to 91.8%) | 94.2% (92.6% to 95.5%; seeds 91.1% to 95.7%) | 0 / 0 / 0 / 60 |
| `flaky` or `suspect` | with | 490 | 0 | 60 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) † | 89.1% (86.2% to 91.4%; seeds 83.6% to 91.8%) | 94.2% (92.6% to 95.5%; seeds 91.1% to 95.7%) † | 0 / 0 / 0 / 60 |
| `flaky` or `suspect` | without | 490 | 0 | 60 | 100.0% (99.2% to 100.0%; seeds 100.0% to 100.0%) | 89.1% (86.2% to 91.4%; seeds 83.6% to 91.8%) | 94.2% (92.6% to 95.5%; seeds 91.1% to 95.7%) | 0 / 0 / 0 / 60 |
| failed at least once | with | 491 | 500 | 59 | 49.5% (46.4% to 52.7%; seeds 47.9% to 50.2%) † | 89.3% (86.4% to 91.6%; seeds 83.6% to 91.8%) | 63.7% (60.9% to 66.5%; seeds 60.9% to 65.0%) † |  |
| failed at least once | without | 491 | 100 | 59 | 83.1% (79.8% to 85.9%; seeds 82.1% to 83.5%) | 89.3% (86.4% to 91.6%; seeds 83.6% to 91.8%) | 86.1% (83.8% to 88.1%; seeds 82.9% to 87.4%) |  |
| passed and failed | with | 491 | 450 | 59 | 52.2% (49.0% to 55.4%; seeds 50.5% to 52.9%) † | 89.3% (86.4% to 91.6%; seeds 83.6% to 91.8%) | 65.9% (63.0% to 68.6%; seeds 63.0% to 67.1%) † |  |
| passed and failed | without | 491 | 50 | 59 | 90.8% (88.0% to 92.9%; seeds 90.2% to 91.0%) | 89.3% (86.4% to 91.6%; seeds 83.6% to 91.8%) | 90.0% (88.0% to 91.7%; seeds 86.8% to 91.4%) |  |
| flip rate | with | 221 | 0 | 329 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) † | 40.2% (36.2% to 44.3%; seeds 39.1% to 41.8%) | 57.3% (53.1% to 61.4%; seeds 56.2% to 59.0%) † |  |
| flip rate | without | 221 | 0 | 329 | 100.0% (98.3% to 100.0%; seeds 100.0% to 100.0%) | 40.2% (36.2% to 44.3%; seeds 39.1% to 41.8%) | 57.3% (53.1% to 61.4%; seeds 56.2% to 59.0%) |  |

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
| random-1 | 150 | 0 | 92 | 0 | 58 | 0 | 92 |
| random-5 | 150 | 0 | 148 | 0 | 2 | 0 | 148 |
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
| `flaky` | with | 528 | 400 | 22 | 56.9% (53.7% to 60.0%; seeds 56.5% to 57.2%) † | 96.0% (94.0% to 97.3%; seeds 94.5% to 97.3%) | 71.4% (68.8% to 74.0%; seeds 70.7% to 72.1%) † | 0 / 0 / 0 / 22 |
| `flaky` | without | 528 | 0 | 22 | 100.0% (99.3% to 100.0%; seeds 100.0% to 100.0%) | 96.0% (94.0% to 97.3%; seeds 94.5% to 97.3%) | 98.0% (96.9% to 98.7%; seeds 97.2% to 98.6%) | 0 / 0 / 0 / 22 |
| `flaky` or `suspect` | with | 528 | 400 | 22 | 56.9% (53.7% to 60.0%; seeds 56.5% to 57.2%) † | 96.0% (94.0% to 97.3%; seeds 94.5% to 97.3%) | 71.4% (68.8% to 74.0%; seeds 70.7% to 72.1%) † | 0 / 0 / 0 / 22 |
| `flaky` or `suspect` | without | 528 | 0 | 22 | 100.0% (99.3% to 100.0%; seeds 100.0% to 100.0%) | 96.0% (94.0% to 97.3%; seeds 94.5% to 97.3%) | 98.0% (96.9% to 98.7%; seeds 97.2% to 98.6%) | 0 / 0 / 0 / 22 |
| failed at least once | with | 528 | 550 | 22 | 49.0% (46.0% to 52.0%; seeds 48.6% to 49.3%) † | 96.0% (94.0% to 97.3%; seeds 94.5% to 97.3%) | 64.9% (62.1% to 67.5%; seeds 64.2% to 65.4%) † |  |
| failed at least once | without | 528 | 150 | 22 | 77.9% (74.6% to 80.8%; seeds 77.6% to 78.1%) | 96.0% (94.0% to 97.3%; seeds 94.5% to 97.3%) | 86.0% (83.8% to 87.9%; seeds 85.2% to 86.6%) |  |
| passed and failed | with | 528 | 500 | 22 | 51.4% (48.3% to 54.4%; seeds 51.0% to 51.7%) † | 96.0% (94.0% to 97.3%; seeds 94.5% to 97.3%) | 66.9% (64.2% to 69.5%; seeds 66.2% to 67.5%) † |  |
| passed and failed | without | 528 | 100 | 22 | 84.1% (81.0% to 86.7%; seeds 83.9% to 84.3%) | 96.0% (94.0% to 97.3%; seeds 94.5% to 97.3%) | 89.6% (87.7% to 91.3%; seeds 88.9% to 90.3%) |  |
| flip rate | with | 212 | 0 | 338 | 100.0% (98.2% to 100.0%; seeds 100.0% to 100.0%) † | 38.5% (34.6% to 42.7%; seeds 37.3% to 40.9%) | 55.6% (51.4% to 59.8%; seeds 54.3% to 58.1%) † |  |
| flip rate | without | 212 | 0 | 338 | 100.0% (98.2% to 100.0%; seeds 100.0% to 100.0%) | 38.5% (34.6% to 42.7%; seeds 37.3% to 40.9%) | 55.6% (51.4% to 59.8%; seeds 54.3% to 58.1%) |  |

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
| random-1 | 150 | 0 | 128 | 0 | 22 | 0 | 128 |
| random-5 | 150 | 0 | 150 | 0 | 0 | 0 | 150 |
| random-20 | 150 | 0 | 150 | 0 | 0 | 0 | 150 |
| order | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| timing | 50 | 0 | 50 | 0 | 0 | 0 | 50 |
| broken | 50 | 50 | 0 | 0 | 0 | 0 | 50 |
| fixed | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| regression | 50 | 0 | 0 | 0 | 50 | 0 | 50 |
| outage | 400 | 0 | 400 | 0 | 0 | 0 | 0 |
