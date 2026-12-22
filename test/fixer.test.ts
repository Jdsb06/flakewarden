import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reproInWorktree, runFixer, type FixerResult } from "../src/fix/fixer.ts";
import type { RunCommandResult } from "../src/scout/process.ts";
import type { Diagnosis } from "../src/diagnose/diagnose.ts";
import * as fs from "node:fs";
import * as path from "node:path";

describe("runFixer", () => {
  // Create temporary log directory for tests
  let tempDir: string;

  beforeEach(() => {
    tempDir = `/tmp/flakewarden-test-fixer-${Date.now()}`;
    fs.rmSync(tempDir, { recursive: true, force: true });
    fs.mkdirSync(tempDir, { recursive: true });
  });

  it("writes prompt file and result on success", async () => {
    const diagnosis: Diagnosis = {
      cause: "order-dependent",
      polluters: ["test_a"],
      summary: "test_a pollutes state for test_b",
      reproCommand: "pytest test_a test_b -p no:randomly -o addopts=",
    };

    const logDir = path.join(tempDir, "logs");
    const mockRunCommand = async (opts: {
      cmd: string;
      args: string[];
      cwd: string;
      env: NodeJS.ProcessEnv;
      timeoutSec: number;
      stdoutPath?: string;
    }): Promise<RunCommandResult> => {
      // Write a mock result JSON
      const result = JSON.stringify({ sessionId: "test-session-123", status: "success" });
      // Write to where runFixer expects it
      const resultPath = path.join(logDir, "fix-test_file.py__test_b-1.result.json");
      fs.mkdirSync(logDir, { recursive: true });
      fs.writeFileSync(resultPath, result, "utf-8");
      return { exitCode: 0, signal: null, timedOut: false, durationSec: 10 };
    };

    const result = await runFixer({
      worktreeDir: tempDir,
      pythonPath: "python3",
      nodeId: "test_file.py::test_b",
      diagnosis,
      tirionBin: "tirion",
      timeoutSec: 600,
      logDir,
      attempt: 1,
      runCommandFn: mockRunCommand,
    });

    assert.equal(result.status, "completed");
    assert.ok(result.resultPath);

    // Check prompt file was created (it's written before the fixed call)
    // Note: slug becomes 'test_file-py-test_b' (non-alphanumerics become -)
    const promptFile = path.join(logDir, "fix-test_file-py-test_b-1.prompt.md");
    assert.ok(fs.existsSync(promptFile), `Expected prompt file at ${promptFile}`);
  });

  it("detects rate-limit from exit code 75", async () => {
    const diagnosis: Diagnosis = {
      cause: "timing-dependent",
      polluters: [],
      summary: "test fails under load",
      reproCommand: "pytest test_c",
    };

    const mockRunCommand = async (): Promise<RunCommandResult> => {
      return { exitCode: 75, signal: null, timedOut: false, durationSec: 5 };
    };

    const result = await runFixer({
      worktreeDir: tempDir,
      pythonPath: "python3",
      nodeId: "test_c",
      diagnosis,
      tirionBin: "tirion",
      timeoutSec: 600,
      logDir: tempDir,
      attempt: 1,
      runCommandFn: mockRunCommand,
    });

    assert.equal(result.status, "rate-limited");
  });

  it("detects rate-limit from 429 in output", async () => {
    const diagnosis: Diagnosis = {
      cause: "nondeterministic",
      polluters: [],
      summary: "test uses random",
      reproCommand: "pytest test_d",
    };

    const mockRunCommand = async (): Promise<RunCommandResult> => {
      return { exitCode: 1, signal: null, timedOut: false, durationSec: 5 };
    };

    const logDir = path.join(tempDir, "logs2");
    const fixturePath = path.join(logDir, "fix-test_d-1.result.json");
    
    // Pre-create the result file with 429 content before runFixer writes over it
    const result = await runFixer({
      worktreeDir: tempDir,
      pythonPath: "python3",
      nodeId: "test_d",
      diagnosis,
      tirionBin: "tirion",
      timeoutSec: 600,
      logDir,
      attempt: 1,
      runCommandFn: async () => {
        // Simulate Tirion writing 429 to result file
        fs.mkdirSync(logDir, { recursive: true });
        fs.writeFileSync(fixturePath, "Error: 429 Too Many Requests", "utf-8");
        return { exitCode: 1, signal: null, timedOut: false, durationSec: 5 };
      },
    });

    assert.equal(result.status, "rate-limited");
  });

  it("detects rate-limit from quota message", async () => {
    const diagnosis: Diagnosis = {
      cause: "timing",
      polluters: [],
      summary: "interval assertion",
      reproCommand: "pytest test_e",
    };

    const mockRunCommand = async (): Promise<RunCommandResult> => {
      return { exitCode: 1, signal: null, timedOut: false, durationSec: 5 };
    };

    const resultPath = path.join(tempDir, "fix-test_e-1.result.json");
    // Write before running to trigger quota detection
    fs.writeFileSync(resultPath, "quota exceeded", "utf-8");

    const result = await runFixer({
      worktreeDir: tempDir,
      pythonPath: "python3",
      nodeId: "test_e",
      diagnosis,
      tirionBin: "tirion",
      timeoutSec: 600,
      logDir: tempDir,
      attempt: 1,
      runCommandFn: mockRunCommand,
    });

    assert.equal(result.status, "rate-limited");
  });

  it("returns failed status on non-zero exit without rate-limit", async () => {
    const diagnosis: Diagnosis = {
      cause: "state-leak",
      polluters: ["another_test"],
      summary: "state leak",
      reproCommand: "pytest test_f",
    };

    const mockRunCommand = async (): Promise<RunCommandResult> => {
      return { exitCode: 1, signal: null, timedOut: false, durationSec: 5 };
    };

    const result = await runFixer({
      worktreeDir: tempDir,
      pythonPath: "python3",
      nodeId: "test_f",
      diagnosis,
      tirionBin: "tirion",
      timeoutSec: 600,
      logDir: tempDir,
      attempt: 1,
      runCommandFn: mockRunCommand,
    });

    assert.equal(result.status, "failed");
    assert.ok(result.error);
  });

  it("passes --resume flag when sessionId provided", async () => {
    const diagnosis: Diagnosis = {
      cause: "order",
      polluters: [],
      summary: "order",
      reproCommand: "pytest test_g",
    };

    let capturedArgs: string[] = [];
    const mockRunCommand = async (opts: {
      cmd: string;
      args: string[];
      cwd: string;
      env: NodeJS.ProcessEnv;
      timeoutSec: number;
    }): Promise<RunCommandResult> => {
      capturedArgs = opts.args;
      return { exitCode: 0, signal: null, timedOut: false, durationSec: 5 };
    };

    await runFixer({
      worktreeDir: tempDir,
      pythonPath: "python3",
      nodeId: "test_g",
      diagnosis,
      sessionId: "existing-session-456",
      tirionBin: "tirion",
      timeoutSec: 600,
      logDir: tempDir,
      attempt: 2,
      runCommandFn: mockRunCommand,
    });

    assert.ok(capturedArgs.includes("--resume"));
    assert.ok(capturedArgs.includes("existing-session-456"));
  });

  it("passes provider and model flags when given", async () => {
    const diagnosis: Diagnosis = {
      cause: "timing",
      polluters: [],
      summary: "timing",
      reproCommand: "pytest test_h",
    };

    let capturedArgs: string[] = [];
    const mockRunCommand = async (opts: {
      cmd: string;
      args: string[];
      cwd: string;
      env: NodeJS.ProcessEnv;
      timeoutSec: number;
    }): Promise<RunCommandResult> => {
      capturedArgs = opts.args;
      return { exitCode: 0, signal: null, timedOut: false, durationSec: 5 };
    };

    await runFixer({
      worktreeDir: tempDir,
      pythonPath: "python3",
      nodeId: "test_h",
      diagnosis,
      tirionBin: "tirion",
      provider: "mantle",
      model: "zai.glm-5",
      timeoutSec: 600,
      logDir: tempDir,
      attempt: 1,
      runCommandFn: mockRunCommand,
    });

    assert.ok(capturedArgs.includes("--build-provider-profile"));
    assert.ok(capturedArgs.includes("mantle"));
    assert.ok(capturedArgs.includes("--build-base-model"));
    assert.ok(capturedArgs.includes("zai.glm-5"));
  });
});

function beforeEach(fn: () => void) {
  // Called at suite start
  fn();
}

function afterEach(fn: () => void) {
  // Node test runner doesn't have afterEach - cleanup handled in tests
}

it("points the reproduction command at the fix worktree", () => {
  const cmd = "cd '/repo/knack' && '/repo/knack/.venv/bin/python' -m pytest 'tests/a.py::t'";
  assert.equal(
    reproInWorktree(cmd, "/work/tree"),
    "cd '/work/tree' && PYTHONPATH='/work/tree' '/repo/knack/.venv/bin/python' -m pytest 'tests/a.py::t'",
  );
});
