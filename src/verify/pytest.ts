import { runCommand } from "../scout/process.ts";
import { startCpuLoad } from "../scout/load.ts";
import { parseReportLog } from "../scout/reportlog.ts";
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";

export interface RunPytestResult {
  failed: Set<string>;
  passed: Set<string>;
  exitCode: number | null;
  timedOut: boolean;
}

export interface RunPytestOpts {
  load?: boolean;
  seedless?: boolean;
  shuffle?: boolean;
  seed?: number;
}

export interface RunPytestDeps {
  pythonPath: string;
  worktreeDir: string;
  loadWorkers?: number;
  timeoutSec?: number;
}

/**
 * Run pytest with report-log output.
 * Default implementation that actually runs pytest.
 */
export async function runPytest(
  nodeIds: string[],
  opts: RunPytestOpts,
  deps: RunPytestDeps
): Promise<RunPytestResult> {
  const { pythonPath, worktreeDir, loadWorkers = 0, timeoutSec = 300 } = deps;
  
  const tmpDir = mkdtempSync(join(tmpdir(), "verify-"));
  const reportLogPath = join(tmpDir, "report.jsonl");
  const stdoutLogPath = join(tmpDir, "pytest.log");

  try {
    const args = [
      "-m",
      "pytest",
      "-q",
      "-p",
      "no:cacheprovider",
      "-o",
      "addopts=",
      `--report-log=${reportLogPath}`,
    ];

    // Handle shuffle/seedless
    if (opts.shuffle && !opts.seedless) {
      args.push("-p", "randomly");
      if (opts.seed !== undefined) {
        args.push(`--randomly-seed=${opts.seed}`);
      }
    } else {
      // Default: seedless mode
      args.push("-p", "no:randomly");
    }

    // Add node IDs at the end
    args.push(...nodeIds);

    const cmdOpts = {
      cmd: pythonPath,
      args,
      cwd: worktreeDir,
      env: { PYTHONPATH: worktreeDir },
      timeoutSec,
      stdoutPath: stdoutLogPath,
    };

    let loader: ReturnType<typeof startCpuLoad> | null = null;
    let result;

    if (opts.load && loadWorkers > 0) {
      loader = startCpuLoad(loadWorkers);
    }

    try {
      result = await runCommand(cmdOpts);
    } finally {
      if (loader) await loader.stop();
    }

    let failed = new Set<string>();
    let passed = new Set<string>();

    if (existsSync(reportLogPath)) {
      const data = readFileSync(reportLogPath, "utf8");
      if (/\S/.test(data)) {
        const outcomes = parseReportLog(data);
        for (const o of outcomes) {
          if (o.outcome === "passed") passed.add(o.nodeId);
          else if (o.outcome === "failed" || o.outcome === "error") failed.add(o.nodeId);
        }
      }
    }

    return {
      failed,
      passed,
      exitCode: result.exitCode,
      timedOut: result.timedOut,
    };
  } finally {
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}
