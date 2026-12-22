import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openStore } from "../src/state/store.ts";
import { NightLog } from "../src/log/night-log.ts";
import { runNight } from "../src/workflow/night.ts";

function gitRepo(dir: string) {
  writeFileSync(path.join(dir, "file.txt"), "x\n");
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@localhost", ...args]);
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
}

test("a night runs every step and writes the morning report", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-night-"));
  gitRepo(dir);
  const store = openStore(path.join(dir, "state.db"));
  const runsDir = path.join(dir, "runs");
  const log = new NightLog({ runsDir, nightId: "n1", store });
  const result = await runNight({
    store,
    log,
    target: { repoDir: dir, python: "python3", pytestArgs: [], timeoutSec: 60, loadWorkers: 0 },
    nightId: "n1",
    hours: 1,
    maxRounds: 1,
    maxFixes: 2,
    workDir: path.join(dir, "work"),
    runsDir,
    runScoutFn: async () => {
      store.upsertFlake("n1", "tests/test_x.py::test_flaky", "confirmed");
      return { roundsRun: 1, candidates: [] };
    },
  });

  assert.equal(result.status, "succeeded");
  assert.equal(store.getNight("n1")?.status, "completed");
  assert.equal(store.loadCheckpoint("night:n1"), undefined);
  const report = path.join(runsDir, "n1-morning-report.md");
  assert.ok(existsSync(report));
  assert.match(readFileSync(report, "utf8"), /tests\/test_x\.py::test_flaky/);
  assert.match(readFileSync(path.join(runsDir, "n1.log"), "utf8"), /morning report written/);
  store.close();
});
