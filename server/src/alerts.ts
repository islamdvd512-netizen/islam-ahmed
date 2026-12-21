/** Everything a partner can be told about. Devices report some; the server notices the rest. */
export const DEVICE_EVENTS = [
  'protection-on',
  'protection-off',
  'disable-requested',
  'disable-cancelled',
  'lock-loosened',
  'locked-out',
  'sites-removed',
  'vpn',
  'proxy',
  'dns',
  'filter-removed',
  'service-removed',
] as const;
export type DeviceEvent = (typeof DEVICE_EVENTS)[number];

export const SERVER_EVENTS = ['paired', 'partner-left', 'offline', 'online', 'request', 'device-removed'] as const;
export type ServerEvent = (typeof SERVER_EVENTS)[number];

export type AlertKind = DeviceEvent | ServerEvent;

export type Severity = 'info' | 'warning' | 'urgent';

export const SEVERITY: Record<AlertKind, Severity> = {
  'protection-on': 'info',
  'protection-off': 'urgent',
  'disable-requested': 'warning',
  'disable-cancelled': 'info',
  'lock-loosened': 'warning',
  'locked-out': 'warning',
  'sites-removed': 'warning',
  vpn: 'warning',
  proxy: 'warning',
  dns: 'warning',
  'filter-removed': 'warning',
  'service-removed': 'urgent',
  paired: 'info',
  'partner-left': 'warning',
  offline: 'urgent',
  online: 'info',
  request: 'warning',
  'device-removed': 'urgent',
};

export type AlertParams = { name?: string; count?: number; hours?: number; action?: string; requestId?: string; reason?: string };

export function isDeviceEvent(kind: unknown): kind is DeviceEvent {
  return typeof kind === 'string' && (DEVICE_EVENTS as readonly string[]).includes(kind);
}

/** Keeps only the small, known fields a device may attach. Nothing about browsing ever goes here. */
export function cleanParams(raw: unknown): AlertParams {
  const out: AlertParams = {};
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.name === 'string') out.name = r.name.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80);
  if (typeof r.count === 'number' && Number.isInteger(r.count) && r.count >= 0 && r.count <= 100000) out.count = r.count;
  return out;
}

export const ACTIONS = ['disable', 'remove-service', 'loosen-lock', 'remove-sites'] as const;
export type Action = (typeof ACTIONS)[number];
export function isAction(value: unknown): value is Action {
  return typeof value === 'string' && (ACTIONS as readonly string[]).includes(value);
}
