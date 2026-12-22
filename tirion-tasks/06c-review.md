# Review of task 06: these are real defects. Fix every one, then run all tests.

The unit tests pass with fakes, but a real night would never accept a fix.

## src/verify/verify.ts
1. There is no default `runPytestFn`; it throws, so every real verification fails.
   Implement a default in its own module `src/verify/pytest.ts`: run
   `<python> -m pytest -q -p no:cacheprovider -o addopts= --report-log=<tmp> <extra args> <nodeIds>`
   with `runCommand` (stdoutPath to a temp log, cwd = the worktree, env
   `PYTHONPATH=<worktreeDir>`), CPU load via `startCpuLoad` when asked, parse with
   `parseReportLog`, return failed and passed node id sets, exitCode, timedOut.
   A timed-out run or a run with no report is an error, never a pass.
2. `verifyFix` takes `repoDir` (the original, unfixed checkout), `baseCommit`
   (from `createFixWorktree`), `knownFlaky: string[]` and `loadWorkers`, and does:
   a. guard: `collectDiff(worktreeDir, baseCommit)` + `checkDiff`. Delete the
      `baseCommit` regex on reproCommand.
   b. `runs` (default 300) executions split in two halves. First half: the
      reproducing order `-p no:randomly [...polluters, nodeId]` (just `[nodeId]`
      if no polluters). Second half: the FULL suite shuffled,
      `-p randomly --randomly-seed=<i>` with no node ids, looking at `nodeId`
      only; every 3rd of these under CPU load. Stop at the first failure.
      The victim not appearing in passed or failed counts as a failure.
   c. full suite: run the unfixed `repoDir` once with `-p no:randomly` to get the
      baseline passed set; run the worktree once with `-p no:randomly` and once
      with `-p randomly --randomly-seed=1`. Any test in the baseline passed set
      that fails or is missing in the worktree default run is a regression. In the
      shuffled run ignore tests listed in `knownFlaky` (other unfixed flakes).
   `fullSuiteOk` must reflect this. `runs` in the result is the number actually executed.
3. Tests for each of these with a fake runner.

## src/workflow/night.ts, fix step
1. Pass `repoDir`, `baseCommit`, `knownFlaky` (all flaky candidate node ids) and
   `loadWorkers` to `verifyFix`.
2. Status transitions: before attempt 2 the flake is in `verifying` or `fixing`,
   never `diagnosed`. Follow the allowed transitions in `src/state/store.ts`
   (`verifying -> fixing` is allowed). No attempt may throw an illegal transition.
3. Restart safety: a flake found in `diagnosing`, `diagnosed`, `fixing` or
   `verifying` after a kill must be resumed, not crash. Save
   `{attempt, sessionId, feedback}` to the checkpoint BEFORE and AFTER each
   attempt, and read the diagnosis back from the flake's `evidence_json`.
4. Set `resume` feedback and `lastSessionId` also when Tirion itself failed.
5. A rate-limited Tirion run: wait 120 seconds and retry up to 3 times before
   `needs-human` (the wait function is injectable for tests).
6. Failing round log: parse each `round-N.jsonl` with `parseReportLog` in
   ascending N and pick the first where this node id has outcome failed or error
   (the string search for "failed" matches any test's failure).
7. Store `attempts`, verification `runs`, `failures`, `fullSuiteOk`, diff stat
   (files and +/- lines) and branch name in the flake's `evidence_json`, and show
   them in the morning report.
8. Accepted fixes must also be saved as patch files
   `<runsDir>/<nightId>-patches/<slug>.patch` (`git format-patch -1 --stdout`).

## Also
Add a night test that runs the fix step against a real tiny git repo with a real
order-dependent pytest suite when `FLAKEWARDEN_TEST_PYTHON` is set, with a fake
fixer that applies the real fix to the worktree, using the REAL verifier with
`runs: 10`. Run `node --test "test/**/*.test.ts"` and also
`FLAKEWARDEN_TEST_PYTHON=$PWD/work/knack/.venv/bin/python node --test "test/**/*.test.ts"`.
