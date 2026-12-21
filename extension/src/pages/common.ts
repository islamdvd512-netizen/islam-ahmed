import { resolveLanguage, translator, type MessageKey } from '../shared/i18n.js';
import { KEY } from '../shared/messages.js';
import { sanitize, type Language } from '../shared/settings.js';

export type T = ReturnType<typeof translator>;

export async function currentLanguage(): Promise<Language> {
  const raw = await chrome.storage.local.get(KEY.settings);
  return sanitize(raw[KEY.settings]).language;
}

/** Fill [data-t] elements and set the page direction. */
export function localize(setting: Language): T {
  const lang = resolveLanguage(setting, navigator.language);
  const t = translator(lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll<HTMLElement>('[data-t]').forEach((el) => {
    el.textContent = t(el.dataset.t as MessageKey);
  });
  document.title = t('appName');
  return t;
}

export function send<R>(message: unknown): Promise<R> {
  return chrome.runtime.sendMessage(message) as Promise<R>;
}
