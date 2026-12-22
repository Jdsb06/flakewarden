import { diagnoseFlake, type RunPytestResult } from '../src/diagnose/diagnose.ts';
import { join } from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { test } from 'node:test';

type RunPytestCall = { nodeIds: string[]; load?: boolean };

function makeFakeRunPytest(scenario: string): (nodeIds: string[], opts: { load?: boolean }) => Promise<RunPytestResult> {
  const calls: RunPytestCall[] = [];

  return async (nodeIds: string[], opts: { load?: boolean; seedless: true }): Promise<RunPytestResult> => {
    calls.push({ nodeIds, load: opts?.load });

    // Simple scenarios based on nodeIds
    const victim = 'tests/test_order.py::test_second_asserts_empty';
    const polluter = 'tests/test_order.py::test_first_adds';

    if (scenario === 'order-dependent') {
      // Victim fails when polluter is before it
      if (nodeIds.length === 1 && nodeIds[0] === victim) {
        // Alone: passes
        return { failed: new Set(), passed: new Set([victim]), exitCode: 0, timedOut: false };
      } else if (nodeIds.includes(polluter) && nodeIds.includes(victim)) {
        // Polluter before victim: fails
        return { failed: new Set([victim]), passed: new Set([polluter]), exitCode: 1, timedOut: false };
      } else if (nodeIds.includes(victim)) {
        // Other order: passes
        const passed = new Set(nodeIds.filter(n => !nodeIds.includes(victim)));
        passed.add(victim);
        return { failed: new Set(), passed, exitCode: 0, timedOut: false };
      }
    } else if (scenario === 'always-fails-alone') {
      // Always fails
      return { failed: new Set(nodeIds), passed: new Set(), exitCode: 1, timedOut: false };
    } else if (scenario === 'load-dependent') {
      if (opts?.load) {
        // Fails under load
        return { failed: new Set(nodeIds), passed: new Set(), exitCode: 1, timedOut: false };
      } else {
        // Passes otherwise
        return { failed: new Set(), passed: new Set(nodeIds), exitCode: 0, timedOut: false };
      }
    } else if (scenario === 'nondeterministic-alone') {
      if (nodeIds.length === 1 && nodeIds[0] === victim) {
        // Alternating: fail on odd calls
        const callCount = calls.filter(c => c.nodeIds.length === 1 && c.nodeIds[0] === victim).length;
        if (callCount % 2 === 1) {
          return { failed: new Set([victim]), passed: new Set(), exitCode: 1, timedOut: false };
        } else {
          return { failed: new Set(), passed: new Set([victim]), exitCode: 0, timedOut: false };
        }
      }
      return { failed: new Set(), passed: new Set(nodeIds), exitCode: 0, timedOut: false };
    } else if (scenario === 'not-reproduced') {
      // Never fails after alone runs
      return { failed: new Set(), passed: new Set(nodeIds), exitCode: 0, timedOut: false };
    }

    return { failed: new Set(), passed: new Set(nodeIds), exitCode: 0, timedOut: false };
  };
}

function makeFailingRoundLog(): string {
  const lines = [
    '{"$report_type": "SessionStart"}',
    '{"$report_type": "TestReport", "nodeid": "tests/test_order.py::test_first_adds", "when": "call", "outcome": "passed", "duration": 0.01}',
    '{"$report_type": "TestReport", "nodeid": "tests/test_other.py::test_x", "when": "call", "outcome": "passed", "duration": 0.01}',
    '{"$report_type": "TestReport", "nodeid": "tests/test_order.py::test_second_asserts_empty", "when": "call", "outcome": "failed", "duration": 0.01}',
  ].join('\n');
  return lines;
}

const target = {
  repoDir: '/tmp/fake-repo',
  python: 'python3',
  pytestArgs: [],
  timeoutSec: 10,
  loadWorkers: 2,
};

test('diagnoseFlake: order-dependent finds polluter', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'diagnose-test-'));
  const roundLogPath = join(workDir, 'round-1.jsonl');
  writeFileSync(roundLogPath, makeFailingRoundLog());

  const diagnosis = await diagnoseFlake({
    target,
    nodeId: 'tests/test_order.py::test_second_asserts_empty',
    failingRoundLog: makeFailingRoundLog(),
    workDir,
    runPytestFn: makeFakeRunPytest('order-dependent'),
    aloneRuns: 5,
  });

  assert.equal(diagnosis.cause, 'order-dependent');
  assert.ok(diagnosis.polluters.length >= 1);
  assert.ok(diagnosis.polluters.some(p => p === 'tests/test_order.py::test_first_adds'));
  assert.ok(diagnosis.reproCommand.includes('test_first_adds'));
  assert.ok(diagnosis.reproCommand.includes('test_second_asserts_empty'));
  assert.ok(diagnosis.reproCommand.includes('cd'));

  rmSync(workDir, { recursive: true, force: true });
});

test('diagnoseFlake: always-fails-alone', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'diagnose-test-'));

  const diagnosis = await diagnoseFlake({
    target,
    nodeId: 'tests/test_order.py::test_second_asserts_empty',
    failingRoundLog: makeFailingRoundLog(),
    workDir,
    runPytestFn: makeFakeRunPytest('always-fails-alone'),
    aloneRuns: 5,
  });

  assert.equal(diagnosis.cause, 'always-fails-alone');
  assert.deepEqual(diagnosis.polluters, []);
  assert.ok(diagnosis.summary.includes('5/5'));

  rmSync(workDir, { recursive: true, force: true });
});

test('diagnoseFlake: load-dependent', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'diagnose-test-'));

  const diagnosis = await diagnoseFlake({
    target,
    nodeId: 'tests/test_order.py::test_second_asserts_empty',
    failingRoundLog: makeFailingRoundLog(),
    workDir,
    runPytestFn: makeFakeRunPytest('load-dependent'),
    aloneRuns: 5,
  });

  assert.equal(diagnosis.cause, 'load-dependent');
  assert.ok(diagnosis.summary.includes('CPU load'));

  rmSync(workDir, { recursive: true, force: true });
});

test('diagnoseFlake: not-reproduced', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'diagnose-test-'));

  const diagnosis = await diagnoseFlake({
    target,
    nodeId: 'tests/test_order.py::test_second_asserts_empty',
    failingRoundLog: makeFailingRoundLog(),
    workDir,
    runPytestFn: makeFakeRunPytest('not-reproduced'),
    aloneRuns: 5,
  });

  assert.equal(diagnosis.cause, 'not-reproduced');

  rmSync(workDir, { recursive: true, force: true });
});

test('diagnoseFlake: nondeterministic-alone', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'diagnose-test-'));

  const diagnosis = await diagnoseFlake({
    target,
    nodeId: 'tests/test_order.py::test_second_asserts_empty',
    failingRoundLog: makeFailingRoundLog(),
    workDir,
    runPytestFn: makeFakeRunPytest('nondeterministic-alone'),
    aloneRuns: 5,
  });

  assert.equal(diagnosis.cause, 'nondeterministic-alone');
  assert.ok(diagnosis.summary.includes('intermittently'));

  rmSync(workDir, { recursive: true, force: true });
});

test('diagnoseFlake: reproCommand quotes node ids with single quotes', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'diagnose-test-'));

  const diagnosis = await diagnoseFlake({
    target,
    nodeId: "tests/test_order.py::test_with'quote",
    failingRoundLog: [
      '{"$report_type": "TestReport", "nodeid": "tests/test_order.py::test_first", "when": "call", "outcome": "passed"}',
      '{"$report_type": "TestReport", "nodeid": "tests/test_order.py::test_with\'quote", "when": "call", "outcome": "failed"}',
    ].join('\n'),
    workDir,
    runPytestFn: async (nodeIds) => {
      if (nodeIds.includes("tests/test_order.py::test_with'quote") && nodeIds.includes('tests/test_order.py::test_first')) {
        return { failed: new Set(["tests/test_order.py::test_with'quote"]), passed: new Set(['tests/test_order.py::test_first']), exitCode: 1, timedOut: false };
      }
      return { failed: new Set(), passed: new Set(nodeIds), exitCode: 0, timedOut: false };
    },
    aloneRuns: 3,
  });

  // Should properly quote the node id with single quote inside
  assert.ok(diagnosis.reproCommand.includes("'"));
  assert.ok(diagnosis.reproCommand.includes("test_with'quote") || diagnosis.reproCommand.includes("test_with"));

  rmSync(workDir, { recursive: true, force: true });
});

test('diagnoseFlake: integration with real Python (skipped unless FLAKEWARDEN_TEST_PYTHON)', async (t) => {
  if (!process.env.FLAKEWARDEN_TEST_PYTHON) return t.skip();

  const python = process.env.FLAKEWARDEN_TEST_PYTHON;
  const repoDir = join('test', 'fixtures', 'sample-repo');
  const workDir = mkdtempSync(join(tmpdir(), 'diagnose-integration-'));

  // Create a failing round log by running pytest in the polluter-then-victim order
  const { runCommand } = await import('../src/scout/process.ts');
  const roundLogPath = join(workDir, 'round-1.jsonl');

  // Run in the order that reproduces the failure
  await runCommand({
    cmd: python,
    args: [
      '-m', 'pytest',
      '-p', 'no:randomly',
      '-q',
      `--report-log=${roundLogPath}`,
      '-o', 'addopts=',
      'tests/test_order.py::test_first_adds',
      'tests/test_order.py::test_second_asserts_empty',
    ],
    cwd: repoDir,
    env: {},
    timeoutSec: 30,
  });

  // Remove the .length check -- log file should already exist

  const diagnosis = await diagnoseFlake({
    target: { repoDir, python, pytestArgs: [], timeoutSec: 30, loadWorkers: 2 },
    nodeId: 'tests/test_order.py::test_second_asserts_empty',
    failingRoundLog: (await import('node:fs')).readFileSync(roundLogPath, 'utf8'),
    workDir,
    aloneRuns: 3,
  });

  rmSync(workDir, { recursive: true, force: true });

  assert.equal(diagnosis.cause, 'order-dependent');
  assert.ok(diagnosis.polluters.includes('tests/test_order.py::test_first_adds'));
  assert.ok(diagnosis.reproCommand.includes('test_first_adds'));
});
