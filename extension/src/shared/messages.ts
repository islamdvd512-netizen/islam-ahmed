import type { Prediction, Verdict } from './decide.js';
import type { Pending, Settings } from './settings.js';

export interface Stats {
  /** Images and video frames hidden. */
  images: number;
  /** Images checked on this device. */
  checked: number;
  pages: number;
  searches: number;
  since: number;
}

export const EMPTY_STATS: Stats = { images: 0, checked: 0, pages: 0, searches: 0, since: 0 };

/** Storage keys (chrome.storage.local). */
export const KEY = {
  settings: 'settings',
  pending: 'pending',
  stats: 'stats',
  /** The settings that apply right now (user settings plus administrator settings), read by content scripts. */
  effective: 'effective',
} as const;

export type CheckKind = 'image' | 'frame' | 'background' | 'poster';

export interface CheckRequest {
  type: 'check';
  kind: CheckKind;
  /** The image address (http, https or data URL). */
  src?: string;
  /** A JPEG data URL the content script drew itself (same-origin images, video frames). */
  pixels?: string;
  /** Identifies the image for the cache; set when `pixels` is used. */
  key?: string;
}

export interface CheckResponse {
  verdict: Verdict;
  /** Only in test builds. */
  predictions?: Prediction[] | null;
}

export interface State {
  settings: Settings;
  effective: Settings;
  pending: Pending | null;
  stats: Stats;
  managed: boolean;
  locked: boolean;
  hostAccess: boolean;
  now: number;
}

export type Request =
  | CheckRequest
  | { type: 'state' }
  | { type: 'change'; change: Partial<Settings> }
  | { type: 'cancel-pending' }
  | { type: 'blocked-page'; reason: string }
  | { type: 'test:predictions'; src: string };

export interface ChangeResponse {
  state: State;
  applied: boolean;
  waiting: boolean;
  error?: 'managed';
}

/** Messages to the offscreen document (Chrome) that hosts the image model. */
export interface OffscreenRequest {
  target: 'offscreen';
  type: 'classify';
  src: string;
}

export interface OffscreenResponse {
  predictions: Prediction[] | null;
  error?: string;
}
