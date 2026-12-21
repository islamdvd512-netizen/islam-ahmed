/**
 * Recognises explicit searches. Used to stop the results page from loading on search engines and social sites.
 *
 * Matching works on normalised words, not raw substrings, so ordinary words that happen to contain a short
 * explicit word are left alone. Searches about getting help (addiction, recovery, quitting) are never blocked.
 */

/** Whole words. */
const WORDS = [
  // English
  'porn', 'porno', 'porns', 'pornos', 'pron', 'xxx', 'nsfw', 'nude', 'nudes', 'naked', 'nudity',
  'hentai', 'rule34', 'r34', 'milf', 'milfs', 'camgirl', 'camgirls', 'camboy', 'boobs', 'boobies', 'tits', 'titties',
  'pussy', 'blowjob', 'blowjobs', 'handjob', 'cumshot', 'creampie', 'gangbang', 'threesome', 'bukkake', 'bdsm',
  'erotic', 'erotica', 'striptease', 'stripper', 'strippers', 'upskirt', 'nipslip', 'onlyfans', 'fansly', 'pornhub',
  'xvideos', 'xvideo', 'xnxx', 'xhamster', 'redtube', 'youporn', 'spankbang', 'brazzers', 'bangbros', 'chaturbate',
  'stripchat', 'livejasmin', 'bongacams', 'camsoda', 'nhentai', 'eporner', 'motherless', 'tnaflix', 'xxnx', 'xnx',
  'sexting', 'sexcam', 'sexcams', 'sexvideo', 'sexvideos', 'hotsex', 'freesex', 'sextape', 'deepnude',
  // Franco-Arabic (Arabic written in Latin letters)
  'sks', 'seks', 'sexy', 'neek', 'nek', 'aflamsks', 'sharmota', 'sharmoota', 'manyok',
  // Arabic, after normalisation (see normalize): no diacritics, ا for all alef forms, ه for ة, ي for ى
  'سكس', 'سكسي', 'سكسيه', 'بورن', 'بورنو', 'نيك', 'نياكه', 'منيوك', 'اباحي', 'اباحيه', 'اباحيات', 'عاري', 'عاريه',
  'عاريات', 'عراه', 'شرموطه', 'شراميط', 'قحبه', 'قحاب', 'بزاز', 'طيز', 'زب', 'كس', 'هنتاي', 'اونلي فانز',
];

/** Distinctive stems that also count inside longer words, e.g. "pornstar", "xvideos2", "الاباحيه". Short Arabic words are not stems: "سكس" is inside "سكسونيا" (Saxony), "نيك" inside "تكنيك". */
const STEMS = ['porn', 'hentai', 'xvideo', 'xnxx', 'xhamster', 'onlyfans', 'pornhub', 'اباحي'];

/** Word pairs (after normalisation). */
const PHRASES = [
  'sex video', 'sex videos', 'sex tape', 'sex scene', 'sex scenes', 'sex movie', 'sex movies', 'sex film', 'sex films',
  'sex chat', 'sex cam', 'sex pics', 'sex photos', 'sex gif', 'sex clip', 'sex clips', 'having sex', 'hot sex',
  'free sex', 'sex hd', 'sex girls', 'sex xxx', 'naked girls', 'naked women', 'hot girls naked', 'without clothes',
  'aflam sex', 'aflam sks', 'sex araby', 'sex arab', 'sex masry', 'sks masry', 'sks araby',
  'افلام جنس', 'فيلم جنسي', 'افلام جنسيه', 'مقاطع جنسيه', 'مقاطع جنس', 'صور جنسيه', 'صور عاريه', 'بدون ملابس',
  'افلام للكبار', 'للكبار فقط', 'افلام ساخنه', 'مقاطع ساخنه', 'بنات عاريه', 'رقص عاري',
];

/** Searches that look for help, information or recovery are never blocked. */
const HELP = [
  'addiction', 'addicted', 'addict', 'recovery', 'recovering', 'quit', 'quitting', 'nofap', 'rehab', 'therapy',
  'therapist', 'blocker', 'harms', 'prevention', 'parental',
  'ادمان', 'علاج', 'تعافي', 'التعافي', 'اقلاع', 'الاقلاع', 'التخلص', 'اضرار', 'حكم', 'توبه', 'الوقايه', 'حجب',
];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };

const wordSet = new Set(WORDS);
const helpSet = new Set(HELP);

/** Lowercase, strip accents and Arabic diacritics, unify Arabic letter forms. */
export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '') // harakat, superscript alef, tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
}

/** Words of a query, as written (lowercased and normalised). */
export function words(text: string): string[] {
  const out: string[] = [];
  for (const raw of normalize(text).split(/[\s+_,;:/|\\()[\]{}"'“”«»،؟?.\-–—]+/u)) {
    const w = raw.replace(/[*#^~`]/g, '');
    if (w) out.push(w);
  }
  return joinSpelledOut(out);
}

/** "p o r n" and "x x x" are joined back into one word. */
function joinSpelledOut(list: string[]): string[] {
  const out: string[] = [];
  let run = '';
  for (const w of list) {
    if ([...w].length === 1) {
      run += w;
      continue;
    }
    if (run) out.push(run);
    run = '';
    out.push(w);
  }
  if (run) out.push(run);
  return out;
}

/** Ways a word may be disguised: "p0rn" → "porn", "pooorn" → "porn", "n.u.d.e" → "nude". */
export function variants(word: string): string[] {
  const out = new Set<string>([word]);
  const letters = word.replace(/[^\p{L}\p{N}@$!]/gu, '');
  out.add(letters);
  if (/[a-z]/.test(letters)) {
    const leet = [...letters].map((c) => LEET[c] ?? c).join('');
    out.add(leet);
    out.add(leet.replace(/(.)\1{2,}/gu, '$1'));
  } else {
    out.add(letters.replace(/(.)\1{2,}/gu, '$1'));
  }
  out.delete('');
  return [...out];
}

function matchesWord(w: string): boolean {
  if (wordSet.has(w)) return true;
  if (w.startsWith('ال') && wordSet.has(w.slice(2))) return true;
  return STEMS.some((stem) => w.includes(stem));
}

export function isExplicitQuery(query: string): boolean {
  const list = words(query);
  if (list.length === 0) return false;
  const forms = list.map(variants);
  if (forms.some((v) => v.some((w) => helpSet.has(w)))) return false;
  if (forms.some((v) => v.some(matchesWord))) return true;
  // Phrases, compared with the plainest form of each word.
  const plain = forms.map((v) => v[v.length - 1] ?? '');
  const sequences = [list, plain];
  for (const seq of sequences) {
    const joined = ` ${seq.join(' ')} `;
    if (PHRASES.some((p) => joined.includes(` ${p} `))) return true;
    if (WORDS.some((w) => w.includes(' ') && joined.includes(` ${w} `))) return true;
  }
  return false;
}

interface Engine {
  host: RegExp;
  path?: RegExp;
  params?: string[];
  /** The query is part of the path, e.g. /search/<query>. */
  pathQuery?: RegExp;
}

const ENGINES: Engine[] = [
  { host: /(^|\.)google\.[a-z.]+$/, path: /^\/(search|images|webhp|$)/, params: ['q', 'as_q', 'as_epq', 'oq'] },
  { host: /(^|\.)bing\.com$/, params: ['q'] },
  { host: /(^|\.)duckduckgo\.com$/, params: ['q'] },
  { host: /(^|\.)search\.yahoo\.com$/, params: ['p', 'q'] },
  { host: /(^|\.)yandex\.[a-z.]+$/, params: ['text'] },
  { host: /(^|\.)(ecosia\.org|search\.brave\.com|qwant\.com|startpage\.com|you\.com|presearch\.com)$/, params: ['q', 'query'] },
  { host: /(^|\.)baidu\.com$/, params: ['wd', 'word'] },
  { host: /(^|\.)youtube\.com$/, path: /^\/results/, params: ['search_query', 'q'] },
  { host: /(^|\.)(x|twitter)\.com$/, path: /^\/search/, params: ['q'] },
  { host: /(^|\.)reddit\.com$/, path: /\/search/, params: ['q'] },
  { host: /(^|\.)tiktok\.com$/, path: /^\/search/, params: ['q'] },
  { host: /(^|\.)pinterest\.[a-z.]+$/, path: /^\/search/, params: ['q'] },
  { host: /(^|\.)facebook\.com$/, path: /^\/search/, params: ['q'] },
  { host: /(^|\.)tumblr\.com$/, pathQuery: /^\/(?:search|tagged)\/([^/?#]+)/ },
  { host: /(^|\.)instagram\.com$/, pathQuery: /^\/explore\/(?:tags|search\/keyword)\/([^/?#]+)/ },
  { host: /(^|\.)tiktok\.com$/, pathQuery: /^\/tag\/([^/?#]+)/ },
];

/** The search text in a search-engine or social-site URL, or null if the URL isn't a search. */
export function searchQuery(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  const parts: string[] = [];
  for (const e of ENGINES) {
    if (!e.host.test(host)) continue;
    if (e.path && !e.path.test(url.pathname)) continue;
    for (const p of e.params ?? []) {
      for (const v of url.searchParams.getAll(p)) if (v) parts.push(v);
    }
    // Some engines also keep the query after "#".
    if (e.params && url.hash.includes('=')) {
      const h = new URLSearchParams(url.hash.slice(1));
      for (const p of e.params) for (const v of h.getAll(p)) if (v) parts.push(v);
    }
    const m = e.pathQuery?.exec(url.pathname);
    if (m?.[1]) {
      try {
        parts.push(decodeURIComponent(m[1].replace(/\+/g, ' ')));
      } catch {
        parts.push(m[1]);
      }
    }
  }
  return parts.length ? parts.join(' ') : null;
}

export function isExplicitSearchUrl(href: string): boolean {
  const q = searchQuery(href);
  return q !== null && isExplicitQuery(q);
}
