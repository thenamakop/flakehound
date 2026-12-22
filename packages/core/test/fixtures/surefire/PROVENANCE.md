# Maven Surefire fixtures

Every report here was written by the real runner. Nothing was edited by hand.

- Date: 2026-12-22
- Image: `maven@sha256:99e61abcff91a9b1333463bd8451fb18495d6eba9250ac66a338b518f8278320`
- Versions: Surefire 3.7.0, JUnit Jupiter 6.1.3, Apache Maven 3.9.16, openjdk version 21.0.12.1 2026-08-18 LTS
- Each command ran inside the image, in a small test project made for these fixtures.

| Report | What it shows | Command | Exit code |
| --- | --- | --- | --- |
| `main-TEST-*.xml` | pass, fail, error, disabled, parametrized names, a failing BeforeAll | `mvn -B -ntp -Dfile.encoding=UTF-8 test; c=$?; save main; exit $c` | 1 |
| `rerun-TEST-*.xml` | the same with rerunFailingTestsCount=2 | `mvn -B -ntp -Dfile.encoding=UTF-8 test -Dsurefire.rerunFailingTestsCount=2; c=$?; save rerun; exit $c` | 1 |
| `passed-TEST-*.xml` | only passing tests | `mvn -B -ntp -Dfile.encoding=UTF-8 test -Dtest=PassTest; c=$?; save passed; exit $c` | 0 |
| `flake-count-TEST-*.xml` | a flaky test with failOnFlakeCount=1 | `mvn -B -ntp -Dfile.encoding=UTF-8 test -Dtest=FlakeOnlyTest -Dsurefire.rerunFailingTestsCount=2 -Dsurefire.failOnFlakeCount=1; c=$?; save flake-count; exit $c` | 1 |
| `flake-pass-TEST-*.xml` | a flaky test that passes on rerun | `mvn -B -ntp -Dfile.encoding=UTF-8 test -Dtest=FlakeOnlyTest -Dsurefire.rerunFailingTestsCount=2; c=$?; save flake-pass; exit $c` | 0 |
| (none) | no tests match | `mvn -B -ntp -Dfile.encoding=UTF-8 test -Dtest=Nothing` | 1 |
| (none) | a test file does not compile | `echo 'class Broken {' > src/test/java/example/Broken.java; mvn -B -ntp -Dfile.encoding=UTF-8 test; c=$?; rm src/test/java/example/Broken.java; exit $c` | 1 |
