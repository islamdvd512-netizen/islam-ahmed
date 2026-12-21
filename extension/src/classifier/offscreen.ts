import type { OffscreenRequest, OffscreenResponse } from '../shared/messages.js';
import { classify } from './classifier.js';

// Chrome only: the background service worker has no DOM or WebGL, so it hands images to this hidden page.
chrome.runtime.onMessage.addListener((message: OffscreenRequest, _sender, sendResponse: (r: OffscreenResponse) => void) => {
  if (message?.target !== 'offscreen' || message.type !== 'classify') return false;
  classify(message.src).then(
    (predictions) => sendResponse({ predictions }),
    (err: unknown) => sendResponse({ predictions: null, error: err instanceof Error ? err.message : String(err) }),
  );
  return true;
});
