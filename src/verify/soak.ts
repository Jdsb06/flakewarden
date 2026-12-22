import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FlakeStore } from "../state/store.ts";
import type { NightLog } from "../log/night-log.ts";
import type { RoundTarget } from "../scout/round.ts";
import { runRound } from "../scout/round.ts";
import { parseReportLog, type TestOutcome } from "../scout/reportlog.ts";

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
}

export interface SoakResult {
  runs: number;
  failures: number;
  failingTests: Array<{ nodeId: string; seed: number; runNumber: number }>;
  nightBranch?: string;
}

export interface SoakEvent {
  kind: "soak";
  roundNo: number;
  seed: number;
  mode: string;
  outcomes: TestOutcome[];
}

/**
 * Run soak tests to verify fixes remain stable until the night deadline.
 * 1. Create a branch flakewarden/night-<nightId> and cherry-pick accepted fix commits
 * 2. Run full suite with new shuffle seed until deadline (every 3rd run under CPU load)
 * 3. Store each result as a soak event, log summary every 100 runs or 10 minutes
 * 4. Record any failing tests with their seed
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
  } = config;

  const checkpointKey = `soak:${nightId}`;

  // Load checkpoint for restart safety
  const checkpoint = store.loadCheckpoint<{
    runs: number;
    failures: number;
    failingTests: Array<{ nodeId: string; seed: number; runNumber: number }>;
    seedSeq: number;
    lastSummaryAt: string;
    nightBranch?: string;
  }>(checkpointKey);

  let runs = checkpoint?.runs ?? 0;
  let failures = checkpoint?.failures ?? 0;
  const failingTests: Array<{ nodeId: string; seed: number; runNumber: number }> = checkpoint?.failingTests ?? [];
  let seedSeq = checkpoint?.seedSeq ?? 1;
  let lastSummaryAt = checkpoint?.lastSummaryAt ?? now().toISOString();
  let nightBranch = checkpoint?.nightBranch;

  // Sort by rate to prioritize most problematic
  const rate = new Map(store.flakyCandidates(nightId).map((c) => [c.nodeId, c.failures / c.runs]));
  const sortedFixes = [...acceptedFixes].sort((a, b) => (rate.get(b.nodeId) ?? 0) - (rate.get(a.nodeId) ?? 0));

  // Create night branch as worktree if not already done
  const branchName = `flakewarden/night-${nightId}`;
  const worktreesDir = join(workDir, "worktrees");
  const nightWorktreeDir = join(worktreesDir, `night-${nightId}`);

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

      // Cherry-pick accepted fix commits (skip on conflict)
      for (const fix of sortedFixes) {
        try {
          execFileSync("git", ["-C", nightWorktreeDir, "cherry-pick", "--no-commit", fix.commitSha], {
            encoding: "utf-8",
          });
          const diffStatus = execFileSync("git", ["-C", nightWorktreeDir, "diff", "--cached", "--quiet"], {
            encoding: "utf-8",
          });
          execFileSync("git", ["-C", nightWorktreeDir, "commit", "-q", "-m", `cherry-pick: ${fix.nodeId}`], {
            encoding: "utf-8",
          });
          log.log("soak", `cherry-picked fix for ${fix.nodeId}`);
        } catch (e) {
          // Skip on conflict
          try {
            execFileSync("git", ["-C", nightWorktreeDir, "cherry-pick", "--abort"], { encoding: "utf-8" });
          } catch {}
          log.log("soak", `skipped fix for ${fix.nodeId} due to conflict`);
        }
      }

      nightBranch = branchName;
    } catch (e) {
      log.log("soak", `failed to create night branch: ${e}`);
      return { runs, failures, failingTests };
    }
  }

  const soakTarget: RoundTarget = {
    ...target,
    repoDir: (nightBranch && acceptedFixes.length > 0) ? nightWorktreeDir : target.repoDir,
  };

  // Run until deadline
  while (now() < deadline) {
    // Check remaining time - stop if < 100ms left (for tests)
    // In production this would be higher (e.g., 60s)
    const remainingMs = deadline.getTime() - now().getTime();
    if (remainingMs < 100) {
      break;
    }

    const roundNo = runs + 1;
    const seed = seedSeq++;
    // Every 3rd run under CPU load
    const mode = (roundNo % 3) === 0 ? "load" : "shuffle";

    try {
      const result = await runRoundFn({
        target: soakTarget,
        roundNo,
        seed,
        mode,
        workDir: join(workDir, "soak"),
      });

      runs++;

      // Store as soak event
      store.addEvent(nightId, {
        ts: now().toISOString(),
        agent: "soak",
        kind: "soak",
        message: `run ${roundNo} seed=${seed} mode=${mode}`,
        data: {
          roundNo,
          seed,
          mode,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
        } as SoakEvent,
      });

      // Check for failures
      const failedInRound = result.outcomes.filter(
        (o) => o.outcome === "failed" || o.outcome === "error"
      );

      if (failedInRound.length > 0 || result.timedOut) {
        failures++;
      }

      for (const failure of failedInRound) {
        failingTests.push({
          nodeId: failure.nodeId,
          seed,
          runNumber: roundNo,
        });
        log.log("soak", `failure: ${failure.nodeId} run=${roundNo} seed=${seed}`);
      }

      // Log summary every 100 runs or 10 minutes
      const timeSinceSummary = now().getTime() - new Date(lastSummaryAt).getTime();
      if (runs % 100 === 0 || timeSinceSummary >= 600000) {
        const bound = failures === 0 ? (3 / runs).toFixed(4) : "N/A";
        log.log("soak", `summary: runs=${runs} failures=${failures} bound=${bound}`);
        lastSummaryAt = now().toISOString();
      }

      // Save checkpoint
      store.saveCheckpoint(checkpointKey, {
        runs,
        failures,
        failingTests,
        seedSeq,
        lastSummaryAt,
        nightBranch,
      });
    } catch (e) {
      log.log("soak", `run ${roundNo} failed: ${e}`);
      // Continue running despite errors
    }

    // Small delay between runs to avoid overwhelming the system
    await new Promise((r) => setTimeout(r, 100));
  }

  // Final summary
  const bound = failures === 0 ? (3 / runs).toFixed(4) : "N/A";
  log.log("soak", `final: runs=${runs} failures=${failures} bound=${bound} failing_tests=${failingTests.length}`);

  return { runs, failures, failingTests, nightBranch };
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
