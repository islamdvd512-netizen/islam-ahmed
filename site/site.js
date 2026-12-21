// Download links from the GitHub repository in config.js, and the English/Arabic switch.
(function () {
  const { repo, branch } = window.STEADFAST;
  const release = `https://github.com/${repo}/releases/download/preview/`;
  const docs = `https://github.com/${repo}/blob/${branch}/`;

  for (const a of document.querySelectorAll('[data-file]')) a.href = release + a.dataset.file;
  for (const a of document.querySelectorAll('[data-doc]')) a.href = docs + a.dataset.doc;
  for (const a of document.querySelectorAll('[data-repo]')) a.href = `https://github.com/${repo}`;

  const ar = {
    name: 'ثبات',
    'hero.title': 'احمِ كل أجهزتك من المحتوى الإباحي.<br>والقفل مع شخص تثق به.',
    'hero.text': 'ثبات يحجب المواقع والصور الإباحية على اللابتوب والموبايل والتابلت. إيقافه أو إزالته يحتاج رمزًا لا يعرفه إلا شريكك، ويُبلَّغ شريكك إذا تغيّر أي شيء.',
    'hero.download': 'التحميل',
    'hero.setup': 'طريقة الإعداد',
    'download.title': 'التحميل',
    'download.note': 'نسخ تجريبية مجانية. ويندوز وأندرويد يعرضان تحذيرًا مرة واحدة لأن التطبيقات غير موقّعة بشهادة مدفوعة بعد.',
    'dl.windows': 'لابتوب أو كمبيوتر ويندوز',
    'dl.windows.text': 'فلتر العائلة على كل شبكة، والمتصفحات مقفلة، ويعمل في الخلفية، ولا يمكن إلغاء تثبيته بدون القفل.',
    'dl.android': 'موبايل أو تابلت أندرويد',
    'dl.android.text': 'أندرويد ١٠ أو أحدث. يقفل فلتر العائلة على الواي فاي وباقة البيانات، وإلغاء التثبيت والإيقاف يحتاجان شريكك.',
    'dl.mac': 'ماك',
    'dl.mac.text': 'أجهزة ماك بمعالج Apple (M1 أو أحدث).',
    'dl.linux': 'لينكس',
    'dl.linux.text': 'AppImage، أو حزمة .deb لأوبونتو وديبيان.',
    'dl.ios': 'آيفون أو آيباد',
    'dl.ios.text': 'بدون تطبيق: شريكك يصنع ملف قفل من تطبيق الشريك، وإزالته تحتاج كلمة مروره.',
    'dl.ext': 'إضافة المتصفح',
    'dl.ext.text': 'تخفي الصور الصريحة داخل المواقع المسموحة، وتفرض البحث الآمن. كروم وإيدج وبريف وأوبرا وفايرفوكس.',
    'dl.get': 'تحميل',
    'dl.how': 'الطريقة',
    'how.title': 'كيف يعمل',
    'how.1': 'يحجب',
    'how.1.text': 'فلتر عائلة على كل شبكة، حتى باقة البيانات. البحث الآمن مفروض، والتصفح الخفي مغلق، وVPN وطرق الالتفاف الأخرى مسدودة.',
    'how.2': 'المفتاح مع شريكك',
    'how.2.text': 'شخص تثق به يكتب رمزًا لا تعرفه. إيقاف الحماية أو تخفيفها أو إلغاء التطبيق يحتاج هذا الرمز، أو موافقته من هاتفه.',
    'how.3': 'لا شيء يتغيّر في صمت',
    'how.3.text': 'يُبلَّغ شريكك إذا أُوقفت الحماية أو تم الالتفاف عليها أو توقف جهاز عن الاتصال. ولا يرى أبدًا ما تتصفحه.',
    'setup.title': 'الإعداد',
    'setup.text': 'حوالي ٣٠ دقيقة للابتوب والموبايل والتابلت. يجب أن يكون شريكك معك ليكتب رمزه.',
    'setup.laptop': 'اللابتوب',
    'setup.laptop.1': 'ثبّت التطبيق واضغط <b>تفعيل الحماية</b>، ثم <b>تفعيل الحماية في الخلفية</b>.',
    'setup.laptop.2': 'في <b>القفل</b> اختر <b>شريك المحاسبة</b>، ويكتب شريكك رمزه.',
    'setup.laptop.3': 'استخدم حسابًا عاديًا (Standard) كل يوم، ودع شريكك يحتفظ بكلمة مرور المسؤول.',
    'setup.phone': 'موبايل وتابلت أندرويد',
    'setup.phone.c1': '١. ثبّت التطبيق، ثم أمر واحد من كمبيوتر.',
    'setup.phone.c2': '٢. شريكك يكتب رمزه.',
    'setup.phone.c3': '٣. الحماية تعمل ومقفلة.',
    'setup.phone.1': 'ثبّت كروم وتطبيق ثبات.',
    'setup.phone.2': 'احذف حساباتك لبضع دقائق، وفعّل تصحيح USB، وشغّل أمرًا واحدًا من كمبيوتر. هذا يجعل ثبات «مالك الجهاز» فلا يمكن إلغاء تثبيته.',
    'setup.phone.3': 'شريكك يكتب رمزه، وتضغط <b>تشغيل الحماية</b>. ثم أعد إضافة حساباتك.',
    'setup.full': 'الدليل الكامل خطوة بخطوة',
    'honest.title': 'بصراحة',
    'honest.text': 'لا يوجد تطبيق يستحيل على صاحب الجهاز إزالته: أي شخص يستطيع مسح الهاتف أو الكمبيوتر والبدء من جديد. ثبات يجعل ذلك بطيئًا، ويحتاج شريكك لكل ما عداه، ويُبلغ شريكك إذا توقف جهاز عن الاتصال. ومع شخص تثق به، يغلق الأبواب المهمة في لحظة الضعف.',
    'footer.source': 'الكود المصدري على GitHub',
    'footer.private': 'الخصوصية أولًا: سجل تصفحك لا يغادر جهازك أبدًا.',
  };
  const images = {
    en: { desktop: 'images/desktop-en.png', a0: 'images/android-en-0-setup.png', a2: 'images/android-en-2-ready.png', a3: 'images/android-en-3-on.png' },
    ar: { desktop: 'images/desktop-ar.png', a0: 'images/android-en-0-setup.png', a2: 'images/android-ar-2-ready.png', a3: 'images/android-ar-3-on.png' },
  };

  const english = {};
  for (const el of document.querySelectorAll('[data-t]')) english[el.dataset.t] = el.innerHTML;
  const title = { en: document.title, ar: 'ثبات: احمِ كل أجهزتك من المحتوى الإباحي' };

  function apply(lang) {
    const texts = lang === 'ar' ? ar : english;
    for (const el of document.querySelectorAll('[data-t]')) {
      const text = texts[el.dataset.t] ?? english[el.dataset.t];
      if (text !== undefined) el.innerHTML = text;
    }
    for (const img of document.querySelectorAll('[data-img]')) img.src = images[lang][img.dataset.img];
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = title[lang];
    const button = document.getElementById('lang');
    button.textContent = lang === 'ar' ? 'English' : 'العربية';
    button.lang = lang === 'ar' ? 'en' : 'ar';
  }

  const params = new URLSearchParams(location.search);
  let lang = params.get('lang') || localStorage.getItem('lang') || (navigator.language.startsWith('ar') ? 'ar' : 'en');
  if (lang !== 'ar') lang = 'en';
  apply(lang);
  document.getElementById('lang').addEventListener('click', () => {
    lang = lang === 'ar' ? 'en' : 'ar';
    localStorage.setItem('lang', lang);
    apply(lang);
  });
})();
