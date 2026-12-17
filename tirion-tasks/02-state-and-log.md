# Tirion task 02: durable state store, night log, config loader

Read CLAUDE.md, docs/ARCHITECTURE.md and the existing code in src/ and test/
first, and follow the same conventions (Node >= 22.18 type stripping, erasable
TypeScript only, `.ts` import extensions, node:test, no new dependencies).

The night shift must survive `kill -9` at any moment and resume without redoing
finished work (the hackathon's "pull-the-plug test"). This task builds the
storage that makes that possible.

## 1. `src/state/store.ts` (use the built-in `node:sqlite` `DatabaseSync`)
`openStore(dbPath: string): FlakeStore`. Create parent directories. On open set
`PRAGMA journal_mode=WAL`, `PRAGMA synchronous=FULL`, `PRAGMA foreign_keys=ON`,
and create tables if missing:
- `nights(id TEXT PRIMARY KEY, target TEXT NOT NULL, commit_sha TEXT NOT NULL,
  status TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT)`
- `scout_rounds(id INTEGER PRIMARY KEY, night_id TEXT NOT NULL REFERENCES nights(id),
  round_no INTEGER NOT NULL, seed INTEGER NOT NULL, mode TEXT NOT NULL,
  exit_code INTEGER NOT NULL, started_at TEXT NOT NULL, finished_at TEXT NOT NULL,
  UNIQUE(night_id, round_no))`
- `test_outcomes(round_id INTEGER NOT NULL REFERENCES scout_rounds(id),
  node_id TEXT NOT NULL, outcome TEXT NOT NULL, duration_sec REAL NOT NULL,
  message TEXT, PRIMARY KEY(round_id, node_id))`
- `flakes(night_id TEXT NOT NULL REFERENCES nights(id), node_id TEXT NOT NULL,
  status TEXT NOT NULL, cause TEXT, attempts INTEGER NOT NULL DEFAULT 0,
  evidence_json TEXT, updated_at TEXT NOT NULL, PRIMARY KEY(night_id, node_id))`
- `checkpoints(key TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL)`
- `events(id INTEGER PRIMARY KEY, night_id TEXT NOT NULL, ts TEXT NOT NULL,
  agent TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL, data_json TEXT)`

`FlakeStore` methods (all writes that belong together run in ONE transaction,
`BEGIN IMMEDIATE` / `COMMIT`, `ROLLBACK` on error):
- `startNight({id, target, commitSha, startedAt})` – insert, or return the
  existing night unchanged if the id already exists (idempotent).
- `getNight(id)`, `finishNight(id, status, finishedAt)`.
- `recordRound(nightId, {roundNo, seed, mode, exitCode, startedAt, finishedAt,
  outcomes: TestOutcome[]})` – round row and all its outcomes atomically. If
  that round_no already exists for the night, do nothing and return false;
  otherwise return true. (A round that was killed half-way was never
  committed, so it simply runs again.)
- `completedRoundNumbers(nightId): number[]` sorted ascending.
- `historyFor(nightId, nodeId): Array<TestOutcome["outcome"]>` in round order.
- `nodeIds(nightId): string[]` – every node id seen that night.
- `flakyCandidates(nightId): Array<{nodeId, runs, failures}>` – node ids whose
  history `classify()` (from `src/scout/stats.ts`) calls `"flaky"`; failures
  counts failed + error.
- Flake lifecycle: `upsertFlake(nightId, nodeId, status, fields?)`,
  `getFlake`, `listFlakes(nightId, status?)`, `transitionFlake(nightId, nodeId,
  from, to, fields?)` which throws if the current status is not `from` or the
  transition is not allowed. Statuses and allowed transitions:
  `confirmed -> diagnosing -> diagnosed -> fixing -> verifying -> accepted`,
  `verifying -> fixing` (retry), any non-terminal -> `needs-human`,
  terminal = `accepted`, `needs-human`. Export the status type.
- `saveCheckpoint(key, value: unknown)` / `loadCheckpoint<T>(key): T | undefined`
  / `deleteCheckpoint(key)` (JSON).
- `addEvent(nightId, {ts, agent, kind, message, data?})`, `listEvents(nightId)`.
- `close()`.

## 2. `src/log/night-log.ts`
`class NightLog` constructed with `{ runsDir, nightId, store?, now?: () => Date }`.
`log(agent: string, message: string, data?: object)` appends ONE line to
`<runsDir>/<nightId>.log` in the form
`2026-12-21T02:14:05+05:30 [scout] message` (ISO-8601 with the machine's local
UTC offset, seconds precision), flushes it to disk with fsync before returning,
echoes it to stdout, and, if a store was given, also records it with `addEvent`
(kind `"log"`). Never write secrets: before writing, replace any value of the
environment variables GEMINI_API_KEY, SONAR_TOKEN, TIRION_VORTEX_TOKEN,
OPENROUTER_API_KEY that appears in the message with `[redacted]`.

## 3. `src/config.ts`
`loadConfig(path = "flakewarden.config.json")` reads and validates the JSON
(sonar.organization, sonar.projectKey, sonar.region in {eu, us}, omega.model,
paths.runsDir, paths.stateDir; all non-empty strings) and returns a typed,
frozen object. Throw an Error naming the first invalid field.

## 4. Tests
`test/store.test.ts`, `test/night-log.test.ts`, `test/config.test.ts`, using
temporary directories (`fs.mkdtempSync(os.tmpdir())`). Must include:
- reopening the database file after close keeps all data (simulated restart);
- `recordRound` twice with the same round_no returns false and does not
  duplicate outcomes;
- a transaction that throws half-way leaves nothing behind;
- `flakyCandidates` finds a test that passed in one round and failed in another;
- illegal flake transitions throw;
- the log line format (use a fixed `now`) and secret redaction.

Run `node --test "test/**/*.test.ts"` and make everything pass.
Do not modify docs/, CLAUDE.md, README.md, .env.example, flakewarden.config.json
or tirion-tasks/. Reply with a short summary and the test result.
