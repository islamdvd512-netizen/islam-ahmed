import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Script } from '../enforcement';

/** Runs a generated script directly. The background service already has administrator rights. */
export async function runDirect(script: Script): Promise<void> {
  if (process.env.STEADFAST_DRY_RUN === '1') {
    console.log(`[dry run] would run:\n${script.body}`);
    return;
  }
  const dir = await mkdtemp(join(tmpdir(), 'steadfast-'));
  const windows = script.platform === 'win32';
  const file = join(dir, windows ? 'apply.ps1' : 'apply.sh');
  try {
    await writeFile(file, script.body, { mode: 0o600 });
    const [command, args] = windows
      ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file]]
      : ['/bin/sh', [file]];
    await new Promise<void>((resolve, reject) => {
      execFile(command, args, { windowsHide: true, timeout: 120_000 }, (error, _stdout, stderr) => {
        if (error) reject(new Error(String(stderr || error.message).trim()));
        else resolve();
      });
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Runs a read-only check and returns what it printed. */
export function runProbe(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 30_000, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      if (error && !stdout) reject(error);
      else resolve(String(stdout));
    });
  });
}
