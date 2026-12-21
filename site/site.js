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
    'nav.download': 'التحميل',
    'nav.setup': 'الإعداد',
    'nav.partner': 'للشريك',
    'nav.questions': 'أسئلة',
    'hero.title': 'احمِ كل أجهزتك من المحتوى الإباحي. <span class="glow">والقفل مع شخص تثق به.</span>',
    'hero.text': 'ثبات يحجب المواقع والصور الإباحية على اللابتوب والموبايل والتابلت. إيقافه أو إزالته يحتاج رمزًا لا يعرفه إلا شريكك، ويُبلَّغ شريكك إذا تغيّر أي شيء.',
    'hero.download': 'حمّله مجانًا',
    'hero.setup': 'شاهد طريقة الإعداد',
    'hero.f1': 'لا يمكن إيقافه وحدك',
    'hero.f2': 'سجل تصفحك يبقى على جهازك',
    'hero.f3': 'بالعربية والإنجليزية',
    'platforms.title': 'يعمل على',
    'p.windows': 'ويندوز',
    'p.mac': 'ماك',
    'p.linux': 'لينكس',
    'p.android': 'موبايلات أندرويد',
    'p.tablet': 'التابلت والآيفون والآيباد',
    'p.browsers': 'كروم وإيدج وفايرفوكس',
    'how.title': 'مصمَّم للحظة الضعف',
    'how.text': 'الإرادة تكون في أضعف حالاتها آخر الليل، وأنت وحدك والموبايل في يدك. ثبات يضمن ألا يُتخذ القرار في تلك اللحظة.',
    'how.1': 'يحجب في كل مكان',
    'how.1.text': 'فلتر عائلة على كل شبكة، حتى باقة البيانات. البحث الآمن مفروض، والتصفح الخفي مغلق، وVPN وطرق الالتفاف الأخرى مسدودة.',
    'how.2': 'المفتاح مع شريكك',
    'how.2.text': 'شخص تثق به يكتب رمزًا لا تعرفه. إيقاف الحماية أو تخفيفها أو إلغاء التثبيت يحتاج هذا الرمز، أو موافقته من موبايله.',
    'how.3': 'لا شيء يتغيّر في صمت',
    'how.3.text': 'يُبلَّغ شريكك إذا أُوقفت الحماية أو تم الالتفاف عليها أو توقف جهاز عن الاتصال. ولا يرى أبدًا ما تتصفحه.',
    'closes.title': 'طرق الالتفاف، مسدودة',
    'closes.text': 'معظم برامج الحجب تكتفي بقائمة مواقع. ثبات يغلق أيضًا الأبواب التي يستخدمها الناس فعلًا لتخطيها.',
    'c.1': '<b>تغيير DNS.</b> الـ DNS الخاص في أندرويد وإعدادات الشبكة في اللابتوب مقفلة على فلتر العائلة.',
    'c.2': '<b>DNS المشفّر داخل المتصفح.</b> مُعطَّل في كروم وإيدج وفايرفوكس، فلا يستطيع المتصفح تخطي الفلتر.',
    'c.3': '<b>تطبيقات VPN والبروكسي.</b> ممنوعة من العمل ومخفية في أندرويد، والبروكسي مُعطَّل في كروم.',
    'c.4': '<b>النوافذ الخفية.</b> التصفح الخفي والخاص مُعطَّل.',
    'c.5': '<b>البحث ويوتيوب.</b> البحث الآمن في جوجل وبينج، والوضع المقيَّد في يوتيوب، مفروضان دائمًا.',
    'c.6': '<b>متصفح آخر.</b> يمكن إخفاء المتصفحات الأخرى في أندرويد، وتُقفل بنفس القواعد على اللابتوب.',
    'c.7': '<b>إلغاء التثبيت والمسح.</b> في أندرويد، إلغاء التثبيت والوضع الآمن وإعادة الضبط من الإعدادات كلها ممنوعة.',
    'c.8': '<b>مستخدمون وملفات جديدة.</b> لا يمكن إضافة ضيف أو مستخدم جديد أو ملف عمل أو تطبيق مستنسخ للالتفاف عليه.',
    'f.1': '٥',
    'f.1.text': 'رموز خاطئة، ثم ينتظر التطبيق ١٥ دقيقة قبل المحاولة التالية',
    'f.2': 'دقيقتان',
    'f.2.text': 'ليعيد اللابتوب أي شيء تم تغييره',
    'f.3': '٢٤ ساعة',
    'f.3.text': 'من صمت الجهاز، ويُبلَّغ شريكك (يمكنه ضبطها من ساعتين إلى ٧ أيام)',
    'f.4': '٥',
    'f.4.text': 'شركاء يمكنهم متابعة الجهاز الواحد',
    'download.title': 'التحميل',
    'download.text': 'نسخ تجريبية مجانية لكل جهاز. ابدأ بالجهاز الذي تستخدمه أكثر.',
    'download.note': 'ويندوز وأندرويد يعرضان تحذيرًا مرة واحدة لأن هذه النسخ التجريبية غير موقّعة بشهادة مدفوعة بعد. في ويندوز اختر «مزيد من المعلومات» ثم «تشغيل على أي حال»، وفي أندرويد اسمح بالتثبيت.',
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
    'dl.how': 'كيف يعمل',
    'setup.title': 'جهّزه مع شريكك',
    'setup.text': 'اجلس مع شريكك حوالي ٣٠ دقيقة. ستجهّزون اللابتوب والموبايل والتابلت مرة واحدة، ويكتب شريكك رمزه على كل جهاز.',
    'setup.laptop': 'على اللابتوب',
    'setup.laptop.time': 'حوالي ١٠ دقائق',
    'setup.laptop.1': 'ثبّت التطبيق واضغط <b>تفعيل الحماية</b>، ثم <b>تفعيل الحماية في الخلفية</b>.',
    'setup.laptop.2': 'في <b>القفل</b> اختر <b>شريك المحاسبة</b>، ويكتب شريكك رمزه.',
    'setup.laptop.3': 'استخدم حسابًا عاديًا (Standard) كل يوم، ودع شريكك يحتفظ بكلمة مرور المسؤول.',
    'setup.phone': 'على موبايل أو تابلت أندرويد',
    'setup.phone.time': 'حوالي ١٠ دقائق لكل جهاز، مع كمبيوتر قريب',
    'setup.phone.c1': 'اجعله مالك الجهاز',
    'setup.phone.c2': 'رمز شريكك',
    'setup.phone.c3': 'يعمل ومقفل',
    'setup.phone.1': 'ثبّت كروم وتطبيق ثبات.',
    'setup.phone.2': 'احذف حساباتك لبضع دقائق، وفعّل تصحيح USB، وشغّل أمرًا واحدًا من كمبيوتر. هذا يجعل ثبات «مالك الجهاز» فلا يمكن إلغاء تثبيته.',
    'setup.phone.3': 'شريكك يكتب رمزه، وتضغط <b>تشغيل الحماية</b>. ثم أعد إضافة حساباتك.',
    'setup.full': 'الدليل الكامل بالصور',
    'partner.title': 'لمن يحمل المفتاح',
    'partner.text': 'أن تكون شريكًا لأحد يأخذ دقيقة في الأسبوع. تطبيق ويب مجاني على موبايلك يعرض كل جهاز ويسألك عندما يحتاجك شيء.',
    'partner.1': 'تنبيهات مهمة فقط',
    'partner.1.text': 'إيقاف الحماية، أو محاولة التفاف عليها، أو جهاز توقف عن الاتصال.',
    'partner.2': 'وافق من موبايلك',
    'partner.2.text': 'يطلب منك مع ذكر السبب، فتسمح لوقت قصير أو تقول ليس الآن. كل رد يُوقَّع على موبايلك.',
    'partner.3': 'دعم، لا مراقبة',
    'partner.3.text': 'ترى هل الحماية تعمل وعدد الأيام. لا ترى أبدًا المواقع أو عمليات البحث أو الشاشة.',
    'q.title': 'أسئلة',
    'q.1': 'هل يمكن إزالته أبدًا؟',
    'q.1.text': 'بصراحة، نعم: لا يوجد تطبيق يستحيل على صاحب الجهاز إزالته، لأن أي شخص يستطيع مسح الموبايل أو الكمبيوتر والبدء من جديد. ثبات يجعل ذلك بطيئًا، ويحتاج شريكك لكل ما عداه، ويُبلغ شريكك إذا توقف جهاز عن الاتصال. وفي لحظة الضعف، هذا ما يهم.',
    'q.2': 'هل سيرى شريكي ما أتصفحه؟',
    'q.2.text': 'لا. سجل تصفحك لا يغادر جهازك أبدًا. شريكك يرى فقط هل الحماية تعمل، ومتى اتصل كل جهاز آخر مرة، والطلبات التي ترسلها له.',
    'q.3': 'ماذا لو احتجت فعلًا لإيقافه؟',
    'q.3.text': 'اطلب من التطبيق واذكر السبب. يصل الطلب لشريكك على موبايله ويمكنه السماح لوقت قصير، ثم تعود الحماية وحدها. أو يكتب رمزه على جهازك.',
    'q.4': 'من يكون شريكي؟',
    'q.4.text': 'شخص تثق به وتتكلم معه: صديق، أخ أو أخت، مُرشد، زوجك أو زوجتك. لا يحتاج أن يكون خبيرًا بالتقنية. ويمكن أن يكون لك حتى خمسة شركاء.',
    'q.5': 'هل هو مدفوع؟',
    'q.5.text': 'النسخ التجريبية في هذه الصفحة مجانية. والكود مفتوح، فيستطيع أي أحد التحقق مما يفعله.',
    'cta.title': 'كل يوم بداية جديدة',
    'cta.text': 'جهّزه الليلة مع شخص تثق به، واجعل الغد يومك الأول.',
    'cta.button': 'حمّل ثبات',
    'footer.source': 'الكود المصدري على GitHub',
    'footer.private': 'الخصوصية أولًا: سجل تصفحك لا يغادر جهازك أبدًا.',
    'alt.desktop': 'تطبيق ثبات على اللابتوب',
    'alt.partner': 'تطبيق الشريك يطلب الموافقة على طلب',
  };
  const images = {
    en: { desktop: 'images/desktop-en.png', a0: 'images/android-en-0-setup.png', a2: 'images/android-en-2-ready.png', a3: 'images/android-en-3-on.png', partner: 'images/partner-en.png' },
    ar: { desktop: 'images/desktop-ar.png', a0: 'images/android-en-0-setup.png', a2: 'images/android-ar-2-ready.png', a3: 'images/android-ar-3-on.png', partner: 'images/partner-ar.png' },
  };

  const english = {};
  for (const el of document.querySelectorAll('[data-t]')) english[el.dataset.t] ??= el.innerHTML;
  for (const img of document.querySelectorAll('[data-alt]')) english[img.dataset.alt] = img.alt;
  const title = { en: document.title, ar: 'ثبات: احمِ كل أجهزتك من المحتوى الإباحي' };

  function apply(lang) {
    const texts = lang === 'ar' ? ar : english;
    for (const el of document.querySelectorAll('[data-t]')) {
      const text = texts[el.dataset.t] ?? english[el.dataset.t];
      if (text !== undefined) el.innerHTML = text;
    }
    for (const img of document.querySelectorAll('[data-img]')) img.src = images[lang][img.dataset.img];
    for (const img of document.querySelectorAll('[data-alt]')) img.alt = texts[img.dataset.alt] ?? english[img.dataset.alt];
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
