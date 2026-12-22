# pytest fixtures

Every report here was written by the real runner. Nothing was edited by hand.

- Date: 2026-12-22
- Image: `python@sha256:f184ac0582d6fbb935f7398493e0e2dc0a378afb0ee0ce9fe9cf42529e419f76`
- Versions: pytest 9.2.0, pytest-rerunfailures 16.7, pytest-cov 7.1.0, Python 3.14.11, junit_family = xunit2
- Each command ran inside the image, in a small test project made for these fixtures.

| Report | What it shows | Command | Exit code |
| --- | --- | --- | --- |
| `main.xml` | pass, fail, setup error, teardown error, skip, xfail, parametrized names, colored message | `pytest -p no:cacheprovider --junitxml=/out/main.xml tests/` | 1 |
| `passed.xml` | only passing tests | `pytest -p no:cacheprovider --junitxml=/out/passed.xml passing/` | 0 |
| `retry.xml` | --reruns 2: one test fails once then passes, one fails every time (pytest-rerunfailures) | `pytest -p no:cacheprovider --junitxml=/out/retry.xml --reruns 2 flaky/` | 1 |
| `collect-error.xml` | a test file that cannot be collected | `pytest -p no:cacheprovider --junitxml=/out/collect-error.xml collect/ passing/` | 2 |
| `internal-error.xml` | pytest itself fails | `pytest -p no:cacheprovider --junitxml=/out/internal-error.xml internal/` | 3 |
| `coverage.xml` | all tests pass, coverage threshold not met | `pytest -p no:cacheprovider --junitxml=/out/coverage.xml --cov=cov --cov-fail-under=100 cov/` | 1 |
| (none) | unknown command line option | `pytest --no-such-option` | 4 |
| `no-tests.xml` | no tests found | `mkdir -p empty && pytest -p no:cacheprovider --junitxml=/out/no-tests.xml empty/` | 5 |
