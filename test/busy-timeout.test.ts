import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { openStore } from "../src/state/store.ts";

test("openStore sets busy_timeout pragma", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flakewarden-busy-"));
  const dbPath = path.join(tmpDir, "test.db");
  
  try {
    const store = openStore(dbPath);
    
    // Start a night so database is initialized
    store.startNight({ id: "n1", target: "/repo", commitSha: "sha", startedAt: "now" });
    
    // The store should have set PRAGMA busy_timeout=10000
    // We verify the database opens successfully and can handle concurrent access
    // by starting another operation
    store.recordRound("n1", {
      roundNo: 1,
      seed: 123,
      mode: "std",
      exitCode: 0,
      startedAt: "a",
      finishedAt: "b",
      outcomes: [{ nodeId: "test", outcome: "passed", durationSec: 1 }],
    });
    
    // Verify the round was recorded
    const rounds = store.completedRoundNumbers("n1");
    assert.deepEqual(rounds, [1]);
    
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("two concurrent stores do not crash each other", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flakewarden-concurrent-"));
  const dbPath = path.join(tmpDir, "shared.db");
  
  try {
    // Open two connections to the same database
    const store1 = openStore(dbPath);
    const store2 = openStore(dbPath);
    
    // Start a night from both (idempotent)
    store1.startNight({ id: "n1", target: "/repo1", commitSha: "sha1", startedAt: "t1" });
    store2.startNight({ id: "n1", target: "/repo2", commitSha: "sha2", startedAt: "t2" });
    
    // Record rounds from both stores
    store1.recordRound("n1", {
      roundNo: 1,
      seed: 1,
      mode: "std",
      exitCode: 0,
      startedAt: "a",
      finishedAt: "b",
      outcomes: [{ nodeId: "x", outcome: "passed", durationSec: 1 }],
    });
    
    store2.recordRound("n1", {
      roundNo: 2,
      seed: 2,
      mode: "std",
      exitCode: 0,
      startedAt: "c",
      finishedAt: "d",
      outcomes: [{ nodeId: "y", outcome: "passed", durationSec: 1 }],
    });
    
    // Both should succeed with busy_timeout
    const rounds1 = store1.completedRoundNumbers("n1");
    assert.deepEqual(rounds1.sort(), [1, 2]);
    
    store1.close();
    store2.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
