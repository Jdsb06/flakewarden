# Tirion task 01: project foundation, JUnit parsing, flake statistics

You are building Flakewarden, an overnight agent crew that finds flaky tests in a
Python repository, diagnoses them, has a coding agent fix them, and only accepts
a fix with statistical evidence and a passing SonarQube quality gate.
Read README.md, docs/ARCHITECTURE.md and CLAUDE.md first.

## Constraints
- Node.js >= 22.18, ESM, TypeScript run directly by Node's built-in type
  stripping (no build step, no tsx, no ts-node). Use only erasable TypeScript
  syntax: no enums, no namespaces, no parameter properties. Import local files
  with the `.ts` extension.
- No new dependencies besides the three listed below. Use `node:test` and
  `node:assert/strict` for tests.
- Never read or print `.env`. Non-secret settings live in
  `flakewarden.config.json`.
- Small, readable modules with explicit types and error handling.

## Deliverables
1. `package.json`: name `flakewarden`, `"type": "module"`, `"private": true`,
   `"engines": {"node": ">=22.18"}`, license MIT, dependencies
   `@future-agi/omega-core`, `@future-agi/omega-sdk`, `@future-agi/omega-memory`
   (version `^1.4.2`), scripts: `"test": "node --test \"test/**/*.test.ts\""`.
   Do NOT run npm install; it will be done separately.
2. `tsconfig.json` for editors only: `noEmit`, `strict`, `module`/`moduleResolution`
   `nodenext`, `target` `es2023`, `allowImportingTsExtensions`,
   `erasableSyntaxOnly`, `verbatimModuleSyntax`, include `src` and `test`.
3. `src/scout/junit.ts`: `parseJUnitXml(xml: string): TestOutcome[]` for pytest's
   `--junitxml` output. `TestOutcome = { nodeId: string; outcome: "passed" |
   "failed" | "error" | "skipped"; durationSec: number; message?: string }`.
   nodeId = `classname` converted from dotted module path to `path/file.py::Class::test`
   when possible, else `classname::name`; keep it deterministic. Handle
   self-closing `<testcase .../>`, nested `<failure>`, `<error>`, `<skipped>`,
   XML entities (&lt; &gt; &amp; &quot; &apos;), and multiple `<testsuite>`
   elements. No XML library: a small, well-tested scanner is fine.
4. `src/scout/stats.ts`:
   - `wilsonInterval(failures: number, runs: number, z = 1.96): {low: number; high: number}`
   - `ruleOfThreeUpperBound(runs: number): number` (3 / runs; runs must be > 0)
   - `runsNeededForBound(maxFailureRate: number): number` (smallest n with 3/n <= rate)
   - `classify(history: Array<"passed"|"failed"|"error"|"skipped">)` returning
     `"stable-pass" | "stable-fail" | "flaky" | "insufficient"`: flaky means at
     least one pass AND at least one failure/error on the same commit; skipped
     results are ignored; fewer than 2 non-skipped results is insufficient.
5. Tests in `test/junit.test.ts` and `test/stats.test.ts` covering normal cases,
   edge cases and invalid input (e.g. runs <= 0 throws). Include a realistic
   pytest junit XML fixture as a string in the test.
6. Run `node --test "test/**/*.test.ts"` yourself and make every test pass.

Do not modify docs/, CLAUDE.md, README.md, .env.example or flakewarden.config.json.
When done, reply with a short summary of files created and the test result.
