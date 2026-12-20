import type { LockChange, LockMode, Result } from '../../shared/types';
import type { SteadfastService } from '../service';
import type { Backend, Handlers, RemoveResult } from './protocol';

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map((v) => String(v)) : (value as string[]));

function lockChange(value: unknown): LockChange {
  const c = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    mode: String(c.mode) as LockMode,
    delayHours: c.delayHours === undefined ? undefined : Number(c.delayHours),
    newPartnerCode: str(c.newPartnerCode),
  };
}

/**
 * Turns a service into a Backend. `onRemoved` runs after a successful removeService reply,
 * so the background service can uninstall itself.
 */
export function backendFor(service: SteadfastService, onRemoved?: () => void): Backend {
  const wrap = async (r: Result | Promise<Result>) => r;
  return {
    getState: async () => service.getState(),
    enableProtection: (id) => service.enableProtection(String(id)),
    requestDisable: () => wrap(service.requestDisable()),
    cancelDisable: () => wrap(service.cancelDisable()),
    disableProtection: (code) => service.disableProtection(str(code)),
    setLock: (change, code) => wrap(service.setLock(lockChange(change), str(code))),
    resetStreak: (note) => wrap(service.resetStreak(str(note))),
    setReasons: (reasons) => wrap(service.setReasons(strings(reasons))),
    setBlockedSites: (sites, code) => service.setBlockedSites(strings(sites), str(code)),
    checkHealth: () => service.checkHealth(),
    setLanguage: (language) => wrap(service.setLanguage(language)),
    removeService: async (code): Promise<RemoveResult> => {
      const result = service.authorizeRemoval(str(code));
      if (!result.ok) return result;
      if (onRemoved) setTimeout(onRemoved, 300); // after the reply has been sent
      return { ...result, settings: service.exportSettings() };
    },
    cloudConnect: (server, name) => service.cloudConnect(String(server), String(name)),
    cloudInvite: () => service.cloudInvite(),
    cloudSync: () => service.cloudSync(),
    cloudTrust: (id, code) => service.cloudTrust(String(id), str(code)),
    cloudRemovePartner: (id, code) => service.cloudRemovePartner(String(id), str(code)),
    cloudDisconnect: (code) => service.cloudDisconnect(str(code)),
    cloudRequestApproval: (action, reason) => service.cloudRequestApproval(String(action), String(reason ?? '')),
    cloudCancelRequest: () => service.cloudCancelRequest(),
    cloudShareStreak: (share) => wrap(service.cloudShareStreak(share === true)),
  };
}

/** The socket server's handlers: the same Backend, with every parameter checked for type. */
export function handlersFor(backend: Backend): Handlers {
  return {
    getState: () => backend.getState(),
    enableProtection: ([id]) => backend.enableProtection(String(id)),
    requestDisable: () => backend.requestDisable(),
    cancelDisable: () => backend.cancelDisable(),
    disableProtection: ([code]) => backend.disableProtection(str(code)),
    setLock: ([change, code]) => backend.setLock(lockChange(change), str(code)),
    resetStreak: ([note]) => backend.resetStreak(str(note)),
    setReasons: ([reasons]) => backend.setReasons(strings(reasons)),
    setBlockedSites: ([sites, code]) => backend.setBlockedSites(strings(sites), str(code)),
    checkHealth: () => backend.checkHealth(),
    setLanguage: ([language]) => backend.setLanguage(String(language)),
    removeService: ([code]) => backend.removeService(str(code)),
    cloudConnect: ([server, name]) => backend.cloudConnect(String(server ?? ''), String(name ?? '')),
    cloudInvite: () => backend.cloudInvite(),
    cloudSync: () => backend.cloudSync(),
    cloudTrust: ([id, code]) => backend.cloudTrust(String(id), str(code)),
    cloudRemovePartner: ([id, code]) => backend.cloudRemovePartner(String(id), str(code)),
    cloudDisconnect: ([code]) => backend.cloudDisconnect(str(code)),
    cloudRequestApproval: ([action, reason]) => backend.cloudRequestApproval(String(action), String(reason ?? '')),
    cloudCancelRequest: () => backend.cloudCancelRequest(),
    cloudShareStreak: ([share]) => backend.cloudShareStreak(share === true),
  };
}
