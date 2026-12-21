import { app, Notification } from 'electron';
import { autoUpdater } from 'electron-updater';
import { t, type Lang } from '../shared/i18n';

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * Updates from the project's GitHub releases. Downloads quietly and installs when the app quits;
 * the Windows installer skips the uninstall check for updates and restarts the background service.
 * Off in development and when STEADFAST_NO_UPDATES=1 (for managed installs).
 */
export function startUpdates(language: () => Lang): void {
  if (!app.isPackaged || process.env.STEADFAST_NO_UPDATES === '1') return;
  // An AppImage that wasn't installed by the user can't replace itself; the .deb updates through apt.
  if (process.platform === 'linux' && !process.env.APPIMAGE) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => {
    if (!Notification.isSupported()) return;
    const note = new Notification({
      title: t(language(), 'update.readyTitle'),
      body: t(language(), 'update.readyBody', { version: info.version }),
    });
    note.on('click', () => autoUpdater.quitAndInstall());
    note.show();
  });
  autoUpdater.on('error', (error) => console.error('update check failed:', error.message));
  const check = () => void autoUpdater.checkForUpdates().catch(() => undefined);
  setTimeout(check, 60_000);
  setInterval(check, CHECK_EVERY_MS);
}
