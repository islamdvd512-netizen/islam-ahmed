/** Types shared by the main process, the preload bridge and the UI. Types only: no runtime code. */

export type Platform = 'win32' | 'darwin' | 'linux';

export type LockMode = 'none' | 'delay' | 'partner';

export interface ProviderInfo {
  id: string;
  name: string;
  description: string;
}

export interface AppState {
  language: import('./i18n').Lang;
  platform: string;
  supported: boolean;
  /** True when the app only prints the scripts instead of running them (development). */
  dryRun: boolean;
  protection: {
    enabled: boolean;
    providerId: string;
    enabledAt?: string;
  };
  providers: ProviderInfo[];
  lock: {
    mode: LockMode;
    delayHours: number;
    /** ISO time from which a delayed turn-off may be confirmed. */
    pendingUntil?: string;
    /** ISO time after which a pending turn-off expires. */
    pendingExpiresAt?: string;
    hasPartnerCode: boolean;
  };
  streak: {
    startedAt: string;
    days: number;
    bestDays: number;
    resets: number;
  };
  reasons: string[];
  /** The user's own block list (bare domains). */
  blockedSites: string[];
  /** One-click groups for the block list. */
  siteGroups: { id: string; name: string; domains: string[] }[];
  /** Result of the last watchdog check, when protection is on. */
  /** The background service: 'service' when it runs and owns the settings, else 'local'. */
  background: {
    mode: 'local' | 'service';
    repairs: number;
    lastRepairAt?: string;
    /** This copy of the app can install the background service. */
    installable: boolean;
  };
  health?: {
    checkedAt: string;
    problems: { kind: string; message: string; fixable: boolean }[];
  };
  /** Partner alerts. Undefined until connected to a partner server. */
  cloud?: CloudState;
  /** Server address offered when connecting (from the build or STEADFAST_SERVER). */
  defaultServer: string;
}

export type CloudAction = 'disable' | 'remove-service' | 'loosen-lock' | 'remove-sites';

export interface CloudPartnerInfo {
  id: string;
  name: string;
  /** Safety code worked out on this computer from the partner's key. */
  fingerprint: string;
  since: string;
}

export interface CloudState {
  server: string;
  trusted: CloudPartnerInfo[];
  /** Joined on the server, but this computer doesn't accept their approvals yet. */
  pending: CloudPartnerInfo[];
  invite?: { display: string; link: string; expiresAt: string };
  request?: { action: CloudAction; status: string; createdAt: string };
  approval?: { action: CloudAction; expiresAt: string; partnerName: string };
  shareStreak: boolean;
  queued: number;
  lastSyncAt?: string;
  lastError?: string;
}

export type Result =
  | { ok: true; state: AppState }
  | { ok: false; error: string; code?: string; availableAt?: string; state: AppState };

export interface LockChange {
  mode: LockMode;
  delayHours?: number;
  /** New partner code, required when mode is 'partner' and setting a new code. */
  newPartnerCode?: string;
}

export interface SteadfastApi {
  getState(): Promise<AppState>;
  enableProtection(providerId: string): Promise<Result>;
  requestDisable(): Promise<Result>;
  cancelDisable(): Promise<Result>;
  disableProtection(partnerCode?: string): Promise<Result>;
  setLock(change: LockChange, partnerCode?: string): Promise<Result>;
  resetStreak(note?: string): Promise<Result>;
  setReasons(reasons: string[]): Promise<Result>;
  setBlockedSites(sites: string[], partnerCode?: string): Promise<Result>;
  setLanguage(language: string): Promise<Result>;
  installBackground(): Promise<Result>;
  removeBackground(partnerCode?: string): Promise<Result>;
  /** Only in uninstall mode: ends the app with this exit code (0 lets the uninstaller continue). */
  exitApp(code: number): Promise<void>;

  checkHealth(): Promise<Result>;

  cloudConnect(server: string, deviceName: string): Promise<Result>;
  cloudInvite(): Promise<Result>;
  cloudSync(): Promise<Result>;
  cloudTrust(partnerId: string, partnerCode?: string): Promise<Result>;
  cloudRemovePartner(partnerId: string, partnerCode?: string): Promise<Result>;
  cloudDisconnect(partnerCode?: string): Promise<Result>;
  cloudRequestApproval(action: CloudAction, reason: string): Promise<Result>;
  cloudCancelRequest(): Promise<Result>;
  cloudShareStreak(share: boolean): Promise<Result>;
  /** Called when the main process has new state (for example after a background check). */
  onStateChanged(listener: () => void): void;
}
