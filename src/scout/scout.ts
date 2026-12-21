import crypto from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { runRound, type RoundResult, type ScoutMode, type RoundTarget } from './round.ts';

export function seedFor(nightId: string, roundNo: number): number {
  const data = `${nightId}:${roundNo}`;
  const hash = crypto.createHash('sha256').update(data).digest();
  return hash.readUInt32BE(0) & 0x7FFFFFFF;
}

export function modeFor(roundNo: number): ScoutMode {
  return (roundNo % 3 === 0) ? 'load' : 'shuffle';
}

export interface ScoutDeps {
  store: any;
  log: any;
  nightId: string;
  target: RoundTarget;
  workDir: string;
  maxRounds: number;
  deadline: Date;
  now?: () => Date;
  runRoundFn?: typeof runRound;
}

export async function runScout({ store, log, nightId, target, workDir, maxRounds, deadline, now = () => new Date(), runRoundFn }: ScoutDeps) {
  runRoundFn = runRoundFn ?? runRound;
  mkdirSync(workDir, { recursive: true });
  let prevCandidates: Array<{nodeId: string; runs: number; failures: number}> = store.flakyCandidates(nightId);
  let roundsRun = 0;
  for (let roundNo = 1; roundNo <= maxRounds; ++roundNo) {
    if (store.completedRoundNumbers(nightId).includes(roundNo)) continue;
    if (now() >= deadline) break;
    const seed = seedFor(nightId, roundNo);
    const mode = modeFor(roundNo);
    const result: RoundResult = await runRoundFn({ target, roundNo, seed, mode, workDir });
    let outcomeCounts = { passed: 0, failed: 0, error: 0, skipped: 0 };
    for (const o of result.outcomes) {
      if (o.outcome === 'passed') outcomeCounts.passed++;
      if (o.outcome === 'failed') outcomeCounts.failed++;
      if (o.outcome === 'error') outcomeCounts.error++;
      if (o.outcome === 'skipped') outcomeCounts.skipped++;
    }
    const logStr = `round ${roundNo} [${mode}] seed=${seed} passed=${outcomeCounts.passed} failed=${outcomeCounts.failed} error=${outcomeCounts.error} skipped=${outcomeCounts.skipped} in ${((Date.parse(result.finishedAt) - Date.parse(result.startedAt)) / 1000).toFixed(1)}s${result.timedOut ? ' TIMED OUT' : ''}`;
    log.log('scout', logStr, { roundNo, mode, seed, ...outcomeCounts, seconds: (Date.parse(result.finishedAt) - Date.parse(result.startedAt)) / 1000, timedOut: result.timedOut });

    const record = {
      roundNo,
      seed,
      mode,
      exitCode: result.exitCode ?? -1,
      startedAt: result.startedAt,
      finishedAt: result.finishedAt,
      outcomes: result.outcomes,
    };
    store.recordRound(nightId, record);

    if (result.outcomes.length === 0) {
      const logMiss = `round ${roundNo} [${mode}] seed=${seed} EMPTY ROUND: timed out or collection failure`;
      log.log('scout', logMiss, { roundNo, mode, seed, empty: true, timedOut: result.timedOut });
      prevCandidates = store.flakyCandidates(nightId);
      continue;
    }
    const nextCandidates = store.flakyCandidates(nightId);
    for (const cand of nextCandidates) {
      if (!prevCandidates.some(c => c.nodeId === cand.nodeId)) {
        log.log('scout', `NEW FLAKE ${cand.nodeId} failed ${cand.failures}/${cand.runs} runs`, { nodeId: cand.nodeId, runs: cand.runs, failures: cand.failures });
        if (!store.getFlake(nightId, cand.nodeId)) {
          store.upsertFlake(nightId, cand.nodeId, 'confirmed');
        }
      }
    }
    prevCandidates = nextCandidates;
    roundsRun++;
  }
  return { roundsRun, candidates: store.flakyCandidates(nightId) };
}
