import * as fs from "node:fs";
import * as path from "node:path";
import type { Diagnosis } from "../diagnose/diagnose.ts";
import type { RunCommandResult } from "../scout/process.ts";

export interface FixerResult {
  status: "completed" | "failed" | "rate-limited";
  sessionId?: string;
  error?: string;
  resultPath?: string;
}

export interface FixerDeps {
  worktreeDir: string;
  pythonPath: string;
  nodeId: string;
  diagnosis: Diagnosis;
  feedback?: string;
  sessionId?: string;
  tirionBin: string;
  provider?: string;
  model?: string;
  timeoutSec: number;
  logDir: string;
  attempt: number;
  runCommandFn?: (opts: {
    cmd: string;
    args: string[];
    cwd: string;
    env: NodeJS.ProcessEnv;
    timeoutSec: number;
    stdoutPath?: string;
  }) => Promise<RunCommandResult>;
}

/**
 * Run Tirion to fix a flaky test.
 * Writes prompt to <logDir>/fix-<slug>-<attempt>.prompt.md
 * Returns result JSON path on success.
 */
export async function runFixer(deps: FixerDeps): Promise<FixerResult> {
  const {
    worktreeDir,
    nodeId,
    diagnosis,
    feedback,
    sessionId,
    tirionBin,
    provider,
    model,
    timeoutSec,
    logDir,
    attempt,
    runCommandFn,
  } = deps;

  // Ensure log dir exists
  fs.mkdirSync(logDir, { recursive: true });

  // Generate slug from nodeId
  const slug = nodeId.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");

  // Write prompt file
  const promptPath = path.join(logDir, `fix-${slug}-${attempt}.prompt.md`);
  const promptContent = formatPrompt(nodeId, diagnosis, feedback);
  fs.writeFileSync(promptPath, promptContent, "utf-8");

  // Result json path
  const resultPath = path.join(logDir, `fix-${slug}-${attempt}.result.json`);

  // Build command line
  const args = [
    "--prompt",
    `@${promptPath}`,
    "--mode",
    "build",
    "--access",
    "workspace",
    "--format",
    "result-json",
    "--timeout",
    String(timeoutSec),
  ];

  if (provider) {
    args.push("--build-provider-profile", provider);
  }
  if (model) {
    args.push("--build-base-model", model);
  }
  if (sessionId) {
    args.push("--resume", sessionId);
  }

  const runCmd =
    runCommandFn ??
    (async (opts) => {
      const { spawn } = await import("node:child_process");
      const { createWriteStream } = await import("node:fs");
      return new Promise<RunCommandResult>((resolve) => {
        const proc = spawn(opts.cmd, opts.args, {
          cwd: opts.cwd,
          env: { ...process.env, ...opts.env },
          detached: true,
          stdio: ["ignore", "pipe", "pipe"],
        });
        const stdoutStream = createWriteStream(resultPath, { flags: "w" });
        proc.stdout.pipe(stdoutStream);
        proc.stderr.pipe(stdoutStream);

        const timeout = setTimeout(() => {
          try {
            process.kill(-proc.pid, "SIGKILL");
          } catch {}
        }, opts.timeoutSec * 1000);

        const start = Date.now();
        proc.on("exit", (code, signal) => {
          clearTimeout(timeout);
          stdoutStream.end();
          resolve({
            exitCode: code,
            signal: signal,
            timedOut: false,
            durationSec: (Date.now() - start) / 1000,
          });
        });
        proc.on("error", () => {
          clearTimeout(timeout);
          stdoutStream.end();
          resolve({
            exitCode: null,
            signal: "ERROR",
            timedOut: false,
            durationSec: (Date.now() - start) / 1000,
          });
        });
      });
    });

  const result = await runCmd({
    cmd: tirionBin,
    args,
    cwd: worktreeDir,
    env: process.env,
    timeoutSec,
    stdoutPath: resultPath,
  });

  // Check for rate-limit (exit code 75 or error message)
  if (result.exitCode === 75) {
    return { status: "rate-limited", resultPath };
  }

  // Parse result json for rate-limit hints
  try {
    if (fs.existsSync(resultPath)) {
      const resultContent = fs.readFileSync(resultPath, "utf-8");
      if (
        resultContent.includes("429") ||
        /rate.?limit|quota/i.test(resultContent)
      ) {
        return { status: "rate-limited", resultPath };
      }

      // Try to extract sessionId from result
      const parsed = JSON.parse(resultContent);
      const newSessionId = parsed.sessionId ?? parsed.session_id;

      if (result.exitCode === 0) {
        return { status: "completed", sessionId: newSessionId, resultPath };
      }
    }
  } catch {
    // ignore parse errors
  }

  if (result.exitCode !== 0) {
    return {
      status: "failed",
      error: `Tirion exited with code ${result.exitCode}`,
      resultPath,
    };
  }

  return { status: "completed", resultPath };
}

function formatPrompt(
  nodeId: string,
  diagnosis: Diagnosis,
  feedback?: string
): string {
  const lines: string[] = [];

  lines.push(`# Fix flaky test: ${nodeId}`);
  lines.push("");
  lines.push("## Failure");
  lines.push(`Test: \`${nodeId}\``);
  lines.push("");

  lines.push("## Diagnosis");
  lines.push(`- **Cause**: ${diagnosis.cause}`);
  if (diagnosis.polluters.length > 0) {
    lines.push(`- **Polluter(s)**: ${diagnosis.polluters.map((p) => `\`${p}\``).join(", ")}`);
  }
  lines.push(`- **Summary**: ${diagnosis.summary}`);
  lines.push("");

  lines.push("## Reproduction");
  lines.push("Run this command to reproduce the failure:");
  lines.push("```bash");
  lines.push(diagnosis.reproCommand);
  lines.push("```");
  lines.push("");

  if (feedback) {
    lines.push("## Previous attempt feedback");
    lines.push(feedback);
    lines.push("");
  }

  lines.push("## Rules");
  lines.push("- Fix the root cause in the test or product code");
  lines.push("- Do NOT add retries, sleeps, skips, or xfail markers");
  lines.push("- Keep the diff small and focused");
  lines.push("- Run the reproduction command before finishing to verify the fix works");
  lines.push("");

  return lines.join("\n");
}
