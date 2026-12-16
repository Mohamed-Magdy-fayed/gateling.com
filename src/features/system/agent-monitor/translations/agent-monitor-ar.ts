import { dt, type LanguageMessages } from "@/features/core/i18n/lib";

export default {
  agentMonitor: {
    title: "مراقبة الذكاء الاصطناعي",
    lead: "ما يفعله الذكاء الاصطناعي في الموقع الآن وكيف ردّ، مقروءًا مباشرة من برج الوكيل على جهازك. يتحدّث كل 3 ثوانٍ.",
    loadFailed: "تعذّر تحميل المراقبة. حدّث الصفحة وحاول مرة أخرى.",

    notConfiguredTitle: "المراقبة غير مُعدّة بعد",
    notConfiguredBody:
      "من صفحة الإعدادات، اضبط عنوان برج الوكيل (وفعّله) ومفتاحَي الموقع والمسؤول لتظهر بيانات البرج هنا.",
    offlineTitle: "البرج لا يردّ",
    offlineUnreachable:
      "لا يستطيع الموقع الوصول إلى البرج. تأكّد أن الجهاز يعمل وأن البرج شغّال وأن النفق مفتوح.",
    offlineTimeout:
      "تأخّر البرج في الرد. قد يكون مشغولًا أو الجهاز في وضع السكون.",
    offlineForbidden:
      "رفض البرج مفتاح المسؤول. راجع مفتاح المسؤول لبرج الوكيل في صفحة الإعدادات.",
    offlineBadResponse:
      "ردّ البرج بشيء ليس بيانات مراقبة. راجع عنوان برج الوكيل في صفحة الإعدادات.",
    serverTime: dt("وقت البرج {time}", {}),

    today: "اليوم",
    requestsToday: "الطلبات",
    modelCallsToday: "استدعاءات النموذج",
    limitUsed: dt("{percent:number}% من الحد المجاني {limit:number} يوميًا", {}),
    cacheHits: "رُدّت من الذاكرة المؤقتة",
    blocked: "محظورة",
    evalsFailed: "فحوص فاشلة",
    avgTime: "متوسط الوقت",
    seconds: dt("{value} ث", {}),

    running: "يعمل الآن",
    runningEmpty: "لا شيء يعمل الآن.",
    recent: "أحدث الطلبات",
    recentEmpty: "لا طلبات اليوم بعد.",
    colTime: "الوقت",
    colMessage: "الرسالة (مُخفاة البيانات)",
    colReply: "الرد",
    colStoppedAt: "انتهى عند",
    colCalls: "الاستدعاءات",
    colChecks: "الفحوص",
    colDuration: "المدة",
    layers: "الطبقات",
    showLayers: "عرض الطبقات",
    hideLayers: "إخفاء الطبقات",
    noText: "—",
    checksPass: "ناجح",
    checksFail: "فاشل",
    checksNone: "لا يوجد",

    keysTitle: "مفاتيح البرج",
    keysBody:
      "استبدل مفتاحَي الموقع والمسؤول بمفاتيح عشوائية جديدة. يحتفظ البرج ببصماتها فقط، ويحفظها الموقع مشفّرة، وتظل المفاتيح القديمة صالحة 10 دقائق.",
    rotate: "تغيير المفاتيح",
    rotating: "جارٍ التغيير…",
    rotated: "المفاتيح الجديدة مفعّلة.",
    rotateNotConfigured:
      "اضبط عنوان البرج ومفتاح المسؤول في صفحة الإعدادات أولًا.",
    rotateFailedUnreachable: "تعذّر الوصول إلى البرج، فلم تتغير المفاتيح.",
    rotateFailedTimeout: "تأخّر البرج في الرد، فلم تتغير المفاتيح.",
    rotateFailedForbidden:
      "رفض البرج مفتاح المسؤول الحالي، فلم تتغير المفاتيح.",
    rotateFailedRejected:
      "رفض البرج المفاتيح الجديدة، فلم تتغير. قد يحتاج إلى آخر تحديث للبرج.",
    rotateFailedSaveFailed:
      "قبل البرج المفاتيح الجديدة لكن الموقع لم يحفظها. غيّرها مرة أخرى خلال 10 دقائق.",
  },
} as const satisfies LanguageMessages;
