import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, Notification, shell } from 'electron';
import { detectLang } from '../shared/i18n';
import type { LockChange } from '../shared/types';
import { runElevated } from './elevate';
import { SteadfastService } from './service';
import { SettingsStore } from './store';

/** How often the watchdog checks that protection is still in place. */
const WATCHDOG_MS = 5 * 60 * 1000;

let service: SteadfastService;
let lastAlert = '';

function runProbe(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 30_000, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      // The probes print what they found even when one of their commands fails.
      if (error && !stdout) reject(error);
      else resolve(String(stdout));
    });
  });
}

function showWindow(): void {
  const [win] = BrowserWindow.getAllWindows();
  if (!win) { createWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1040,
    height: 820,
    minWidth: 760,
    minHeight: 600,
    title: service.t('app.name'),
    backgroundColor: '#0f1a1c',
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  // Never navigate inside the app window; never open arbitrary windows.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  void win.loadFile(join(__dirname, '../web/renderer/index.html'));
}

/** Background check. Alerts once per new set of problems, even when the window is closed. */
async function watchdog(): Promise<void> {
  const result = await service.checkHealth();
  const problems = result.state.health?.problems ?? [];
  const key = problems.map((p) => p.message).join('|');
  if (problems.length && key !== lastAlert && Notification.isSupported()) {
    const more = problems.length > 1 ? service.t('notify.more', { count: problems.length - 1 }) : '';
    const note = new Notification({
      title: service.t('notify.title'),
      body: service.t('notify.body', { problem: problems[0].message, more }),
    });
    note.on('click', showWindow);
    note.show();
  }
  lastAlert = key;
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('state:changed');
}

function registerIpc(): void {
  ipcMain.handle('state:get', () => service.getState());
  ipcMain.handle('protection:enable', async (_e, providerId: string) => {
    const result = await service.enableProtection(String(providerId));
    if (result.ok) syncLoginItem(true);
    return result;
  });
  ipcMain.handle('protection:request-disable', () => service.requestDisable());
  ipcMain.handle('protection:cancel-disable', () => service.cancelDisable());
  ipcMain.handle('protection:disable', async (_e, code?: string) => {
    const result = await service.disableProtection(typeof code === 'string' ? code : undefined);
    if (result.ok) syncLoginItem(false);
    return result;
  });
  ipcMain.handle('lock:set', (_e, change: LockChange, code?: string) => service.setLock(change, typeof code === 'string' ? code : undefined));
  ipcMain.handle('streak:reset', (_e, note?: string) => service.resetStreak(note));
  ipcMain.handle('reasons:set', (_e, reasons: string[]) => service.setReasons(reasons));
  ipcMain.handle('sites:set', (_e, sites: string[], code?: string) => service.setBlockedSites(sites, typeof code === 'string' ? code : undefined));
  ipcMain.handle('health:check', () => service.checkHealth());
  ipcMain.handle('language:set', async (_e, language: string) => {
    const result = service.setLanguage(language);
    // Watchdog messages are kept as keys, so a fresh state is already in the new language.
    return result;
  });
}

/** While protection is on, start with the computer so the watchdog keeps running. */
function syncLoginItem(enabled: boolean): void {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    app.setLoginItemSettings({ openAtLogin: enabled, args: ['--background'] });
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  void app.whenReady().then(async () => {
    const systemLocale = app.getPreferredSystemLanguages()[0] ?? app.getLocale();
    const store = new SettingsStore(join(app.getPath('userData'), 'settings.json'), new Date(), detectLang(systemLocale));
    service = new SteadfastService(store, process.platform, runElevated, () => new Date(), runProbe);
    registerIpc();
    if (!process.argv.includes('--background')) createWindow();
    app.on('activate', showWindow);
    await watchdog();
    setInterval(() => void watchdog(), WATCHDOG_MS);
  });
  // Keep watching in the background while protection is on; otherwise quit with the last window.
  app.on('window-all-closed', () => {
    if (!service?.getState().protection.enabled && process.platform !== 'darwin') app.quit();
  });
}
