# Why this night was stopped (written by Claude Code)

Claude Code started this second knack night at 02:56 while `night-20261223` was
still running, from a separate copy of the repository. That was a mistake. knack's
tests delete and recreate a fixed folder, `/tmp/knack_temp`, so the two runs
removed each other's files and both saw failures that neither would see alone.

- Its "needs human" result for the first test is not trustworthy.
- It was killed with `kill -9` at 03:08.
- `night-20261223` shows soak failures from 02:56 to 03:08 for the same reason.

Flakewarden now gives each night its own temporary directory (`src/night-tmp.ts`).
