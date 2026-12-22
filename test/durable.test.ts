import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { openStore } from "../src/state/store.ts";

const child = path.join(import.meta.dirname, "helpers", "crash-child.ts");
const lines = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : []);
const count = (all: string[], name: string) => all.filter((l) => l === name).length;

test("pull the plug: after a real SIGKILL, finished steps are not redone", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fw-crash-"));
  const db = path.join(dir, "state.db");
  const effects = path.join(dir, "effects.txt");

  const first = spawn(process.execPath, [child, db, effects], { stdio: "ignore" });
  const deadline = Date.now() + 30_000;
  while (!lines(effects).includes("b-started")) {
    assert.ok(Date.now() < deadline && first.exitCode === null, "step b never started");
    await sleep(50);
  }
  first.kill("SIGKILL");
  const [, signal] = await once(first, "exit");
  assert.equal(signal, "SIGKILL");

  const second = spawn(process.execPath, [child, db, effects, "resume"], { stdio: "ignore" });
  const [code] = await once(second, "exit");
  assert.equal(code, 0);

  const all = lines(effects);
  assert.equal(count(all, "a"), 1, "the finished step must not run again");
  // At-least-once: the step that was in flight when the process died runs again.
  assert.equal(count(all, "b-started"), 2);
  assert.equal(count(all, "b-done"), 1);
  assert.equal(count(all, "c"), 1);

  const store = openStore(db);
  assert.equal(store.loadCheckpoint("crash"), undefined);
  store.close();
});
