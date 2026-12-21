/**
 * End-to-end check of the background service on a real machine (CI runners have admin rights):
 * install it for real, turn protection on through it, check the lock, then remove everything.
 * Run after `npm run build`. Changes system settings: only for disposable machines.
 */
const { execFileSync } = require('node:child_process');
const { existsSync, mkdtempSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { buildInstallScript, buildRemoveScript } = require('../dist/main/daemon/install.js');
const { daemonPaths, MAC_PLIST, LINUX_UNIT } = require('../dist/main/daemon/paths.js');
const { DaemonClient } = require('../dist/main/daemon/protocol.js');

const platform = process.platform;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed = true;
}

function runAsAdmin(script) {
  const file = join(mkdtempSync(join(tmpdir(), 'sf-e2e-')), platform === 'win32' ? 'install.ps1' : 'install.sh');
  writeFileSync(file, script.body);
  if (platform === 'win32') execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file], { stdio: 'inherit' });
  else execFileSync('sudo', ['sh', file], { stdio: 'inherit' });
}

function showLogs() {
  const paths = daemonPaths(platform, process.env);
  try {
    if (platform === 'win32') {
      console.log(execFileSync('powershell.exe', ['-NoProfile', '-Command',
        "Get-ScheduledTask -TaskPath '\\Steadfast\\' | Get-ScheduledTaskInfo | Format-List; Get-Content (Join-Path $env:ProgramData 'Steadfast\\events.jsonl')"], { encoding: 'utf8' }));
    } else if (platform === 'darwin') {
      console.log(execFileSync('sudo', ['sh', '-c', `cat '${paths.dataDir}/daemon.log' '${paths.eventsFile}'; launchctl print system/app.steadfast.daemon | head -40`], { encoding: 'utf8' }));
    } else {
      console.log(execFileSync('sudo', ['sh', '-c', `journalctl -u steadfast --no-pager | tail -40; cat '${paths.eventsFile}'`], { encoding: 'utf8' }));
    }
  } catch (e) { console.log(String(e.stdout || e.message)); }
}

(async () => {
  const exe = require('electron');
  const script = resolve(__dirname, '../dist/main/daemon/daemon.js');
  const paths = daemonPaths(platform, process.env);
  const client = new DaemonClient(paths.endpoint);

  runAsAdmin(buildInstallScript(platform, { exe, script }));
  let running = false;
  for (let i = 0; i < 60 && !running; i++) { running = await client.isRunning(); if (!running) await sleep(1000); }
  check('background service starts and answers', running);
  if (!running) { showLogs(); process.exit(1); }

  let state = await client.getState();
  check('it runs in service mode', state.background.mode === 'service');

  const on = await client.enableProtection('cleanbrowsing-family');
  check('turns protection on (no password prompt)', on.ok, on.ok ? '' : on.error);
  if (!on.ok) {
    // Without protection on, the lock checks below would prove nothing. Clean up and stop.
    showLogs();
    runAsAdmin(buildRemoveScript(platform));
    process.exit(1);
  }
  const health = await client.checkHealth();
  const problems = health.state.health ? health.state.health.problems : [];
  console.log('      health:', JSON.stringify(problems));
  check('nothing fixable is missing after turning it on', !problems.some((p) => p.fixable));

  check('sets a partner lock', (await client.setLock({ mode: 'partner', newPartnerCode: 'ci-partner-1' })).ok);
  const blocked = await client.disableProtection('wrong-code');
  check('a wrong code is refused', !blocked.ok && blocked.code === 'wrong-code');
  const noRemove = await client.removeService();
  check('removal is refused without the code', !noRemove.ok && noRemove.code === 'code-required');
  check('still running after refused attempts', await client.isRunning());

  const off = await client.disableProtection('ci-partner-1');
  check('the right code turns protection off', off.ok, off.ok ? '' : off.error);
  const removed = await client.removeService();
  check('removal is allowed once protection is off', removed.ok, removed.ok ? '' : removed.error);

  let gone = false;
  for (let i = 0; i < 30 && !gone; i++) { await sleep(1000); gone = !(await client.isRunning()); }
  check('the service stops after removal', gone);
  await sleep(2000);
  check('its data folder is removed', !existsSync(paths.dataDir));
  if (platform === 'darwin') check('the LaunchDaemon is removed', !existsSync(MAC_PLIST));
  if (platform === 'linux') check('the systemd unit is removed', !existsSync(LINUX_UNIT));
  if (platform === 'win32') {
    const task = execFileSync('powershell.exe', ['-NoProfile', '-Command', "@(Get-ScheduledTask -TaskPath '\\Steadfast\\' -ErrorAction SilentlyContinue).Count"], { encoding: 'utf8' }).trim();
    check('the scheduled task is removed', task === '0', `tasks: ${task}`);
  }

  if (failed) { showLogs(); process.exit(1); }
  console.log('All background-service checks passed.');
})().catch((e) => { console.error(e); showLogs(); process.exit(1); });
