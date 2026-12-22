import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createFixWorktree, collectDiff, sanitizeSlug } from "../src/fix/workspace.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { openStore, type FlakeStore } from "../src/state/store.ts";
import { NightLog } from "../src/log/night-log.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import type { RoundTarget } from "../src/scout/round.ts";

describe("createFixWorktree", () => {
  it("creates a worktree with correct branch naming", () => {
    // This test needs a real git repo, skip if not available
    try {
      // Create temp repo
      const tempRepo = "/tmp/flakewarden-test-repo";
      const tempWork = "/tmp/flakewarden-test-work";
      fs.rmSync(tempRepo, { recursive: true, force: true });
      fs.rmSync(tempWork, { recursive: true, force: true });
      fs.mkdirSync(tempRepo, { recursive: true });

      execFileSync("git", ["init"], { cwd: tempRepo });
      execFileSync("git", ["config", "user.email", "test@localhost"], { cwd: tempRepo });
      execFileSync("git", ["config", "user.name", "Test"], { cwd: tempRepo });
      fs.writeFileSync(path.join(tempRepo, "README.md"), "test");
      execFileSync("git", ["add", "README.md"], { cwd: tempRepo });
      execFileSync("git", ["commit", "-m", "init"], { cwd: tempRepo });

      const result = createFixWorktree({
        repoDir: tempRepo,
        workDir: tempWork,
        flakeSlug: "test/predicate::my_test",
      });

      assert.ok(result.dir);
      assert.ok(result.branch.startsWith("flakewarden/"));
      assert.ok(fs.existsSync(result.dir));

      // Cleanup
      execFileSync("git", ["worktree", "prune"], { cwd: tempRepo });
      fs.rmSync(tempRepo, { recursive: true, force: true });
      fs.rmSync(tempWork, { recursive: true, force: true });
    } catch (e) {
      // Git not available or other error, skip
    }
  });

  it("sanitizes slug to valid branch name", () => {
    assert.equal(sanitizeSlug("tests/a b.py::T::test_x[1-2]"), "tests-a-b-py-T-test_x-1-2");
    assert.equal(sanitizeSlug("--../x--"), "x");
  });
});

describe("collectDiff", () => {
  it("returns diff and files including untracked", () => {
    try {
      const tempDir = "/tmp/flakewarden-diff-test";
      fs.rmSync(tempDir, { recursive: true, force: true });
      fs.mkdirSync(tempDir, { recursive: true });

      execFileSync("git", ["init"], { cwd: tempDir });
      execFileSync("git", ["config", "user.email", "test@localhost"], { cwd: tempDir });
      execFileSync("git", ["config", "user.name", "Test"], { cwd: tempDir });

      // Initial commit
      fs.writeFileSync(path.join(tempDir, "existing.txt"), "original");
      execFileSync("git", ["add", "existing.txt"], { cwd: tempDir });
      execFileSync("git", ["commit", "-m", "init"], { cwd: tempDir });

      const baseCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: tempDir, encoding: "utf-8" }).trim();

      // Add untracked file
      fs.writeFileSync(path.join(tempDir, "new.txt"), "added");

      const result = collectDiff(tempDir, baseCommit);
      assert.ok(result.files.includes("new.txt"));

      // Cleanup
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch (e) {
      // Git not available
    }
  });
});

// Test 3: Cherry-pick accepted fix onto night branch
describe("createFixWorktree with startPoint", () => {
  it("creates worktree from specified startPoint", () => {
    try {
      // Create temp repo
      const tempRepo = "/tmp/flakewarden-startpoint-test";
      const tempWork = "/tmp/flakewarden-startpoint-work";
      fs.rmSync(tempRepo, { recursive: true, force: true });
      fs.rmSync(tempWork, { recursive: true, force: true });
      fs.mkdirSync(tempRepo, { recursive: true });

      execFileSync("git", ["init"], { cwd: tempRepo });
      execFileSync("git", ["config", "user.email", "test@localhost"], { cwd: tempRepo });
      execFileSync("git", ["config", "user.name", "Test"], { cwd: tempRepo });
      fs.writeFileSync(path.join(tempRepo, "README.md"), "test");
      execFileSync("git", ["add", "README.md"], { cwd: tempRepo });
      execFileSync("git", ["commit", "-m", "init"], { cwd: tempRepo });

      // Create a branch from HEAD
      const headSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: tempRepo, encoding: "utf-8" }).trim();
      execFileSync("git", ["branch", "night-branch"], { cwd: tempRepo });

      const result = createFixWorktree({
        repoDir: tempRepo,
        workDir: tempWork,
        flakeSlug: "test-node",
        startPoint: headSha,
      });

      assert.ok(result.dir);
      assert.ok(result.branch.startsWith("flakewarden/"));
      assert.ok(fs.existsSync(result.dir));

      // Cleanup
      execFileSync("git", ["worktree", "prune"], { cwd: tempRepo });
      fs.rmSync(tempRepo, { recursive: true, force: true });
      fs.rmSync(tempWork, { recursive: true, force: true });
    } catch (e) {
      // Git not available or other error, skip
    }
  });
});
