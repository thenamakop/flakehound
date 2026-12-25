# Theory against measurement

98 comparisons, 2 outside the central 99% of their binomial distribution. By chance alone about 1.0 would be, at most. Points on one curve use the same tests, and all tests share the same runs, so the comparisons are not independent.

## first failure

| What | Observed | Units | Expected | 99% range | Gap |
|---|---|---|---|---|---|
| random-1: failed by run 69 (c = 0.5) | 74 | 150 | 50.0% | 59 to 91 |  |
| random-1: failed by run 161 (c = 0.8) | 121 | 150 | 80.2% | 107 to 132 |  |
| random-1: failed by run 200 (c = 0.95) | 131 | 150 | 86.6% | 119 to 140 |  |
| random-5: failed by run 14 (c = 0.5) | 81 | 150 | 51.2% | 61 to 93 |  |
| random-5: failed by run 32 (c = 0.8) | 125 | 150 | 80.6% | 108 to 133 |  |
| random-5: failed by run 59 (c = 0.95) | 146 | 150 | 95.2% | 135 to 148 |  |
| random-20: failed by run 4 (c = 0.5) | 92 | 150 | 59.0% | 73 to 104 |  |
| random-20: failed by run 8 (c = 0.8) | 127 | 150 | 83.2% | 112 to 136 |  |
| random-20: failed by run 14 (c = 0.95) | 145 | 150 | 95.6% | 136 to 149 |  |
| timing: failed by run 7 (c = 0.5) | 19 | 50 | 52.2% | 17 to 35 |  |
| timing: failed by run 16 (c = 0.8) | 38 | 50 | 81.5% | 33 to 47 |  |
| timing: failed by run 29 (c = 0.95) | 45 | 50 | 95.3% | 43 to 50 |  |
| order: failed by run 2 (c = 0.5) | 25 | 50 | 55.6% | 19 to 37 |  |
| order: failed by run 4 (c = 0.8) | 41 | 50 | 80.2% | 32 to 47 |  |
| order: failed by run 8 (c = 0.95) | 48 | 50 | 96.1% | 44 to 50 |  |

## first flaky

| What | Observed | Units | Expected | 99% range | Gap |
|---|---|---|---|---|---|
| random-1: (b) by 10 | 11 | 150 | 3.9% | 1 to 13 |  |
| random-1: (b) by 20 | 17 | 150 | 7.7% | 4 to 21 |  |
| random-1: (b) by 50 | 40 | 150 | 17.3% | 15 to 38 | GAP |
| random-1: (b) by 100 | 60 | 150 | 30.9% | 32 to 61 |  |
| random-1: (b) by 200 | 88 | 150 | 53.7% | 65 to 96 |  |
| random-5: (b) by 10 | 16 | 150 | 18.1% | 16 to 40 |  |
| random-5: (b) by 20 | 40 | 150 | 32.9% | 35 to 64 |  |
| random-5: (b) by 50 | 83 | 150 | 61.2% | 76 to 107 |  |
| random-5: (b) by 100 | 119 | 150 | 84.2% | 114 to 137 |  |
| random-5: (b) by 200 | 148 | 150 | 97.8% | 141 to 150 |  |
| random-20: (b) by 10 | 99 | 150 | 53.8% | 65 to 96 | GAP |
| random-20: (b) by 20 | 127 | 150 | 78.6% | 105 to 130 |  |
| random-20: (b) by 50 | 146 | 150 | 97.4% | 140 to 150 |  |
| random-20: (b) by 100 | 150 | 150 | 99.9% | 148 to 150 |  |
| random-20: (b) by 200 | 150 | 150 | 100.0% | 150 to 150 |  |
| timing: (b) by 10 | 10 | 50 | 32.8% | 8 to 25 |  |
| timing: (b) by 20 | 20 | 50 | 54.8% | 18 to 36 |  |
| timing: (b) by 50 | 39 | 50 | 84.7% | 35 to 48 |  |
| timing: (b) by 100 | 49 | 50 | 97.4% | 45 to 50 |  |
| timing: (b) by 200 | 50 | 50 | 100.0% | 49 to 50 |  |
| order: (b) by 10 | 34 | 50 | 69.1% | 26 to 43 |  |
| order: (b) by 20 | 48 | 50 | 90.5% | 39 to 50 |  |
| order: (b) by 50 | 50 | 50 | 99.6% | 48 to 50 |  |
| order: (b) by 100 | 50 | 50 | 100.0% | 50 to 50 |  |
| order: (b) by 200 | 50 | 50 | 100.0% | 50 to 50 |  |
| random-1: (c) by 10 | 19 | 150 | 9.5% | 6 to 24 |  |
| random-1: (c) by 20 | 30 | 150 | 18.1% | 16 to 40 |  |
| random-1: (c) by 50 | 59 | 150 | 38.7% | 43 to 74 |  |
| random-1: (c) by 100 | 96 | 150 | 62.5% | 78 to 109 |  |
| random-1: (c) by 200 | 132 | 150 | 85.9% | 117 to 139 |  |
| random-5: (c) by 10 | 50 | 150 | 39.3% | 44 to 74 |  |
| random-5: (c) by 20 | 96 | 150 | 63.1% | 79 to 110 |  |
| random-5: (c) by 50 | 140 | 150 | 91.3% | 127 to 145 |  |
| random-5: (c) by 100 | 149 | 150 | 99.2% | 145 to 150 |  |
| random-5: (c) by 200 | 150 | 150 | 100.0% | 149 to 150 |  |
| random-20: (c) by 10 | 124 | 150 | 85.5% | 116 to 139 |  |
| random-20: (c) by 20 | 147 | 150 | 97.9% | 142 to 150 |  |
| random-20: (c) by 50 | 150 | 150 | 100.0% | 149 to 150 |  |
| random-20: (c) by 100 | 150 | 150 | 100.0% | 150 to 150 |  |
| random-20: (c) by 200 | 150 | 150 | 100.0% | 150 to 150 |  |
| timing: (c) by 10 | 32 | 50 | 62.9% | 23 to 40 |  |
| timing: (c) by 20 | 45 | 50 | 86.3% | 36 to 49 |  |
| timing: (c) by 50 | 49 | 50 | 99.2% | 47 to 50 |  |
| timing: (c) by 100 | 50 | 50 | 100.0% | 50 to 50 |  |
| timing: (c) by 200 | 50 | 50 | 100.0% | 50 to 50 |  |
| order: (c) by 10 | 48 | 50 | 94.7% | 43 to 50 |  |
| order: (c) by 20 | 50 | 50 | 99.7% | 48 to 50 |  |
| order: (c) by 50 | 50 | 50 | 100.0% | 50 to 50 |  |
| order: (c) by 100 | 50 | 50 | 100.0% | 50 to 50 |  |
| order: (c) by 200 | 50 | 50 | 100.0% | 50 to 50 |  |

## suspect

| What | Observed | Units | Expected | 99% range | Gap | Design 4.5 alone | With outages |
|---|---|---|---|---|---|---|---|
| random-1: (a) at 10 | 0 | 150 | 0.0% | 0 to 1 |  | 0.0% | 0.0% |
| random-1: (a) at 20 | 0 | 150 | 0.1% | 0 to 1 |  | 0.1% | 0.1% |
| random-1: (a) at 50 | 3 | 150 | 1.1% | 0 to 6 |  | 1.2% | 1.1% |
| random-1: (a) at 100 | 14 | 150 | 6.9% | 3 to 19 |  | 7.6% | 6.9% |
| random-1: (a) at 200 | 55 | 150 | 30.4% | 32 to 60 |  | 31.8% | 30.7% |
| random-5: (a) at 10 | 0 | 150 | 0.6% | 0 to 4 |  | 0.6% | 0.6% |
| random-5: (a) at 20 | 7 | 150 | 4.9% | 2 to 15 |  | 5.7% | 4.9% |
| random-5: (a) at 50 | 54 | 150 | 40.6% | 46 to 76 |  | 43.2% | 40.6% |
| random-5: (a) at 100 | 128 | 150 | 85.4% | 116 to 139 |  | 87.3% | 85.4% |
| random-5: (a) at 200 | 150 | 150 | 99.7% | 147 to 150 |  | 99.7% | 99.7% |
| random-20: (a) at 10 | 22 | 150 | 17.5% | 15 to 39 |  | 17.7% | 17.7% |
| random-20: (a) at 20 | 103 | 150 | 66.7% | 85 to 115 |  | 70.9% | 66.9% |
| random-20: (a) at 50 | 150 | 150 | 98.9% | 144 to 150 |  | 99.8% | 99.7% |
| random-20: (a) at 100 | 147 | 150 | 99.2% | 145 to 150 |  | 100.0% | 100.0% |
| random-20: (a) at 200 | 149 | 150 | 99.2% | 145 to 150 |  | 100.0% | 100.0% |
| timing: (a) at 10 | 0 | 50 | 3.5% | 0 to 6 |  | 3.5% | 3.5% |
| timing: (a) at 20 | 6 | 50 | 23.2% | 5 to 20 |  | 26.0% | 23.2% |
| timing: (a) at 50 | 42 | 50 | 84.9% | 35 to 48 |  | 86.9% | 85.0% |
| timing: (a) at 100 | 48 | 50 | 99.6% | 48 to 50 |  | 99.8% | 99.7% |
| timing: (a) at 200 | 50 | 50 | 99.9% | 49 to 50 |  | 100.0% | 100.0% |
| order: (a) at 10 | 19 | 50 | 41.3% | 12 to 30 |  | 42.8% | 42.8% |
| order: (a) at 20 | 46 | 50 | 92.5% | 41 to 50 |  | 95.2% | 93.6% |
| order: (a) at 50 | 46 | 50 | 96.3% | 44 to 50 |  | 100.0% | 100.0% |
| order: (a) at 100 | 48 | 50 | 96.3% | 44 to 50 |  | 100.0% | 100.0% |
| order: (a) at 200 | 48 | 50 | 96.3% | 44 to 50 |  | 100.0% | 100.0% |

## rerun

| What | Observed | Units | Expected | 99% range | Gap |
|---|---|---|---|---|---|
| random-5: decided by run 10 | 51 | 150 | 40.1% | 45 to 76 |  |
| random-5: decided by run 20 | 87 | 150 | 64.2% | 81 to 111 |  |
| random-5: decided by run 50 | 141 | 150 | 92.3% | 129 to 146 |  |
| random-5: decided by run 100 | 149 | 150 | 99.4% | 146 to 150 |  |
| random-20: decided by run 10 | 135 | 150 | 89.3% | 123 to 143 |  |
| random-20: decided by run 20 | 148 | 150 | 98.8% | 144 to 150 |  |
| random-20: decided by run 50 | 150 | 150 | 100.0% | 150 to 150 |  |
| random-20: decided by run 100 | 150 | 150 | 100.0% | 150 to 150 |  |

## Runs until `rerun` decided, against a fixed budget of 149

| Category | Tests | Median | Mean | Most | Expected median | Expected mean | States |
|---|---|---|---|---|---|---|---|
| random-5 | 150 | 16 | 20.9 | 127 | 14 | 20.0 | 150 flaky |
| random-20 | 150 | 4 | 5.1 | 25 | 4 | 5.2 | 150 flaky |

Calls: 149 runs, stopped decided; 149 runs, stopped decided; 149 runs, stopped decided; 149 runs, stopped decided; 149 runs, stopped decided
