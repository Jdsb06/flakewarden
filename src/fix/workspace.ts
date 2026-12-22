import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

export interface FixWorktree {
  dir: string;
  branch: string;
  baseCommit: string;
}

/**
 * Create or reuse a git worktree for fixing a flake.
 * The branch is named flakewarden/<slug> and points to HEAD.
 * Idempotent: if the directory already is that worktree, reuse it.
 */
export function createFixWorktree(opts: {
  repoDir: string;
  workDir: string;
  flakeSlug: string;
}): FixWorktree {
  const { repoDir, workDir, flakeSlug } = opts;
  const slug = sanitizeSlug(flakeSlug);
  const branch = `flakewarden/${slug}`;
  const dir = path.join(workDir, slug);

  // Ensure workDir exists
  fs.mkdirSync(workDir, { recursive: true });

  // Get current HEAD commit
  const baseCommit = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], {
    encoding: "utf-8",
  }).trim();

  // Check if worktree already exists at this location
  if (fs.existsSync(dir)) {
    try {
      const wtInfo = execFileSync("git", ["-C", dir, "branch", "--show-current"], {
        encoding: "utf-8",
      }).trim();
      if (wtInfo === branch) {
        // Already the correct worktree; reuse it
        return { dir, branch, baseCommit };
      }
    } catch {
      // Not a git repo; fall through to create
    }
  }

  // Create the worktree
  // `-b` creates branch if needed; if branch exists, add refuses unless we check
  try {
    // Try creating new branch
    execFileSync(
      "git",
      ["-C", repoDir, "worktree", "add", "-b", branch, dir, "HEAD"],
      { encoding: "utf-8" }
    );
  } catch (e: unknown) {
    const err = e as { message?: string };
    // If branch exists, try without -b
    if (err.message?.includes("already exists")) {
      // Branch exists; just add worktree pointing to it
      try {
        execFileSync("git", ["-C", repoDir, "worktree", "add", dir, branch], {
          encoding: "utf-8",
        });
      } catch {
        // Worktree might also exist; check path
        const existing = execFileSync(
          "git",
          ["-C", repoDir, "worktree", "list", "--porcelain"],
          { encoding: "utf-8" }
        );
        const lines = existing.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (lines[i]?.startsWith("Worktree ") && lines[i]?.includes(dir)) {
            // Already exists; good
            break;
          }
        }
      }
    } else {
      throw e;
    }
  }

  return { dir, branch, baseCommit };
}

/**
 * Collect the diff from a worktree against base commit.
 * Includes untracked files.
 */
export function collectDiff(
  dir: string,
  baseCommit: string
): { diff: string; files: string[] } {
  // Get tracked diff
  let diff = "";
  try {
    diff = execFileSync("git", ["-C", dir, "diff", baseCommit], {
      encoding: "utf-8",
    });
  } catch {
    // No diff or not a git repo
  }

  // Get untracked files
  let untracked: string[] = [];
  try {
    const status = execFileSync(
      "git",
      ["-C", dir, "ls-files", "--others", "--exclude-standard"],
      { encoding: "utf-8" }
    );
    untracked = status
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
  } catch {
    // ignore
  }

  // Include untracked files in diff representation
  const files: string[] = [];
  const diffLines = diff.split("\n");

  // Parse files from diff
  for (const line of diffLines) {
    const match = /^diff --git a\/(.*) b\/(.*)$/.exec(line);
    if (match) {
      files.push(match[2] ?? match[1]);
    }
  }

  // Add untracked files
  for (const f of untracked) {
    if (!files.includes(f)) {
      files.push(f);
      try {
        const content = fs.readFileSync(path.join(dir, f), "utf-8");
        diff += `diff --git a/${f} b/${f}\nnew file mode 100644\nindex 0000000..0000000\n--- /dev/null\n+++ b/${f}\n`;
        const lines = content.split("\n");
        for (const l of lines) {
          diff += `+${l}\n`;
        }
      } catch {
        // binary or unreadable; skip
      }
    }
  }

  return { diff, files };
}

/**
 * Commit changes in worktree with a clear message.
 * Only commits if there are staged changes.
 */
export function commitFix(opts: { dir: string; message: string }): void {
  const { dir, message } = opts;
  try {
    // Check if there are changes to commit
    const status = execFileSync("git", ["-C", dir, "status", "--porcelain"], {
      encoding: "utf-8",
    }).trim();
    if (!status) {
      // Nothing to commit - this is acceptable for mock workflows
      return;
    }
  } catch {
    // ignore
  }
  
  try {
    execFileSync("git", ["-C", dir, "add", "-A"], { encoding: "utf-8" });
    execFileSync(
      "git",
      [
        "-C",
        dir,
        "-c",
        "user.name=flakewarden",
        "-c",
        "user.email=flakewarden@localhost",
        "commit",
        "-m",
        message,
      ],
      { encoding: "utf-8" }
    );
  } catch {
    // Nothing to commit or commit failed - acceptable for empty worktrees
  }
}

function sanitizeSlug(s: string): string {
  // Replace non-alphanumeric with -
  return s.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
}
