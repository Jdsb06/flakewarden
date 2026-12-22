# Tirion task 07: Omega reviewer agent and the soak phase

Read CLAUDE.md, src/ and test/ first. Conventions: Node type stripping (erasable
TS only, `.ts` import paths, `import type`), `node:test`, ESM, no new npm
packages. Edit files now; do not ask.

## `src/agents/reviewer.ts` (an Omega agent with tools)
Verified working code for the model provider on this machine:
```ts
import { ChatCompletionsCompatibleProvider, runAgent, tool } from "@future-agi/omega-core";
const provider = new ChatCompletionsCompatibleProvider({ id: "mantle:" + model, model,
  baseUrl, apiKey: process.env[apiKeyEnv] });
const r = await runAgent({ name: "Fix reviewer", instructions, model: provider.id, tools: [...] },
  input, { providers: [provider] });
```
`reviewFix({provider, nodeId, diagnosis, diff, verification, sonar?, runAgentFn?})`
-> `{verdict: "approve" | "reject", reasons: string[]}`. Tools given to the agent:
`read_diff`, `read_verification`, `read_sonar_report`, and `submit_verdict`
(the verdict is taken ONLY from the `submit_verdict` call; no call means reject
with reason "reviewer gave no verdict"). Instructions: judge whether the diff
fixes the root cause (shared state leaking between tests) rather than hiding it;
reject retries, sleeps, skips, weakened asserts, unrelated changes; never
approve when verification failures > 0 or the SonarQube gate is not OK.
The reviewer can only veto: it runs after guard and verify passed.

Config: add optional `reviewer: { baseUrl, apiKeyEnv, model }` to
`src/config.ts`, and put
`{"baseUrl":"https://bedrock-mantle.us-east-1.api.aws/v1","apiKeyEnv":"AWS_BEARER_TOKEN_BEDROCK","model":"zai.glm-5"}`
in `flakewarden.config.json`. Wire it into the fix step after a successful
verification; a rejection counts as a failed attempt and its reasons become the
Fixer's feedback. Never log the API key.

## `src/verify/soak.ts` and a `soak` workflow step
The night must keep doing useful work until its deadline. After `fix`:
1. Create branch `flakewarden/night-<nightId>` as a worktree and apply every
   accepted fix commit to it (cherry-pick; on conflict skip that commit and note it).
2. Until the night's deadline: run the full suite there with a new shuffle seed
   (every 3rd run under CPU load), using `runRound`. Store each result with
   `store.addEvent` as a soak event, not as a scout round. Log one summary line
   every 100 runs or 10 minutes: runs, failing runs, the 95% upper bound `3/n`
   when there are no failures.
3. A failing test is logged with its seed and listed in the report as
   "seen failing after fix". It is never hidden.
The step is restart-safe: the running counts are kept in the checkpoint table
under `soak:<nightId>` and restored after a kill. Add `--hours` handling so the
whole night (scout, fix, soak) ends at start + hours; the deadline is computed
once and lives in the workflow input, so a restart keeps the same deadline.

## Morning report
Add: per accepted flake the reviewer's verdict and reasons, the night branch
name, soak runs, failures and bound.

## Tests
Reviewer with a fake `runAgentFn` (approve, reject, no verdict). Soak with a fake
round function and a fake clock: stops at the deadline, resumes counts after a
restart, records failures. Run `node --test "test/**/*.test.ts"` until green.

## SonarQube check of every fix (verified working on this machine)
`src/verify/sonar.ts` gets `analyzeFix({worktreeDir, projectKey, organization, token, scannerBin, version, workDir})`:
1. Run `<scannerBin> -Dsonar.host.url=https://sonarcloud.io -Dsonar.organization=<org>
   -Dsonar.projectKey=<key> -Dsonar.sources=. -Dsonar.exclusions=.venv/**,.scannerwork/**
   -Dsonar.coverage.exclusions=**/* -Dsonar.projectVersion=base
   -Dsonar.working.directory=<workDir>` with cwd = the worktree and env
   `SONAR_TOKEN` (never on the command line, never logged). Takes about 80 s.
2. Wait for the server task: read `ceTaskUrl` from `<workDir>/report-task.txt`
   and poll it until status SUCCESS, FAILED or CANCELED.
3. Return `{status, conditions, issues}` from
   `/api/qualitygates/project_status?projectKey=` and
   `/api/issues/search?componentKeys=<key>&resolved=false&sinceLeakPeriod=true&organization=<org>`.
The project `Jdsb06_flakewarden-knack` already has a baseline analysis of the
unfixed code, so "new code" is exactly the fix. A gate that is not `OK` rejects
the attempt and the issues become the Fixer's feedback; an analysis error also
rejects (never treat it as passed). Because the project has one main branch,
fixes are analyzed one at a time.
Config: per target optional `sonarProjectKey`; `sonarScanner` path defaults to
`work/tools/node_modules/.bin/sonar-scanner-npm`. Knack's target gets
`"sonarProjectKey": "Jdsb06_flakewarden-knack"`. No key means the report says
"SonarQube: not configured for this target" and nothing is claimed.
Order per attempt: guard, verification runs, SonarQube, reviewer. The reviewer's
`read_sonar_report` tool returns this result.
