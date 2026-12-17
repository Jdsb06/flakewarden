import * as fs from "node:fs";
import * as path from "node:path";
import type { FlakeStore } from "../state/store.ts";

const REDACT_ENV_VARS = [
  "GEMINI_API_KEY",
  "SONAR_TOKEN",
  "TIRION_VORTEX_TOKEN",
  "OPENROUTER_API_KEY",
];

function redactSecrets(message: string): string {
  for (const key of REDACT_ENV_VARS) {
    const value = process.env[key];
    if (value && value.length > 0) {
      message = message.split(value).join("[redacted]");
    }
  }
  return message;
}

/** ISO-8601 timestamp with seconds precision and an explicit UTC offset, e.g. 2026-12-21T02:14:05+05:30. */
export function formatLocalIso(date: Date, offsetMinutes: number = -date.getTimezoneOffset()): string {
  const shifted = new Date(date.getTime() + offsetMinutes * 60_000);
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${shifted.toISOString().slice(0, 19)}${sign}${hh}:${mm}`;
}

export class NightLog {
  private runsDir: string;
  private nightId: string;
  private store?: FlakeStore;
  private now: () => Date;
  private logPath: string;
  private utcOffsetMinutes?: number;

  constructor({
    runsDir,
    nightId,
    store,
    now,
    utcOffsetMinutes,
  }: {
    runsDir: string;
    nightId: string;
    store?: FlakeStore;
    now?: () => Date;
    utcOffsetMinutes?: number;
  }) {
    this.runsDir = runsDir;
    this.nightId = nightId;
    this.store = store;
    this.now = now || (() => new Date());
    this.utcOffsetMinutes = utcOffsetMinutes;
    this.logPath = path.join(this.runsDir, `${this.nightId}.log`);
  }

  log(agent: string, message: string, data?: object) {
    const now = this.now();
    const ts = formatLocalIso(now, this.utcOffsetMinutes ?? -now.getTimezoneOffset());
    const msg = redactSecrets(message);
    const line = `${ts} [${agent}] ${msg}`;
    fs.mkdirSync(path.dirname(this.logPath), { recursive: true });
    const fd = fs.openSync(this.logPath, "a");
    try {
      fs.writeSync(fd, line + "\n");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    process.stdout.write(line + "\n");
    if (this.store) {
      this.store.addEvent(this.nightId, {
        ts,
        agent,
        kind: "log",
        message: msg,
        data,
      });
    }
  }
}
