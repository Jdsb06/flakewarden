import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { investigate, type Investigation } from "../src/agents/investigator.ts";
import { rememberFix, recallFixes } from "../src/agents/memory.ts";
import { runFixer } from "../src/fix/fixer.ts";
import type { Diagnosis } from "../src/diagnose/diagnose.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";

const fakeDiagnosis: Diagnosis = {
  nodeId: "test_x::test_flaky",
  cause: "order-dependent",
  polluters: ["test_x::test_polluter"],
  summary: "polluter sets shared state",
  reproCommand: "pytest test_x::test_polluter test_x::test_flaky",
  evidence: {
    aloneRuns: 5,
    aloneFailures: 0,
    prefixRuns: 1,
    prefixFailures: 1,
    loadRuns: 0,
    loadFailures: 0,
  },
};

describe("investigator tools", () => {
  it("refuses path escapes", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "inv-"));
    fs.mkdirSync(path.join(tmpDir, "safe"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "safe", "test.py"), "def test_x(): pass\n");

    try {
      let readFileResult: unknown;

      await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
        // @ts-ignore - fake runAgent
        runAgentFn: async (agentDef) => {
          const readTool = agentDef.tools?.find((t: any) => t.name === "read_file");
          if (readTool) {
            // Test path escape
            readFileResult = await readTool.execute({ path: "../etc/passwd" });
            // Test absolute path
            const absResult = await readTool.execute({ path: "/etc/passwd" });
            readFileResult = { escaped: readFileResult, absolute: absResult };
          }
        },
      });

      assert.ok(readFileResult?.escaped?.error?.includes("escapes") || readFileResult?.escaped?.error?.includes("invalid"));
      assert.ok(readFileResult?.absolute?.error?.includes("escapes") || readFileResult?.absolute?.error?.includes("invalid"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  });

  it("refuses .env and .env.* files", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "inv-"));
    fs.writeFileSync(path.join(tmpDir, ".env"), "SECRET=123\n");
    fs.writeFileSync(path.join(tmpDir, ".env.local"), "SECRET=456\n");

    try {
      let readFileResult: unknown;

      await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
        // @ts-ignore - fake runAgent
        runAgentFn: async (agentDef) => {
          const readTool = agentDef.tools?.find((t: any) => t.name === "read_file");
          if (readTool) {
            // Test .env
            const envResult = await readTool.execute({ path: ".env" });
            // Test .env.local
            const envLocalResult = await readTool.execute({ path: ".env.local" });
            readFileResult = { env: envResult, envLocal: envLocalResult };
          }
        },
      });

      assert.ok(readFileResult?.env?.error?.includes(".env") || readFileResult?.env?.error?.includes("refusing"));
      assert.ok(readFileResult?.envLocal?.error?.includes(".env") || readFileResult?.envLocal?.error?.includes("refusing"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  });

  it("refuses symlinks that escape repository", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "inv-"));
    const outsideDir = fs.mkdtempSync(path.join(tmpdir(), "outside-"));
    
    fs.writeFileSync(path.join(outsideDir, "secret.txt"), "secret\n");
    fs.mkdirSync(path.join(tmpDir, "safe"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "safe", "test.py"), "def test_x(): pass\n");
    
    // Create symlink pointing outside
    try {
      fs.symlinkSync(path.join(outsideDir, "secret.txt"), path.join(tmpDir, "safe", "link.txt"));
    } catch {
      // Symlinks may not be supported on all platforms
    }

    try {
      let readFileResult: unknown;

      await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
        // @ts-ignore - fake runAgent
        runAgentFn: async (agentDef) => {
          const readTool = agentDef.tools?.find((t: any) => t.name === "read_file");
          if (readTool) {
            readFileResult = await readTool.execute({ path: "safe/link.txt" });
          }
        },
      });

      // If symlinks are supported, should refuse
      if (fs.existsSync(path.join(tmpDir, "safe", "link.txt"))) {
        assert.ok(readFileResult?.error?.includes("escapes") || readFileResult?.error?.includes("symlink"));
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      fs.rmSync(outsideDir, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  });

  it("search_code finds lines", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "inv-"));
    fs.mkdirSync(path.join(tmpDir, "subdir"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "test.py"), "def test_x():\n    assert True  # marker\n");
    fs.writeFileSync(path.join(tmpDir, "subdir", "other.py"), "# no marker here\n");

    try {
      let result: unknown;

      await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
        // @ts-ignore - fake runAgent
        runAgentFn: async (agentDef) => {
          const searchTool = agentDef.tools?.find((t: any) => t.name === "search_code");
          if (searchTool) {
            result = await searchTool.execute({ text: "marker" });
          }
        },
      });

      assert.ok(Array.isArray(result?.hits));
      assert.ok(result?.hits.some((h: string) => h.includes("test.py") && h.includes("marker")));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  });

  it("drops bogus evidence", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "inv-"));
    fs.writeFileSync(path.join(tmpDir, "real.py"), "def test_x(): pass\n");

    try {
      const result = await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
        // @ts-ignore - fake runAgent
        runAgentFn: async (agentDef) => {
          const runTool = agentDef.tools?.find((t: any) => t.name === "run_tests");
          const submitTool = agentDef.tools?.find((t: any) => t.name === "submit_findings");
          if (runTool && submitTool) {
            await runTool.execute({ nodeIds: ["test_x"] });
            await submitTool.execute({
              rootCause: "test hypothesis",
              evidence: ["real.py:1", "bogus.py:1", "real.py:999"],
              suggestedFix: "fix it",
              confidence: "medium",
            });
          }
        },
      });

      // Only real.py:1 should survive
      assert.deepEqual(result?.evidence, ["real.py:1"]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  });

  it("returns undefined when no submit", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "inv-"));

    try {
      const result = await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
        // @ts-ignore - fake runAgent that does nothing
        runAgentFn: async () => {
          // No submit
        },
      });

      assert.equal(result, undefined);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  });

  it("requires investigation to investigate", async () => {
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "inv-"));

    try {
      // No provider
      const result = await investigate({
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
      });

      assert.equal(result, undefined);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("investigator limits (task 09b)", () => {
  it("refuses 9th run_tests call", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "inv-"));
    fs.writeFileSync(path.join(tmpDir, "test.py"), "def test_x(): pass\n");

    try {
      let runResults: unknown[] = [];

      await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
        // @ts-ignore - fake runAgent
        runAgentFn: async (agentDef) => {
          const runTool = agentDef.tools?.find((t: any) => t.name === "run_tests");
          if (runTool) {
            // Call 9 times
            for (let i = 0; i < 9; i++) {
              const result = await runTool.execute({ nodeIds: ["test_x"] });
              runResults.push(result);
            }
          }
        },
      });

      // 9th call should error
      assert.ok(runResults[8]?.error?.includes("8"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  });

  it("submit_findings returns error if no test run", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "inv-"));

    try {
      let submitResult: unknown;

      await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
        // @ts-ignore - fake runAgent
        runAgentFn: async (agentDef) => {
          const submitTool = agentDef.tools?.find((t: any) => t.name === "submit_findings");
          if (submitTool) {
            // Submit without running tests
            submitResult = await submitTool.execute({
              rootCause: "test hypothesis",
              evidence: [],
              suggestedFix: "fix it",
              confidence: "medium",
            });
          }
        },
      });

      assert.ok(submitResult?.error?.includes("test"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  });

  it("count is local to one investigation (not module-level)", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "inv-"));
    fs.writeFileSync(path.join(tmpDir, "test.py"), "def test_x(): pass\n");

    try {
      // First investigation with 5 calls
      let runResults1: unknown[] = [];
      await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_1",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
        // @ts-ignore
        runAgentFn: async (agentDef) => {
          const runTool = agentDef.tools?.find((t: any) => t.name === "run_tests");
          if (runTool) {
            for (let i = 0; i < 5; i++) {
              const result = await runTool.execute({ nodeIds: ["test_x"] });
              runResults1.push(result);
            }
          }
        },
      });

      // Second investigation should start fresh, not fail on 4th call
      let runResults2: unknown[] = [];
      await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_2",
        diagnosis: fakeDiagnosis,
        worktreeDir: tmpDir,
        pythonPath: "python3",
        stateDir: tmpDir,
        target: tmpDir,
        // @ts-ignore
        runAgentFn: async (agentDef) => {
          const runTool = agentDef.tools?.find((t: any) => t.name === "run_tests");
          if (runTool) {
            for (let i = 0; i < 5; i++) {
              const result = await runTool.execute({ nodeIds: ["test_x"] });
              runResults2.push(result);
            }
          }
        },
      });

      // Second investigation: first 5 calls should succeed
      assert.ok(!runResults2[4]?.error);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  });
});

describe("memory with FileMemoryStore (task 09b)", () => {
  it("round-trips and ranks with omega-memory", async () => {
    const stateDir = fs.mkdtempSync(path.join(tmpdir(), "mem-"));

    try {
      await rememberFix(stateDir, {
        target: "repo1",
        nodeId: "test_a",
        nightId: "night-1",
        cause: "order-dependent",
        polluters: ["test_poll"],
        rootCause: "shared state in module X",
        files: ["x.py"],
      });

      await rememberFix(stateDir, {
        target: "repo1",
        nodeId: "test_b",
        nightId: "night-1",
        cause: "order-dependent",
        polluters: ["test_poll"],
        rootCause: "another root cause",
        files: ["y.py"],
      });

      // Same test should rank highest
      const byTest = await recallFixes(stateDir, "repo1", { nodeId: "test_a" });
      assert.ok(byTest.length > 0);
      assert.equal(byTest[0].nodeId, "test_a");

      // Same polluter should rank second
      const byPolluter = await recallFixes(stateDir, "repo1", { polluters: ["test_poll"] });
      assert.ok(byPolluter.length > 0);
    } finally {
      fs.rmSync(stateDir, { recursive: true, force: true });
    }
  });

  it("handles missing state directory", async () => {
    const stateDir = path.join(tmpdir(), "nonexistent-mem-" + Date.now());

    // Should not crash
    const fixes = await recallFixes(stateDir, "repo1", { nodeId: "test_x" });
    assert.deepEqual(fixes, []);
  });

  it("handles corrupt memory file gracefully", async () => {
    const stateDir = fs.mkdtempSync(path.join(tmpdir(), "mem-"));
    const memoryFile = path.join(stateDir, "investigator-memory.json");
    
    // Write corrupt JSON
    fs.writeFileSync(memoryFile, "not valid json {{{");

    try {
      // Should not crash, return empty
      const fixes = await recallFixes(stateDir, "repo1", { nodeId: "test_x" });
      assert.deepEqual(fixes, []);
    } finally {
      fs.rmSync(stateDir, { recursive: true, force: true });
    }
  });
});

describe("fixer prompt with investigation", () => {
  it("includes hypothesis in prompt", async () => {
    const tmpDir = fs.mkdtempSync(path.join(tmpdir(), "fixer-"));
    const logDir = path.join(tmpDir, "logs");
    fs.mkdirSync(logDir, { recursive: true });

    try {
      await runFixer({
        worktreeDir: tmpDir,
        pythonPath: "python3",
        nodeId: "test_x::test_flaky",
        diagnosis: fakeDiagnosis,
        tirionBin: "echo",
        timeoutSec: 10,
        logDir,
        attempt: 1,
        investigation: {
          rootCause: "Shared state leaks between tests via global variable X",
          evidence: ["test.py:10", "module.py:5"],
          suggestedFix: "Reset global in fixture",
          confidence: "high",
        },
      });

      // Read the generated prompt file
      const promptPath = path.join(logDir, "fix-test_x-test_flaky-1.prompt.md");
      assert.ok(fs.existsSync(promptPath), "prompt file should exist");
      const prompt = fs.readFileSync(promptPath, "utf-8");

      // Check for hypothesis section
      assert.ok(prompt.includes("Investigator's hypothesis"), "prompt should contain hypothesis header");
      assert.ok(prompt.includes("Shared state leaks"), "prompt should contain root cause");
      assert.ok(prompt.includes("high"), "prompt should contain confidence");
      assert.ok(prompt.includes("test.py:10"), "prompt should contain evidence");
      assert.ok(prompt.includes("Reset global"), "prompt should contain suggested fix");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// Real pytest test (requires FLAKEWARDEN_TEST_PYTHON)
describe("run_tests with real pytest", { skip: !process.env.FLAKEWARDEN_TEST_PYTHON }, () => {
  it("shows order dependence", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const pythonPath = process.env.FLAKEWARDEN_TEST_PYTHON!;
    const testDir = path.join(import.meta.dirname, "fixtures", "order-test");
    if (!fs.existsSync(testDir)) {
      // Skip if fixture doesn't exist
      return;
    }

    try {
      let result: unknown;

      await investigate({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_INV_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: testDir,
        pythonPath,
        stateDir: testDir,
        target: testDir,
        // @ts-ignore
        runAgentFn: async (agentDef) => {
          const runTool = agentDef.tools?.find((t: any) => t.name === "run_tests");
          if (runTool) {
            // Run polluter then victim
            result = await runTool.execute({ nodeIds: ["test_polluter", "test_victim"] });
          }
        },
      });

      assert.ok(Array.isArray(result?.failed));
      assert.ok(Array.isArray(result?.passed));
    } finally {
      delete process.env.TEST_INV_KEY;
    }
  });
});

describe("investigator containment", () => {
  it("refuses a symlink to .env, a sibling directory and a 9th run", async () => {
    process.env.TEST_INV_KEY = "test-key";
    const root = fs.mkdtempSync(path.join(tmpdir(), "inv-"));
    const repo = path.join(root, "repo");
    fs.mkdirSync(repo);
    fs.mkdirSync(path.join(root, "repo-other"));
    fs.writeFileSync(path.join(root, "repo-other", "x.py"), "SECRET = 1\n");
    fs.writeFileSync(path.join(repo, ".env"), "SECRET=1\n");
    fs.symlinkSync(path.join(repo, ".env"), path.join(repo, "settings.py"));
    fs.symlinkSync(path.join(root, "repo-other"), path.join(repo, "linked"));
    const seen: any[] = [];
    let ran = 0;
    try {
      await investigate({
        provider: { baseUrl: "https://example.com", apiKeyEnv: "TEST_INV_KEY", model: "m" },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: repo,
        pythonPath: "python3",
        stateDir: root,
        target: repo,
        runPytestFn: async () => {
          ran++;
          return { failed: new Set<string>(), passed: new Set(["t"]), exitCode: 0, timedOut: false };
        },
        // @ts-ignore - fake runAgent
        runAgentFn: async (agent) => {
          const call = (name: string, input: unknown) => agent.tools.find((t: any) => t.name === name).execute(input);
          seen.push(await call("read_file", { path: "settings.py" }));
          seen.push(await call("read_file", { path: "linked/x.py" }));
          seen.push(await call("read_file", { path: "../repo-other/x.py" }));
          for (let i = 0; i < 9; i++) seen.push(await call("run_tests", { nodeIds: ["t"] }));
        },
      });
      for (const refused of seen.slice(0, 3)) assert.ok(refused.error, JSON.stringify(refused));
      assert.equal(ran, 8);
      assert.ok(seen.at(-1).error);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  });
});

describe("investigator retries", () => {
  const investigateWith = async (submitOnTry: number) => {
    process.env.TEST_INV_KEY = "test-key";
    const repo = fs.mkdtempSync(path.join(tmpdir(), "inv-"));
    const notes: string[] = [];
    let tries = 0;
    try {
      const result = await investigate({
        provider: { baseUrl: "https://example.com", apiKeyEnv: "TEST_INV_KEY", model: "m" },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        worktreeDir: repo,
        pythonPath: "python3",
        stateDir: repo,
        target: repo,
        onNote: (message) => notes.push(message),
        runPytestFn: async () => ({ failed: new Set<string>(), passed: new Set(["t"]), exitCode: 0, timedOut: false }),
        // @ts-ignore - fake runAgent
        runAgentFn: async (agent) => {
          tries++;
          if (tries < submitOnTry) return;
          const call = (name: string, input: unknown) => agent.tools.find((t: any) => t.name === name).execute(input);
          await call("run_tests", { nodeIds: ["t"] });
          await call("submit_findings", { rootCause: "leak", evidence: [], suggestedFix: "restore", confidence: "high" });
        },
      });
      return { result, tries, notes };
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
      delete process.env.TEST_INV_KEY;
    }
  };

  it("tries once more when the agent stops without submitting", async () => {
    const { result, tries, notes } = await investigateWith(2);
    assert.equal(result?.rootCause, "leak");
    assert.equal(tries, 2);
    assert.match(notes[0], /without submitting/);
  });

  it("gives up after the second try", async () => {
    const { result, tries, notes } = await investigateWith(9);
    assert.equal(result, undefined);
    assert.equal(tries, 2);
    assert.equal(notes.length, 2);
  });
});
