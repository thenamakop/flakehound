# Playwright fixtures

Every report here was written by the real runner. Nothing was edited by hand.

- Date: 2026-12-22
- Image: `node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202`
- Versions: @playwright/test 1.66.1, Node v24.24.0. No browser is installed or started: no test asks for a page.
- Each command ran inside the image, in a small test project made for these fixtures.

| Report | What it shows | Command | Exit code |
| --- | --- | --- | --- |
| `main.xml` | two projects, retries=1, includeRetries off | `OUT=/out/main.xml npx playwright test` | 1 |
| `main-retries.xml` | the same run with includeRetries | `OUT=/out/main-retries.xml INCLUDE_RETRIES=1 npx playwright test` | 1 |
| `passed.xml` | only passing tests | `OUT=/out/passed.xml DIR=./passing npx playwright test` | 0 |
| `hooks.xml` | failing beforeAll and afterAll hooks | `OUT=/out/hooks.xml INCLUDE_RETRIES=1 DIR=./hooks npx playwright test` | 1 |
| `load-error.xml` | a test file that cannot be loaded | `OUT=/out/load-error.xml DIR=./load npx playwright test` | 1 |
| `global-setup.xml` | global setup fails | `OUT=/out/global-setup.xml BROKEN_SETUP=1 npx playwright test` | 1 |
| (none) | no tests found | `OUT=/tmp/none.xml npx playwright test nothing-like-this` | 1 |
| (none) | unknown command line option | `OUT=/tmp/none.xml npx playwright test --no-such-option` | 1 |
