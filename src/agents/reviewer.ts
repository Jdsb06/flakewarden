import { ChatCompletionsCompatibleProvider, runAgent, tool, type AgentRunResult } from "@future-agi/omega-core";
import type { Diagnosis } from "../diagnose/diagnose.ts";
import type { VerifyResult } from "../verify/verify.ts";

export interface ReviewerResult {
  verdict: "approve" | "reject";
  reasons: string[];
}

export interface SonarReport {
  status: string;
  issues: Array<{ key: string; message: string; severity: string }>;
}

export interface ReviewerDeps {
  provider?: { baseUrl: string; apiKeyEnv: string; model: string };
  nodeId: string;
  diagnosis: Diagnosis;
  diff: string;
  verification: VerifyResult;
  sonar?: SonarReport;
  runAgentFn?: typeof runAgent;
}

/**
 * Run an Omega reviewer agent to approve or reject a fix.
 * The reviewer can only veto: it runs after guard and verify passed.
 */
export async function reviewFix(deps: ReviewerDeps): Promise<ReviewerResult> {
  const { provider, nodeId, diagnosis, diff, verification, sonar, runAgentFn } = deps;

  // Default: no reviewer configured means approve (backward compatible)
  if (!provider) {
    return { verdict: "approve", reasons: ["reviewer not configured"] };
  }

  const apiKey = process.env[provider.apiKeyEnv];
  if (!apiKey) {
    return { verdict: "reject", reasons: ["reviewer API key not set"] };
  }

  // Create the model provider
  const modelProvider = new ChatCompletionsCompatibleProvider({
    id: "mantle:" + provider.model,
    model: provider.model,
    baseUrl: provider.baseUrl,
    apiKey,
  });

  let verdict: "approve" | "reject" | null = null;
  const reasons: string[] = [];

  const tools = [
    tool({
      name: "read_diff",
      description: "Read the diff of the fix",
      inputSchema: {},
      execute: async () => {
        return { diff };
      },
    }),
    tool({
      name: "read_verification",
      description: "Read the verification result",
      inputSchema: {},
      execute: async () => {
        return {
          runs: verification.runs,
          failures: verification.failures,
          fullSuiteOk: verification.fullSuiteOk,
          reasons: verification.reasons,
        };
      },
    }),
    tool({
      name: "read_sonar_report",
      description: "Read the SonarQube analysis result",
      inputSchema: {},
      execute: async () => {
        if (!sonar) {
          return { status: "not_configured", issues: [] };
        }
        return { status: sonar.status, issues: sonar.issues };
      },
    }),
    tool({
      name: "submit_verdict",
      description: "Submit the verdict: approve or reject the fix",
      inputSchema: { verdict: "string", reasons: "array" },
      execute: async (input: { verdict: string; reasons: string[] }) => {
        if (input.verdict !== "approve" && input.verdict !== "reject") {
          return { error: "verdict must be 'approve' or 'reject'" };
        }
        verdict = input.verdict;
        reasons.push(...[input.reasons ?? []].flat().map(String));
        return { received: true };
      },
    }),
  ];

  const instructions = `You are a code reviewer for flaky test fixes.

Your job: Judge whether the diff fixes the root cause (shared state leaking between tests) rather than hiding it.

Rules:
- REJECT fixes that add retries, sleeps, skips, xfail markers, or weakened assertions
- REJECT fixes that contain unrelated changes unrelated to the flake
- REJECT if verification failures > 0
- REJECT if SonarQube gate is not OK
- APPROVE only if the fix addresses the root cause and verification passed

The verdict is taken ONLY from your submit_verdict call. If you don't call it, the fix is rejected.

Context:
- Flaky test: ${nodeId}
- Diagnosis: ${diagnosis.cause} - ${diagnosis.summary}
- Polluters: ${diagnosis.polluters.length > 0 ? diagnosis.polluters.join(", ") : "none"}

Use the tools to examine the diff, verification result, and SonarQube report, then submit your verdict.`;

  const input = {
    nodeId,
    diagnosisCause: diagnosis.cause,
    verifyFailures: verification.failures,
    verifyRuns: verification.runs,
    sonarStatus: sonar?.status ?? "not_configured",
  };

  const runner = runAgentFn ?? runAgent;
  // A model or network failure is retried, and never counts as approval.
  for (let attempt = 1; verdict === null; attempt++) {
    try {
      await runner(
        {
          name: "Fix reviewer",
          instructions,
          model: modelProvider.id,
          tools,
        },
        // Omega takes the user turn as text.
        JSON.stringify(input),
        { providers: [modelProvider] }
      );
      break;
    } catch (e) {
      if (attempt === 3) {
        return { verdict: "reject", reasons: [`reviewer unavailable: ${String(e).slice(0, 200)}`] };
      }
    }
  }

  // No verdict submitted = reject
  if (verdict === null) {
    return { verdict: "reject", reasons: ["reviewer gave no verdict"] };
  }

  return { verdict, reasons };
}
