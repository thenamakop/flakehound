export const HELP = `flakeverdict: find flaky tests in JUnit reports

Usage: flakeverdict <command> [options]

Commands:
  analyze <files or patterns...>   Classify the tests in report files, a history file or both
  rerun --cmd <command> --junit <file>
                                   Run the tests again until each one is decided
  gate <reports...> -- <command>   Run the tests, and let only quarantined failures pass
  quarantine add <id> <reports...> Record a known flaky test (also: remove <id>, list, export)
  doctor [reports...]              Say why there is no answer yet, or why a name or setting fails
  report [files...] --html <file>  Write the result as one HTML page

analyze:
  --history <file>      Read this history file, and add these reports to it
  --sha <commit>        The commit that was tested (default: git HEAD)
  --dialect <runner>    generic, vitest, jest, pytest, nextest, gotestsum, surefire, playwright
  --max-tests <n>       Reject a report with more tests (default: 1000000)
  --out <file>          Write the result to a file

rerun:
  --cmd <command>       The test command. {runDir} and {runIndex} are replaced, and
                        are also in FLAKEVERDICT_RUN_DIR and FLAKEVERDICT_RUN_INDEX
  --junit <pattern>     The report it writes, with the same placeholders. Can repeat
  --test <id>           A test by its short id. Can repeat (default: the suspects
                        in the history, or else every test)
  --max-runs <n>        Stop after this many runs (default: the largest budget)
  --max-time <time>     Stop the whole call, such as 90s, 5m or 1h (default: 30m)
  --timeout <time>      Stop one run (default: none)
  --confidence <share>  Above 0 and below 1 (default: 0.95)
  --assumed-rate <share>  The failure rate that the budget looks for (default: 0.02)
  --shell <shell>       The shell for the command (default: cmd on Windows, else /bin/sh)
  --history <file>      The local history (default: .flakeverdict/rerun-history.jsonl)
  --sha <commit>        The commit that is tested (default: git HEAD)
  --dialect <runner>    As for analyze
  --out <file>          Write the result to a file

gate:
  -- <command>          Run this command and judge its reports. Quote the whole command
                        if it needs a shell, and in PowerShell write '--'
  --runner-exit <code>  Instead of a command: the exit code of tests that have already run
  --started-at <time>   When those tests began, such as 2026-01-31T12:00:00Z. Without it,
                        quarantine is advice only
  --base <commit>       Read quarantine and config from this commit (a full commit id).
                        On GitHub the event names it. Without one, nothing is quarantined
  --fail-on-new-flaky   Fail when this run shows a flaky test that is not quarantined
  --history <file>      Read it, to say whether a failure is new
  --dialect, --max-tests, --out  As for analyze
  Name each report file, as a/junit.xml b/junit.xml. A named file that is missing keeps
  quarantine out. A pattern, such as packages/*/junit.xml, can't show that one is missing.
  gate exits with the codes below. 0: the build may pass. 1: it must stay or become red.
  If flakeverdict itself fails, gate exits with the exit code of the test command.

quarantine:
  add <id> <reports...>  <id> is the short id that a report shows, and the reports hold the test
    --reason <text>      Why
    --owner <name>       Who looks after it
    --expires <date>     The first day on which the entry no longer counts, as YYYY-MM-DD
  remove <id>
  list
  export                 Write the active entries as a list that a runner leaves out
    --format <runner>    nextest or pytest
    --out <file>         For pytest a module name such as quarantine_deselect.py
    --base <commit>      Read the list from this commit, as gate does. Use it on pull requests
    Run pytest from the folder that holds the file: python -m pytest -p quarantine_deselect
    Run nextest with: cargo nextest run -E "$(cat <file>)"
  gate reads .flakeverdict/quarantine.json from the base commit, so an entry counts once merged.

doctor:
  --history <file>      Look at this history. Can repeat
  --dialect, --max-tests, --out  As for analyze
  doctor changes nothing. It exits with 3 if a report, the config or a history is damaged.

report:
  --html <file>         The page to write. It needs no network to open
  --history <file>      Read this history file. It is not changed
  --no-messages         Leave out failure messages, for a page that others can read
  --sha, --dialect, --max-tests  As for analyze

Every command:
  --format <format>     table (default), json or md
  --no-color            No colors in the table
  --quiet               No notes about progress
  --help                This text
  --version             The version

Exit codes:
  0  success
  1  a policy failed (gate: the build must be red)
  2  wrong use of the command line
  3  an input file is missing, damaged or over a limit
  4  rerun stopped with at least one test undecided
  5  flakeverdict itself failed
  130  stopped with Ctrl+C
`;
