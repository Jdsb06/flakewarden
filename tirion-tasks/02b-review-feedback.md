# Review feedback on task 02 (from the reviewer)

`node --test "test/**/*.test.ts"` currently fails. The reviewer already fixed
two test imports (type-only imports must use `import type`). Fix the rest:

1. `src/state/store.ts` uses `require("../scout/stats.js")`. This is an ES
   module: import `classify` at the top with
   `import { classify } from "../scout/stats.ts";`.
2. `transitionFlake` opens a transaction and then calls `upsertFlake`, which
   opens another one -> "cannot start a transaction within a transaction".
   Extract a private, non-transactional `writeFlake(...)` used inside both
   `upsertFlake` (wrapped in `transact`) and `transitionFlake` (already inside
   `transact`).
3. Remove the `__fudgeThrow` test hook from production code. Test the rollback
   honestly instead: call `recordRound` with outcomes that contain the SAME
   nodeId twice, so the second INSERT violates the primary key half-way through
   the transaction; assert it throws and that afterwards neither the round nor
   any of its outcomes exist (`completedRoundNumbers` is empty).
4. Do not redefine `TestOutcome` in store.ts; use
   `import type { TestOutcome } from "../scout/reportlog.ts";` and re-export it
   with `export type { TestOutcome }`.
5. `src/log/night-log.ts` imports the `FlakeStore` interface as a value; use
   `import type`. Check every file for the same mistake (types and interfaces
   are erased by Node's type stripping, so they must be imported with
   `import type`).
6. Replace `any` with real row types where it is cheap (night row, round row,
   checkpoint row); keep code readable.

Run `node --test "test/**/*.test.ts"` and make every test pass. Do not stop or
ask before it passes. Reply with a short summary and the test result.
