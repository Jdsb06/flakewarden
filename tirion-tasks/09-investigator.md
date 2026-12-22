# Task 09: an Investigator agent on Omega, with memory across nights

Read `CLAUDE.md`, `docs/ARCHITECTURE.md`, `src/agents/reviewer.ts`,
`src/workflow/night.ts`, `src/fix/fixer.ts`, `src/config.ts` first.

## Safety rules for this task
A real unattended night is running from this checkout right now.
- Do NOT touch `runs/`, `state/`, `work/` or `.env`.
- Do NOT run `src/cli.ts night`.
- Do NOT run any git command that changes anything (no add, commit, checkout,
  stash, reset, clean).
- Tests use temporary directories only. Run them with
  `node --test --test-timeout=60000 "test/**/*.test.ts"`.

## Why
Today Tirion gets only the bisection result (victim, polluters, a reproduction
command). An investigator agent that reads the code and runs experiments first
can hand Tirion a root-cause hypothesis, and a person reading the morning report
learns why the test was flaky. It must remember past nights.

## 1. `src/agents/investigator.ts`
`investigate(deps): Promise<Investigation | undefined>`, built like the reviewer:
Omega `runAgent` + `tool` with `ChatCompletionsCompatibleProvider`, injectable
`runAgentFn`, text input.

```ts
interface Investigation {
  rootCause: string;       // what state leaks or what varies, in two or three sentences
  evidence: string[];      // "path:line" entries that exist in the repository
  suggestedFix: string;
  confidence: "low" | "medium" | "high";
  experiments: number;     // how many times it ran tests
}
```

Tools, all read-only with respect to the repository:
- `read_file(path, startLine?, endLine?)`: path is relative to the repository.
  Refuse anything that resolves outside it (`..`, absolute paths, symlinks) and
  any file named `.env`. At most 200 lines per call.
- `search_code(text)`: plain substring search (no regex) over `*.py` files,
  skipping `.venv`, `.git`, `node_modules`. At most 40 hits as `path:line: text`.
- `run_tests(nodeIds)`: run exactly these pytest ids in this order in the
  repository with the target's Python, reusing the runner in
  `src/verify/pytest.ts` or `src/diagnose`. Return which failed and the last
  lines of the failure output. Refuse ids that start with `-`. At most 8 calls,
  at most 200 ids per call. Do not leave files behind in the repository.
- `recall_past_fixes()`: lessons from memory for this target (below).
- `submit_findings(rootCause, evidence, suggestedFix, confidence)`: the only way
  a result is taken. Drop evidence entries that do not point at an existing file
  and line.

If the model fails, errors after 3 tries, or never submits, return `undefined`.
An investigation must never block or fail a fix.

The instructions must tell the agent to form a hypothesis, TEST it with
`run_tests` (for example victim alone, polluter then victim) and only then submit.

## 2. `src/agents/memory.ts`
Lessons across nights using a persistent store from `@future-agi/omega-memory`
(`FileMemoryStore`, or whatever that package offers for local durable storage;
read its `.d.ts` files). Two functions, kept small:
- `rememberFix(path, lesson)` with
  `{target, nodeId, nightId, cause, polluters, rootCause, files}`
- `recallFixes(path, target, {nodeId, polluters})`, most relevant first (same
  test, then same polluter, then same target), at most 5.
The file lives under `state/` by default. A corrupt or missing file means no
memories, never a crash. No secrets are stored.

## 3. Wiring
- `flakewarden.config.json` / `src/config.ts`: optional `investigator` with the
  same shape as `reviewer`; add it to the config file with the same values as the
  reviewer. Without it, nothing changes.
- `src/workflow/night.ts`, fix step: after the "already fixed?" check fails and
  before the first Tirion attempt, investigate in the fix worktree. Save the
  result as a checkpoint so a restart does not investigate again. Log
  `[investigate]` lines (start, experiments, root cause, or "no result").
  Keep it in the flake evidence.
- `src/fix/fixer.ts`: when there is an investigation, add a prompt section
  `## Investigator's hypothesis (check it before relying on it)`.
- After a fix is accepted, `rememberFix`. When the next flake is "already fixed",
  remember that too.
- Morning report: under the flaky test table, a `## Why they were flaky` section
  with root cause, confidence and evidence for each investigated test.
- Checkout safety: the investigator runs tests, so make sure it runs them in the
  fix worktree (with `PYTHONPATH` set the same way verification does), never in
  the user's checkout.

## 4. Tests (`test/investigator.test.ts` and additions elsewhere)
With a fake `runAgentFn` that calls the real tools: path escapes and `.env` are
refused; `search_code` finds a line; `run_tests` with real pytest when
`FLAKEWARDEN_TEST_PYTHON` is set (skip otherwise) shows order dependence; bogus
evidence is dropped; no submit gives `undefined`; memory round-trips and ranks;
the fixer prompt contains the hypothesis; a night with an investigator records it
in the report and does not investigate twice after a restart.

## Done when
All tests pass, and no file outside `src/`, `test/` and
`flakewarden.config.json` changed.
