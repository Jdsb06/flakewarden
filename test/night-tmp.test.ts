import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { useNightTmpDir } from "../src/night-tmp.ts";

test("each night's child processes get their own temporary directory", () => {
  const base = mkdtempSync(join(tmpdir(), "fw-tmp-"));
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, FLAKEWARDEN_TMP_BASE: base };
    const childTmp = () =>
      execFileSync(process.execPath, ["-e", "process.stdout.write(require('node:os').tmpdir())"], {
        env,
        encoding: "utf8",
      });

    const first = useNightTmpDir("night-1", env);
    assert.equal(childTmp(), first);
    const second = useNightTmpDir("night 2/x", env);
    assert.equal(childTmp(), second);
    assert.notEqual(first, second);
    assert.equal(second, join(base, "flakewarden-night-2-x"));
    assert.equal(useNightTmpDir("night-1", env), first, "a resumed night reuses its directory");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
