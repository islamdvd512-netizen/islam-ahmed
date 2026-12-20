import type { Language } from './settings.js';

const en = {
  appName: 'Steadfast',
  'status.on': 'Protection is on',
  'status.partial': 'Some protection is off',
  'status.managed': 'Settings are managed by Steadfast on this computer.',
  'stats.title': 'Since installed',
  'stats.images': { one: '{n} image hidden', other: '{n} images hidden' },
  'stats.pages': { one: '{n} page blocked', other: '{n} pages blocked' },
  'stats.searches': { one: '{n} search blocked', other: '{n} searches blocked' },
  'stats.checked': { one: '{n} image checked on this device', other: '{n} images checked on this device' },
  'opt.images': 'Hide explicit images and videos',
  'opt.imagesHint': 'Images are checked on this device. Nothing is uploaded.',
  'opt.safeSearch': 'Force safe search and YouTube restricted mode',
  'opt.blockSites': 'Block adult sites',
  'opt.blockSearches': 'Block explicit searches',
  'opt.strictness': 'How strict',
  'strict.relaxed': 'Relaxed: only explicit images',
  'strict.balanced': 'Balanced: explicit and very revealing images',
  'strict.strict': 'Strict: anything revealing; images that can’t be checked stay hidden',
  'opt.delay': 'Wait before loosening',
  'delay.0': 'No wait',
  'delay.15': '15 minutes',
  'delay.60': '1 hour',
  'delay.240': '4 hours',
  'delay.1440': '24 hours',
  'opt.language': 'Language',
  'lang.auto': 'Same as browser',
  'sites.title': 'Your blocked sites',
  'sites.placeholder': 'example.com',
  'sites.add': 'Block',
  'sites.remove': 'Remove',
  'sites.empty': 'No sites added yet.',
  'sites.invalid': 'Enter a site name such as example.com.',
  'pending.title': 'Waiting to loosen',
  'pending.body': 'These changes apply {when}. Changed your mind? Cancel them.',
  'pending.cancel': 'Keep protection',
  'pending.images': 'Image filter off',
  'pending.safeSearch': 'Safe search off',
  'pending.blockSites': 'Site blocking off',
  'pending.blockSearches': 'Search blocking off',
  'pending.strictness': 'Less strict: {value}',
  'pending.delay': 'Shorter wait: {value}',
  'pending.sites': { one: '{n} site removed from your list', other: '{n} sites removed from your list' },
  'saved.later': 'Saved. Loosening applies after the wait.',
  'saved.now': 'Saved.',
  'perm.title': 'One more step',
  'perm.body': 'Allow Steadfast on all sites so it can check images and block pages.',
  'perm.button': 'Allow on all sites',
  'blocked.title': 'This page is blocked',
  'blocked.site': 'Steadfast blocked this site.',
  'blocked.custom': 'This site is on your blocked list.',
  'blocked.search': 'Steadfast blocked this search.',
  'blocked.back': 'Go back',
  'blocked.breathe': 'Breathe with me',
  'breathe.in': 'Breathe in',
  'breathe.hold': 'Hold',
  'breathe.out': 'Breathe out',
  'blocked.tips': 'Try one: stand up and drink water, walk for five minutes, message someone you trust, or step away from the screen.',
  'hidden.label': 'Hidden by Steadfast',
  'time.minutes': { one: 'in {n} minute', other: 'in {n} minutes' },
  'time.hours': { one: 'in about {n} hour', other: 'in about {n} hours' },
  'time.soon': 'in a moment',
} as const;

type Key = keyof typeof en;
type Entry = string | Partial<Record<Intl.LDMLPluralRule, string>>;

const ar: Record<Key, Entry> = {
  appName: 'ثبات',
  'status.on': 'الحماية مفعّلة',
  'status.partial': 'بعض الحماية متوقفة',
  'status.managed': 'الإعدادات يديرها تطبيق ثبات على هذا الجهاز.',
  'stats.title': 'منذ التثبيت',
  'stats.images': { zero: 'لم تُخفَ أي صورة', one: 'أُخفيت صورة واحدة', two: 'أُخفيت صورتان', few: 'أُخفيت {n} صور', many: 'أُخفيت {n} صورة', other: 'أُخفيت {n} صورة' },
  'stats.pages': { zero: 'لم تُحظر أي صفحة', one: 'حُظرت صفحة واحدة', two: 'حُظرت صفحتان', few: 'حُظرت {n} صفحات', many: 'حُظرت {n} صفحة', other: 'حُظرت {n} صفحة' },
  'stats.searches': { zero: 'لم يُحظر أي بحث', one: 'حُظر بحث واحد', two: 'حُظر بحثان', few: 'حُظرت {n} عمليات بحث', many: 'حُظرت {n} عملية بحث', other: 'حُظرت {n} عملية بحث' },
  'stats.checked': { zero: 'لم تُفحص أي صورة بعد', one: 'فُحصت صورة واحدة على هذا الجهاز', two: 'فُحصت صورتان على هذا الجهاز', few: 'فُحصت {n} صور على هذا الجهاز', many: 'فُحصت {n} صورة على هذا الجهاز', other: 'فُحصت {n} صورة على هذا الجهاز' },
  'opt.images': 'إخفاء الصور والفيديوهات الفاضحة',
  'opt.imagesHint': 'تُفحص الصور على هذا الجهاز. لا يُرفع أي شيء.',
  'opt.safeSearch': 'فرض البحث الآمن ووضع يوتيوب المقيّد',
  'opt.blockSites': 'حظر المواقع الإباحية',
  'opt.blockSearches': 'حظر عمليات البحث الفاضحة',
  'opt.strictness': 'مستوى الصرامة',
  'strict.relaxed': 'مخفّف: الصور الفاضحة فقط',
  'strict.balanced': 'متوازن: الصور الفاضحة والكاشفة جدًا',
  'strict.strict': 'صارم: كل صورة كاشفة، والصور التي يتعذّر فحصها تبقى مخفية',
  'opt.delay': 'الانتظار قبل التخفيف',
  'delay.0': 'بدون انتظار',
  'delay.15': '15 دقيقة',
  'delay.60': 'ساعة',
  'delay.240': '4 ساعات',
  'delay.1440': '24 ساعة',
  'opt.language': 'اللغة',
  'lang.auto': 'مثل المتصفح',
  'sites.title': 'المواقع التي حظرتها',
  'sites.placeholder': 'example.com',
  'sites.add': 'حظر',
  'sites.remove': 'إزالة',
  'sites.empty': 'لم تُضف أي مواقع بعد.',
  'sites.invalid': 'اكتب اسم موقع مثل example.com.',
  'pending.title': 'بانتظار التخفيف',
  'pending.body': 'ستُطبَّق هذه التغييرات {when}. غيّرت رأيك؟ ألغِها.',
  'pending.cancel': 'أبقِ الحماية',
  'pending.images': 'إيقاف فلتر الصور',
  'pending.safeSearch': 'إيقاف البحث الآمن',
  'pending.blockSites': 'إيقاف حظر المواقع',
  'pending.blockSearches': 'إيقاف حظر البحث',
  'pending.strictness': 'صرامة أقل: {value}',
  'pending.delay': 'انتظار أقصر: {value}',
  'pending.sites': { zero: 'لا مواقع', one: 'إزالة موقع واحد من قائمتك', two: 'إزالة موقعين من قائمتك', few: 'إزالة {n} مواقع من قائمتك', many: 'إزالة {n} موقعًا من قائمتك', other: 'إزالة {n} موقع من قائمتك' },
  'saved.later': 'حُفظ. التخفيف يُطبَّق بعد مدة الانتظار.',
  'saved.now': 'حُفظ.',
  'perm.title': 'خطوة أخيرة',
  'perm.body': 'اسمح لثبات بالعمل على كل المواقع ليتمكن من فحص الصور وحظر الصفحات.',
  'perm.button': 'السماح على كل المواقع',
  'blocked.title': 'هذه الصفحة محظورة',
  'blocked.site': 'حظر ثبات هذا الموقع.',
  'blocked.custom': 'هذا الموقع في قائمة المواقع التي حظرتها.',
  'blocked.search': 'حظر ثبات هذا البحث.',
  'blocked.back': 'رجوع',
  'blocked.breathe': 'تنفّس معي',
  'breathe.in': 'شهيق',
  'breathe.hold': 'احبس',
  'breathe.out': 'زفير',
  'blocked.tips': 'جرّب واحدة: قم واشرب ماء، امشِ خمس دقائق، راسل شخصًا تثق به، أو ابتعد عن الشاشة.',
  'hidden.label': 'أخفاها ثبات',
  'time.minutes': { zero: 'خلال لحظات', one: 'خلال دقيقة', two: 'خلال دقيقتين', few: 'خلال {n} دقائق', many: 'خلال {n} دقيقة', other: 'خلال {n} دقيقة' },
  'time.hours': { zero: 'خلال لحظات', one: 'خلال ساعة تقريبًا', two: 'خلال ساعتين تقريبًا', few: 'خلال {n} ساعات تقريبًا', many: 'خلال {n} ساعة تقريبًا', other: 'خلال {n} ساعة تقريبًا' },
  'time.soon': 'خلال لحظات',
};

const tables: Record<'en' | 'ar', Record<Key, Entry>> = { en: en as Record<Key, Entry>, ar };

export type MessageKey = Key;

export function resolveLanguage(setting: Language, browserLanguage: string): 'en' | 'ar' {
  if (setting === 'en' || setting === 'ar') return setting;
  return browserLanguage.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

export function translator(lang: 'en' | 'ar') {
  const plural = new Intl.PluralRules(lang);
  const nf = new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en');
  return function t(key: Key, vars: Record<string, string | number> = {}): string {
    let entry = tables[lang][key] ?? tables.en[key];
    if (typeof entry !== 'string') {
      const n = Number(vars.n ?? 0);
      entry = entry[plural.select(n)] ?? entry.other ?? '';
    }
    return entry.replace(/\{(\w+)\}/g, (_, name: string) => {
      const v = vars[name];
      if (v === undefined) return '';
      return typeof v === 'number' ? nf.format(v) : v;
    });
  };
}

export function keys(): Key[] {
  return Object.keys(en) as Key[];
}

export function arabicKeys(): string[] {
  return Object.keys(ar);
}

export function formatWait(t: ReturnType<typeof translator>, ms: number): string {
  const minutes = Math.ceil(ms / 60000);
  if (minutes <= 0) return t('time.soon');
  if (minutes < 90) return t('time.minutes', { n: minutes });
  return t('time.hours', { n: Math.round(minutes / 60) });
}
