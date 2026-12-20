import { decide, type Prediction } from '../shared/decide.js';
import {
  EMPTY_STATS,
  KEY,
  type ChangeResponse,
  type CheckRequest,
  type CheckResponse,
  type Request,
  type State,
  type Stats,
} from '../shared/messages.js';
import { ALL_RULE_IDS, BLOCKED_PAGE, buildRules, type Rule } from '../shared/rules.js';
import {
  applyPending,
  cleanSites,
  effective,
  isEmpty,
  sanitize,
  sanitizeManaged,
  splitChange,
  type Managed,
  type Pending,
  type Settings,
} from '../shared/settings.js';
import { isExplicitSearchUrl } from '../shared/terms.js';
import { LruCache, cacheKey } from './cache.js';

export type Classifier = (src: string) => Promise<Prediction[]>;

const PENDING_ALARM = 'apply-pending';
const cache = new LruCache<Prediction[]>(3000);
const inflight = new Map<string, Promise<Prediction[] | null>>();

let statsDirty: Stats | null = null;
let statsTimer: ReturnType<typeof setTimeout> | null = null;

let managedCache: Managed | null = null;

/**
 * Administrator settings. Some browsers never answer this call when no policy is set, so it gives up after
 * a moment, and the answer is kept until the browser reports a policy change.
 */
async function readManaged(): Promise<Managed> {
  if (managedCache) return managedCache;
  const answer = chrome.storage.managed.get(null).then(
    (raw) => sanitizeManaged(raw),
    () => ({}) as Managed,
  );
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000));
  const result = await Promise.race([answer, timeout]);
  if (result) {
    managedCache = result;
    return result;
  }
  // No answer yet: carry on without, and pick it up if it arrives later.
  void answer.then((m) => {
    managedCache = m;
    if (Object.keys(m).length) void applyAll();
  });
  return {};
}

async function readLocal(): Promise<{ settings: Settings; pending: Pending | null; stats: Stats }> {
  const raw = await chrome.storage.local.get([KEY.settings, KEY.pending, KEY.stats]);
  const pending = raw[KEY.pending] as Pending | undefined;
  const stats = { ...EMPTY_STATS, ...(raw[KEY.stats] as Partial<Stats> | undefined), ...(statsDirty ?? {}) };
  return {
    settings: sanitize(raw[KEY.settings]),
    pending: pending && typeof pending.applyAt === 'number' ? pending : null,
    stats,
  };
}

async function hostAccess(): Promise<boolean> {
  try {
    return await chrome.permissions.contains({ origins: ['<all_urls>'] });
  } catch {
    return false;
  }
}

async function getState(): Promise<State> {
  const [{ settings, pending, stats }, managed, access] = await Promise.all([readLocal(), readManaged(), hostAccess()]);
  return {
    settings,
    effective: effective(settings, managed),
    pending,
    stats,
    managed: Object.keys(managed).length > 0,
    locked: managed.locked === true,
    hostAccess: access,
    now: Date.now(),
  };
}

/** Apply the current settings: network rules, and the copy content scripts read. */
let applying: Promise<void> = Promise.resolve();

export function applyAll(): Promise<void> {
  // One at a time: two overlapping rule updates could otherwise finish in the wrong order.
  applying = applying
    .then(applyAllNow)
    .catch((err: unknown) => console.error('Steadfast: could not apply settings', err));
  return applying;
}

async function applyAllNow(): Promise<void> {
  let { settings, pending } = await readLocal();
  if (pending && pending.applyAt <= Date.now()) {
    settings = applyPending(settings, pending);
    pending = null;
    await chrome.storage.local.set({ [KEY.settings]: settings });
    await chrome.storage.local.remove(KEY.pending);
  }
  const eff = effective(settings, await readManaged());
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [...new Set([...existing.map((r) => r.id), ...ALL_RULE_IDS])],
    addRules: await supportedRules(buildRules(eff)),
  });
  await chrome.storage.local.set({ [KEY.effective]: eff });
  if (pending) await chrome.alarms.create(PENDING_ALARM, { when: pending.applyAt });
  else await chrome.alarms.clear(PENDING_ALARM);
}

/** The browser refuses the whole update if one pattern is too complex for it, so check each one first. */
async function supportedRules(rules: Rule[]): Promise<Rule[]> {
  const out: Rule[] = [];
  for (const rule of rules) {
    const regex = rule.condition.regexFilter;
    if (regex && typeof chrome.declarativeNetRequest.isRegexSupported === 'function') {
      try {
        const res = await chrome.declarativeNetRequest.isRegexSupported({
          regex,
          isCaseSensitive: rule.condition.isUrlFilterCaseSensitive ?? false,
        });
        if (!res.isSupported) {
          console.error(`Steadfast: rule ${rule.id} skipped (${res.reason})`);
          continue;
        }
      } catch {
        // Can't check: let the browser decide.
      }
    }
    out.push(rule);
  }
  return out;
}

async function change(request: Partial<Settings>): Promise<ChangeResponse> {
  const { settings, pending } = await readLocal();
  const managed = await readManaged();
  const split = splitChange(settings, request);
  const loosens = !isEmpty(split.later) || split.removeSites.length > 0;
  if (loosens && managed.locked) {
    return { state: await getState(), applied: false, waiting: false, error: 'managed' };
  }
  let next = settings;
  if (!isEmpty(split.now)) {
    next = sanitize({ ...settings, ...split.now });
    await chrome.storage.local.set({ [KEY.settings]: next });
  }

  // Merge with a loosening that is already waiting. Anything tightened now is dropped from it.
  const kept: Pending = {
    change: { ...(pending?.change ?? {}), ...split.later },
    removeSites: [...new Set([...(pending?.removeSites ?? []), ...split.removeSites])],
    applyAt: pending?.applyAt ?? 0,
  };
  for (const k of Object.keys(split.now) as (keyof Settings)[]) {
    if (k !== 'customSites') delete kept.change[k];
  }
  if (request.customSites) {
    const wanted = cleanSites(request.customSites);
    kept.removeSites = kept.removeSites!.filter((d) => !wanted.includes(d));
  }
  if (loosens) {
    const wait = effective(next, managed).delayMinutes;
    // A new request never shortens a wait that is already running.
    kept.applyAt = Math.max(kept.applyAt, Date.now() + wait * 60_000);
  }
  if (isEmpty(kept.change) && !kept.removeSites!.length) await chrome.storage.local.remove(KEY.pending);
  else await chrome.storage.local.set({ [KEY.pending]: kept });

  await applyAll();
  return { state: await getState(), applied: !isEmpty(split.now), waiting: loosens };
}

function bump(field: keyof Omit<Stats, 'since'>, by = 1): void {
  void (async () => {
    if (!statsDirty) {
      const raw = await chrome.storage.local.get(KEY.stats);
      statsDirty = { ...EMPTY_STATS, since: Date.now(), ...(raw[KEY.stats] as Partial<Stats> | undefined) };
    }
    statsDirty[field] += by;
    statsTimer ??= setTimeout(() => {
      statsTimer = null;
      const s = statsDirty;
      statsDirty = null;
      if (s) void chrome.storage.local.set({ [KEY.stats]: s });
    }, 1500);
  })();
}

async function predictionsFor(req: CheckRequest, classify: Classifier): Promise<Prediction[] | null> {
  let source = req.pixels ?? req.src;
  // Test builds: a marker in the image address stands in for an explicit picture, even when pixels were sent.
  if (__TEST__ && req.key?.includes('sf-test-')) source = req.key;
  if (!source) return null;
  const key = req.key ? `k:${req.key}` : cacheKey(source);
  const known = cache.get(key);
  if (known) return known;
  let job = inflight.get(key);
  if (!job) {
    job = classify(source).then(
      (p) => p,
      () => null,
    );
    inflight.set(key, job);
    job.then((p) => {
      inflight.delete(key);
      // Failures aren't kept: the next sighting of the image tries again.
      if (p) {
        cache.set(key, p);
        bump('checked');
      }
    });
  }
  return job;
}

async function check(req: CheckRequest, classify: Classifier): Promise<CheckResponse> {
  const raw = await chrome.storage.local.get(KEY.effective);
  const eff = sanitize(raw[KEY.effective]);
  if (!eff.images) return { verdict: 'show' };
  const predictions = await predictionsFor(req, classify);
  const verdict = decide(predictions, eff.strictness);
  if (verdict === 'hide') bump('images');
  return __TEST__ ? { verdict, predictions } : { verdict };
}

async function blockSearch(tabId: number, frameId: number, url: string): Promise<void> {
  if (frameId !== 0 || tabId < 0) return;
  if (!isExplicitSearchUrl(url)) return;
  const raw = await chrome.storage.local.get(KEY.effective);
  if (!sanitize(raw[KEY.effective]).blockSearches) return;
  bump('searches');
  await chrome.tabs.update(tabId, { url: chrome.runtime.getURL(`${BLOCKED_PAGE}?reason=search`) });
}

export function startBackground(classify: Classifier): void {
  chrome.runtime.onInstalled.addListener((details) => {
    void (async () => {
      const raw = await chrome.storage.local.get(KEY.stats);
      if (!raw[KEY.stats]) await chrome.storage.local.set({ [KEY.stats]: { ...EMPTY_STATS, since: Date.now() } });
      await applyAll();
      if (details.reason === 'install' && !__TEST__) {
        await chrome.tabs.create({ url: chrome.runtime.getURL('popup.html?page=welcome') });
      }
    })();
  });
  chrome.runtime.onStartup.addListener(() => void applyAll());
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === PENDING_ALARM) void applyAll();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'managed') {
      managedCache = null;
      void applyAll();
    }
    else if (area === 'local' && changes[KEY.settings] && !changes[KEY.effective]) void applyAll();
  });

  chrome.webNavigation.onBeforeNavigate.addListener((d) => void blockSearch(d.tabId, d.frameId, d.url));
  chrome.webNavigation.onHistoryStateUpdated.addListener((d) => void blockSearch(d.tabId, d.frameId, d.url));
  chrome.webNavigation.onReferenceFragmentUpdated.addListener((d) => void blockSearch(d.tabId, d.frameId, d.url));

  chrome.runtime.onMessage.addListener((message: Request & { target?: string }, sender, sendResponse) => {
    if (!message || message.target === 'offscreen') return false;
    if (sender.id !== chrome.runtime.id) return false;
    const reply = (p: Promise<unknown>) => {
      p.then(sendResponse, (err: unknown) => sendResponse({ error: err instanceof Error ? err.message : String(err) }));
      return true;
    };
    switch (message.type) {
      case 'check':
        return reply(check(message, classify));
      case 'state':
        return reply(getState());
      case 'change':
        if (!isExtensionPage(sender)) return false;
        return reply(change(message.change));
      case 'cancel-pending':
        if (!isExtensionPage(sender)) return false;
        return reply(
          (async () => {
            await chrome.storage.local.remove(KEY.pending);
            await applyAll();
            return getState();
          })(),
        );
      case 'blocked-page':
        if (!isExtensionPage(sender)) return false;
        if (message.reason !== 'search') bump('pages');
        sendResponse({ ok: true });
        return false;
      case 'test:predictions':
        if (!__TEST__) return false;
        return reply(classify(message.src));
      default:
        return false;
    }
  });

  void applyAll();
}

/** Settings may only be changed from the extension's own pages, never from a content script on a website. */
function isExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  return !sender.tab || (sender.url?.startsWith(chrome.runtime.getURL('')) ?? false);
}
