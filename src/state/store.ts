import { DatabaseSync } from "node:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";
import { classify } from "../scout/stats.ts";
import type { TestOutcome } from "../scout/reportlog.ts";

export type { TestOutcome };

export type FlakeStatus =
  | "confirmed"
  | "diagnosing"
  | "diagnosed"
  | "fixing"
  | "verifying"
  | "accepted"
  | "needs-human";

export interface NightRow {
  id: string;
  target: string;
  commit_sha: string;
  status: string;
  started_at: string;
  finished_at: string | null;
}

export interface ScoutRoundRow {
  id: number;
  night_id: string;
  round_no: number;
  seed: number;
  mode: string;
  exit_code: number;
  started_at: string;
  finished_at: string;
}

export interface CheckpointRow {
  key: string;
  json: string;
  updated_at: string;
}

export interface FlakeRow {
  night_id: string;
  node_id: string;
  status: FlakeStatus;
  cause?: string;
  attempts: number;
  evidence_json?: string;
  updated_at: string;
}

export interface EventRow {
  id: number;
  night_id: string;
  ts: string;
  agent: string;
  kind: string;
  message: string;
  data_json?: string;
}

export interface FlakeStore {
  startNight(args: { id: string; target: string; commitSha: string; startedAt: string }): void;
  getNight(id: string): NightRow | undefined;
  finishNight(id: string, status: string, finishedAt: string): void;
  recordRound(
    nightId: string,
    args: {
      roundNo: number;
      seed: number;
      mode: string;
      exitCode: number;
      startedAt: string;
      finishedAt: string;
      outcomes: TestOutcome[];
    }
  ): boolean;
  completedRoundNumbers(nightId: string): number[];
  historyFor(nightId: string, nodeId: string): Array<TestOutcome["outcome"]>;
  nodeIds(nightId: string): string[];
  flakyCandidates(nightId: string): Array<{ nodeId: string; runs: number; failures: number }>;
  upsertFlake(nightId: string, nodeId: string, status: FlakeStatus, fields?: Partial<FlakeRow>): void;
  getFlake(nightId: string, nodeId: string): FlakeRow | undefined;
  listFlakes(nightId: string, status?: FlakeStatus): FlakeRow[];
  transitionFlake(
    nightId: string,
    nodeId: string,
    from: FlakeStatus,
    to: FlakeStatus,
    fields?: Partial<FlakeRow>
  ): void;
  saveCheckpoint(key: string, value: unknown): void;
  loadCheckpoint<T = unknown>(key: string): T | undefined;
  deleteCheckpoint(key: string): void;
  addEvent(
    nightId: string,
    args: { ts: string; agent: string; kind: string; message: string; data?: unknown }
  ): void;
  listEvents(nightId: string): EventRow[];
  close(): void;
}

export function openStore(dbPath: string): FlakeStore {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);

  db.exec("PRAGMA journal_mode=WAL;");
  db.exec("PRAGMA synchronous=FULL;");
  db.exec("PRAGMA foreign_keys=ON;");
  db.exec("PRAGMA busy_timeout=10000;");

  db.exec(`CREATE TABLE IF NOT EXISTS nights (
    id TEXT PRIMARY KEY,
    target TEXT NOT NULL,
    commit_sha TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS scout_rounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    night_id TEXT NOT NULL REFERENCES nights(id),
    round_no INTEGER NOT NULL,
    seed INTEGER NOT NULL,
    mode TEXT NOT NULL,
    exit_code INTEGER NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT NOT NULL,
    UNIQUE(night_id, round_no)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS test_outcomes (
    round_id INTEGER NOT NULL REFERENCES scout_rounds(id),
    node_id TEXT NOT NULL,
    outcome TEXT NOT NULL,
    duration_sec REAL NOT NULL,
    message TEXT,
    PRIMARY KEY(round_id, node_id)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS flakes (
    night_id TEXT NOT NULL REFERENCES nights(id),
    node_id TEXT NOT NULL,
    status TEXT NOT NULL,
    cause TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    evidence_json TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(night_id, node_id)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS checkpoints (
    key TEXT PRIMARY KEY,
    json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    night_id TEXT NOT NULL,
    ts TEXT NOT NULL,
    agent TEXT NOT NULL,
    kind TEXT NOT NULL,
    message TEXT NOT NULL,
    data_json TEXT
  )`);

  function transact<T>(fn: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const val = fn();
      db.exec("COMMIT");
      return val;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }

  function startNight({ id, target, commitSha, startedAt }: { id: string; target: string; commitSha: string; startedAt: string }): void {
    try {
      db.prepare("INSERT INTO nights (id, target, commit_sha, status, started_at) VALUES (?, ?, ?, ?, ?)").run(id, target, commitSha, "active", startedAt);
    } catch (e: unknown) {
      if (e instanceof Error && e.message.includes("UNIQUE constraint failed")) {
        return;
      }
      throw e;
    }
  }

  function getNight(id: string): NightRow | undefined {
    return db.prepare("SELECT * FROM nights WHERE id = ?").get(id) as NightRow | undefined;
  }

  function finishNight(id: string, status: string, finishedAt: string): void {
    db.prepare("UPDATE nights SET status = ?, finished_at = ? WHERE id = ?").run(status, finishedAt, id);
  }

  function recordRound(
    nightId: string,
    args: { roundNo: number; seed: number; mode: string; exitCode: number; startedAt: string; finishedAt: string; outcomes: TestOutcome[] }
  ): boolean {
    return transact(() => {
      const exist = db.prepare("SELECT id FROM scout_rounds WHERE night_id = ? AND round_no = ?").get(nightId, args.roundNo);
      if (exist) return false;
      const roundStmt = db.prepare("INSERT INTO scout_rounds (night_id, round_no, seed, mode, exit_code, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
      roundStmt.run(nightId, args.roundNo, args.seed, args.mode, args.exitCode, args.startedAt, args.finishedAt);
      const roundRow = db.prepare("SELECT id FROM scout_rounds WHERE night_id = ? AND round_no = ?").get(nightId, args.roundNo) as { id: number };
      const outcomeStmt = db.prepare("INSERT INTO test_outcomes (round_id, node_id, outcome, duration_sec, message) VALUES (?, ?, ?, ?, ?)");
      for (const o of args.outcomes) {
        outcomeStmt.run(roundRow.id, o.nodeId, o.outcome, o.durationSec, o.message ?? null);
      }
      return true;
    });
  }

  function completedRoundNumbers(nightId: string): number[] {
    const rows = db.prepare("SELECT round_no FROM scout_rounds WHERE night_id = ? ORDER BY round_no ASC").all(nightId) as Array<{ round_no: number }>;
    return rows.map((r) => r.round_no);
  }

  function historyFor(nightId: string, nodeId: string): Array<TestOutcome["outcome"]> {
    const q = db.prepare("SELECT o.outcome FROM test_outcomes o JOIN scout_rounds r ON o.round_id = r.id WHERE r.night_id = ? AND o.node_id = ? ORDER BY r.round_no ASC");
    const rows = q.all(nightId, nodeId) as Array<{ outcome: TestOutcome["outcome"] }>;
    return rows.map((r) => r.outcome);
  }

  function nodeIds(nightId: string): string[] {
    const q = db.prepare("SELECT DISTINCT o.node_id FROM test_outcomes o JOIN scout_rounds r ON o.round_id = r.id WHERE r.night_id = ?");
    const rows = q.all(nightId) as Array<{ node_id: string }>;
    return rows.map((r) => r.node_id);
  }

  function flakyCandidates(nightId: string): Array<{ nodeId: string; runs: number; failures: number }> {
    const ids = nodeIds(nightId);
    const out: Array<{ nodeId: string; runs: number; failures: number }> = [];
    for (const nodeId of ids) {
      const history = historyFor(nightId, nodeId);
      if (classify(history) === "flaky") {
        const runs = history.length;
        const failures = history.filter((x) => x === "failed" || x === "error").length;
        out.push({ nodeId, runs, failures });
      }
    }
    return out;
  }

  function writeFlake(nightId: string, nodeId: string, status: FlakeStatus, fields?: Partial<FlakeRow>): void {
    const f = fields ?? {};
    const exist = db.prepare("SELECT * FROM flakes WHERE night_id = ? AND node_id = ?").get(nightId, nodeId) as FlakeRow | undefined;
    const n = new Date().toISOString();
    if (exist) {
      db.prepare("UPDATE flakes SET status = ?, cause = ?, attempts = ?, evidence_json = ?, updated_at = ? WHERE night_id = ? AND node_id = ?").run(
        status,
        f.cause ?? exist.cause ?? null,
        f.attempts ?? exist.attempts,
        f.evidence_json ?? exist.evidence_json ?? null,
        n,
        nightId,
        nodeId
      );
    } else {
      db.prepare("INSERT INTO flakes (night_id, node_id, status, cause, attempts, evidence_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
        nightId,
        nodeId,
        status,
        f.cause ?? null,
        f.attempts ?? 0,
        f.evidence_json ?? null,
        n
      );
    }
  }

  function upsertFlake(nightId: string, nodeId: string, status: FlakeStatus, fields?: Partial<FlakeRow>): void {
    transact(() => {
      writeFlake(nightId, nodeId, status, fields);
    });
  }

  function getFlake(nightId: string, nodeId: string): FlakeRow | undefined {
    return db.prepare("SELECT * FROM flakes WHERE night_id = ? AND node_id = ?").get(nightId, nodeId) as FlakeRow | undefined;
  }

  function listFlakes(nightId: string, status?: FlakeStatus): FlakeRow[] {
    if (status) {
      return db.prepare("SELECT * FROM flakes WHERE night_id = ? AND status = ?").all(nightId, status) as FlakeRow[];
    }
    return db.prepare("SELECT * FROM flakes WHERE night_id = ?").all(nightId) as FlakeRow[];
  }

  function transitionFlake(
    nightId: string,
    nodeId: string,
    from: FlakeStatus,
    to: FlakeStatus,
    fields?: Partial<FlakeRow>
  ): void {
    const allowed: Record<FlakeStatus, FlakeStatus[]> = {
      confirmed: ["diagnosing", "needs-human"],
      diagnosing: ["diagnosed", "needs-human"],
      diagnosed: ["fixing", "needs-human"],
      fixing: ["verifying", "accepted", "needs-human"],
      verifying: ["fixing", "accepted", "needs-human"],
      accepted: [],
      "needs-human": [],
    };
    transact(() => {
      const cur = getFlake(nightId, nodeId);
      if (!cur) throw new Error(`No flake for node ${nodeId}`);
      if (cur.status !== from) {
        throw new Error(`wrong current flake status for ${nodeId}: got '${cur.status}', expected '${from}'`);
      }
      if (!allowed[from].includes(to)) {
        throw new Error(`Transition from ${from} to ${to} not allowed.`);
      }
      writeFlake(nightId, nodeId, to, fields);
    });
  }

  function saveCheckpoint(key: string, value: unknown): void {
    const json = JSON.stringify(value);
    db.prepare("INSERT INTO checkpoints (key, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at").run(
      key,
      json,
      new Date().toISOString()
    );
  }

  function loadCheckpoint<T = unknown>(key: string): T | undefined {
    const r = db.prepare("SELECT json FROM checkpoints WHERE key = ?").get(key) as CheckpointRow | undefined;
    if (!r) return undefined;
    return JSON.parse(r.json) as T;
  }

  function deleteCheckpoint(key: string): void {
    db.prepare("DELETE FROM checkpoints WHERE key = ?").run(key);
  }

  function addEvent(
    nightId: string,
    { ts, agent, kind, message, data }: { ts: string; agent: string; kind: string; message: string; data?: unknown }
  ): void {
    db.prepare("INSERT INTO events (night_id, ts, agent, kind, message, data_json) VALUES (?, ?, ?, ?, ?, ?)").run(
      nightId,
      ts,
      agent,
      kind,
      message,
      data !== undefined ? JSON.stringify(data) : null
    );
  }

  function listEvents(nightId: string): EventRow[] {
    return db.prepare("SELECT * FROM events WHERE night_id = ?").all(nightId) as EventRow[];
  }

  function close(): void {
    db.close();
  }

  return {
    startNight,
    getNight,
    finishNight,
    recordRound,
    completedRoundNumbers,
    historyFor,
    nodeIds,
    flakyCandidates,
    upsertFlake,
    getFlake,
    listFlakes,
    transitionFlake,
    saveCheckpoint,
    loadCheckpoint,
    deleteCheckpoint,
    addEvent,
    listEvents,
    close,
  };
}
