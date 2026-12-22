# Review of the task 04 draft: fix every item, then run the tests

`node --test "test/**/*.test.ts"` currently fails for test/durable.test.ts and
test/night.test.ts. The draft also has real defects. Fix ALL of them, in files
you already created. Do not ask questions, do not plan; edit files now.

## Conventions that were violated
1. Imports of our own files MUST end in `.ts` (`../state/store.ts`,
   `./durable.ts`, `./config.ts`). Node runs the TypeScript directly.
2. Types MUST be imported with `import type { ... }`. Value imports of types crash.
3. Tests use `node:test` (`import { test } from "node:test"`) and `node:assert/strict`.
   NOT `describe/it` from mocha, NOT `__dirname`, NOT `require`. Use
   `import.meta.dirname` and `fs.mkdtempSync(path.join(os.tmpdir(), "fw-"))` for temp dirs.
4. ESM has no `require.main`. In src/cli.ts use
   `if (import.meta.url === pathToFileURL(process.argv[1]).href) { main(); }`
   (import `pathToFileURL` from `node:url`).
5. Omega tools: build them with `tool(...)` from `@future-agi/omega-core`
   (see `.reference/omega/39-crash-safe-workflow__index.mjs`, function that
   defines tools, and how it registers them in a `ToolRegistry`). Tool steps get
   arguments through templates: `toolStep("scout", "scout", { arguments: { nightId: "{{input.nightId}}", scoutUntil: "{{input.scoutUntil}}", maxRounds: "{{input.maxRounds}}" } })`.
   The draft's `toolStep("prepare","prepare")` has no arguments, so the tools
   would receive nothing. Add arguments to all four steps. Check how numbers
   survive templating in the recipe; if they arrive as strings, convert with Number().

## src/workflow/night.ts
- Remove the home-made `runCommand(cwd, cmd)` with `execSync` at the bottom.
  Use `runCommand` from `../scout/process.ts` (read its signature; no shell, pass
  `["git","rev-parse","HEAD"]` style args as that file defines) to get the commit.
- `prepare` tool: `store.startNight` throws only when the night exists; check
  `store.getNight(nightId)` first instead of try/catch, log "night started" or "night resumed".
- `scout` tool: MUST really call `runScout` from `../scout/scout.ts` with
  `{store, log, nightId, target: {pythonPath, repoDir, pytestArgs, timeoutSec, loadWorkers}, workDir, maxRounds, deadline}`.
  Read `src/scout/round.ts` for the exact `RoundTarget` fields and map them from
  the config target (`python` default `"python3"`, `pytestArgs` default `[]`,
  `timeoutSec` default 600, `loadWorkers` default 0). `runScoutFn` stays an optional
  injectable dependency for tests but the default is the real `runScout`.
  Return `{ roundsRun, candidates }` using what runScout returns (read it).
- `triage`: delete the unused `all` variable. Use `store.flakyCandidates(nightId)`
  sorted by failures/runs descending, take `maxFixes`, return their nodeIds; also
  `store.upsertFlake(nightId, nodeId, "confirmed")` is NOT needed (scout already did).
- `report`: write `runs/<nightId>-morning-report.md` with a table of every flake in
  `store.listFlakes(nightId)` (nodeId, status, failed k of n), start and finish time,
  rounds run, and the log file name. Create `runsDir` if missing.
  `store.finishNight(nightId, "completed", iso)`.
- Replace every `any` you can with real types (`NightLog`, `FlakeStore`,
  `FlakewardenConfig["targets"][string]`). `log.log(agent, message, data?)` is the
  real NightLog signature: keep `agent` as the first argument.
- `createNightTools` must be exported (tests use it).

## src/workflow/durable.ts
Looks right. Only fix the imports (`import type`, `.ts`) and add the exact
Omega types you use after verifying they are exported from `@future-agi/omega-core`;
if a type is not exported, use `ReturnType`/structural types instead of inventing one.

## src/cli.ts
- Use the real `NightLog` (`new NightLog({...})`, read its constructor) writing to
  `<runsDir>/<nightId>.log`, not a console.log fake.
- `todayId()` must produce `night-YYYYMMDD` in LOCAL time (that is fine already) but
  `--night-id` is what the pull-the-plug test uses to resume the same night.
- Remove the "Dummy runScoutFn" entirely; call `runNight` with the real defaults.
- After `runNight` completes print `night finished: <nightId> <status>`; non-zero
  exit code if the status is not "succeeded". Close the store in a `finally`.
- SIGINT/SIGTERM: just log and `process.exit(130)`/`143` (state is already durable).

## test/durable.test.ts  (rewrite)
1. "runDurable completes and deletes the checkpoint": as in the draft but with node:test.
2. "runDurable resumes from a saved checkpoint and does not redo finished steps":
   run a 3-tool workflow whose tools append to an effects file; make tool "b" throw
   on the first run (so the run ends not-succeeded with checkpoints saved after "a"),
   then run `runDurable` again with a fixed tool "b"; assert tool "a" effect appears
   exactly once and "b" once after the fix, and the checkpoint is deleted at the end.
3. "pull the plug (real SIGKILL)": spawn a CHILD process with
   `spawn(process.execPath, ["test/helpers/crash-child.ts", dbPath, effectsPath])`.
   The child runs a 3-step durable workflow through `runDurable` against a real SQLite
   store; its step "b" appends "b-started" to the effects file and then waits forever
   (a long `setTimeout`) so the parent can kill it. The parent polls the effects file
   until it contains "b-started", then `child.kill("SIGKILL")`, waits for exit
   (signal === "SIGKILL"), then spawns the child again with a third argument
   `resume` which makes step "b" finish immediately. Assert: after the second run exits
   with code 0, effects contain "a" exactly once, "b-started" once or twice (at-least-once is
   allowed for the in-flight step and the test must say so in a comment), "b-done" once,
   "c" once, and the store has no checkpoint left. No stubs: write
   `test/helpers/crash-child.ts` for real, using `openStore`, `checkpointSaver`, `runDurable`.

## test/night.test.ts  (rewrite)
Real test of the whole workflow with an injected `runScoutFn` that records a flaky
candidate into a temp store (no pytest needed), then assert: the morning report file
exists and lists that flake, `store.getNight(nightId).status` is "completed",
and the night log file has a line containing "morning report written".
Plus an integration test gated on `process.env.FLAKEWARDEN_TEST_PYTHON` that runs the
real Scout for 2 rounds on `test/fixtures/sample-repo` through `runNight`.

## Finish
Run `node --test "test/**/*.test.ts"` yourself. Everything must pass (the real-pytest
tests may be skipped). Fix failures until green. Reply with the exact pass/fail counts.
