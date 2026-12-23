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
import { execGit } from "../fix/git.ts";
import type { FlakeStore } from "../state/store.ts";
import type { NightLog } from "../log/night-log.ts";
import { formatDuration } from "../report/duration.ts";
import { runCommand } from "../scout/process.ts";
import { runScout } from "../scout/scout.ts";
import type { RoundTarget } from "../scout/round.ts";
import { wilsonInterval } from "../scout/stats.ts";
import { checkpointSaver, runDurable } from "./durable.ts";
import { diagnoseFlake, type Diagnosis } from "../diagnose/diagnose.ts";
import { createFixWorktree, collectDiff, commitFix, sanitizeSlug, checkoutState } from "../fix/workspace.ts";
import { runFixer } from "../fix/fixer.ts";
import { verifyFix, findFailingRound } from "../verify/verify.ts";
import { reviewFix, type ReviewerResult } from "../agents/reviewer.ts";
import { analyzeFix, type AnalyzeFixResult } from "../verify/sonar.ts";
import { runSoak, type SoakResult } from "../verify/soak.ts";
import type { FlakewardenConfig } from "../config.ts";
import { investigate, type Investigation } from "../agents/investigator.ts";
import { rememberFix } from "../agents/memory.ts";
import { writePullRequest } from "../report/pull-request.ts";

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
  reviewFixFn?: typeof reviewFix;
  analyzeFixFn?: typeof analyzeFix;
  runSoakFn?: typeof runSoak;
  investigateFn?: typeof investigate;
  waitFn?: (ms: number) => Promise<void>;
}

export function createNightTools(deps: NightToolsDeps) {
  const { store, log, target, workDir, runsDir, now = () => new Date(), runScoutFn = runScout, diagnoseFlakeFn, runFixerFn, verifyFixFn, reviewFixFn, analyzeFixFn, runSoakFn, config, waitFn } = deps;
  // Capture deps for use in tools
  const capturedDeps = deps;
  
  // Default wait function
  const defaultWait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const wait = waitFn ?? defaultWait;

  const prepareTool = tool({
    name: "prepare",
    description: "Initialize or resume night, record commit SHA and log status.",
    inputSchema: { nightId: "string", target: "string" },
    execute: async ({ nightId }: { nightId: string; target: string }) => {
      fs.mkdirSync(workDir, { recursive: true });
      const commit = execGit(["-C", target.repoDir, "rev-parse", "HEAD"]).trim();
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

      // 1. Create night branch that accumulates accepted fixes
      const nightBranchName = `flakewarden/night-${nightId}`;
      const worktreesDir = path.join(workDir, "worktrees");
      const nightWorktreeDir = path.join(worktreesDir, "night");
      fs.mkdirSync(worktreesDir, { recursive: true });
      
      // Check if night branch exists, create from HEAD if not
      let nightBranchTip: string | undefined;
      try {
        const branchExists = execGit(["-C", target.repoDir, "branch", "--list", nightBranchName]).trim().includes(nightBranchName);
        
        if (!branchExists) {
          execGit(["-C", target.repoDir, "branch", nightBranchName]);
          log.log("fix", `created night branch ${nightBranchName}`);
        }
        
        // Create night worktree if needed
        if (!fs.existsSync(path.join(nightWorktreeDir, ".git"))) {
          execGit(["-C", target.repoDir, "worktree", "add", nightWorktreeDir, nightBranchName]);
          log.log("fix", `created night worktree at ${nightWorktreeDir}`);
        }
        
        // Get night branch tip
        nightBranchTip = execGit(["-C", nightWorktreeDir, "rev-parse", "HEAD"]).trim();
      } catch (e) {
        log.log("fix", `failed to create night branch: ${e}`);
      }
      
      // Set when the agent escapes its worktree; nothing more is fixed after that.
      let checkoutViolated = false;
      const gitHead = (dir: string): string =>
        execGit(["-C", dir, "rev-parse", "HEAD"]).trim();

      for (const flake of toFix) {
        if (checkoutViolated) break;
        const nodeId = flake.node_id;
        // The tip moves every time a fix is accepted.
        if (nightBranchTip) nightBranchTip = gitHead(nightWorktreeDir);
        const nightHasFixes = nightBranchTip !== undefined && nightBranchTip !== gitHead(target.repoDir);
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
          log.log("fix", `resuming ${nodeId}: ${resumeAttempt} attempt(s) were finished before the interruption`);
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

        // Create worktree - use night branch tip as startPoint if available
        const slug = sanitizeSlug(nodeId);
        const startRef = nightBranchTip ? nightWorktreeDir : target.repoDir;
        const worktree = createFixWorktree({
          repoDir: startRef,
          workDir: worktreesDir,
          flakeSlug: slug,
          startPoint: nightBranchTip,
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

        // 4. Before calling Tirion, check if night branch has accepted fixes
        // and run full verification - if passes, skip Tirion
        if (nightHasFixes) {
          log.log("fix", `checking whether an accepted fix already cures ${nodeId}`);
          try {
            const preVerifyResult = await (capturedDeps.verifyFixFn ?? verifyFix)({
              repoDir: target.repoDir,
              worktreeDir: nightWorktreeDir,
              pythonPath: target.python,
              nodeId,
              diagnosis,
              baseCommit: nightBranchTip!,
              knownFlaky: knownFlaky.filter(id => id !== nodeId),
              loadWorkers: target.loadWorkers,
              runs: 300, // Full verification
              workDir,
              skipGuard: true,
            });
            
            if (preVerifyResult.ok) {
              // The changes made so far; with more than one, any of them may be the cure.
              const direct = store.listFlakes(nightId).filter(
                f => f.status === "accepted" && !JSON.parse(f.evidence_json ?? "{}").coveredBy
              );
              const coveredBy = direct.map((f) => f.node_id).join(", ");
              const coveringEvidence = direct.length === 1 ? JSON.parse(direct[0].evidence_json ?? "{}") : {};
              const coveringInvestigation = coveringEvidence.investigation as Investigation | undefined;

              store.transitionFlake(nightId, nodeId, store.getFlake(nightId, nodeId)!.status, "accepted", {
                attempts: 0,
                evidence_json: JSON.stringify({
                  coveredBy,
                  preVerification: {
                    runs: preVerifyResult.runs,
                    failures: preVerifyResult.failures,
                    fullSuiteOk: preVerifyResult.fullSuiteOk,
                  },
                  investigation: coveringInvestigation,
                }),
              });
              log.log("fix", `already fixed by change for ${coveredBy || "unknown"}`);
              results.push({ nodeId, status: "accepted", attempts: 0, reason: "already fixed by night branch" });
              fixAccepted = true;
              
              // Remember that this was already fixed (task 09b)
              // Use the covering fix's investigation if available
              if (coveringInvestigation) {
                try {
                  await rememberFix(capturedDeps.config?.paths.stateDir ?? "state", {
                    target: target.repoDir,
                    nodeId,
                    nightId,
                    cause: diagnosis.cause,
                    polluters: diagnosis.polluters,
                    rootCause: coveringInvestigation.rootCause,
                    files: coveringInvestigation.evidence.map(e => e.split(":")[0]),
                  });
                } catch (e) {
                  log.log("fix", `failed to remember fix: ${e}`);
                }
              }
            } else {
              log.log("fix", `pre-verification failed, proceeding to fix: ${preVerifyResult.reasons.join(", ")}`);
            }
          } catch (e) {
            log.log("fix", `pre-verification error: ${e}`);
          }
        }

        // Investigate before first Tirion attempt (task 09)
        let investigationResult: Investigation | undefined;
        const investigateCheckpointKey = `investigate:${nightId}:${nodeId}`;
        const existingInvestigation = store.loadCheckpoint<Investigation>(investigateCheckpointKey);
        if (existingInvestigation) {
          investigationResult = existingInvestigation;
          log.log("investigate", `resuming with existing investigation for ${nodeId}`);
        } else if (!fixAccepted && attempt < maxAttempts && capturedDeps.config?.investigator) {
          try {
            log.log("investigate", `investigating ${nodeId}`);
            investigationResult = await (capturedDeps.investigateFn ?? investigate)({
              provider: capturedDeps.config.investigator,
              nodeId,
              diagnosis,
              worktreeDir: worktree.dir,
              pythonPath: target.python,
              stateDir: capturedDeps.config?.paths.stateDir ?? "state",
              target: target.repoDir,
              onNote: (message) => log.log("investigate", message),
            });
            if (investigationResult) {
              log.log("investigate", `experiments=${investigationResult.experiments} recalled=${investigationResult.recalled ?? 0} root cause: ${investigationResult.rootCause.slice(0, 100)}`);
              store.saveCheckpoint(investigateCheckpointKey, investigationResult);
            } else {
              log.log("investigate", `no result`);
            }
          } catch (e) {
            log.log("investigate", `error: ${e}`);
          }
        }

        while (attempt < maxAttempts && !fixAccepted) {
          attempt++;
          log.log("fix", `attempt ${attempt}/${maxAttempts} for ${nodeId}`);

          // Only finished attempts are counted: one cut off by a kill is run again.
          store.saveCheckpoint(checkpointKey, { attempt: attempt - 1, sessionId: lastSessionId, feedback: lastFeedback });

          // Ensure we're in 'fixing' state (may already be there from previous iteration)
          const beforeStatus = store.getFlake(nightId, nodeId)?.status;
          if (beforeStatus === "diagnosed") {
            store.transitionFlake(nightId, nodeId, "diagnosed", "fixing");
          } else if (beforeStatus === "verifying") {
            store.transitionFlake(nightId, nodeId, "verifying", "fixing");
          }
          // If in 'fixing' state already, no transition needed

          const checkoutBefore = checkoutState(target.repoDir);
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
            investigation: investigationResult,
          });

          if (checkoutState(target.repoDir) !== checkoutBefore) {
            const reason = "SAFETY: the fixer changed the original checkout";
            log.log("fix", `${reason} at ${target.repoDir}; nothing more will be fixed tonight`);
            store.transitionFlake(nightId, nodeId, "fixing", "needs-human", {
              attempts: attempt,
              evidence_json: JSON.stringify({ diagnosis, reason }),
            });
            results.push({ nodeId, status: "needs-human", attempts: attempt, reason });
            checkoutViolated = true;
            break;
          }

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

          // Infrastructure error - don't count as attempt, retry up to 3 times
          if (fixResult.status === "infrastructure-error") {
            rateLimitRetries++;
            if (rateLimitRetries <= maxRateLimitRetries) {
              log.log("fix", `infrastructure error on ${nodeId}: ${fixResult.error}, waiting 30s (retry ${rateLimitRetries}/${maxRateLimitRetries})`);
              await wait(30000);
              attempt--; // Don't count this as an attempt
              // Store in evidence that this was skipped
              lastFeedback = `not attempted: ${fixResult.error}`;
              lastSessionId = fixResult.sessionId;
              store.saveCheckpoint(checkpointKey, { attempt, sessionId: lastSessionId, feedback: lastFeedback });
              continue;
            }
            // Max retries exceeded - leave resumable
            log.log("fix", `infrastructure error on ${nodeId}, max retries exceeded`);
            store.upsertFlake(nightId, nodeId, "fixing", {
              attempts: attempt,
              evidence_json: JSON.stringify({ diagnosis, reason: `not attempted: ${fixResult.error}` }),
            });
            results.push({ nodeId, status: "not-attempted", attempts: attempt, reason: fixResult.error });
            break;
          }

          if (fixResult.status === "failed") {
            log.log("fix", `attempt ${attempt} failed for ${nodeId}: ${fixResult.error}`);
            lastFeedback = `Fix attempt ${attempt} failed: ${fixResult.error}`;
            log.log("fix", `rejected: ${lastFeedback.slice(0, 300)}`);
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
            // Get the diff for reviewer and sonar
            const { diff } = collectDiff(worktree.dir, worktree.baseCommit);

            // Run SonarQube analysis (if configured)
            const targetConfig = Object.values(capturedDeps.config?.targets ?? {}).find(
              (t) => path.resolve(t.repoDir) === path.resolve(target.repoDir),
            );
            let sonarReport: AnalyzeFixResult | undefined;
            const projectKey = targetConfig?.sonarProjectKey;

            // A configured target is never accepted without a finished, passing analysis.
            if (projectKey) {
              const sonarToken = process.env["SONAR_TOKEN"];
              const organization = capturedDeps.config?.sonar?.organization;
              sonarReport = { status: "ERROR", issues: [] };
              if (projectKey === capturedDeps.config?.sonar?.projectKey) {
                log.log("fix", "SonarQube: the target's project key is flakewarden's own project; refusing to upload");
              } else if (!sonarToken || !organization) {
                log.log("fix", "SonarQube: token or organization missing, cannot analyse");
              } else {
                log.log("fix", `running SonarQube analysis for ${nodeId}`);
                try {
                  sonarReport = await (capturedDeps.analyzeFixFn ?? analyzeFix)({
                    worktreeDir: worktree.dir,
                    projectKey,
                    organization,
                    token: sonarToken,
                    workDir: path.resolve(workDir, "sonar", slug),
                  });
                } catch (e) {
                  log.log("fix", `SonarQube analysis failed: ${e}`);
                }
              }
              log.log("fix", `SonarQube gate for ${nodeId}: ${sonarReport.status}`);
            }

            // Run reviewer (if configured)
            const reviewerConfig = capturedDeps.config?.reviewer;
            let reviewResult: ReviewerResult;
            if (reviewerConfig) {
              log.log("fix", `running reviewer for ${nodeId}`);
              reviewResult = await (capturedDeps.reviewFixFn ?? reviewFix)({
                provider: reviewerConfig,
                nodeId,
                diagnosis,
                diff,
                verification: verifyResult,
                sonar: sonarReport ? { status: sonarReport.status, issues: sonarReport.issues } : undefined,
              });
              log.log("fix", `reviewer verdict: ${reviewResult.verdict}`);
            } else {
              // No reviewer configured = accept
              reviewResult = { verdict: "approve", reasons: [] };
            }

            // Check verdict and sonar status
            if (reviewResult.verdict === "reject" || (sonarReport && sonarReport.status !== "OK")) {
              const reasons = [...reviewResult.reasons];
              if (sonarReport && sonarReport.status !== "OK") {
                reasons.push(`SonarQube gate: ${sonarReport.status}`);
                if (sonarReport.issues.length > 0) {
                  reasons.push(`Issues: ${sonarReport.issues.slice(0, 3).map(i => i.message).join("; ")}`);
                }
              }
              lastFeedback = `Review rejected: ${reasons.join("; ")}`;
              log.log("fix", `rejected: ${lastFeedback.slice(0, 300)}`);
              lastSessionId = fixResult.sessionId;
              store.saveCheckpoint(checkpointKey, { attempt, sessionId: lastSessionId, feedback: lastFeedback });
              // Transition back to fixing for retry
              if (attempt < maxAttempts) {
                store.transitionFlake(nightId, nodeId, "verifying", "fixing");
              }
              continue;
            }

            fixAccepted = true;
            // Fold in any commits the agent made, so one commit holds the whole fix.
            execGit(["-C", worktree.dir, "reset", "--soft", worktree.baseCommit]);
            commitFix({ dir: worktree.dir, message: `fix: resolve flaky ${nodeId}` });
            
            // 3. Cherry-pick the fix commit onto the night branch
            try {
              const fixCommitSha = execGit(["-C", worktree.dir, "rev-parse", "HEAD"]).trim();
              
              execGit([
                "-C", nightWorktreeDir,
                "-c", "user.name=flakewarden",
                "-c", "user.email=flakewarden@localhost",
                "cherry-pick", fixCommitSha,
              ]);

              log.log("fix", `cherry-picked fix for ${nodeId} onto night branch`);
            } catch (e) {
              // Conflict is a real error - log it, do not hide it
              log.log("fix", `cherry-pick CONFLICT for ${nodeId}: ${e}`);
              // Abort the cherry-pick to leave a clean state
              try {
                execGit(["-C", nightWorktreeDir, "cherry-pick", "--abort"]);
              } catch {}
              // Still proceed - the fix is accepted even if cherry-pick failed
            }
            
            // Generate patch file
            const patchesDir = path.join(runsDir, nightId, "patches");
            fs.mkdirSync(patchesDir, { recursive: true });
            const patchPath = path.join(patchesDir, `${slug}.patch`);
            try {
              const patchContent = execGit(["-C", worktree.dir, "format-patch", "-1", "--stdout"]);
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
              review: reviewResult,
              sonar: sonarReport,
              investigation: investigationResult,
            };

            store.transitionFlake(nightId, nodeId, "verifying", "accepted", {
              attempts: attempt,
              evidence_json: JSON.stringify(evidenceData),
            });
            log.log("fix", `accepted fix for ${nodeId}`);
            results.push({ nodeId, status: "accepted", attempts: attempt });
            
            // Remember this fix for future nights (task 09)
            if (investigationResult) {
              try {
                await rememberFix(capturedDeps.config?.paths.stateDir ?? "state", {
                  target: target.repoDir,
                  nodeId,
                  nightId,
                  cause: diagnosis.cause,
                  polluters: diagnosis.polluters,
                  rootCause: investigationResult.rootCause,
                  files: investigationResult.evidence.map(e => e.split(":")[0]),
                });
              } catch (e) {
                log.log("fix", `failed to remember fix: ${e}`);
              }
            }
          } else {
            lastFeedback = `Verification failed: ${verifyResult.reasons.join(", ")}`;
            log.log("fix", `rejected: ${lastFeedback.slice(0, 300)}`);
            lastSessionId = fixResult.sessionId;
            // Save checkpoint AFTER attempt with feedback
            store.saveCheckpoint(checkpointKey, { attempt, sessionId: lastSessionId, feedback: lastFeedback });
            
            // Transition back to fixing for retry
            if (attempt < maxAttempts) {
              store.transitionFlake(nightId, nodeId, "verifying", "fixing");
            }
          }
        }

        if (!fixAccepted && !checkoutViolated && attempt >= maxAttempts) {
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
        const reason = f.evidence_json ? String(JSON.parse(f.evidence_json).reason ?? "") : "";
        if (f.status === "fixing" && reason.startsWith("not attempted")) {
          fixInfo = reason.replaceAll("\n", " ").replaceAll("|", "/").slice(0, 160);
        }
        if (f.status === "accepted" || f.status === "needs-human") {
          const evidence = f.evidence_json ? JSON.parse(f.evidence_json) : {};
          const attempts = evidence.attempts ?? 1;
          if (f.status === "accepted" && evidence.coveredBy) {
            const pre = evidence.preVerification ?? {};
            fixInfo = `✅ already fixed by the change for \`${evidence.coveredBy}\`, verification: ${pre.failures}/${pre.runs} failures`;
          } else if (f.status === "accepted") {
            const verifyRuns = evidence.verify?.runs ?? 0;
            const verifyFailures = evidence.verify?.failures ?? 0;
            const fullSuiteOk = evidence.verify?.fullSuiteOk ?? true;
            const diffStat = evidence.diffStat;
            const branch = evidence.branch;
            const review = evidence.review;
            const sonar = evidence.sonar;
            
            let info = `✅ ${attempts} attempts, verification: ${verifyFailures}/${verifyRuns} failures`;
            if (fullSuiteOk) info += ", full suite OK";
            if (diffStat) info += `, ${diffStat.files} files (+${diffStat.added}/-${diffStat.removed})`;
            if (branch) info += `, branch: ${branch}`;
            if (review) info += `, reviewer: ${review.verdict}`;
            if (sonar) info += `, sonar: ${sonar.status}`;
            fixInfo = info;
          } else {
            fixInfo = `❌ ${attempts} attempts, needs review${reason.startsWith("SAFETY") ? `: ${reason}` : ""}`;
          }
        }

        return `| \`${f.node_id}\` | ${f.status} | ${failures}/${runs} | ${wilsonStr} | ${fixInfo} |`;
      });

      // Get soak info from checkpoint
      const soakCheckpoint = store.loadCheckpoint<{
        runs: number;
        failures: number;
        nightBranch?: string;
        failureInfo?: Record<string, { count: number; firstSeed: number }>;
      }>(`soak:${nightId}`);
      const soakRuns = soakCheckpoint?.runs ?? 0;
      const soakFailures = soakCheckpoint?.failures ?? 0;
      const soakBranch = soakCheckpoint?.nightBranch ?? "";
      const soakBound = soakFailures === 0 ? (soakRuns > 0 ? (3 / soakRuns).toFixed(4) : "N/A") : "N/A";

      const fixedIds = new Set(flakes.filter((f) => f.status === "accepted").map((f) => f.node_id));
      const flakyIds = new Set(store.flakyCandidates(nightId).map((c) => c.nodeId));
      const seen = Object.entries(soakCheckpoint?.failureInfo ?? {});
      const group = (title: string, keep: (id: string) => boolean): string => {
        const rows = seen
          .filter(([id]) => keep(id))
          .map(([id, info]) => `- \`${id}\`: ${info.count} failures, first with seed ${info.firstSeed}`);
        return `**${title}**: ${rows.length === 0 ? "none" : `\n${rows.join("\n")}`}`;
      };
      const fixedLine = fixedIds.size === 0
        ? "No test was fixed tonight."
        : `Runs in which a fixed test failed: ${soakFailures} of ${soakRuns} (95% upper bound on the failure rate: ${soakBound}).`;
      const soakSection = soakRuns === 0 ? "No soak runs." : [
        fixedLine,
        group("Fixed tonight but seen failing", (id) => fixedIds.has(id)),
        group("Known flaky, not fixed", (id) => !fixedIds.has(id) && flakyIds.has(id)),
        group("New failures the Scout never saw", (id) => !fixedIds.has(id) && !flakyIds.has(id)),
      ].join("\n\n");

      // Build "Why they were flaky" section (task 09b)
      const whySection: string[] = [];
      const investigateCheckpointKey = (nodeId: string) => `investigate:${nightId}:${nodeId}`;
      for (const f of flakes) {
        if (f.status === "accepted" || f.status === "needs-human") {
          // Check if this flake was covered by another fix
          const evidence = f.evidence_json ? JSON.parse(f.evidence_json) : {};
          const coveredBy = evidence.coveredBy;
          
          if (coveredBy) {
            whySection.push(`### \`${f.node_id}\``);
            whySection.push(`- Cured by the change for \`${coveredBy}\`; not investigated separately.`);
            whySection.push("");
          } else {
            // Get investigation from checkpoint or evidence_json
            let inv = store.loadCheckpoint<Investigation>(investigateCheckpointKey(f.node_id));
            if (!inv && evidence.investigation) {
              inv = evidence.investigation as Investigation;
            }
            if (inv) {
              whySection.push(`### \`${f.node_id}\``);
              whySection.push(`- **Root cause**: ${inv.rootCause}`);
              whySection.push(`- **Confidence**: ${inv.confidence}`);
              if (inv.evidence.length > 0) {
                whySection.push("- **Evidence**:");
                for (const e of inv.evidence) {
                  whySection.push(`  - \`${e}\``);
                }
              }
              whySection.push("");
            }
          }
        }
      }
      const whyMarkdown = whySection.length > 0
        ? `## Why they were flaky\n\n${whySection.join("\n")}`
        : "";

      const prPath = writePullRequest({ nightId, runsDir, repoDir: target.repoDir, store });
      if (prPath) {
        log.log("report", `pull request text written: ${prPath}`);
      }
      const prLink = prPath
        ? `\n- **Pull request text**: [pull-request.md](./${nightId}/pull-request.md)`
        : "";

      const markdown = `# Morning Report: ${nightId}

- **Target**: ${night?.target ?? "unknown"}
- **Commit**: ${night?.commit_sha ?? "unknown"}
- **Start**: ${night?.started_at ?? ""}
- **Finish**: ${finishedAt}
- **Duration**: ${formatDuration(night?.started_at ?? "", finishedAt)}
- **Rounds Run**: ${roundsRun}
- **Tests Seen**: ${totalTests}
- **Night Branch**: ${soakBranch || "none"}
- **Soak Runs**: ${soakRuns} full suite runs${prLink}

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval | Fix Info |
|---|---|---|---|---|
${tableRows.length > 0 ? tableRows.join("\n") : "| None | - | - | - | - |"}

${whyMarkdown}
## Soak until morning

${soakSection}
`;

      fs.writeFileSync(reportPath, markdown, "utf8");

      store.finishNight(nightId, "completed", finishedAt);
      log.log("report", `morning report written: ${reportPath}`);
      return { report: reportPath };
    },
  });

  const soakTool = tool({
    name: "soak",
    description: "Run soak tests to verify fixes remain stable until deadline.",
    inputSchema: { nightId: "string", deadline: "string" },
    execute: async ({ nightId, deadline }: { nightId: string; deadline: string }) => {
      const deadlineDate = new Date(deadline);
      
      // Collect accepted fixes - get commit SHA from the worktree
      const acceptedFlakes = store.listFlakes(nightId).filter(f => f.status === "accepted");
      const acceptedFixes: Array<{ nodeId: string; commitSha: string; branch: string }> = [];
      
      for (const f of acceptedFlakes) {
        const evidence = f.evidence_json ? JSON.parse(f.evidence_json) : {};
        const branch = evidence.branch ?? "";
        // The fix is committed in its own worktree - get SHA from there
        // For now, use a placeholder; real implementation would store SHA in evidence
        const commitSha = branch; // Use branch identifier as placeholder
        acceptedFixes.push({ nodeId: f.node_id, commitSha, branch });
      }

      const result = await (capturedDeps.runSoakFn ?? runSoak)({
        store,
        log,
        nightId,
        target,
        workDir,
        runsDir,
        deadline: deadlineDate,
        acceptedFixes,
        knownFixed: acceptedFixes.map((f) => f.nodeId),
      });

      log.log("soak", `finished: runs=${result.runs} failures=${result.failures}`);
      return result;
    },
  });

  return { prepare: prepareTool, scout: scoutTool, triage: triageTool, fix: fixTool, soak: soakTool, report: reportTool };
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
      toolStep("soak", "soak", { arguments: { nightId: "{{input.nightId}}", deadline: "{{input.endsAt}}" } }),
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
  reviewFixFn,
  analyzeFixFn,
  runSoakFn,
  investigateFn,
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
  reviewFixFn?: typeof reviewFix;
  analyzeFixFn?: typeof analyzeFix;
  runSoakFn?: typeof runSoak;
  investigateFn?: typeof investigate;
  waitFn?: (ms: number) => Promise<void>;
}) {
  const toolsDefs = createNightTools({ store, log, target, workDir, runsDir, now, runScoutFn, config, diagnoseFlakeFn, runFixerFn, verifyFixFn, reviewFixFn, analyzeFixFn, runSoakFn, investigateFn, waitFn });
  const tools = new ToolRegistry();
  tools.register(toolsDefs.prepare);
  tools.register(toolsDefs.scout);
  tools.register(toolsDefs.triage);
  tools.register(toolsDefs.fix);
  tools.register(toolsDefs.soak);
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
  const start = now().getTime();
  const scoutUntil = new Date(start + scoutBudgetMs).toISOString();
  // Computed once and kept in the workflow input, so a restart keeps the same end.
  const endsAt = new Date(start + hours * 3600000).toISOString();

  return runDurable({
    store,
    key: `night:${nightId}`,
    workflow,
    input: { nightId, target: target.repoDir, scoutUntil, endsAt, maxRounds, maxFixes },
    runner,
  });
}
