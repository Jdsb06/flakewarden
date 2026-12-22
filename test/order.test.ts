import { executionOrder, ddmin } from '../src/diagnose/order.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const reportLogFixture = [
  '{"$report_type": "SessionStart", "pytest_version": "8.0.0"}',
  '{"$report_type": "TestReport", "nodeid": "tests/test_a.py::test_one", "when": "setup", "outcome": "passed", "duration": 0.001}',
  '{"$report_type": "TestReport", "nodeid": "tests/test_a.py::test_one", "when": "call", "outcome": "passed", "duration": 0.005}',
  '{"$report_type": "TestReport", "nodeid": "tests/test_a.py::test_one", "when": "teardown", "outcome": "passed", "duration": 0.001}',
  '{"$report_type": "TestReport", "nodeid": "tests/test_b.py::test_two", "when": "setup", "outcome": "passed", "duration": 0.001}',
  '{"$report_type": "TestReport", "nodeid": "tests/test_b.py::test_two", "when": "call", "outcome": "failed", "duration": 0.01, "longrepr": "Assertion failed"}',
  '{"$report_type": "TestReport", "nodeid": "tests/test_b.py::test_two", "when": "teardown", "outcome": "passed", "duration": 0.001}',
  '{"$report_type": "TestReport", "nodeid": "tests/test_c.py::test_err", "when": "setup", "outcome": "failed", "duration": 0.002, "longrepr": "Fixture error"}',
  '{"$report_type": "TestReport", "nodeid": "tests/test_c.py::test_err", "when": "call", "outcome": "passed", "duration": 0.001}',
  '{"$report_type": "TestReport", "nodeid": "tests/test_d.py::test_three", "when": "call", "outcome": "passed", "duration": 0.003}',
  '{"$report_type": "SessionFinish", "exitstatus": 1}',
].join('\n');

test('executionOrder extracts node ids in first-seen order for call and setup failures', () => {
  const order = executionOrder(reportLogFixture);
  assert.deepEqual(order, [
    'tests/test_a.py::test_one',
    'tests/test_b.py::test_two',
    'tests/test_c.py::test_err',
    'tests/test_d.py::test_three',
  ]);
});

test('executionOrder ignores non-TestReport lines and teardown-only entries', () => {
  const log = [
    '{"$report_type": "SessionStart"}',
    '{"$report_type": "CollectReport", "nodeid": "test_a.py", "outcome": "passed"}',
    '{"$report_type": "TestReport", "nodeid": "test_x.py::test_x", "when": "teardown", "outcome": "passed"}',
    '{"$report_type": "TestReport", "nodeid": "test_y.py::test_y", "when": "call", "outcome": "passed"}',
  ].join('\n');
  const order = executionOrder(log);
  assert.deepEqual(order, ['test_y.py::test_y']);
});

test('executionOrder preserves order with duplicates, first-seen wins', () => {
  const log = [
    '{"$report_type": "TestReport", "nodeid": "a", "when": "call", "outcome": "passed"}',
    '{"$report_type": "TestReport", "nodeid": "b", "when": "call", "outcome": "passed"}',
    '{"$report_type": "TestReport", "nodeid": "a", "when": "call", "outcome": "passed"}',
  ].join('\n');
  assert.deepEqual(executionOrder(log), ['a', 'b']);
});

test('ddmin returns minimal failing subset with b and d', async () => {
  const candidates = ['a', 'b', 'c', 'd', 'e'];
  // Fails iff subset contains both 'b' and 'd'
  const fails = (subset: string[]): boolean => subset.includes('b') && subset.includes('d');

  const result = await ddmin(candidates, async (subset) => fails(subset), 60);
  assert.deepEqual(result, ['b', 'd']);
});

test('ddmin returns single culprit', async () => {
  const candidates = ['x', 'y', 'z'];
  const fails = (subset: string[]): boolean => subset.includes('y');

  const result = await ddmin(candidates, async (subset) => fails(subset), 60);
  assert.deepEqual(result, ['y']);
});

test('ddmin respects maxTests budget', async () => {
  const candidates = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  let calls = 0;
  const fails = (subset: string[]): boolean => {
    calls++;
    return subset.includes('a') && subset.includes('h');
  };

  // With budget of 5, should stop early
  const result = await ddmin(candidates, async (subset) => fails(subset), 5);
  assert.ok(calls <= 5);
  // Should return some subset that fails (may not be minimal)
  assert.ok(result.includes('a'));
  assert.ok(result.includes('h'));
});

test('ddmin never calls predicate with empty set', async () => {
  const candidates = ['x'];
  let emptyCalled = false;
  const fails = (subset: string[]): boolean => {
    if (subset.length === 0) emptyCalled = true;
    return subset.includes('x');
  };

  const result = await ddmin(candidates, async (subset) => fails(subset), 60);
  assert.ok(!emptyCalled);
  assert.deepEqual(result, ['x']);
});

test('ddmin returns empty array when precondition fails', async () => {
  const candidates = ['a', 'b', 'c'];
  const fails = (): boolean => false; // never fails

  const result = await ddmin(candidates, async () => fails(), 60);
  assert.deepEqual(result, []);
});

test('executionOrder handles empty log', () => {
  assert.deepEqual(executionOrder(''), []);
});

test('executionOrder handles log with only non-matching lines', () => {
  const log = [
    '{"$report_type": "SessionStart"}',
    '{"$report_type": "CollectReport"}',
  ].join('\n');
  assert.deepEqual(executionOrder(log), []);
});

test('executionOrder handles malformed JSON gracefully', () => {
  const log = [
    'not valid json',
    '{"$report_type": "TestReport", "nodeid": "valid", "when": "call", "outcome": "passed"}',
    '{bad json',
  ].join('\n');
  assert.deepEqual(executionOrder(log), ['valid']);
});
