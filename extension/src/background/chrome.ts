import type { OffscreenRequest, OffscreenResponse } from '../shared/messages.js';
import type { Prediction } from '../shared/decide.js';
import { startBackground } from './main.js';

// Chrome, Edge, Brave, Opera: the service worker has no DOM, so images go to an offscreen document.
let ready: Promise<void> | null = null;

/** Creates the offscreen document once; every caller waits on the same promise, so two can't race. */
function ensureOffscreen(): Promise<void> {
  ready ??= (async () => {
    const url = chrome.runtime.getURL('offscreen.html');
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType],
      documentUrls: [url],
    });
    if (contexts.length > 0) return;
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['BLOBS' as chrome.offscreen.Reason, 'DOM_SCRAPING' as chrome.offscreen.Reason],
      justification: 'Decodes images and checks them with a model that runs on this device.',
    });
  })();
  ready.catch(() => {
    ready = null;
  });
  return ready;
}

async function send(message: OffscreenRequest): Promise<OffscreenResponse | undefined> {
  try {
    return (await chrome.runtime.sendMessage(message)) as OffscreenResponse | undefined;
  } catch {
    // The document was closed (browser memory saver, crash): make it again once.
    ready = null;
    await ensureOffscreen();
    return (await chrome.runtime.sendMessage(message)) as OffscreenResponse | undefined;
  }
}

async function classify(src: string): Promise<Prediction[]> {
  await ensureOffscreen();
  const message: OffscreenRequest = { target: 'offscreen', type: 'classify', src };
  const res = await send(message);
  if (!res?.predictions) throw new Error(res?.error ?? 'no answer');
  return res.predictions;
}

startBackground(classify);
