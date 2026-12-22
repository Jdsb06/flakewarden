# Task 10: make the morning handoff usable by a real team

Read `CLAUDE.md`, `src/workflow/night.ts` (the report step), `src/state/store.ts`
and `src/cli.ts` first. Same safety rules as `tirion-tasks/09-investigator.md`:
do not touch `runs/`, `state/`, `work/` or `.env`, do not run `src/cli.ts night`,
run no git command that changes anything.

1. **Pull request text.** When the night accepted at least one fix, the report
   step also writes `runs/<nightId>/pull-request.md`: a title, one paragraph, a
   table (test, failures before, result of the reruns, fixed by which change),
   the root causes if the night has investigations, and the exact command to
   apply the patches in order (`git am <patch> <patch>...`, paths relative to the
   flakewarden checkout). Put only numbers that the store really holds. Fixes that
   need a human are listed separately as not included. Link it from the morning
   report. Flakewarden never opens a pull request itself.
2. **Run it every night.** Add `deploy/flakewarden-night.service` and
   `deploy/flakewarden-night.timer` (systemd user units: 23:00 daily, one night id
   per date, `systemd-inhibit` so the machine does not sleep, secrets through
   `EnvironmentFile=` pointing at `.env`), and a README section with the exact
   commands to install and remove them. The night id must make a restart after a
   reboot on the same night resume, not start over, including after midnight.
3. **Two nights must not crash each other.** `openStore` should set
   `PRAGMA busy_timeout=10000`.

Tests for 1 and 3. Check the unit files with `systemd-analyze verify` if it is
available. Done when all tests pass; change only `src/`, `test/`, `deploy/` and
`README.md`.
