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
  D --> I[Investigator<br/>Omega agent: reads code,<br/>runs experiments, remembers]
  I --> F[Fixer<br/>Tirion in a git worktree]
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
- **Investigator** (an Omega agent with tools) reads the code, runs experiments
  to test a root-cause hypothesis, and recalls what earlier nights learned (Omega
  memory). Tirion gets its hypothesis to check. It only advises: if it fails, the
  fix goes ahead without it.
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
`runs/<id>/patches/`, for a person to review in the morning, with a morning
report (including why each test was flaky) and a ready pull request text in
`runs/<id>/pull-request.md`. It compares your
checkout before and after every Tirion call and stops fixing if anything changed.

## Results so far

All logs are in `runs/`, failed trials included.

**The unattended run** ([log](runs/night-20261223-final.log),
[morning report](runs/night-20261223-final-morning-report.md)), knack at
`52f769a`, 23 December, 03:21 to 09:51 IST with nobody touching it:

- 6 order-dependent flaky tests found, each failing in about half of 60 runs.
- One Tirion fix (one test file, +13/-9: restore a patched method with
  `mock.patch.object`) passed 300 reruns, the full suite, the SonarQube gate and
  the review agent. It also cured the other 5, each checked with 300 reruns.
- 19,779 soak runs of the full suite afterwards, no failures.

An earlier run the same night (`runs/night-20261223`) also fixed all 6. Its soak
logged failures between 02:56 and 03:08, while a second run started by mistake on
the same machine was deleting its temporary files. See
[the notes](runs/night-20261223-notes.md).

Earlier trials on [microsoft/knack](https://github.com/microsoft/knack) at `52f769a` (245 tests):

- The Scout found 6 order-dependent flaky tests in 9 rounds.
- The first accepted fix (`runs/trials/trial-4`): one test file changed (+9/-2),
  0 failures in 300 reruns, full suite passing.
- Rehearsal (`runs/trials/rehearsal-1`): one change cured all 6 flaky tests with
  every gate on; the night survived `kill -9` and resumed; 758 soak runs without
  a failure. It started one commit past upstream, see its notes.

On [pdir2](https://github.com/laike9m/pdir2) at `f14b57f` (`runs/trials/pdir2-2`):

- 6 order-dependent flaky tests found and all 6 fixed, each on Tirion's first
  attempt, with 0 failures in 300 reruns each and the full suite passing.
- The Investigator recalled the lessons of the night before.
- No SonarQube step or soak in that run, see `runs/trials/pdir2-notes.md`. The
  run before it (`pdir2-1`) found a bug in our diff guard.
- `runs/trials/pdir2-plug`: the night and Tirion were killed with `kill -9` in the
  middle of a fix. The same command resumed it, without redoing the finished fix
  or the investigation.

## Quick start

Needs Node 22.18 or newer, Python 3.10 or newer, git, and the Tirion CLI.

```bash
npm install
npm install --prefix work/tools @sonar/scan   # SonarQube scanner
cp .env.example .env                          # then fill it in; never commit it
```

Tirion needs a provider profile for the model, in
`~/.tirion/config/user-settings.toml`:

```toml
[provider_profiles.mantle]
service = "vllm"
base_url = "https://bedrock-mantle.us-east-1.api.aws/v1"
authentication = { primary = { source = "environment", name = "AWS_BEARER_TOKEN_BEDROCK" } }
```

Load the keys into your shell before a night:

```bash
set -a; . ./.env; set +a
```

Set up a target (knack is preconfigured):

```bash
git clone https://github.com/microsoft/knack work/knack
git -C work/knack checkout -b baseline 52f769a   # where the flaky tests are
python3 -m venv work/knack/.venv
work/knack/.venv/bin/pip install -e work/knack pytest pytest-randomly pytest-reportlog
```

`pdir2` is set up the same way, from `https://github.com/laike9m/pdir2` at
`f14b57f`.

The SonarQube settings in `flakewarden.config.json` point at our projects; use
your own organisation and project keys, or remove `sonarProjectKey` from a target
to run without that check.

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
| `investigator`, `reviewer` | OpenAI-compatible endpoint and model for the two Omega agents; leave out to run without |

## Tools used

- **Tirion** (main coding tool): wrote the product code from the specs in
  `tirion-tasks/`, and writes every flaky-test fix at night. Models used: GLM-5 on
  Amazon Bedrock, and earlier GPT-4.1 (GitHub Copilot) and Gemini 3.5 Flash.
  Session outputs are in `build-logs/`.
- **Omega**: the durable night workflow, the Investigator and review agents
  (`runAgent` with tools) and the memory the Investigator keeps across nights
  (`FileMemoryStore`).
- **SonarQube Cloud**: quality gate on this repository's main branch and on fixes.
  Tirion also has the hosted SonarQube MCP server.
- **Claude Code** (secondary tool): architecture, specs, review, running tests,
  trial nights and smaller fixes. `docs/PROGRESS.md` records who wrote what.

## Limits

- Python projects tested with pytest only.
- Order-dependent flakes are the best covered; timing flakes are detected but less
  precisely diagnosed.
- One target per night.
- Two nights on one machine get separate temporary directories, but still share
  the home directory, which a test suite may write to.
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
