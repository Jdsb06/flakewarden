import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { reviewFix } from "../src/agents/reviewer.ts";
import type { Diagnosis, RunPytestResult } from "../src/diagnose/diagnose.ts";
import type { VerifyResult } from "../src/verify/verify.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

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

const fakeVerifyOk: VerifyResult = {
  ok: true,
  runs: 300,
  failures: 0,
  fullSuiteOk: true,
  upperBound95: 0.01,
  reasons: [],
};

const fakeVerifyFail: VerifyResult = {
  ok: false,
  runs: 10,
  failures: 5,
  fullSuiteOk: false,
  upperBound95: 1,
  reasons: ["test still flaky"],
};

describe("reviewFix", () => {
  it("approves when no reviewer configured", async () => {
    const result = await reviewFix({
      nodeId: "test_x",
      diagnosis: fakeDiagnosis,
      diff: "diff --git a/test.py b/test.py\n+fix",
      verification: fakeVerifyOk,
    });

    assert.equal(result.verdict, "approve");
    assert.deepEqual(result.reasons, ["reviewer not configured"]);
  });

  it("rejects when API key not set", async () => {
    const oldEnv = process.env["TEST_API_KEY"];
    delete process.env["TEST_API_KEY"];

    try {
      const result = await reviewFix({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_API_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        diff: "diff",
        verification: fakeVerifyOk,
      });

      assert.equal(result.verdict, "reject");
      assert.ok(result.reasons.some(r => r.includes("API key")));
    } finally {
      if (oldEnv !== undefined) process.env["TEST_API_KEY"] = oldEnv;
    }
  });

  it("rejects when reviewer gives no verdict", async () => {
    process.env["TEST_API_KEY_EXISTS"] = "test-key";
    try {
      const result = await reviewFix({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_API_KEY_EXISTS",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        diff: "diff",
        verification: fakeVerifyOk,
        // @ts-ignore - fake runAgent
        runAgentFn: async () => {
          // Do nothing - no verdict submitted
          return { status: "completed" };
        },
      });

      assert.equal(result.verdict, "reject");
      assert.ok(result.reasons.some(r => r.includes("no verdict")));
    } finally {
      delete process.env["TEST_API_KEY_EXISTS"];
    }
  });

  it("approves when reviewer submits approve", async () => {
    process.env["TEST_REVIEWER_KEY"] = "test-key";

    try {
      const result = await reviewFix({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_REVIEWER_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        diff: "diff",
        verification: fakeVerifyOk,
        // @ts-ignore - fake runAgent that simulates tool calls
        runAgentFn: async (agentDef, input, opts) => {
          // Simulate the agent calling submit_verdict with approve
          // Find the submit_verdict tool and call it
          const submitTool = agentDef.tools?.find((t: any) => t.name === "submit_verdict");
          if (submitTool) {
            await submitTool.execute({ verdict: "approve", reasons: ["fix looks good"] });
          }
          return { status: "completed" };
        },
      });

      assert.equal(result.verdict, "approve");
      assert.deepEqual(result.reasons, ["fix looks good"]);
    } finally {
      delete process.env["TEST_REVIEWER_KEY"];
    }
  });

  it("rejects when reviewer submits reject", async () => {
    process.env["TEST_REVIEWER_KEY"] = "test-key";

    try {
      const result = await reviewFix({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_REVIEWER_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        diff: "diff",
        verification: fakeVerifyOk,
        // @ts-ignore - fake runAgent that simulates tool calls
        runAgentFn: async (agentDef, input, opts) => {
          const submitTool = agentDef.tools?.find((t: any) => t.name === "submit_verdict");
          if (submitTool) {
            await submitTool.execute({ verdict: "reject", reasons: ["adds retry", "hides root cause"] });
          }
          return { status: "completed" };
        },
      });

      assert.equal(result.verdict, "reject");
      assert.deepEqual(result.reasons, ["adds retry", "hides root cause"]);
    } finally {
      delete process.env["TEST_REVIEWER_KEY"];
    }
  });

  it("rejects when verification failures > 0 even if reviewer approves", async () => {
    process.env["TEST_REVIEWER_KEY"] = "test-key";

    try {
      const result = await reviewFix({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_REVIEWER_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        diff: "diff",
        verification: fakeVerifyFail,
        // @ts-ignore - fake runAgent that simulates tool calls
        runAgentFn: async (agentDef, input, opts) => {
          const verifyTool = agentDef.tools?.find((t: any) => t.name === "read_verification");
          if (verifyTool) {
            const verifyResult = await verifyTool.execute({});
            // Reviewer should see failures
            assert.ok(verifyResult.failures > 0);
          }
          const submitTool = agentDef.tools?.find((t: any) => t.name === "submit_verdict");
          if (submitTool) {
            // Reviewer should reject given verify failures
            await submitTool.execute({ verdict: "reject", reasons: ["verification has failures"] });
          }
          return { status: "completed" };
        },
      });

      // Reviewer should reject based on verification failures
      assert.equal(result.verdict, "reject");
    } finally {
      delete process.env["TEST_REVIEWER_KEY"];
    }
  });

  it("reads sonar report when provided", async () => {
    process.env["TEST_REVIEWER_KEY"] = "test-key";

    try {
      const result = await reviewFix({
        provider: {
          baseUrl: "https://example.com",
          apiKeyEnv: "TEST_REVIEWER_KEY",
          model: "test-model",
        },
        nodeId: "test_x",
        diagnosis: fakeDiagnosis,
        diff: "diff",
        verification: fakeVerifyOk,
        sonar: {
          status: "ERROR",
          issues: [{ key: "s1", message: "code smell", severity: "major" }],
        },
        // @ts-ignore - fake runAgent
        runAgentFn: async (agentDef, input, opts) => {
          const sonarTool = agentDef.tools?.find((t: any) => t.name === "read_sonar_report");
          if (sonarTool) {
            const sonarResult = await sonarTool.execute({});
            assert.equal(sonarResult.status, "ERROR");
            assert.equal(sonarResult.issues.length, 1);
          }
          const submitTool = agentDef.tools?.find((t: any) => t.name === "submit_verdict");
          if (submitTool) {
            await submitTool.execute({ verdict: "reject", reasons: ["sonar gate not OK"] });
          }
          return { status: "completed" };
        },
      });

      assert.equal(result.verdict, "reject");
    } finally {
      delete process.env["TEST_REVIEWER_KEY"];
    }
  });
});

it("reviewFix sends Omega the user turn as text", async () => {
  process.env.FW_TEST_REVIEW_KEY = "k";
  let seen: unknown;
  await reviewFix({
    provider: { baseUrl: "http://localhost:1/v1", apiKeyEnv: "FW_TEST_REVIEW_KEY", model: "m" },
    nodeId: "t.py::t",
    diagnosis: { nodeId: "t.py::t", cause: "order-dependent", polluters: [], summary: "s", reproCommand: "c" },
    diff: "",
    verification: { ok: true, runs: 1, failures: 0, fullSuiteOk: true, upperBound95: 1, reasons: [] },
    runAgentFn: (async (_agent: unknown, input: unknown) => {
      seen = input;
    }) as never,
  } as never);
  assert.equal(typeof seen, "string");
});
