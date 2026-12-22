import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { pullRequestText, writePullRequest } from "../src/report/pull-request.ts";
import { openStore } from "../src/state/store.ts";

test("pullRequestText returns null when no accepted flakes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flakewarden-pr-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const runsDir = path.join(tmpDir, "runs");
  
  try {
    const store = openStore(dbPath);
    const nightId = "test-night";
    store.startNight({ id: nightId, target: "/repo", commitSha: "abc123", startedAt: "2026-01-01T00:00:00Z" });
    
    const result = pullRequestText({
      nightId,
      runsDir,
      repoDir: "/repo",
      flakes: store.listFlakes(nightId),
      store,
    });
    
    assert.equal(result, null, "should return null when no accepted flakes");
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("pullRequestText generates correct markdown for accepted flakes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flakewarden-pr-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const runsDir = path.join(tmpDir, "runs");
  const nightId = "test-night";
  
  try {
    const store = openStore(dbPath);
    
    // Setup night
    store.startNight({ id: nightId, target: "/repo", commitSha: "abc123", startedAt: "2026-01-01T00:00:00Z" });
    
    // Record some rounds with flaky behavior
    store.recordRound(nightId, {
      roundNo: 1,
      seed: 1,
      mode: "std",
      exitCode: 0,
      startedAt: "2026-01-01T00:00:00Z",
      finishedAt: "2026-01-01T00:01:00Z",
      outcomes: [
        { nodeId: "test_a", outcome: "passed", durationSec: 1 },
        { nodeId: "test_b", outcome: "passed", durationSec: 1 },
      ],
    });
    
    store.recordRound(nightId, {
      roundNo: 2,
      seed: 2,
      mode: "std",
      exitCode: 1,
      startedAt: "2026-01-01T00:01:00Z",
      finishedAt: "2026-01-01T00:02:00Z",
      outcomes: [
        { nodeId: "test_a", outcome: "failed", durationSec: 2, message: "failed" },
        { nodeId: "test_b", outcome: "passed", durationSec: 1 },
      ],
    });
    
    store.recordRound(nightId, {
      roundNo: 3,
      seed: 3,
      mode: "std",
      exitCode: 0,
      startedAt: "2026-01-01T00:02:00Z",
      finishedAt: "2026-01-01T00:03:00Z",
      outcomes: [
        { nodeId: "test_a", outcome: "passed", durationSec: 1 },
        { nodeId: "test_b", outcome: "passed", durationSec: 1 },
      ],
    });
    
    // Create accepted flake with evidence (direct fix)
    store.upsertFlake(nightId, "test_a", "accepted", {
      attempts: 1,
      evidence_json: JSON.stringify({
        verify: { runs: 300, failures: 0, fullSuiteOk: true },
        diffStat: { files: 1, added: 5, removed: 2 },
        branch: "flakewarden/fix-test_a",
      }),
    });
    
    // Create needs-human flake
    store.upsertFlake(nightId, "test_b", "needs-human", {
      attempts: 2,
      evidence_json: JSON.stringify({
        diagnosis: { cause: "timing issue" },
        reason: "Could not find a stable fix",
      }),
    });
    
    // Create patches directory with a patch file
    const patchesDir = path.join(runsDir, nightId, "patches");
    fs.mkdirSync(patchesDir, { recursive: true });
    fs.writeFileSync(path.join(patchesDir, "test_a.patch"), "diff --git a/test.py b/test.py\n...", "utf-8");
    
    const markdown = pullRequestText({
      nightId,
      runsDir,
      repoDir: "/repo",
      flakes: store.listFlakes(nightId),
      store,
    });
    
    assert.ok(markdown, "should generate markdown when there are accepted flakes");
    assert.match(markdown, /# Automated Flaky Test Fixes/);
    assert.match(markdown, /test_a/);
    assert.match(markdown, /git.*merge --no-ff/);
    assert.match(markdown, /Fixes requiring manual review/);
    assert.match(markdown, /test_b/);
    // Verify table has data from store: 1 failure in 3 rounds for test_a
    assert.match(markdown, /1\/3/);
    // Verify verification shows 0/300 failures
    assert.match(markdown, /0\/300 failures/);
    // Verify patches note
    assert.match(markdown, /runs\/test-night\/patches\//);
    
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("pullRequestText uses preVerification for cured-by-earlier-change", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flakewarden-pr-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const runsDir = path.join(tmpDir, "runs");
  const nightId = "test-night-cured";
  
  try {
    const store = openStore(dbPath);
    
    store.startNight({ id: nightId, target: "/repo", commitSha: "abc123", startedAt: "2026-01-01T00:00:00Z" });
    
    store.recordRound(nightId, {
      roundNo: 1,
      seed: 1,
      mode: "std",
      exitCode: 1,
      startedAt: "2026-01-01T00:00:00Z",
      finishedAt: "2026-01-01T00:01:00Z",
      outcomes: [
        { nodeId: "test_x", outcome: "failed", durationSec: 2, message: "failed" },
      ],
    });
    
    // Create accepted flake cured by earlier change (preVerification, not verify)
    store.upsertFlake(nightId, "test_x", "accepted", {
      attempts: 0,
      evidence_json: JSON.stringify({
        coveredBy: "test_a",
        preVerification: { runs: 300, failures: 0, fullSuiteOk: true },
      }),
    });
    
    const markdown = pullRequestText({
      nightId,
      runsDir,
      repoDir: "/repo",
      flakes: store.listFlakes(nightId),
      store,
    });
    
    assert.ok(markdown, "should generate markdown");
    assert.match(markdown, /change for test_a/);
    assert.match(markdown, /0\/300 failures/);
    
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("pullRequestText shows '-' when verification data missing", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flakewarden-pr-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const runsDir = path.join(tmpDir, "runs");
  const nightId = "test-night-no-verify";
  
  try {
    const store = openStore(dbPath);
    
    store.startNight({ id: nightId, target: "/repo", commitSha: "abc123", startedAt: "2026-01-01T00:00:00Z" });
    
    store.recordRound(nightId, {
      roundNo: 1,
      seed: 1,
      mode: "std",
      exitCode: 0,
      startedAt: "2026-01-01T00:00:00Z",
      finishedAt: "2026-01-01T00:01:00Z",
      outcomes: [
        { nodeId: "test_y", outcome: "passed", durationSec: 1 },
      ],
    });
    
    // Create accepted flake without verification data
    store.upsertFlake(nightId, "test_y", "accepted", {
      attempts: 1,
      evidence_json: JSON.stringify({
        branch: "flakewarden/fix-test_y",
      }),
    });
    
    // Create patches directory
    const patchesDir = path.join(runsDir, nightId, "patches");
    fs.mkdirSync(patchesDir, { recursive: true });
    fs.writeFileSync(path.join(patchesDir, "test_y.patch"), "diff --git a/test.py b/test.py\n...", "utf-8");
    
    const markdown = pullRequestText({
      nightId,
      runsDir,
      repoDir: "/repo",
      flakes: store.listFlakes(nightId),
      store,
    });
    
    assert.ok(markdown, "should generate markdown");
    // Should show "-" for missing verification
    assert.match(markdown, /\| - \|/);
    
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("writePullRequest creates file when accepted flakes exist", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flakewarden-pr-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const runsDir = path.join(tmpDir, "runs");
  const nightId = "test-night-write";
  
  try {
    const store = openStore(dbPath);
    
    store.startNight({ id: nightId, target: "/repo", commitSha: "abc123", startedAt: "2026-01-01T00:00:00Z" });
    store.upsertFlake(nightId, "test_z", "accepted", {
      attempts: 1,
      evidence_json: JSON.stringify({
        verify: { runs: 300, failures: 0, fullSuiteOk: true },
      }),
    });
    
    // Record at least one round for history
    store.recordRound(nightId, {
      roundNo: 1,
      seed: 1,
      mode: "std",
      exitCode: 0,
      startedAt: "2026-01-01T00:00:00Z",
      finishedAt: "2026-01-01T00:01:00Z",
      outcomes: [{ nodeId: "test_z", outcome: "passed", durationSec: 1 }],
    });
    
    const patchesDir = path.join(runsDir, nightId, "patches");
    fs.mkdirSync(patchesDir, { recursive: true });
    fs.writeFileSync(path.join(patchesDir, "test_z.patch"), "diff --git a/test.py b/test.py\n...", "utf-8");
    
    const prPath = writePullRequest({ nightId, runsDir, repoDir: "/repo", store });
    
    assert.ok(prPath, "should return path to pull-request.md");
    assert.ok(fs.existsSync(prPath!), "pull-request.md should exist");
    const content = fs.readFileSync(prPath!, "utf-8");
    assert.match(content, /# Automated Flaky Test Fixes/);
    
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("writePullRequest returns null when no accepted flakes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flakewarden-pr-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const runsDir = path.join(tmpDir, "runs");
  const nightId = "test-night-none";
  
  try {
    const store = openStore(dbPath);
    
    store.startNight({ id: nightId, target: "/repo", commitSha: "abc123", startedAt: "2026-01-01T00:00:00Z" });
    store.upsertFlake(nightId, "test_q", "needs-human", {
      attempts: 2,
      evidence_json: JSON.stringify({ reason: "Could not fix" }),
    });
    
    const prPath = writePullRequest({ nightId, runsDir, repoDir: "/repo", store });
    
    assert.equal(prPath, null, "should return null when no accepted flakes");
    
    store.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
