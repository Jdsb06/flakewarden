# Decisions

## 2026-12-17 — Project: Flakewarden (flaky-test hunter)
Chosen over a SonarQube backlog burner, a dependency-upgrade crew, a perf
regression sentinel and repro-first issue triage. Reasons: the 6-hour run is
genuinely needed (confirming flakes takes many reruns), every fix carries a
measurable claim, and the scope fits six days.

## 2026-12-17 — Public repo, MIT license
Required by the hackathon rules; SonarQube Cloud is free for public projects.

## 2026-12-17 — Models
Tirion uses the user's GitHub Copilot sign-in. Omega agents use a Google
Gemini API key (free API tier; no billing without the user's approval).

## 2026-12-17 — Tirion writes the product code
Rules require Tirion as the main tool. Claude Code designs, writes specs,
reviews diffs and runs checks.

## 2026-12-17 — Tirion model: Copilot `gpt-4.1`; Omega model: `google:gemini-3.5-flash`
Benchmark (scratch repo, one order-dependent flaky test, same prompt, via
`tirion --prompt --format result-json`):

| Model | Result | Wall time | Tool calls | Tokens in/out |
|---|---|---|---|---|
| Copilot gpt-4.1 | fixed (autouse fixture clears cache); both orders pass | 28 s | 7 | 83,789 / 591 |
| Gemini 3.5 Flash | fixed (same approach); both orders pass | 5 m 11 s | 6 | 61,964 / 1,903 |
| Gemini 4 Neon | refused: free tier quota limit 0 | — | 0 | — |

The free educational Copilot plan refused gpt-5.3-codex, gpt-6-luna,
claude-haiku-4.5, kimi-k3 and mai-code-2-flash. gpt-4.1 is fast and inside the
plan allowance, so Tirion builds with it; Omega agents use Gemini 3.5 Flash so
the two tools draw on separate quotas. Revisit if a stronger model becomes
available.

## 2026-12-17 — SonarQube integration without Vortex (for now)
Tirion reports "Vortex is not enabled for organization jdsb06". Sonar docs say
Vortex needs a Team/Enterprise add-on. Asked the hackathon Discord how
participants get it. Meanwhile the Verifier reads the quality gate and issues
through the SonarQube Cloud Web API (works on the free plan).

## 2026-12-17 — Zero budget: free model quotas only
No paid credit is available. Measured limits on day 1: one Tirion task
(~750k input tokens on Copilot gpt-4.1) triggered a ~4.5 h Copilot rate limit;
two Gemini 3.5 Flash tasks (~300k tokens each) exhausted the Gemini free daily
quota. Consequences for the design:
- Scout, cause isolation (order bisection, isolation/load reruns) and the
  verification gate are deterministic code: no model calls.
- Model calls per flake: one Tirion fix attempt (max 2) and one short Omega
  review. A per-night cap on fix attempts keeps the 6-hour run inside quotas.
- The Fixer falls back across free providers (Copilot, Gemini, others the user
  adds) when Tirion reports a quota/rate-limit failure, and parks the flake
  as needs-human when all are exhausted, instead of stalling the night.

## 2026-12-22 — Models move to Amazon Bedrock (GLM-5)
Free quotas could not carry the project. The user added AWS credit. GLM-5
through the Bedrock OpenAI-compatible endpoint serves Tirion and the review
agent. This replaces the "zero budget" decision above.

## 2026-12-22 — No model for diagnosis
Order bisection is exact, costs nothing and finishes in seconds, so the
Diagnostician is code. Omega runs the workflow and the review agent.

## 2026-12-22 — A separate SonarQube project for fixes
Fixes to the target repository are analysed in `Jdsb06_flakewarden-knack`, with a
baseline of the unfixed code, so the gate judges only the change. The night
refuses to upload target code into flakewarden's own project. Coverage is
excluded there because no coverage data is uploaded.

## 2026-12-22 — Fixes are never pushed or merged
The target is someone else's repository. Accepted fixes stay on a local branch
and as patch files for a person to review.

## 2026-12-23 — An Investigator agent that only advises
Bisection names the polluting test but not the leaked state. An Omega agent now
investigates that with experiments and remembers the answer for later nights. It
cannot accept or reject a fix, so a wrong or missing answer costs at most some
model calls. The gates stay deterministic.

## 2026-12-23 — Night ids are dated 12 hours back
A nightly timer must resume the same night after a restart past midnight.
