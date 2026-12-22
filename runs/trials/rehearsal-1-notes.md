# Notes on rehearsal-1 (written by Claude Code, after the run)

The log, report and kill record next to this file are the real output.

**What the run showed**
- Every gate ran on the first fix: 300 reruns, full suite, SonarQube Cloud
  (gate OK, no issues) and the review agent (approve).
- The one change also cured the other five flaky tests, without more Tirion calls.
- `kill -9` of the night and its children at 00:38 IST (see
  `rehearsal-1-pull-the-plug.txt`); after restarting, the two finished tests were
  skipped.
- The restart also showed a bug (an interrupted check was counted as a used
  attempt). The run was stopped, the code fixed, and the same night resumed.
- Soak: 758 full-suite runs, no failures.

**Caveat: the starting commit was not upstream**
The report lists target commit `8a3f00f`. Upstream knack was at `52f769a`.
`8a3f00f` was committed by Tirion during trial-4, directly into the original
checkout: the reproduction command we gave it began with `cd` into that checkout
(see line 80 of the trial-4 Tirion log). It touched one of the two places that
leak state. The six tests still flaked at that commit, but the numbers above are
relative to it.

**Fixed since**
- The reproduction command points at the fix worktree.
- The night compares the original checkout before and after every Tirion call and
  stops fixing if anything changed.
- The official run starts from upstream `52f769a`.
