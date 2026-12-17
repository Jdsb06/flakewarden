import { loadConfig } from "../src/config.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";

test("loadConfig passes and returns correct structure", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cfg-"));
  const configPath = path.join(tmp, "flakewarden.config.json");
  fs.writeFileSync(configPath, JSON.stringify({
    sonar: { organization: "foo", projectKey: "bar", region: "eu" },
    omega: { model: "baz" },
    paths: { runsDir: "runs", stateDir: "state" }
  }));
  const cfg = loadConfig(configPath);
  assert(cfg.sonar.organization === "foo");
  assert(cfg.sonar.region === "eu");
  assert(cfg.omega.model === "baz");
  assert(cfg.paths.runsDir === "runs");
});

test("loadConfig fails on missing and invalid fields", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cfgerr-"));
  const invalidCases = [
    {},
    { sonar: {}, omega: {}, paths: {} },
    { sonar: { organization: "", projectKey: "x", region: "eu" }, omega: { model: "m" }, paths: { runsDir: "runs", stateDir: "state" } },
    { sonar: { organization: "t", projectKey: "x", region: "jp" }, omega: { model: "m" }, paths: { runsDir: "runs", stateDir: "state" } },
    { sonar: { organization: "t", projectKey: "", region: "eu" }, omega: { model: "m" }, paths: { runsDir: "", stateDir: "state" } },
    { sonar: { organization: "t", projectKey: "y", region: "eu" }, omega: { model: "" }, paths: { runsDir: "runs", stateDir: "" } }
  ];
  for (const [i, obj] of invalidCases.entries()) {
    const configPath = path.join(tmp, `fail_${i}.json`);
    fs.writeFileSync(configPath, JSON.stringify(obj));
    assert.throws(() => loadConfig(configPath));
  }
});
