import { ChatCompletionsCompatibleProvider, runAgent, tool } from "@future-agi/omega-core";
import * as fs from "node:fs";
import * as path from "node:path";
import { runPytest, type RunPytestResult } from "../verify/pytest.ts";
import { recallFixes, type FixLesson } from "./memory.ts";
import type { Diagnosis } from "../diagnose/diagnose.ts";

export interface Investigation {
  rootCause: string;
  evidence: string[];
  suggestedFix: string;
  confidence: "low" | "medium" | "high";
  experiments: number;
  /** Past fixes the agent was shown from memory. */
  recalled: number;
}

export interface InvestigatorDeps {
  provider?: { baseUrl: string; apiKeyEnv: string; model: string };
  nodeId: string;
  diagnosis: Diagnosis;
  worktreeDir: string;
  pythonPath: string;
  stateDir: string;
  target: string;
  runAgentFn?: typeof runAgent;
  runPytestFn?: typeof runPytest;
  /** Told why a try ended without findings, for the night log. */
  onNote?: (message: string) => void;
}

/**
 * Run an Omega investigator agent to hypothesize about root cause.
 * The investigator runs experiments (tests) to validate hypotheses.
 */
export async function investigate(deps: InvestigatorDeps): Promise<Investigation | undefined> {
  const { provider, nodeId, diagnosis, worktreeDir, pythonPath, stateDir, target, runAgentFn } = deps;

  // Default: no investigator configured means no investigation (backward compatible)
  if (!provider) {
    return undefined;
  }

  const apiKey = process.env[provider.apiKeyEnv];
  if (!apiKey) {
    return undefined;
  }

  const absWorktree = path.resolve(worktreeDir);

  // Create the model provider
  const modelProvider = new ChatCompletionsCompatibleProvider({
    id: "mantle:" + provider.model,
    model: provider.model,
    baseUrl: provider.baseUrl,
    apiKey,
  });

  // Test runs made by this investigation
  let experimentCount = 0;
  let recalled = 0;

  let result: Investigation | undefined;

  // Abort signal for bounded execution (8 minutes per investigation)
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8 * 60_000);
  const signal = controller.signal;

  // The real file behind a repository path, or null when it is missing, lies
  // outside the repository (also through a symlink) or is an environment file.
  const resolveInRepo = (p: string): string | null => {
    try {
      const real = fs.realpathSync(path.resolve(absWorktree, p));
      const relative = path.relative(fs.realpathSync(absWorktree), real);
      const base = path.basename(real);
      const outside = relative === "" || relative.startsWith("..") || path.isAbsolute(relative);
      return outside || base === ".env" || base.startsWith(".env.") ? null : real;
    } catch {
      return null;
    }
  };

  // Helper to find Python files for search
  const findPythonFiles = (dir: string): string[] => {
    const files: string[] = [];
    const skip = new Set([".venv", ".git", "node_modules", "__pycache__"]);
    const walk = (d: string) => {
      try {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
          if (skip.has(entry.name)) continue;
          const full = path.join(d, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else if (entry.isFile() && entry.name.endsWith(".py")) {
            files.push(path.relative(absWorktree, full));
          }
        }
      } catch {}
    };
    walk(dir);
    return files;
  };

  const tools = [
    tool({
      name: "read_file",
      description: "Read a file from the repository. At most 200 lines per call.",
      inputSchema: { path: "string", startLine: { type: "number", optional: true }, endLine: { type: "number", optional: true } },
      execute: async (input: { path: string; startLine?: number; endLine?: number }) => {
        const fullPath = resolveInRepo(input.path);
        if (!fullPath) {
          return { error: "refusing: the path escapes the repository (also through a symlink), is a .env file or does not exist" };
        }

        try {
          const content = fs.readFileSync(fullPath, "utf-8");
          const lines = content.split("\n");
          const start = Math.max(1, input.startLine ?? 1);
          const end = Math.min(lines.length, input.endLine ?? start + 199);
          const slice = lines.slice(start - 1, end);
          return { content: slice.join("\n"), startLine: start, endLine: end, totalLines: lines.length };
        } catch (e) {
          return { error: `read failed: ${e}` };
        }
      },
    }),

    tool({
      name: "search_code",
      description: "Search for text in Python files. At most 40 hits.",
      inputSchema: { text: "string" },
      execute: async (input: { text: string }) => {
        const hits: string[] = [];
        const text = input.text ?? "";
        if (!text) return { hits: [] };

        try {
          const pyFiles = findPythonFiles(absWorktree);
          for (const relPath of pyFiles) {
            if (hits.length >= 40) break;
            try {
              const content = fs.readFileSync(path.join(absWorktree, relPath), "utf-8");
              const lines = content.split("\n");
              for (let i = 0; i < lines.length && hits.length < 40; i++) {
                if (lines[i].includes(text)) {
                  hits.push(`${relPath}:${i + 1}: ${lines[i].trim().slice(0, 80)}`);
                }
              }
            } catch {}
          }
          return { hits };
        } catch {
          return { hits: [] };
        }
      },
    }),

    tool({
      name: "run_tests",
      description: "Run pytest node IDs to test hypotheses. Refuse IDs starting with '-'. At most 8 calls, at most 200 IDs per call.",
      inputSchema: { nodeIds: { type: "array", items: "string" } },
      execute: async (input: { nodeIds: string[] }) => {
        const ids = input.nodeIds ?? [];
        if (ids.length > 200) {
          return { error: "too many node IDs (max 200)" };
        }
        // Refuse IDs starting with '-'
        for (const id of ids) {
          if (id.startsWith("-")) {
            return { error: "refusing node ID that starts with '-'" };
          }
        }
        if (ids.length === 0) {
          return { error: "no node IDs provided" };
        }
        if (experimentCount >= 8) {
          return { error: "maximum 8 test runs reached for this investigation" };
        }
        experimentCount++;

        try {
          const runPytestFn = deps.runPytestFn ?? runPytest;
          const result = await runPytestFn(ids, { seedless: true }, {
            pythonPath,
            worktreeDir: absWorktree,
            timeoutSec: 120,
          });

          const failed = [...result.failed];
          const passed = [...result.passed];

          // Build output summary
          const lines: string[] = [
            `Ran ${ids.length} test(s), ${result.timedOut ? "timed out" : `exit code ${result.exitCode}`}`,
            `Passed: ${passed.length}`,
            `Failed: ${failed.length}`,
          ];
          if (failed.length > 0) {
            lines.push("Failed tests:", ...failed.slice(0, 10).map((id) => `  ${id}`));
            if (failed.length > 10) lines.push(`  ... and ${failed.length - 10} more`);
          }

          return {
            passed: passed,
            failed: failed,
            summary: lines.join("\n"),
          };
        } catch (e) {
          return { error: `run_tests failed: ${e}` };
        }
      },
    }),

    tool({
      name: "recall_past_fixes",
      description: "Recall past fix lessons for similar issues.",
      inputSchema: {},
      execute: async () => {
        try {
          const lessons = await recallFixes(stateDir, target, {
            nodeId,
            polluters: diagnosis.polluters,
          });
          recalled = lessons.length;
          return {
            lessons: lessons.map((l: FixLesson) => ({
              test: l.nodeId,
              cause: l.cause,
              polluters: l.polluters,
              rootCause: l.rootCause,
              files: l.files,
            })),
          };
        } catch {
          return { lessons: [] };
        }
      },
    }),

    tool({
      name: "submit_findings",
      description: "Submit investigation findings. Only way results are recorded.",
      inputSchema: {
        rootCause: "string",
        evidence: { type: "array", items: "string" },
        suggestedFix: "string",
        confidence: "string",
      },
      execute: async (input: {
        rootCause: string;
        evidence: string[];
        suggestedFix: string;
        confidence: string;
      }) => {
        if (experimentCount === 0) {
          return { error: "must run at least one test before submitting findings" };
        }

        // Validate confidence
        const validConfidence = ["low", "medium", "high"] as const;
        const conf = validConfidence.includes(input.confidence as any)
          ? input.confidence as typeof validConfidence[number]
          : "low";

        // Validate evidence entries point to existing files:line
        const validEvidence: string[] = [];
        for (const entry of input.evidence ?? []) {
          // Format: path:line or just path
          const match = entry.match(/^([^:]+)(?::(\d+))?$/);
          if (match) {
            const filePath = match[1];
            const lineNum = match[2] ? Number.parseInt(match[2], 10) : undefined;
            const full = resolveInRepo(filePath);
            if (full) {
              try {
                const lineCount = fs.readFileSync(full, "utf-8").split("\n").length;
                if (lineNum === undefined || (lineNum >= 1 && lineNum <= lineCount)) {
                  validEvidence.push(entry);
                }
              } catch {
                // a directory or unreadable file is not evidence
              }
            }
          }
        }

        result = {
          rootCause: input.rootCause ?? "",
          evidence: validEvidence,
          suggestedFix: input.suggestedFix ?? "",
          confidence: conf,
          experiments: experimentCount,
          recalled,
        };

        return { received: true };
      },
    }),
  ];

  const instructions = `You are a flaky test investigator. Your job is to find the root cause of test flakiness.

## Your task
1. Read the test code and related files to understand the test
2. Form a hypothesis about what shared state leaks or what varies
3. TEST your hypothesis using run_tests:
   - Run the victim test alone
   - Run polluters then victim (for order-dependent)
   - Run under various conditions
4. Only after testing, submit your findings

## Rules
- You MUST call run_tests to validate your hypothesis before submitting
- Maximum 8 calls to run_tests
- Use read_file and search_code to understand the code
- Check recall_past_fixes for similar issues
- Only call submit_findings after you have evidence from tests

## Context
- Victim test: ${nodeId}
- Diagnosis: ${diagnosis.cause}
- Polluters: ${diagnosis.polluters.length > 0 ? diagnosis.polluters.join(", ") : "none"}
- Summary: ${diagnosis.summary}

The tests should be run in isolation in your workspace.
`;

  const input = {
    nodeId,
    cause: diagnosis.cause,
    polluters: diagnosis.polluters,
    summary: diagnosis.summary,
    reproCommand: diagnosis.reproCommand,
  };

  const runner = runAgentFn ?? runAgent;

  // A model that stops without submitting, or a failed call, gets one more try.
  try {
    for (let attempt = 1; attempt <= 2 && !result && !signal.aborted; attempt++) {
      try {
        await runner(
          {
            name: "Investigator",
            instructions:
              attempt === 1
                ? instructions
                : `${instructions}\nYour previous try ended without findings. Run at least one test, then call submit_findings.`,
            model: modelProvider.id,
            tools,
          },
          JSON.stringify(input),
          {
            providers: [modelProvider],
            signal,
            maxToolCalls: 40,
          }
        );
        if (!result) deps.onNote?.(`try ${attempt} ended without submitting findings`);
      } catch (e) {
        deps.onNote?.(`try ${attempt} failed: ${String(e instanceof Error ? e.message : e).slice(0, 200)}`);
      }
    }
  } finally {
    clearTimeout(timeoutId);
  }

  return result;
}
