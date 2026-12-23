# Notes on the two unattended runs of 23 December (written by Claude Code)

| Run | Time (IST) | Length | Soak runs | Failures |
|---|---|---|---|---|
| `night-20261223` | 01:15 to 07:45 | 6 h 30 m | 19,520 | 2 runs where a fixed test failed (see below) |
| `night-20261223-final` | 03:21 to 09:51 | 6 h 30 m | 19,779 | 0 |

Both used knack at commit `52f769a`. `night-20261223-final` has every feature
(Investigator, memory). It ran from a copy of the repository in `state/iso3`,
which is why its report shows that path.

## The failures in `night-20261223`

All 92 `[soak] failure` lines in its log are between 02:56:30 and 03:07:54. At
02:56 Claude Code started a second knack night on the same machine. knack's tests
delete and recreate `/tmp/knack_temp`, so the two runs removed each other's files.
The second night was stopped at 03:08 and no failure was logged after 03:07:54.
The logs are left as they were written. `src/night-tmp.ts` now gives each night
its own temporary directory. See `trials/second-night-stopped/NOTES.md`.
