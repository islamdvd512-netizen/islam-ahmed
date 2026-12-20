import type { Platform } from '../../shared/types';
import type { DnsProvider } from '../providers';
import { linuxDisableScript, linuxEnableScript } from './linux';
import { macDisableScript, macEnableScript } from './macos';
import { windowsDisableScript, windowsEnableScript } from './windows';

export interface Script {
  platform: Platform;
  body: string;
}

export function isSupported(platform: string): platform is Platform {
  return platform === 'win32' || platform === 'darwin' || platform === 'linux';
}

export function buildEnableScript(platform: Platform, provider: DnsProvider, blockedSites: readonly string[] = []): Script {
  const body = platform === 'win32' ? windowsEnableScript(provider, blockedSites)
    : platform === 'darwin' ? macEnableScript(provider, blockedSites)
    : linuxEnableScript(provider, blockedSites);
  return { platform, body };
}

export function buildDisableScript(platform: Platform): Script {
  const body = platform === 'win32' ? windowsDisableScript()
    : platform === 'darwin' ? macDisableScript()
    : linuxDisableScript();
  return { platform, body };
}
