# Runs until first called

Median, over all tests of a category and all seeds, of the run in which a test was first called. A run is one record of the history. A test never called counts as later than every run, and where the median falls on such a test it reads "not by 200". `suspect` counts only tests that were shown as `suspect` at some run: one that went straight to `flaky` is not among them.

| Shape | Category | Tests | Median to `flaky` | Not `flaky` by 200 | Median to `suspect` | Not `suspect` by 200 |
|---|---|---|---|---|---|---|
| a | random-1 | 150 | not by 200 | 150 | not by 200 | 95 |
| a | random-5 | 150 | not by 200 | 150 | 63.5 | 0 |
| a | random-20 | 150 | not by 200 | 150 | 17 | 0 |
| a | order | 50 | not by 200 | 50 | 11.5 | 0 |
| a | timing | 50 | not by 200 | 50 | 35.5 | 0 |
| b | random-1 | 150 | 152.5 | 62 | not by 200 | 135 |
| b | random-5 | 150 | 50 | 2 | not by 200 | 96 |
| b | random-20 | 150 | 10 | 0 | not by 200 | 118 |
| b | order | 50 | 10 | 0 | not by 200 | 33 |
| b | timing | 50 | 30 | 0 | not by 200 | 32 |
| c | random-1 | 150 | 67 | 18 | not by 200 | 150 |
| c | random-5 | 150 | 16 | 0 | not by 200 | 150 |
| c | random-20 | 150 | 4 | 0 | not by 200 | 149 |
| c | order | 50 | 3 | 0 | not by 200 | 50 |
| c | timing | 50 | 9 | 0 | not by 200 | 50 |
