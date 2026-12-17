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
