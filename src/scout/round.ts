import { runCommand, type RunCommandOptions } from './process.ts';
import { startCpuLoad } from './load.ts';
import { parseReportLog, type TestOutcome } from './reportlog.ts';
import { join } from 'node:path';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';

export type ScoutMode = 'shuffle' | 'load';

export interface RoundTarget {
  repoDir: string;
  python: string;
  pytestArgs: string[];
  timeoutSec: number;
  loadWorkers: number;
}

export interface RoundResult {
  roundNo: number;
  seed: number;
  mode: ScoutMode;
  exitCode: number | null;
  timedOut: boolean;
  startedAt: string;
  finishedAt: string;
  outcomes: TestOutcome[];
}

export async function runRound({ target, roundNo, seed, mode, workDir } : {
  target: RoundTarget;
  roundNo: number;
  seed: number;
  mode: ScoutMode;
  workDir: string;
}): Promise<RoundResult> {
  const startedAt = new Date().toISOString();
  mkdirSync(workDir, { recursive: true });
  const reportLog = join(workDir, `round-${roundNo}.jsonl`);
  const roundLog = join(workDir, `round-${roundNo}.log`);
  const cmdOpts: RunCommandOptions = {
    cmd: target.python,
    args: [
      '-m', 'pytest', '-p', 'randomly', '-p', 'no:cacheprovider', '-q',
      `--randomly-seed=${seed}`,
      `--report-log=${reportLog}`,
      ...target.pytestArgs
    ],
    cwd: target.repoDir,
    env: {},
    timeoutSec: target.timeoutSec,
    stdoutPath: roundLog,
  };
  let loader: ReturnType<typeof startCpuLoad> | null = null;
  let runResult;
  try {
    if (mode === 'load') {
      loader = startCpuLoad(target.loadWorkers);
    }
    runResult = await runCommand(cmdOpts);
  } finally {
    if (loader) await loader.stop();
  }
  let outcomes: TestOutcome[] = [];
  if (existsSync(reportLog)) {
    const data = readFileSync(reportLog, 'utf8');
    if (/\S/.test(data)) {
      outcomes = parseReportLog(data);
    }
  }
  const finishedAt = new Date().toISOString();
  return {
    roundNo, seed, mode,
    exitCode: runResult.exitCode,
    timedOut: runResult.timedOut,
    startedAt,
    finishedAt,
    outcomes,
  };
}
