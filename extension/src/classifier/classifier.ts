import * as tf from '@tensorflow/tfjs';
import { load, type NSFWJS } from 'nsfwjs/core';
import type { Prediction } from '../shared/decide.js';

/**
 * Runs the image model on this device. Lives in a page with a DOM (Chrome's offscreen document,
 * Firefox's background page) so it can decode images and use WebGL.
 */

const SIZE = 224;
const MAX_BYTES = 20 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;
const PARALLEL = 2;

let model: Promise<NSFWJS> | null = null;

function getModel(): Promise<NSFWJS> {
  model ??= (async () => {
    tf.enableProdMode();
    try {
      if (!(await tf.setBackend('webgl'))) throw new Error('no webgl');
    } catch {
      await tf.setBackend('cpu');
    }
    await tf.ready();
    const m = await load(chrome.runtime.getURL('model/model.json'), { type: 'graph', size: SIZE });
    // Warm up so the first real image isn't slow.
    const warm = tf.zeros([SIZE, SIZE, 3], 'int32') as tf.Tensor3D;
    await m.classify(warm, 5);
    warm.dispose();
    return m;
  })();
  model.catch(() => {
    model = null;
  });
  return model;
}

let running = 0;
const waiting: Array<() => void> = [];

async function slot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    return await work();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

async function fetchImage(src: string): Promise<Blob> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(src, { credentials: 'include', signal: ctrl.signal, cache: 'force-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const length = Number(res.headers.get('content-length') ?? 0);
    if (length > MAX_BYTES) throw new Error('too large');
    const blob = await res.blob();
    if (blob.size > MAX_BYTES) throw new Error('too large');
    return blob;
  } finally {
    clearTimeout(timer);
  }
}

async function decode(blob: Blob): Promise<CanvasImageSource & { width: number; height: number }> {
  try {
    return await createImageBitmap(blob);
  } catch {
    // SVG and a few other formats only decode through an <img>.
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(SIZE, SIZE) : null;

function pixels(source: CanvasImageSource): ImageData {
  const c = canvas ?? Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const ctx = c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(source, 0, 0, SIZE, SIZE);
  return ctx.getImageData(0, 0, SIZE, SIZE);
}

function testPredictions(src: string): Prediction[] | undefined {
  if (!__TEST__) return undefined;
  if (src.includes('sf-test-explicit')) {
    return [
      { className: 'Porn', probability: 0.96 },
      { className: 'Sexy', probability: 0.02 },
      { className: 'Neutral', probability: 0.01 },
      { className: 'Hentai', probability: 0.005 },
      { className: 'Drawing', probability: 0.005 },
    ];
  }
  if (src.includes('sf-test-fail')) throw new Error('test failure');
  return undefined;
}

/** Predictions for an image, or throws if it can't be loaded or decoded. */
export async function classify(src: string): Promise<Prediction[]> {
  const forced = testPredictions(src);
  if (forced) return forced;
  return slot(async () => {
    const [m, blob] = await Promise.all([getModel(), fetchImage(src)]);
    const image = await decode(blob);
    if (image.width < 2 || image.height < 2) throw new Error('empty image');
    const data = pixels(image);
    if ('close' in image && typeof image.close === 'function') image.close();
    const result = await m.classify(data, 5);
    return result.map((p) => ({ className: p.className as Prediction['className'], probability: p.probability }));
  });
}

export function backend(): string {
  return tf.getBackend();
}
