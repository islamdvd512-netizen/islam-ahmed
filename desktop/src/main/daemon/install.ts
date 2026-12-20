import type { Platform } from '../../shared/types';
import type { Script } from '../enforcement';
import { sh } from '../enforcement/macos';
import { psString } from '../enforcement/windows';
import { LINUX_UNIT, MAC_LABEL, MAC_PLIST, TASK_NAME, TASK_PATH } from './paths';

/**
 * Scripts that install and remove the background service. They run with administrator rights:
 * paths are always quoted for their language, and no other input reaches them.
 */

export interface InstallOptions {
  /** The app's executable (Electron). It runs the service script as plain Node. */
  exe: string;
  /** The compiled daemon.js. */
  script: string;
  /** The app's current settings, copied in when the service has none yet. */
  migrateFrom?: string;
}

function xml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** A path as one argument in a systemd ExecStart line. */
function systemdArg(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%').replace(/\$/g, '$$$$')}"`;
}

/** A path inside double quotes in a .cmd file. */
function cmdArg(value: string): string {
  if (value.includes('"')) throw new Error('A path may not contain a double quote.');
  return `"${value.replace(/%/g, '%%')}"`;
}

function windowsInstall(o: InstallOptions): string {
  const launcher = ['@echo off', 'set ELECTRON_RUN_AS_NODE=1', `${cmdArg(o.exe)} ${cmdArg(o.script)}`];
  return `$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:ProgramData 'Steadfast'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
# Only SYSTEM (S-1-5-18) and Administrators (S-1-5-32-544) may read or change the service's files.
icacls $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
$settings = Join-Path $dir 'settings.json'
${o.migrateFrom ? `if (-not (Test-Path -LiteralPath $settings)) { Copy-Item -LiteralPath ${psString(o.migrateFrom)} -Destination $settings }` : '# Nothing to migrate.'}
$launcher = Join-Path $dir 'run-service.cmd'
Set-Content -Path $launcher -Encoding ASCII -Value @(${launcher.map(psString).join(', ')})

# A task that runs as SYSTEM at startup and every 5 minutes (if it isn't running), and restarts on failure.
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ('/d /c "' + $launcher + '"')
$triggers = @(
  (New-ScheduledTaskTrigger -AtStartup),
  (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5))
)
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$taskSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable \`
  -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName ${psString(TASK_NAME)} -TaskPath ${psString(TASK_PATH)} -Action $action -Trigger $triggers \`
  -Principal $principal -Settings $taskSettings -Force | Out-Null
Start-ScheduledTask -TaskName ${psString(TASK_NAME)} -TaskPath ${psString(TASK_PATH)}
`;
}

function windowsRemove(): string {
  // Files first: removing the task can end the service's own process.
  return `$ErrorActionPreference = 'SilentlyContinue'
Remove-Item -LiteralPath (Join-Path $env:ProgramData 'Steadfast') -Recurse -Force
Unregister-ScheduledTask -TaskName ${psString(TASK_NAME)} -TaskPath ${psString(TASK_PATH)} -Confirm:$false
`;
}

const MAC_DIR = '/Library/Application Support/Steadfast';

function macInstall(o: InstallOptions): string {
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${MAC_LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${xml(o.exe)}</string><string>${xml(o.script)}</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>ELECTRON_RUN_AS_NODE</key><string>1</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardErrorPath</key><string>${xml(MAC_DIR)}/daemon.log</string>
</dict>
</plist>`;
  return `#!/bin/sh
set -e
mkdir -p ${sh(MAC_DIR)}
chown root:wheel ${sh(MAC_DIR)}
chmod 700 ${sh(MAC_DIR)}
${o.migrateFrom ? `[ -e ${sh(`${MAC_DIR}/settings.json`)} ] || cp ${sh(o.migrateFrom)} ${sh(`${MAC_DIR}/settings.json`)}` : ': nothing to migrate'}
chmod 600 ${sh(`${MAC_DIR}/settings.json`)} 2>/dev/null || true
cat > ${sh(MAC_PLIST)} <<'STEADFAST_PLIST'
${plist}
STEADFAST_PLIST
chown root:wheel ${sh(MAC_PLIST)}
chmod 644 ${sh(MAC_PLIST)}
launchctl bootout system ${sh(MAC_PLIST)} 2>/dev/null || true
launchctl bootstrap system ${sh(MAC_PLIST)}
`;
}

function macRemove(): string {
  return `#!/bin/sh
rm -rf ${sh(MAC_DIR)}
rm -f ${sh(MAC_PLIST)}
launchctl bootout system/${MAC_LABEL} 2>/dev/null || true
`;
}

const LINUX_DIR = '/var/lib/steadfast';

function linuxInstall(o: InstallOptions): string {
  const unit = `[Unit]
Description=Steadfast background protection
After=network-online.target

[Service]
Environment=ELECTRON_RUN_AS_NODE=1
ExecStart=${systemdArg(o.exe)} ${systemdArg(o.script)}
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target`;
  return `#!/bin/sh
set -e
mkdir -p ${sh(LINUX_DIR)}
chmod 700 ${sh(LINUX_DIR)}
${o.migrateFrom ? `[ -e ${sh(`${LINUX_DIR}/settings.json`)} ] || cp ${sh(o.migrateFrom)} ${sh(`${LINUX_DIR}/settings.json`)}` : ': nothing to migrate'}
chmod 600 ${sh(`${LINUX_DIR}/settings.json`)} 2>/dev/null || true
cat > ${sh(LINUX_UNIT)} <<'STEADFAST_UNIT'
${unit}
STEADFAST_UNIT
systemctl daemon-reload
systemctl enable --now steadfast.service
`;
}

function linuxRemove(): string {
  return `#!/bin/sh
rm -rf ${sh(LINUX_DIR)}
systemctl disable steadfast.service 2>/dev/null || true
rm -f ${sh(LINUX_UNIT)}
systemctl daemon-reload || true
systemctl stop steadfast.service 2>/dev/null || true
`;
}

export function buildInstallScript(platform: Platform, options: InstallOptions): Script {
  const body = platform === 'win32' ? windowsInstall(options) : platform === 'darwin' ? macInstall(options) : linuxInstall(options);
  return { platform, body };
}

export function buildRemoveScript(platform: Platform): Script {
  const body = platform === 'win32' ? windowsRemove() : platform === 'darwin' ? macRemove() : linuxRemove();
  return { platform, body };
}
