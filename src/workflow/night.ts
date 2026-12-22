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

export interface NightToolsDeps {
  store: FlakeStore;
  log: NightLog;
  target: RoundTarget;
  workDir: string;
  runsDir: string;
  now?: () => Date;
  runScoutFn?: typeof runScout;
}

export function createNightTools(deps: NightToolsDeps) {
  const { store, log, target, workDir, runsDir, now = () => new Date(), runScoutFn = runScout } = deps;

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
        return `| \`${f.node_id}\` | ${f.status} | ${failures}/${runs} | ${wilsonStr} |`;
      });

      const markdown = `# Morning Report: ${nightId}

- **Target**: ${night?.target ?? "unknown"}
- **Commit**: ${night?.commit_sha ?? "unknown"}
- **Start**: ${night?.started_at ?? ""}
- **Finish**: ${finishedAt}
- **Rounds Run**: ${roundsRun}
- **Tests Seen**: ${totalTests}

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval |
|---|---|---|---|
${tableRows.length > 0 ? tableRows.join("\n") : "| None | - | - | - |"}
`;

      fs.writeFileSync(reportPath, markdown, "utf8");
      store.finishNight(nightId, "completed", finishedAt);
      log.log("report", `morning report written: ${reportPath}`);
      return { report: reportPath };
    },
  });

  return { prepare: prepareTool, scout: scoutTool, triage: triageTool, report: reportTool };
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
}) {
  const toolsDefs = createNightTools({ store, log, target, workDir, runsDir, now, runScoutFn });
  const tools = new ToolRegistry();
  tools.register(toolsDefs.prepare);
  tools.register(toolsDefs.scout);
  tools.register(toolsDefs.triage);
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
