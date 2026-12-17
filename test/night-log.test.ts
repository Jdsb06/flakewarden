import { NightLog, formatLocalIso } from "../src/log/night-log.ts";
import { openStore } from "../src/state/store.ts";
import * as os from "node:os";
import * as fs from "node:fs";
import * as path from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";

test("NightLog line format and fsync, redacts secrets", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nightlog-"));
  const secret = "SEKRIT";
  process.env.GEMINI_API_KEY = secret;
  const log = new NightLog({ runsDir: tmp, nightId: "n", now: () => new Date("2026-12-21T02:14:05+05:30"), utcOffsetMinutes: 330 });
  log.log("scout", `safe; bad: ${secret}`, { foo: 1 });
  const lines = fs.readFileSync(path.join(tmp, "n.log"), "utf8").split("\n");
  assert(lines[0].includes("2026-12-21T02:14:05+05:30 [scout] safe; bad: [redacted]"));
  process.env.GEMINI_API_KEY = "";
});

test("formatLocalIso handles negative offsets", () => {
  assert.equal(formatLocalIso(new Date("2026-12-21T02:14:05Z"), -300), "2026-12-20T21:14:05-05:00");
});

test("NightLog with store.records addEvent", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nightlog-store-"));
  const store = openStore(path.join(tmp, "s.db"));
  store.startNight({ id: "nid", target: "tgt", commitSha: "sha", startedAt: "ts" });
  const log = new NightLog({ runsDir: tmp, nightId: "nid", store });
  log.log("someagent", "msg1");
  const events = store.listEvents("nid");
  assert(events.some(e => e.message.includes("msg1") && e.kind === "log"));
  store.close();
});
