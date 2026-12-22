# Task 10b: review findings on the handoff (task 10)

Same safety rules as `tirion-tasks/09-investigator.md`: a real night is running
from this checkout. Do not touch `runs/`, `state/`, `work/` or `.env`, do not run
`src/cli.ts night`, and run no git command that changes anything.

Claude Code reviewed task 10. Fix these.

1. **`test/pull-request.test.ts` tests nothing.** It rebuilds the markdown inside
   the test and asserts on its own copy. Move the text into
   `src/report/pull-request.ts` as a pure function
   `pullRequestText(input): string` that `src/workflow/night.ts` calls, delete the
   fake test, and test that function plus one `runNight` with fakes that reads the
   written file.
2. **The apply command does not work.** `git -C <repo> am runs/...` looks for the
   patches inside the target repository. The night branch already holds exactly
   the accepted fixes in order, so give
   `git -C <repoDir> merge --no-ff flakewarden/night-<nightId>`, and say the same
   changes are in `runs/<nightId>/patches/`.
3. **Wrong numbers.** A test cured by an earlier change has
   `evidence.preVerification`, not `evidence.verify`, so it prints "0/0 failures".
   Use the right one; print "-" when there is none.
4. The morning report must link to `pull-request.md` when it is written.
5. **The timer does not resume.** `date +%Y%m%d` gives a new night id after
   midnight. Use `date -d '-12 hours' +%Y%m%d` (escape `%` as `%%` in the unit).
6. Unit file, `deploy/flakewarden-night.service`:
   - paths `%h/flakewarden`, not one machine's home directory;
   - load secrets with `set -a; . ./.env; set +a` inside the `bash -c`, then
     `exec systemd-inhibit --what=sleep:idle ... node src/cli.ts night ...`;
   - `Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin` with a comment
     that the directories holding `node` and `tirion` belong there;
   - remove `ProtectSystem`, `ProtectHome`, `PrivateTmp`, `NoNewPrivileges` and
     `ReadWritePaths` (Tirion and the scanner write under the home directory);
   - no `[Install]` section in the service (only the timer is enabled);
     `Documentation=https://github.com/Jdsb06/flakewarden` in both units.
7. Make the README section match the units, including how a restart resumes.

Done when all tests pass; change only `src/`, `test/`, `deploy/` and `README.md`.
