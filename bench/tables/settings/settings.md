# Settings, one at a time

Seeds of the settings group, shape (b) at 200 runs unless said. Shares in percent, pooled over the seeds. "P", "R" and "F1" are precision, recall and F1. Each pair is with / without outages. The rule that decides is in `bench/lib/proposal.mjs`.

## `suspectStreaks`

| Value | `flaky` P | R | F1 | `flaky` or `suspect` P | R | F1 | Flaky called broken / stable | Right answers | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| 3 (default) | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 |  |
| 2 | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 55.2 / 100.0 | 89.6 | 68.3 / 94.5 | 4 / 35 | 1150/1550 | keep the default |
| 4 | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.2 / 100.0 | 86.2 | 66.6 / 92.6 | 4 / 35 | 1150/1550 | keep the default |
| 5 | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.1 / 100.0 | 85.8 | 66.4 / 92.4 | 4 / 35 | 1150/1550 | keep the default |

Wrongly accused (`flaky` / `flaky` or `suspect`):

| Value | stable | broken | fixed | regression | outage |
|---|---|---|---|---|---|
| 3 (default) | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 2 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 4 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 5 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |

Cost, at 200 runs in shapes (a), (b), (c):

| Value | Stable tests called `stable` | Flaky tests called `stable` | Runs until broken |
|---|---|---|---|
| 3 (default) | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 2 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 4 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 5 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |

## `brokenAfter`

| Value | `flaky` P | R | F1 | `flaky` or `suspect` P | R | F1 | Flaky called broken / stable | Right answers | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| 3 (default) | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 |  |
| 2 | 53.9 / 100.0 | 84.9 | 65.9 / 91.8 | 54.4 / 100.0 | 86.9 | 66.9 / 93.0 | 8 / 35 | 1150/1550 | keep the default |
| 4 | 54.2 / 100.0 | 86.2 | 66.6 / 92.6 | 54.8 / 100.0 | 88.2 | 67.6 / 93.7 | 1 / 35 | 1150/1550 | keep the default |
| 5 | 54.3 / 100.0 | 86.4 | 66.7 / 92.7 | 54.9 / 100.0 | 88.4 | 67.7 / 93.8 | 0 / 35 | 1150/1550 | keep the default |

Wrongly accused (`flaky` / `flaky` or `suspect`):

| Value | stable | broken | fixed | regression | outage |
|---|---|---|---|---|---|
| 3 (default) | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 2 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 4 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 5 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |

Cost, at 200 runs in shapes (a), (b), (c):

| Value | Stable tests called `stable` | Flaky tests called `stable` | Runs until broken |
|---|---|---|---|
| 3 (default) | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 2 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 2, 2, 3 |
| 4 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 4, 4, 7 |
| 5 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 5, 5, 9 |

## `failureRate`

| Value | `flaky` P | R | F1 | `flaky` or `suspect` P | R | F1 | Flaky called broken / stable | Right answers | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| 0.02 (default) | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 |  |
| 0.01 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 55.2 / 100.0 | 89.5 | 68.2 / 94.4 | 4 / 0 | 1150/1550 | keep the default |
| 0.05 | 100.0 / 100.0 | 74.5 | 85.4 / 85.4 | 100.0 / 100.0 | 80.0 | 88.9 / 88.9 | 4 / 88 | 1550/1550 | keep the default |
| 0.1 | 100.0 / 100.0 | 62.7 | 77.1 / 77.1 | 100.0 / 100.0 | 71.1 | 83.1 / 83.1 | 4 / 141 | 1550/1550 | keep the default |

Wrongly accused (`flaky` / `flaky` or `suspect`):

| Value | stable | broken | fixed | regression | outage |
|---|---|---|---|---|---|
| 0.02 (default) | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 0.01 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 0.05 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 400 |
| 0.1 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 400 |

Cost, at 200 runs in shapes (a), (b), (c):

| Value | Stable tests called `stable` | Flaky tests called `stable` | Runs until broken |
|---|---|---|---|
| 0.02 (default) | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 0.01 | 0/1000, 0/1000, 0/1000 | 0/550, 0/550, 0/550 | 3, 3, 5 |
| 0.05 | 1000/1000, 1000/1000, 1000/1000 | 88/550, 88/550, 47/550 | 3, 3, 5 |
| 0.1 | 1000/1000, 1000/1000, 1000/1000 | 158/550, 141/550, 90/550 | 3, 3, 5 |

## `confidence`

| Value | `flaky` P | R | F1 | `flaky` or `suspect` P | R | F1 | Flaky called broken / stable | Right answers | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| 0.95 (default) | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 |  |
| 0.8 | 100.0 / 100.0 | 79.1 | 88.3 / 88.3 | 100.0 / 100.0 | 82.5 | 90.4 / 90.4 | 4 / 66 | 1550/1550 | keep the default |
| 0.9 | 53.5 / 100.0 | 83.8 | 65.3 / 91.2 | 54.2 / 100.0 | 86.2 | 66.6 / 92.6 | 4 / 45 | 1150/1550 | keep the default |
| 0.99 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 55.2 / 100.0 | 89.5 | 68.2 / 94.4 | 4 / 0 | 1150/1550 | keep the default |

Wrongly accused (`flaky` / `flaky` or `suspect`):

| Value | stable | broken | fixed | regression | outage |
|---|---|---|---|---|---|
| 0.95 (default) | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 0.8 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 400 |
| 0.9 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 0.99 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |

Cost, at 200 runs in shapes (a), (b), (c):

| Value | Stable tests called `stable` | Flaky tests called `stable` | Runs until broken |
|---|---|---|---|
| 0.95 (default) | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 0.8 | 1000/1000, 1000/1000, 1000/1000 | 70/550, 66/550, 33/550 | 3, 3, 5 |
| 0.9 | 1000/1000, 1000/1000, 0/1000 | 47/550, 45/550, 0/550 | 3, 3, 5 |
| 0.99 | 0/1000, 0/1000, 0/1000 | 0/550, 0/550, 0/550 | 3, 3, 5 |

## `massMinFailures`

| Value | `flaky` P | R | F1 | `flaky` or `suspect` P | R | F1 | Flaky called broken / stable | Right answers | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| 5 (default) | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 |  |
| 3 | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 | not decided here |
| 10 | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 | not decided here |
| 20 | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 | not decided here |
| 150 | 54.2 / 100.0 | 86.0 | 66.5 / 92.5 | 54.8 / 100.0 | 88.0 | 67.5 / 93.6 | 4 / 34 | 1150/1550 | not decided here |

Wrongly accused (`flaky` / `flaky` or `suspect`):

| Value | stable | broken | fixed | regression | outage |
|---|---|---|---|---|---|
| 5 (default) | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 3 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 10 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 20 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 150 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |

Cost, at 200 runs in shapes (a), (b), (c):

| Value | Stable tests called `stable` | Flaky tests called `stable` | Runs until broken |
|---|---|---|---|
| 5 (default) | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 3 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 10 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 20 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 150 | 1000/1000, 1000/1000, 0/1000 | 31/550, 34/550, 0/550 | 3, 3, 5 |

## `massShare`

| Value | `flaky` P | R | F1 | `flaky` or `suspect` P | R | F1 | Flaky called broken / stable | Right answers | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| 0.2 (default) | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 |  |
| 0.05 | 44.7 / 100.0 | 58.7 | 50.7 / 74.0 | 46.3 / 100.0 | 62.7 | 53.3 / 77.1 | 4 / 138 | 1150/1550 | not decided here |
| 0.1 | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 | not decided here |
| 0.3 | 54.2 / 100.0 | 86.0 | 66.5 / 92.5 | 54.8 / 100.0 | 88.0 | 67.5 / 93.6 | 4 / 34 | 1150/1550 | not decided here |

Wrongly accused (`flaky` / `flaky` or `suspect`):

| Value | stable | broken | fixed | regression | outage |
|---|---|---|---|---|---|
| 0.2 (default) | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 0.05 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 0.1 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 0.3 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |

Cost, at 200 runs in shapes (a), (b), (c):

| Value | Stable tests called `stable` | Flaky tests called `stable` | Runs until broken |
|---|---|---|---|
| 0.2 (default) | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 0.05 | 1000/1000, 1000/1000, 0/1000 | 141/550, 138/550, 0/550 | 4, 4, 6 |
| 0.1 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 0.3 | 1000/1000, 1000/1000, 0/1000 | 31/550, 34/550, 0/550 | 3, 3, 5 |

## `recurringRuns`

| Value | `flaky` P | R | F1 | `flaky` or `suspect` P | R | F1 | Flaky called broken / stable | Right answers | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| 3 (default) | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 |  |
| 2 | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 | not decided here |
| 4 | 54.1 / 100.0 | 85.6 | 66.3 / 92.3 | 54.6 / 100.0 | 87.6 | 67.3 / 93.4 | 4 / 35 | 1150/1550 | not decided here |
| 5 | 100.0 / 100.0 | 85.6 | 92.3 / 92.3 | 100.0 / 100.0 | 87.6 | 93.4 / 93.4 | 4 / 35 | 1550/1550 | not decided here |

Wrongly accused (`flaky` / `flaky` or `suspect`):

| Value | stable | broken | fixed | regression | outage |
|---|---|---|---|---|---|
| 3 (default) | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 2 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 4 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 400 / 400 of 400 |
| 5 | 0 / 0 of 1000 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 50 | 0 / 0 of 400 |

Cost, at 200 runs in shapes (a), (b), (c):

| Value | Stable tests called `stable` | Flaky tests called `stable` | Runs until broken |
|---|---|---|---|
| 3 (default) | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 2 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 4 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |
| 5 | 1000/1000, 1000/1000, 0/1000 | 32/550, 35/550, 0/550 | 3, 3, 5 |

