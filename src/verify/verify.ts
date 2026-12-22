import type { Diagnosis, RunPytestResult } from "../diagnose/diagnose.ts";
import { checkDiff } from "../fix/guard.ts";
import { collectDiff } from "../fix/workspace.ts";
import { runPytest } from "./pytest.ts";
import type { TestOutcome } from "../scout/reportlog.ts";
import { parseReportLog } from "../scout/reportlog.ts";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export interface VerifyResult {
  ok: boolean;
  runs: number;
  failures: number;
  fullSuiteOk: boolean;
  upperBound95: number;
  reasons: string[];
  diffStat?: { files: number; added: number; removed: number };
  branch?: string;
}

export interface VerifyDeps {
  repoDir: string;
  worktreeDir: string;
  pythonPath: string;
  nodeId: string;
  diagnosis: Diagnosis;
  baseCommit: string;
  knownFlaky?: string[];
  loadWorkers?: number;
  runs?: number;
  workDir: string;
  timeoutSec?: number;
  /** For "is it already fixed?": the diff was guarded when it was accepted. */
  skipGuard?: boolean;
}

/**
 * Verify a fix by:
 * 1. Checking diff passes guard
 * 2. Rerunning under perturbation (runs times split repro/shuffle)
 * 3. Running full suite in default and shuffled order
 */
export async function verifyFix(deps: VerifyDeps): Promise<VerifyResult> {
  const {
    repoDir,
    worktreeDir,
    pythonPath,
    nodeId,
    diagnosis,
    baseCommit,
    knownFlaky = [],
    loadWorkers = 0,
    runs = 300,
    workDir,
    timeoutSec = 300,
    skipGuard = false,
  } = deps;

  const reasons: string[] = [];

  // Step 1: Check diff
  const { diff, files } = collectDiff(worktreeDir, baseCommit);
  const diffCheck = checkDiff(diff, files);
  if (!skipGuard && !diffCheck.ok) {
    return {
      ok: false,
      runs: 0,
      failures: 0,
      fullSuiteOk: false,
      upperBound95: 1,
      reasons: diffCheck.reasons,
    };
  }

  // Count diff stats
  const diffLines = diff.split("\n");
  let addedLines = 0;
  let removedLines = 0;
  for (const line of diffLines) {
    if (line.startsWith("+") && !line.startsWith("+++")) addedLines++;
    if (line.startsWith("-") && !line.startsWith("---")) removedLines++;
  }
  const diffStat = { files: files.length, added: addedLines, removed: removedLines };

  // Get branch name from worktree
  let branch = "";
  try {
    const { execFileSync } = await import("node:child_process");
    branch = execFileSync("git", ["-C", worktreeDir, "branch", "--show-current"], {
      encoding: "utf-8",
    }).trim();
  } catch {}

  // Step 2: Rerun under perturbation
  // Split runs: first half reproducing order, second half shuffled full suite
  const halfRuns = Math.floor(runs / 2);
  let failures = 0;
  let actualRuns = 0;

  const runPytestDeps = {
    pythonPath,
    worktreeDir,
    loadWorkers,
    timeoutSec,
  };

  // First half: reproducing order (polluters + victim)
  if (diagnosis.cause === "order-dependent" && diagnosis.polluters.length > 0) {
    const testOrder = [...diagnosis.polluters, nodeId];
    for (let i = 0; i < halfRuns && failures === 0; i++) {
      actualRuns++;
      try {
        const result = await runPytest(testOrder, { seedless: true }, runPytestDeps);
        
        // Timed out or no report = failure
        if (result.timedOut) {
          failures++;
          reasons.push(`Run ${i + 1} (reproducing order) timed out`);
          break;
        }
        if (result.passed.size === 0 && result.failed.size === 0) {
          failures++;
          reasons.push(`Run ${i + 1} (reproducing order) no report`);
          break;
        }
        if (result.failed.has(nodeId)) {
          failures++;
          reasons.push(`Run ${i + 1} (reproducing order) failed`);
          break;
        }
        // Victim not appearing is a failure
        if (!result.passed.has(nodeId) && !result.failed.has(nodeId)) {
          failures++;
          reasons.push(`Run ${i + 1} (reproducing order) victim not found`);
          break;
        }
      } catch (e) {
        failures++;
        reasons.push(`Run ${i + 1} exception: ${e}`);
        break;
      }
    }
  } else {
    // Non-order-dependent: just run victim alone for first half
    for (let i = 0; i < halfRuns && failures === 0; i++) {
      actualRuns++;
      try {
        const result = await runPytest([nodeId], { seedless: true }, runPytestDeps);
        
        if (result.timedOut) {
          failures++;
          reasons.push(`Run ${i + 1} timed out`);
          break;
        }
        if (result.passed.size === 0 && result.failed.size === 0) {
          failures++;
          reasons.push(`Run ${i + 1} no report`);
          break;
        }
        if (result.failed.has(nodeId)) {
          failures++;
          reasons.push(`Run ${i + 1} failed`);
          break;
        }
        if (!result.passed.has(nodeId) && !result.failed.has(nodeId)) {
          failures++;
          reasons.push(`Run ${i + 1} victim not found`);
          break;
        }
      } catch (e) {
        failures++;
        reasons.push(`Run ${i + 1} exception: ${e}`);
        break;
      }
    }
  }

  // Second half: shuffled full suite (if no failures so far)
  if (failures === 0) {
    for (let i = 0; i < halfRuns && failures === 0; i++) {
      actualRuns++;
      const seed = i + 1;
      // Every 3rd run under CPU load
      const useLoad = (i % 3) === 2;
      
      try {
        const result = await runPytest([], { shuffle: true, seed }, {
          ...runPytestDeps,
          loadWorkers: useLoad ? loadWorkers : 0,
        });
        
        if (result.timedOut) {
          failures++;
          reasons.push(`Shuffled run ${i + 1} (seed=${seed}) timed out`);
          break;
        }
        if (result.failed.has(nodeId)) {
          failures++;
          reasons.push(`Shuffled run ${i + 1} (seed=${seed}) failed`);
          break;
        }
        // No report, or the victim did not run: not evidence of a pass.
        if (!result.passed.has(nodeId)) {
          failures++;
          reasons.push(`Shuffled run ${i + 1} (seed=${seed}) victim did not pass`);
          break;
        }
      } catch (e) {
        failures++;
        reasons.push(`Shuffled run ${i + 1} exception: ${e}`);
        break;
      }
    }
  }

  // Step 3: Full suite regression check
  let fullSuiteOk = true;
  
  if (failures === 0) {
    // Run unfixed repoDir once with -p no:randomly to get baseline passed set
    let baselinePassed = new Set<string>();
    try {
      const baselineResult = await runPytest([], { seedless: true }, {
        pythonPath,
        worktreeDir: repoDir,
        loadWorkers: 0,
        timeoutSec,
      });
      
      if (!baselineResult.timedOut) {
        baselinePassed = baselineResult.passed;
      }
    } catch (e) {
      reasons.push(`Baseline run failed: ${e}`);
    }
    // Without a baseline there is nothing to compare against.
    if (baselinePassed.size === 0) {
      fullSuiteOk = false;
      reasons.push("No baseline passed tests; regressions cannot be ruled out");
    }

    // Run worktree once with -p no:randomly
    let worktreeDefaultPassed = new Set<string>();
    let worktreeDefaultFailed = new Set<string>();
    try {
      const worktreeDefaultResult = await runPytest([], { seedless: true }, {
        pythonPath,
        worktreeDir,
        loadWorkers: 0,
        timeoutSec,
      });
      
      if (worktreeDefaultResult.timedOut) {
        fullSuiteOk = false;
        reasons.push("Worktree default run timed out");
      } else {
        worktreeDefaultPassed = worktreeDefaultResult.passed;
        worktreeDefaultFailed = worktreeDefaultResult.failed;
      }
    } catch {
      // If worktree run fails, consider it a regression
      fullSuiteOk = false;
      reasons.push("Worktree default run failed");
    }

    // Check for regressions: any test in baseline passed set that fails or is missing
    if (fullSuiteOk && baselinePassed.size > 0) {
      for (const testId of baselinePassed) {
        // Skip known flaky tests
        if (knownFlaky.includes(testId)) continue;
        
        if (worktreeDefaultFailed.has(testId)) {
          fullSuiteOk = false;
          reasons.push(`Regression: ${testId} now fails`);
        } else if (!worktreeDefaultPassed.has(testId) && !worktreeDefaultFailed.has(testId)) {
          fullSuiteOk = false;
          reasons.push(`Regression: ${testId} missing`);
        }
      }
    }

    // Run worktree once with -p randomly --randomly-seed=1
    if (fullSuiteOk) {
      try {
        const worktreeShuffleResult = await runPytest([], { shuffle: true, seed: 1 }, {
          pythonPath,
          worktreeDir,
          loadWorkers: 0,
          timeoutSec,
        });
        
        if (worktreeShuffleResult.timedOut || worktreeShuffleResult.passed.size === 0) {
          fullSuiteOk = false;
          reasons.push("Worktree shuffled run produced no result");
        } else if (worktreeShuffleResult.failed.size > 0) {
          // Check if any failing test (except known flaky) is a regression
          for (const testId of worktreeShuffleResult.failed) {
            if (knownFlaky.includes(testId)) continue;
            if (baselinePassed.has(testId)) {
              fullSuiteOk = false;
              reasons.push(`Regression (shuffle): ${testId} now fails`);
            }
          }
        }
      } catch (e) {
        fullSuiteOk = false;
        reasons.push(`Worktree shuffled run failed: ${e}`);
      }
    }
  }

  const upperBound95 = failures === 0 ? 3 / actualRuns : 1;

  return {
    ok: failures === 0 && fullSuiteOk && reasons.length === 0,
    runs: actualRuns,
    failures,
    fullSuiteOk,
    upperBound95,
    reasons,
    diffStat,
    branch,
  };
}

/**
 * Parse round-N.jsonl logs to find where a specific node id failed.
 * Returns the first round number where this node id has outcome failed or error.
 */
export function findFailingRound(workDir: string, nodeId: string): number | null {
  try {
    const files = readdirSync(workDir);
    const roundFiles = files
      .filter(f => f.startsWith("round-") && f.endsWith(".jsonl"))
      .map(f => {
        const match = f.match(/round-(\d+)\.jsonl$/);
        return match ? { file: f, round: parseInt(match[1] ?? "0", 10) } : null;
      })
      .filter((x): x is { file: string; round: number } => x !== null)
      .sort((a, b) => a.round - b.round);

    for (const { file, round } of roundFiles) {
      const logPath = join(workDir, file);
      if (existsSync(logPath)) {
        try {
          const data = readFileSync(logPath, "utf8");
          if (/\S/.test(data)) {
            const outcomes = parseReportLog(data);
            for (const o of outcomes) {
              if (o.nodeId === nodeId && (o.outcome === "failed" || o.outcome === "error")) {
                return round;
              }
            }
          }
        } catch {
          continue;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Calculate 95% upper bound for failure rate using rule of three.
 * If 0 failures in N runs, upper bound is 3/N.
 */
export function ruleOfThree(failures: number, runs: number): number {
  if (failures > 0) return 1;
  if (runs === 0) return 1;
  return 3 / runs;
}
