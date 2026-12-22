import * as fs from "node:fs";
import * as path from "node:path";
import { execGit } from "./git.ts";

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
  startPoint?: string;
}): FixWorktree {
  const { repoDir, workDir, flakeSlug, startPoint } = opts;
  const slug = sanitizeSlug(flakeSlug);
  const branch = `flakewarden/${slug}`;
  const dir = path.join(workDir, slug);

  // Ensure workDir exists
  fs.mkdirSync(workDir, { recursive: true });

  // Get base commit from startPoint (for night branch tip) or HEAD
  const baseCommit = startPoint
    ? execGit(["-C", repoDir, "rev-parse", startPoint]).trim()
    : execGit(["-C", repoDir, "rev-parse", "HEAD"]).trim();

  // Reuse the worktree a killed run left at this location.
  if (fs.existsSync(path.join(dir, ".git"))) {
    const current = execGit(["-C", dir, "branch", "--show-current"]).trim();
    if (current === branch || current.startsWith(`${branch}-`)) {
      return { dir, branch: current, baseCommit };
    }
  }

  // Another night may own the branch name already; never share or move it.
  const exists = (name: string): boolean => {
    try {
      execGit(["-C", repoDir, "rev-parse", "--verify", "--quiet", `refs/heads/${name}`], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  };
  let free = branch;
  for (let n = 2; exists(free); n++) free = `${branch}-${n}`;

  // Throws on failure: the fixer must never run in a directory that is not there.
  const startRef = startPoint ?? "HEAD";
  execGit(["-C", repoDir, "worktree", "add", "-b", free, dir, startRef], { stdio: "pipe" });

  return { dir, branch: free, baseCommit };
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
    diff = execGit(["-C", dir, "diff", baseCommit]);
  } catch {
    // No diff or not a git repo
  }

  // Get untracked files
  let untracked: string[] = [];
  try {
    const status = execGit(
      ["-C", dir, "ls-files", "--others", "--exclude-standard"]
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
    const status = execGit(["-C", dir, "status", "--porcelain"]).trim();
    if (!status) {
      // Nothing to commit - this is acceptable for mock workflows
      return;
    }
  } catch {
    // ignore
  }
  
  try {
    execGit(["-C", dir, "add", "-A"]);
    execGit(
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
      ]
    );
  } catch {
    // Nothing to commit or commit failed - acceptable for empty worktrees
  }
}

/**
 * Everything in the user's own checkout that a fixing agent must not change:
 * the checked-out branch, every branch but flakewarden's, and the working tree.
 */
export function checkoutState(repoDir: string): string {
  try {
    const head = execGit(["-C", repoDir, "rev-parse", "--abbrev-ref", "HEAD"]);
    const branches = execGit(["-C", repoDir, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads"])
      .split("\n")
      .filter((line) => !line.startsWith("refs/heads/flakewarden/"))
      .join("\n");
    return `${head}${branches}\n${execGit(["-C", repoDir, "status", "--porcelain"])}`;
  } catch {
    return ""; // not a git repository: nothing to compare
  }
}

/** A test id as a safe branch and file name: runs of other characters become one "-". */
export function sanitizeSlug(s: string): string {
  return s.split(/[^a-zA-Z0-9_]+/u).filter(Boolean).join("-");
}
