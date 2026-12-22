# Demo video (3 minutes or less)

Record the real tool and real logs. Do not stage or retype output. Do a dry run
first; use a new `--night-id` for every take.

## Before recording
- Laptop on power. Terminal font large. Two terminals in this folder.
- In both: `set -a; . ./.env; set +a`
- Browser tabs: the README diagram, SonarQube Cloud `Jdsb06_flakewarden` and
  `Jdsb06_flakewarden-knack`, the morning report of the official night.

## 0:00 to 0:20: the problem
"Flaky tests pass and fail on the same code. Flakewarden hunts them at night, has
Tirion fix them, and keeps a fix only if it can prove itself."
Show the diagram in the README.

## 0:20 to 0:55: Tirion building, with SonarQube checks
In an interactive `tirion` session in this folder, ask:

> Use the sonarqube tools to show the quality gate and open issues of
> Jdsb06_flakewarden, and tell me what you would improve.

Approve the SonarQube tool calls on screen. Show the passing gate in the browser.

## 0:55 to 1:45: agents running
Terminal 1:

```bash
node src/cli.ts night --target pdir2 --night-id demo1 --hours 0.5 --max-fixes 2
```

The Scout takes about 15 seconds. Point at the flaky tests, then at the
`[investigate]` line: an Omega agent ran experiments and names the root cause.
Then `attempt 1/2`: Tirion is writing the fix.

## 1:45 to 2:25: pull the plug
While Tirion is working, in terminal 2:

```bash
scripts/pull-the-plug.sh demo1
```

Run the terminal 1 command again. Point at the lines that show it resumed: the
Scout is not rerun and the investigation is reused.

## 2:25 to 3:00: what you get in the morning
Show from the official night: the morning report, one patch, the SonarQube
project for fixes, and `runs/trials/pdir2-2/` for the "why it was flaky" section.
"Built with Tirion, SonarQube Cloud and Omega. Code and every run log are public."
