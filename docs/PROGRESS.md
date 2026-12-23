# Progress

## 2026-12-17 (day 1)
Done
- Hackathon rules and sponsor docs researched; Flakewarden approved.
- Public repo `Jdsb06/flakewarden` created (MIT). Written by Claude Code:
  scaffold and docs only.
- Omega CLI 1.4.2 installed; `omega chat --backend echo` smoke test passed.

- Tirion 0.5.0.983 installed by the user; GitHub Copilot sign-in OK.
- Spike: `tirion --prompt --mode ask --format result-json` works headless.
  On the free educational Copilot plan only `gpt-4.1` was accepted;
  gpt-5.3-codex, gpt-6-luna, claude-haiku-4.5, kimi-k3, mai-code-2-flash were
  refused (model_not_supported). Model chosen per run via
  `TIRION_BUILD_BASE_MODEL`.

- User created SonarQube Cloud org `jdsb06`, project, token, Gemini key; `.env` verified (values not printed).
- Model benchmark done (see DECISIONS); Tirion default build model set to
  Copilot gpt-4.1 in the user's Tirion settings (backup kept).

- Tirion task 01 (foundation, report-log parser, statistics) committed;
  8/8 tests pass. Task 02 (state store) started on Gemini, stopped by the
  Gemini free daily quota before writing code.

Blocked
- Free model quotas exhausted for today (Copilot ~16:45 IST, Gemini daily reset).
- Vortex not enabled for the free org; user asking organisers.

Next
- Spikes: Omega agent on Gemini; Tirion headless JSON + Vortex; SonarQube
  Web API gate read; Omega SubagentSupervisor driving Tirion.
- Target repo: shortlist real Python projects and pick by a short discovery
  run (which ones actually flake), not by guess.

## 2026-12-18 (night, day 2)
Done
- Tirion task 02 (state store, night log, config) on Copilot gpt-4.1; review
  fixes 02b on Gemini. Small fixes by Claude Code: type-only test imports,
  local-offset log timestamps, single fsync'd write per log line. 18/18 tests.
- `.gitignore` runtime-state rules anchored to the repo root (they had been
  hiding `src/state/`).
- Tirion memory auto-save turned off to save model requests.
- Target discovery (no model calls), suites run in random order with
  pytest-randomly on this machine:

  | Repo | Runs | Result |
  |---|---|---|
  | watchdog | 8 | 2 tests fail every run (environment), 0 flaky |
  | filelock | 4 (of 8, stopped) | 0 failures, ~9 min per run |
  | schedule | 12 | 0 failures |
  | aioice | 12 | 0 failures |

  Shuffling alone exposed no flakes. Next candidates come from the IDoFT
  research dataset (documented order-dependent flaky tests not marked fixed):
  pdir2, knack, pook, flask-smorest (waiting for the user's OK to run them).

Blocked / limits
- Free quotas: Gemini 3.5 Flash free tier = 20 requests/day; Copilot gpt-4.1
  rate-limits after roughly 100-750k tokens for 1-4.5 h.

Next
- Tirion task 03 (Scout) queued for when Copilot's limit lifts; task 04
  (durable Omega night workflow + real kill -9 test) spec ready.

## 2026-12-22 (evening): durable night workflow (task 04)

Who wrote what:
- **Tirion (GPT-4.1, Gemini 3.5 Flash):** first draft of `src/workflow/durable.ts`,
  `src/workflow/night.ts`, `src/cli.ts` and the `targets` config; a second GPT-4.1
  pass rewrote most of `night.ts` from a review (`tirion-tasks/04b-review.md`).
- **Claude Code (review fixes):** imports, log lines, `cli.ts` (the draft stubbed
  the Scout and did not load under ESM), absolute `workDir`, and the workflow tests
  `test/durable.test.ts`, `test/night.test.ts`, `test/helpers/crash-child.ts` (the
  draft's kill test was a stub).

Real results:
- `node --test "test/**/*.test.ts"`: 31 tests, 30 pass, 0 fail, 1 skipped (real
  pytest integration test, needs `FLAKEWARDEN_TEST_PYTHON`).
- The pull-the-plug test sends a real SIGKILL to a child process; the finished step
  is not redone and the in-flight step runs again (at-least-once).
- `runs/knack-check.log`: a short real night on microsoft/knack at `52f769a` found
  all 6 known flaky tests in 9 Scout rounds.

Free quotas (Copilot, Gemini) ran out repeatedly, which is why review fixes were
done by hand.

To run the knack target: clone microsoft/knack into `work/knack`, create
`work/knack/.venv`, then `pip install -e . pytest pytest-randomly pytest-reportlog`.

## 2026-12-22 (night) to 23: the full pipeline

Who wrote what:
- **Tirion (GLM-5 on Bedrock):** the Diagnostician (task 05), Fixer and Verifier
  (06, 06c), review agent, SonarQube step, soak and night branch (07, 07b, 07c),
  SonarQube cleanup (08), Investigator and memory (09, 09b), pull request text and
  nightly timer (10, 10b). Also every flaky-test fix made at night. Specs are in
  `tirion-tasks/`, session outputs in `build-logs/`; runs 07 and 07b stopped early
  (connection drop, output limit) and were resumed.
- **Claude Code:** the specs and reviews, and fixes for what review and trials
  found:
  - the target's analysis pointed at our own SonarQube project; a missing token
    or unfinished analysis could pass; the review agent got the wrong input type;
  - the "already cured?" check, the soak deadline and report;
  - an interrupted check counted as a used attempt (found by the kill test);
  - a guard against the agent writing to the user's checkout;
  - a symlink to `.env` was readable by the Investigator; cured tests were still
    investigated;
  - the diff guard refused a changed test signature (found on pdir2);
  - `deploy/night.sh`, docs.

Real runs are listed in `docs/TESTING.md`.

## 2026-12-23: unattended runs

- `runs/night-20261223` (01:15 to 07:45 IST) and `runs/night-20261223-final`
  (03:21 to 09:51 IST). Claude Code launched them and read their logs.
- Claude Code started a second knack run while the first was soaking; they shared
  `/tmp/knack_temp` and both saw false failures. It stopped the second and added a
  temporary directory per night (`src/night-tmp.ts`, by Claude Code).
- Claude Code also added the Investigator's second try and `scripts/demo.sh`.
- Tirion (GLM-5) added the Duration line to the morning report, with tests, after
  checking SonarQube through its MCP server.
  Claude Code fixed the two minor SonarQube findings in it.
