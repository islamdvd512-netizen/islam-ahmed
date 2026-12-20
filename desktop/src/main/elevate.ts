import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as sudo from '@vscode/sudo-prompt';
import type { Script } from './enforcement';

/**
 * Runs a generated script with administrator rights. The OS shows its own password or
 * permission prompt. The script goes to a private temporary folder and is deleted afterwards.
 */
export async function runElevated(script: Script): Promise<void> {
  if (process.env.STEADFAST_DRY_RUN === '1') {
    console.log(`[dry run] would run as administrator:\n${script.body}`);
    return;
  }
  const dir = await mkdtemp(join(tmpdir(), 'steadfast-'));
  const windows = script.platform === 'win32';
  const file = join(dir, windows ? 'apply.ps1' : 'apply.sh');
  try {
    await writeFile(file, script.body, { mode: 0o600 });
    const command = windows
      ? `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${file}"`
      : `/bin/sh "${file}"`;
    await new Promise<void>((resolve, reject) => {
      sudo.exec(command, { name: 'Steadfast' }, (error, _stdout, stderr) => {
        if (error) reject(new Error(String(stderr || error.message).trim() || 'Permission was not given.'));
        else resolve();
      });
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The runner the app uses for administrator actions. */
export const elevatedRunner = runElevated;
