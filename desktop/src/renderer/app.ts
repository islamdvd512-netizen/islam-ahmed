import { isRtl, locale, t as translate, type Key, type Lang, type Params } from '../shared/i18n.js';
import type { AppState, CloudAction, LockMode, Result, SteadfastApi } from '../shared/types';

declare global {
  interface Window { steadfast: SteadfastApi }
}

const api = window.steadfast;
let state: AppState;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- language ----------

function lang(): Lang {
  return state?.language ?? 'en';
}

function t(key: Key, params?: Params): string {
  return translate(lang(), key, params);
}

/** Renders text with **bold** and `code` as elements, never as HTML. */
function renderRich(el: HTMLElement, text: string): void {
  el.replaceChildren();
  let last = 0;
  for (const m of text.matchAll(/\*\*(.+?)\*\*|`(.+?)`/g)) {
    el.append(text.slice(last, m.index));
    const node = document.createElement(m[1] !== undefined ? 'b' : 'code');
    node.textContent = m[1] ?? m[2];
    el.append(node);
    last = (m.index ?? 0) + m[0].length;
  }
  el.append(text.slice(last));
}

/** Fills every static text in the page and sets the direction. */
function applyLanguage(): void {
  const root = document.documentElement;
  root.lang = lang();
  root.dir = isRtl(lang()) ? 'rtl' : 'ltr';
  document.title = t('app.name');
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n as Key); });
  document.querySelectorAll<HTMLElement>('[data-i18n-rich]').forEach((el) => renderRich(el, t(el.dataset.i18nRich as Key)));
  document.querySelectorAll<HTMLElement>('[data-i18n-steps]').forEach((el) => {
    el.replaceChildren(...t(el.dataset.i18nSteps as Key).split('\n').map((line) => {
      const li = document.createElement('li');
      renderRich(li, line);
      return li;
    }));
  });
  document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder as Key); });
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria as Key)); });
  $<HTMLSelectElement>('language').value = lang();
}

// ---------- helpers ----------

function formatDate(iso?: string): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString(locale(lang()), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function formatLeft(iso: string): string {
  // Round up to whole minutes first, so 23 h 59.5 min reads "24 hours", never "23 hours 60 minutes".
  const total = Math.ceil(Math.max(0, Date.parse(iso) - Date.now()) / 60_000);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hours = t('unit.hours', { count: h });
  const minutes = t('unit.minutes', { count: m });
  if (h === 0) return minutes;
  return m === 0 ? hours : t('time.join', { a: hours, b: minutes });
}

let toastTimer: number | undefined;
function toast(message: string, error = false): void {
  const el = $('toast');
  el.textContent = message;
  el.className = error ? 'toast error' : 'toast';
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { el.hidden = true; }, 4500);
}

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  b.className = className;
  b.addEventListener('click', onClick);
  return b;
}

interface DialogOptions { title: string; text: string; ok: string; input?: { label: string; type?: string } }

/** Shows the dialog. Resolves with the typed value (or '' without input), or null if cancelled. */
function ask(opts: DialogOptions): Promise<string | null> {
  const dialog = $<HTMLDialogElement>('dialog');
  $('dialog-title').textContent = opts.title;
  $('dialog-text').textContent = opts.text;
  $('dialog-ok').textContent = opts.ok;
  const field = $('dialog-input-field');
  const input = $<HTMLInputElement>('dialog-input');
  field.hidden = !opts.input;
  input.value = '';
  if (opts.input) {
    $('dialog-input-label').textContent = opts.input.label;
    input.type = opts.input.type ?? 'text';
  }
  dialog.returnValue = '';
  dialog.showModal();
  if (opts.input) input.focus();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok' ? (opts.input ? input.value : '') : null);
    }, { once: true });
  });
}

/** Runs an action with the buttons disabled. `success` is a key, translated after the action (the language may change). */
async function act(work: () => Promise<Result>, success?: Key, params?: Params): Promise<Result> {
  const buttons = document.querySelectorAll<HTMLButtonElement>('button');
  buttons.forEach((b) => { b.disabled = true; });
  try {
    const result = await work();
    const languageChanged = result.state.language !== state.language;
    state = result.state;
    if (languageChanged) applyLanguage();
    render();
    if (result.ok) { if (success) toast(t(success, params)); }
    else toast(result.error, true);
    return result;
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
    render(); // restores the disabled state of chips that are already added
  }
}

function askPartnerCode(text: Key, ok: Key, label: Key = 'partner.codeLabel'): Promise<string | null> {
  return ask({ title: t('disable.partnerTitle'), text: t(text), ok: t(ok), input: { label: t(label), type: 'password' } });
}

/** True when a partner's checked approval for this action is waiting to be used. */
function approved(action: CloudAction): boolean {
  const a = state.cloud?.approval;
  return !!a && a.action === action && Date.parse(a.expiresAt) > Date.now();
}

/** Runs a lock-guarded action; if the partner code is needed, asks for it and tries once more. */
async function withLock(work: (code?: string) => Promise<Result>, success: Key, params?: Params, text: Key = 'lock.loosenText'): Promise<Result> {
  let result = await act(() => work(), success, params);
  if (!result.ok && (result.code === 'code-required' || result.code === 'wrong-code')) {
    const code = await askPartnerCode(text, 'common.confirm');
    if (code === null) return result;
    result = await act(() => work(code), success, params);
  }
  return result;
}

// ---------- rendering ----------

function render(): void {
  const on = state.protection.enabled;
  const pill = $('status-pill');
  pill.textContent = t(on ? 'status.on' : 'status.off');
  pill.className = `pill ${on ? 'on' : 'off'}`;

  const provider = state.providers.find((p) => p.id === state.protection.providerId);
  $('protection-summary').textContent = on
    ? t('protection.onSince', { date: formatDate(state.protection.enabledAt), provider: provider?.name ?? '' })
    : t('protection.off');
  $('protection-off').hidden = on || !state.supported;
  $('protection-on').hidden = !on;
  $('unsupported').hidden = state.supported;
  $('dry-run').hidden = !state.dryRun;

  const select = $<HTMLSelectElement>('provider');
  if (select.options.length === 0) {
    for (const p of state.providers) select.add(new Option(p.name, p.id));
    select.value = state.protection.providerId;
  }
  renderProviderDescription();

  renderDisableArea();
  renderHealth();
  renderBackground();
  renderSites();
  renderCloud();

  $('streak-days').textContent = String(state.streak.days);
  $('streak-unit').textContent = t('streak.unit', { count: state.streak.days });
  $('streak-best').textContent = t('streak.best', {
    best: t('unit.days', { count: state.streak.bestDays }),
    date: new Date(state.streak.startedAt).toLocaleDateString(locale(lang())),
  });

  renderLock();

  const reasons = $<HTMLTextAreaElement>('reasons-text');
  if (document.activeElement !== reasons) reasons.value = state.reasons.join('\n');
}

function renderProviderDescription(): void {
  const id = $<HTMLSelectElement>('provider').value;
  $('provider-description').textContent = id ? t(`provider.${id}` as Key) : '';
}

function renderHealth(): void {
  const box = $('health');
  box.replaceChildren();
  const health = state.health;
  if (!health) { box.className = 'health'; return; }
  if (health.problems.length === 0) {
    box.className = 'health health-ok';
    box.textContent = t('health.ok', { time: new Date(health.checkedAt).toLocaleTimeString(locale(lang()), { hour: '2-digit', minute: '2-digit' }) });
    return;
  }
  box.className = 'health health-bad';
  const title = document.createElement('b');
  title.textContent = t('health.bad');
  const list = document.createElement('ul');
  for (const p of health.problems) { const li = document.createElement('li'); li.textContent = p.message; list.append(li); }
  box.append(title, list);
  const row = document.createElement('div');
  row.className = 'row';
  if (health.problems.some((p) => p.fixable)) {
    row.append(button(t('health.fix'), 'primary', () => void act(() => api.enableProtection(state.protection.providerId), 'health.fixed')));
  }
  row.append(button(t('health.recheck'), 'ghost', () => void act(() => api.checkHealth())));
  box.append(row);
}

function renderBackground(): void {
  const { background } = state;
  const box = $('background');
  box.hidden = !state.supported || (background.mode === 'local' && !background.installable);
  box.classList.toggle('on', background.mode === 'service');
  const actions = $('background-actions');
  actions.replaceChildren();
  if (background.mode === 'service') {
    const parts = [t('background.onText'), background.repairs === 0 ? t('background.noRepairs') : t('background.repairs', { count: background.repairs })];
    if (background.lastRepairAt) parts.push(t('background.lastRepair', { date: formatDate(background.lastRepairAt) }));
    $('background-text').textContent = parts.join(' ');
    actions.append(button(t('background.remove'), 'danger', () => void removeBackground()));
  } else {
    $('background-text').textContent = t('background.offText');
    actions.append(button(t('background.install'), 'primary', () => void act(() => api.installBackground(), 'background.installed')));
  }
}

/** Removing the background service needs the same permission as turning protection off. */
async function removeBackground(): Promise<void> {
  const needsCode = state.protection.enabled && state.lock.mode === 'partner' && state.lock.hasPartnerCode && !approved('remove-service');
  const answer = await ask({
    title: t('background.removeTitle'),
    text: needsCode ? `${t('background.removeText')} ${t('disable.partnerText')}` : t('background.removeText'),
    ok: t('background.removeOk'),
    input: needsCode ? { label: t('partner.codeLabel'), type: 'password' } : undefined,
  });
  if (answer === null) return;
  const result = await act(() => api.removeBackground(needsCode ? answer : undefined), 'background.removed');
  if (!result.ok && result.code === 'delay-required') await act(() => api.requestDisable(), 'disable.askStarted');
}

function renderSites(): void {
  const groups = $('site-groups');
  groups.replaceChildren(...state.siteGroups.map((g) => {
    const added = g.domains.every((d) => state.blockedSites.includes(d));
    const b = button(added ? `✓ ${g.name}` : `+ ${g.name}`, `chip ${added ? 'added' : ''}`, () => {
      if (!added) void saveSites([...state.blockedSites, ...g.domains], 'sites.groupBlocked', { name: g.name });
    });
    b.disabled = added;
    return b;
  }));
  const list = $('site-list');
  list.replaceChildren(...state.blockedSites.map((d) => {
    const li = document.createElement('li');
    li.dir = 'ltr';
    const name = document.createElement('span');
    name.textContent = d;
    const remove = button('×', '', () => void saveSites(state.blockedSites.filter((x) => x !== d), 'sites.removed', { site: d }));
    remove.title = t('sites.remove', { site: d });
    remove.setAttribute('aria-label', t('sites.remove', { site: d }));
    li.append(name, remove);
    return li;
  }));
}

async function saveSites(sites: string[], success: Key, params?: Params): Promise<boolean> {
  let result = await act(() => api.setBlockedSites(sites), success, params);
  if (!result.ok && (result.code === 'code-required' || result.code === 'wrong-code')) {
    const code = await askPartnerCode('sites.partnerText', 'common.confirm');
    if (code === null) return false;
    result = await act(() => api.setBlockedSites(sites, code), success, params);
  }
  return result.ok;
}

function renderDisableArea(): void {
  const area = $('disable-area');
  area.replaceChildren();
  const { lock } = state;

  // A partner approved turning off: no code or waiting needed, once.
  if (approved('disable')) {
    area.append(button(t('disable.turnOff'), 'danger', () => void turnOff()));
    return;
  }
  renderLockedButtons(area);
  // With a trusted partner, asking them is a second way through the lock.
  const canAsk = lock.mode !== 'none' && (state.cloud?.trusted.length ?? 0) > 0;
  const asking = state.cloud?.request?.status === 'pending' && state.cloud.request.action === 'disable';
  if (canAsk && !asking) area.append(button(t('cloud.ask'), 'ghost', () => void askPartner('disable')));
}

/** The turn-off buttons the lock allows right now. */
function renderLockedButtons(area: HTMLElement): void {
  const { lock } = state;

  if (lock.mode === 'delay') {
    if (lock.pendingUntil && Date.parse(lock.pendingUntil) > Date.now()) {
      const box = document.createElement('div');
      box.className = 'pending';
      box.textContent = t('disable.pending', { left: formatLeft(lock.pendingUntil), date: formatDate(lock.pendingUntil) });
      area.append(box, button(t('disable.cancelRequest'), 'primary', () => void act(() => api.cancelDisable(), 'disable.cancelled')));
      return;
    }
    if (lock.pendingUntil && lock.pendingExpiresAt && Date.parse(lock.pendingExpiresAt) > Date.now()) {
      const row = document.createElement('div');
      row.className = 'row';
      row.append(
        button(t('disable.keep'), 'primary', () => void act(() => api.cancelDisable(), 'disable.kept')),
        button(t('disable.now'), 'danger', () => void turnOff()),
      );
      area.append(row);
      return;
    }
    area.append(button(t('disable.ask', { hours: t('unit.hours', { count: lock.delayHours }) }), 'danger',
      () => void act(() => api.requestDisable(), 'disable.askStarted')));
    return;
  }
  area.append(button(t('disable.turnOff'), 'danger', () => void turnOff()));
}

async function turnOff(): Promise<void> {
  if (state.lock.mode === 'partner' && state.lock.hasPartnerCode && !approved('disable')) {
    const code = await askPartnerCode('disable.partnerText', 'disable.confirmOk');
    if (code === null) return;
    await act(() => api.disableProtection(code), 'disable.done');
    return;
  }
  const sure = await ask({ title: t('disable.confirmTitle'), text: t('disable.confirmText'), ok: t('disable.confirmOk') });
  if (sure === null) return;
  await act(() => api.disableProtection(), 'disable.done');
}

function selectedLock(): LockMode {
  return (document.querySelector<HTMLInputElement>('input[name="lock"]:checked')?.value ?? 'none') as LockMode;
}

let lockDirty = false;
function renderLock(): void {
  if (!lockDirty) {
    document.querySelectorAll<HTMLInputElement>('input[name="lock"]').forEach((r) => { r.checked = r.value === state.lock.mode; });
    $<HTMLInputElement>('delay-hours').value = String(state.lock.delayHours);
  }
  renderLockFields();
}

function renderLockFields(): void {
  const mode = selectedLock();
  $('delay-field').hidden = mode !== 'delay';
  $('partner-fields').hidden = mode !== 'partner';
  $('partner-hint').textContent = t(state.lock.hasPartnerCode && state.lock.mode === 'partner' ? 'lock.partnerHintSet' : 'lock.partnerHint');
}

// ---------- partner alerts ----------

function actionText(action: CloudAction): string {
  return t(`cloud.action.${action}` as Key);
}

function partnerRow(name: string, code: string, extra: HTMLElement[]): HTMLLIElement {
  const li = document.createElement('li');
  const info = document.createElement('div');
  const b = document.createElement('b');
  b.textContent = name;
  const fp = document.createElement('div');
  fp.className = 'muted small';
  fp.append(t('cloud.safetyCode', { code: '' }));
  const codeEl = document.createElement('span');
  codeEl.className = 'code';
  codeEl.textContent = code;
  fp.append(codeEl);
  info.append(b, fp);
  li.append(info, ...extra);
  return li;
}

function notice(kind: 'good' | 'wait' | '', text: string, actions: HTMLElement[] = []): HTMLDivElement {
  const box = document.createElement('div');
  box.className = `notice ${kind}`;
  const p = document.createElement('p');
  p.textContent = text;
  box.append(p);
  if (actions.length) {
    const row = document.createElement('div');
    row.className = 'row';
    row.append(...actions);
    box.append(row);
  }
  return box;
}

function renderCloud(): void {
  const cloud = state.cloud;
  const form = $('cloud-connect');
  form.hidden = !!cloud;
  $('cloud-on').hidden = !cloud;
  if (!cloud) {
    const server = $<HTMLInputElement>('cloud-server');
    if (!server.value && document.activeElement !== server) server.value = state.defaultServer;
    const name = $<HTMLInputElement>('cloud-name');
    if (!name.value && document.activeElement !== name) name.placeholder = t('cloud.defaultName');
    return;
  }

  const status: string[] = [cloud.lastSyncAt ? t('cloud.status', { time: formatDate(cloud.lastSyncAt) }) : t('cloud.never')];
  if (cloud.lastError === 'network') status.push(t('cloud.offline'));
  else if (cloud.lastError === 'signed-out') status.push(t('cloud.signedOut'));
  else if (cloud.lastError) status.push(t('cloud.serverError'));
  if (cloud.queued) status.push(t('cloud.queued', { count: cloud.queued }));
  $('cloud-status').textContent = status.join(' ');

  const request = $('cloud-request');
  request.replaceChildren();
  if (cloud.approval) {
    request.append(notice('good', t('cloud.approved', { name: cloud.approval.partnerName, action: actionText(cloud.approval.action), time: formatDate(cloud.approval.expiresAt) })));
  }
  if (cloud.request) {
    const r = cloud.request;
    const cancel = button(t('cloud.cancel'), '', () => void act(() => api.cloudCancelRequest()));
    if (r.status === 'pending') request.append(notice('wait', t('cloud.waiting', { action: actionText(r.action) }), [cancel]));
    else {
      const key: Key = r.status === 'denied' ? 'cloud.denied' : r.status.startsWith('rejected') ? 'cloud.rejected' : 'cloud.expired';
      request.append(notice('', t(key), [button(t('common.ok'), '', () => void act(() => api.cloudCancelRequest()))]));
    }
  }

  const list = $('cloud-partners');
  list.replaceChildren();
  if (cloud.trusted.length === 0) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = t('cloud.noPartners');
    list.append(li);
  }
  for (const p of cloud.trusted) {
    list.append(partnerRow(p.name, p.fingerprint, [button(t('cloud.remove'), 'danger', () => void withLock((code) => api.cloudRemovePartner(p.id, code), 'cloud.removed'))]));
  }

  const pending = $('cloud-pending');
  pending.replaceChildren();
  for (const p of cloud.pending) {
    const box = notice('wait', t('cloud.pending', { name: p.name }), [
      button(t('cloud.trust', { name: p.name }), 'primary', () => void withLock((code) => api.cloudTrust(p.id, code), 'cloud.trusted', { name: p.name })),
      button(t('cloud.remove'), '', () => void withLock((code) => api.cloudRemovePartner(p.id, code), 'cloud.removed')),
    ]);
    const code = document.createElement('p');
    code.className = 'code invite-code';
    code.textContent = p.fingerprint;
    box.insertBefore(code, box.lastElementChild);
    const note = document.createElement('p');
    note.className = 'muted small';
    note.textContent = t('cloud.trustNote');
    box.insertBefore(note, box.lastElementChild);
    pending.append(box);
  }

  const invite = $('cloud-invite');
  invite.replaceChildren();
  if (cloud.invite) {
    const box = document.createElement('div');
    box.className = 'invite';
    const text = document.createElement('p');
    text.className = 'muted small';
    text.textContent = t('cloud.inviteText', { time: formatDate(cloud.invite.expiresAt) });
    const code = document.createElement('div');
    code.className = 'code';
    code.textContent = cloud.invite.display;
    const link = document.createElement('p');
    link.className = 'link small code';
    link.textContent = cloud.invite.link;
    const inviteLink = cloud.invite.link;
    const copy = button(t('cloud.copy'), '', () => {
      void navigator.clipboard.writeText(inviteLink).then(() => toast(t('cloud.copied')));
    });
    box.append(text, code, link, copy);
    invite.append(box);
  } else if (cloud.trusted.length + cloud.pending.length < 5) {
    invite.append(button(t('cloud.invite'), 'primary', () => void act(() => api.cloudInvite())));
  }

  $<HTMLInputElement>('cloud-streak').checked = cloud.shareStreak;
}

async function askPartner(action: CloudAction): Promise<void> {
  const reason = await ask({ title: t('cloud.askTitle'), text: t('cloud.askText'), ok: t('cloud.askSend'), input: { label: t('cloud.askReason') } });
  if (reason === null) return;
  await act(() => api.cloudRequestApproval(action, reason), 'cloud.asked');
}

$('cloud-connect').addEventListener('submit', (event) => {
  event.preventDefault();
  const server = $<HTMLInputElement>('cloud-server').value;
  const name = $<HTMLInputElement>('cloud-name').value;
  void act(() => api.cloudConnect(server, name), 'cloud.connected');
});
$('cloud-sync').addEventListener('click', () => void act(() => api.cloudSync(), 'cloud.synced'));
$('cloud-streak').addEventListener('change', () => void act(() => api.cloudShareStreak($<HTMLInputElement>('cloud-streak').checked)));
$('cloud-disconnect').addEventListener('click', async () => {
  const sure = await ask({ title: t('cloud.disconnectTitle'), text: t('cloud.disconnectText'), ok: t('common.confirm') });
  if (sure === null) return;
  await withLock((code) => api.cloudDisconnect(code), 'cloud.disconnected');
});

// While waiting for a partner's answer, check every 20 seconds.
window.setInterval(() => {
  if (state?.cloud?.request?.status === 'pending' && document.visibilityState === 'visible') {
    void api.cloudSync().then((r) => { state = r.state; render(); });
  }
}, 20_000);

// ---------- events ----------

$('language').addEventListener('change', () => {
  void act(() => api.setLanguage($<HTMLSelectElement>('language').value));
});

$('provider').addEventListener('change', renderProviderDescription);

$('enable').addEventListener('click', () => {
  void act(() => api.enableProtection($<HTMLSelectElement>('provider').value), 'protection.enabled');
});

$('slipped').addEventListener('click', async () => {
  const note = await ask({
    title: t('streak.slipTitle'),
    text: t('streak.slipText'),
    ok: t('streak.slipOk'),
    input: { label: t('streak.slipLabel') },
  });
  if (note === null) return;
  await act(() => api.resetStreak(note), 'streak.restarted');
});

document.querySelectorAll<HTMLInputElement>('input[name="lock"]').forEach((r) => r.addEventListener('change', () => { lockDirty = true; renderLockFields(); }));
$('delay-hours').addEventListener('input', () => { lockDirty = true; });

$('save-lock').addEventListener('click', async () => {
  const mode = selectedLock();
  const code1 = $<HTMLInputElement>('partner-code').value;
  const code2 = $<HTMLInputElement>('partner-code-2').value;
  if (mode === 'partner' && code1 !== code2) { toast(t('lock.codesDiffer'), true); return; }
  const change = { mode, delayHours: Number($<HTMLInputElement>('delay-hours').value), newPartnerCode: mode === 'partner' && code1 ? code1 : undefined };

  let result = await act(() => api.setLock(change));
  if (!result.ok && (result.code === 'code-required' || result.code === 'wrong-code')) {
    const code = await askPartnerCode('lock.loosenText', 'common.confirm', 'lock.currentCode');
    if (code === null) return;
    result = await act(() => api.setLock(change, code));
  }
  if (result.ok) {
    lockDirty = false;
    $<HTMLInputElement>('partner-code').value = '';
    $<HTMLInputElement>('partner-code-2').value = '';
    render();
    toast(t('lock.saved'));
  }
});

$('save-reasons').addEventListener('click', () => {
  const reasons = $<HTMLTextAreaElement>('reasons-text').value.split('\n');
  void act(() => api.setReasons(reasons), 'reasons.saved');
});

$('site-add').addEventListener('click', async () => {
  const input = $<HTMLInputElement>('site-input');
  if (!input.value.trim()) return;
  if (await saveSites([...state.blockedSites, input.value], 'sites.added')) input.value = '';
});
$('site-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('site-add').click(); });

// ---------- urge helper ----------

let urgeInterval: number | undefined;
let breathTimeout: number | undefined;

function breathe(): void {
  const circle = $('breath');
  const label = $('breath-label');
  const steps: [string, Key, number][] = [['in', 'urge.in', 4000], ['in', 'urge.hold', 4000], ['out', 'urge.out', 6000]];
  let i = 0;
  const next = () => {
    const [cls, text, ms] = steps[i % steps.length];
    circle.className = `breath ${cls}`;
    label.textContent = t(text);
    i++;
    breathTimeout = window.setTimeout(next, ms);
  };
  next();
}

$('urge').addEventListener('click', () => {
  const list = $('urge-reasons');
  list.replaceChildren(...state.reasons.map((r) => { const li = document.createElement('li'); li.textContent = r; return li; }));
  $('urge-overlay').hidden = false;
  let left = 90;
  const timer = $('urge-timer');
  const show = () => { timer.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : t('urge.done'); };
  show();
  urgeInterval = window.setInterval(() => { left = Math.max(0, left - 1); show(); }, 1000);
  breathe();
});

$('urge-done').addEventListener('click', () => {
  window.clearInterval(urgeInterval);
  window.clearTimeout(breathTimeout);
  $('urge-overlay').hidden = true;
  toast(t('urge.proud'));
});

// ---------- start ----------

async function refresh(): Promise<void> {
  const next = await api.getState();
  const languageChanged = next.language !== state?.language;
  state = next;
  if (languageChanged) applyLanguage();
  render();
}

// Keep countdowns fresh; pick up background watchdog results; re-check when the window comes back.
window.setInterval(() => { if (state) renderDisableArea(); }, 30_000);
api.onStateChanged(() => void refresh());
window.addEventListener('focus', () => { void api.checkHealth().then((r) => { state = r.state; render(); }); });

// ---------- uninstall check (the uninstaller starts the app with #uninstall) ----------

/** Lets the uninstaller continue (exit 0) only with the lock's permission; anything else cancels it. */
async function uninstallCheck(): Promise<void> {
  document.body.classList.add('uninstall');
  const needsCode = state.protection.enabled && state.lock.mode === 'partner' && state.lock.hasPartnerCode && !approved('disable');
  const answer = await ask({
    title: t('uninstall.title'),
    text: needsCode ? `${t('uninstall.text')} ${t('disable.partnerText')}` : t('uninstall.text'),
    ok: t('uninstall.ok'),
    input: needsCode ? { label: t('partner.codeLabel'), type: 'password' } : undefined,
  });
  if (answer === null) return api.exitApp(1);
  const code = needsCode ? answer : undefined;
  if (state.protection.enabled) {
    const off = await api.disableProtection(code);
    if (!off.ok) {
      if (off.code === 'delay-required') await api.requestDisable();
      await ask({ title: t('uninstall.title'), text: `${off.error} ${t('uninstall.blocked')}`, ok: t('common.ok') });
      return api.exitApp(1);
    }
  }
  const removed = await api.removeBackground(code);
  return api.exitApp(removed.ok ? 0 : 1);
}

void api.getState().then((s) => {
  state = s;
  applyLanguage();
  render();
  if (location.hash === '#uninstall') void uninstallCheck();
});
