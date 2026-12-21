// Steadfast partner app. No framework; everything runs in this browser.
// The partner's signing key is made here and its private half can't be read out, even by this page.

import { buildProfile, MIN_PASSWORD, profileFileName, randomPassword } from './profile.js';

const I18N = window.SteadfastI18n;
const $ = (id) => document.getElementById(id);
const TOKEN_KEY = 'steadfast.partnerToken';
const LANG_KEY = 'steadfast.lang';
const APPROVAL_MINUTES = 60;

const savedLang = localStorage.getItem(LANG_KEY);
let lang = savedLang ? (savedLang === 'ar' ? 'ar' : 'en') : (navigator.language || 'en').toLowerCase().startsWith('ar') ? 'ar' : 'en';
let token = localStorage.getItem(TOKEN_KEY);
let overview = null;
let alerts = [];
let refreshTimer = null;

const t = (key, params) => I18N.t(lang, key, params);

// ---------- key storage (IndexedDB keeps CryptoKey objects without exposing them) ----------

function openKeys() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('steadfast', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function keyStore(mode, work) {
  const db = await openKeys();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('keys', mode);
    const result = work(tx.objectStore('keys'));
    tx.oncomplete = () => resolve(result.result);
    tx.onerror = () => reject(tx.error);
  });
}

const loadKeys = () => keyStore('readonly', (s) => s.get('partner'));
const saveKeys = (keys) => keyStore('readwrite', (s) => s.put(keys, 'partner'));
const clearKeys = () => keyStore('readwrite', (s) => s.delete('partner'));

function b64url(bytes) {
  let text = '';
  for (const b of new Uint8Array(bytes)) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

async function newKeys() {
  if (!crypto.subtle) throw new Error(t('join.noCrypto'));
  let pair;
  try {
    pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
  } catch {
    throw new Error(t('join.noCrypto'));
  }
  const publicKey = b64url(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { privateKey: pair.privateKey, publicKey };
}

/** Same rules as the server: any case, spaces or dashes, O for 0 and I/L for 1. */
function normalizeCode(input) {
  return input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}

/** Must match approvalMessage() on the server and in the desktop app, byte for byte. */
function approvalMessage(deviceId, requestId, action, expiresAt) {
  return ['steadfast-approval/1', deviceId, requestId, action, expiresAt].join('\n');
}

// ---------- server calls ----------

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function api(method, path, body) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', t('error.network'));
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error || 'error', data.message || response.statusText);
  return data;
}

// ---------- messages ----------

function show(text, isError = false) {
  const el = $('message');
  el.textContent = text;
  el.classList.toggle('error', isError);
  el.hidden = !text;
}

function fail(error) {
  if (error instanceof ApiError && error.status === 401) {
    signOut();
    show(t('error.signedOut'), true);
    return;
  }
  show(error instanceof ApiError && error.code === 'network' ? error.message : t('error.generic', { message: error.message }), true);
}

function signOut() {
  token = null;
  localStorage.removeItem(TOKEN_KEY);
  overview = null;
  render();
}

// ---------- language ----------

function applyLanguage() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('title');
  $('lang').value = lang;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const option of $('lock-kind').options) option.textContent = t(`lock.kind.${option.value}`);
  renderLockHelp();
}

// ---------- Apple lock profile (made here; the password never leaves this browser) ----------

let lockUrl = null;
let lockFile = null;

function renderLockHelp() {
  const kind = $('lock-kind').value;
  $('lock-kind-help').textContent = t(`lock.help.${kind}`);
  if (!$('lock-done').hidden) {
    $('lock-steps').replaceChildren(
      ...t(`lock.steps.${kind}`).split('\n').map((line) => {
        const li = document.createElement('li');
        li.textContent = line;
        return li;
      }),
    );
  }
}

function resetLock() {
  $('lock-done').hidden = true;
  if (lockUrl) URL.revokeObjectURL(lockUrl);
  lockUrl = null;
  lockFile = null;
}

function createLock(event) {
  event.preventDefault();
  const password = $('lock-password').value;
  if (password.length < MIN_PASSWORD) {
    show(t('lock.shortPassword'), true);
    return;
  }
  resetLock();
  const kind = $('lock-kind').value;
  const xml = buildProfile({ kind, dns: $('lock-dns').value, password, label: $('lock-label').value });
  const name = profileFileName(kind);
  const blob = new Blob([xml], { type: 'application/x-apple-aspen-config' });
  lockUrl = URL.createObjectURL(blob);
  const link = $('lock-download');
  link.href = lockUrl;
  link.download = name;
  try {
    lockFile = new File([blob], name, { type: blob.type });
    $('lock-share').hidden = !(navigator.canShare && navigator.canShare({ files: [lockFile] }));
  } catch {
    $('lock-share').hidden = true;
  }
  $('lock-done').hidden = false;
  renderLockHelp();
  $('lock-done').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function ago(iso) {
  if (!iso) return t('device.never');
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 1) return t('time.now');
  if (minutes < 60) return t('time.min', { n: minutes });
  if (minutes < 48 * 60) return t('time.hour', { n: Math.round(minutes / 60) });
  return t('time.day', { n: Math.round(minutes / 1440) });
}

function exactTime(iso) {
  return new Date(iso).toLocaleString(lang === 'ar' ? 'ar-u-nu-latn' : undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

// ---------- rendering ----------

function render() {
  applyLanguage();
  const joined = !!token && !!overview;
  $('join').hidden = joined && !location.hash.includes('join=') && !$('join').dataset.open;
  $('dashboard').hidden = !joined;
  $('join-name-row').hidden = !!token;
  $('join-name').required = !token;
  if (!joined) return;

  $('partner-name').value = overview.partner.name;
  $('fingerprint').textContent = overview.partner.fingerprint;

  const list = $('devices');
  list.replaceChildren();
  if (overview.devices.length === 0) {
    const p = document.createElement('p');
    p.className = 'card muted';
    p.textContent = t('dash.none');
    list.append(p);
  }
  for (const device of overview.devices) list.append(renderDevice(device));

  const items = $('alerts');
  items.replaceChildren();
  if (alerts.length === 0) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = t('dash.noAlerts');
    items.append(li);
  }
  for (const alert of alerts) {
    const li = document.createElement('li');
    li.className = alert.severity;
    const text = document.createElement('span');
    text.textContent = I18N.alertText(lang, alert);
    const time = document.createElement('time');
    time.dateTime = alert.at;
    time.textContent = `${ago(alert.at)} · ${exactTime(alert.at)}`;
    li.append(text, time);
    items.append(li);
  }
  $('more').hidden = alerts.length === 0 || alerts.length % 50 !== 0;
  renderPush();
}

function fact(list, text, problem = false) {
  const li = document.createElement('li');
  li.textContent = text;
  if (problem) li.className = 'problem';
  list.append(li);
}

function renderDevice(device) {
  const node = $('device-template').content.firstElementChild.cloneNode(true);
  for (const el of node.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  node.id = `device-${device.id}`;
  node.querySelector('.device-name').textContent = device.name;
  const badge = node.querySelector('.badge');
  if (device.offline) {
    badge.textContent = t('device.offline');
    badge.classList.add('bad');
  } else if (device.protectedNow) {
    badge.textContent = t('device.protected');
    badge.classList.add('good');
  } else {
    badge.textContent = t('device.notProtected');
    badge.classList.add('warn');
  }
  node.querySelector('.device-seen').textContent = t('device.lastSeen', { time: ago(device.lastSeen) });

  const facts = node.querySelector('.facts');
  const status = device.status;
  if (status) {
    fact(facts, t(`device.lock.${status.lockMode}`));
    if (status.service) fact(facts, t('device.service'));
    if (status.streakDays !== undefined) fact(facts, t('device.streak', { days: status.streakDays }));
    for (const problem of status.problems) fact(facts, t(`device.problem.${problem}`), true);
  }

  const requests = node.querySelector('.requests');
  for (const request of device.requests) requests.append(renderRequest(device, request));

  const select = node.querySelector('.offline-hours');
  for (const hours of [2, 4, 8, 12, 24, 48, 72, 168]) {
    const option = document.createElement('option');
    option.value = String(hours);
    option.textContent = t('device.hours', { n: hours });
    select.append(option);
  }
  if (![...select.options].some((o) => o.value === String(device.offlineHours))) {
    const option = document.createElement('option');
    option.value = String(device.offlineHours);
    option.textContent = t('device.hours', { n: device.offlineHours });
    select.append(option);
  }
  select.value = String(device.offlineHours);
  select.addEventListener('change', () =>
    api('PATCH', `/v1/partner/devices/${device.id}`, { offlineHours: Number(select.value) })
      .then(() => show(t('settings.saved')))
      .catch(fail),
  );
  node.querySelector('.leave').addEventListener('click', async () => {
    if (!confirm(t('device.leaveConfirm', { device: device.name }))) return;
    await api('DELETE', `/v1/partner/devices/${device.id}`).then(refresh).catch(fail);
  });
  return node;
}

function renderRequest(device, request) {
  const node = $('request-template').content.firstElementChild.cloneNode(true);
  for (const el of node.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  node.querySelector('.request-title').textContent = t('request.title', { device: device.name, action: t(`action.${request.action}`) });
  const reason = node.querySelector('.request-reason');
  reason.textContent = request.reason ? t('request.reason', { reason: request.reason }) : '';
  reason.hidden = !request.reason;
  const buttons = node.querySelectorAll('button');
  node.querySelector('.approve').addEventListener('click', async () => {
    buttons.forEach((b) => (b.disabled = true));
    try {
      const keys = await loadKeys();
      if (!keys) throw new ApiError(401, 'unauthorized', t('error.signedOut'));
      const expiresAt = new Date(Date.now() + APPROVAL_MINUTES * 60000).toISOString();
      const message = new TextEncoder().encode(approvalMessage(device.id, request.id, request.action, expiresAt));
      const signature = b64url(await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, message));
      await api('POST', `/v1/partner/requests/${request.id}/approve`, { expiresAt, signature });
      show(t('request.approved'));
      await refresh();
    } catch (error) {
      buttons.forEach((b) => (b.disabled = false));
      fail(error);
    }
  });
  node.querySelector('.deny').addEventListener('click', async () => {
    buttons.forEach((b) => (b.disabled = true));
    await api('POST', `/v1/partner/requests/${request.id}/deny`)
      .then(() => {
        show(t('request.denied'));
        return refresh();
      })
      .catch((error) => {
        buttons.forEach((b) => (b.disabled = false));
        fail(error);
      });
  });
  return node;
}

// ---------- push alerts ----------

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function currentSubscription() {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration ? registration.pushManager.getSubscription() : null;
}

async function renderPush() {
  const text = $('push-text');
  const button = $('push-toggle');
  if (!pushSupported()) {
    text.textContent = t('push.unsupported');
    button.hidden = true;
    return;
  }
  if (Notification.permission === 'denied') {
    text.textContent = t('push.blocked');
    button.hidden = true;
    return;
  }
  const subscription = await currentSubscription();
  text.textContent = subscription ? t('push.on') : t('push.off');
  button.textContent = subscription ? t('push.disable') : t('push.enable');
  button.classList.toggle('primary', !subscription);
  button.hidden = false;
}

async function togglePush() {
  const button = $('push-toggle');
  button.disabled = true;
  try {
    const existing = await currentSubscription();
    if (existing) {
      await api('DELETE', '/v1/partner/push', { endpoint: existing.endpoint });
      await existing.unsubscribe();
    } else {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return;
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const { publicKey } = await api('GET', '/v1/push/key');
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(publicKey) });
      await api('POST', '/v1/partner/push', { subscription: subscription.toJSON() });
    }
  } catch (error) {
    fail(error);
  } finally {
    button.disabled = false;
    renderPush();
  }
}

// ---------- flows ----------

async function refresh() {
  if (!token) return render();
  try {
    overview = await api('GET', '/v1/partner');
    alerts = (await api('GET', '/v1/partner/alerts?limit=50')).alerts;
    if (overview.partner.lang !== lang) api('PATCH', '/v1/partner', { lang }).catch(() => {});
  } catch (error) {
    fail(error);
  }
  render();
  focusFromHash();
}

function focusFromHash() {
  const match = /device=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (match) document.getElementById(`device-${match[1]}`)?.scrollIntoView({ block: 'start' });
}

async function join(event) {
  event.preventDefault();
  const button = event.submitter || $('join-form').querySelector('button');
  button.disabled = true;
  show('');
  try {
    const body = { code: $('join-code').value, lang };
    if (!token) {
      const keys = await newKeys();
      body.name = $('join-name').value;
      body.publicKey = keys.publicKey;
      // Proof that this browser holds the private half of the key.
      const proof = await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, new TextEncoder().encode(`steadfast-join/1\n${normalizeCode(body.code)}`));
      body.proof = b64url(proof);
      const result = await api('POST', '/v1/partners/join', body);
      await saveKeys({ privateKey: keys.privateKey, publicKey: keys.publicKey });
      token = result.token;
      localStorage.setItem(TOKEN_KEY, token);
      show(t('join.done', { device: result.device.name }));
    } else {
      const result = await api('POST', '/v1/partners/join', body);
      show(t('join.done', { device: result.device.name }));
    }
    $('join-code').value = '';
    delete $('join').dataset.open;
    history.replaceState(null, '', location.pathname);
    await refresh();
  } catch (error) {
    fail(error);
  } finally {
    button.disabled = false;
  }
}

function startPolling() {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && token) refresh();
  }, 30000);
}

function wire() {
  $('lang').addEventListener('change', () => {
    lang = $('lang').value === 'ar' ? 'ar' : 'en';
    localStorage.setItem(LANG_KEY, lang);
    if (token) api('PATCH', '/v1/partner', { lang }).catch(() => {});
    render();
  });
  $('join-form').addEventListener('submit', join);
  $('lock-form').addEventListener('submit', createLock);
  $('lock-kind').addEventListener('change', () => {
    resetLock();
    renderLockHelp();
  });
  for (const id of ['lock-dns', 'lock-password', 'lock-label']) $(id).addEventListener('input', resetLock);
  $('lock-generate').addEventListener('click', () => {
    $('lock-password').value = randomPassword();
    $('lock-password').type = 'text';
    resetLock();
  });
  $('lock-share').addEventListener('click', () => {
    if (lockFile) navigator.share({ files: [lockFile], title: t('lock.title') }).catch(() => {});
  });
  $('refresh').addEventListener('click', refresh);
  $('add-device').addEventListener('click', () => {
    $('join').dataset.open = '1';
    render();
    $('join-code').focus();
  });
  $('more').addEventListener('click', async () => {
    const last = alerts[alerts.length - 1];
    if (!last) return;
    const older = await api('GET', `/v1/partner/alerts?limit=50&before=${last.id}`).catch(fail);
    if (older) {
      alerts = alerts.concat(older.alerts);
      render();
    }
  });
  $('push-toggle').addEventListener('click', togglePush);
  $('name-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await api('PATCH', '/v1/partner', { name: $('partner-name').value }).then(() => show(t('settings.saved'))).then(refresh).catch(fail);
  });
  $('delete-account').addEventListener('click', async () => {
    if (!confirm(t('settings.deleteConfirm'))) return;
    try {
      const subscription = await currentSubscription();
      await api('DELETE', '/v1/partner');
      if (subscription) await subscription.unsubscribe();
      await clearKeys();
      signOut();
    } catch (error) {
      fail(error);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && token) refresh();
  });
  window.addEventListener('hashchange', () => {
    fillCodeFromHash();
    render();
    focusFromHash();
  });
}

function fillCodeFromHash() {
  const match = /join=([A-Za-z0-9-]+)/.exec(location.hash);
  if (match) {
    $('join-code').value = match[1];
    $('join').dataset.open = '1';
  }
}

wire();
fillCodeFromHash();
if (pushSupported() && token) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
render();
refresh();
startPolling();
