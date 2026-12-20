import type { Settings } from './settings.js';

/**
 * Browser network rules (declarativeNetRequest). The browser applies them itself, before a request leaves,
 * so they work even while the extension's background script is asleep.
 */

export type Rule = chrome.declarativeNetRequest.Rule;

/** Well-known adult sites. The desktop app's DNS filter covers far more; this list protects browsers on its own. */
export const ADULT_SITES = [
  'pornhub.com', 'pornhub.org', 'xvideos.com', 'xvideos2.com', 'xvideos.es', 'xnxx.com', 'xnxx.tv', 'xhamster.com',
  'xhamster.desi', 'xhamster2.com', 'xhamsterlive.com', 'redtube.com', 'youporn.com', 'tube8.com', 'spankbang.com',
  'eporner.com', 'tnaflix.com', 'empflix.com', 'drtuber.com', 'txxx.com', 'hclips.com', 'upornia.com', 'porntrex.com',
  'beeg.com', 'motherless.com', 'heavy-r.com', 'thumbzilla.com', 'youjizz.com', 'sunporno.com', 'porn.com',
  'porndig.com', 'pornone.com', 'hqporner.com', 'daftsex.com', 'xxxbunker.com', 'ixxx.com', 'pornmd.com',
  'brazzers.com', 'bangbros.com', 'realitykings.com', 'naughtyamerica.com', 'mofos.com', 'digitalplayground.com',
  'evilangel.com', 'kink.com', 'teamskeet.com', 'onlyfans.com', 'fansly.com', 'manyvids.com', 'clips4sale.com',
  'chaturbate.com', 'stripchat.com', 'livejasmin.com', 'bongacams.com', 'camsoda.com', 'cam4.com', 'myfreecams.com',
  'flirt4free.com', 'streamate.com', 'imlive.com', 'nhentai.net', 'hentaihaven.xxx', 'hanime.tv', 'rule34.xxx',
  'rule34.paheal.net', 'e-hentai.org', 'exhentai.org', 'gelbooru.com', 'danbooru.donmai.us', 'hentai2read.com',
  'literotica.com', 'sex.com', 'xxx.com', 'adultfriendfinder.com', 'fapello.com', 'thothub.to', 'erome.com',
  'redgifs.com', 'scrolller.com', 'imagefap.com', 'motherless.com', 'efukt.com', 'sxyprn.com', 'porngo.com',
  'fuq.com', 'nuvid.com', 'gotporn.com', 'anysex.com', 'vjav.com', 'javhd.com', 'javlibrary.com', 'missav.com',
  'pornpics.com', 'pichunter.com', 'sexvid.xxx', 'xmegadrive.com',
];

/** Site names with these words are blocked as well (matched in the host name only). */
export const HOST_WORDS = [
  'porn', 'hentai', 'xvideo', 'xnxx', 'xhamster', 'redtube', 'youporn', 'spankbang', 'brazzers', 'chaturbate',
  'stripchat', 'livejasmin', 'bongacams', 'camsoda', 'onlyfans', 'nhentai', 'rule34', 'xxxvideo', 'sexcam',
  'freesex', 'sextube', 'xxxtube', 'fuckbook', 'nudes', 'milf',
];

/** Google's search domains. */
export const GOOGLE_DOMAINS = [
  'google.com', 'google.ad', 'google.ae', 'google.com.af', 'google.com.ag', 'google.al', 'google.am', 'google.co.ao',
  'google.com.ar', 'google.as', 'google.at', 'google.com.au', 'google.az', 'google.ba', 'google.com.bd', 'google.be',
  'google.bf', 'google.bg', 'google.com.bh', 'google.bi', 'google.bj', 'google.com.bn', 'google.com.bo',
  'google.com.br', 'google.bs', 'google.bt', 'google.co.bw', 'google.by', 'google.com.bz', 'google.ca', 'google.cat',
  'google.cd', 'google.cf', 'google.cg', 'google.ch', 'google.ci', 'google.co.ck', 'google.cl', 'google.cm',
  'google.cn', 'google.com.co', 'google.co.cr', 'google.com.cu', 'google.cv', 'google.com.cy', 'google.cz',
  'google.de', 'google.dj', 'google.dk', 'google.dm', 'google.com.do', 'google.dz', 'google.com.ec', 'google.ee',
  'google.com.eg', 'google.es', 'google.com.et', 'google.fi', 'google.com.fj', 'google.fm', 'google.fr', 'google.ga',
  'google.ge', 'google.gg', 'google.com.gh', 'google.com.gi', 'google.gl', 'google.gm', 'google.gr', 'google.com.gt',
  'google.gy', 'google.com.hk', 'google.hn', 'google.hr', 'google.ht', 'google.hu', 'google.co.id', 'google.ie',
  'google.co.il', 'google.im', 'google.co.in', 'google.iq', 'google.is', 'google.it', 'google.je', 'google.com.jm',
  'google.jo', 'google.co.jp', 'google.co.ke', 'google.com.kh', 'google.ki', 'google.kg', 'google.co.kr',
  'google.com.kw', 'google.kz', 'google.la', 'google.com.lb', 'google.li', 'google.lk', 'google.co.ls', 'google.lt',
  'google.lu', 'google.lv', 'google.com.ly', 'google.co.ma', 'google.md', 'google.me', 'google.mg', 'google.mk',
  'google.ml', 'google.com.mm', 'google.mn', 'google.com.mt', 'google.mu', 'google.mv', 'google.mw', 'google.com.mx',
  'google.com.my', 'google.co.mz', 'google.com.na', 'google.com.ng', 'google.com.ni', 'google.ne', 'google.nl',
  'google.no', 'google.com.np', 'google.nr', 'google.nu', 'google.co.nz', 'google.com.om', 'google.com.pa',
  'google.com.pe', 'google.com.pg', 'google.com.ph', 'google.com.pk', 'google.pl', 'google.pn', 'google.com.pr',
  'google.ps', 'google.pt', 'google.com.py', 'google.com.qa', 'google.ro', 'google.rs', 'google.ru', 'google.rw',
  'google.com.sa', 'google.com.sb', 'google.sc', 'google.se', 'google.com.sg', 'google.sh', 'google.si', 'google.sk',
  'google.com.sl', 'google.sn', 'google.so', 'google.sm', 'google.sr', 'google.st', 'google.com.sv', 'google.td',
  'google.tg', 'google.co.th', 'google.com.tj', 'google.tl', 'google.tm', 'google.tn', 'google.to', 'google.com.tr',
  'google.tt', 'google.com.tw', 'google.co.tz', 'google.com.ua', 'google.co.ug', 'google.co.uk', 'google.com.uy',
  'google.co.uz', 'google.com.vc', 'google.co.ve', 'google.co.vi', 'google.com.vn', 'google.vu', 'google.ws',
  'google.co.za', 'google.co.zm', 'google.co.zw',
];

/** Top-level domains that exist for adult content. */
export const ADULT_TLDS = ['xxx', 'porn', 'adult', 'sex'];

export const BLOCKED_PAGE = '/blocked.html';

const RULE = {
  // Safe search (allow rules must outrank the redirects they protect).
  googleFixValue: 1,
  googleAllow: 2,
  googleAdd: 3,
  bingFixValue: 4,
  bingAllow: 5,
  bingAdd: 6,
  ddgFixValue: 7,
  ddgAllow: 8,
  ddgAdd: 9,
  yahooFixValue: 10,
  yahooAllow: 11,
  yahooAdd: 12,
  youtubeHeader: 13,
  // Blocking
  sitesPage: 100,
  sitesOther: 101,
  tldsPage: 104,
  tldsOther: 105,
  customPage: 110,
  customOther: 111,
  /** Host-word rules use pairs of ids from here on. */
  wordsFirst: 120,
} as const;

/** Chrome compiles each pattern within 2 KB; eight words per pattern stays well inside that. */
export const WORDS_PER_RULE = 8;

const PAGE_TYPES: chrome.declarativeNetRequest.ResourceType[] = [
  'main_frame' as chrome.declarativeNetRequest.ResourceType.MAIN_FRAME,
  'sub_frame' as chrome.declarativeNetRequest.ResourceType.SUB_FRAME,
];
const OTHER_TYPES = [
  'image', 'media', 'xmlhttprequest', 'script', 'stylesheet', 'font', 'object', 'ping', 'websocket', 'other',
] as unknown as chrome.declarativeNetRequest.ResourceType[];
const SEARCH_TYPES = ['main_frame', 'sub_frame', 'xmlhttprequest'] as unknown as chrome.declarativeNetRequest.ResourceType[];

/**
 * A regex (RE2 syntax, no look-around) that matches a query parameter present with any value other than `value`.
 * Used to correct e.g. safe=off to safe=active.
 */
export function otherValueRegex(param: string, value: string): string {
  // Nested, so the compiled pattern stays small: at each character the value may end, differ, or go on.
  // "safe=", "safe=off", "safe=activ" and "safe=actives" all match; "safe=active" does not.
  const nest = (i: number): string => {
    if (i === value.length) return '[^&#]';
    const c = escape(value[i]!);
    return `(?:[&#]|$|[^${c}&#]|${c}${nest(i + 1)})`;
  };
  return `[?&]${escape(param)}=${nest(0)}`;
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Three rules per engine. Host names go in requestDomains, not in the pattern: Chrome caps each compiled
 * pattern at 2 KB, and a host plus a nested value check goes over.
 */
function safeSearchRules(base: number, domains: string[], pathRegex: string, param: string, value: string): Rule[] {
  const redirect = {
    type: 'redirect',
    redirect: { transform: { queryTransform: { removeParams: [param], addOrReplaceParams: [{ key: param, value }] } } },
  } as unknown as chrome.declarativeNetRequest.RuleAction;
  return [
    // A wrong value anywhere on the site ("safe=off") is corrected.
    {
      id: base,
      priority: 30,
      action: redirect,
      condition: { requestDomains: domains, regexFilter: otherValueRegex(param, value), resourceTypes: SEARCH_TYPES },
    },
    // The right value already there: leave it, so the next rule doesn't loop.
    {
      id: base + 1,
      priority: 20,
      action: { type: 'allow' as chrome.declarativeNetRequest.RuleActionType.ALLOW },
      condition: { requestDomains: domains, regexFilter: `[?&]${escape(param)}=${escape(value)}(?:&|#|$)`, resourceTypes: SEARCH_TYPES },
    },
    // Search pages without it get it added.
    {
      id: base + 2,
      priority: 10,
      action: redirect,
      condition: { requestDomains: domains, regexFilter: `^https?://[^/?#]+${pathRegex}`, resourceTypes: SEARCH_TYPES },
    },
  ];
}

function blockPair(pageId: number, otherId: number, condition: chrome.declarativeNetRequest.RuleCondition, reason: string): Rule[] {
  return [
    {
      id: pageId,
      priority: 50,
      action: {
        type: 'redirect' as chrome.declarativeNetRequest.RuleActionType.REDIRECT,
        redirect: { extensionPath: `${BLOCKED_PAGE}?reason=${reason}` },
      },
      condition: { ...condition, resourceTypes: PAGE_TYPES },
    },
    {
      id: otherId,
      priority: 50,
      action: { type: 'block' as chrome.declarativeNetRequest.RuleActionType.BLOCK },
      condition: { ...condition, resourceTypes: OTHER_TYPES },
    },
  ];
}

export function buildRules(settings: Settings): Rule[] {
  const rules: Rule[] = [];
  const done = () =>
    // Browsers lowercase host names, and the query parameters here are lowercase by definition. Case-sensitive
    // patterns also compile smaller, which keeps them inside Chrome's 2 KB limit.
    rules.map((r) => (r.condition.regexFilter ? { ...r, condition: { ...r.condition, isUrlFilterCaseSensitive: true } } : r));
  if (settings.safeSearch) {
    rules.push(
      ...safeSearchRules(RULE.googleFixValue, GOOGLE_DOMAINS, '/(?:search|images)(?:[/?#]|$)', 'safe', 'active'),
      ...safeSearchRules(RULE.bingFixValue, ['bing.com'], '/(?:search|images|videos)(?:[/?#]|$)', 'adlt', 'strict'),
      ...safeSearchRules(RULE.ddgFixValue, ['duckduckgo.com'], '/(?:html/?|lite/?)?\\?(?:[^#]*&)?q=', 'kp', '1'),
      ...safeSearchRules(RULE.yahooFixValue, ['search.yahoo.com'], '/search', 'vm', 'r'),
    );
    rules.push({
      id: RULE.youtubeHeader,
      priority: 10,
      action: {
        type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
        requestHeaders: [
          { header: 'YouTube-Restrict', operation: 'set' as chrome.declarativeNetRequest.HeaderOperation.SET, value: 'Strict' },
        ],
      },
      condition: {
        requestDomains: ['youtube.com', 'youtube-nocookie.com', 'youtubei.googleapis.com', 'youtube.googleapis.com'],
        resourceTypes: [...PAGE_TYPES, ...SEARCH_TYPES.slice(2)],
      },
    });
  }
  if (settings.blockSites) {
    rules.push(...blockPair(RULE.sitesPage, RULE.sitesOther, { requestDomains: [...new Set(ADULT_SITES)] }, 'site'));
    for (let i = 0; i < HOST_WORDS.length; i += WORDS_PER_RULE) {
      const chunk = HOST_WORDS.slice(i, i + WORDS_PER_RULE);
      const id = RULE.wordsFirst + (i / WORDS_PER_RULE) * 2;
      // The word must come before the first "/", "?" or "#": that is, in the host name.
      rules.push(...blockPair(id, id + 1, { regexFilter: `^[a-z]+://[^/?#]*(?:${chunk.map(escape).join('|')})` }, 'site'));
    }
    rules.push(
      ...blockPair(
        RULE.tldsPage,
        RULE.tldsOther,
        { regexFilter: `^[a-z]+://[^/?#]*\\.(?:${ADULT_TLDS.join('|')})(?::\\d+)?(?:[/?#]|$)` },
        'site',
      ),
    );
  }
  if (settings.customSites.length > 0) {
    rules.push(...blockPair(RULE.customPage, RULE.customOther, { requestDomains: settings.customSites }, 'custom'));
  }
  return done();
}

/** Every id this extension may use, so old rules are always cleared. */
export const ALL_RULE_IDS: number[] = [...new Set([...Object.values(RULE), ...Array.from({ length: 80 }, (_, i) => RULE.wordsFirst + i)])];
