import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';

export interface RunCommandOptions {
    cmd: string;
    args: string[];
    cwd: string;
    env: NodeJS.ProcessEnv;
    timeoutSec: number;
    stdoutPath?: string;
}

export interface RunCommandResult {
    exitCode: number | null;
    signal: string | null;
    timedOut: boolean;
    durationSec: number;
}

export async function runCommand(opts: RunCommandOptions): Promise<RunCommandResult> {
    const { cmd, args, cwd, env, timeoutSec, stdoutPath } = opts;
    let proc: ReturnType<typeof spawn>;
    let timedOut = false;
    let killed = false;
    const start = Date.now();
    let stdoutStream: any = null;
    return new Promise<RunCommandResult>((resolve) => {
        const childEnv = { ...process.env, ...env };
        proc = spawn(cmd, args, {
            cwd,
            env: childEnv,
            detached: true,
            stdio: [ 'ignore', stdoutPath ? 'pipe' : 'inherit', stdoutPath ? 'pipe' : 'inherit' ]
        });
        if (stdoutPath) {
            stdoutStream = createWriteStream(stdoutPath, { flags: 'a' });
            proc.stdout.pipe(stdoutStream);
            proc.stderr.pipe(stdoutStream);
        }
        const timeout = setTimeout(() => {
            timedOut = true;
            killed = true;
            try {
                // kill entire process group
                process.kill(-proc.pid, 'SIGKILL');
            } catch (e) {}
        }, timeoutSec * 1000);
        proc.on('exit', (code, signal) => {
            clearTimeout(timeout);
            if (stdoutStream) stdoutStream.end();
            resolve({
                exitCode: code,
                signal: signal || (timedOut ? 'SIGKILL' : null),
                timedOut,
                durationSec: (Date.now() - start) / 1000
            });
        });
        proc.on('error', () => {
            clearTimeout(timeout);
            if (stdoutStream) stdoutStream.end();
            resolve({
                exitCode: null,
                signal: 'ERROR',
                timedOut,
                durationSec: (Date.now() - start) / 1000
            });
        });
    });
}
