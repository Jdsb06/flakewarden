import { spawn } from 'node:child_process';

export function startCpuLoad(workers: number): { stop(): Promise<void> } {
    const children: ReturnType<typeof spawn>[] = [];
    let stopped = false;
    for (let i = 0; i < workers; ++i) {
        const child = spawn(process.execPath, ['-e', 'for(;;){}'], {
            detached: false,
            stdio: 'ignore'
        });
        children.push(child);
    }
    async function stop() {
        if (stopped) return;
        stopped = true;
        for (const child of children) {
            try {
                child.kill('SIGKILL');
            } catch (e) { }
        }
        await Promise.all(children.map(child => {
            return new Promise<void>(resolve => {
                child.once('exit', () => resolve());
                child.kill('SIGKILL');
            });
        }));
    }
    return { stop };
}
