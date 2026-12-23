export const HELP = `flakehound: find flaky tests in JUnit reports

Usage: flakehound <command> [options]

Commands:
  analyze <files or patterns...>   Classify the tests in report files, a history file or both
  rerun --cmd <command> --junit <file>
                                   Run the tests again until each one is decided
  report                           The HTML report (available in a later version)

analyze:
  --history <file>      Read this history file, and add these reports to it
  --sha <commit>        The commit that was tested (default: git HEAD)
  --dialect <runner>    generic, vitest, jest, pytest, nextest, gotestsum, surefire, playwright
  --max-tests <n>       Reject a report with more tests (default: 1000000)
  --out <file>          Write the result to a file

rerun:
  --cmd <command>       The test command. {runDir} and {runIndex} are replaced, and
                        are also in FLAKEHOUND_RUN_DIR and FLAKEHOUND_RUN_INDEX
  --junit <pattern>     The report it writes, with the same placeholders. Can repeat
  --test <id>           A test by its short id. Can repeat (default: the suspects
                        in the history, or else every test)
  --max-runs <n>        Stop after this many runs (default: the largest budget)
  --max-time <time>     Stop the whole call, such as 90s, 5m or 1h (default: 30m)
  --timeout <time>      Stop one run (default: none)
  --confidence <share>  Above 0 and below 1 (default: 0.95)
  --assumed-rate <share>  The failure rate that the budget looks for (default: 0.02)
  --shell <shell>       The shell for the command (default: cmd on Windows, else /bin/sh)
  --history <file>      The local history (default: .flakehound/rerun-history.jsonl)
  --sha <commit>        The commit that is tested (default: git HEAD)
  --dialect <runner>    As for analyze
  --out <file>          Write the result to a file

report:
  --html <file>         Not available yet: exits with 2

Every command:
  --format <format>     table (default), json or md
  --no-color            No colors in the table
  --quiet               No notes about progress
  --help                This text
  --version             The version

Exit codes:
  0  success
  1  a policy failed (gate)
  2  wrong use of the command line
  3  an input file is missing, damaged or over a limit
  4  rerun stopped with at least one test undecided
  5  flakehound itself failed
  130  stopped with Ctrl+C
`;
