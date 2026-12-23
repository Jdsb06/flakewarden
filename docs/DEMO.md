# Demo video (3 minutes or less)

Record the real tool and real logs. Do not stage or retype output. Do a dry run
first; use a new `--night-id` for every take.

## Before recording
- Laptop on power. Terminal font large, window wide, opened in this folder.
- Browser tabs: the README diagram, SonarQube Cloud `Jdsb06_flakewarden` and
  `Jdsb06_flakewarden-knack`, `runs/night-20261223-final-morning-report.md`.

## 0:00 to 0:20: the problem
"Flaky tests pass and fail on the same code. Flakewarden hunts them at night, has
Tirion fix them, and keeps a fix only if it can prove itself."
Show the diagram in the README.

## 0:20 to 0:55: Tirion building, with SonarQube checks
Start an interactive Tirion session in this folder:

```bash
set -a; . ./.env; set +a; tirion --build-provider-profile mantle --build-base-model zai.glm-5
```

Then ask:

> Use the sonarqube tools to show the quality gate and open issues of
> Jdsb06_flakewarden, and tell me what you would improve.

Approve the SonarQube tool calls on screen. Show the passing gate in the browser.

## 0:55 to 2:25: agents running, and pull the plug
One command does this part, live (about 2 minutes, tested):

```bash
scripts/demo.sh
```

Talk over it as it goes:
1. The Scout reruns pdir2's tests shuffled and finds the flaky ones (15 seconds).
2. `[investigate]`: an Omega agent runs experiments and names the root cause,
   recalling what earlier runs learned (about a minute; cut it if you are long).
3. `attempt 1/2`: Tirion is writing the fix.
4. The script kills the night and Tirion with `kill -9`, shows the process list it
   killed, and starts the same command again.
5. Point at `resuming` and `resuming with existing investigation`: the Scout does
   not run again and the investigation is not repeated.

It needs `work/pdir2` set up (see the README) and refuses to run while another
night is running from the same folder.

## 2:25 to 3:00: what you get in the morning
Show from the unattended run: the morning report, one patch, the SonarQube
project for fixes, and `runs/trials/pdir2-2/` for the "why it was flaky" section.
"Built with Tirion, SonarQube Cloud and Omega. Code and every run log are public."
