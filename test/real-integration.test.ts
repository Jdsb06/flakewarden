import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openStore } from "../src/state/store.ts";
import { NightLog } from "../src/log/night-log.ts";
import { runNight } from "../src/workflow/night.ts";
import { verifyFix } from "../src/verify/verify.ts";
import type { Diagnosis } from "../src/diagnose/diagnose.ts";

const pythonPath = process.env.FLAKEWARDEN_TEST_PYTHON;

function gitRepo(dir: string) {
  writeFileSync(path.join(dir, "file.txt"), "x\n");
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args], { encoding: "utf-8" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
}

function createMinimalPytestRepo(dir: string, withFix: boolean = false) {
  // Create a tiny order-dependent test suite
  mkdirSync(path.join(dir, "tests"), { recursive: true });
  
  if (withFix) {
    // Fixed version - polluter no longer sets state
    writeFileSync(path.join(dir, "tests", "test_order.py"), `
import pytest

_shared_state = {"value": None}

def test_polluter():
    # Fixed: no longer sets shared state
    pass

def test_victim():
    # Should pass because polluter no longer sets state
    assert _shared_state["value"] is None
`);
  } else {
    // Broken version - order-dependent flake
    writeFileSync(path.join(dir, "tests", "test_order.py"), `
import pytest

_shared_state = {"value": None}

def test_polluter():
    # This pollutes shared state
    _shared_state["value"] = "polluted"

def test_victim():
    # Fails if test_polluter runs first
    assert _shared_state["value"] is None
`);
  }

  // Add pytest.ini
  writeFileSync(path.join(dir, "pytest.ini"), `[pytest]
testpaths = tests
`);
  
  // Add conftest.py for report-log
  mkdirSync(path.join(dir, "tests"), { recursive: true });
  writeFileSync(path.join(dir, "tests", "__init__.py"), "");
}

test("real integration: verify order-dependent fix", { skip: !pythonPath }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-real-verify-"));
  
  try {
    // Create repo with broken tests
    gitRepo(dir);
    createMinimalPytestRepo(dir, false);
    
    const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args], { encoding: "utf-8" });
    git("add", "-A");
    git("commit", "-qm", "broken");
    
    const baseCommit = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf-8" }).trim();
    
    // Create worktree with fix
    const worktreeDir = path.join(dir, "worktree");
    mkdirSync(worktreeDir, { recursive: true });
    execFileSync("git", ["clone", "--no-hardlinks", dir, worktreeDir], { encoding: "utf-8" });
    
    // Apply fix in worktree
    createMinimalPytestRepo(worktreeDir, true);
    
    const worktreeGit = (...args: string[]) => execFileSync("git", ["-C", worktreeDir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args], { encoding: "utf-8" });
    worktreeGit("add", "-A");
    worktreeGit("commit", "-qm", "fix");
    
    const diagnosis: Diagnosis = {
      nodeId: "tests/test_order.py::test_victim",
      cause: "order-dependent",
      polluters: ["tests/test_order.py::test_polluter"],
      reproCommand: `${pythonPath} -m pytest tests/test_order.py::test_polluter tests/test_order.py::test_victim`,
    };
    
    const workDir = mkdtempSync(path.join(tmpdir(), "fw-work-"));
    
    const result = await verifyFix({
      repoDir: dir,
      worktreeDir,
      pythonPath: pythonPath!,
      nodeId: "tests/test_order.py::test_victim",
      diagnosis,
      baseCommit,
      knownFlaky: [],
      loadWorkers: 0,
      runs: 10,
      workDir,
    });
    
    // With the fix, verification should pass
    assert.equal(result.ok, true, `Expected OK but got: ${result.reasons.join(", ")}`);
    assert.ok(result.runs > 0);
    assert.equal(result.failures, 0);
    assert.ok(result.diffStat !== undefined);
    
    rmSync(workDir, { recursive: true, force: true });
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
});

test("real integration: run night fix step with fake fixer", { skip: !pythonPath }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-real-night-"));
  
  try {
    // Create repo with broken tests
    gitRepo(dir);
    createMinimalPytestRepo(dir, false);
    
    const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args], { encoding: "utf-8" });
    git("add", "-A");
    git("commit", "-qm", "broken");
    
    const store = openStore(path.join(dir, "state.db"));
    const runsDir = path.join(dir, "runs");
    const log = new NightLog({ runsDir, nightId: "real1", store });
    
    const workDir = path.join(dir, "work");
    mkdirSync(workDir, { recursive: true });
    
    const diagnosis: Diagnosis = {
      nodeId: "tests/test_order.py::test_victim",
      cause: "order-dependent",
      polluters: ["tests/test_order.py::test_polluter"],
      reproCommand: `${pythonPath} -m pytest tests/test_order.py::test_polluter tests/test_order.py::test_victim`,
    };
    
    let fixApplied = false;
    
    const result = await runNight({
      store,
      log,
      target: { repoDir: dir, python: pythonPath!, pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
      nightId: "real1",
      hours: 0.01,
      maxRounds: 1,
      maxFixes: 1,
      workDir,
      runsDir,
      runScoutFn: async () => {
        store.upsertFlake("real1", "tests/test_order.py::test_victim", "confirmed");
        return { roundsRun: 1, candidates: [] };
      },
      diagnoseFlakeFn: async () => diagnosis,
      runFixerFn: async ({ worktreeDir }) => {
        // Apply the real fix to the worktree
        createMinimalPytestRepo(worktreeDir, true);
        fixApplied = true;
        return { status: "completed", resultPath: "/dev/null" };
      },
      verifyFixFn: undefined, // Use real verifier
    });
    
    assert.equal(result.status, "succeeded");
    assert.ok(fixApplied);
    
    const flake = store.getFlake("real1", "tests/test_order.py::test_victim");
    assert.equal(flake?.status, "accepted", `Expected accepted but got ${flake?.status}`);
    
    // Check patch file was created
    const patchDir = path.join(runsDir, "real1", "patches");
    assert.ok(existsSync(patchDir), "Patches directory should exist");
    
    // Check evidence_json has verification info
    const evidence = flake?.evidence_json ? JSON.parse(flake.evidence_json) : {};
    assert.ok(evidence.verify !== undefined, "Evidence should have verify info");
    assert.ok(evidence.attempts !== undefined, "Evidence should have attempts");
    assert.ok(evidence.diffStat !== undefined, "Evidence should have diffStat");
    
    store.close();
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
});

test("real integration: a second victim of the same polluter needs no second Tirion call", async (t) => {
  if (!pythonPath) return t.skip();
  const dir = mkdtempSync(path.join(tmpdir(), "fw-reuse-"));
  const repoDir = path.join(dir, "repo");
  mkdirSync(path.join(repoDir, "tests"), { recursive: true });
  const suite = (polluter: string) => `
_state = []

def test_polluter():
    ${polluter}

def test_victim_one():
    assert _state == []

def test_victim_two():
    assert _state == []
`;
  writeFileSync(path.join(repoDir, "tests", "test_order.py"), suite("_state.append(1)"));
  writeFileSync(path.join(repoDir, ".gitignore"), "__pycache__/\n");
  gitRepo(repoDir);

  const nightId = `reuse-${process.pid}`;
  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const log = new NightLog({ runsDir, nightId, store });
  const victims = ["tests/test_order.py::test_victim_one", "tests/test_order.py::test_victim_two"];
  let fixerCalls = 0;

  const result = await runNight({
    store,
    log,
    target: { repoDir, python: pythonPath, pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
    nightId,
    hours: 0.001,
    maxRounds: 1,
    maxFixes: 2,
    workDir: path.join(dir, "work"),
    runsDir,
    runScoutFn: async () => {
      for (const id of victims) store.upsertFlake(nightId, id, "confirmed");
      return { roundsRun: 1, candidates: [] };
    },
    diagnoseFlakeFn: async (input: { nodeId: string }) => ({
      nodeId: input.nodeId,
      cause: "order-dependent" as const,
      polluters: ["tests/test_order.py::test_polluter"],
      summary: "leaks state",
      reproCommand: "pytest",
      evidence: { aloneRuns: 1, aloneFailures: 0, prefixRuns: 1, prefixFailures: 1, loadRuns: 0, loadFailures: 0 },
    }),
    runFixerFn: async ({ worktreeDir }: { worktreeDir: string }) => {
      fixerCalls++;
      writeFileSync(path.join(worktreeDir, "tests", "test_order.py"), suite("_state.clear()"));
      return { status: "completed" as const, resultPath: path.join(dir, "result.json") };
    },
    runSoakFn: async () => ({ runs: 0, failures: 0, failingTests: [] }),
  });

  assert.equal(result.status, "succeeded");
  assert.equal(fixerCalls, 1);
  const evidence = victims.map((id) => {
    const flake = store.getFlake(nightId, id);
    assert.equal(flake?.status, "accepted", `${id} is ${flake?.status}`);
    return JSON.parse(flake?.evidence_json ?? "{}");
  });
  assert.equal(evidence.filter((e) => e.coveredBy).length, 1);
  store.close();
  rmSync(dir, { recursive: true, force: true });
});
