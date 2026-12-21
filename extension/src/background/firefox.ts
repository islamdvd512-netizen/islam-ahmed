import { classify } from '../classifier/classifier.js';
import { startBackground } from './main.js';

// Firefox: the background script runs in a page with a DOM and WebGL, so the model runs here directly.
startBackground(classify);
