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
import { verifyFix } from "../verify/verify.ts";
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
}

export function createNightTools(deps: NightToolsDeps) {
  const { store, log, target, workDir, runsDir, now = () => new Date(), runScoutFn = runScout, diagnoseFlakeFn, runFixerFn, verifyFixFn, config } = deps;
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

  // Capture deps for use in fix tool
  const capturedDeps = deps;

  const fixTool = tool({
    name: "fix",
    description: "Diagnose and fix selected flaky tests, verify fixes.",
    inputSchema: { nightId: "string", maxFixes: "string" },
    execute: async ({ nightId, maxFixes }: { nightId: string; maxFixes: string | number }) => {
      const limit = Number(maxFixes);
      const selectedFlakes = store.listFlakes(nightId).filter(f => f.status === "confirmed" || f.status === "diagnosed");
      const toFix = selectedFlakes.slice(0, limit);
      log.log("fix", `processing ${toFix.length} flake(s)`);

      const fixerConfig = capturedDeps.config?.fixer ?? {};
      const tirionBin = fixerConfig.tirionBin ?? process.env.TIRION_BIN ?? "tirion";
      const maxAttempts = fixerConfig.maxAttempts ?? 2;
      const timeoutSec = fixerConfig.timeoutSec ?? 900;
      const provider = fixerConfig.provider;
      const model = fixerConfig.model;

      const results: Array<{ nodeId: string; status: string; attempts: number; reason?: string }> = [];
      const logDir = path.join(runsDir, nightId, "fix-logs");
      fs.mkdirSync(logDir, { recursive: true });

      for (const flake of toFix) {
        const nodeId = flake.node_id;
        const checkpointKey = `fix:${nightId}:${nodeId}`;

        // Skip if already done
        const existing = store.getFlake(nightId, nodeId);
        if (existing?.status === "accepted" || existing?.status === "needs-human") {
          log.log("fix", `skipping ${nodeId}: already ${existing.status}`);
          continue;
        }

        // Diagnose if needed
        let diagnosis: Diagnosis;
        if (existing?.status === "diagnosed" && existing.evidence_json) {
          diagnosis = JSON.parse(existing.evidence_json) as Diagnosis;
        } else {
          store.transitionFlake(nightId, nodeId, "confirmed", "diagnosing");
          const roundDir = path.join(workDir);
          // Find first round where this node failed
          const rounds = store.completedRoundNumbers(nightId);
          let failingRoundLog = "";
          for (const roundNo of rounds) {
            const logPath = path.join(roundDir, `round-${roundNo}.jsonl`);
            if (fs.existsSync(logPath)) {
              const logContent = fs.readFileSync(logPath, "utf8");
              if (logContent.includes(nodeId) && logContent.includes("failed")) {
                failingRoundLog = logContent;
                break;
              }
            }
          }
          diagnosis = await (capturedDeps.diagnoseFlakeFn ?? diagnoseFlake)({
            target,
            nodeId,
            failingRoundLog,
            workDir,
          });
          store.transitionFlake(nightId, nodeId, "diagnosing", "diagnosed", {
            cause: diagnosis.cause,
            evidence_json: JSON.stringify(diagnosis),
          });
          log.log("fix", `diagnosed ${nodeId}: ${diagnosis.cause}`);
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
        let attempt = 0;
        let lastSessionId: string | undefined;
        let lastFeedback: string | undefined;
        let fixAccepted = false;

        // Only transition on first entry (status should be 'diagnosed' or 'fixing' on retry from verify)
        const currentStatus = store.getFlake(nightId, nodeId)?.status;
        if (currentStatus === "diagnosed") {
          store.transitionFlake(nightId, nodeId, "diagnosed", "fixing");
        }

        while (attempt < maxAttempts && !fixAccepted) {
          attempt++;
          log.log("fix", `attempt ${attempt}/${maxAttempts} for ${nodeId}`);

          // Ensure we're in 'fixing' state (may already be there from previous iteration)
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
            log.log("fix", `rate-limited on ${nodeId}`);
            store.transitionFlake(nightId, nodeId, "fixing", "needs-human", {
              attempts: attempt,
            });
            results.push({ nodeId, status: "needs-human", attempts: attempt, reason: "rate-limited" });
            break;
          }

          if (fixResult.status === "failed") {
            lastFeedback = `Fix attempt ${attempt} failed: ${fixResult.error}`;
            continue;
          }

          // Verify
          store.transitionFlake(nightId, nodeId, "fixing", "verifying");
          const verifyResult = await (capturedDeps.verifyFixFn ?? verifyFix)({
            worktreeDir: worktree.dir,
            pythonPath: target.python,
            nodeId,
            diagnosis,
            workDir,
          });

          if (verifyResult.ok) {
            fixAccepted = true;
            // Commit fix
            commitFix({ dir: worktree.dir, message: `fix: resolve flaky ${nodeId}` });
            store.transitionFlake(nightId, nodeId, "verifying", "accepted", {
              attempts: attempt,
              evidence_json: JSON.stringify({
                diagnosis,
                verify: { runs: verifyResult.runs, failures: verifyResult.failures },
              }),
            });
            log.log("fix", `accepted fix for ${nodeId}`);
            results.push({ nodeId, status: "accepted", attempts: attempt });
          } else {
            lastFeedback = `Verification failed: ${verifyResult.reasons.join(", ")}`;
            lastSessionId = fixResult.sessionId;
            // Transition back to fixing for retry (or keep in verifying for needs-human later)
            if (attempt < maxAttempts) {
              store.transitionFlake(nightId, nodeId, "verifying", "fixing");
            }
          }
        }

        if (!fixAccepted && attempt >= maxAttempts) {
          // Get current status to transition correctly
          const finalStatus = store.getFlake(nightId, nodeId)?.status;
          if (finalStatus === "fixing" || finalStatus === "verifying") {
            if (finalStatus === "fixing") {
              store.transitionFlake(nightId, nodeId, "fixing", "verifying"); // need to go through verifying
            }
            store.transitionFlake(nightId, nodeId, "verifying", "needs-human", {
              attempts: attempt,
            });
          }
          log.log("fix", `needs-human: ${nodeId}`);
          results.push({ nodeId, status: "needs-human", attempts: attempt, reason: lastFeedback });
        }

        // Save checkpoint for restart safety
        store.saveCheckpoint(checkpointKey, { attempt, sessionId: lastSessionId });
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

        // Add fix information
        let fixInfo = "-";
        if (f.status === "accepted" || f.status === "needs-human") {
          const evidence = f.evidence_json ? JSON.parse(f.evidence_json) : {};
          const attempts = evidence.attempts ?? 1;
          if (f.status === "accepted") {
            const verifyRuns = evidence.verify?.runs ?? 0;
            const verifyFailures = evidence.verify?.failures ?? 0;
            fixInfo = `✅ ${attempts} attempts, ${verifyFailures}/${verifyRuns} verify failures`;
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
}) {
  const toolsDefs = createNightTools({ store, log, target, workDir, runsDir, now, runScoutFn, config, diagnoseFlakeFn, runFixerFn, verifyFixFn });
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
