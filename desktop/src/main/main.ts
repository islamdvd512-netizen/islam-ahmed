import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, Notification, shell } from 'electron';
import { detectLang, t, type Key, type Params } from '../shared/i18n';
import type { AppState, LockChange, Platform, Result } from '../shared/types';
import { CloudSyncer } from './cloud-sync';
import { backendFor } from './daemon/handlers';
import { buildInstallScript } from './daemon/install';
import { daemonPaths } from './daemon/paths';
import { DaemonClient, type Backend } from './daemon/protocol';
import { runProbe } from './daemon/run';
import { elevatedRunner } from './elevate';
import { isSupported } from './enforcement';
import { evaluate, probeFor } from './health';
import { getProvider } from './providers';
import { SteadfastService } from './service';
import { SettingsStore } from './store';
import { startUpdates } from './updates';

/** How often the app checks protection (the background service checks on its own, more often). */
const WATCHDOG_MS = 5 * 60 * 1000;

/** Started by the uninstaller: it may only continue with the lock's permission. */
const uninstallMode = process.argv.includes('--steadfast-uninstall');
/** Set once the uninstall check has answered, so closing the window doesn't overwrite the answer. */
let exitCode: number | undefined;

function exitWith(code: number): void {
  if (exitCode !== undefined) return;
  exitCode = code;
  app.exit(code);
}

let localStore: SettingsStore;
let local: SteadfastService;
let localBackend: Backend;
let daemon: DaemonClient | undefined;
/** The background service when it runs, else the in-app service. */
let backend: Backend;
let lastAlert = '';
/** In service mode: the watchdog's view from the user's own session (it sees the user's proxy settings). */
let userHealth: AppState['health'];

const platform = process.platform;

/** Partner server offered when connecting: set at build time or with STEADFAST_SERVER. */
const DEFAULT_SERVER = process.env.STEADFAST_SERVER ?? '';

function broadcast(): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('state:changed');
}

/** In-app partner sync. When the background service runs, it syncs instead. */
const syncer = new CloudSyncer(() => (inServiceMode() ? undefined : local), broadcast);

function inServiceMode(): boolean {
  return backend !== localBackend;
}

function installable(): boolean {
  // An AppImage runs from a temporary mount, which a background service can't start from.
  return isSupported(platform) && !(platform === 'linux' && process.env.APPIMAGE);
}

function daemonScriptPath(): string {
  // Packaged: dist is unpacked from app.asar (see "asarUnpack" in package.json), so plain Node can run it.
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'dist', 'main', 'daemon', 'daemon.js')
    : join(app.getAppPath(), 'dist', 'main', 'daemon', 'daemon.js');
}

/** Adds what only the app knows: whether it can install the service, and the user-session health. */
function decorate(state: AppState): AppState {
  state.background.installable = installable();
  state.defaultServer = DEFAULT_SERVER;
  if (inServiceMode() && state.protection.enabled && userHealth) state.health = userHealth;
  return state;
}

async function reply(result: Result | Promise<Result>): Promise<Result> {
  const r = await result;
  return { ...r, state: decorate(r.state) };
}

async function failure(key: Key, params?: Params): Promise<Result> {
  const state = await backend.getState();
  return { ok: false, error: t(state.language, key, params), state: decorate(state) };
}

/** Uses the background service when it answers; falls back to the in-app service. */
async function chooseBackend(): Promise<void> {
  if (daemon && await daemon.isRunning()) backend = daemon;
  else backend = localBackend;
}

async function refreshUserHealth(state: AppState): Promise<void> {
  if (!inServiceMode() || !state.protection.enabled || !isSupported(platform)) { userHealth = undefined; return; }
  const provider = getProvider(state.protection.providerId);
  if (!provider) return;
  try {
    const { file, args } = probeFor(platform);
    const problems = evaluate(await runProbe(file, args), provider);
    userHealth = {
      checkedAt: new Date().toISOString(),
      problems: problems.map((p) => ({ kind: p.kind, fixable: p.fixable, message: t(state.language, p.key, p.params) })),
    };
  } catch {
    userHealth = undefined;
  }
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
    title: local.t('app.name'),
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
  if (uninstallMode) win.on('closed', () => exitWith(1)); // closing the window cancels the uninstall
  // The page reads #uninstall to show the uninstall check instead of the normal screen.
  void win.loadFile(join(__dirname, '../web/renderer/index.html'), uninstallMode ? { hash: 'uninstall' } : {});
}

/** Background check. Alerts once per new set of problems, even when the window is closed. */
async function watchdog(): Promise<void> {
  await chooseBackend();
  const result = await backend.checkHealth();
  await refreshUserHealth(result.state);
  const state = decorate(result.state);
  const problems = state.health?.problems ?? [];
  const key = problems.map((p) => p.message).join('|');
  if (problems.length && key !== lastAlert && Notification.isSupported()) {
    const more = problems.length > 1 ? t(state.language, 'notify.more', { count: problems.length - 1 }) : '';
    const note = new Notification({
      title: t(state.language, 'notify.title'),
      body: t(state.language, 'notify.body', { problem: problems[0].message, more }),
    });
    note.on('click', showWindow);
    note.show();
  }
  lastAlert = key;
  broadcast();
}

/** Installs the background service with one administrator prompt, moving the current settings into it. */
async function installBackground(): Promise<Result> {
  if (inServiceMode()) return reply(backend.getState().then((state) => ({ ok: true as const, state })));
  if (!installable()) return failure('background.notAvailable');
  const dir = await mkdtemp(join(tmpdir(), 'steadfast-migrate-'));
  const migrateFrom = join(dir, 'settings.json');
  try {
    await writeFile(migrateFrom, JSON.stringify(localStore.get()), { mode: 0o600 });
    await elevatedRunner(buildInstallScript(platform as Platform, { exe: process.execPath, script: daemonScriptPath(), migrateFrom }));
  } catch (error) {
    return failure('background.installFailed', { error: (error as Error).message });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  for (let i = 0; i < 40; i++) {
    if (daemon && await daemon.isRunning()) {
      backend = daemon;
      syncLoginItem(true);
      return reply(backend.getState().then((state) => ({ ok: true as const, state })));
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return failure('background.notRunning');
}

/** Removes the background service (needs the lock) and takes its settings back into the app. */
async function removeBackground(partnerCode?: string): Promise<Result> {
  if (!inServiceMode()) return failure('error.notService');
  const result = await backend.removeService(partnerCode);
  if (!result.ok) return reply(result);
  if (result.settings && typeof result.settings === 'object') localStore.save(result.settings as ReturnType<SettingsStore['get']>);
  backend = localBackend;
  userHealth = undefined;
  return reply({ ok: true, state: local.getState() });
}

function registerIpc(): void {
  ipcMain.handle('state:get', async () => decorate(await backend.getState()));
  ipcMain.handle('protection:enable', async (_e, providerId: string) => {
    const result = await reply(backend.enableProtection(String(providerId)));
    if (result.ok) syncLoginItem(true);
    return result;
  });
  ipcMain.handle('protection:request-disable', () => reply(backend.requestDisable()));
  ipcMain.handle('protection:cancel-disable', () => reply(backend.cancelDisable()));
  ipcMain.handle('protection:disable', async (_e, code?: string) => {
    const result = await reply(backend.disableProtection(typeof code === 'string' ? code : undefined));
    if (result.ok && !inServiceMode()) syncLoginItem(false);
    return result;
  });
  ipcMain.handle('lock:set', (_e, change: LockChange, code?: string) => reply(backend.setLock(change, typeof code === 'string' ? code : undefined)));
  ipcMain.handle('streak:reset', (_e, note?: string) => reply(backend.resetStreak(typeof note === 'string' ? note : undefined)));
  ipcMain.handle('reasons:set', (_e, reasons: string[]) => reply(backend.setReasons(reasons)));
  ipcMain.handle('sites:set', (_e, sites: string[], code?: string) => reply(backend.setBlockedSites(sites, typeof code === 'string' ? code : undefined)));
  ipcMain.handle('health:check', async () => {
    const result = await backend.checkHealth();
    await refreshUserHealth(result.state);
    return reply(result);
  });
  ipcMain.handle('language:set', (_e, language: string) => reply(backend.setLanguage(String(language))));
  const code = (value: unknown) => (typeof value === 'string' ? value : undefined);
  ipcMain.handle('cloud:connect', (_e, server: unknown, name: unknown) => reply(backend.cloudConnect(String(server ?? ''), String(name ?? ''))));
  ipcMain.handle('cloud:invite', () => reply(backend.cloudInvite()));
  ipcMain.handle('cloud:sync', () => reply(backend.cloudSync()));
  ipcMain.handle('cloud:trust', (_e, id: unknown, c: unknown) => reply(backend.cloudTrust(String(id), code(c))));
  ipcMain.handle('cloud:remove-partner', (_e, id: unknown, c: unknown) => reply(backend.cloudRemovePartner(String(id), code(c))));
  ipcMain.handle('cloud:disconnect', (_e, c: unknown) => reply(backend.cloudDisconnect(code(c))));
  ipcMain.handle('cloud:request', (_e, action: unknown, reason: unknown) => reply(backend.cloudRequestApproval(String(action), String(reason ?? ''))));
  ipcMain.handle('cloud:cancel-request', () => reply(backend.cloudCancelRequest()));
  ipcMain.handle('cloud:share-streak', (_e, share: unknown) => reply(backend.cloudShareStreak(share === true)));
  ipcMain.handle('background:install', () => installBackground());
  ipcMain.handle('background:remove', (_e, code?: string) => removeBackground(typeof code === 'string' ? code : undefined));
  ipcMain.handle('app:exit', (_e, code: number) => {
    if (uninstallMode) exitWith(code === 0 ? 0 : 1);
  });
}

/** While protection is on, start with the computer so the watchdog keeps running. */
function syncLoginItem(enabled: boolean): void {
  if (uninstallMode) return;
  if (platform === 'win32' || platform === 'darwin') {
    app.setLoginItemSettings({ openAtLogin: enabled, args: ['--background'] });
  }
}

async function start(): Promise<void> {
  const systemLocale = app.getPreferredSystemLanguages()[0] ?? app.getLocale();
  localStore = new SettingsStore(join(app.getPath('userData'), 'settings.json'), new Date(), detectLang(systemLocale));
  local = new SteadfastService(localStore, platform, elevatedRunner, () => new Date(), runProbe, {
    onCloudEvent: () => syncer.kick(),
    version: app.getVersion(),
    defaultServer: DEFAULT_SERVER,
  });
  localBackend = backendFor(local);
  backend = localBackend;
  if (isSupported(platform)) daemon = new DaemonClient(daemonPaths(platform, process.env).endpoint);
  await chooseBackend();

  if (uninstallMode && !inServiceMode()) {
    exitWith(0); // nothing guards the uninstall without the background service
    return;
  }
  registerIpc();
  if (!process.argv.includes('--background')) createWindow();
  if (uninstallMode) return;
  app.on('activate', showWindow);
  syncer.start();
  startUpdates(() => localStore.get().language);
  await watchdog();
  setInterval(() => void watchdog(), WATCHDOG_MS);
}

// The uninstaller must reach this copy even when the app is already open.
if (!uninstallMode && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (!uninstallMode) app.on('second-instance', showWindow);
  void app.whenReady().then(start);
  // Keep watching in the background while protection is on; otherwise quit with the last window.
  app.on('window-all-closed', () => {
    if (uninstallMode) return;
    void backend?.getState().then((state) => {
      if (!state.protection.enabled && platform !== 'darwin') app.quit();
    });
  });
}
