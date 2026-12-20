/**
 * Translations, shared by the main process (errors, watchdog, notifications) and the UI.
 * English is the reference: TypeScript makes sure every other language has every key.
 *
 * Text may hold {params}. In UI text, **bold** and `code` are rendered as such.
 * A plural entry picks its form with Intl.PluralRules from the `count` param
 * (Arabic uses zero / one / two / few / many / other).
 */

export type Lang = 'en' | 'ar';
export const LANGS: readonly Lang[] = ['en', 'ar'];

type Plural = { zero?: string; one?: string; two?: string; few?: string; many?: string; other: string };
type Entry = string | Plural;
export type Params = Record<string, string | number>;

const en = {
  'app.name': 'Steadfast',
  'lang.label': 'Language',
  'lang.en': 'English',
  'lang.ar': 'العربية',
  'status.on': 'Protected',
  'status.off': 'Not protected',
  'common.ok': 'OK',
  'common.cancel': 'Cancel',
  'common.confirm': 'Confirm',

  'protection.title': 'Protection',
  'protection.onSince': 'On since {date} · {provider}',
  'protection.off': 'Protection is off.',
  'protection.filter': 'Filter',
  'protection.turnOn': 'Turn on protection',
  'protection.enabled': 'Protection is on. Well done.',
  'protection.adminNote': 'Your computer will ask for your administrator password. This changes the internet filter (DNS) for every network and stops browsers from getting around it.',
  'protection.unsupported': "Protection isn't available on this computer yet.",
  'protection.dryRun': 'Development mode: no settings are changed on this computer.',
  'check.sites': 'Adult sites blocked on every network',
  'check.safesearch': 'SafeSearch forced on Google, Bing and YouTube',
  'check.private': 'Private / Incognito windows turned off',
  'check.doh': 'Browsers can\'t bypass it with "secure DNS"',
  'check.dohServers': 'Other secure-DNS servers blocked',
  'check.watchdog': 'Watchdog checks for VPNs, proxies and changes',
  'provider.cleanbrowsing-family': 'Blocks adult sites, proxy and VPN sites, and forces SafeSearch. Recommended.',
  'provider.cloudflare-family': 'Blocks adult sites and malware. Fast, but does not force SafeSearch.',

  'health.ok': '✓ Everything is in place · checked {time}',
  'health.bad': 'Something weakened your protection:',
  'health.fix': 'Fix it now',
  'health.recheck': 'Check again',
  'health.fixed': 'Protection restored.',
  'health.dnsNotFiltered': '{name} is not using the filter.',
  'health.dnsOther': '{name} uses a different DNS ({servers}).',
  'health.vpn': 'A VPN is connected ({name}). VPNs get around the filter: disconnect and uninstall it.',
  'health.proxy': 'A proxy is turned on ({name}). Proxies get around the filter: turn it off in your network settings.',
  'health.hosts': 'The block list was removed from the hosts file.',
  'health.policy': 'The browser locks were removed.',

  'disable.pending': 'You asked to turn protection off. You can confirm in {left} ({date}). Most urges are gone long before then.',
  'disable.cancelRequest': 'Cancel request, keep me protected',
  'disable.cancelled': 'Request cancelled. Good choice.',
  'disable.keep': 'Keep me protected',
  'disable.kept': 'You stayed protected.',
  'disable.now': 'Turn off now',
  'disable.ask': 'Ask to turn off (wait {hours})',
  'disable.askStarted': 'Request started. The waiting time has begun.',
  'disable.turnOff': 'Turn off protection',
  'disable.done': 'Protection is off.',
  'disable.partnerTitle': 'Partner code needed',
  'disable.partnerText': 'Ask your accountability partner to type their code. Talking to them about why might help more than turning it off.',
  'disable.confirmTitle': 'Turn off protection?',
  'disable.confirmText': 'Take one slow breath first. If this is an urge talking, it will pass. You can use "Help me through it" instead.',
  'disable.confirmOk': 'Turn off',
  'partner.codeLabel': 'Partner code',

  'unit.days': { one: '{count} day', other: '{count} days' },
  'unit.hours': { one: '{count} hour', other: '{count} hours' },
  'unit.minutes': { one: '{count} minute', other: '{count} minutes' },
  'time.join': '{a} {b}',

  'streak.title': 'Your streak',
  'streak.unit': { one: 'day', other: 'days' },
  'streak.best': 'Best: {best} · Started {date}',
  'streak.slipped': 'I slipped',
  'streak.slipTitle': "It happened. That's okay.",
  'streak.slipText': "A slip doesn't erase your progress. Your best streak stays. What led to it? Knowing your triggers helps next time.",
  'streak.slipLabel': 'What happened? (optional, only stored on this computer)',
  'streak.slipOk': 'Start again',
  'streak.restarted': 'A new streak starts now. Keep going.',

  'urge.title': 'Having an urge?',
  'urge.text': 'Urges rise, peak and pass, usually within minutes. Ride this one out with me.',
  'urge.button': 'Help me through it',
  'urge.in': 'Breathe in',
  'urge.hold': 'Hold',
  'urge.out': 'Breathe out',
  'urge.done': 'You made it through.',
  'urge.okay': "I'm okay now",
  'urge.proud': 'Proud of you. Every urge you ride out makes the next one weaker.',
  'urge.idea1': 'Stand up and walk',
  'urge.idea2': 'Cold water on your face',
  'urge.idea3': 'Call or text someone',
  'urge.idea4': 'Pray or meditate',
  'urge.idea5': '20 push-ups',
  'urge.idea6': 'Leave the room',

  'lock.title': 'Lock',
  'lock.desc': 'Decide what it takes to turn protection off. A stronger lock protects you in weak moments.',
  'lock.none': 'No lock',
  'lock.noneDesc': 'Turn off any time.',
  'lock.delay': 'Waiting time',
  'lock.delayDesc': 'Ask, then wait before you can turn it off.',
  'lock.partner': 'Accountability partner',
  'lock.partnerDesc': 'A code only someone you trust knows.',
  'lock.delayHours': 'Waiting time (hours)',
  'lock.partnerHint': "Hand the computer to your partner and let them type a code you don't see.",
  'lock.partnerHintSet': 'A partner code is set. Leave these empty to keep it, or let your partner type a new one.',
  'lock.repeatCode': 'Repeat code',
  'lock.save': 'Save lock',
  'lock.saved': 'Lock saved.',
  'lock.codesDiffer': 'The two codes are different.',
  'lock.loosenText': "Loosening the lock needs your current partner's code.",
  'lock.currentCode': 'Current partner code',

  'reasons.title': 'My reasons',
  'reasons.desc': "Why you're doing this. You'll see these when an urge hits. One per line.",
  'reasons.save': 'Save reasons',
  'reasons.saved': 'Reasons saved.',

  'sites.title': 'Block list',
  'sites.desc': 'Block more sites, like social media where such content spreads. Adding is always allowed. Removing needs your lock.',
  'sites.placeholder': 'example.com',
  'sites.aria': 'Website to block',
  'sites.block': 'Block',
  'sites.hint': 'Subdomains need their own entry (for example m.example.com). Your computer asks for your password when protection is on.',
  'sites.groupBlocked': '{name} is blocked.',
  'sites.removed': '{site} was removed.',
  'sites.added': 'Site blocked.',
  'sites.remove': 'Remove {site}',
  'sites.partnerText': "Removing a site from the block list needs your partner's code.",

  'devices.title': 'Protect your other devices',
  'devices.intro': 'This app protects this computer. Close the other doors too. The key in every step: **let someone you trust hold the passwords.**',
  'devices.router': 'Home Wi-Fi router',
  'devices.routerSteps': 'Open your router page (often `192.168.1.1`, printed on the router).\nSet DNS to `185.228.168.168` and `185.228.169.168`.\nLet your trusted person change the router password.',
  'devices.android': 'Android phone or tablet',
  'devices.androidSteps': 'Settings → search "Private DNS" → hostname `family-filter-dns.cleanbrowsing.org`.\nInstall Google Family Link with your trusted person as parent: it locks that setting and blocks VPN apps.',
  'devices.ios': 'iPhone or iPad',
  'devices.iosSteps': "Settings → Screen Time → Content & Privacy → Web Content → Limit Adult Websites.\nSet Deleting Apps and Installing Apps to Don't Allow.\nYour trusted person types the Screen Time passcode.",
  'devices.mobile': 'Mobile data and social apps',
  'devices.mobileSteps': "The router can't protect mobile data: the phone settings above do.\nIn X, Reddit and Telegram, turn off sensitive content, or delete the apps.\nNever install VPN apps. They undo every filter.",

  'error.code-required': 'Your accountability partner needs to enter their code.',
  'error.wrong-code': 'That code is not right.',
  'error.delay-required': 'Ask to turn it off first, then wait for the waiting time to pass.',
  'error.delay-pending': 'The waiting time is not over yet.',
  'error.unknownFilter': 'Unknown filter.',
  'error.unsupported': 'This computer is not supported yet.',
  'error.enableFailed': 'Protection was not turned on: {error}',
  'error.disableFailed': 'Protection was not turned off: {error}',
  'error.reasonsList': 'Reasons must be a list.',
  'error.sitesList': 'The block list must be a list.',
  'error.notDomains': 'These are not website addresses: {list}',
  'error.tooManySites': 'The block list can hold up to {max} sites.',
  'error.sitesFailed': 'The block list was not saved: {error}',
  'error.checkFailed': 'The protection check could not run: {error}',
  'error.lockType': 'Unknown lock type.',
  'error.delayRange': 'The waiting time must be between {min} and {max} hours.',
  'error.codeLength': 'The partner code must be at least {min} characters.',
  'error.language': 'Unknown language.',
  'error.tooManyAttempts': 'Too many wrong codes. Try again after {time}.',
  'error.notService': 'Background protection is not running.',

  'background.title': 'Background protection',
  'background.onText': "On. It repairs your protection by itself, even when this app is closed, and the app can't be uninstalled without your lock.",
  'background.offText': "Off. Turn it on so any change to your protection is undone automatically, and the app can't be uninstalled without your lock.",
  'background.noRepairs': 'No repairs needed so far.',
  'background.repairs': { one: 'Repaired automatically once.', other: 'Repaired automatically {count} times.' },
  'background.lastRepair': 'Last repair: {date}.',
  'background.install': 'Turn on background protection',
  'background.installed': 'Background protection is on.',
  'background.installFailed': 'Background protection was not turned on: {error}',
  'background.notRunning': "The background service didn't start. Please try again.",
  'background.notAvailable': 'Background protection needs the installed app.',
  'background.remove': 'Remove background protection',
  'background.removeTitle': 'Remove background protection?',
  'background.removeText': 'Your protection will no longer repair itself, and the app can be uninstalled freely.',
  'background.removed': 'Background protection was removed.',
  'background.removeOk': 'Remove',

  'uninstall.title': 'Uninstall Steadfast?',
  'uninstall.text': 'Uninstalling turns protection off and removes background protection. It needs the same permission as turning protection off.',
  'uninstall.ok': 'Uninstall',
  'uninstall.blocked': 'Uninstalling is paused until your lock allows it.',

  'notify.title': 'Steadfast: protection was weakened',
  'notify.body': '{problem}{more} Open Steadfast to fix it.',
  'notify.more': ' (+{count} more)',
} as const satisfies Record<string, Entry>;

export type Key = keyof typeof en;

const ar: Record<Key, Entry> = {
  'app.name': 'ثبات',
  'lang.label': 'اللغة',
  'lang.en': 'English',
  'lang.ar': 'العربية',
  'status.on': 'محمي',
  'status.off': 'غير محمي',
  'common.ok': 'موافق',
  'common.cancel': 'إلغاء',
  'common.confirm': 'تأكيد',

  'protection.title': 'الحماية',
  'protection.onSince': 'مفعّلة منذ {date} · {provider}',
  'protection.off': 'الحماية متوقفة.',
  'protection.filter': 'الفلتر',
  'protection.turnOn': 'تفعيل الحماية',
  'protection.enabled': 'الحماية مفعّلة. أحسنت.',
  'protection.adminNote': 'سيطلب جهازك كلمة مرور المسؤول. هذا يغيّر فلتر الإنترنت (DNS) لكل الشبكات ويمنع المتصفحات من تجاوزه.',
  'protection.unsupported': 'الحماية غير متاحة على هذا الجهاز بعد.',
  'protection.dryRun': 'وضع التطوير: لن يتغيّر أي إعداد على هذا الجهاز.',
  'check.sites': 'حجب المواقع الإباحية على كل الشبكات',
  'check.safesearch': 'البحث الآمن مفروض على Google وBing وYouTube',
  'check.private': 'إيقاف نوافذ التصفح الخفي',
  'check.doh': 'المتصفحات لا تستطيع تجاوز الفلتر بـ"DNS الآمن"',
  'check.dohServers': 'حجب خوادم DNS الآمن الأخرى',
  'check.watchdog': 'مراقبة مستمرة لاكتشاف VPN والبروكسي وأي تغيير',
  'provider.cleanbrowsing-family': 'يحجب المواقع الإباحية ومواقع البروكسي وVPN، ويفرض البحث الآمن. (موصى به)',
  'provider.cloudflare-family': 'يحجب المواقع الإباحية والبرمجيات الضارة. سريع، لكنه لا يفرض البحث الآمن.',

  'health.ok': '✓ كل شيء في مكانه · آخر فحص {time}',
  'health.bad': 'هناك ما أضعف حمايتك:',
  'health.fix': 'أصلحها الآن',
  'health.recheck': 'افحص مرة أخرى',
  'health.fixed': 'تمت استعادة الحماية.',
  'health.dnsNotFiltered': 'الاتصال "{name}" لا يستخدم الفلتر.',
  'health.dnsOther': 'الاتصال "{name}" يستخدم DNS مختلفًا ({servers}).',
  'health.vpn': 'يوجد VPN متصل ({name}). الـVPN يتجاوز الفلتر: افصله واحذفه.',
  'health.proxy': 'يوجد بروكسي مفعّل ({name}). البروكسي يتجاوز الفلتر: أوقفه من إعدادات الشبكة.',
  'health.hosts': 'تم حذف قائمة الحجب من ملف hosts.',
  'health.policy': 'تمت إزالة أقفال المتصفحات.',

  'disable.pending': 'طلبت إيقاف الحماية. يمكنك التأكيد بعد {left} ({date}). معظم الرغبات تزول قبل ذلك بكثير.',
  'disable.cancelRequest': 'ألغِ الطلب وأبقِني محميًا',
  'disable.cancelled': 'تم إلغاء الطلب. اختيار موفّق.',
  'disable.keep': 'أبقِني محميًا',
  'disable.kept': 'بقيت محميًا. أحسنت.',
  'disable.now': 'أوقفها الآن',
  'disable.ask': 'اطلب الإيقاف (انتظار {hours})',
  'disable.askStarted': 'بدأ الطلب، وبدأت فترة الانتظار.',
  'disable.turnOff': 'إيقاف الحماية',
  'disable.done': 'تم إيقاف الحماية.',
  'disable.partnerTitle': 'مطلوب رمز الشريك',
  'disable.partnerText': 'اطلب من شريكك في المحاسبة أن يكتب رمزه. ربما يفيدك الحديث معه عن السبب أكثر من إيقاف الحماية.',
  'disable.confirmTitle': 'إيقاف الحماية؟',
  'disable.confirmText': 'خذ نفسًا بطيئًا أولًا. إن كانت هذه رغبة عابرة فستمرّ. يمكنك استخدام "ساعدني على تجاوزها" بدلًا من ذلك.',
  'disable.confirmOk': 'إيقاف',
  'partner.codeLabel': 'رمز الشريك',

  'unit.days': { zero: '{count} يوم', one: 'يوم واحد', two: 'يومان', few: '{count} أيام', many: '{count} يومًا', other: '{count} يوم' },
  'unit.hours': { zero: '{count} ساعة', one: 'ساعة واحدة', two: 'ساعتان', few: '{count} ساعات', many: '{count} ساعة', other: '{count} ساعة' },
  'unit.minutes': { zero: '{count} دقيقة', one: 'دقيقة واحدة', two: 'دقيقتان', few: '{count} دقائق', many: '{count} دقيقة', other: '{count} دقيقة' },
  'time.join': '{a} و{b}',

  'streak.title': 'أيام ثباتك',
  'streak.unit': { zero: 'يوم', one: 'يوم', two: 'يوم', few: 'أيام', many: 'يومًا', other: 'يوم' },
  'streak.best': 'الأفضل: {best} · البداية {date}',
  'streak.slipped': 'حصلت زلّة',
  'streak.slipTitle': 'حدث ما حدث، ولا بأس.',
  'streak.slipText': 'الزلّة لا تمحو تقدّمك، وأفضل سلسلة لك محفوظة. ما الذي أدى إليها؟ معرفة محفّزاتك تساعدك في المرة القادمة.',
  'streak.slipLabel': 'ماذا حدث؟ (اختياري، يُحفظ على هذا الجهاز فقط)',
  'streak.slipOk': 'ابدأ من جديد',
  'streak.restarted': 'تبدأ سلسلة جديدة الآن. استمر.',

  'urge.title': 'تشعر برغبة الآن؟',
  'urge.text': 'الرغبة تعلو، ثم تبلغ ذروتها، ثم تزول، غالبًا خلال دقائق. لنتجاوزها معًا.',
  'urge.button': 'ساعدني على تجاوزها',
  'urge.in': 'شهيق',
  'urge.hold': 'احبس نفسك',
  'urge.out': 'زفير',
  'urge.done': 'لقد تجاوزتها.',
  'urge.okay': 'أنا بخير الآن',
  'urge.proud': 'فخور بك. كل رغبة تتجاوزها تجعل التي بعدها أضعف.',
  'urge.idea1': 'قم وامشِ قليلًا',
  'urge.idea2': 'اغسل وجهك بماء بارد',
  'urge.idea3': 'اتصل بشخص أو راسله',
  'urge.idea4': 'صلِّ أو تأمّل',
  'urge.idea5': '20 تمرين ضغط',
  'urge.idea6': 'اخرج من الغرفة',

  'lock.title': 'القفل',
  'lock.desc': 'حدّد ما يلزم لإيقاف الحماية. القفل الأقوى يحميك في لحظات الضعف.',
  'lock.none': 'بدون قفل',
  'lock.noneDesc': 'الإيقاف في أي وقت.',
  'lock.delay': 'وقت انتظار',
  'lock.delayDesc': 'تطلب الإيقاف، ثم تنتظر قبل أن تستطيع تنفيذه.',
  'lock.partner': 'شريك المحاسبة',
  'lock.partnerDesc': 'رمز لا يعرفه إلا شخص تثق به.',
  'lock.delayHours': 'وقت الانتظار (بالساعات)',
  'lock.partnerHint': 'أعطِ الجهاز لشريكك ودعه يكتب رمزًا لا تراه.',
  'lock.partnerHintSet': 'يوجد رمز شريك محفوظ. اترك الحقول فارغة للإبقاء عليه، أو دع شريكك يكتب رمزًا جديدًا.',
  'lock.repeatCode': 'أعد كتابة الرمز',
  'lock.save': 'حفظ القفل',
  'lock.saved': 'تم حفظ القفل.',
  'lock.codesDiffer': 'الرمزان غير متطابقين.',
  'lock.loosenText': 'تخفيف القفل يحتاج رمز شريكك الحالي.',
  'lock.currentCode': 'رمز الشريك الحالي',

  'reasons.title': 'أسبابي',
  'reasons.desc': 'لماذا تفعل هذا؟ ستراها حين تأتيك الرغبة. سبب في كل سطر.',
  'reasons.save': 'حفظ الأسباب',
  'reasons.saved': 'تم حفظ الأسباب.',

  'sites.title': 'قائمة الحجب',
  'sites.desc': 'احجب مواقع إضافية، مثل مواقع التواصل التي ينتشر فيها هذا المحتوى. الإضافة مسموحة دائمًا، أما الحذف فيحتاج إذن القفل.',
  'sites.placeholder': 'example.com',
  'sites.aria': 'موقع للحجب',
  'sites.block': 'احجب',
  'sites.hint': 'النطاقات الفرعية تحتاج سطرًا خاصًا بها (مثل m.example.com). سيطلب جهازك كلمة المرور عندما تكون الحماية مفعّلة.',
  'sites.groupBlocked': 'تم حجب {name}.',
  'sites.removed': 'تم حذف {site}.',
  'sites.added': 'تم حجب الموقع.',
  'sites.remove': 'حذف {site}',
  'sites.partnerText': 'حذف موقع من قائمة الحجب يحتاج رمز شريكك.',

  'devices.title': 'احمِ أجهزتك الأخرى',
  'devices.intro': 'هذا التطبيق يحمي هذا الجهاز، فأغلق الأبواب الأخرى أيضًا. المفتاح في كل خطوة: **دع شخصًا تثق به يحتفظ بكلمات المرور.**',
  'devices.router': 'راوتر الواي فاي في البيت',
  'devices.routerSteps': 'افتح صفحة الراوتر (غالبًا `192.168.1.1`، وهي مكتوبة على الراوتر).\nاجعل الـDNS هو `185.228.168.168` و`185.228.169.168`.\nدع الشخص الذي تثق به يغيّر كلمة مرور الراوتر.',
  'devices.android': 'هاتف أو تابلت أندرويد',
  'devices.androidSteps': 'الإعدادات ← ابحث عن "DNS الخاص" (Private DNS) ← اسم المضيف `family-filter-dns.cleanbrowsing.org`.\nثبّت Google Family Link واجعل الشخص الذي تثق به وليّ الأمر: سيقفل هذا الإعداد ويمنع تطبيقات VPN.',
  'devices.ios': 'آيفون أو آيباد',
  'devices.iosSteps': 'الإعدادات ← مدة استخدام الجهاز ← قيود المحتوى والخصوصية ← محتوى الويب ← تقييد مواقع البالغين.\nاجعل حذف التطبيقات وتثبيتها "عدم السماح".\nدع الشخص الذي تثق به يكتب رمز مدة استخدام الجهاز.',
  'devices.mobile': 'باقة الإنترنت وتطبيقات التواصل',
  'devices.mobileSteps': 'الراوتر لا يحمي باقة بيانات الهاتف، أما إعدادات الهاتف أعلاه فتحميها.\nفي X وReddit وTelegram أوقف المحتوى الحساس، أو احذف التطبيقات.\nلا تثبّت تطبيقات VPN أبدًا، فهي تُبطل كل فلتر.',

  'error.code-required': 'يجب أن يكتب شريكك في المحاسبة رمزه.',
  'error.wrong-code': 'الرمز غير صحيح.',
  'error.delay-required': 'اطلب الإيقاف أولًا، ثم انتظر حتى تنتهي فترة الانتظار.',
  'error.delay-pending': 'فترة الانتظار لم تنتهِ بعد.',
  'error.unknownFilter': 'فلتر غير معروف.',
  'error.unsupported': 'هذا الجهاز غير مدعوم بعد.',
  'error.enableFailed': 'لم يتم تفعيل الحماية: {error}',
  'error.disableFailed': 'لم يتم إيقاف الحماية: {error}',
  'error.reasonsList': 'يجب أن تكون الأسباب قائمة.',
  'error.sitesList': 'يجب أن تكون قائمة الحجب قائمة.',
  'error.notDomains': 'هذه ليست عناوين مواقع: {list}',
  'error.tooManySites': 'قائمة الحجب تتسع لـ{max} موقع كحد أقصى.',
  'error.sitesFailed': 'لم يتم حفظ قائمة الحجب: {error}',
  'error.checkFailed': 'تعذّر فحص الحماية: {error}',
  'error.lockType': 'نوع قفل غير معروف.',
  'error.delayRange': 'يجب أن يكون وقت الانتظار بين {min} و{max} ساعة.',
  'error.codeLength': 'يجب ألا يقل رمز الشريك عن {min} أحرف.',
  'error.language': 'لغة غير معروفة.',
  'error.tooManyAttempts': 'رموز خاطئة كثيرة. حاول مرة أخرى بعد {time}.',
  'error.notService': 'الحماية في الخلفية لا تعمل.',

  'background.title': 'الحماية في الخلفية',
  'background.onText': 'مفعّلة. تُصلح حمايتك بنفسها حتى عندما يكون التطبيق مغلقًا، ولا يمكن إلغاء تثبيت التطبيق دون إذن القفل.',
  'background.offText': 'متوقفة. فعّلها ليُلغى أي تغيير في حمايتك تلقائيًا، ولكيلا يمكن إلغاء تثبيت التطبيق دون إذن القفل.',
  'background.noRepairs': 'لم تحتج إلى إصلاح حتى الآن.',
  'background.repairs': { zero: 'لم تحتج إلى إصلاح حتى الآن.', one: 'أُصلحت تلقائيًا مرة واحدة.', two: 'أُصلحت تلقائيًا مرتين.', few: 'أُصلحت تلقائيًا {count} مرات.', many: 'أُصلحت تلقائيًا {count} مرة.', other: 'أُصلحت تلقائيًا {count} مرة.' },
  'background.lastRepair': 'آخر إصلاح: {date}.',
  'background.install': 'تفعيل الحماية في الخلفية',
  'background.installed': 'الحماية في الخلفية مفعّلة.',
  'background.installFailed': 'لم يتم تفعيل الحماية في الخلفية: {error}',
  'background.notRunning': 'لم تبدأ خدمة الخلفية. حاول مرة أخرى.',
  'background.notAvailable': 'الحماية في الخلفية تحتاج إلى النسخة المثبّتة من التطبيق.',
  'background.remove': 'إزالة الحماية في الخلفية',
  'background.removeTitle': 'إزالة الحماية في الخلفية؟',
  'background.removeText': 'لن تُصلح حمايتك نفسها بعد الآن، وسيمكن إلغاء تثبيت التطبيق بحرية.',
  'background.removed': 'تمت إزالة الحماية في الخلفية.',
  'background.removeOk': 'إزالة',

  'uninstall.title': 'إلغاء تثبيت ثبات؟',
  'uninstall.text': 'إلغاء التثبيت يوقف الحماية ويزيل الحماية في الخلفية، ويحتاج الإذن نفسه الذي يحتاجه إيقاف الحماية.',
  'uninstall.ok': 'إلغاء التثبيت',
  'uninstall.blocked': 'إلغاء التثبيت متوقف حتى يسمح القفل بذلك.',

  'notify.title': 'ثبات: حمايتك ضعفت',
  'notify.body': '{problem}{more} افتح ثبات لإصلاحها.',
  'notify.more': ' (+{count} أخرى)',
};

const DICTS: Record<Lang, Record<Key, Entry>> = { en, ar };

export const DEFAULT_REASONS: Record<Lang, readonly string[]> = {
  en: [
    'I want to be fully present with the people I love.',
    'I want my mind clear and my time back.',
    'I am stronger than an urge. It always passes.',
  ],
  ar: [
    'أريد أن أكون حاضرًا بالكامل مع من أحب.',
    'أريد ذهنًا صافيًا ووقتًا لي.',
    'أنا أقوى من أي رغبة، وهي دائمًا تزول.',
  ],
};

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

/** Picks a supported language from a locale such as "ar-EG" or "en-US". */
export function detectLang(locale: string | undefined): Lang {
  return locale && locale.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

export function isRtl(lang: Lang): boolean {
  return lang === 'ar';
}

/** Locale for dates and numbers. Arabic keeps Western digits, like the addresses and codes in the app. */
export function locale(lang: Lang): string {
  return lang === 'ar' ? 'ar-u-nu-latn' : 'en';
}

export function entryOf(lang: Lang, key: Key): Entry {
  return DICTS[lang][key] ?? en[key];
}

export function t(lang: Lang, key: Key, params: Params = {}): string {
  const entry = entryOf(lang, key);
  let text: string;
  if (typeof entry === 'string') {
    text = entry;
  } else {
    const form = new Intl.PluralRules(locale(lang)).select(Number(params.count ?? 0)) as keyof Plural;
    text = entry[form] ?? entry.other;
  }
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

/** For tests: every key of a language. */
export function keysOf(lang: Lang): Key[] {
  return Object.keys(DICTS[lang]) as Key[];
}
