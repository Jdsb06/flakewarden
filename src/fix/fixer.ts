import { sanitizeSlug } from "./workspace.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Diagnosis } from "../diagnose/diagnose.ts";
import type { RunCommandResult } from "../scout/process.ts";

export interface FixerResult {
  status: "completed" | "failed" | "rate-limited" | "infrastructure-error";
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
  investigation?: {
    rootCause: string;
    evidence: string[];
    suggestedFix: string;
    confidence: string;
  };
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
    investigation,
    runCommandFn,
  } = deps;

  // Ensure log dir exists
  fs.mkdirSync(logDir, { recursive: true });

  // Generate slug from nodeId
  const slug = sanitizeSlug(nodeId);

  // Write prompt file
  const promptPath = path.join(logDir, `fix-${slug}-${attempt}.prompt.md`);
  const promptContent = formatPrompt(nodeId, diagnosis, worktreeDir, feedback, investigation);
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
        // stderr goes to its own file so the result file stays valid JSON.
        const stdoutStream = createWriteStream(resultPath, { flags: "w" });
        const stderrStream = createWriteStream(`${resultPath}.stderr.log`, { flags: "w" });
        proc.stdout.pipe(stdoutStream);
        proc.stderr.pipe(stderrStream);
        let timedOut = false;

        const timeout = setTimeout(() => {
          timedOut = true;
          try {
            process.kill(-proc.pid, "SIGKILL");
          } catch {}
        }, opts.timeoutSec * 1000);

        const start = Date.now();
        // "close" fires after stdio is drained; "exit" can leave the file half written.
        proc.on("close", (code, signal) => {
          clearTimeout(timeout);
          stderrStream.end();
          stdoutStream.end(() =>
            resolve({
              exitCode: code,
              signal: signal,
              timedOut,
              durationSec: (Date.now() - start) / 1000,
            }),
          );
        });
        proc.on("error", (err) => {
          clearTimeout(timeout);
          stderrStream.end(`could not start tirion: ${err.message}\n`);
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

  // Tirion's result JSON carries the session id and, on failure, the reason.
  let sessionIdOut: string | undefined;
  let reason = "";
  try {
    const raw = fs.readFileSync(resultPath, "utf-8");
    reason = raw.trim(); // a crash may print plain text instead of JSON
    const parsed = JSON.parse(raw.slice(raw.indexOf("{")));
    sessionIdOut = parsed.sessionId ?? parsed.session_id;
    reason = String(parsed.error ?? "");
  } catch {
    // Not JSON; the plain text and the exit code decide.
  }

  if (result.exitCode === 0) {
    return { status: "completed", sessionId: sessionIdOut, resultPath };
  }
  // Only the error text: token counts in a result can contain "429".
  if (/\b429\b|rate.?limit|quota/i.test(reason)) {
    return { status: "rate-limited", sessionId: sessionIdOut, resultPath };
  }
  // Infrastructure failures (401, network errors, provider failures) - not counted as attempt
  // Only considered infrastructure error if no result file or clearly a network/auth error
  const isInfrastructureError =
    /\b401\b|provider request failed|network error|connection refused|stream error|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|certificate|SSL|TLS/i.test(reason);
  if (isInfrastructureError) {
    return {
      status: "infrastructure-error",
      sessionId: sessionIdOut,
      error: `Infrastructure failure: ${reason.slice(0, 400) || "provider/network error"}`,
      resultPath,
    };
  }
  if (result.timedOut) reason = `timed out after ${timeoutSec}s. ${reason}`;
  return {
    status: "failed",
    sessionId: sessionIdOut,
    error: `Tirion exited with code ${result.exitCode}: ${reason.slice(0, 400) || "no reason reported"}`,
    resultPath,
  };
}

function formatPrompt(
  nodeId: string,
  diagnosis: Diagnosis,
  worktreeDir: string,
  feedback?: string,
  investigation?: { rootCause: string; evidence: string[]; suggestedFix: string; confidence: string }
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
  lines.push(reproInWorktree(diagnosis.reproCommand, worktreeDir));
  lines.push("```");
  lines.push("");

  if (feedback) {
    lines.push("## Previous attempt feedback");
    lines.push(feedback);
    lines.push("");
  }

  if (investigation) {
    lines.push("## Investigator's hypothesis (check it before relying on it)");
    lines.push(`- **Root cause**: ${investigation.rootCause}`);
    lines.push(`- **Confidence**: ${investigation.confidence}`);
    if (investigation.evidence.length > 0) {
      lines.push("- **Evidence**:");
      for (const e of investigation.evidence) {
        lines.push(`  - \`${e}\``);
      }
    }
    lines.push(`- **Suggested fix**: ${investigation.suggestedFix}`);
    lines.push("");
  }

  lines.push("## Rules");
  lines.push("- Your current directory is a private copy of the repository. Edit and run only there.");
  lines.push("- Do not commit, switch branches or reset. Leave your change uncommitted.");
  lines.push("- Fix the root cause in the test or product code");
  lines.push("- Do NOT add retries, sleeps, skips, or xfail markers");
  lines.push("- Keep the diff small and focused");
  lines.push("- Run the reproduction command before finishing to verify the fix works");
  lines.push("");

  return lines.join("\n");
}

/**
 * The diagnosis was made in the original checkout. Point its command at the fix
 * worktree, or the agent tests the unfixed code and never sees its own change.
 * The interpreter path stays; PYTHONPATH makes imports resolve to the worktree.
 */
export function reproInWorktree(command: string, worktreeDir: string): string {
  const dir = `'${worktreeDir.replaceAll("'", `'\\''`)}'`;
  return command.replace(/^cd ('(?:[^']|'\\'')*'|\S+) && /, () => `cd ${dir} && PYTHONPATH=${dir} `);
}
