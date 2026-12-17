# Tirion task 03: the Scout (rerun a pytest suite under perturbations)

Read CLAUDE.md, docs/ARCHITECTURE.md and all of src/ and test/ first. Same
conventions as before (Node type stripping, erasable TS, `.ts` imports,
node:test, no new npm dependencies). The Scout uses NO language model.

## Background
A test is flaky when it both passes and fails on the same commit. The Scout
reruns the target repo's pytest suite many times, each time under a
perturbation, and records every outcome in the store (`src/state/store.ts`)
so that a killed night resumes where it stopped.

## 1. `src/scout/process.ts`
`runCommand({cmd, args, cwd, env, timeoutSec, stdoutPath?}): Promise<{exitCode:
number | null; signal: string | null; timedOut: boolean; durationSec: number}>`.
Spawn with `detached: true` so the child gets its own process group; on timeout
kill the whole group (`process.kill(-pid, "SIGKILL")`). Stream stdout+stderr to
`stdoutPath` when given. Never use a shell (no `shell: true`).

## 2. `src/scout/load.ts`
`startCpuLoad(workers: number): { stop(): Promise<void> }` starts `workers`
busy-loop child processes (`process.execPath -e "for(;;){}"`) to create CPU
contention, and `stop()` kills them and waits for exit. Guarantee cleanup even
if the caller throws (document that callers must use try/finally).

## 3. `src/scout/round.ts`
Types: `ScoutMode = "shuffle" | "load"`.
`runRound({target, roundNo, seed, mode, workDir}): Promise<RoundResult>` where
`target = { repoDir: string; python: string; pytestArgs: string[];
timeoutSec: number; loadWorkers: number }`.
- Command: `<python> -m pytest -p randomly -p no:cacheprovider -q
  --randomly-seed=<seed> --report-log=<workDir>/round-<roundNo>.jsonl
  ...pytestArgs`, cwd = repoDir.
- In `"load"` mode run it while `startCpuLoad(target.loadWorkers)` is active.
- Parse the report log with `parseReportLog`. If the report log is missing or
  empty (collection error, timeout), return `outcomes: []` and keep exitCode /
  timedOut so the caller can log it.
- `RoundResult = { roundNo, seed, mode, exitCode, timedOut, startedAt,
  finishedAt, outcomes }` (ISO timestamps).

## 4. `src/scout/scout.ts`
`seedFor(nightId: string, roundNo: number): number` – deterministic 31-bit
integer from a SHA-256 of `${nightId}:${roundNo}` (so a resumed round reruns
with the same seed).
`modeFor(roundNo: number): ScoutMode` – every third round (3, 6, 9…) is
`"load"`, the others `"shuffle"`.
`runScout({store, log, nightId, target, workDir, maxRounds, deadline: Date,
now?: () => Date, runRoundFn = runRound}): Promise<{roundsRun: number;
candidates: Array<{nodeId; runs; failures}>}>`:
- skips round numbers already in `store.completedRoundNumbers(nightId)`;
- before each round checks `now() < deadline`, stops otherwise;
- logs one line per round via `log.log("scout", ...)`: round number, mode,
  seed, passed/failed/error/skipped counts, seconds, and timeouts;
- records each finished round with `store.recordRound` (outcomes from the
  report log);
- after each round compares `store.flakyCandidates(nightId)` with the previous
  list and logs each newly found flaky node id (with failures/runs), and
  upserts it into the flakes table with status `"confirmed"` if it is not
  there yet;
- returns the final candidate list.

## 5. Tests (`test/scout.test.ts`, `test/process.test.ts`)
- `runCommand`: exit code, timeout kills a child that sleeps (use
  `process.execPath -e "setTimeout(()=>{}, 60000)"` with timeoutSec 1).
- `startCpuLoad`: starts N processes and stop() leaves none running.
- `seedFor` deterministic and differs across rounds; `modeFor`.
- `runScout` with a FAKE `runRoundFn` (no Python needed) and a real store in a
  temp dir: a test that passes in round 1 and fails in round 2 becomes a
  candidate and a `"confirmed"` flake; on a second call with the same store,
  already-completed rounds are not run again (count calls of the fake);
  deadline stops early.
- Integration test that runs real pytest ONLY when the environment variable
  `FLAKEWARDEN_TEST_PYTHON` points to a Python with pytest, pytest-randomly and
  pytest-reportlog installed; otherwise it is skipped with `t.skip()`. It runs
  `runRound` against the fixture in `test/fixtures/sample-repo/`.

## 6. Fixture `test/fixtures/sample-repo/`
A tiny Python package with: `tests/test_stable.py` (2 always-passing tests),
`tests/test_order.py` with an order-dependent pair (module-level list mutated by
one test, asserted empty by the other), and `tests/test_timing.py` with a test
that fails under CPU contention (asserts that a 20 ms `time.sleep` plus a short
busy loop completes within a tight bound). Add a `pytest.ini` with
`testpaths = tests`.

Run `node --test "test/**/*.test.ts"` and make everything pass. Do not modify
docs/, CLAUDE.md, README.md, .env.example, flakewarden.config.json or
tirion-tasks/. Do not stop or ask before all deliverables exist and pass.
Reply with a short summary and the test result.
