import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openStore } from "../src/state/store.ts";
import { NightLog } from "../src/log/night-log.ts";
import { runNight, createNightTools } from "../src/workflow/night.ts";
import type { Diagnosis } from "../src/diagnose/diagnose.ts";
import type { Investigation } from "../src/agents/investigator.ts";

function gitRepo(dir: string) {
  writeFileSync(path.join(dir, "file.txt"), "x\n");
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args]);
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
}

test("a night runs every step and writes the morning report", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-night-"));
  gitRepo(dir);
  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const log = new NightLog({ runsDir, nightId: "n1", store });
  
  const diagnosis: Diagnosis = {
    nodeId: "tests/test_x.py::test_flaky",
    cause: "order-dependent",
    polluters: [],
    summary: "state leak",
    reproCommand: "pytest test",
    evidence: {
      aloneRuns: 5,
      aloneFailures: 0,
      prefixRuns: 1,
      prefixFailures: 1,
      loadRuns: 0,
      loadFailures: 0,
    },
  };
  
  const result = await runNight({
    store,
    log,
    target: { repoDir: dir, python: "python3", pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
    nightId: "n1",
    hours: 1,
    maxRounds: 1,
    maxFixes: 2,
    workDir: path.join(dir, "work"),
    runsDir,
    runScoutFn: async () => {
      store.upsertFlake("n1", "tests/test_x.py::test_flaky", "confirmed");
      return { roundsRun: 1, candidates: [] };
    },
    diagnoseFlakeFn: async () => diagnosis,
    runFixerFn: async () => ({ status: "completed" as const, resultPath: "/dev/null" }),
    verifyFixFn: async () => ({ ok: true, runs: 10, failures: 0, fullSuiteOk: true, upperBound95: 0.01, reasons: [] }),
    runSoakFn: async () => ({ runs: 0, failures: 0, failingTests: [] }),
  });

  assert.equal(result.status, "succeeded");
  assert.equal(store.getNight("n1")?.status, "completed");
  assert.equal(store.loadCheckpoint("night:n1"), undefined);
  const report = path.join(runsDir, "n1-morning-report.md");
  assert.ok(existsSync(report));
  assert.match(readFileSync(report, "utf8"), /tests\/test_x\.py::test_flaky/);
  assert.match(readFileSync(report, "utf8"), /pull-request\.md/);
  assert.match(readFileSync(path.join(runsDir, "n1.log"), "utf8"), /morning report written/);

  // Task 10: pull-request.md should be written when fixes are accepted
  const prPath = path.join(runsDir, "n1", "pull-request.md");
  assert.ok(existsSync(prPath), "pull-request.md should be written when fixes are accepted");
  const prContent = readFileSync(prPath, "utf-8");
  assert.match(prContent, /# Automated Flaky Test Fixes/);
  assert.match(prContent, /tests\/test_x\.py::test_flaky/);
  // Task 10b: changed from git am to git merge --no-ff
  assert.match(prContent, /git.*merge --no-ff/);

  store.close();
});

test("fix accept flow", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-fix-accept-"));
  gitRepo(dir);
  const worktreesDir = path.join(dir, "worktrees");
  mkdirSync(worktreesDir, { recursive: true });

  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const log = new NightLog({ runsDir, nightId: "fix1", store });

  // Create mock repo for worktree
  const repoDir = path.join(dir, "repo");
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(path.join(repoDir, "file.txt"), "initial");
  const git = (...args: string[]) => execFileSync("git", ["-C", repoDir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args]);
  git("init");
  git("add", "-A");
  git("commit", "-qm", "init");

  const diagnosis: Diagnosis = {
    nodeId: "test_module.py::test_flaky",
    cause: "order-dependent",
    polluters: ["test_module.py::test_polluter"],
    summary: "polluter sets shared state",
    reproCommand: "pytest test_module.py::test_polluter test_module.py::test_flaky",
    evidence: {
      aloneRuns: 5,
      aloneFailures: 0,
      prefixRuns: 1,
      prefixFailures: 1,
      loadRuns: 0,
      loadFailures: 0,
    },
  };

  let fixCalls = 0;
  let verifyCalls = 0;

  const result = await runNight({
    store,
    log,
    target: { repoDir, python: "python3", pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
    nightId: "fix1",
    hours: 1,
    maxRounds: 1,
    maxFixes: 2,
    workDir: dir,
    runsDir,
    runScoutFn: async () => {
      // Insert flake inside runScoutFn like the original test
      store.upsertFlake("fix1", "test_module.py::test_flaky", "confirmed");
      return { roundsRun: 1, candidates: [] };
    },
    diagnoseFlakeFn: async () => diagnosis,
    runFixerFn: async () => {
      fixCalls++;
      return { status: "completed", resultPath: path.join(runsDir, "result.json") };
    },
    verifyFixFn: async () => {
      verifyCalls++;
      return { ok: true, runs: 300, failures: 0, fullSuiteOk: true, upperBound95: 0.01, reasons: [] };
    },
    runSoakFn: async () => ({ runs: 0, failures: 0, failingTests: [] }),
  });

  assert.equal(result.status, "succeeded");
  assert.equal(fixCalls, 1);
  assert.equal(verifyCalls, 1);

  const flake = store.getFlake("fix1", "test_module.py::test_flaky");
  assert.equal(flake?.status, "accepted");

  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test("fix retry then accept flow", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-fix-retry-"));
  gitRepo(dir);

  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const log = new NightLog({ runsDir, nightId: "fix2", store });

  const repoDir = path.join(dir, "repo");
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(path.join(repoDir, "file.txt"), "initial");
  const git = (...args: string[]) => execFileSync("git", ["-C", repoDir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args]);
  git("init");
  git("add", "-A");
  git("commit", "-qm", "init");

  const diagnosis: Diagnosis = {
    nodeId: "test_retry.py::test_flaky",
    cause: "nondeterministic-alone",
    polluters: [],
    summary: "race condition",
    reproCommand: "pytest test_retry.py::test_flaky",
    evidence: {
      aloneRuns: 5,
      aloneFailures: 2,
      prefixRuns: 0,
      prefixFailures: 0,
      loadRuns: 0,
      loadFailures: 0,
    },
  };

  let fixCalls = 0;
  let verifyCalls = 0;

  const result = await runNight({
    store,
    log,
    target: { repoDir, python: "python3", pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
    nightId: "fix2",
    hours: 1,
    maxRounds: 1,
    maxFixes: 2,
    workDir: dir,
    runsDir,
    runScoutFn: async () => {
      store.upsertFlake("fix2", "test_retry.py::test_flaky", "confirmed");
      return { roundsRun: 1, candidates: [] };
    },
    diagnoseFlakeFn: async () => diagnosis,
    runFixerFn: async () => {
      fixCalls++;
      return { status: "completed", resultPath: path.join(runsDir, "result.json") };
    },
    verifyFixFn: async () => {
      verifyCalls++;
      // Fail first verify, pass second
      if (verifyCalls === 1) {
        return { ok: false, runs: 10, failures: 1, fullSuiteOk: false, upperBound95: 1, reasons: ["failed on run 5"] };
      }
      return { ok: true, runs: 300, failures: 0, fullSuiteOk: true, upperBound95: 0.01, reasons: [] };
    },
    runSoakFn: async () => ({ runs: 0, failures: 0, failingTests: [] }),
  });

  assert.equal(result.status, "succeeded");
  assert.equal(fixCalls, 2); // Two fix attempts
  assert.equal(verifyCalls, 2); // Two verify calls

  const flake = store.getFlake("fix2", "test_retry.py::test_flaky");
  assert.equal(flake?.status, "accepted");

  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test("fix needs-human after max attempts", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-fix-human-"));
  gitRepo(dir);

  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const log = new NightLog({ runsDir, nightId: "fix3", store });

  const repoDir = path.join(dir, "repo");
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(path.join(repoDir, "file.txt"), "initial");
  const git = (...args: string[]) => execFileSync("git", ["-C", repoDir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args]);
  git("init");
  git("add", "-A");
  git("commit", "-qm", "init");

  const diagnosis: Diagnosis = {
    nodeId: "test_human.py::test_flaky",
    cause: "nondeterministic-alone",
    polluters: [],
    summary: "flaky assertion",
    reproCommand: "pytest test_human.py::test_flaky",
    evidence: {
      aloneRuns: 5,
      aloneFailures: 3,
      prefixRuns: 0,
      prefixFailures: 0,
      loadRuns: 0,
      loadFailures: 0,
    },
  };

  let fixCalls = 0;

  const result = await runNight({
    store,
    log,
    target: { repoDir, python: "python3", pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
    nightId: "fix3",
    hours: 1,
    maxRounds: 1,
    maxFixes: 2,
    workDir: dir,
    runsDir,
    runScoutFn: async () => {
      store.upsertFlake("fix3", "test_human.py::test_flaky", "confirmed");
      return { roundsRun: 1, candidates: [] };
    },
    diagnoseFlakeFn: async () => diagnosis,
    runFixerFn: async () => {
      fixCalls++;
      return { status: "completed", resultPath: path.join(runsDir, "result.json") };
    },
    verifyFixFn: async () => {
      return { ok: false, runs: 10, failures: 5, fullSuiteOk: false, upperBound95: 1, reasons: ["still flaky"] };
    },
    runSoakFn: async () => ({ runs: 0, failures: 0, failingTests: [] }),
  });

  assert.equal(result.status, "succeeded");
  assert.equal(fixCalls, 2); // Two attempts

  const flake = store.getFlake("fix3", "test_human.py::test_flaky");
  assert.equal(flake?.status, "needs-human");

  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test("restart skips finished flakes", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-fix-skip-"));
  gitRepo(dir);

  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const log = new NightLog({ runsDir, nightId: "fix4", store });

  const repoDir = path.join(dir, "repo");
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(path.join(repoDir, "file.txt"), "initial");
  const git = (...args: string[]) => execFileSync("git", ["-C", repoDir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args]);
  git("init");
  git("add", "-A");
  git("commit", "-qm", "init");

  const diagnosis: Diagnosis = {
    nodeId: "test_already.py::test_done",
    cause: "order-dependent",
    polluters: [],
    summary: "state",
    reproCommand: "pytest",
    evidence: {
      aloneRuns: 5,
      aloneFailures: 0,
      prefixRuns: 1,
      prefixFailures: 1,
      loadRuns: 0,
      loadFailures: 0,
    },
  };

  let fixCalls = 0;

  const result = await runNight({
    store,
    log,
    target: { repoDir, python: "python3", pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
    nightId: "fix4",
    hours: 1,
    maxRounds: 1,
    maxFixes: 2,
    workDir: dir,
    runsDir,
    runScoutFn: async () => {
      // Already accepted flake - should skip
      store.upsertFlake("fix4", "test_already.py::test_done", "accepted");
      // New flake to fix
      store.upsertFlake("fix4", "test_new.py::test_todo", "confirmed");
      return { roundsRun: 1, candidates: [] };
    },
    diagnoseFlakeFn: async () => diagnosis,
    runFixerFn: async () => {
      fixCalls++;
      return { status: "completed", resultPath: path.join(runsDir, "result.json") };
    },
    verifyFixFn: async () => {
      return { ok: true, runs: 300, failures: 0, fullSuiteOk: true, upperBound95: 0.01, reasons: [] };
    },
    runSoakFn: async () => ({ runs: 0, failures: 0, failingTests: [] }),
  });

  assert.equal(result.status, "succeeded");
  // Should only call fix for the new flake, skipping the accepted one
  assert.equal(fixCalls, 1);

  store.close();
  rmSync(dir, { recursive: true, force: true });
});


test("an attempt cut off mid-way is run again after a restart", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-fix-resume-"));
  const repoDir = path.join(dir, "repo");
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(path.join(repoDir, "file.txt"), "initial");
  gitRepo(repoDir);

  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const log = new NightLog({ runsDir, nightId: "resume1", store });
  const id = "test_r.py::test_flaky";
  const attempts: number[] = [];
  let crash = true;

  const night = () =>
    runNight({
      store,
      log,
      target: { repoDir, python: "python3", pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
      nightId: "resume1",
      hours: 0.001,
      maxRounds: 1,
      maxFixes: 1,
      workDir: dir,
      runsDir,
      runScoutFn: async () => {
        store.upsertFlake("resume1", id, "confirmed");
        return { roundsRun: 1, candidates: [] };
      },
      diagnoseFlakeFn: async () => ({
        nodeId: id,
        cause: "nondeterministic-alone" as const,
        polluters: [],
        summary: "s",
        reproCommand: "pytest",
        evidence: { aloneRuns: 1, aloneFailures: 1, prefixRuns: 0, prefixFailures: 0, loadRuns: 0, loadFailures: 0 },
      }),
      runFixerFn: async ({ attempt, worktreeDir }: { attempt: number; worktreeDir: string }) => {
        attempts.push(attempt);
        if (crash) throw new Error("power cut");
        writeFileSync(path.join(worktreeDir, "file.txt"), "fixed");
        return { status: "completed" as const, resultPath: path.join(dir, "result.json") };
      },
      verifyFixFn: async () => ({ ok: true, runs: 300, failures: 0, fullSuiteOk: true, upperBound95: 0.01, reasons: [] }),
      runSoakFn: async () => ({ runs: 0, failures: 0, failingTests: [] }),
    });

  const first = await night();
  assert.notEqual(first.status, "succeeded");
  crash = false;
  const second = await night();

  assert.equal(second.status, "succeeded");
  assert.deepEqual(attempts, [1, 1]);
  assert.equal(store.getFlake("resume1", id)?.status, "accepted");
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test("a fixer that touches the original checkout stops the fixing", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-fix-escape-"));
  const repoDir = path.join(dir, "repo");
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(path.join(repoDir, "file.txt"), "initial");
  gitRepo(repoDir);

  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const log = new NightLog({ runsDir, nightId: "escape1", store });
  const ids = ["test_e.py::test_one", "test_e.py::test_two"];
  let fixerCalls = 0;
  let verifyCalls = 0;

  const result = await runNight({
    store,
    log,
    target: { repoDir, python: "python3", pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
    nightId: "escape1",
    hours: 0.001,
    maxRounds: 1,
    maxFixes: 2,
    workDir: dir,
    runsDir,
    runScoutFn: async () => {
      for (const id of ids) store.upsertFlake("escape1", id, "confirmed");
      return { roundsRun: 1, candidates: [] };
    },
    diagnoseFlakeFn: async (input: { nodeId: string }) => ({
      nodeId: input.nodeId,
      cause: "nondeterministic-alone" as const,
      polluters: [],
      summary: "s",
      reproCommand: "pytest",
      evidence: { aloneRuns: 1, aloneFailures: 1, prefixRuns: 0, prefixFailures: 0, loadRuns: 0, loadFailures: 0 },
    }),
    runFixerFn: async () => {
      fixerCalls++;
      writeFileSync(path.join(repoDir, "file.txt"), "changed by the agent");
      return { status: "completed" as const, resultPath: path.join(dir, "result.json") };
    },
    verifyFixFn: async () => {
      verifyCalls++;
      return { ok: true, runs: 300, failures: 0, fullSuiteOk: true, upperBound95: 0.01, reasons: [] };
    },
    runSoakFn: async () => ({ runs: 0, failures: 0, failingTests: [] }),
  });

  assert.equal(result.status, "succeeded");
  assert.equal(fixerCalls, 1);
  assert.equal(verifyCalls, 0);
  const statuses = ids.map((id) => store.getFlake("escape1", id)?.status).sort();
  assert.deepEqual(statuses, ["confirmed", "needs-human"]);
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test("night with investigator records it in the report", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-inv-report-"));
  const repoDir = path.join(dir, "repo");
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(path.join(repoDir, "file.txt"), "initial");
  const git = (...args: string[]) => execFileSync("git", ["-C", repoDir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args]);
  git("init");
  git("add", "-A");
  git("commit", "-qm", "init");

  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const log = new NightLog({ runsDir, nightId: "inv1", store });
  const id = "test_inv.py::test_flaky";

  const diagnosis: Diagnosis = {
    nodeId: id,
    cause: "order-dependent",
    polluters: ["test_inv.py::test_polluter"],
    summary: "polluter sets shared state",
    reproCommand: "pytest test_inv.py::test_polluter test_inv.py::test_flaky",
    evidence: {
      aloneRuns: 5,
      aloneFailures: 0,
      prefixRuns: 1,
      prefixFailures: 1,
      loadRuns: 0,
      loadFailures: 0,
    },
  };

  const investigationResult: Investigation = {
    rootCause: "Global variable X leaks state between tests",
    evidence: ["test_inv.py:10"],
    suggestedFix: "Reset X in a pytest fixture",
    confidence: "high",
    experiments: 2,
  };

  let investigateCalls = 0;

  const result = await runNight({
    store,
    log,
    target: { repoDir, python: "python3", pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
    nightId: "inv1",
    hours: 0.001,
    maxRounds: 1,
    maxFixes: 1,
    workDir: dir,
    runsDir,
    config: {
      sonar: { organization: "test", projectKey: "test", region: "eu" },
      omega: { model: "test-model" },
      paths: { runsDir, stateDir: dir },
      investigator: {
        baseUrl: "https://example.com",
        apiKeyEnv: "TEST_INV_KEY",
        model: "test-model",
      },
    },
    runScoutFn: async () => {
      store.upsertFlake("inv1", id, "confirmed");
      return { roundsRun: 1, candidates: [] };
    },
    diagnoseFlakeFn: async () => diagnosis,
    investigateFn: async () => {
      investigateCalls++;
      return investigationResult;
    },
    runFixerFn: async () => {
      writeFileSync(path.join(repoDir, "file.txt"), "fixed");
      return { status: "completed" as const, resultPath: path.join(dir, "result.json") };
    },
    verifyFixFn: async () => ({ ok: true, runs: 300, failures: 0, fullSuiteOk: true, upperBound95: 0.01, reasons: [] }),
    runSoakFn: async () => ({ runs: 0, failures: 0, failingTests: [] }),
  });

  assert.equal(result.status, "succeeded");
  assert.equal(investigateCalls, 1);

  // Check the report contains the "Why they were flaky" section
  const report = readFileSync(path.join(runsDir, "inv1-morning-report.md"), "utf-8");
  assert.ok(report.includes("Why they were flaky"), "report should have 'Why they were flaky' section");
  assert.ok(report.includes("Global variable X"), "report should contain root cause");
  assert.ok(report.includes("high"), "report should contain confidence");

  // Check investigation was checkpointed
  const checkpoint = store.loadCheckpoint<Investigation>(`investigate:inv1:${id}`);
  assert.deepEqual(checkpoint?.rootCause, investigationResult.rootCause);

  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test("investigator does not run twice after restart", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-inv-restart-"));
  const repoDir = path.join(dir, "repo");
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(path.join(repoDir, "file.txt"), "initial");
  const git = (...args: string[]) => execFileSync("git", ["-C", repoDir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args]);
  git("init");
  git("add", "-A");
  git("commit", "-qm", "init");

  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const id = "test_restart.py::test_flaky";

  const diagnosis: Diagnosis = {
    nodeId: id,
    cause: "order-dependent",
    polluters: [],
    summary: "s",
    reproCommand: "pytest",
    evidence: {
      aloneRuns: 1, aloneFailures: 0, prefixRuns: 1, prefixFailures: 1, loadRuns: 0, loadFailures: 0,
    },
  };

  const investigationResult: Investigation = {
    rootCause: "test root cause",
    evidence: [],
    suggestedFix: "fix it",
    confidence: "medium",
    experiments: 1,
  };

  let investigateCalls = 0;
  let crash = true;

  const night = () =>
    runNight({
      store,
      log: new NightLog({ runsDir, nightId: "restart1", store }),
      target: { repoDir, python: "python3", pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
      nightId: "restart1",
      hours: 0.001,
      maxRounds: 1,
      maxFixes: 1,
      workDir: dir,
      runsDir,
      config: {
        sonar: { organization: "test", projectKey: "test", region: "eu" },
        omega: { model: "test-model" },
        paths: { runsDir, stateDir: dir },
        investigator: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
      },
      runScoutFn: async () => {
        store.upsertFlake("restart1", id, "confirmed");
        return { roundsRun: 1, candidates: [] };
      },
      diagnoseFlakeFn: async () => diagnosis,
      investigateFn: async () => {
        investigateCalls++;
        return investigationResult;
      },
      runFixerFn: async () => {
        if (crash) throw new Error("power cut");
        writeFileSync(path.join(repoDir, "file.txt"), "fixed");
        return { status: "completed" as const, resultPath: path.join(dir, "result.json") };
      },
      verifyFixFn: async () => ({ ok: true, runs: 300, failures: 0, fullSuiteOk: true, upperBound95: 0.01, reasons: [] }),
      runSoakFn: async () => ({ runs: 0, failures: 0, failingTests: [] }),
    });

  const first = await night();
  assert.notEqual(first.status, "succeeded");
  assert.equal(investigateCalls, 1);

  crash = false;
  investigateCalls = 0;
  const second = await night();

  assert.equal(second.status, "succeeded");
  // Investigator should NOT run again after restart - checkpoint should be used
  assert.equal(investigateCalls, 0);

  store.close();
  rmSync(dir, { recursive: true, force: true });
});
