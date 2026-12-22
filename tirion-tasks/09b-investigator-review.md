# Task 09b: review findings on the Investigator (task 09)

Same safety rules as `tirion-tasks/09-investigator.md`: a real night is running
from this checkout. Do not touch `runs/`, `state/`, `work/` or `.env`, do not run
`src/cli.ts night`, and run no git command that changes anything.

Claude Code reviewed the new code. Fix these, with a test for each behaviour.

1. **Memory must use Omega.** `src/agents/memory.ts` hand-rolls a JSON file. The
   task asked for `@future-agi/omega-memory`. Use its `FileMemoryStore` (read
   `node_modules/@future-agi/omega-memory/dist/stores/memory.d.ts`). Keep
   `rememberFix` / `recallFixes` and their ranking. A corrupt or missing file
   still means no memories and never throws.
2. **Path containment is wrong** in `src/agents/investigator.ts`. `startsWith`
   lets a sibling such as `<repo>-other` through, and only the last path part is
   checked for symlinks. Resolve with `fs.realpathSync` and compare with
   `path.relative`. Refuse `.env` and `.env.*` by the basename of the resolved
   file. Use the same check for `read_file` and for evidence.
3. **Limits are not enforced.** `run_tests` must refuse the 9th run; count only
   calls that really run tests; make the counter local to one investigation (it
   is module-level now); give each run `timeoutSec: 120`.
4. **The agent is unbounded.** A stuck model would stall the whole night. Pass
   `signal: AbortSignal.timeout(8 * 60_000)` (one signal for all tries) and
   `maxToolCalls: 40` in the `runAgent` options; after an abort return what was
   submitted, else `undefined`, without retrying.
5. `submit_findings` must answer with an error if no test has been run yet.
6. In `src/workflow/night.ts`:
   - remove the leftover comment about remembering "already fixed" flakes and do
     it: remember a lesson for them with the covering fix's investigation;
   - in the report's "Why they were flaky", list each such test with
     "same root cause as `<covering test>`";
   - log with phase `investigate`, not `fix` with a text prefix;
   - keep the investigation in the flake's `evidence_json` as well;
   - drop the odd `investigateFn !== null` condition.

Done when all tests pass and only `src/` and `test/` changed.
