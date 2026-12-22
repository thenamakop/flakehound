# Vitest fixtures

Every report here was written by the real runner. Nothing was edited by hand.

- Date: 2026-12-22
- Image: `node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202`
- Versions: vitest 5.1.2, Node v24.24.0
- Each command ran inside the image, in a small test project made for these fixtures.

| Report | What it shows | Command | Exit code |
| --- | --- | --- | --- |
| `main.xml` | pass, fail, unexpected error, skip, two soft assertions, parametrized names | `npx vitest run --reporter=junit --outputFile=/out/main.xml tests/` | 1 |
| `passed.xml` | only passing tests | `npx vitest run --reporter=junit --outputFile=/out/passed.xml pass/` | 0 |
| `retry.xml` | fails once, passes on retry | `npx vitest run --reporter=junit --outputFile=/out/retry.xml --retry=1 retry/` | 0 |
| `hooks.xml` | failing beforeAll and afterAll hooks | `npx vitest run --reporter=junit --outputFile=/out/hooks.xml hooks/` | 1 |
| `load-error.xml` | a test file that cannot be loaded | `npx vitest run --reporter=junit --outputFile=/out/load-error.xml load/` | 1 |
| `unhandled.xml` | an unhandled rejection, all tests pass | `npx vitest run --reporter=junit --outputFile=/out/unhandled.xml unhandled/` | 1 |
| `projects-default.xml` | one file in two projects, default names | `npx vitest run --reporter=junit --outputFile=/out/projects-default.xml --config two-projects.config.js` | 0 |
| `projects-named.xml` | one file in two projects, suiteNameTemplate with displayName | `npx vitest run --config two-projects-named.config.js --outputFile=/out/projects-named.xml` | 0 |
| `coverage.xml` | all tests pass, coverage threshold not met | `npx vitest run --reporter=junit --outputFile=/out/coverage.xml --coverage --coverage.include=cov/lib.js --coverage.thresholds.100 cov/` | 1 |
| (none) | configuration file missing | `npx vitest run --config nope.config.js` | 1 |
| (none) | no test files found | `npx vitest run nothing/` | 1 |
