# Review of task 07: fix these, then run all tests

Always run tests as `timeout 250 node --test --test-timeout=60000 "test/**/*.test.ts"`.

## One night branch that accumulates accepted fixes
Seen in the trials: several flaky tests often share one root cause.
1. At the start of the fix step create branch `flakewarden/night-<nightId>` from
   HEAD in its own worktree `<workDir>/worktrees/night` (reuse both on restart).
2. `createFixWorktree` gets an optional `startPoint` (default HEAD); the fix step
   passes the night branch tip, and `baseCommit` is that tip.
3. When a fix is accepted, cherry-pick its commit onto the night branch
   (`git -c user.name=flakewarden -c user.email=flakewarden@localhost`). It was
   branched from the tip, so a conflict is a real error: log it, do not hide it.
4. Before calling Tirion for a flake, if the night branch already holds at least
   one accepted fix, run the full verification (300 runs + full suite, no diff
   guard because the diff is empty) in a worktree at the tip. If it passes, mark
   the flake `accepted` with `coveredBy: <nodeId of the earlier fix>` and no
   Tirion call; the report says "already fixed by the change for <test>". If it
   fails, fix it normally on top of the tip. Follow the state transitions in
   `src/state/store.ts`.

## src/verify/soak.ts
5. Remove the cherry-pick code; the soak runs the night branch worktree. (Today
   `git diff --cached --quiet` exits 1 when changes exist, so every fix is
   reported as a conflict and dropped.)
6. A 6 hour soak is tens of thousands of runs. Delete each run's report and log
   files right after parsing, except for the first failure of each node id.
7. Do not keep a list of every failure. Keep per node id
   `{count, firstSeed, firstRun}` and log only the first failure of each node id.
   Report three groups: tests fixed tonight (any failure here is prominent),
   known flaky tests not fixed, and new failures never seen by the Scout.
   `failures` for the `3/n` bound = runs in which a fixed test failed.
8. Save the checkpoint at most every 20 runs or 30 seconds, and store a soak
   event only for the periodic summaries and first failures, not for every run.
9. The test run must import the code under test from the night worktree
   (`PYTHONPATH` = that directory).
10. If 20 runs in a row error or time out, stop the soak and say so in the report.

Add tests for 3, 4, 6 and 7.
