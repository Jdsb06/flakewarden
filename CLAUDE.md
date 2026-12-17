# Flakewarden — instructions for Claude

Night Shift hackathon entry (WeMakeDevs, sponsors Sonar + Future AGI).
Deadline: Wed 2026-12-23 23:59 IST. Rules: https://wemakedevs.org/hackathons/nightshift/rules

## Non-negotiable competition rules
- **Tirion is the main coding tool.** Product code is written by Tirion
  (`tirion --prompt ...` headless, or the user's interactive sessions).
  Claude Code acts as architect, spec writer, reviewer and test runner.
  Small fixes by Claude are fine; whole modules are not. Log which tool wrote
  what in `docs/PROGRESS.md`.
- **Agents run on Omega** (`@future-agi/omega-*` packages only; never install
  anything from the `@omega/*` npm scope).
- Repo is public: never commit secrets. Keys live only in `.env` (gitignored).
  Never print `.env` values to logs, commits or chat.
- Main must pass the event's SonarQube Cloud quality gate; never weaken it.
- Run logs in `runs/` must be real. Never edit, fake or stage a log or demo.

## Ask the user before
Spending money or paid credits, enabling billing, changing external account
settings (SonarQube, GitHub), destructive git operations, posting publicly.

## Engineering rules
- Smallest working system over a big unfinished one. Every feature needs
  evidence (a test or a real run) before docs call it done.
- No fake tests, no fabricated metrics, no TODO-only code presented as done.
- Keep `README.md` and `docs/*.md` consistent with the code.
- Commits: small and meaningful; end with the Co-Authored-By trailer.

## Layout (planned; update as it becomes real)
- `src/` Omega app (TypeScript, Node >= 22.18)
- `runs/` timestamped night-shift logs and morning reports (committed)
- `state/`, `.omega/`, `.worktrees/` runtime state (gitignored)
- `docs/` ARCHITECTURE, ROADMAP, DECISIONS, TESTING, INTEGRATIONS, PROGRESS
