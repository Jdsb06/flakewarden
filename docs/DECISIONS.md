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
