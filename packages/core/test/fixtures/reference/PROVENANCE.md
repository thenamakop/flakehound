# Reference values for the statistics

`reference.json` holds 20 cases that `src/analyze/reference.test.ts` compares with the TypeScript code to within 1e-9. The values were computed by a separate Python program, not by the code under test.

Computed on 2026-12-23 with Python 3.13.12 and SciPy 1.15.2.

| Field | How it was computed |
| --- | --- |
| `z` | `scipy.stats.norm.ppf(1 - (1 - c) / 2)` |
| `low`, `high` | `scipy.stats.binomtest(k, n).proportion_ci(c, method="wilson")` |
| `upperLimit` | n passes: `binomtest(0, n, alternative="less").proportion_ci(c, method="exact").high` |
| `lowerLimit` | n failures: `binomtest(n, n, alternative="greater").proportion_ci(c, method="exact").low` |
| `runsNeeded` | the smallest n with `(1 - p)^n <= 1 - c`, in exact fractions |
| `rerunBudget` | design 5.5: the runs needed for the low end of the Wilson range, at most those for p = 0.02 |
| `sequence` | passes, failures, failure streaks and flip rate counted from the letters |

The first cases are the rows of the tables in design 5.2 to 5.5. `flipRate` is recorded but not compared, because the engine counts failure streaks instead (design 4.5).
