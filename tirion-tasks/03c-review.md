Review feedback on task 03. Do not plan or ask; fix all of this now, then run `node --test "test/**/*.test.ts"` until green. Reply with one line.

src/scout/scout.ts is broken against the real store API (src/state/store.ts):
1. `store.flakeStatus` does not exist. Use `store.getFlake(nightId, nodeId)`.
2. `upsertFlake` signature is `(nightId, nodeId, status, fields?)`. Call it as
   `store.upsertFlake(nightId, cand.nodeId, "confirmed")`.
3. `log.log(agent, message: string, data?: object)` takes a STRING message. Log
   readable lines, e.g. `round 3 [load] seed=1234 passed=510 failed=2 error=0 skipped=8 in 117.2s` and
   `NEW FLAKE tests/x.py::t failed 3/12 runs`, plus `TIMED OUT` when result.timedOut. Pass the structured values as the third `data` argument.
4. `outcome === 'xfailed'` does not exist in the type; remove it.
5. `store.recordRound` requires numeric `exitCode`: pass `result.exitCode ?? -1`. Pass an explicit object {roundNo, seed, mode, exitCode, startedAt, finishedAt, outcomes}.
6. `runRoundFn` must default to the real `runRound` (import it from ./round.ts). Give runScout proper TypeScript parameter types (an exported `ScoutDeps` interface); no implicit any.
7. Import with the `.ts` extension everywhere (`./round.ts`, not `./round.js`), and use `import type` for types.
8. Skip empty rounds: if a round returned zero outcomes (collection error or timeout) log it loudly, still record it so it is not retried forever, but do not count it toward flakiness.
9. Take `workDir` and create it (`mkdirSync recursive`) before the first round.
src/scout/round.ts: pass `stdoutPath: join(workDir, \`round-${roundNo}.log\`)` so pytest's output is saved per round instead of flooding the parent's stdout; create workDir first.
test/scout.test.ts: the tests currently pass because they mirror the bugs. Rewrite them to use a REAL store (openStore on a temp dir, startNight first) and a fake runRoundFn, and assert: a test that passes in round 1 and fails in round 2 becomes a candidate AND a flake row with status "confirmed"; the log file in a temp runsDir contains a "NEW FLAKE" line; calling runScout a second time on the same store does not call the fake for completed rounds; an expired deadline runs zero rounds; a round with zero outcomes is recorded but yields no candidates.
Also fill in test/fixtures/sample-repo/tests files if any is empty or trivial: test_order.py must have an order-dependent pair, test_timing.py must have a CPU-load-sensitive test (see tirion-tasks/03-scout.md section 6).
