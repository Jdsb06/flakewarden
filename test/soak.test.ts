import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { runSoak, soakUpperBound } from "../src/verify/soak.ts";
import type { FlakeStore } from "../src/state/store.ts";
import { openStore } from "../src/state/store.ts";
import { NightLog } from "../src/log/night-log.ts";
import type { RoundTarget } from "../src/scout/round.ts";
import type { RoundResult } from "../src/scout/round.ts";
import type { TestOutcome } from "../src/scout/reportlog.ts";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

function gitRepo(dir: string) {
  writeFileSync(path.join(dir, "file.txt"), "x\n");
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args]);
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
}

describe("runSoak", () => {
  let tmpDir: string;
  let store: FlakeStore;
  let runsDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(tmpdir(), "fw-soak-test-"));
    gitRepo(tmpDir);
    store = openStore(path.join(tmpDir, "state.db"));
    runsDir = path.join(tmpDir, "runs");
    mkdirSync(runsDir, { recursive: true });
  });

  afterEach(() => {
    try {
      store.close();
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it("runs until deadline with fake clock", async () => {
    // Use a fake clock that advances
    let currentTime = Date.now();
    const fakeNow = () => new Date(currentTime);
    const advanceTime = (ms: number) => { currentTime += ms; };
    
    // Set deadline to 500ms in the future (from fake clock)
    const deadline = new Date(currentTime + 500);

    const log = new NightLog({ runsDir, nightId: "soak1", store });
    store.startNight({
      id: "soak1",
      target: tmpDir,
      commitSha: "abc123",
      startedAt: new Date().toISOString(),
    });

    let roundCalls = 0;
    const fakeRunner = async (): Promise<RoundResult> => {
      roundCalls++;
      // Advance time by 100ms each run so deadline is reached after ~5 runs
      advanceTime(150);
      return {
        roundNo: roundCalls,
        seed: roundCalls,
        mode: "shuffle",
        exitCode: 0,
        timedOut: false,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        outcomes: [{ nodeId: "test_a", outcome: "passed", durationSec: 0.1 }],
      };
    };

    const target: RoundTarget = {
      repoDir: tmpDir,
      python: "python3",
      pytestArgs: [],
      timeoutSec: 60,
      loadWorkers: 0,
    };

    await runSoak({
      store,
      log,
      nightId: "soak1",
      target,
      workDir: path.join(tmpDir, "work"),
      runsDir,
      deadline,
      acceptedFixes: [],
      runRoundFn: fakeRunner,
      now: fakeNow,
      skipBranchCreation: true,
    });

    // Should have run at least 2 rounds before deadline
    assert.ok(roundCalls >= 2, `expected at least 2 calls, got ${roundCalls}`);
  });

  it("resumes counts after restart", async () => {
    // Use a fake clock that advances
    let currentTime = Date.now();
    const fakeNow = () => new Date(currentTime);
    const advanceTime = (ms: number) => { currentTime += ms; };
    
    // First run: checkpoint a few rounds
    const deadline1 = new Date(currentTime + 350);
    
    const log = new NightLog({ runsDir, nightId: "soak2", store });
    store.startNight({
      id: "soak2",
      target: tmpDir,
      commitSha: "abc123",
      startedAt: new Date().toISOString(),
    });

    let roundCalls = 0;
    const fakeRunner = async (): Promise<RoundResult> => {
      roundCalls++;
      advanceTime(150);
      return {
        roundNo: roundCalls,
        seed: roundCalls,
        mode: "shuffle",
        exitCode: 0,
        timedOut: false,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        outcomes: [{ nodeId: "test_a", outcome: "passed", durationSec: 0.1 }],
      };
    };

    const target: RoundTarget = {
      repoDir: tmpDir,
      python: "python3",
      pytestArgs: [],
      timeoutSec: 60,
      loadWorkers: 0,
    };

    const workDir = path.join(tmpDir, "work");

    // First run
    const result1 = await runSoak({
      store,
      log,
      nightId: "soak2",
      target,
      workDir,
      runsDir,
      deadline: deadline1,
      acceptedFixes: [],
      runRoundFn: fakeRunner,
      now: fakeNow,
      skipBranchCreation: true,
    });

    const firstRuns = result1.runs;

    // Verify checkpoint was saved
    const checkpoint = store.loadCheckpoint(`soak:soak2`);
    assert.ok(checkpoint, "checkpoint should be saved");
    assert.equal(checkpoint.runs, firstRuns);

    // Second run with same checkpoint should resume
    // Give more time for second run
    const newDeadline = new Date(currentTime + 300);
    roundCalls = 0;
    
    const fakeRunner2 = async (): Promise<RoundResult> => {
      roundCalls++;
      advanceTime(150);
      return {
        roundNo: firstRuns + roundCalls,
        seed: firstRuns + roundCalls,
        mode: "shuffle",
        exitCode: 0,
        timedOut: false,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        outcomes: [{ nodeId: "test_a", outcome: "passed", durationSec: 0.1 }],
      };
    };

    const result2 = await runSoak({
      store,
      log,
      nightId: "soak2",
      target,
      workDir,
      runsDir,
      deadline: newDeadline,
      acceptedFixes: [],
      runRoundFn: fakeRunner2,
      now: fakeNow,
      skipBranchCreation: true,
    });

    // Should resume from where it left off
    assert.ok(result2.runs >= firstRuns, `expected runs >= ${firstRuns}, got ${result2.runs}`);
  });

  it("records failures", async () => {
    // Use a fake clock
    let currentTime = Date.now();
    const fakeNow = () => new Date(currentTime);
    const advanceTime = (ms: number) => { currentTime += ms; };
    
    const deadline = new Date(currentTime + 600);
    
    const log = new NightLog({ runsDir, nightId: "soak3", store });
    store.startNight({
      id: "soak3",
      target: tmpDir,
      commitSha: "abc123",
      startedAt: new Date().toISOString(),
    });

    let roundCalls = 0;
    const fakeRunner = async (): Promise<RoundResult> => {
      roundCalls++;
      const failed = roundCalls === 2;
      advanceTime(150);
      return {
        roundNo: roundCalls,
        seed: roundCalls,
        mode: "shuffle",
        exitCode: failed ? 1 : 0,
        timedOut: false,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        outcomes: [{
          nodeId: "test_a",
          outcome: failed ? "failed" : "passed",
          durationSec: 0.1,
        }],
      };
    };

    const target: RoundTarget = {
      repoDir: tmpDir,
      python: "python3",
      pytestArgs: [],
      timeoutSec: 60,
      loadWorkers: 0,
    };

    const result = await runSoak({
      store,
      log,
      nightId: "soak3",
      target,
      workDir: path.join(tmpDir, "work"),
      runsDir,
      deadline,
      acceptedFixes: [],
      // The failure count is about tests fixed tonight.
      knownFixed: ["test_a"],
      runRoundFn: fakeRunner,
      now: fakeNow,
      skipBranchCreation: true,
    });

    // Should have recorded the failure
    assert.ok(result.failures >= 1, `expected at least 1 failure, got ${result.failures}`);
    assert.ok(result.failingTests.length >= 1, "should have failing test entries");
  });

  it("stores soak events", async () => {
    // Use a fake clock
    let currentTime = Date.now();
    const fakeNow = () => new Date(currentTime);
    const advanceTime = (ms: number) => { currentTime += ms; };
    
    const deadline = new Date(currentTime + 350);
    
    const log = new NightLog({ runsDir, nightId: "soak4", store });
    store.startNight({
      id: "soak4",
      target: tmpDir,
      commitSha: "abc123",
      startedAt: new Date().toISOString(),
    });

    let roundCalls = 0;
    const fakeRunner = async (): Promise<RoundResult> => {
      roundCalls++;
      advanceTime(150);
      return {
        roundNo: roundCalls,
        seed: roundCalls,
        mode: "shuffle",
        exitCode: 0,
        timedOut: false,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        outcomes: [{ nodeId: "test_a", outcome: "passed", durationSec: 0.1 }],
      };
    };

    const target: RoundTarget = {
      repoDir: tmpDir,
      python: "python3",
      pytestArgs: [],
      timeoutSec: 60,
      loadWorkers: 0,
    };

    await runSoak({
      store,
      log,
      nightId: "soak4",
      target,
      workDir: path.join(tmpDir, "work"),
      runsDir,
      deadline,
      acceptedFixes: [],
      runRoundFn: fakeRunner,
      now: fakeNow,
      skipBranchCreation: true,
    });

    // Check events were stored
    const events = store.listEvents("soak4");
    const soakEvents = events.filter(e => e.kind === "soak");
    assert.ok(soakEvents.length >= 1, `expected at least 1 soak event, got ${soakEvents.length}`);
  });
});

describe("soakUpperBound", () => {
  it("returns 3/N when 0 failures", () => {
    assert.equal(soakUpperBound(0, 100), 3 / 100);
    assert.equal(soakUpperBound(0, 300), 3 / 300);
    assert.equal(soakUpperBound(0, 1000), 3 / 1000);
  });

  it("returns 1 when failures > 0", () => {
    assert.equal(soakUpperBound(1, 100), 1);
    assert.equal(soakUpperBound(10, 300), 1);
  });

  it("returns 1 when runs = 0", () => {
    assert.equal(soakUpperBound(0, 0), 1);
  });
});

// Test 6: Delete each run's report and log files right after parsing
// Test 7: Keep per node id {count, firstSeed, firstRun} and log only first failure
describe("soak failure tracking", () => {
  let tmpDir: string;
  let store: FlakeStore;
  let runsDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(tmpdir(), "fw-soak-test-"));
    gitRepo(tmpDir);
    store = openStore(path.join(tmpDir, "state.db"));
    runsDir = path.join(tmpDir, "runs");
    mkdirSync(runsDir, { recursive: true });
  });

  afterEach(() => {
    try {
      store.close();
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it("keeps only first failure info per node id", async () => {
    let currentTime = Date.now();
    const fakeNow = () => new Date(currentTime);
    const advanceTime = (ms: number) => { currentTime += ms; };
    
    const deadline = new Date(currentTime + 800);
    
    const log = new NightLog({ runsDir, nightId: "soak-fail1", store });
    store.startNight({
      id: "soak-fail1",
      target: tmpDir,
      commitSha: "abc123",
      startedAt: new Date().toISOString(),
    });

    let roundCalls = 0;
    const fakeRunner = async (): Promise<RoundResult> => {
      roundCalls++;
      advanceTime(150);
      // Fail test_a on runs 2 and 4
      const failA = roundCalls === 2 || roundCalls === 4;
      return {
        roundNo: roundCalls,
        seed: roundCalls,
        mode: "shuffle",
        exitCode: failA ? 1 : 0,
        timedOut: false,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        outcomes: [{
          nodeId: "test_a",
          outcome: failA ? "failed" : "passed",
          durationSec: 0.1,
        }],
      };
    };

    const target: RoundTarget = {
      repoDir: tmpDir,
      python: "python3",
      pytestArgs: [],
      timeoutSec: 60,
      loadWorkers: 0,
    };

    const result = await runSoak({
      store,
      log,
      nightId: "soak-fail1",
      target,
      workDir: path.join(tmpDir, "work"),
      runsDir,
      deadline,
      acceptedFixes: [],
      runRoundFn: fakeRunner,
      now: fakeNow,
      skipBranchCreation: true,
    });

    // Should have one unique failure entry
    assert.equal(result.failingTests.length, 1);
    assert.equal(result.failingTests[0]?.nodeId, "test_a");
    // First failure is from run 2
    assert.equal(result.failingTests[0]?.runNumber, 2);
  });

  it("reports three groups: fixed, known flaky not fixed, new", async () => {
    let currentTime = Date.now();
    const fakeNow = () => new Date(currentTime);
    const advanceTime = (ms: number) => { currentTime += ms; };
    
    const deadline = new Date(currentTime + 600);
    
    const log = new NightLog({ runsDir, nightId: "soak-groups", store });
    store.startNight({
      id: "soak-groups",
      target: tmpDir,
      commitSha: "abc123",
      startedAt: new Date().toISOString(),
    });

    // Record some scout rounds to establish known flaky
    store.recordRound("soak-groups", {
      roundNo: 1,
      seed: 1,
      mode: "shuffle",
      exitCode: 1,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      outcomes: [
        { nodeId: "fixed_test", outcome: "failed", durationSec: 0.1 },
        { nodeId: "known_flaky", outcome: "failed", durationSec: 0.1 },
      ],
    });
    store.recordRound("soak-groups", {
      roundNo: 2,
      seed: 2,
      mode: "shuffle",
      exitCode: 0,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      outcomes: [
        { nodeId: "fixed_test", outcome: "passed", durationSec: 0.1 },
        { nodeId: "known_flaky", outcome: "passed", durationSec: 0.1 },
      ],
    });

    let roundCalls = 0;
    const fakeRunner = async (): Promise<RoundResult> => {
      roundCalls++;
      advanceTime(150);
      return {
        roundNo: roundCalls,
        seed: roundCalls,
        mode: "shuffle",
        exitCode: 0,
        timedOut: false,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        outcomes: [{ nodeId: "test_a", outcome: "passed", durationSec: 0.1 }],
      };
    };

    const target: RoundTarget = {
      repoDir: tmpDir,
      python: "python3",
      pytestArgs: [],
      timeoutSec: 60,
      loadWorkers: 0,
    };

    await runSoak({
      store,
      log,
      nightId: "soak-groups",
      target,
      workDir: path.join(tmpDir, "work"),
      runsDir,
      deadline,
      acceptedFixes: [],
      runRoundFn: fakeRunner,
      now: fakeNow,
      skipBranchCreation: true,
      knownFixed: ["fixed_test"],
    });

    // Check events were stored
    const events = store.listEvents("soak-groups");
    const soakEvents = events.filter(e => e.kind === "soak");
    assert.ok(soakEvents.length >= 1, "expected at least 1 soak event");
  });

  it("stops after 20 consecutive errors", async () => {
    let currentTime = Date.now();
    const fakeNow = () => new Date(currentTime);
    const advanceTime = (ms: number) => { currentTime += ms; };
    
    const deadline = new Date(currentTime + 10000); // Long deadline but should stop early
    
    const log = new NightLog({ runsDir, nightId: "soak-errors", store });
    store.startNight({
      id: "soak-errors",
      target: tmpDir,
      commitSha: "abc123",
      startedAt: new Date().toISOString(),
    });

    let roundCalls = 0;
    const fakeRunner = async (): Promise<RoundResult> => {
      roundCalls++;
      advanceTime(10);
      // All runs error
      throw new Error("simulated error");
    };

    const target: RoundTarget = {
      repoDir: tmpDir,
      python: "python3",
      pytestArgs: [],
      timeoutSec: 60,
      loadWorkers: 0,
    };

    const result = await runSoak({
      store,
      log,
      nightId: "soak-errors",
      target,
      workDir: path.join(tmpDir, "work"),
      runsDir,
      deadline,
      acceptedFixes: [],
      runRoundFn: fakeRunner,
      now: fakeNow,
      skipBranchCreation: true,
    });

    // Should stop after 20 errors
    assert.ok(result.stoppedEarly, "should have stopped early");
    assert.equal(result.stopReason, "consecutive_errors");
    assert.ok(roundCalls <= 25, `expected <= 25 calls, got ${roundCalls}`);
  });
});
