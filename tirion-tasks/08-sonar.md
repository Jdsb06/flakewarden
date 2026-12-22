# Task 08: make SonarQube's quality gate pass on main

The gate of project `Jdsb06_flakewarden` (organization `jdsb06`) fails: new
security rating 2 and duplication about 10%. Use the `sonarqube` MCP tools to
read the quality gate status and the open issues yourself, then fix every issue
in this repository without changing behaviour.

Known from the last analysis:
- `typescript:S4036` (16 places): `git` and other programs are run by bare name.
  Add one module (for example `src/fix/git.ts`) that resolves the absolute path
  of `git` once, from PATH entries, and runs it; use it everywhere in `src/` and
  where the rule fires. Do not suppress the rule and do not use `NOSONAR`.
- `typescript:S8786` (3 regular expressions with super-linear backtracking).
- `typescript:S7773` (`Number.parseInt`) and `typescript:S2699` (a test without
  an assertion: add a real one).
- Duplication: add `.sonarcloud.properties` with `sonar.sources=src` and
  `sonar.tests=test` so test code is analysed as tests. Then remove the
  duplicated blocks left in `src/` (`src/config.ts`, `src/diagnose/diagnose.ts`
  and `src/verify/pytest.ts` share or repeat code).

Run `timeout 280 node --test --test-timeout=240000 "test/**/*.test.ts"` until
green. Do not run the night command, the scanner or a real tirion. Do not commit.
