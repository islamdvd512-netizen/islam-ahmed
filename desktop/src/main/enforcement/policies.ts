/**
 * Browser policies that stop browsers from bypassing the DNS filter with their own
 * "secure DNS", force SafeSearch, and turn off private windows.
 * Every value here is a constant: no user input ever reaches the generated scripts.
 */

export type PolicyValue = string | number | boolean;

export interface ChromiumBrowser {
  id: 'chrome' | 'edge' | 'brave' | 'chromium';
  name: string;
  /** Windows registry key under HKLM. */
  windowsKey?: string;
  /** macOS preferences domain. */
  macDomain?: string;
  /** Linux managed-policy directory. */
  linuxDir?: string;
  policies: Record<string, PolicyValue>;
}

const COMMON: Record<string, PolicyValue> = {
  DnsOverHttpsMode: 'off',
  ForceGoogleSafeSearch: true,
  ForceYouTubeRestrict: 1,
};

export const CHROMIUM_BROWSERS: readonly ChromiumBrowser[] = [
  {
    id: 'chrome',
    name: 'Google Chrome',
    windowsKey: 'HKLM:\\SOFTWARE\\Policies\\Google\\Chrome',
    macDomain: 'com.google.Chrome',
    linuxDir: '/etc/opt/chrome/policies/managed',
    policies: { ...COMMON, IncognitoModeAvailability: 1 },
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    windowsKey: 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge',
    macDomain: 'com.microsoft.Edge',
    linuxDir: '/etc/opt/edge/policies/managed',
    policies: { ...COMMON, InPrivateModeAvailability: 1, ForceBingSafeSearch: 2 },
  },
  {
    id: 'brave',
    name: 'Brave',
    windowsKey: 'HKLM:\\SOFTWARE\\Policies\\BraveSoftware\\Brave',
    macDomain: 'com.brave.Browser',
    linuxDir: '/etc/brave/policies/managed',
    policies: { ...COMMON, IncognitoModeAvailability: 1, TorDisabled: true },
  },
  {
    id: 'chromium',
    name: 'Chromium',
    linuxDir: '/etc/chromium/policies/managed',
    policies: { ...COMMON, IncognitoModeAvailability: 1 },
  },
];

/** Firefox enterprise policies, in the shape of Firefox's policies.json. */
export const FIREFOX_POLICIES = {
  DNSOverHTTPS: { Enabled: false, Locked: true },
  DisablePrivateBrowsing: true,
} as const;

export const POLICY_FILE_NAME = 'steadfast.json';
