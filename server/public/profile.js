// Builds an Apple configuration profile (.mobileconfig) that locks an iPhone, iPad or Mac to a family DNS filter.
// It runs in the partner's browser: the removal password never reaches the server.
//
// What each kind of device gets:
//   iphone      Encrypted family DNS, explicit content off, the removal password.
//   supervised  All of the above, plus: the profile can't be removed at all, the DNS can't be turned off, Apple's
//               adult-website filter, and no erasing the device, no VPN apps and no other profiles.
//               Only for devices set up as supervised (Apple Configurator or an MDM).
//   mac         Encrypted family DNS that can't be turned off, the removal password.

export const DNS = {
  'cleanbrowsing-family': {
    name: 'CleanBrowsing Family',
    url: 'https://doh.cleanbrowsing.org/doh/family-filter/',
    addresses: ['185.228.168.168', '185.228.169.168', '2a0d:2a00:1::', '2a0d:2a00:2::'],
  },
  'cloudflare-family': {
    name: 'Cloudflare for Families',
    url: 'https://family.cloudflare-dns.com/dns-query',
    addresses: ['1.1.1.3', '1.0.0.3', '2606:4700:4700::1113', '2606:4700:4700::1003'],
  },
};

export const KINDS = ['iphone', 'supervised', 'mac'];
export const MIN_PASSWORD = 8;

const PASSWORD_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';

/** A random password that is easy to read aloud: no 0/O, 1/l/I. */
export function randomPassword(length = 14, random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const out = [];
  // Rejection sampling keeps every character equally likely.
  const limit = 256 - (256 % PASSWORD_ALPHABET.length);
  while (out.length < length) {
    for (const b of random(length * 2)) {
      if (b < limit && out.length < length) out.push(PASSWORD_ALPHABET[b % PASSWORD_ALPHABET.length]);
    }
  }
  return out.join('');
}

export function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Characters XML 1.0 can't hold at all.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
}

function plist(value, indent) {
  const pad = '  '.repeat(indent);
  if (value === true) return `${pad}<true/>`;
  if (value === false) return `${pad}<false/>`;
  if (typeof value === 'number') return `${pad}<integer>${Math.trunc(value)}</integer>`;
  if (typeof value === 'string') return `${pad}<string>${escapeXml(value)}</string>`;
  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}<array/>`;
    return `${pad}<array>\n${value.map((v) => plist(v, indent + 1)).join('\n')}\n${pad}</array>`;
  }
  const keys = Object.keys(value);
  if (keys.length === 0) return `${pad}<dict/>`;
  const inner = keys.map((k) => `${pad}  <key>${escapeXml(k)}</key>\n${plist(value[k], indent + 1)}`).join('\n');
  return `${pad}<dict>\n${inner}\n${pad}</dict>`;
}

function payload(type, id, name, uuid, body) {
  return {
    PayloadType: type,
    PayloadVersion: 1,
    PayloadIdentifier: `app.steadfast.lock.${id}`,
    PayloadUUID: uuid(),
    PayloadDisplayName: name,
    ...body,
  };
}

/**
 * @param {{ kind: 'iphone' | 'supervised' | 'mac', dns: keyof typeof DNS, password: string, label?: string,
 *           uuid?: () => string }} options
 * @returns {string} the profile as XML
 */
export function buildProfile(options) {
  const kind = KINDS.includes(options.kind) ? options.kind : 'iphone';
  const dns = DNS[options.dns] ?? DNS['cleanbrowsing-family'];
  const password = String(options.password ?? '');
  if (password.length < MIN_PASSWORD) throw new Error(`The removal password needs at least ${MIN_PASSWORD} characters.`);
  const uuid = options.uuid ?? (() => crypto.randomUUID().toUpperCase());
  const label = String(options.label ?? '').trim().slice(0, 60);
  const supervised = kind === 'supervised';

  const content = [
    payload('com.apple.dnsSettings.managed', 'dns', `Family filter (${dns.name})`, uuid, {
      DNSSettings: { DNSProtocol: 'HTTPS', ServerURL: dns.url, ServerAddresses: dns.addresses },
      // Honoured on Macs and supervised iPhones and iPads; ignored elsewhere.
      ...(kind === 'iphone' ? {} : { ProhibitDisablement: true }),
    }),
    payload('com.apple.profileRemovalPassword', 'removal-password', 'Removal password', uuid, {
      RemovalPassword: password,
    }),
  ];

  if (kind !== 'mac') {
    content.push(
      payload('com.apple.applicationaccess', 'restrictions', 'Restrictions', uuid, {
        allowExplicitContent: false,
        ...(supervised
          ? {
              allowEraseContentAndSettings: false,
              allowVPNCreation: false,
              allowUIConfigurationProfileInstallation: false,
              allowAccountModification: false,
              allowAppRemoval: false,
              allowEnterpriseAppTrust: false,
              forceAssistantProfanityFilter: true,
            }
          : {}),
      }),
    );
  }

  if (supervised) {
    content.push(
      payload('com.apple.webcontent-filter', 'web-filter', 'Adult website filter', uuid, {
        FilterType: 'BuiltIn',
        AutoFilterEnabled: true,
      }),
    );
  }

  const profile = {
    PayloadType: 'Configuration',
    PayloadVersion: 1,
    PayloadIdentifier: 'app.steadfast.lock',
    PayloadUUID: uuid(),
    PayloadDisplayName: label ? `Steadfast lock: ${label}` : 'Steadfast lock',
    PayloadDescription:
      'Keeps a family filter on this device. Removing this profile needs the password held by the accountability partner.',
    PayloadOrganization: 'Steadfast',
    // Only supervised devices honour this; elsewhere the removal password does the job.
    PayloadRemovalDisallowed: supervised,
    ...(kind === 'mac' ? { PayloadScope: 'System' } : {}),
    PayloadContent: content,
  };

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
    '<plist version="1.0">\n' +
    `${plist(profile, 0)}\n` +
    '</plist>\n'
  );
}

export function profileFileName(kind) {
  return `steadfast-lock-${KINDS.includes(kind) ? kind : 'iphone'}.mobileconfig`;
}
