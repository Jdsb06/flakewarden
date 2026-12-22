import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

let resolved: string | undefined;

/** Absolute path of git, looked up once, so later PATH changes cannot swap the program. */
function gitBinary(): string {
  if (resolved) return resolved;
  const name = process.platform === "win32" ? "git.exe" : "git";
  resolved = (process.env.PATH ?? "")
    .split(delimiter)
    .filter((dir) => isAbsolute(dir))
    .map((dir) => join(dir, name))
    .find((candidate) => existsSync(candidate));
  if (!resolved) throw new Error("git was not found on PATH");
  return resolved;
}

/** Run git and return its stdout; throws on any failure. */
export function execGit(args: string[]): string {
  const result = spawnSync(gitBinary(), args, { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed with exit code ${result.status}: ${result.stderr.trim()}`);
  }
  return result.stdout;
}
