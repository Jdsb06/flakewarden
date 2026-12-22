# Flakewarden

An overnight crew of agents that hunts flaky tests while you sleep, has
[Tirion](https://www.tirioncode.com/docs/) fix them, and only keeps a fix that
can prove itself.

Built for the [Night Shift hackathon](https://wemakedevs.org/hackathons/nightshift)
with Tirion (Sonar), SonarQube Cloud and Omega (Future AGI).

## What happens during a night

```mermaid
flowchart LR
  S[Scout<br/>rerun the suite in shuffled order] --> D[Diagnostician<br/>isolate the polluting test]
  D --> F[Fixer<br/>Tirion in a git worktree]
  F --> V{Verifier<br/>diff guard, 300 reruns,<br/>full suite}
  V -->|rejected, with reasons| F
  V --> Q{SonarQube<br/>quality gate}
  Q -->|rejected| F
  Q --> R{Review agent<br/>on Omega, veto only}
  R -->|rejected| F
  R --> N[night branch]
  N --> K[Soak<br/>shuffled reruns until morning]
  K --> M[Morning report]
```

- **Scout** reruns the test suite and records every outcome. A test is flaky only
  if it both passed and failed on the same commit.
- **Diagnostician** reruns the failing order and bisects it down to the test that
  leaks state into the victim.
- **Fixer** gives Tirion the diagnosis and a command that reproduces the failure,
  inside a private copy of your repository.
- **Verifier** is plain code, not a model. It refuses diffs that add retries,
  sleeps, skips or xfail markers, reruns the test 300 times, and runs the full
  suite to catch regressions. An error or a missing result never counts as a pass.
- **SonarQube Cloud** analyses the fix before it is accepted.
- **Review agent** (Omega) reads the diff, the rerun numbers and the SonarQube
  report. It can only reject, never overrule a failed check.
- **Soak** keeps rerunning the suite with the accepted fixes until the night ends.
- **One fix, several tests:** before calling Tirion again, the night checks whether
  an accepted change already cures the next flaky test.

Flakewarden never edits your checked-out files or your default branch. Accepted fixes
land on a local branch `flakewarden/night-<id>` and as patch files under
`runs/<id>/patches/`, for a person to review in the morning. It compares your
checkout before and after every Tirion call and stops fixing if anything changed.

## Results so far

Measured on [microsoft/knack](https://github.com/microsoft/knack) at `52f769a`
(245 tests). Logs are in `runs/`, failed trials included.

- The Scout found 6 order-dependent flaky tests in 9 rounds.
- The first accepted fix (`runs/trials/trial-4`): one test file changed (+9/-2),
  0 failures in 300 reruns, full suite passing.
- Rehearsal (`runs/trials/rehearsal-1`): one change cured all 6 flaky tests with
  every gate on; the night survived `kill -9` and resumed; 758 soak runs without
  a failure. It started one commit past upstream, see its notes.

## Quick start

Needs Node 22.18 or newer, Python 3.10 or newer, git, and the Tirion CLI.

```bash
npm install
cp .env.example .env    # then fill it in; never commit it
```

Set up a target (knack is preconfigured):

```bash
git clone https://github.com/microsoft/knack work/knack
python3 -m venv work/knack/.venv
work/knack/.venv/bin/pip install -e work/knack pytest pytest-randomly pytest-reportlog
```

Run a night:

```bash
node src/cli.ts night --target knack --night-id my-night --hours 6 --max-fixes 6
```

The log is written to `runs/my-night.log` and the report to
`runs/my-night-morning-report.md`.

**Pull the plug:** kill the process at any point and run the same command with the
same `--night-id`. Finished steps and finished flakes are not redone. A step that
was in the middle of running starts again (at-least-once).

## Configuration

Targets and models live in `flakewarden.config.json`; secrets live in `.env`.

| Setting | Meaning |
|---|---|
| `targets.<name>.repoDir`, `python` | checkout to watch and the interpreter of its virtualenv |
| `targets.<name>.loadWorkers` | busy processes started for the CPU-pressure reruns |
| `targets.<name>.sonarProjectKey` | SonarQube Cloud project for that target's fixes; leave out to skip the check |
| `fixer.provider`, `fixer.model` | Tirion provider profile and model |
| `reviewer` | OpenAI-compatible endpoint and model for the review agent |

The SonarQube check needs the scanner: `npm install --prefix work/tools @sonar/scan`.

## Tools used

- **Tirion** (main coding tool): wrote the product code from the specs in
  `tirion-tasks/`, and writes every flaky-test fix at night. Models used: GLM-5 on
  Amazon Bedrock, and earlier GPT-4.1 (GitHub Copilot) and Gemini 3.5 Flash.
  Session outputs are in `build-logs/`.
- **Omega**: the durable night workflow and the review agent.
- **SonarQube Cloud**: quality gate on this repository's main branch and on fixes.
  Tirion also has the hosted SonarQube MCP server.
- **Claude Code** (secondary tool): architecture, specs, review, running tests,
  trial nights and smaller fixes. `docs/PROGRESS.md` records who wrote what.

## Limits

- Python projects tested with pytest only.
- Order-dependent flakes are the best covered; timing flakes are detected but less
  precisely diagnosed.
- One target per night.
- Coverage measurement is off in the target's SonarQube analysis, because no
  coverage data is uploaded.
- Tirion Vortex is not used: it was not available to our SonarQube organisation.

## Running nightly with systemd

`deploy/` holds a user service and a timer that start a night at 23:00. The units
expect the checkout in `~/flakewarden`, with `.env` filled in there.

```bash
git clone https://github.com/Jdsb06/flakewarden ~/flakewarden
mkdir -p ~/.config/systemd/user
cp ~/flakewarden/deploy/flakewarden-night.service ~/flakewarden/deploy/flakewarden-night.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now flakewarden-night.timer
systemctl --user list-timers flakewarden-night.timer
```

`node` and `tirion` must be on the `PATH` set in the service file; add their
directories there if you installed them elsewhere (nvm, for example).

The service runs `deploy/night.sh`, which keeps the machine awake and names the
night after the date 12 hours ago. A restart after midnight, or after a reboot
the next morning, therefore resumes the same night. You can run it by hand with
`deploy/night.sh <target> <hours>`.

To remove it:

```bash
systemctl --user disable --now flakewarden-night.timer
rm ~/.config/systemd/user/flakewarden-night.service ~/.config/systemd/user/flakewarden-night.timer
systemctl --user daemon-reload
```

## License

MIT
