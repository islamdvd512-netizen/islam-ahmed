import { formatWait, type MessageKey } from '../shared/i18n.js';
import type { ChangeResponse, State } from '../shared/messages.js';
import { DELAY_CHOICES, STRICTNESS, normalizeDomain, type Settings } from '../shared/settings.js';
import { localize, send, type T } from './common.js';

const params = new URLSearchParams(location.search);
if (params.get('page')) document.body.className = 'page';

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const SWITCHES = ['images', 'safeSearch', 'blockSites', 'blockSearches'] as const;

let state: State;
let t: T;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function toast(text: string): void {
  const el = $('toast');
  el.textContent = text;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ''), 4000);
}

function options(select: HTMLSelectElement, values: readonly (string | number)[], label: (v: string) => string, current: string): void {
  select.replaceChildren(
    ...values.map((v) => {
      const o = document.createElement('option');
      o.value = String(v);
      o.textContent = label(String(v));
      o.selected = String(v) === current;
      return o;
    }),
  );
}

function pendingLines(): string[] {
  const p = state.pending;
  if (!p) return [];
  const lines: string[] = [];
  for (const key of SWITCHES) if (p.change[key] === false) lines.push(t(`pending.${key}` as MessageKey));
  if (p.change.strictness) lines.push(t('pending.strictness', { value: t(`strict.${p.change.strictness}` as MessageKey) }));
  if (p.change.delayMinutes !== undefined) lines.push(t('pending.delay', { value: t(`delay.${p.change.delayMinutes}` as MessageKey) }));
  if (p.removeSites?.length) lines.push(t('pending.sites', { n: p.removeSites.length }));
  return lines;
}

function render(): void {
  t = localize(state.settings.language);
  const s = state.settings;
  const eff = state.effective;
  const allOn = SWITCHES.every((k) => eff[k]);
  const status = $('status');
  status.textContent = t(allOn ? 'status.on' : 'status.partial');
  status.classList.toggle('partial', !allOn);

  $('perm').hidden = state.hostAccess;
  $('managed').hidden = !state.managed;

  for (const key of SWITCHES) {
    const input = $<HTMLInputElement>(key);
    input.checked = eff[key];
    input.disabled = state.locked;
  }
  options($('strictness'), STRICTNESS, (v) => t(`strict.${v}` as MessageKey), eff.strictness);
  const delays = [...new Set([...DELAY_CHOICES, eff.delayMinutes])].sort((a, b) => a - b);
  options(
    $('delayMinutes'),
    delays,
    (v) => ((DELAY_CHOICES as readonly number[]).includes(Number(v)) ? t(`delay.${v}` as MessageKey) : t('time.minutes', { n: Number(v) })),
    String(eff.delayMinutes),
  );
  options($('language'), ['auto', 'en', 'ar'], (v) => (v === 'auto' ? t('lang.auto') : v === 'ar' ? 'العربية' : 'English'), s.language);
  $<HTMLInputElement>('site-input').placeholder = t('sites.placeholder');

  const list = $('sites');
  if (s.customSites.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = t('sites.empty');
    list.replaceChildren(li);
  } else {
    list.replaceChildren(
      ...s.customSites.map((d) => {
        const li = document.createElement('li');
        const name = document.createElement('span');
        name.textContent = d;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = t('sites.remove');
        remove.disabled = state.locked || (state.pending?.removeSites?.includes(d) ?? false);
        remove.addEventListener('click', () => void change({ customSites: s.customSites.filter((x) => x !== d) }));
        li.append(name, remove);
        return li;
      }),
    );
  }

  const lines = pendingLines();
  $('pending').hidden = lines.length === 0;
  if (lines.length && state.pending) {
    $('pending-list').replaceChildren(
      ...lines.map((line) => {
        const li = document.createElement('li');
        li.textContent = line;
        return li;
      }),
    );
    $('pending-body').textContent = t('pending.body', { when: formatWait(t, state.pending.applyAt - Date.now()) });
    $('pending-cancel').textContent = t('pending.cancel');
  }

  const st = state.stats;
  $('stats').replaceChildren(
    ...[
      t('stats.images', { n: st.images }),
      t('stats.pages', { n: st.pages }),
      t('stats.searches', { n: st.searches }),
      t('stats.checked', { n: st.checked }),
    ].map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }),
  );
}

async function change(partial: Partial<Settings>): Promise<void> {
  const res = await send<ChangeResponse>({ type: 'change', change: partial });
  state = res.state;
  render();
  if (res.error === 'managed') toast(t('status.managed'));
  else toast(t(res.waiting ? 'saved.later' : 'saved.now'));
}

async function load(): Promise<void> {
  state = await send<State>({ type: 'state' });
  render();
}

for (const key of SWITCHES) {
  $<HTMLInputElement>(key).addEventListener('change', (e) => void change({ [key]: (e.target as HTMLInputElement).checked }));
}
$<HTMLSelectElement>('strictness').addEventListener('change', (e) => void change({ strictness: (e.target as HTMLSelectElement).value as Settings['strictness'] }));
$<HTMLSelectElement>('delayMinutes').addEventListener('change', (e) => void change({ delayMinutes: Number((e.target as HTMLSelectElement).value) }));
$<HTMLSelectElement>('language').addEventListener('change', (e) => void change({ language: (e.target as HTMLSelectElement).value as Settings['language'] }));

$<HTMLFormElement>('site-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('site-input');
  const domain = normalizeDomain(input.value);
  const error = $('site-error');
  if (!domain) {
    error.textContent = t('sites.invalid');
    error.hidden = false;
    return;
  }
  error.hidden = true;
  input.value = '';
  void change({ customSites: [...state.settings.customSites, domain] });
});

$('pending-cancel').addEventListener('click', () => {
  void send<State>({ type: 'cancel-pending' }).then((s) => {
    state = s;
    render();
    toast(t('saved.now'));
  });
});

$('perm-button').addEventListener('click', () => {
  void chrome.permissions.request({ origins: ['<all_urls>'] }).then(() => load());
});

// The background re-applies settings when a wait ends; keep the view current.
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'local') void load();
});
setInterval(() => {
  if (state?.pending) render();
}, 30_000);

void load();
