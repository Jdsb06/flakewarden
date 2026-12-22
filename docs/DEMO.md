# Demo video script (3 minutes or less)

Record the real tool and real logs. Do not stage or re-type output.

## 0:00 to 0:20 — the problem
Say: "Flaky tests pass and fail on the same code. Flakewarden hunts them at
night, has Tirion fix them, and keeps a fix only if it can prove itself."
Show the flow diagram in the README.

## 0:20 to 1:10 — Tirion building, with SonarQube checks
In an interactive `tirion` session in this repository, ask:

> Use the sonarqube tools to show the quality gate and open issues of
> Jdsb06_flakewarden, then fix one of them or suggest an improvement.

Approve the SonarQube tool calls on screen. Show the SonarQube Cloud page with
the passing gate.

## 1:10 to 2:10 — the agents running
- `runs/<official night id>.log`: scout, diagnosis, fix, SonarQube, review.
- `runs/<official night id>-morning-report.md`.
- One patch from `runs/<official night id>/patches/`.
- The `flakewarden-knack` project on SonarQube Cloud.

## 2:10 to 2:50 — pull the plug
Terminal 1:

```bash
set -a; . ./.env; set +a
node src/cli.ts night --target knack --night-id demo --hours 0.5 --max-fixes 6
```

Terminal 2, after the first fix is accepted:

```bash
scripts/pull-the-plug.sh demo
```

Run the terminal 1 command again. Point at the `skipping ...` and `resuming ...`
lines: finished tests are not redone.

The first fix takes several minutes, so cut the waiting out of the video and say
that you did.

## 2:50 to 3:00 — close
"Built with Tirion, SonarQube Cloud and Omega. The code and every run log are in
the repository."
