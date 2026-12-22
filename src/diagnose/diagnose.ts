import type { RoundTarget } from '../scout/round.ts';
import { executionOrder } from './order.ts';
import { runCommand } from '../scout/process.ts';
import { startCpuLoad } from '../scout/load.ts';
import { parseReportLog } from '../scout/reportlog.ts';
import { writeFileSync, mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type CauseClass =
  | 'order-dependent'
  | 'load-dependent'
  | 'nondeterministic-alone'
  | 'always-fails-alone'
  | 'not-reproduced';

export interface Diagnosis {
  nodeId: string;
  cause: CauseClass;
  polluters: string[];
  reproCommand: string;
  evidence: {
    aloneRuns: number;
    aloneFailures: number;
    prefixRuns: number;
    prefixFailures: number;
    loadRuns: number;
    loadFailures: number;
  };
  summary: string;
}

export interface RunPytestResult {
  failed: Set<string>;
  passed: Set<string>;
  exitCode: number | null;
  timedOut: boolean;
}

export type RunPytestFn = (
  nodeIds: string[],
  opts: { load?: boolean; seedless: true }
) => Promise<RunPytestResult>;

function shellQuote(s: string): string {
  // Use single quotes, escaping any internal single quotes
  return "'" + s.replace(/'/g, "'\"'\"'") + "'";
}

const DEFAULT_ALONE_RUNS = 5;

export async function diagnoseFlake(deps: {
  target: RoundTarget;
  nodeId: string;
  failingRoundLog: string;
  workDir: string;
  aloneRuns?: number;
  runPytestFn?: RunPytestFn;
}): Promise<Diagnosis> {
  const { target, nodeId, failingRoundLog, workDir, aloneRuns = DEFAULT_ALONE_RUNS } = deps;

  // Default runPytestFn implementation
  const runPytestFn: RunPytestFn =
    deps.runPytestFn ??
    (async (nodeIds: string[], opts: { load?: boolean; seedless: true }): Promise<RunPytestResult> => {
      const tmpDir = mkdtempSync(join(tmpdir(), 'diagnose-'));
      const reportLogPath = join(tmpDir, 'report.jsonl');

      try {
        const args = [
          '-m',
          'pytest',
          '-p',
          'no:randomly',
          '-p',
          'no:cacheprovider',
          '-q',
          `--report-log=${reportLogPath}`,
          '-o',
          'addopts=',
          ...nodeIds,
        ];

        const cmdOpts = {
          cmd: target.python,
          args,
          cwd: target.repoDir,
          env: {},
          timeoutSec: target.timeoutSec,
          // Keep pytest's output out of the night log.
          stdoutPath: join(tmpDir, 'pytest.log'),
        };

        let loader: ReturnType<typeof startCpuLoad> | null = null;
        let result;

        if (opts.load && target.loadWorkers > 0) {
          loader = startCpuLoad(target.loadWorkers);
        }

        try {
          result = await runCommand(cmdOpts);
        } finally {
          if (loader) await loader.stop();
        }

        let failed = new Set<string>();
        let passed = new Set<string>();

        if (existsSync(reportLogPath)) {
          const data = readFileSync(reportLogPath, 'utf8');
          if (/\S/.test(data)) {
            const outcomes = parseReportLog(data);
            for (const o of outcomes) {
              if (o.outcome === 'passed') passed.add(o.nodeId);
              else if (o.outcome === 'failed' || o.outcome === 'error') failed.add(o.nodeId);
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
    });

  const evidence = {
    aloneRuns: 0,
    aloneFailures: 0,
    prefixRuns: 0,
    prefixFailures: 0,
    loadRuns: 0,
    loadFailures: 0,
  };

  // Step 1: Run victim alone `aloneRuns` times
  let aloneFailures = 0;
  const numAloneRuns = aloneRuns;
  for (let i = 0; i < aloneRuns; i++) {
    const result = await runPytestFn([nodeId], { seedless: true });
    evidence.aloneRuns++;
    if (result.failed.has(nodeId)) {
      aloneFailures++;
      evidence.aloneFailures++;
    }
  }

  // All fail -> always-fails-alone
  if (aloneFailures === numAloneRuns) {
    const repro = `cd ${shellQuote(target.repoDir)} && ${shellQuote(target.python)} -m pytest -p no:randomly -o addopts= ${shellQuote(nodeId)}`;
    return {
      nodeId,
      cause: 'always-fails-alone',
      polluters: [],
      reproCommand: repro,
      evidence,
      summary: `Test fails every time when run alone (${numAloneRuns}/${numAloneRuns} failures). This is a deterministic failure, not a flake.`,
    };
  }

  // Some fail -> nondeterministic-alone
  if (aloneFailures > 0) {
    const repro = `cd ${shellQuote(target.repoDir)} && ${shellQuote(target.python)} -m pytest -p no:randomly -o addopts= ${shellQuote(nodeId)}`;
    return {
      nodeId,
      cause: 'nondeterministic-alone',
      polluters: [],
      reproCommand: repro,
      evidence,
      summary: `Test fails intermittently even when run alone (${aloneFailures}/${numAloneRuns} failures). Inherent nondeterminism in the test itself.`,
    };
  }

  // Step 2: Get the execution order from failing round log
  const order = executionOrder(failingRoundLog);
  const victimIndex = order.indexOf(nodeId);
  if (victimIndex === -1) {
    return {
      nodeId,
      cause: 'not-reproduced',
      polluters: [],
      reproCommand: '',
      evidence,
      summary: 'Victim not found in failing round execution order.',
    };
  }

  // Find prefix (tests before and including victim)
  const prefix = order.slice(0, victimIndex + 1);

  if (prefix.length === 1) {
    // Only victim in prefix, it passed alone, but failed in round - need load test
    // Fall through to step 3
  } else {
    // Run prefix once (no randomization)
    const prefixResult = await runPytestFn(prefix, { seedless: true });
    evidence.prefixRuns = 1;

    if (prefixResult.failed.has(nodeId)) {
      evidence.prefixFailures = 1;

      // Order-dependent: ddmin over tests before victim
      const beforeVictim = order.slice(0, victimIndex);

      // Import ddmin
      const { ddmin } = await import('./order.ts');

      const stillFails = async (subset: string[]): Promise<boolean> => {
        const testOrder = [...subset, nodeId];
        const result = await runPytestFn(testOrder, { seedless: true });
        return result.failed.has(nodeId);
      };

      const polluters = await ddmin(beforeVictim, stillFails, 60);

      const polluterIds = polluters.map(p => shellQuote(p)).join(' ');
      const repro = `cd ${shellQuote(target.repoDir)} && ${shellQuote(target.python)} -m pytest -p no:randomly -o addopts= ${polluterIds} ${shellQuote(nodeId)}`;

      return {
        nodeId,
        cause: 'order-dependent',
        polluters,
        reproCommand: repro,
        evidence,
        summary: `Test is order-dependent: fails after running ${polluters.length} polluter(s) before it.`,
      };
    }

    // Prefix passed; check load dependency
  }

  // Step 3: Rerun prefix + victim under CPU load up to 3 times
  for (let i = 0; i < 3; i++) {
    const loadResult = await runPytestFn(prefix, { load: true, seedless: true });
    evidence.loadRuns++;
    if (loadResult.failed.has(nodeId)) {
      evidence.loadFailures++;
    }
  }

  if (evidence.loadFailures > 0) {
    const repro = `cd ${shellQuote(target.repoDir)} && ${shellQuote(target.python)} -m pytest -p no:randomly -o addopts= ${shellQuote(nodeId)} # Under CPU load`;
    return {
      nodeId,
      cause: 'load-dependent',
      polluters: [],
      reproCommand: repro,
      evidence,
      summary: `Test fails under CPU load (${evidence.loadFailures}/${evidence.loadRuns} failures). Timing or resource sensitivity.`,
    };
  }

  // Step 4: Not reproduced
  return {
    nodeId,
    cause: 'not-reproduced',
    polluters: [],
    reproCommand: '',
    evidence,
    summary: 'Could not reproduce the failure with order or load perturbation.',
  };
}
