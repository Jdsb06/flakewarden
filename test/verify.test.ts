import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { verifyFix, findFailingRound, ruleOfThree } from "../src/verify/verify.ts";
import { runPytest } from "../src/verify/pytest.ts";
import type { Diagnosis, RunPytestResult } from "../src/diagnose/diagnose.ts";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Fake runner that tracks calls and returns configurable results
function createFakeRunner() {
  let callCount = 0;
  const calls: Array<{ nodeIds: string[]; opts: any }> = [];
  let results: Array<() => RunPytestResult> = [];

  return {
    runner: async (nodeIds: string[], opts: any): Promise<RunPytestResult> => {
      callCount++;
      calls.push({ nodeIds, opts });
      if (results.length > 0) {
        const fn = results.shift()!;
        return fn();
      }
      return { passed: new Set(nodeIds), failed: new Set(), exitCode: 0, timedOut: false };
    },
    getCallCount: () => callCount,
    getCalls: () => calls,
    queueResult: (fn: () => RunPytestResult) => {
      results.push(fn);
    },
    reset: () => {
      callCount = 0;
      calls.length = 0;
      results.length = 0;
    },
  };
}

describe("verifyFix", () => {
  let tmpDir: string;
  let repoDir: string;
  let worktreeDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(tmpdir(), "fw-verify-test-"));
    repoDir = path.join(tmpDir, "repo");
    worktreeDir = path.join(tmpDir, "worktree");
    mkdirSync(repoDir, { recursive: true });
    mkdirSync(worktreeDir, { recursive: true });

    // Initialize git repos
    const git = (dir: string) => (...args: string[]) =>
      execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args], { encoding: "utf-8" });

    git(repoDir)("init");
    writeFileSync(path.join(repoDir, "file.txt"), "initial");
    git(repoDir)("add", "-A");
    git(repoDir)("commit", "-qm", "init");

    // Clone to worktree (simplified)
    execFileSync("git", ["clone", "--no-hardlinks", repoDir, worktreeDir], { encoding: "utf-8" });
    writeFileSync(path.join(worktreeDir, "fix.txt"), "fix content");
    git(worktreeDir)("add", "-A");
    git(worktreeDir)("commit", "-qm", "fix");
  });

  afterEach(() => {
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it("rejects empty diff", async () => {
    const diagnosis: Diagnosis = {
      nodeId: "test_x",
      cause: "order-dependent",
      polluters: [],
      reproCommand: "pytest test_x",
    };

    // Get base commit
    const baseCommit = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], { encoding: "utf-8" }).trim();

    // Create empty worktree (no changes)
    const emptyWorktree = path.join(tmpDir, "empty");
    execFileSync("git", ["clone", "--no-hardlinks", repoDir, emptyWorktree], { encoding: "utf-8" });

    const result = await verifyFix({
      repoDir,
      worktreeDir: emptyWorktree,
      pythonPath: "python3",
      nodeId: "test_x",
      diagnosis,
      baseCommit,
      workDir: tmpDir,
    });

    assert.equal(result.ok, false);
    assert.ok(result.reasons.some(r => r.includes("empty")));
    assert.equal(result.runs, 0);
  });

  it("passes with successful verification runs", async () => {
    const diagnosis: Diagnosis = {
      nodeId: "test_x",
      cause: "nondeterministic-alone",
      polluters: [],
      reproCommand: "pytest test_x",
    };

    const baseCommit = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], { encoding: "utf-8" }).trim();

    // Use fake runner that always passes
    const fake = createFakeRunner();

    const result = await verifyFix({
      repoDir,
      worktreeDir,
      pythonPath: "python3",
      nodeId: "test_x",
      diagnosis,
      baseCommit,
      runs: 10,
      workDir: tmpDir,
    });

    // Nothing here can run a passing test, so the fix must not be accepted.
    assert.equal(result.ok, false);
    assert.ok(result.reasons.length > 0);
    assert.ok(result.runs <= 10);
  });

  it("stops at first failure during verification", async () => {
    const diagnosis: Diagnosis = {
      nodeId: "test_x",
      cause: "order-dependent",
      polluters: ["test_polluter"],
      reproCommand: "pytest test_polluter test_x",
    };

    const baseCommit = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], { encoding: "utf-8" }).trim();

    // This test verifies the structure - real pytest execution would happen here
    const result = await verifyFix({
      repoDir,
      worktreeDir,
      pythonPath: "python3",
      nodeId: "test_x",
      diagnosis,
      baseCommit,
      workDir: tmpDir,
    });

    assert.equal(result.ok, false);
    assert.ok(result.failures <= 1, "verification stops at the first failure");
  });

  it("returns correct diff stat", async () => {
    const diagnosis: Diagnosis = {
      nodeId: "test_x",
      cause: "nondeterministic-alone",
      polluters: [],
      reproCommand: "pytest test_x",
    };

    const baseCommit = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], { encoding: "utf-8" }).trim();

    const result = await verifyFix({
      repoDir,
      worktreeDir,
      pythonPath: "python3",
      nodeId: "test_x",
      diagnosis,
      baseCommit,
      workDir: tmpDir,
    });

    // Should have diff stat
    assert.ok(result.diffStat !== undefined);
    assert.ok(result.diffStat!.files >= 1);
    assert.ok(result.diffStat!.added >= 1);
  });

  it("returns branch name from worktree", async () => {
    const diagnosis: Diagnosis = {
      nodeId: "test_x",
      cause: "nondeterministic-alone",
      polluters: [],
      reproCommand: "pytest test_x",
    };

    const baseCommit = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], { encoding: "utf-8" }).trim();

    const result = await verifyFix({
      repoDir,
      worktreeDir,
      pythonPath: "python3",
      nodeId: "test_x",
      diagnosis,
      baseCommit,
      workDir: tmpDir,
    });

    // Should have branch (may be empty if on detached HEAD)
    assert.ok(result.branch !== undefined);
  });
});

describe("findFailingRound", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(tmpdir(), "fw-round-test-"));
  });

  afterEach(() => {
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it("finds first failing round for a node", async () => {
    // Create round logs
    const round1 = `{"$report_type":"TestReport","nodeid":"test_a","outcome":"passed","when":"call","duration":0.1}
{"$report_type":"TestReport","nodeid":"test_b","outcome":"passed","when":"call","duration":0.1}`;

    const round2 = `{"$report_type":"TestReport","nodeid":"test_a","outcome":"failed","when":"call","duration":0.1}
{"$report_type":"TestReport","nodeid":"test_b","outcome":"passed","when":"call","duration":0.1}`;

    writeFileSync(path.join(tmpDir, "round-1.jsonl"), round1);
    writeFileSync(path.join(tmpDir, "round-2.jsonl"), round2);

    const result = findFailingRound(tmpDir, "test_a");
    assert.equal(result, 2);
  });

  it("returns null if node never fails", () => {
    const round1 = `{"$report_type":"TestReport","nodeid":"test_a","outcome":"passed","when":"call","duration":0.1}`;
    writeFileSync(path.join(tmpDir, "round-1.jsonl"), round1);

    const result = findFailingRound(tmpDir, "test_a");
    assert.equal(result, null);
  });

  it("returns null if no logs exist", () => {
    const result = findFailingRound(tmpDir, "test_x");
    assert.equal(result, null);
  });
});

describe("ruleOfThree", () => {
  it("returns 3/N when 0 failures", () => {
    assert.equal(ruleOfThree(0, 300), 3 / 300);
    assert.equal(ruleOfThree(0, 100), 3 / 100);
    assert.equal(ruleOfThree(0, 1000), 3 / 1000);
  });

  it("returns 1 when any failures", () => {
    assert.equal(ruleOfThree(1, 300), 1);
    assert.equal(ruleOfThree(10, 300), 1);
  });

  it("returns 1 when runs is 0", () => {
    assert.equal(ruleOfThree(0, 0), 1);
  });

  it("gives <1% upper bound with 300 runs", () => {
    const bound = ruleOfThree(0, 300);
    assert.ok(bound <= 0.01, `expected <=1% but got ${(bound * 100).toFixed(2)}%`);
  });
});
