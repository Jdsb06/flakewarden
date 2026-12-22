import {
  defineWorkflow,
  inputStep,
  outputStep,
  toolStep,
  tool,
  OmegaRuntime,
  ToolRegistry,
  ProviderRegistry,
  AgentWorkflowRunner,
} from "@future-agi/omega-core";
import * as fs from "node:fs";
import * as path from "node:path";
import type { FlakeStore } from "../state/store.ts";
import type { NightLog } from "../log/night-log.ts";
import { runCommand } from "../scout/process.ts";
import { runScout } from "../scout/scout.ts";
import type { RoundTarget } from "../scout/round.ts";
import { wilsonInterval } from "../scout/stats.ts";
import { checkpointSaver, runDurable } from "./durable.ts";
import { diagnoseFlake, type Diagnosis } from "../diagnose/diagnose.ts";
import { createFixWorktree, collectDiff, commitFix } from "../fix/workspace.ts";
import { runFixer } from "../fix/fixer.ts";
import { verifyFix, findFailingRound } from "../verify/verify.ts";
import type { FlakewardenConfig } from "../config.ts";

export interface NightToolsDeps {
  store: FlakeStore;
  log: NightLog;
  target: RoundTarget;
  workDir: string;
  runsDir: string;
  now?: () => Date;
  runScoutFn?: typeof runScout;
  config?: FlakewardenConfig;
  diagnoseFlakeFn?: typeof diagnoseFlake;
  runFixerFn?: typeof runFixer;
  verifyFixFn?: typeof verifyFix;
  waitFn?: (ms: number) => Promise<void>;
}

export function createNightTools(deps: NightToolsDeps) {
  const { store, log, target, workDir, runsDir, now = () => new Date(), runScoutFn = runScout, diagnoseFlakeFn, runFixerFn, verifyFixFn, config, waitFn } = deps;
  const prepareTool = tool({
    name: "prepare",
    description: "Initialize or resume night, record commit SHA and log status.",
    inputSchema: { nightId: "string", target: "string" },
    execute: async ({ nightId }: { nightId: string; target: string }) => {
      const commitFile = path.join(workDir, ".commit.txt");
      fs.mkdirSync(workDir, { recursive: true });
      await runCommand({
        cmd: "git",
        args: ["rev-parse", "HEAD"],
        cwd: target.repoDir,
        env: process.env,
        timeoutSec: 10,
        stdoutPath: commitFile,
      });
      const commit = fs.readFileSync(commitFile, "utf8").trim();
      const existing = store.getNight(nightId);
      if (existing) {
        log.log("night", `night resumed: ${nightId} commit=${commit}`);
      } else {
        store.startNight({
          id: nightId,
          target: target.repoDir,
          commitSha: commit,
          startedAt: now().toISOString(),
        });
        log.log("night", `night started: ${nightId} target=${target.repoDir} commit=${commit}`);
      }
      return { commit };
    },
  });

  const scoutTool = tool({
    name: "scout",
    description: "Run test suite rounds to detect flaky candidates.",
    inputSchema: { nightId: "string", scoutUntil: "string", maxRounds: "string" },
    execute: async ({ nightId, scoutUntil, maxRounds }: { nightId: string; scoutUntil: string; maxRounds: string | number }) => {
      const deadline = new Date(scoutUntil);
      const rounds = Number(maxRounds);
      const result = await runScoutFn({
        store,
        log,
        nightId,
        target,
        workDir,
        maxRounds: rounds,
        deadline,
        now,
      });
      log.log("scout", `scout finished: rounds=${result.roundsRun} flaky=${result.candidates.length}`);
      return result;
    },
  });

  const triageTool = tool({
    name: "triage",
    description: "Rank flaky candidates and select top targets for fixing.",
    inputSchema: { nightId: "string", maxFixes: "string" },
    execute: async ({ nightId, maxFixes }: { nightId: string; maxFixes: string | number }) => {
      const limit = Number(maxFixes);
      const candidates = store.flakyCandidates(nightId);
      candidates.sort((a, b) => (b.failures / b.runs) - (a.failures / a.runs));
      const selected = candidates.slice(0, limit).map((c) => c.nodeId);
      log.log("triage", `selected ${selected.length}: ${selected.join(", ")}`);
      return { selected };
    },
  });

  // Default wait function
  const defaultWait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const wait = waitFn ?? defaultWait;

  // Capture deps for use in fix tool
  const capturedDeps = deps;

  const fixTool = tool({
    name: "fix",
    description: "Diagnose and fix selected flaky tests, verify fixes.",
    inputSchema: { nightId: "string", maxFixes: "string" },
    execute: async ({ nightId, maxFixes }: { nightId: string; maxFixes: string | number }) => {
      const limit = Number(maxFixes);
      // Same ranking as triage. It is computed from the Scout's rounds, so a restart
      // picks the same flakes, and the finished ones are skipped.
      const open = new Set(["confirmed", "diagnosing", "diagnosed", "fixing", "verifying"]);
      const rate = new Map(store.flakyCandidates(nightId).map((c) => [c.nodeId, c.failures / c.runs]));
      const toFix = store.listFlakes(nightId)
        .sort((x, y) => (rate.get(y.node_id) ?? 0) - (rate.get(x.node_id) ?? 0))
        .slice(0, limit)
        .filter((flake) => open.has(flake.status));
      log.log("fix", `processing ${toFix.length} flake(s)`);

      const fixerConfig = capturedDeps.config?.fixer ?? {};
      const tirionBin = fixerConfig.tirionBin ?? process.env.TIRION_BIN ?? "tirion";
      const maxAttempts = fixerConfig.maxAttempts ?? 2;
      const timeoutSec = fixerConfig.timeoutSec ?? 900;
      const provider = fixerConfig.provider;
      const model = fixerConfig.model;

      const results: Array<{ nodeId: string; status: string; attempts: number; reason?: string }> = [];
      // Absolute: Tirion runs inside the fix worktree.
      const logDir = path.resolve(runsDir, nightId, "fix-logs");
      fs.mkdirSync(logDir, { recursive: true });

      // Collect all flaky candidate node ids for knownFlaky
      const knownFlaky = store.flakyCandidates(nightId).map(c => c.nodeId);

      for (const flake of toFix) {
        const nodeId = flake.node_id;
        const checkpointKey = `fix:${nightId}:${nodeId}`;

        // Skip if already done
        const existing = store.getFlake(nightId, nodeId);
        if (existing?.status === "accepted" || existing?.status === "needs-human") {
          log.log("fix", `skipping ${nodeId}: already ${existing.status}`);
          continue;
        }

        // Resume safety: check for checkpoint
        let resumeAttempt = 0;
        let resumeSessionId: string | undefined;
        let resumeFeedback: string | undefined;
        
        const checkpoint = store.loadCheckpoint<{ attempt: number; sessionId?: string; feedback?: string }>(checkpointKey);
        if (checkpoint) {
          resumeAttempt = checkpoint.attempt;
          resumeSessionId = checkpoint.sessionId;
          resumeFeedback = checkpoint.feedback;
          log.log("fix", `resuming ${nodeId} from attempt ${resumeAttempt}`);
        }

        // Diagnose if needed - check if we already have diagnosis in evidence_json
        let diagnosis: Diagnosis;
        const currentFlake = store.getFlake(nightId, nodeId);
        
        if (currentFlake?.status === "diagnosed" || currentFlake?.status === "fixing" || currentFlake?.status === "verifying") {
          // Get diagnosis from evidence_json
          if (currentFlake.evidence_json) {
            try {
              const evidence = JSON.parse(currentFlake.evidence_json);
              diagnosis = evidence.diagnosis ?? evidence;
            } catch {
              // Re-diagnose if parse fails
              diagnosis = await runDiagnosis();
            }
          } else {
            diagnosis = await runDiagnosis();
          }
        } else {
          diagnosis = await runDiagnosis();
        }

        async function runDiagnosis(): Promise<Diagnosis> {
          // Always get fresh status
          const freshStatus = store.getFlake(nightId, nodeId)?.status ?? "confirmed";
          store.transitionFlake(nightId, nodeId, freshStatus as any, "diagnosing");
          
          // Find first round where this node failed using parseReportLog
          const failingRound = findFailingRound(workDir, nodeId);
          let failingRoundLog = "";
          if (failingRound !== null) {
            const logPath = path.join(workDir, `round-${failingRound}.jsonl`);
            if (fs.existsSync(logPath)) {
              failingRoundLog = fs.readFileSync(logPath, "utf8");
            }
          }
          
          const diag = await (capturedDeps.diagnoseFlakeFn ?? diagnoseFlake)({
            target,
            nodeId,
            failingRoundLog,
            workDir,
          });
          
          store.transitionFlake(nightId, nodeId, "diagnosing", "diagnosed", {
            cause: diag.cause,
            evidence_json: JSON.stringify(diag),
          });
          log.log("fix", `diagnosed ${nodeId}: ${diag.cause}`);
          return diag;
        }

        // Create worktree
        const slug = nodeId.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
        const worktreesDir = path.join(workDir, "worktrees");
        const worktree = createFixWorktree({
          repoDir: target.repoDir,
          workDir: worktreesDir,
          flakeSlug: slug,
        });

        // Try fixing - transition to fixing state once
        let attempt = resumeAttempt;
        let lastSessionId: string | undefined = resumeSessionId;
        let lastFeedback: string | undefined = resumeFeedback;
        let fixAccepted = false;

        // Only transition on first entry (status should be 'diagnosed' or 'fixing'/'verifying' on retry)
        const currentStatus = store.getFlake(nightId, nodeId)?.status;
        if (currentStatus === "diagnosed") {
          store.transitionFlake(nightId, nodeId, "diagnosed", "fixing");
        }

        const maxRateLimitRetries = 3;
        let rateLimitRetries = 0;

        while (attempt < maxAttempts && !fixAccepted) {
          attempt++;
          log.log("fix", `attempt ${attempt}/${maxAttempts} for ${nodeId}`);

          // Save checkpoint BEFORE attempt
          store.saveCheckpoint(checkpointKey, { attempt, sessionId: lastSessionId, feedback: lastFeedback });

          // Ensure we're in 'fixing' state (may already be there from previous iteration)
          const beforeStatus = store.getFlake(nightId, nodeId)?.status;
          if (beforeStatus === "diagnosed") {
            store.transitionFlake(nightId, nodeId, "diagnosed", "fixing");
          } else if (beforeStatus === "verifying") {
            store.transitionFlake(nightId, nodeId, "verifying", "fixing");
          }
          // If in 'fixing' state already, no transition needed

          const fixResult = await (capturedDeps.runFixerFn ?? runFixer)({
            worktreeDir: worktree.dir,
            pythonPath: target.python,
            nodeId,
            diagnosis,
            feedback: lastFeedback,
            sessionId: lastSessionId,
            tirionBin,
            provider,
            model,
            timeoutSec,
            logDir,
            attempt,
          });

          if (fixResult.status === "rate-limited") {
            rateLimitRetries++;
            if (rateLimitRetries <= maxRateLimitRetries) {
              log.log("fix", `rate-limited on ${nodeId}, waiting 120s (retry ${rateLimitRetries}/${maxRateLimitRetries})`);
              await wait(120000);
              attempt--; // Don't count this as an attempt
              continue;
            }
            log.log("fix", `rate-limited on ${nodeId}, max retries exceeded`);
            store.transitionFlake(nightId, nodeId, "fixing", "needs-human", {
              attempts: attempt,
              evidence_json: JSON.stringify({ diagnosis, reason: "rate-limited after 3 retries" }),
            });
            results.push({ nodeId, status: "needs-human", attempts: attempt, reason: "rate-limited" });
            break;
          }

          if (fixResult.status === "failed") {
            lastFeedback = `Fix attempt ${attempt} failed: ${fixResult.error}`;
            lastSessionId = fixResult.sessionId;
            // Save checkpoint AFTER attempt with feedback
            store.saveCheckpoint(checkpointKey, { attempt, sessionId: lastSessionId, feedback: lastFeedback });
            continue;
          }

          // Verify
          const beforeVerifyStatus = store.getFlake(nightId, nodeId)?.status;
          if (beforeVerifyStatus !== "verifying") {
            store.transitionFlake(nightId, nodeId, "fixing", "verifying");
          }

          const verifyResult = await (capturedDeps.verifyFixFn ?? verifyFix)({
            repoDir: target.repoDir,
            worktreeDir: worktree.dir,
            pythonPath: target.python,
            nodeId,
            diagnosis,
            baseCommit: worktree.baseCommit,
            knownFlaky: knownFlaky.filter(id => id !== nodeId),
            loadWorkers: target.loadWorkers,
            workDir,
          });

          if (verifyResult.ok) {
            fixAccepted = true;
            // Commit fix
            commitFix({ dir: worktree.dir, message: `fix: resolve flaky ${nodeId}` });
            
            // Generate patch file
            const patchesDir = path.join(runsDir, nightId, "patches");
            fs.mkdirSync(patchesDir, { recursive: true });
            const patchPath = path.join(patchesDir, `${slug}.patch`);
            try {
              const { execFileSync } = await import("node:child_process");
              const patchContent = execFileSync("git", ["-C", worktree.dir, "format-patch", "-1", "--stdout"], {
                encoding: "utf-8",
              });
              fs.writeFileSync(patchPath, patchContent, "utf-8");
            } catch {
              // If patch generation fails, continue without it
            }

            const evidenceData = {
              diagnosis,
              verify: {
                runs: verifyResult.runs,
                failures: verifyResult.failures,
                fullSuiteOk: verifyResult.fullSuiteOk,
              },
              attempts: attempt,
              diffStat: verifyResult.diffStat,
              branch: verifyResult.branch,
            };

            store.transitionFlake(nightId, nodeId, "verifying", "accepted", {
              attempts: attempt,
              evidence_json: JSON.stringify(evidenceData),
            });
            log.log("fix", `accepted fix for ${nodeId}`);
            results.push({ nodeId, status: "accepted", attempts: attempt });
          } else {
            lastFeedback = `Verification failed: ${verifyResult.reasons.join(", ")}`;
            lastSessionId = fixResult.sessionId;
            // Save checkpoint AFTER attempt with feedback
            store.saveCheckpoint(checkpointKey, { attempt, sessionId: lastSessionId, feedback: lastFeedback });
            
            // Transition back to fixing for retry
            if (attempt < maxAttempts) {
              store.transitionFlake(nightId, nodeId, "verifying", "fixing");
            }
          }
        }

        if (!fixAccepted && attempt >= maxAttempts) {
          // Get current status to transition correctly - need to ensure we're in verifying or fixing state
          try {
            let finalStatus = store.getFlake(nightId, nodeId)?.status;
            log.log("fix", `finalizing ${nodeId}: current status is ${finalStatus}, transitioning to needs-human`);
            
            // Make sure we're in a state that can transition to needs-human
            if (finalStatus === "fixing") {
              store.transitionFlake(nightId, nodeId, "fixing", "verifying");
              finalStatus = "verifying";
            }
            
            if (finalStatus === "verifying") {
              store.transitionFlake(nightId, nodeId, "verifying", "needs-human", {
                attempts: attempt,
                evidence_json: JSON.stringify({
                  diagnosis,
                  reason: lastFeedback,
                  attempts: attempt,
                }),
              });
            } else {
              // Unexpected state - log it but don't throw
              log.log("fix", `unexpected status ${finalStatus} for ${nodeId}, forcing needs-human`);
              // Force the transition anyway
              store.upsertFlake(nightId, nodeId, "needs-human", {
                attempts: attempt,
                evidence_json: JSON.stringify({
                  diagnosis,
                  reason: lastFeedback,
                  attempts: attempt,
                }),
              });
            }
            log.log("fix", `needs-human: ${nodeId}`);
            results.push({ nodeId, status: "needs-human", attempts: attempt, reason: lastFeedback });
          } catch (e) {
            log.log("fix", `failed to finalize ${nodeId}: ${e}`);
            // Still add to results so the workflow can continue
            results.push({ nodeId, status: "needs-human", attempts: attempt, reason: lastFeedback });
          }
        }

        // Save final checkpoint for restart safety
        store.saveCheckpoint(checkpointKey, { attempt, sessionId: lastSessionId, feedback: lastFeedback });
      }

      log.log("fix", `finished: ${results.filter(r => r.status === "accepted").length} accepted, ${results.filter(r => r.status === "needs-human").length} need human`);
      return { results };
    },
  });

  const reportTool = tool({
    name: "report",
    description: "Generate morning report markdown document and mark night finished.",
    inputSchema: { nightId: "string" },
    execute: async ({ nightId }: { nightId: string }) => {
      const night = store.getNight(nightId);
      const flakes = store.listFlakes(nightId);
      const roundsRun = store.completedRoundNumbers(nightId).length;
      const totalTests = store.nodeIds(nightId).length;
      const finishedAt = now().toISOString();

      fs.mkdirSync(runsDir, { recursive: true });
      const reportPath = path.join(runsDir, `${nightId}-morning-report.md`);

      const tableRows = flakes.map((f) => {
        const history = store.historyFor(nightId, f.node_id);
        const runs = history.length;
        const failures = history.filter((x) => x === "failed" || x === "error").length;
        let wilsonStr = "N/A";
        if (runs > 0) {
          const { low, high } = wilsonInterval(failures, runs);
          wilsonStr = `[${(low * 100).toFixed(1)}%, ${(high * 100).toFixed(1)}%]`;
        }

        // Add fix information from evidence_json
        let fixInfo = "-";
        if (f.status === "accepted" || f.status === "needs-human") {
          const evidence = f.evidence_json ? JSON.parse(f.evidence_json) : {};
          const attempts = evidence.attempts ?? 1;
          if (f.status === "accepted") {
            const verifyRuns = evidence.verify?.runs ?? 0;
            const verifyFailures = evidence.verify?.failures ?? 0;
            const fullSuiteOk = evidence.verify?.fullSuiteOk ?? true;
            const diffStat = evidence.diffStat;
            const branch = evidence.branch;
            
            let info = `✅ ${attempts} attempts, verification: ${verifyFailures}/${verifyRuns} failures`;
            if (fullSuiteOk) info += ", full suite OK";
            if (diffStat) info += `, ${diffStat.files} files (+${diffStat.added}/-${diffStat.removed})`;
            if (branch) info += `, branch: ${branch}`;
            fixInfo = info;
          } else {
            fixInfo = `❌ ${attempts} attempts, needs review`;
          }
        }

        return `| \`${f.node_id}\` | ${f.status} | ${failures}/${runs} | ${wilsonStr} | ${fixInfo} |`;
      });

      const markdown = `# Morning Report: ${nightId}

- **Target**: ${night?.target ?? "unknown"}
- **Commit**: ${night?.commit_sha ?? "unknown"}
- **Start**: ${night?.started_at ?? ""}
- **Finish**: ${finishedAt}
- **Rounds Run**: ${roundsRun}
- **Tests Seen**: ${totalTests}

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval | Fix Info |
|---|---|---|---|---|
${tableRows.length > 0 ? tableRows.join("\n") : "| None | - | - | - | - |"}
`;

      fs.writeFileSync(reportPath, markdown, "utf8");
      store.finishNight(nightId, "completed", finishedAt);
      log.log("report", `morning report written: ${reportPath}`);
      return { report: reportPath };
    },
  });

  return { prepare: prepareTool, scout: scoutTool, triage: triageTool, fix: fixTool, report: reportTool };
}

export function nightWorkflow() {
  return defineWorkflow({
    id: "night-shift",
    name: "Flakewarden Night Workflow",
    steps: [
      inputStep(),
      toolStep("prepare", "prepare", { arguments: { nightId: "{{input.nightId}}", target: "{{input.target}}" } }),
      toolStep("scout", "scout", { arguments: { nightId: "{{input.nightId}}", scoutUntil: "{{input.scoutUntil}}", maxRounds: "{{input.maxRounds}}" } }),
      toolStep("triage", "triage", { arguments: { nightId: "{{input.nightId}}", maxFixes: "{{input.maxFixes}}" } }),
      toolStep("fix", "fix", { arguments: { nightId: "{{input.nightId}}", maxFixes: "{{input.maxFixes}}" } }),
      toolStep("report", "report", { arguments: { nightId: "{{input.nightId}}" } }),
      outputStep(),
    ],
  }).workflow;
}

export async function runNight({
  store,
  log,
  target,
  nightId,
  hours,
  maxRounds,
  maxFixes,
  workDir,
  runsDir,
  now = () => new Date(),
  runScoutFn = runScout,
  config,
  diagnoseFlakeFn,
  runFixerFn,
  verifyFixFn,
  waitFn,
}: {
  store: FlakeStore;
  log: NightLog;
  target: RoundTarget;
  nightId: string;
  hours: number;
  maxRounds: number;
  maxFixes: number;
  workDir: string;
  runsDir: string;
  now?: () => Date;
  runScoutFn?: typeof runScout;
  config?: FlakewardenConfig;
  diagnoseFlakeFn?: typeof diagnoseFlake;
  runFixerFn?: typeof runFixer;
  verifyFixFn?: typeof verifyFix;
  waitFn?: (ms: number) => Promise<void>;
}) {
  const toolsDefs = createNightTools({ store, log, target, workDir, runsDir, now, runScoutFn, config, diagnoseFlakeFn, runFixerFn, verifyFixFn, waitFn });
  const tools = new ToolRegistry();
  tools.register(toolsDefs.prepare);
  tools.register(toolsDefs.scout);
  tools.register(toolsDefs.triage);
  tools.register(toolsDefs.fix);
  tools.register(toolsDefs.report);

  const providers = new ProviderRegistry();
  const runtime = new OmegaRuntime({ tools, providers });
  const runner = new AgentWorkflowRunner({
    runtime,
    agents: [],
    onEvent: checkpointSaver(store, `night:${nightId}`),
  });

  const workflow = nightWorkflow();
  const scoutBudgetMs = Math.floor(hours * 3600000 * 0.9);
  const scoutUntil = new Date(now().getTime() + scoutBudgetMs).toISOString();

  return runDurable({
    store,
    key: `night:${nightId}`,
    workflow,
    input: { nightId, target: target.repoDir, scoutUntil, maxRounds, maxFixes },
    runner,
  });
}
