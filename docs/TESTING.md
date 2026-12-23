# Testing and verification

Only results that were actually run are recorded here.

## Run the tests

```bash
npm test
```

Some tests need a Python with pytest, pytest-randomly and pytest-reportlog, and
are skipped without it:

```bash
FLAKEWARDEN_TEST_PYTHON=$PWD/work/knack/.venv/bin/python npm test
```

With real pytest the run takes about eight minutes: one integration test reruns
a tiny suite 600 times. Last run, 23 December: 151 tests; 150 passed in the full
run, and the remaining one passed on its own in 283 s after hitting a 300 s
limit set on the command line.

## What the tests cover
- Flake statistics, report-log parsing, state transitions, night log.
- Order bisection against a fixture repository with a known polluter.
- Diff guard, fix worktrees, the Tirion launcher (with a fake Tirion).
- Verifier: fails closed on errors, timeouts and missing results.
- Investigator: path and `.env` refusal, limits, evidence checking, memory round
  trip and ranking, and a night that records and does not repeat an investigation.
- Pull request text, and two nights sharing one database.
- Night workflow with fakes, and once with a real git repo and real pytest.
- **Pull the plug:** `test/durable.test.ts` sends a real SIGKILL to a child
  process and checks that the finished step is not redone.

## Real runs
| Run | What it showed |
|---|---|
| `runs/trials/knack-check` | 6 flaky tests found on knack in 9 rounds |
| `runs/trials/trial-1` | fix step used a relative log path; Tirion never started |
| `runs/trials/trial-2` | Node read the API key differently from the shell |
| `runs/trials/trial-3` | fix branch names collided across nights |
| `runs/trials/trial-4` | first accepted fix: 0/300 failures, full suite passing |
| `runs/trials/rehearsal-1` | every gate on; kill -9 and resume; 6 of 6 fixed by one change; 758 soak runs. Exposed the resume bug, and that Tirion had committed to the original checkout in trial-4 |
| `runs/trials/pdir2-1` | second project: 1 of 4 fixed. The other 3 were correct fixes that the diff guard wrongly refused (fixed, with a test) |
| `runs/trials/pdir2-2` | same project after the fix: 6 of 6 fixed on the first attempt; memory recalled |
| `runs/trials/pdir2-plug` | `kill -9` of the night and Tirion mid-fix, then the same command: the finished fix was skipped and the investigation reused; 3 of 3 selected tests fixed (the review agent rejected the first try at one), 607 soak runs without a failure |
| `runs/night-20261223` | 6 h 30 m unattended: 6 of 6 fixed; 19,520 soak runs; failures from 02:56 to 03:08 caused by a second run sharing `/tmp` (see `runs/night-20261223-notes.md`) |
| `runs/night-20261223-final` | 6 h 30 m unattended, every feature: 6 of 6 fixed by one Tirion change; 19,779 soak runs, no failures |

Each failed trial led to a fix and, where possible, a test.
