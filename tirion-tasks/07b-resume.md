# Resume task 07: your last session was cut off by a network drop

1. Finish `tirion-tasks/07-reviewer-soak.md` completely. Partial work is in
   `src/agents/reviewer.ts`, `src/verify/soak.ts`, `src/verify/sonar.ts`,
   `src/workflow/night.ts`.
2. Tests currently hang: "a night runs every step and writes the morning report",
   "fix accept flow" and "fix retry then accept flow" each hit a 60 s timeout.
   No test may wait on a real deadline: make the soak runner and clock injectable
   and inject fakes. Always run tests as
   `timeout 250 node --test --test-timeout=60000 "test/**/*.test.ts"`.
3. Seen in trial nights: infrastructure failures are not fix attempts. If Tirion
   fails without doing any work (result JSON `tools.calls` is 0, for example
   `provider request failed`: 401, network or stream error), do not count the
   attempt and do not mark the flake `needs-human`. Retry up to 3 times with an
   injectable wait, then leave the flake resumable and record
   `not attempted: <reason>` in `evidence_json` and the morning report.
4. Log the reason of every failed attempt (`fixResult.error`) and every
   verification, SonarQube or reviewer rejection with `log.log("fix", ...)`.
5. Keep the recent changes in `src/fix/fixer.ts` and `src/fix/workspace.ts`
   (per-night branch names, stderr file, reproduction command in the worktree).
