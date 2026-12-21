import { seedFor, modeFor, runScout, type ScoutDeps } from '../src/scout/scout.ts';
import { runRound, type RoundTarget } from '../src/scout/round.ts';
import { openStore } from '../src/state/store.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { join } from 'node:path';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

// Utility to make a temp runs dir and store
function makeTempStore() {
    const dir = mkdtempSync(join(tmpdir(), 'scout-test-store-'));
    const dbPath = join(dir, 'tester.db');
    const store = openStore(dbPath);
    return { store, dir, dbPath };
}

test('seedFor deterministic and unique', () => {
    const s1 = seedFor('nightA', 1);
    const s2 = seedFor('nightA', 2);
    const s3 = seedFor('nightB', 1);
    assert.equal(seedFor('nightA', 1), s1);
    assert.notEqual(s1, s2);
    assert.notEqual(s1, s3);
});

test('modeFor works as spec', () => {
    assert.equal(modeFor(3), 'load');
    assert.equal(modeFor(6), 'load');
    assert.equal(modeFor(1), 'shuffle');
    assert.equal(modeFor(5), 'shuffle');
});

test('runScout with flaky candidate, NEW FLAKE log, and confirmed flake in store', async () => {
    const { store, dir: workDir } = makeTempStore();
    const nightId = 'flake-test-night';
    store.startNight({ id: nightId, target: 'pytest', commitSha: 'deadbeef', startedAt: new Date().toISOString() });
    let logLines: string[] = [];
    const log = { log: (_agent, msg, _data) => logLines.push(msg) };
    // Fake runRoundFn: passes round 1, fails on round 2 (nodeId 't1')
    let roundCalls = 0;
    async function fakeRunRoundFn({ roundNo, workDir }) {
        roundCalls++;
        return {
            roundNo, seed: seedFor(nightId, roundNo), mode: modeFor(roundNo),
            exitCode: 0, timedOut: false,
            startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(),
            outcomes: roundNo === 2 ? [{ outcome: 'failed', nodeId: 't1', durationSec: 1 }] : [{ outcome: 'passed', nodeId: 't1', durationSec: 1 }],
        };
    }
    // Mark round 1 as completed before first run
    store.recordRound(nightId, {
        roundNo: 1,
        seed: seedFor(nightId, 1),
        mode: modeFor(1),
        exitCode: 0,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        outcomes: [{ outcome: 'passed', nodeId: 't1', durationSec: 1 }]
    });
    // Run: should only call for round 2
    const deadline = new Date(Date.now() + 50000);
    let deps: ScoutDeps = {
        store, log, nightId, target: {}, workDir, maxRounds: 2, deadline, runRoundFn: fakeRunRoundFn
    };
    const res = await runScout(deps);
    // Should only call for round 2
    assert.equal(roundCalls, 1);
    // t1 should be a candidate and a flake row
    const cands = res.candidates.map(c => c.nodeId);
    assert(cands.includes('t1'));
    const flakeRow = store.getFlake(nightId, 't1');
    assert(flakeRow && flakeRow.status === 'confirmed');
    // The log file should contain the "NEW FLAKE" line
    assert(logLines.some(l => l.includes('NEW FLAKE')));
});

test('runScout does not re-run completed rounds', async () => {
    const { store, dir: workDir } = makeTempStore();
    const nightId = 'rerun-skip-night';
    store.startNight({ id: nightId, target: 'pytest', commitSha: 'deadbeef', startedAt: new Date().toISOString() });
    let log = { log: () => {} };
    // Fake: mark all rounds as completed
    store.recordRound(nightId, {
        roundNo: 1, seed: 1, mode: 'shuffle', exitCode: 0, startedAt: '', finishedAt: '', outcomes: []
    });
    store.recordRound(nightId, {
        roundNo: 2, seed: 2, mode: 'shuffle', exitCode: 0, startedAt: '', finishedAt: '', outcomes: []
    });
    let runRoundCount = 0;
    async function neverCallRunRound() { runRoundCount++; throw new Error('Should not be called'); }
    const deadline = new Date(Date.now() + 20000);
    let deps: ScoutDeps = {
        store, log, nightId, target: {}, workDir, maxRounds: 2, deadline, runRoundFn: neverCallRunRound
    };
    await runScout(deps);
    assert.equal(runRoundCount, 0);
});

test('runScout skips if deadline expired', async () => {
    const { store, dir: workDir } = makeTempStore();
    const nightId = 'expired-deadline-night';
    store.startNight({ id: nightId, target: 'pytest', commitSha: 'deadbeef', startedAt: new Date().toISOString() });
    let log = { log: () => {} };
    let runCalls = 0;
    async function fakeRunRound() { runCalls++; return { outcomes: [], exitCode: 0, timedOut: false, startedAt:'', finishedAt:'', roundNo: 1, seed: 1, mode: 'shuffle' }; }
    const deadline = new Date(Date.now() - 10);
    let deps: ScoutDeps = {
        store, log, nightId, target: {}, workDir, maxRounds: 1, deadline, runRoundFn: fakeRunRound
    };
    await runScout(deps);
    assert.equal(runCalls, 0);
});

test('runScout records empty rounds, but they yield no candidates', async () => {
    const { store, dir: workDir } = makeTempStore();
    const nightId = 'empty-round-night';
    store.startNight({ id: nightId, target: 'pytest', commitSha: 'deadbeef', startedAt: new Date().toISOString() });
    let logLines: string[] = [];
    const log = { log: (_agent, msg, _data) => logLines.push(msg) };
    async function emptyRunRound({ roundNo }) {
        return {
            roundNo, seed: 1, mode: 'shuffle', exitCode: 0, startedAt:'', finishedAt:'', timedOut:true, outcomes: []
        };
    }
    const deadline = new Date(Date.now() + 80000);
    let deps: ScoutDeps = {
        store, log, nightId, target: {}, workDir, maxRounds: 2, deadline, runRoundFn: emptyRunRound
    };
    const res = await runScout(deps);
    // Should be no candidates
    assert.deepEqual(res.candidates, []);
    // And log from empty round
    assert(logLines.some(l => l.includes('EMPTY ROUND')));
});

test('runRound integration (real Python, skips if !FLAKEWARDEN_TEST_PYTHON)', async (t) => {
    if (!process.env.FLAKEWARDEN_TEST_PYTHON) return t.skip();
    const python = process.env.FLAKEWARDEN_TEST_PYTHON;
    const repoDir = join('test','fixtures','sample-repo');
    const workDir = mkdtempSync(join(tmpdir(), 'scout-tmp-'));
    const store = openStore(join(workDir, 'db.sqlite'));
    const nightId = 'integration-night';
    store.startNight({ id: nightId, target: 'pytest', commitSha: 'deadbeef', startedAt: new Date().toISOString() });
    try {
        const target: RoundTarget = {
            repoDir,
            python,
            pytestArgs: [],
            timeoutSec: 10,
            loadWorkers: 2,
        };
        for (const mode of ['shuffle','load'] as const) {
            const seed = seedFor('demo', 1);
            const res = await runRound({ target, roundNo: 1, seed, mode, workDir });
            assert.ok(Array.isArray(res.outcomes));
            assert.ok(typeof res.exitCode === 'number');
        }
    } finally {
        rmSync(workDir, { recursive: true, force: true });
    }
});
