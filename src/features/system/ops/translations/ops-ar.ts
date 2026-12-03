import { dt, type LanguageMessages } from "@/features/core/i18n/lib";

export default {
  ops: {
    title: "الجهاز والخدمات",
    lead: "الحالة الحية للجهاز اللي بيشغّل أدوات شغلك. بتتحدث كل 30 ثانية.",
    loadFailed: "تعذر تحميل الحالة. حدّث الصفحة وحاول تاني.",

    overallOk: "كله شغال",
    overallAttention: "محتاج انتباه",
    overallCritical: "فيه حاجة واقعة",
    overallStale: "مفيش تقارير",
    overallEmpty: "مستني أول تقرير",

    lastReport: dt("آخر تقرير {age}", {}),
    neverReported: "لسه مبعتش تقرير",
    staleTitle: "الجهاز وقّف يبعت تقارير",
    staleBody: dt(
      "مفيش حاجة وصلت من {age}. الخدمات تحت بتعرض آخر حالة معروفة، فاعتبرها غير معروفة. اتأكد إن الجهاز شغال ونافذة المراقبة مفتوحة.",
      {},
    ),

    services: "الخدمات",
    colService: "الخدمة",
    colStatus: "الحالة",
    colLastRun: "آخر تشغيل",
    colDetail: "التفاصيل",
    stateUp: "شغالة",
    stateDegraded: "ضعيفة",
    stateDown: "واقعة",
    stateLate: "متأخرة",
    stateUnknown: "غير معروفة",
    runFailed: "فشل",
    noRun: "لا يوجد",
    noServices: "مفيش خدمات اتبلّغ عنها لسه.",

    numbers: "أرقام النهارده",
    chatsToday: "محادثات النهارده",
    messagesToday: "رسائل النهارده",
    alertsSent: "تنبيهات اتبعتت",
    alertsFailed: "تنبيهات فشلت",
    templates: "قوالب واتساب",
    noNumbers: "مفيش أرقام اتبلّغ عنها لسه.",

    issues: "مشاكل مفتوحة",
    noIssues: "مفيش حاجة مفتوحة. الأعطال بتتقفل لوحدها لما الخدمة ترجع.",
    acknowledge: "تجاهل",
    acknowledgeFailed: "تعذر التجاهل. حاول تاني.",
    levelError: "خطأ",
    levelWarn: "تحذير",

    emptyTitle: "مفيش جهاز متصل لسه",
    emptyBody:
      "اعمل مفتاح API بصلاحية «تقرير التشغيل» من صفحة الإعدادات، وبعدين وجّه مراقب الجهاز على /api/ops/report. أول تقرير هيظهر اللوحة دي.",
    emptyAction: "افتح الإعدادات",
  },
} as const satisfies LanguageMessages;
