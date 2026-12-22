import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Give this night's test runs their own temporary directory. Test suites that use
 * a fixed name under it (knack's `knack_temp`) otherwise delete each other's files
 * when two nights run on one machine. A resumed night gets the same directory.
 */
export function useNightTmpDir(nightId: string, env: NodeJS.ProcessEnv = process.env): string {
  const base = env.FLAKEWARDEN_TMP_BASE ?? tmpdir();
  env.FLAKEWARDEN_TMP_BASE = base;
  const dir = join(base, `flakewarden-${nightId.replaceAll(/[^A-Za-z0-9_-]+/g, "-")}`);
  mkdirSync(dir, { recursive: true });
  env.TMPDIR = dir;
  return dir;
}
