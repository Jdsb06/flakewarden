# Submission pack (deadline Wed 2026-12-23 23:59 IST)

## Checklist
- [ ] Repository public, MIT licence, README, no secrets
- [ ] SonarQube Cloud gate passing on `main`
- [ ] Log and morning report of an unattended run of 6 hours or more in `runs/`
- [ ] Pull-the-plug record in `runs/`
- [ ] Demo video, 3 minutes or less (`docs/DEMO.md`)
- [ ] Feedback form (notes below)
- [ ] Optional: post on X and LinkedIn tagging Sonar, Future AGI and WeMakeDevs
- [ ] Optional: star https://github.com/future-agi/omega

## Project description (paste into the form, edit freely)

**Flakewarden: a night crew for flaky tests.**
Flaky tests pass and fail on the same code, and they waste a team's mornings.
Flakewarden runs overnight. It reruns your suite in shuffled order to find them,
bisects each one down to the test that pollutes it, has an Omega agent run
experiments to explain why, and has Tirion write the fix in a private git
worktree. A fix is kept only if it passes plain-code checks (no retries, skips or
sleeps; 300 reruns; the full suite), a SonarQube Cloud quality gate and a review
agent that can only say no. In the morning there is a local branch, patches, a
report that says why each test was flaky, and a pull request text. Kill it at any
point and it resumes where it was.

**Sponsor tools.** Tirion wrote the product code from specs and writes every
night-time fix. Omega runs the durable workflow, the Investigator and Review
agents and the memory the Investigator keeps across nights. SonarQube Cloud gates
both our own `main` branch and each fix. Claude Code was used for specs, review,
testing and small fixes.

## Feedback form notes (all seen while building)

**Tirion**
- Headless runs deny calls to a configured MCP server unless `--allow-network` is
  given without a host list. Per-server consent would help.
- The `openai_compatible` provider calls `/v1/responses`; several OpenAI-style
  hosts only offer chat completions. The `vllm` provider worked.
- A long resumed session failed with "model response stopped after max_tokens
  before completing", and a dropped connection ended a run with exit 75.
- Vortex was not available to a free SonarQube organisation, and we could not
  find how hackathon participants get it.

**SonarQube**
- The MCP server's local snippet analysis reported 0 issues for code with obvious
  smells, so we relied on SonarQube Cloud analysis.

**Omega**
- `omega chat` with Gemini failed because it sends `prompt_cache_key`.
- `runAgent` given an object as input fails with "input is not iterable"; a
  message naming the expected type would help.
- `createBedrockProvider` was refused on a free-plan AWS account; the
  chat-completions compatible provider worked against Bedrock.
- The workflow runner emits checkpoints but leaves persisting them to the app; a
  built-in file or SQLite store would help.
- `signal` and `maxToolCalls` on a run made bounding the agents easy.
