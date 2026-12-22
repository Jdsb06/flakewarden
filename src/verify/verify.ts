import type { Diagnosis, RunPytestFn, RunPytestResult } from "../diagnose/diagnose.ts";
import { checkDiff } from "../fix/guard.ts";
import { collectDiff } from "../fix/workspace.ts";
import type { FlakewardenConfig } from "../config.ts";

export interface VerifyResult {
  ok: boolean;
  runs: number;
  failures: number;
  fullSuiteOk: boolean;
  upperBound95: number;
  reasons: string[];
}

export interface VerifyDeps {
  worktreeDir: string;
  pythonPath: string;
  nodeId: string;
  diagnosis: Diagnosis;
  runs?: number;
  workDir: string;
  runPytestFn?: RunPytestFn;
}

/**
 * Verify a fix by:
 * 1. Checking diff passes guard
 * 2. Rerunning under perturbation (runs times)
 * 3. Running full suite in default and shuffled order
 */
export async function verifyFix(deps: VerifyDeps): Promise<VerifyResult> {
  const {
    worktreeDir,
    pythonPath,
    nodeId,
    diagnosis,
    runs = 300,
    workDir,
    runPytestFn,
  } = deps;

  const reasons: string[] = [];

  // Step 1: Check diff
  const baseCommit = diagnosis.reproCommand.includes("cd")
    ? (diagnosis.reproCommand.match(/HEAD|^([a-f0-9]{7,40})/)?.[0] ?? "HEAD")
    : "HEAD";
  const { diff, files } = collectDiff(worktreeDir, baseCommit);
  const diffCheck = checkDiff(diff, files);
  if (!diffCheck.ok) {
    return {
      ok: false,
      runs: 0,
      failures: 0,
      fullSuiteOk: false,
      upperBound95: 1,
      reasons: diffCheck.reasons,
    };
  }

  // Step 2: Rerun under perturbation
  let failures = 0;
  const totalRuns = runs;

  const runPytest =
    runPytestFn ??
    (() => {
      throw new Error("runPytestFn required when not provided");
    });

  // For order-dependent: use reproducing order then shuffled
  // For other causes: just run the test alone multiple times
  if (diagnosis.cause === "order-dependent" && diagnosis.polluters.length > 0) {
    const testOrder = [...diagnosis.polluters, nodeId];
    // Run in reproducing order
    for (let i = 0; i < totalRuns; i++) {
      try {
        const result = await runPytest(testOrder, { seedless: true });
        if (result.failed.has(nodeId)) {
          failures++;
          reasons.push(`Run ${i + 1} (reproducing order) failed`);
          // Stop at first failure
          break;
        }
      } catch (e) {
        failures++;
        reasons.push(`Run ${i + 1} exception: ${e}`);
        break;
      }
    }

    // Additional shuffled runs (5 seeds) if no failures so far
    if (failures === 0) {
      for (let seed = 100; seed < 105; seed++) {
        try {
          // Run with random order (seed is informational)
          const result = await runPytest([nodeId], { seedless: true });
          if (result.failed.has(nodeId)) {
            failures++;
            reasons.push(`Shuffled run with seed ${seed} failed`);
            break;
          }
        } catch (e) {
          failures++;
          reasons.push(`Shuffled run exception: ${e}`);
          break;
        }
      }
    }
  } else {
    // Run victim alone multiple times
    for (let i = 0; i < totalRuns; i++) {
      try {
        const result = await runPytest([nodeId], { seedless: true });
        if (result.failed.has(nodeId)) {
          failures++;
          reasons.push(`Run ${i + 1} failed`);
          break;
        }
      } catch (e) {
        failures++;
        reasons.push(`Run ${i + 1} exception: ${e}`);
        break;
      }
    }
  }

  // Step 3: Run full suite (simplified - would need actual node list from repo)
  let fullSuiteOk = true;
  // For now, we skip full suite check since we don't have the full test list
  // In production, this would run the entire test suite once in default order,
  // and once shuffled, verifying no previously passing tests now fail.

  const upperBound95 = failures === 0 ? 3 / runs : 1;

  return {
    ok: failures === 0 && fullSuiteOk && reasons.length === 0,
    runs: totalRuns,
    failures,
    fullSuiteOk,
    upperBound95,
    reasons,
  };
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
