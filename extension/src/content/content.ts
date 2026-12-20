import shadowCss from '../../static/shadow.css';
import type { Verdict } from '../shared/decide.js';
import { KEY, type CheckRequest, type CheckResponse } from '../shared/messages.js';
import { sanitize } from '../shared/settings.js';

/**
 * Runs in every page and frame. The stylesheet (content.css) blurs every image and video from the first paint;
 * this script sends each one to the background to be checked on this device, and un-blurs those that pass.
 */

const ATTR = 'data-sf';
const BG_ATTR = 'data-sf-bg';
const MIN_SIDE = 40;
const MIN_BG_SIDE = 64;
const FRAME_EVERY_MS = 4000;
const SAMPLE = 224;

let enabled = true;
let alive = true;

const checkedSrc = new WeakMap<Element, string>();
const lastFrame = new WeakMap<HTMLVideoElement, number>();
const watched = new WeakSet<Element>();
const shadowRoots = new Set<ShadowRoot>();
let shadowSheet: CSSStyleSheet | null = null;

const canvas = document.createElement('canvas');
canvas.width = SAMPLE;
canvas.height = SAMPLE;
const ctx = canvas.getContext('2d', { willReadFrequently: false });

function setVerdict(el: Element, verdict: Verdict, attr = ATTR): void {
  if (el.getAttribute(attr) !== verdict) el.setAttribute(attr, verdict);
}

async function ask(request: CheckRequest): Promise<Verdict> {
  if (!alive) return 'show';
  try {
    const res = (await chrome.runtime.sendMessage(request)) as CheckResponse | undefined;
    return res?.verdict ?? 'show';
  } catch (err) {
    // The extension was updated or removed: stop blurring this page rather than leave it blurred for good.
    if (String(err).includes('context invalidated')) {
      alive = false;
      document.documentElement.setAttribute('data-sf-off', '');
    }
    return 'show';
  }
}

/** Draws the element into a small JPEG. Returns null if the browser won't let the page read its pixels. */
function draw(el: CanvasImageSource): string | null {
  if (!ctx) return null;
  try {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, SAMPLE, SAMPLE);
    ctx.drawImage(el, 0, 0, SAMPLE, SAMPLE);
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null; // Cross-origin without CORS: the background fetches the address instead.
  }
}

function isFetchable(src: string): boolean {
  return src.startsWith('http:') || src.startsWith('https:') || src.startsWith('data:');
}

async function checkImage(img: HTMLImageElement | HTMLInputElement): Promise<void> {
  const src = (img as HTMLImageElement).currentSrc || img.src;
  if (!src) return;
  if (img instanceof HTMLImageElement) {
    if (!img.complete) return; // the load listener calls back
    if (img.naturalWidth === 0) {
      setVerdict(img, 'show'); // broken image: nothing to see
      return;
    }
    if ((img.naturalWidth < MIN_SIDE && img.naturalHeight < MIN_SIDE) || img.naturalWidth < 16 || img.naturalHeight < 16) {
      setVerdict(img, 'show'); // icons and spacers
      checkedSrc.set(img, src);
      return;
    }
  }
  if (checkedSrc.get(img) === src && img.hasAttribute(ATTR)) return;
  checkedSrc.set(img, src);
  const pixels = img instanceof HTMLImageElement ? draw(img) : null;
  let verdict: Verdict;
  if (pixels) verdict = await ask({ type: 'check', kind: 'image', pixels, key: src.length < 2048 && !src.startsWith('data:') ? src : undefined });
  else if (isFetchable(src)) verdict = await ask({ type: 'check', kind: 'image', src });
  else verdict = await ask({ type: 'check', kind: 'image' });
  const now = (img as HTMLImageElement).currentSrc || img.src;
  if (now !== src) return; // changed while we were checking; the newer check decides
  setVerdict(img, verdict);
}

async function checkSvgImage(el: SVGImageElement): Promise<void> {
  const href = el.href.baseVal || el.getAttribute('xlink:href') || '';
  if (!href) return;
  const src = new URL(href, document.baseURI).href;
  if (checkedSrc.get(el) === src && el.hasAttribute(ATTR)) return;
  checkedSrc.set(el, src);
  const verdict = await ask(isFetchable(src) ? { type: 'check', kind: 'image', src } : { type: 'check', kind: 'image' });
  if (checkedSrc.get(el) === src) setVerdict(el, verdict);
}

async function checkVideoFrame(video: HTMLVideoElement, force = false): Promise<void> {
  if (video.getAttribute(ATTR) === 'hide') return;
  if (video.readyState < 2 || video.videoWidth === 0) {
    if (video.poster && !video.hasAttribute(ATTR)) {
      const verdict = await ask({ type: 'check', kind: 'poster', src: new URL(video.poster, document.baseURI).href });
      if (!video.hasAttribute(ATTR) || verdict === 'hide') setVerdict(video, verdict);
    }
    return;
  }
  const now = Date.now();
  if (!force && now - (lastFrame.get(video) ?? 0) < FRAME_EVERY_MS) return;
  lastFrame.set(video, now);
  const pixels = draw(video);
  let verdict: Verdict;
  if (pixels) verdict = await ask({ type: 'check', kind: 'frame', pixels });
  else if (video.poster) verdict = await ask({ type: 'check', kind: 'poster', src: new URL(video.poster, document.baseURI).href });
  else verdict = await ask({ type: 'check', kind: 'frame' });
  if (verdict === 'hide') {
    setVerdict(video, 'hide');
    video.pause();
  } else if (video.getAttribute(ATTR) !== 'show') {
    setVerdict(video, verdict);
  }
}

function backgroundUrl(el: Element): string | null {
  const value = getComputedStyle(el).backgroundImage;
  if (!value || value === 'none') return null;
  const m = /url\(["']?([^"')]+)["']?\)/.exec(value);
  return m?.[1] ?? null;
}

async function checkBackground(el: HTMLElement): Promise<void> {
  if (el.offsetWidth < MIN_BG_SIDE || el.offsetHeight < MIN_BG_SIDE) return;
  const url = backgroundUrl(el);
  if (!url) {
    if (el.hasAttribute(BG_ATTR)) el.removeAttribute(BG_ATTR);
    return;
  }
  if (checkedSrc.get(el) === url) return;
  checkedSrc.set(el, url);
  if (!isFetchable(url)) return;
  el.setAttribute(BG_ATTR, 'wait');
  const verdict = await ask({ type: 'check', kind: 'background', src: url });
  if (checkedSrc.get(el) !== url) return;
  if (verdict === 'show') el.removeAttribute(BG_ATTR);
  else el.setAttribute(BG_ATTR, verdict === 'hide' ? 'hide' : 'wait');
}

function watch(el: Element): void {
  if (el instanceof HTMLImageElement) {
    if (!watched.has(el)) {
      watched.add(el);
      // Every new picture (lazy loading, srcset changes) fires load again.
      el.addEventListener('load', () => void checkImage(el));
      el.addEventListener('error', () => setVerdict(el, 'show'));
    }
    void checkImage(el);
  } else if (el instanceof HTMLVideoElement) {
    if (!watched.has(el)) {
      watched.add(el);
      el.addEventListener('loadeddata', () => void checkVideoFrame(el, true));
      el.addEventListener('seeked', () => void checkVideoFrame(el, true));
      el.addEventListener('timeupdate', () => void checkVideoFrame(el));
      el.addEventListener('play', () => {
        if (el.getAttribute(ATTR) === 'hide') el.pause();
      });
    }
    void checkVideoFrame(el, true);
  } else if (el instanceof SVGImageElement) {
    void checkSvgImage(el);
  } else if (el instanceof HTMLInputElement && el.type === 'image') {
    if (!watched.has(el)) {
      watched.add(el);
      el.addEventListener('load', () => void checkImage(el));
    }
    void checkImage(el);
  }
}

const MEDIA = 'img, video, image, input[type="image"]';

function scan(root: ParentNode): void {
  if (root instanceof Element && root.matches(MEDIA)) watch(root);
  root.querySelectorAll(MEDIA).forEach(watch);
}

// Background images and shadow roots need a walk over every element, so that runs when the page is idle.
const idleQueue = new Set<Element>();
let idleScheduled = false;

function queueIdle(el: Element): void {
  idleQueue.add(el);
  if (idleScheduled) return;
  idleScheduled = true;
  const run = (deadline?: IdleDeadline) => {
    idleScheduled = false;
    let budget = 1500;
    for (const root of idleQueue) {
      idleQueue.delete(root);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
      for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
        const el = node as Element;
        if (el.shadowRoot) adoptShadow(el.shadowRoot);
        if (el instanceof HTMLElement && !el.matches(MEDIA)) void checkBackground(el);
        if (--budget <= 0) break;
      }
      if (budget <= 0 || (deadline && deadline.timeRemaining() < 2)) {
        if (budget <= 0) idleQueue.add(root); // finish later; already-checked elements are skipped quickly
        break;
      }
    }
    if (idleQueue.size && !idleScheduled) {
      idleScheduled = true;
      schedule(run);
    }
  };
  schedule(run);
}

function schedule(fn: (deadline?: IdleDeadline) => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 1500 });
  else setTimeout(fn, 200);
}

function adoptShadow(root: ShadowRoot): void {
  if (shadowRoots.has(root)) return;
  shadowRoots.add(root);
  if (enabled) addShadowSheet(root);
  scan(root);
  observer.observe(root, OBSERVE);
}

function addShadowSheet(root: ShadowRoot): void {
  try {
    shadowSheet ??= (() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(shadowCss);
      return sheet;
    })();
    if (!root.adoptedStyleSheets.includes(shadowSheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, shadowSheet];
  } catch {
    // Older browsers without constructable stylesheets: images in shadow roots are still checked, just not pre-blurred.
  }
}

function removeShadowSheet(root: ShadowRoot): void {
  if (shadowSheet) root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== shadowSheet);
}

const OBSERVE: MutationObserverInit = {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['src', 'srcset', 'poster', 'href', 'style', 'class'],
};

const observer = new MutationObserver((records) => {
  if (!enabled) return;
  for (const r of records) {
    if (r.type === 'childList') {
      r.addedNodes.forEach((n) => {
        if (n instanceof Element) {
          scan(n);
          queueIdle(n);
        }
      });
    } else if (r.target instanceof Element) {
      const el = r.target;
      if (el.matches(MEDIA)) {
        if (r.attributeName === 'src' || r.attributeName === 'srcset' || r.attributeName === 'href') {
          // New picture: blur again right away, before it paints.
          if (el.getAttribute(ATTR) !== 'hide') el.removeAttribute(ATTR);
          checkedSrc.delete(el);
          watch(el);
        } else if (r.attributeName === 'poster') {
          watch(el);
        }
      } else if (r.attributeName === 'style' || r.attributeName === 'class') {
        if (el instanceof HTMLElement) queueIdle(el);
      }
    }
  }
});

function start(): void {
  scan(document);
  observer.observe(document.documentElement, OBSERVE);
  const whenReady = () => queueIdle(document.documentElement);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', whenReady, { once: true });
  else whenReady();
}

function setEnabled(on: boolean): void {
  enabled = on;
  if (on) document.documentElement.removeAttribute('data-sf-off');
  else document.documentElement.setAttribute('data-sf-off', '');
  for (const root of shadowRoots) (on ? addShadowSheet : removeShadowSheet)(root);
}

void chrome.storage.local.get(KEY.effective).then((raw) => {
  const eff = raw[KEY.effective] ? sanitize(raw[KEY.effective]) : null;
  // Before the background has written settings (first seconds after install) the filter is on.
  setEnabled(eff ? eff.images : true);
  if (enabled) start();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[KEY.effective]) return;
  const eff = sanitize(changes[KEY.effective].newValue);
  const was = enabled;
  setEnabled(eff.images);
  if (eff.images && !was) start();
  if (eff.images && was) {
    // Stricter or looser: check everything again with the new level.
    document.querySelectorAll(`[${ATTR}]`).forEach((el) => {
      checkedSrc.delete(el);
      if (eff.strictness === 'strict' && el.getAttribute(ATTR) === 'show') el.removeAttribute(ATTR);
      watch(el);
    });
  }
});
