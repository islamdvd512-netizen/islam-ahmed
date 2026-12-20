import type { AppState, LockMode, Result, SteadfastApi } from '../shared/types';

declare global {
  interface Window { steadfast: SteadfastApi }
}

const api = window.steadfast;
let state: AppState;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- helpers ----------

function formatDate(iso?: string): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function formatLeft(iso: string): string {
  const ms = Math.max(0, Date.parse(iso) - Date.now());
  const h = Math.floor(ms / 3_600_000);
  const m = Math.ceil((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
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

async function act(work: () => Promise<Result>, success?: string): Promise<Result> {
  const buttons = document.querySelectorAll<HTMLButtonElement>('button');
  buttons.forEach((b) => { b.disabled = true; });
  try {
    const result = await work();
    state = result.state;
    render();
    if (result.ok) { if (success) toast(success); }
    else toast(result.error, true);
    return result;
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}

// ---------- rendering ----------

function render(): void {
  const on = state.protection.enabled;
  const pill = $('status-pill');
  pill.textContent = on ? 'Protected' : 'Not protected';
  pill.className = `pill ${on ? 'on' : 'off'}`;

  const provider = state.providers.find((p) => p.id === state.protection.providerId);
  $('protection-summary').textContent = on
    ? `On since ${formatDate(state.protection.enabledAt)} · ${provider?.name ?? ''}`
    : 'Protection is off.';
  $('protection-off').hidden = on || !state.supported;
  $('protection-on').hidden = !on;
  $('unsupported').hidden = state.supported;
  $('dry-run').hidden = !state.dryRun;

  const select = $<HTMLSelectElement>('provider');
  if (select.options.length === 0) {
    for (const p of state.providers) select.add(new Option(p.name, p.id));
  }
  select.value = state.protection.providerId;
  $('provider-description').textContent = state.providers.find((p) => p.id === select.value)?.description ?? '';

  renderDisableArea();
  renderHealth();
  renderSites();

  $('streak-days').textContent = String(state.streak.days);
  $('streak-best').textContent = `Best: ${state.streak.bestDays} ${state.streak.bestDays === 1 ? 'day' : 'days'} · Started ${new Date(state.streak.startedAt).toLocaleDateString()}`;

  renderLock();

  const reasons = $<HTMLTextAreaElement>('reasons-text');
  if (document.activeElement !== reasons) reasons.value = state.reasons.join('\n');
}

function renderHealth(): void {
  const box = $('health');
  box.replaceChildren();
  const health = state.health;
  if (!health) return;
  if (health.problems.length === 0) {
    box.className = 'health health-ok';
    box.textContent = `✓ Everything is in place · checked ${new Date(health.checkedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
    return;
  }
  box.className = 'health health-bad';
  const title = document.createElement('b');
  title.textContent = 'Something weakened your protection:';
  const list = document.createElement('ul');
  for (const p of health.problems) { const li = document.createElement('li'); li.textContent = p.message; list.append(li); }
  box.append(title, list);
  const row = document.createElement('div');
  row.className = 'row';
  if (health.problems.some((p) => p.fixable)) {
    row.append(button('Fix it now', 'primary', () => void act(() => api.enableProtection(state.protection.providerId), 'Protection restored.')));
  }
  row.append(button('Check again', 'ghost', () => void act(() => api.checkHealth())));
  box.append(row);
}

function renderSites(): void {
  const groups = $('site-groups');
  groups.replaceChildren(...state.siteGroups.map((g) => {
    const added = g.domains.every((d) => state.blockedSites.includes(d));
    const b = button(added ? `✓ ${g.name}` : `+ ${g.name}`, `chip ${added ? 'added' : ''}`, () => {
      if (!added) void saveSites([...state.blockedSites, ...g.domains], `${g.name} is blocked.`);
    });
    b.disabled = added;
    return b;
  }));
  const list = $('site-list');
  list.replaceChildren(...state.blockedSites.map((d) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = d;
    const remove = button('×', '', () => void saveSites(state.blockedSites.filter((x) => x !== d), `${d} was removed.`));
    remove.title = `Remove ${d}`;
    remove.setAttribute('aria-label', `Remove ${d}`);
    li.append(name, remove);
    return li;
  }));
}

async function saveSites(sites: string[], success: string): Promise<boolean> {
  let result = await act(() => api.setBlockedSites(sites), success);
  if (!result.ok && (result.code === 'code-required' || result.code === 'wrong-code')) {
    const code = await ask({ title: 'Partner code needed', text: 'Removing a site from the block list needs your partner\'s code.', ok: 'Confirm', input: { label: 'Partner code', type: 'password' } });
    if (code === null) return false;
    result = await act(() => api.setBlockedSites(sites, code), success);
  }
  return result.ok;
}

function renderDisableArea(): void {
  const area = $('disable-area');
  area.replaceChildren();
  const { lock } = state;

  if (lock.mode === 'delay') {
    if (lock.pendingUntil && Date.parse(lock.pendingUntil) > Date.now()) {
      const box = document.createElement('div');
      box.className = 'pending';
      box.textContent = `You asked to turn protection off. You can confirm in ${formatLeft(lock.pendingUntil)} (${formatDate(lock.pendingUntil)}). Most urges are gone long before then.`;
      area.append(box, button('Cancel request, keep me protected', 'primary', () => void act(() => api.cancelDisable(), 'Request cancelled. Good choice.')));
      return;
    }
    if (lock.pendingUntil && lock.pendingExpiresAt && Date.parse(lock.pendingExpiresAt) > Date.now()) {
      const row = document.createElement('div');
      row.className = 'row';
      row.append(
        button('Keep me protected', 'primary', () => void act(() => api.cancelDisable(), 'You stayed protected.')),
        button('Turn off now', 'danger', () => void turnOff()),
      );
      area.append(row);
      return;
    }
    area.append(button(`Ask to turn off (wait ${lock.delayHours} h)`, 'danger', () => void act(() => api.requestDisable(), 'Request started. The waiting time has begun.')));
    return;
  }
  area.append(button('Turn off protection', 'danger', () => void turnOff()));
}

async function turnOff(): Promise<void> {
  if (state.lock.mode === 'partner' && state.lock.hasPartnerCode) {
    const code = await ask({
      title: 'Partner code needed',
      text: 'Ask your accountability partner to type their code. Talking to them about why might help more than turning it off.',
      ok: 'Turn off',
      input: { label: 'Partner code', type: 'password' },
    });
    if (code === null) return;
    await act(() => api.disableProtection(code), 'Protection is off.');
    return;
  }
  const sure = await ask({
    title: 'Turn off protection?',
    text: 'Take one slow breath first. If this is an urge talking, it will pass. You can use "Help me through it" instead.',
    ok: 'Turn off',
  });
  if (sure === null) return;
  await act(() => api.disableProtection(), 'Protection is off.');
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
  $('partner-hint').textContent = state.lock.hasPartnerCode && state.lock.mode === 'partner'
    ? 'A partner code is set. Leave these empty to keep it, or let your partner type a new one.'
    : "Hand the computer to your partner and let them type a code you don't see.";
}

// ---------- events ----------

$('provider').addEventListener('change', () => {
  $('provider-description').textContent = state.providers.find((p) => p.id === $<HTMLSelectElement>('provider').value)?.description ?? '';
});

$('enable').addEventListener('click', () => {
  void act(() => api.enableProtection($<HTMLSelectElement>('provider').value), 'Protection is on. Well done.');
});

$('slipped').addEventListener('click', async () => {
  const note = await ask({
    title: 'It happened. That\'s okay.',
    text: 'A slip doesn\'t erase your progress. Your best streak stays. What led to it? Knowing your triggers helps next time.',
    ok: 'Start again',
    input: { label: 'What happened? (optional, only stored on this computer)' },
  });
  if (note === null) return;
  await act(() => api.resetStreak(note), 'A new streak starts now. Keep going.');
});

document.querySelectorAll<HTMLInputElement>('input[name="lock"]').forEach((r) => r.addEventListener('change', () => { lockDirty = true; renderLockFields(); }));
$('delay-hours').addEventListener('input', () => { lockDirty = true; });

$('save-lock').addEventListener('click', async () => {
  const mode = selectedLock();
  const code1 = $<HTMLInputElement>('partner-code').value;
  const code2 = $<HTMLInputElement>('partner-code-2').value;
  if (mode === 'partner' && code1 !== code2) { toast('The two codes are different.', true); return; }
  const change = { mode, delayHours: Number($<HTMLInputElement>('delay-hours').value), newPartnerCode: mode === 'partner' && code1 ? code1 : undefined };

  let result = await act(() => api.setLock(change));
  if (!result.ok && (result.code === 'code-required' || result.code === 'wrong-code')) {
    const code = await ask({ title: 'Partner code needed', text: 'Loosening the lock needs your current partner\'s code.', ok: 'Confirm', input: { label: 'Current partner code', type: 'password' } });
    if (code === null) return;
    result = await act(() => api.setLock(change, code));
  }
  if (result.ok) {
    lockDirty = false;
    $<HTMLInputElement>('partner-code').value = '';
    $<HTMLInputElement>('partner-code-2').value = '';
    render();
    toast('Lock saved.');
  }
});

$('save-reasons').addEventListener('click', () => {
  const reasons = $<HTMLTextAreaElement>('reasons-text').value.split('\n');
  void act(() => api.setReasons(reasons), 'Reasons saved.');
});

$('site-add').addEventListener('click', async () => {
  const input = $<HTMLInputElement>('site-input');
  if (!input.value.trim()) return;
  if (await saveSites([...state.blockedSites, input.value], 'Site blocked.')) input.value = '';
});
$('site-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('site-add').click(); });

// ---------- urge helper ----------

let urgeInterval: number | undefined;
let breathTimeout: number | undefined;

function breathe(): void {
  const circle = $('breath');
  const label = $('breath-label');
  const steps: [string, string, number][] = [['in', 'Breathe in', 4000], ['in', 'Hold', 4000], ['out', 'Breathe out', 6000]];
  let i = 0;
  const next = () => {
    const [cls, text, ms] = steps[i % steps.length];
    circle.className = `breath ${cls}`;
    label.textContent = text;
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
  const show = () => { timer.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'You made it through.'; };
  show();
  urgeInterval = window.setInterval(() => { left = Math.max(0, left - 1); show(); }, 1000);
  breathe();
});

$('urge-done').addEventListener('click', () => {
  window.clearInterval(urgeInterval);
  window.clearTimeout(breathTimeout);
  $('urge-overlay').hidden = true;
  toast('Proud of you. Every urge you ride out makes the next one weaker.');
});

async function refresh(): Promise<void> {
  state = await api.getState();
  render();
}

// Keep countdowns fresh; pick up background watchdog results; re-check when the window comes back.
window.setInterval(() => { if (state) renderDisableArea(); }, 30_000);
api.onStateChanged(() => void refresh());
window.addEventListener('focus', () => { void api.checkHealth().then((r) => { state = r.state; render(); }); });

void refresh();
