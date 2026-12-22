# Architecture

## Flow

`src/cli.ts` starts one night: an Omega workflow (`src/workflow/night.ts`) with
tool steps for scout, triage, fix, soak and report. Omega emits a checkpoint
after every step and `src/workflow/durable.ts` saves it in SQLite, because Omega
does not persist checkpoints itself.

| Part | Kind | Code |
|---|---|---|
| Scout | deterministic | `src/scout/` |
| Diagnostician | deterministic (rerun and bisection) | `src/diagnose/` |
| Investigator | Omega agent with tools, advice only | `src/agents/investigator.ts` |
| Memory across nights | Omega `FileMemoryStore` | `src/agents/memory.ts` |
| Fixer | Tirion, headless | `src/fix/` |
| Verifier | deterministic gate | `src/verify/verify.ts`, `pytest.ts` |
| SonarQube check | scanner and Web API | `src/verify/sonar.ts` |
| Review agent | Omega agent with tools, veto only | `src/agents/reviewer.ts` |
| Soak | deterministic | `src/verify/soak.ts` |
| Handoff | morning report and pull request text | `src/workflow/night.ts`, `src/report/` |
| State and log | SQLite, one fsync'd line per event | `src/state/`, `src/log/` |

The Diagnostician was planned as a model agent. Bisection gives an exact answer
for free, so no model is involved there. Bisection says *which* test pollutes; the
Investigator says *why*.

## The Investigator
It runs in the fix worktree before the first Tirion attempt, only for tests that
no earlier change already cured. Its tools: read a file, search the Python code,
run a chosen list of tests in a chosen order, recall past fixes, submit findings.

- It must run at least one experiment before it may submit. If it stops without
  submitting, it gets one more try and the log says why.
- Limits: 8 test runs, 40 tool calls, 8 minutes.
- Paths outside the repository (also through symlinks) and `.env` files are refused.
- Evidence entries that do not point at a real file and line are dropped.
- Its result is checkpointed, shown to Tirion as a hypothesis to check, and
  printed in the morning report. It cannot accept or reject anything.

## Flake detection
- A test is flaky only if it both passed and failed on the same commit.
- Rounds vary the shuffle seed and, in some rounds, add CPU load.
- Cause classes: order-dependent (bisect the tests run before the victim down to
  the polluter), load-dependent, or nondeterministic on its own.

## When a fix is accepted
All of these, in this order, per attempt (two attempts at most):

1. **Diff guard:** no retries, reruns, sleeps, skips or xfail markers added.
2. **300 reruns:** half in the order that reproduced the failure, half as the full
   suite shuffled, every third of those under CPU load. One failure rejects. With
   no failure the 95% upper bound on the failure rate is 3/300 = 1%.
3. **Full suite:** every test that passes before the fix still passes after it.
4. **SonarQube Cloud:** the analysis of the fix finishes and its gate passes.
5. **Review agent:** reads the diff, rerun numbers and SonarQube report; it can
   only reject.

**One fix, several tests.** Accepted fixes accumulate on the night branch. Before
calling Tirion for the next flaky test, the night verifies that test on the branch
(300 reruns and the full suite). If it already passes, it is recorded as fixed by
the earlier change and no model is called.

A rejection returns its reasons to Tirion for the second attempt. After that the
flake is reported as needing a human. An error, timeout or missing result at any
gate rejects.

If the original checkout differs after a Tirion call (checked-out branch, any
non-flakewarden branch, or the working tree), the flake is marked for a human and
nothing more is fixed that night.

Accepted fixes are committed to the local branch `flakewarden/night-<id>` and
saved as patches. Nothing is pushed or merged.

## Isolation
Each night has its own temporary directory, so two nights on one machine cannot
delete each other's files (`src/night-tmp.ts`). Anything else a test suite shares,
such as files under the home directory, is still shared.

## Durability
- Finished workflow steps are skipped on restart.
- Inside the fix step, each flake's state and attempt are saved, so finished
  flakes are not redone.
- Work that was in flight at the kill is repeated (at-least-once).
- Restart with the same `--night-id`.
