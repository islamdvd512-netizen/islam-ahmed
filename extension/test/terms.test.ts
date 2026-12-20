import { describe, expect, it } from 'vitest';
import { isExplicitQuery, isExplicitSearchUrl, normalize, searchQuery, words } from '../src/shared/terms.js';

describe('normalize and words', () => {
  it('unifies Arabic letter forms and strips diacritics', () => {
    expect(normalize('إباحيّة')).toBe('اباحيه');
    expect(normalize('مـــوقع')).toBe('موقع');
  });
  it('joins spelled-out words', () => {
    expect(words('p o r n videos')).toEqual(['porn', 'videos']);
    expect(words('x.x.x')).toEqual(['xxx']);
  });
});

describe('isExplicitQuery', () => {
  const blocked = [
    'porn', 'free PORN videos', 'p0rn', 'pr0n', 'p.o.r.n', 'p o r n', 'pooorn', 'xxx', 'xvideos', 'xvideos2 com', 'xnxx',
    'pornhub premium', 'hot nude girls', 'onlyfans leaks', 'rule34', 'hentai', 'sex video', 'Sex Tape', 'having sex',
    'سكس', 'افلام سكس', 'سكس عربي', 'نيك', 'مقاطع جنسية', 'أفلام جنس', 'صور عارية', 'إباحي', 'الإباحية', 'aflam sks',
    'sks masry', 'ن ي ك', 'اونلي فانز',
  ];
  const allowed = [
    'how to cook rice', 'top ornament', 'sussex university', 'middlesex hospital', 'essex weather', 'sexton',
    'the sexes in biology', 'pornography addiction help', 'how to quit porn', 'porn addiction recovery', 'nofap porn',
    'علاج ادمان الافلام الاباحية', 'اضرار الاباحية', 'التعافي من الاباحية', 'حكم مشاهدة الافلام الاباحية', 'سكسونيا',
    'تكنيك الرسم', 'نيكول', 'ميكانيكا', 'xxxlarge', 'expert exchange', 'drawing a horse', 'moon phases', '', '   ', 'جنس المولود', 'sex of the baby',
  ];
  for (const q of blocked) it(`blocks "${q}"`, () => expect(isExplicitQuery(q)).toBe(true));
  for (const q of allowed) it(`allows "${q}"`, () => expect(isExplicitQuery(q)).toBe(false));
});

describe('searchQuery', () => {
  it('reads the query on search engines and social sites', () => {
    expect(searchQuery('https://www.google.com/search?q=cats&safe=active')).toBe('cats');
    expect(searchQuery('https://www.google.com.eg/search?q=%D8%B3%D9%83%D8%B3')).toBe('سكس');
    expect(searchQuery('https://www.bing.com/images/search?q=dogs')).toBe('dogs');
    expect(searchQuery('https://duckduckgo.com/?q=birds&ia=web')).toBe('birds');
    expect(searchQuery('https://search.yahoo.com/search?p=fish')).toBe('fish');
    expect(searchQuery('https://yandex.ru/search/?text=tea')).toBe('tea');
    expect(searchQuery('https://www.youtube.com/results?search_query=music')).toBe('music');
    expect(searchQuery('https://x.com/search?q=news')).toBe('news');
    expect(searchQuery('https://www.reddit.com/search/?q=books')).toBe('books');
    expect(searchQuery('https://www.tumblr.com/search/some%20thing')).toBe('some thing');
    expect(searchQuery('https://www.instagram.com/explore/tags/travel/')).toBe('travel');
    expect(searchQuery('https://www.google.com/#q=hash')).toBe('hash');
  });
  it('ignores pages that are not searches', () => {
    expect(searchQuery('https://www.google.com/maps?q=cairo')).toBeNull();
    expect(searchQuery('https://www.youtube.com/watch?v=abc&q=x')).toBeNull();
    expect(searchQuery('https://example.com/search?q=porn')).toBeNull();
    expect(searchQuery('chrome://settings')).toBeNull();
    expect(searchQuery('not a url')).toBeNull();
  });
  it('flags explicit searches by URL', () => {
    expect(isExplicitSearchUrl('https://www.google.com/search?q=free+porn')).toBe(true);
    expect(isExplicitSearchUrl('https://www.bing.com/search?q=quit+porn')).toBe(false);
    expect(isExplicitSearchUrl('https://www.google.com/search?q=weather')).toBe(false);
  });
});
