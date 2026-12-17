# Architecture

Status: **design, not yet implemented.** Sections move to "implemented" only
with a test or a real run behind them.

## Goal
Overnight, on a real repository: find flaky tests, diagnose the cause, have
Tirion fix them, and accept a fix only with statistical evidence plus a passing
SonarQube quality gate.

## Agents

| Agent | Kind | Input | Output |
|---|---|---|---|
| Scout | deterministic tool steps | repo @ commit, test command | per-test pass/fail history (SQLite); flaky candidates |
| Diagnostician | Omega agent + tools | one flaky test + history | diagnosis JSON: cause class, evidence, repro command |
| Fixer | Tirion headless, supervised by Omega `SubagentSupervisor` | diagnosis + repro, git worktree | diff on a branch; Tirion result JSON; Vortex findings |
| Verifier | deterministic gate + Omega reviewer agent | branch + repro | accept/reject with evidence; SonarQube gate status |

The Reporter is a final workflow step, not an agent: it renders the morning
report from the run store.

## Flake detection
- A test is **flaky** only if it both passed and failed on the same commit.
- Perturbations: shuffled order (seeded), isolated run, CPU pressure.
- Cause classes: order-dependent (find the minimal polluting prefix by delta
  debugging over test order), timing/load-dependent, nondeterministic in
  isolation.

## Verification gate (a fix is accepted only if all hold)
1. The formerly flaky test passes N consecutive reruns under the perturbation
   that exposed it (N = 300 gives a 95% upper bound below 1% failure rate,
   by the rule of three).
2. The full suite passes.
3. Diff policy: no added retries, skips, xfail, sleeps or loosened timeouts
   (static check + reviewer agent).
4. SonarQube quality gate on the fix branch passes (Web API).

Only then is the fix merged into the `night-shift` integration branch and a PR
opened. Otherwise the verifier's evidence goes back to Tirion (max 2 attempts),
then the flake is reported for a human.

## Durability
An Omega workflow checkpoints after every step; checkpoints are written
atomically to disk by our code (Omega does not persist them itself). External
effects (branches, PRs) carry idempotency keys so a resumed step does not
duplicate them. This is what the pull-the-plug test exercises.

## Open questions (day-1 spikes)
- Do Vortex findings appear in `tirion --format result-json` output?
- Does GitHub Copilot sign-in work for headless `tirion --prompt`?
- Does Omega's `SubagentSupervisor` drive Tirion as it drives Codex?
