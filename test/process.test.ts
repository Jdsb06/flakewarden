import { runCommand } from '../src/scout/process.ts';
import { startCpuLoad } from '../src/scout/load.ts';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { test } from 'node:test';

// runCommand exit code
// create a script that exits with code 7
const node = process.execPath;
const cwd = process.cwd();

test('runCommand exit code', async () => {
    const script = '-e';
    const args = ['process.exit(7)'];
    const result = await runCommand({
        cmd: node,
        args: [script, ...args],
        cwd,
        env: {},
        timeoutSec: 3,
    });
    assert.equal(result.exitCode, 7);
    assert.equal(result.timedOut, false);
});

test('runCommand timeout kills process', async () => {
    const script = '-e';
    const args = ['setTimeout(()=>{}, 60000)'];
    const result = await runCommand({
        cmd: node,
        args: [script, ...args],
        cwd,
        env: {},
        timeoutSec: 1,
    });
    assert.equal(result.timedOut, true);
    // exitCode may be null or code (on some platforms); signal should be SIGKILL or null
});

test('runCommand streams to file', async () => {
    const outPath = join(cwd, 'tmp_run_command_output.txt');
    try {
        if (existsSync(outPath)) unlinkSync(outPath);
        const script = '-e';
        const args = ['console.log(42)'];
        const result = await runCommand({
            cmd: node,
            args: [script, ...args],
            cwd,
            env: {},
            timeoutSec: 2,
            stdoutPath: outPath
        });
        assert.equal(result.exitCode, 0);
        assert(existsSync(outPath));
        const data = readFileSync(outPath, 'utf8');
        assert(/42/.test(data));
    } finally {
        if (existsSync(outPath)) unlinkSync(outPath);
    }
});

test('startCpuLoad starts workers and stop() cleans up', async () => {
    const loader = startCpuLoad(2);
    assert(loader && typeof loader.stop === 'function');
    await loader.stop();
});
