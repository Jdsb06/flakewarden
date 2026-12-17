# Tirion task 04: the durable night workflow on Omega (pull-the-plug safe)

Read CLAUDE.md, docs/ARCHITECTURE.md, all of src/ and test/, and the Omega
reference recipe `.reference/omega/39-crash-safe-workflow__index.mjs` (+ its
README and test) first. That recipe shows the exact Omega APIs we use. In our
code import from `@future-agi/omega-core` (NEVER from `@omega/core`, which is a
different npm owner). The installed package exports `defineWorkflow`,
`inputStep`, `toolStep`, `outputStep`, `tool`, `ToolRegistry`,
`ProviderRegistry`, `OmegaRuntime` and `AgentWorkflowRunner`. Verify any other
name exists in `node_modules/@future-agi/omega-core` before using it.
Same conventions as before (Node type stripping, erasable TS, node:test).

## Goal
One night = one Omega workflow run whose checkpoints live in our SQLite store,
so `kill -9` at any moment followed by a restart continues from the last
completed step, and the Scout inside it continues from the last completed
round (it already skips completed rounds).

## 1. `src/workflow/durable.ts`
`runDurable({store, key, workflow, input, runner}): Promise<WorkflowResult>`:
- if `store.loadCheckpoint(key)` exists, call
  `runner.resume(workflow, {input: checkpoint.state.input}, {checkpoint})`;
  otherwise `runner.run(workflow, {input})`;
- the runner must be created with an `onEvent` from
  `checkpointSaver(store, key)` which, for every `workflow.checkpointed` event,
  synchronously calls `store.saveCheckpoint(key, event.checkpoint)` (the
  runner awaits onEvent, so the checkpoint is durable before the next step);
- when the result status is `"succeeded"` (verified: that is the status a
  finished Omega 1.4.2 workflow reports), delete the checkpoint and return.
Export `checkpointSaver` too.

## 2. `src/workflow/night.ts`
`nightWorkflow()` built with `defineWorkflow` (id `night-shift`), steps:
`inputStep()`, then tool steps `prepare`, `scout`, `triage`, `report`, then
`outputStep`. Tools are created by `createNightTools(deps)` where `deps =
{store, log, target, workDir, runsDir, now, runScoutFn}`:
- `prepare` (args: nightId, target name): `store.startNight` (idempotent) with
  the target repo's current commit (`git rev-parse HEAD` via `runCommand`),
  logs "night started" (or "night resumed" when the night already existed).
- `scout` (args: nightId, scoutUntil ISO string, maxRounds): calls
  `runScout` with `deadline = new Date(scoutUntil)`; returns
  `{roundsRun, candidates}`.
- `triage` (args: nightId, maxFixes): reads `store.listFlakes(nightId,
  "confirmed")`, ranks by failure rate (failures/runs, from
  `flakyCandidates`), logs the chosen ones (at most `maxFixes`), returns their
  node ids. (Diagnosis and fixing come in a later task; triage only selects.)
- `report` (args: nightId): writes `runs/<nightId>-morning-report.md`
  (Markdown: night id, target, commit, start/finish, rounds run, tests seen,
  flaky tests table with failures/runs and Wilson 95% interval, flakes
  selected for fixing) and calls `store.finishNight(nightId, "completed", now)`.
`runNight({store, log, target, nightId, hours, maxRounds, maxFixes, workDir,
runsDir})` builds the runtime (`new OmegaRuntime({tools, providers: new
ProviderRegistry()})`), the runner, and calls `runDurable` with key
`night:<nightId>`. The scout phase gets the night's time budget minus 10%.
Each tool logs what it does through `log.log(<agent>, ...)` with agents
`night`, `scout`, `triage`, `report`.

## 3. `src/cli.ts`
`node src/cli.ts night --target <name> [--night-id <id>] [--hours 6]
[--max-rounds 1000] [--max-fixes 3]`. Targets come from a new optional
`targets` object in `flakewarden.config.json` (name -> {repoDir, python,
pytestArgs, timeoutSec, loadWorkers}); extend `src/config.ts` validation for
it (keep existing fields required, `targets` optional). Default night id:
`night-YYYYMMDD` in local time. Store at `<stateDir>/flakewarden.db`, work
files under `<stateDir>/work/<nightId>/`. Print a clear error and exit 1 for
an unknown target. Install SIGINT/SIGTERM handlers that log
"stopping (signal)" and exit; never catch SIGKILL (impossible) — that is what
the checkpoint is for.

## 4. Tests `test/durable.test.ts`, `test/night.test.ts`
- `runDurable` on a tiny 3-tool-step workflow: completes and deletes the
  checkpoint.
- The pull-the-plug test, for real: a child process (`process.execPath
  test/helpers/crash-child.ts <dbPath>`) runs a 3-step durable workflow whose
  second tool appends a line to an effects file and then hangs forever. The
  parent waits until the effects file shows step 2 started, kills the child
  with SIGKILL, then resumes in-process with a non-hanging step 2 and asserts:
  step 1 ran exactly once overall, step 2 ran again (at-least-once, as Omega
  documents), step 3 ran once, the result status is "succeeded", checkpoint deleted.
- `runNight` with a fake `runScoutFn` and a temp store/runsDir: the morning
  report file exists and mentions the flaky test; calling `runNight` again for
  the same night id after completion does not rerun the scout.

Run `node --test "test/**/*.test.ts"` and make everything pass. Do not modify
docs/, CLAUDE.md, README.md, .env.example or tirion-tasks/ (you MAY add the
`targets` key to flakewarden.config.json with an example entry named
`sample` pointing at `test/fixtures/sample-repo`). Do not stop or ask before
all deliverables exist and pass. Reply with a short summary and test result.
