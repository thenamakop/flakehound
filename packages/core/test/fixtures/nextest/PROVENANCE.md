# cargo-nextest fixtures

Every report here was written by the real runner. Nothing was edited by hand.

- Date: 2026-12-22
- Image: `rust@sha256:bdf548b9314415469f081d13981d641e7720fb716ca288af2006993cdf8fd819`
- Versions: cargo-nextest 0.9.154, rustc 1.100.1 (20ddd0171 2026-11-25), profile ci: retries = 2, report-skipped = ignored
- Each command ran inside the image, in a small test project made for these fixtures.

| Report | What it shows | Command | Exit code |
| --- | --- | --- | --- |
| `main.xml` | pass, fail, panic, ignored, flaky pass, flaky fail, a setup script | `cargo nextest run --profile ci --lib; c=$?; save main.xml ci; exit $c` | 100 |
| `passed.xml` | only passing tests | `cargo nextest run --profile ci --lib -E 'test(adds_items)'; c=$?; save passed.xml ci; exit $c` | 0 |
| `exec-error.xml` | a test that cannot be started | `NEXTEST_DOUBLE_SPAWN=0 cargo nextest run --profile ci --test exec -j 1; c=$?; save exec-error.xml ci; exit $c` | 100 |
| `setup-failure.xml` | a setup script fails | `cargo nextest run --profile badsetup --lib; c=$?; save setup-failure.xml badsetup; exit $c` | 105 |
| (none) | no tests to run | `cargo nextest run --profile ci --lib -E 'test(nothing_like_this)'` | 4 |
| (none) | unknown command line option | `cargo nextest run --profile ci --no-such-option` | 2 |
| (none) | the code does not build | `cp src/lib.rs /tmp/lib.bak; echo 'fn broken( {' >> src/lib.rs; cargo nextest run --profile ci --lib; c=$?; cp /tmp/lib.bak src/lib.rs; exit $c` | 101 |
