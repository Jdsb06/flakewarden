# Tirion task 05: the Diagnostician (deterministic cause isolation, no model calls)

Read CLAUDE.md, docs/ARCHITECTURE.md and all of src/ and test/ first. Same
conventions: Node type stripping, erasable TS, `.ts` import extensions,
`import type` for types, node:test, no new dependencies. Explicit TypeScript
types, no implicit `any`.

## Background (real data from the target, Microsoft knack)
A test that fails only in some shuffled rounds is usually order dependent: an
earlier test leaves global state behind (the "polluter"), and the failing test
(the "victim") then fails. Real example: knack's
`tests/test_help.py::TestHelp::test_help_missing_params` fails with
`AssertionError: SystemExit not raised` only when some earlier test ran first.
The Scout saves pytest's per-round report log at
`<workDir>/round-<n>.jsonl` (JSON lines; TestReport lines are in execution
order). The Diagnostician finds the minimal set of earlier tests needed to
make the victim fail, and checks whether CPU load matters.

## 1. `src/diagnose/order.ts`
- `executionOrder(reportLogJsonl: string): string[]` unique node ids of
  TestReport lines with `when == "call"` or a setup failure, in first-seen order
  (use the `nodeid` field; ignore other line types).
- `ddmin(candidates: string[], stillFails: (subset: string[]) => Promise<boolean>):
  Promise<string[]>` the classic delta-debugging minimizer (Zeller): returns a
  1-minimal subset for which `stillFails` is true, assuming `stillFails(candidates)`
  is true; it must call `stillFails` only with subsets that keep the original
  relative order. Add a `maxTests` budget parameter (default 60) after which it
  returns the smallest failing subset found so far.

## 2. `src/diagnose/diagnose.ts`
```ts
export type CauseClass =
  | "order-dependent"          // fails after some earlier tests, passes alone
  | "load-dependent"           // passes alone and in order, fails under CPU load
  | "nondeterministic-alone"   // fails sometimes even when run alone
  | "always-fails-alone"       // fails every time alone
  | "not-reproduced";          // could not make it fail again
export interface Diagnosis {
  nodeId: string;
  cause: CauseClass;
  polluters: string[];         // minimal earlier tests (order-dependent only)
  reproCommand: string;        // shell-quoted command a human can paste
  evidence: { aloneRuns: number; aloneFailures: number; ... };
  summary: string;             // one or two plain-English sentences
}
export async function diagnoseFlake(deps: {
  target: RoundTarget; nodeId: string; failingRoundLog: string;   // path to round-<n>.jsonl in which it failed
  workDir: string; aloneRuns?: number /* default 5 */; runPytestFn?: RunPytestFn;
}): Promise<Diagnosis>
```
`RunPytestFn = (nodeIds: string[], opts: {load?: boolean; seedless: true}) =>
Promise<{failed: Set<string>; passed: Set<string>; exitCode: number|null; timedOut: boolean}>`;
the default implementation runs `<python> -m pytest -p no:randomly
-p no:cacheprovider -q --report-log=<tmp> -o addopts= <nodeIds…>` in the
target repoDir via `runCommand` (+ `startCpuLoad` when `load` is true) and
parses the report log with `parseReportLog`. Algorithm:
1. Run the victim alone `aloneRuns` times. All fail -> `always-fails-alone`;
   some fail -> `nondeterministic-alone`.
2. Take the failing round's order up to and including the victim. Run that
   prefix once (no randomization). If the victim fails -> order-dependent:
   `ddmin` over the tests before the victim with `stillFails = (subset) =>
   run([...subset, victim])` shows the victim failing; `polluters` = the result.
   Prefer subsets containing the same module first if cheap, otherwise plain ddmin.
3. If the prefix passes: rerun the prefix + victim up to 3 times under CPU load
   (`target.loadWorkers`); any failure -> `load-dependent`; otherwise
   `not-reproduced`.
4. `reproCommand` is a runnable `cd <repoDir> && <python> -m pytest -p no:randomly
   -o addopts= <polluters…> <victim>` (shell-quote each id with single quotes).
Never use a shell to run tests (use `runCommand` with an args array).

## 3. Tests
- `test/order.test.ts`: `executionOrder` on a realistic report-log fixture string;
  `ddmin` with a fake predicate (fails iff subset contains `b` and `d`) returns
  exactly `["b","d"]` in original order; respects the budget; works with a single
  culprit; never calls the predicate with an empty candidate set.
- `test/diagnose.test.ts` with a fake `runPytestFn`: order-dependent case finds
  the polluter; always-fails-alone; load-dependent; not-reproduced; the
  reproCommand quoting.
- Real-pytest integration test, skipped unless `FLAKEWARDEN_TEST_PYTHON` is set:
  run against `test/fixtures/sample-repo` (its `tests/test_order.py` has an
  order-dependent pair): produce a failing round log by running pytest in the
  polluter-then-victim order with `--report-log`, then check `diagnoseFlake`
  names exactly the polluter.

Run `node --test "test/**/*.test.ts"` until everything passes. Do not modify
docs/, CLAUDE.md, README.md, tirion-tasks/ or flakewarden.config.json. Do not
stop or ask before all deliverables exist and pass. Reply with one line.
