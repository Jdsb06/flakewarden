# Review feedback on task 01 (from the reviewer)

stats.ts is good. junit.ts must be replaced:

1. JUnit `classname` cannot be mapped back to a real pytest node id reliably
   (`tests.unit.test_foo` is a module, not a class; your mapper turns it into
   `tests/unit.py::test_foo::name`). We need exact node ids, because the Scout
   reruns individual tests by node id. Delete `src/scout/junit.ts` and
   `test/junit.test.ts`.
2. Instead, write `src/scout/reportlog.ts` that parses the JSON-lines file
   written by the official pytest plugin pytest-reportlog (`pytest
   --report-log=FILE`). Each line is a JSON object with a `$report_type` key.
   Only `"TestReport"` lines matter; they carry `nodeid`, `when` ("setup" |
   "call" | "teardown"), `outcome` ("passed" | "failed" | "skipped"),
   `duration` (seconds), `longrepr` (string, object or null) and, for xfail
   tests, a `wasxfail` key.
   Export `parseReportLog(jsonl: string): TestOutcome[]` with
   `TestOutcome = { nodeId: string; outcome: "passed" | "failed" | "error" |
   "skipped"; durationSec: number; message?: string }` and one entry per
   nodeid, in first-seen order:
   - setup or teardown failed -> "error"; call failed -> "failed";
   - any phase skipped (and nothing failed) -> "skipped";
   - a report with `wasxfail` counts as "skipped" (expected failure is not a
     flake signal);
   - otherwise "passed".
   - durationSec = sum of the phases' durations.
   - message: first 500 chars of the failing phase's `longrepr` (if it is an
     object, use its `reprcrash.message` when present, else JSON.stringify).
   - Ignore blank lines; throw a clear Error naming the line number on invalid
     JSON.
3. Tests in `test/reportlog.test.ts` using realistic fixture lines (include
   SessionStart/SessionFinish/CollectReport lines that must be ignored, a
   setup error, a call failure, a skip, an xfail, and a passing test).
4. Run the full test suite and make it pass. Keep code readable: no dead
   branches or leftover comments.
