# Notes on the pdir2 trials (written by Claude Code, after the runs)

The logs, reports, patches and Tirion session outputs in `pdir2-1/` and
`pdir2-2/` are the real output. Both ran on 2026-12-23 from a separate copy of
this repository, while the official knack night was running, so that the two
could not share a database. That is why paths in them point under `/tmp`.

- **pdir2-1:** 6 flaky tests found. One fixed. Three were refused with "Removed
  test function without replacement". That was our bug: the fixes only added a
  fixture to a test's signature. The guard now compares test names.
- **pdir2-2:** same commit, fixed guard. All 6 flaky tests fixed, each on the
  first attempt. The Investigator's log lines show how many past lessons it
  recalled.

Limits of these two runs:
- No SonarQube step: pdir2 has no SonarQube Cloud project of its own.
- No soak in pdir2-2 (and a very short one in pdir2-1): they were short trials
  and the fixes used up the time.
- `pdir2-2/pull-request.md` was written by an earlier version of the code; its
  `git am` command with relative paths does not work. Use the night branch
  (`git merge`) as the current version says.
- Confidence "low" on some root causes is the agent's own estimate.
