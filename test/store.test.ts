import { openStore } from "../src/state/store.ts";
import type { FlakeStatus, TestOutcome } from "../src/state/store.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

function tempPath(suffix: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flakewarden-test-"));
  return path.join(dir, suffix);
}

test("database keep data after reopen", () => {
  const dbPath = tempPath("state.db");
  let store = openStore(dbPath);
  store.startNight({ id: "night1", target: "t1", commitSha: "sha1", startedAt: "A" });
  store.finishNight("night1", "completed", "B");
  store.close();
  store = openStore(dbPath);
  const night = store.getNight("night1");
  assert.ok(night);
  assert.strictEqual(night.commit_sha, "sha1");
  store.close();
});

test("recordRound idempotency, no outcome dup", () => {
  const dbPath = tempPath("rr.db");
  const store = openStore(dbPath);
  store.startNight({ id: "n", target: "t", commitSha: "s", startedAt: "A" });
  const outcomes: TestOutcome[] = [
    { nodeId: "N1", outcome: "passed", durationSec: 1 },
    { nodeId: "N2", outcome: "failed", durationSec: 2, message: "fail" },
  ];
  const first = store.recordRound("n", {
    roundNo: 1,
    seed: 123,
    mode: "std",
    exitCode: 0,
    startedAt: "a",
    finishedAt: "b",
    outcomes,
  });
  assert.strictEqual(first, true);
  const again = store.recordRound("n", {
    roundNo: 1,
    seed: 999,
    mode: "zzz",
    exitCode: 1,
    startedAt: "c",
    finishedAt: "d",
    outcomes,
  });
  assert.strictEqual(again, false); // not duplicated
  store.close();
});

test("transaction rollback leaves nothing on error", () => {
  const dbPath = tempPath("tr.db");
  const store = openStore(dbPath);
  store.startNight({ id: "n", target: "t", commitSha: "s", startedAt: "a" });
  assert.throws(() => {
    store.recordRound("n", {
      roundNo: 1,
      seed: 1,
      mode: "boom",
      exitCode: 42,
      startedAt: "aa",
      finishedAt: "bb",
      // Duplicate nodeId inside same round violates (round_id, node_id) PRIMARY KEY
      outcomes: [
        { nodeId: "x", outcome: "passed", durationSec: 1 },
        { nodeId: "x", outcome: "failed", durationSec: 1 },
      ],
    });
  });
  // should not exist
  assert.deepStrictEqual(store.completedRoundNumbers("n"), []);
  store.close();
});

test("flakyCandidates uses classify", () => {
  const dbPath = tempPath("fc.db");
  const store = openStore(dbPath);
  store.startNight({ id: "n", target: "t", commitSha: "s", startedAt: "start" });
  store.recordRound("n", {
    roundNo: 1,
    seed: 1,
    mode: "m",
    exitCode: 0,
    startedAt: "a",
    finishedAt: "b",
    outcomes: [
      { nodeId: "a", outcome: "passed", durationSec: 1 },
      { nodeId: "b", outcome: "passed", durationSec: 1 },
    ],
  });
  store.recordRound("n", {
    roundNo: 2,
    seed: 2,
    mode: "m",
    exitCode: 1,
    startedAt: "c",
    finishedAt: "d",
    outcomes: [
      { nodeId: "a", outcome: "failed", durationSec: 2 },
      { nodeId: "b", outcome: "passed", durationSec: 3 },
    ],
  });
  const cand = store.flakyCandidates("n");
  assert.strictEqual(cand.length, 1);
  assert.strictEqual(cand[0].nodeId, "a");
  store.close();
});

test("illegal flake transitions throw", () => {
  const dbPath = tempPath("flake.db");
  const store = openStore(dbPath);
  store.startNight({ id: "N", target: "T", commitSha: "1", startedAt: "t" });
  store.upsertFlake("N", "n1", "confirmed");
  assert.throws(() => store.transitionFlake("N", "n1", "confirmed", "accepted" as FlakeStatus)); // not allowed
  assert.throws(() => store.transitionFlake("N", "n1", "verifying", "fixing")); // not allowed (current status is confirmed, not verifying)
  assert.doesNotThrow(() => store.transitionFlake("N", "n1", "confirmed", "diagnosing"));
  store.close();
});
