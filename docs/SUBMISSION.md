# Submission pack (deadline Wed 2026-12-23 23:59 IST)

## Checklist
- [x] Repository public, MIT licence, README, no secrets
- [x] SonarQube Cloud gate passing on `main`
- [x] Log and morning report of an unattended run of 6 hours or more:
      `runs/night-20261223-final.log` and its morning report
- [x] Pull-the-plug record: `runs/trials/pdir2-plug/pdir2-plug-pull-the-plug.txt`
- [ ] Demo video, 3 minutes or less (`docs/DEMO.md`)
- [ ] Feedback form (notes below)
- [ ] Submit on the WeMakeDevs project page before 23:59 IST on 23 December
- [ ] Optional, for the social prize: posts on X and LinkedIn tagging Sonar,
      Future AGI and WeMakeDevs, with their links added to the submission
- [ ] Optional: star https://github.com/future-agi/omega

## Links to paste
- Repository: https://github.com/Jdsb06/flakewarden
- SonarQube Cloud: https://sonarcloud.io/project/overview?id=Jdsb06_flakewarden
- Run log: https://github.com/Jdsb06/flakewarden/blob/main/runs/night-20261223-final.log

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

In an unattended 6 h 30 m run on microsoft/knack it found 6 flaky tests and fixed
all of them with one change to one test file, then ran the full suite 19,779
times without a failure.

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
- With `TIRION_VORTEX_ORGANIZATION` set, a SonarQube project key in the prompt
  reached the model as `<redacted:derived_secret>` (likely because the key
  contains the organisation name). The model then guessed two wrong keys.

**SonarQube**
- The MCP server's local snippet analysis reported 0 issues for code with obvious
  smells, so we relied on SonarQube Cloud analysis.
- Searching issues with a project key that does not exist returns success with 0
  issues, so an agent reads it as a clean project. An error would be safer.

**Omega**
- `omega chat` with Gemini failed because it sends `prompt_cache_key`.
- `runAgent` given an object as input fails with "input is not iterable"; a
  message naming the expected type would help.
- `createBedrockProvider` was refused on a free-plan AWS account; the
  chat-completions compatible provider worked against Bedrock.
- The workflow runner emits checkpoints but leaves persisting them to the app; a
  built-in file or SQLite store would help.
- `signal` and `maxToolCalls` on a run made bounding the agents easy.
