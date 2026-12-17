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
