import { contextBridge, ipcRenderer } from 'electron';
import type { SteadfastApi } from '../shared/types';

const api: SteadfastApi = {
  getState: () => ipcRenderer.invoke('state:get'),
  enableProtection: (providerId) => ipcRenderer.invoke('protection:enable', providerId),
  requestDisable: () => ipcRenderer.invoke('protection:request-disable'),
  cancelDisable: () => ipcRenderer.invoke('protection:cancel-disable'),
  disableProtection: (code) => ipcRenderer.invoke('protection:disable', code),
  setLock: (change, code) => ipcRenderer.invoke('lock:set', change, code),
  resetStreak: (note) => ipcRenderer.invoke('streak:reset', note),
  setReasons: (reasons) => ipcRenderer.invoke('reasons:set', reasons),
  setBlockedSites: (sites, code) => ipcRenderer.invoke('sites:set', sites, code),
  checkHealth: () => ipcRenderer.invoke('health:check'),
  setLanguage: (language) => ipcRenderer.invoke('language:set', language),
  onStateChanged: (listener) => { ipcRenderer.on('state:changed', () => listener()); },
};

contextBridge.exposeInMainWorld('steadfast', api);
