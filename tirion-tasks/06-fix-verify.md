# Tirion task 06: Fixer and Verifier, wired into the night workflow

Read CLAUDE.md, docs/ARCHITECTURE.md, src/ and test/ first. Conventions: Node
type stripping (erasable TS only, `.ts` import paths, `import type` for types),
`node:test`, `node:assert/strict`, ESM. No new npm packages. Commands run through
`runCommand` from `src/scout/process.ts` (no shell). Edit files now; do not ask.

## `src/fix/workspace.ts`
`createFixWorktree({repoDir, workDir, flakeSlug})` -> `{dir, branch, baseCommit}`:
`git -C repoDir worktree add -B flakewarden/<slug> <workDir>/<slug> HEAD` (idempotent:
if the directory already is that worktree, reuse it). `collectDiff(dir, baseCommit)` ->
`{diff, files}` including untracked files. Never push anything.

## `src/fix/guard.ts`
`checkDiff(diff, files)` -> `{ok, reasons[]}`. Pure function. Reject when added
lines contain: retry/rerun markers (`flaky(`, `rerun`, `pytest.mark.flaky`,
`@retry`), `time.sleep(`, `pytest.mark.skip`, `pytest.skip(`, `xfail`,
`addopts`; reject when a test function or assert is removed without a
replacement assert in the same file; reject when the diff is empty; reject edits
to `.git`, CI config or lock files.

## `src/fix/fixer.ts`
`runFixer({worktreeDir, pythonPath, nodeId, diagnosis, feedback?, sessionId?, tirionBin, provider?, model?, timeoutSec, logDir, runCommandFn?})`
-> `{status: 'completed'|'failed'|'rate-limited', sessionId, error?, resultPath}`.
Write the prompt to `<logDir>/fix-<slug>-<attempt>.prompt.md`: the failing test id,
the failure message, the diagnosis (cause class, polluter test if known, the exact
reproduction command), and the rules (fix the root cause in the test or product
code; no retries, sleeps, skips or xfail; keep the diff small; run the reproduction
command before finishing). Run
`tirion --prompt @<promptFile> --mode build --access workspace --format result-json --timeout N`
(plus `--build-provider-profile/--build-base-model` when given, `--resume` when
sessionId is given) with `cwd = worktreeDir`; keep stdout as the result JSON.
Exit code 75 or an error mentioning 429 / quota / rate limit -> 'rate-limited'.

## `src/verify/verify.ts`
`verifyFix({worktreeDir, pythonPath, nodeId, diagnosis, runs=300, workDir, runPytestFn?})`
-> `{ok, runs, failures, fullSuiteOk, upperBound95, reasons[]}`:
1. `checkDiff` must pass.
2. Rerun under the perturbation that exposed the flake (same seed set / order / load
   from the diagnosis; for order-dependent flakes use the reproducing order and then
   shuffled seeds) `runs` times; any failure -> not ok. Stop at the first failure.
3. Run the full suite once in default order and once shuffled; no test that passed
   on the base commit may fail.
`upperBound95 = 3/runs` when failures is 0.
`src/verify/sonar.ts`: `fetchQualityGate({projectKey, token, baseUrl, fetchFn?})` ->
`{status, conditions}` from `/api/qualitygates/project_status`. Never log the token.

## Wire into `src/workflow/night.ts`
Add one tool step `fix` after `triage` and before `report`. For each selected flake
(at most `maxFixes`, at most 2 attempts each): diagnose (`src/diagnose`), create the
worktree, run Fixer, run Verifier; on failure resume the Tirion session with the
verifier's reasons as feedback. Use `store.transitionFlake` for status changes
(confirmed -> diagnosing -> diagnosed -> fixing -> verifying -> accepted | needs-human).
The step must be restart-safe: skip flakes already `accepted` or `needs-human`,
reuse existing worktrees and saved session ids (keep them in the store's checkpoint
table under key `fix:<nightId>:<nodeId>`). Rate-limited -> wait up to the night's
deadline and retry, else mark `needs-human` with the reason. When accepted, commit
in the worktree branch with a clear message. The morning report lists, per flake:
cause, attempts, verification runs/failures, diff stat, branch.

## Tests
Unit tests for guard (each rejection), fixer (fake runCommandFn: command line,
rate-limit detection, resume), verify (fake runPytestFn: stops at first failure,
bound maths), and a night test with fake fixer/verifier covering accept, retry then
accept, and needs-human, plus restart skipping finished flakes. Run
`node --test "test/**/*.test.ts"` and fix until green. Reply with pass/fail counts.

## Facts about the existing code (read before writing)
- `diagnoseFlake({target, nodeId, failingRoundLog, workDir})` in `src/diagnose/diagnose.ts`:
  `failingRoundLog` is the CONTENTS of a report log, not a path. The Scout writes
  `<workDir>/round-<N>.jsonl`; pick the first one (lowest N) in which `nodeId` failed
  (parse with `parseReportLog`). On knack all six flakes diagnose as
  `order-dependent` with one polluter each, so the reproduction is: run
  `[...polluters, nodeId]` with `-p no:randomly -o addopts=`.
- The target venv has the package installed in editable mode pointing at the ORIGINAL
  repo. Every pytest run inside a fix worktree must set env `PYTHONPATH=<worktreeDir>`
  so the worktree's code is the code under test.
- Tirion settings come from config: add optional `fixer: { tirionBin?: string,
  provider?: string, model?: string, timeoutSec?: number, maxAttempts?: number }` to
  `flakewarden.config.json` / `src/config.ts`, and set it in the JSON to
  `{"provider": "mantle", "model": "zai.glm-5", "timeoutSec": 900, "maxAttempts": 2}`.
  `tirionBin` defaults to `tirion` on PATH, else `~/.local/bin/tirion`.
- `src/cli.ts` must load `.env` at start with `process.loadEnvFile()` inside a
  try/catch, so Tirion sees the provider key. Never print env values.
- `--max-rounds` already limits the Scout; change its default in `src/cli.ts` to 30
  so the night reaches the fix step quickly.
