# Submission checklist (deadline Wed 2026-12-23 23:59 IST)

- [ ] Repository public, MIT licence, README, no secrets
- [ ] SonarQube Cloud gate passing on `main`
- [ ] Log of an unattended run of 6 hours or more committed in `runs/`
- [ ] Morning report committed
- [ ] Pull-the-plug record committed
- [ ] Demo video (3 minutes or less), see `docs/DEMO.md`
- [ ] Feedback form (notes below)
- [ ] Optional: post on X and LinkedIn tagging Sonar, Future AGI and WeMakeDevs
- [ ] Optional: star https://github.com/future-agi/omega

## Feedback form notes (all seen while building)

**Tirion**
- Headless runs deny calls to an already configured MCP server unless
  `--allow-network` is given without a host list. Per-server consent would help.
- The `openai_compatible` provider calls `/v1/responses`; several OpenAI-style
  hosts only offer chat completions. The `vllm` provider worked.
- A long resumed session failed with "model response stopped after max_tokens
  before completing".
- Vortex was not available to a free SonarQube organisation, and we could not
  find how hackathon participants get it.

**SonarQube**
- The MCP server's local snippet analysis reported 0 issues for code with
  obvious smells, so we relied on SonarQube Cloud analysis.

**Omega**
- `omega chat` with Gemini failed because it sends `prompt_cache_key`.
- `runAgent` given an object as input fails with "input is not iterable"; a
  message naming the expected type would help.
- The workflow runner emits checkpoints but leaves persisting them to the app;
  a built-in file or SQLite store would help.
