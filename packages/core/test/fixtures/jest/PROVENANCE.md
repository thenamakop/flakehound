# Jest (jest-junit) fixtures

Every report here was written by the real runner. Nothing was edited by hand.

- Date: 2026-12-22
- Image: `node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202`
- Versions: jest 30.5.2, jest-junit 17.0.0, Node v24.24.0
- Each command ran inside the image, in a small test project made for these fixtures.

| Report | What it shows | Command | Exit code |
| --- | --- | --- | --- |
| `main.xml` | pass, fail, unexpected error, skip, parametrized names, default options | `JEST_JUNIT_OUTPUT_FILE=/out/main.xml npx jest main/` | 1 |
| `main-file.xml` | the same run with addFileAttribute | `JEST_JUNIT_OUTPUT_FILE=/out/main-file.xml JEST_JUNIT_ADD_FILE_ATTRIBUTE=true npx jest main/` | 1 |
| `passed.xml` | only passing tests | `JEST_JUNIT_OUTPUT_FILE=/out/passed.xml npx jest pass/` | 0 |
| `retry.xml` | fails once, passes on jest.retryTimes | `JEST_JUNIT_OUTPUT_FILE=/out/retry.xml npx jest retry/` | 0 |
| `same-name.xml` | two files with the same test name | `JEST_JUNIT_OUTPUT_FILE=/out/same-name.xml npx jest two/` | 0 |
| `same-name-file.xml` | two files with the same test name, addFileAttribute | `JEST_JUNIT_OUTPUT_FILE=/out/same-name-file.xml JEST_JUNIT_ADD_FILE_ATTRIBUTE=true npx jest two/` | 0 |
| `hooks.xml` | failing beforeAll and afterAll hooks | `JEST_JUNIT_OUTPUT_FILE=/out/hooks.xml JEST_JUNIT_REPORT_TEST_SUITE_ERRORS=true npx jest hooks/` | 1 |
| `load-error.xml` | a test file that cannot be loaded, reportTestSuiteErrors | `JEST_JUNIT_OUTPUT_FILE=/out/load-error.xml JEST_JUNIT_REPORT_TEST_SUITE_ERRORS=true npx jest load/ pass/` | 1 |
| `load-error-silent.xml` | the same without reportTestSuiteErrors | `JEST_JUNIT_OUTPUT_FILE=/out/load-error-silent.xml npx jest load/ pass/` | 1 |
| `coverage.xml` | all tests pass, coverage threshold not met | `JEST_JUNIT_OUTPUT_FILE=/out/coverage.xml npx jest --coverage --collectCoverageFrom=cov/lib.js --coverageThreshold='{"global":{"branches":100}}' cov/` | 1 |
| (none) | configuration file missing | `npx jest --config nope.config.js` | 1 |
| (none) | no test files found | `npx jest nothing/` | 1 |
