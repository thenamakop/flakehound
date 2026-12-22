# Go (gotestsum) fixtures

Every report here was written by the real runner. Nothing was edited by hand.

- Date: 2026-12-22
- Image: `golang@sha256:3e9fdd830830e9c6005d172aefd8a14aa1fd193c9975c6cb244b7810173f6d1a`
- Versions: gotestsum v1.13.0, go1.27.5 linux/amd64
- Each command ran inside the image, in a small test project made for these fixtures.

| Report | What it shows | Command | Exit code |
| --- | --- | --- | --- |
| `main.xml` | pass, fail, skip, subtests with awkward names, one test name in two packages | `gotestsum --junitfile /out/main.xml -- -count=1 ./cart/ ./other/` | 1 |
| `passed.xml` | only passing tests | `gotestsum --junitfile /out/passed.xml -- -count=1 ./pass/` | 0 |
| `panic.xml` | a test that panics | `gotestsum --junitfile /out/panic.xml -- -count=1 ./panics/` | 1 |
| `testmain.xml` | TestMain fails after all tests pass | `gotestsum --junitfile /out/testmain.xml -- -count=1 ./teardown/` | 1 |
| `rerun.xml` | --rerun-fails: a test and two subtests fail once, then pass | `rm -f /tmp/count-*; gotestsum --junitfile /out/rerun.xml --rerun-fails=2 --packages=./flaky/ -- -count=1` | 0 |
| `count.xml` | go test -count=10 with two failures | `gotestsum --junitfile /out/count.xml -- -count=10 ./repeat/` | 1 |
| `build-error.xml` | a package that does not build, next to one that passes | `gotestsum --junitfile /out/build-error.xml -- -count=1 ./build/ ./pass/` | 1 |
| `coverage.xml` | coverage is measured and no threshold exists | `gotestsum --junitfile /out/coverage.xml -- -count=1 -cover ./pass/` | 0 |
| (none) | no such package | `gotestsum -- ./nothing/` | 1 |
