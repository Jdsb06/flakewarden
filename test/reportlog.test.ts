import { parseReportLog } from "../src/scout/reportlog.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

const fixtureLog = [
  '{"$report_type": "SessionStart", "pytest_version": "8.0.0"}',
  '{"$report_type": "CollectReport", "nodeid": "tests/test_foo.py", "outcome": "passed"}',
  '',
  '{"$report_type": "TestReport", "nodeid": "test_app.py::test_pass", "when": "setup", "outcome": "passed", "duration": 0.001}',
  '{"$report_type": "TestReport", "nodeid": "test_app.py::test_pass", "when": "call", "outcome": "passed", "duration": 0.005}',
  '{"$report_type": "TestReport", "nodeid": "test_app.py::test_pass", "when": "teardown", "outcome": "passed", "duration": 0.001}',
  '{"$report_type": "TestReport", "nodeid": "test_app.py::test_fail", "when": "setup", "outcome": "passed", "duration": 0.001}',
  '{"$report_type": "TestReport", "nodeid": "test_app.py::test_fail", "when": "call", "outcome": "failed", "duration": 0.01, "longrepr": {"reprcrash": {"message": "assert 1 == 2"}}}',
  '{"$report_type": "TestReport", "nodeid": "test_app.py::test_fail", "when": "teardown", "outcome": "passed", "duration": 0.001}',
  '{"$report_type": "TestReport", "nodeid": "test_app.py::test_err", "when": "setup", "outcome": "failed", "duration": 0.002, "longrepr": "Fixture error: Database connection failed"}',
  '{"$report_type": "TestReport", "nodeid": "test_app.py::test_skip", "when": "setup", "outcome": "skipped", "duration": 0.001}',
  '{"$report_type": "TestReport", "nodeid": "test_app.py::test_xfail", "when": "call", "outcome": "skipped", "duration": 0.003, "wasxfail": "known bug"}',
  '{"$report_type": "SessionFinish", "exitstatus": 0}'
].join("\n");

test("parseReportLog handles pass, fail, setup error, skip, xfail and ignores non-TestReport", () => {
  const outcomes = parseReportLog(fixtureLog);
  assert.equal(outcomes.length, 5);

  // 1. Pass
  assert.equal(outcomes[0].nodeId, "test_app.py::test_pass");
  assert.equal(outcomes[0].outcome, "passed");
  assert.equal(outcomes[0].durationSec, 0.007);
  assert.equal(outcomes[0].message, undefined);

  // 2. Call failure
  assert.equal(outcomes[1].nodeId, "test_app.py::test_fail");
  assert.equal(outcomes[1].outcome, "failed");
  assert.equal(outcomes[1].durationSec, 0.012);
  assert.equal(outcomes[1].message, "assert 1 == 2");

  // 3. Setup error
  assert.equal(outcomes[2].nodeId, "test_app.py::test_err");
  assert.equal(outcomes[2].outcome, "error");
  assert.equal(outcomes[2].durationSec, 0.002);
  assert.equal(outcomes[2].message, "Fixture error: Database connection failed");

  // 4. Skip
  assert.equal(outcomes[3].nodeId, "test_app.py::test_skip");
  assert.equal(outcomes[3].outcome, "skipped");
  assert.equal(outcomes[3].durationSec, 0.001);

  // 5. Xfail
  assert.equal(outcomes[4].nodeId, "test_app.py::test_xfail");
  assert.equal(outcomes[4].outcome, "skipped");
  assert.equal(outcomes[4].durationSec, 0.003);
});

test("parseReportLog throws clear Error with line number on invalid JSON", () => {
  const badLog = [
    '{"$report_type": "SessionStart"}',
    '{"invalid json line'
  ].join("\n");

  assert.throws(
    () => parseReportLog(badLog),
    (err: Error) => err.message.includes("line 2")
  );
});

test("longrepr object without reprcrash fallback to stringify and 500 char cap", () => {
  const longObj = { reprtraceback: { reprentries: Array(100).fill("long error traceback text line") } };
  const json = JSON.stringify({
    $report_type: "TestReport",
    nodeid: "test_app.py::test_long",
    when: "call",
    outcome: "failed",
    duration: 0.1,
    longrepr: longObj
  });

  const [outcome] = parseReportLog(json);
  assert.equal(outcome.outcome, "failed");
  assert(outcome.message!.length <= 500);
});
