import { dt, type LanguageMessages } from "@/features/core/i18n/lib";

export default {
  agentMonitor: {
    title: "مراقبة الذكاء الاصطناعي",
    lead: "ما يفعله الذكاء الاصطناعي في الموقع الآن وكيف ردّ، مقروءًا مباشرة من برج الوكيل على جهازك. يتحدّث كل 3 ثوانٍ.",
    loadFailed: "تعذّر تحميل المراقبة. حدّث الصفحة وحاول مرة أخرى.",

    notConfiguredTitle: "المراقبة غير مُعدّة بعد",
    notConfiguredBody:
      "اضبط AGENT_TOWER_URL و AGENT_TOWER_ADMIN_KEY على Vercel (عنوان البرج ومفتاح المسؤول) لتظهر بيانات البرج هنا.",
    offlineTitle: "البرج لا يردّ",
    offlineUnreachable:
      "لا يستطيع الموقع الوصول إلى البرج. تأكّد أن الجهاز يعمل وأن البرج شغّال وأن النفق مفتوح.",
    offlineTimeout:
      "تأخّر البرج في الرد. قد يكون مشغولًا أو الجهاز في وضع السكون.",
    offlineForbidden:
      "رفض البرج مفتاح المسؤول. راجع AGENT_TOWER_ADMIN_KEY على Vercel.",
    offlineBadResponse:
      "ردّ البرج بشيء ليس بيانات مراقبة. راجع AGENT_TOWER_URL.",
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
  },
} as const satisfies LanguageMessages;
