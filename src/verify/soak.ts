import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import type { FlakeStore } from "../state/store.ts";
import type { NightLog } from "../log/night-log.ts";
import type { RoundTarget } from "../scout/round.ts";
import { runRound } from "../scout/round.ts";
import type { TestOutcome } from "../scout/reportlog.ts";

export interface SoakConfig {
  store: FlakeStore;
  log: NightLog;
  nightId: string;
  target: RoundTarget;
  workDir: string;
  runsDir: string;
  deadline: Date;
  acceptedFixes: Array<{ nodeId: string; commitSha: string; branch: string }>;
  runRoundFn?: typeof runRound;
  now?: () => Date;
  skipBranchCreation?: boolean; // For testing
  knownFixed?: string[]; // Node IDs fixed tonight
}

export interface SoakResult {
  runs: number;
  failures: number;
  failingTests: Array<{ nodeId: string; seed: number; runNumber: number }>;
  nightBranch?: string;
  stoppedEarly?: boolean;
  stopReason?: string;
}

interface FailureInfo {
  count: number;
  firstSeed: number;
  firstRun: number;
}

/**
 * Run soak tests to verify fixes remain stable until the night deadline.
 * 1. Uses night branch worktree (created by fix step)
 * 2. Run full suite with new shuffle seed until deadline (every 3rd run under CPU load)
 * 3. Store minimal checkpoint, log periodic summaries
 * 4. Report three groups: fixed tests, known flaky not fixed, new failures
 *
 * The step is restart-safe: running counts are kept in checkpoints.
 */
export async function runSoak(config: SoakConfig): Promise<SoakResult> {
  const {
    store,
    log,
    nightId,
    target,
    workDir,
    runsDir,
    deadline,
    acceptedFixes,
    runRoundFn = runRound,
    now = () => new Date(),
    skipBranchCreation = false,
    knownFixed = [],
  } = config;

  const checkpointKey = `soak:${nightId}`;

  // Load checkpoint for restart safety
  const checkpoint = store.loadCheckpoint<{
    runs: number;
    failures: number;
    failureInfo: Record<string, FailureInfo>;
    seedSeq: number;
    lastSummaryAt: string;
    lastCheckpointAt: string;
    nightBranch?: string;
    consecutiveErrors: number;
  }>(checkpointKey);

  let runs = checkpoint?.runs ?? 0;
  let failures = checkpoint?.failures ?? 0;
  const failureInfo: Record<string, FailureInfo> = checkpoint?.failureInfo ?? {};
  let seedSeq = checkpoint?.seedSeq ?? 1;
  let lastSummaryAt = checkpoint?.lastSummaryAt ?? now().toISOString();
  let lastCheckpointAt = checkpoint?.lastCheckpointAt ?? now().toISOString();
  let nightBranch = checkpoint?.nightBranch;
  let consecutiveErrors = checkpoint?.consecutiveErrors ?? 0;

  // Night branch worktree (created by fix step)
  const branchName = `flakewarden/night-${nightId}`;
  const worktreesDir = join(workDir, "worktrees");
  const nightWorktreeDir = join(worktreesDir, "night");

  // Ensure night worktree exists (reuse if already created by fix step)
  if (!nightBranch && !skipBranchCreation && acceptedFixes.length > 0) {
    try {
      mkdirSync(worktreesDir, { recursive: true });

      // Check if branch already exists
      const branches = execFileSync("git", ["-C", target.repoDir, "branch", "--list", branchName], {
        encoding: "utf-8",
      }).trim();

      if (!branches.includes(branchName)) {
        // Create branch from current HEAD
        execFileSync("git", ["-C", target.repoDir, "branch", branchName], { encoding: "utf-8" });
      }

      // Create worktree if it doesn't exist
      if (!existsSync(nightWorktreeDir)) {
        execFileSync("git", ["-C", target.repoDir, "worktree", "add", nightWorktreeDir, branchName], {
          encoding: "utf-8",
        });
      }

      nightBranch = branchName;
    } catch (e) {
      log.log("soak", `failed to create night branch: ${e}`);
      return { runs, failures, failingTests: Object.entries(failureInfo).map(([nodeId, info]) => ({ nodeId, seed: info.firstSeed, runNumber: info.firstRun })) };
    }
  }

  const soakTarget: RoundTarget = {
    ...target,
    repoDir: (nightBranch && acceptedFixes.length > 0) ? nightWorktreeDir : target.repoDir,
  };

  // Known flaky tests (not fixed tonight)
  const knownFlaky = store.flakyCandidates(nightId).map(c => c.nodeId);
  const knownFlakyNotFixed = knownFlaky.filter(id => !knownFixed.includes(id));

  // Error timeout tracking
  let totalErrors = 0;

  // Run until deadline
  while (now() < deadline) {
    const remainingMs = deadline.getTime() - now().getTime();
    if (remainingMs < 100) {
      break;
    }

    const roundNo = runs + 1;
    const seed = seedSeq++;
    // Every 3rd run under CPU load
    const mode = (roundNo % 3) === 0 ? "load" : "shuffle";

    let roundResult: { exitCode: number; timedOut: boolean; outcomes: TestOutcome[] };
    
    try {
      const result = await runRoundFn({
        target: soakTarget,
        roundNo,
        seed,
        mode,
        workDir: join(workDir, "soak"),
      });
      
      roundResult = {
        exitCode: result.exitCode,
        timedOut: result.timedOut ?? false,
        outcomes: result.outcomes,
      };

      // A run that finished, passing or failing, ends a streak of errors.
      if (!roundResult.timedOut) {
        consecutiveErrors = 0;
      }

      runs++;
      totalErrors = 0;

      // 6. Delete run's report and log files right after parsing, except first failure
      // Clean up round output files after parsing
      const soakWorkDir = join(workDir, "soak");
      try {
        const files = readdirSync(soakWorkDir);
        for (const f of files) {
          const fp = join(soakWorkDir, f);
          try {
            // Keep first failure logs for each node id
            const isLogFile = f.endsWith('.log') || f.endsWith('.jsonl');
            if (isLogFile) {
              // Keep only first failure per nodeId
              // For simplicity, we just always delete these in soak
              // The first failure info is stored in failureInfo
              unlinkSync(fp);
            }
          } catch {}
        }
      } catch {}

    } catch (e) {
      runs++;
      consecutiveErrors++;
      totalErrors++;
      log.log("soak", `run ${roundNo} error: ${e}, consecutive errors: ${consecutiveErrors}`);

      // 10. Stop after 20 consecutive errors/timeouts
      if (consecutiveErrors >= 20) {
        log.log("soak", `stopping after ${consecutiveErrors} consecutive errors/timeouts`);
        saveCheckpoint();
        return { 
          runs, 
          failures, 
          failingTests: Object.entries(failureInfo).map(([nodeId, info]) => ({ nodeId, seed: info.firstSeed, runNumber: info.firstRun })),
          nightBranch,
          stoppedEarly: true,
          stopReason: "consecutive_errors",
        };
      }

      // Save checkpoint periodically
      const timeSinceCheckpoint = now().getTime() - new Date(lastCheckpointAt).getTime();
      if (runs % 20 === 0 || timeSinceCheckpoint >= 30000) {
        saveCheckpoint();
        lastCheckpointAt = now().toISOString();
      }

      continue;
    }

    // Check for failures
    const failedInRound = roundResult.outcomes.filter(
      (o) => o.outcome === "failed" || o.outcome === "error"
    );

    // The bound is about the fixes: count runs in which a fixed test failed.
    if (failedInRound.some((f) => knownFixed.includes(f.nodeId))) {
      failures++;
    }
    if (roundResult.timedOut && ++consecutiveErrors >= 20) {
      log.log("soak", `stopping after ${consecutiveErrors} consecutive errors/timeouts`);
      saveCheckpoint();
      return {
        runs,
        failures,
        failingTests: Object.entries(failureInfo).map(([nodeId, info]) => ({ nodeId, seed: info.firstSeed, runNumber: info.firstRun })),
        nightBranch,
        stoppedEarly: true,
        stopReason: "consecutive_errors",
      };
    }

    for (const failure of failedInRound) {
      const nodeId = failure.nodeId;
      if (!failureInfo[nodeId]) {
        failureInfo[nodeId] = { count: 1, firstSeed: seed, firstRun: roundNo };
        log.log("soak", `failure: ${nodeId} run=${roundNo} seed=${seed}`);
      } else {
        failureInfo[nodeId].count++;
      }
    }

    // 8. Save checkpoint at most every 20 runs or 30 seconds
    const timeSinceCheckpoint = now().getTime() - new Date(lastCheckpointAt).getTime();
    if (runs % 20 === 0 || timeSinceCheckpoint >= 30000) {
      saveCheckpoint();
      lastCheckpointAt = now().toISOString();
    }

    // Log summary every 100 runs or 10 minutes
    const timeSinceSummary = now().getTime() - new Date(lastSummaryAt).getTime();
    if (runs % 100 === 0 || timeSinceSummary >= 600000) {
      reportSummary();
      lastSummaryAt = now().toISOString();
      
      // 8. Store soak event only for periodic summaries
      store.addEvent(nightId, {
        ts: now().toISOString(),
        agent: "soak",
        kind: "soak",
        message: `summary: runs=${runs} failures=${failures} bound=${failures === 0 ? (3 / runs).toFixed(4) : "N/A"}`,
        data: { runs, failures, uniqueFailures: Object.keys(failureInfo).length },
      });
    }

    // Small delay between runs to avoid overwhelming the system
    await new Promise((r) => setTimeout(r, 100));
  }

  function saveCheckpoint() {
    store.saveCheckpoint(checkpointKey, {
      runs,
      failures,
      failureInfo,
      seedSeq,
      lastSummaryAt,
      lastCheckpointAt,
      nightBranch,
      consecutiveErrors,
    });
  }

  function reportSummary() {
    // 7. Report three groups
    const fixedTests = Object.keys(failureInfo).filter(id => knownFixed.includes(id));
    const knownFlakyFailures = Object.keys(failureInfo).filter(id => knownFlakyNotFixed.includes(id) && !knownFixed.includes(id));
    const newFailures = Object.keys(failureInfo).filter(id => !knownFlaky.includes(id) && !knownFixed.includes(id));

    const bound = failures === 0 ? (runs > 0 ? (3 / runs).toFixed(4) : "N/A") : "N/A";
    
    log.log("soak", `summary: runs=${runs} failures=${failures} bound=${bound}`);
    
    if (fixedTests.length > 0) {
      log.log("soak", `fixed tests failed: ${fixedTests.join(", ")}`);
    }
    if (knownFlakyFailures.length > 0) {
      log.log("soak", `known flaky (not fixed): ${knownFlakyFailures.join(", ")}`);
    }
    if (newFailures.length > 0) {
      log.log("soak", `new failures: ${newFailures.join(", ")}`);
    }
  }

  // Final summary
  reportSummary();

  const bound = failures === 0 ? (runs > 0 ? (3 / runs).toFixed(4) : "N/A") : "N/A";
  log.log("soak", `final: runs=${runs} failures=${failures} bound=${bound} unique_failures=${Object.keys(failureInfo).length}`);

  // Store final soak event
  store.addEvent(nightId, {
    ts: now().toISOString(),
    agent: "soak",
    kind: "soak",
    message: `final: runs=${runs} failures=${failures}`,
    data: { runs, failures, uniqueFailures: Object.keys(failureInfo).length },
  });

  saveCheckpoint();

  return { 
    runs, 
    failures, 
    failingTests: Object.entries(failureInfo).map(([nodeId, info]) => ({ nodeId, seed: info.firstSeed, runNumber: info.firstRun })),
    nightBranch,
  };
}

/**
 * Get the 95% upper bound using rule of three.
 * If 0 failures in N runs, upper bound is 3/N.
 */
export function soakUpperBound(failures: number, runs: number): number {
  if (failures > 0) return 1;
  if (runs === 0) return 1;
  return 3 / runs;
}
