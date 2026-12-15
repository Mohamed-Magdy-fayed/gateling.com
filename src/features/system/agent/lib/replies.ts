/**
 * Fixed customer-facing texts of the agent: the welcome, the fallback and the
 * booking outcomes. They never come from the model, so a model failure or an
 * odd model answer cannot change what a customer is told about a booking.
 * Nothing here states a price, a deadline or a promise beyond what the site
 * already says ("replies within 24 hours").
 */

export type AgentLocale = "en" | "ar";

const ARABIC = /\p{Script=Arabic}/gu;
const LATIN = /\p{Script=Latin}/gu;

/** Arabic when the text has at least as many Arabic letters as Latin ones. */
export function detectLocale(text: string): AgentLocale {
  const arabic = text.match(ARABIC)?.length ?? 0;
  const latin = text.match(LATIN)?.length ?? 0;
  return arabic > 0 && arabic >= latin ? "ar" : "en";
}

type Texts = Record<AgentLocale, string>;

export const WELCOME: Texts = {
  en: "Hi, welcome to Gateling Solutions! Tell me about your business and what you'd like to build or fix, and I'll help.",
  ar: "أهلاً بيك في Gateling Solutions! احكيلي شغلك إيه وإيه اللي عايز تعمله أو تحله، وأنا معاك.",
};

/** Model failure, invalid output, or a spent budget. */
export const FALLBACK: Texts = {
  en: "Thanks for reaching out! Please leave your name and what you need, and the team will get back to you within 24 hours.",
  ar: "شكراً لتواصلك! سيب اسمك وإيه اللي محتاجه والفريق هيرد عليك في خلال 24 ساعة.",
};

/** A sender past the daily budget; sent once per sender per Cairo day. */
export const OVER_BUDGET: Texts = {
  en: "I can't take more questions in this chat for today. Please leave your name and what you need, and the team will get back to you within 24 hours.",
  ar: "مش هقدر أرد على أسئلة تانية في الشات ده النهارده. سيب اسمك وإيه اللي محتاجه والفريق هيرد عليك في خلال 24 ساعة.",
};

/**
 * Sent once when a model turn runs long (see `performAgentTurn`), so the
 * customer knows a reply is still coming. The agent's own turn ignores it:
 * `isBusyNotice` drops it from the thread the model reads.
 */
export const BUSY: Texts = {
  en: "We're a little busy right now, so my reply may take a few moments. Thanks for waiting!",
  ar: "إحنا مشغولين شوية دلوقتي، فممكن ردي يتأخر لحظات. شكراً على صبرك!",
};

/** True for a stored busy notice, in either language. */
export function isBusyNotice(body: string): boolean {
  const text = body.trim();
  return text === BUSY.en || text === BUSY.ar;
}

export const NEEDS_PHONE: Texts = {
  en: "To book it, please type your WhatsApp number here in the chat.",
  ar: "عشان أحجزلك، اكتب رقم الواتساب بتاعك هنا في الشات.",
};

export const CUSTOM_TIME_RECEIVED: Texts = {
  en: "Got it, I passed your preferred times to the team. They'll confirm with you.",
  ar: "تمام، وصّلت المواعيد اللي تناسبك للفريق وهيأكدوا معاك.",
};

export const NO_OPEN_SLOTS: Texts = {
  en: "I don't see open times right now. Tell me what suits you and the team will confirm.",
  ar: "مفيش مواعيد متاحة دلوقتي. قولي إيه المناسب ليك والفريق هيأكد معاك.",
};

export const BOOKING_DISABLED: Texts = {
  en: "Online booking is paused right now. Tell me a time that suits you and the team will confirm it.",
  ar: "الحجز أونلاين متوقف دلوقتي. قولي إيه الوقت المناسب ليك والفريق هيأكد معاك.",
};

export const SLOT_TAKEN: Texts = {
  en: "Sorry, that time was just taken.",
  ar: "للأسف الميعاد ده اتحجز حالاً.",
};

export const ALREADY_BOOKED: Texts = {
  en: "You already have an upcoming consultation with us, so I can't book another one. If you need to change it, the team will help.",
  ar: "عندك استشارة محجوزة بالفعل، فمش هقدر أحجز تانية. لو عايز تغيّرها الفريق هيساعدك.",
};

export const RATE_LIMITED: Texts = {
  en: "There have been a lot of booking attempts from this number. Please try again later or write to info@gateling.com.",
  ar: "حصلت محاولات حجز كتير من الرقم ده. جرّب تاني بعد شوية أو ابعت على info@gateling.com.",
};

export const INVALID_PHONE: Texts = {
  en: "That number doesn't look right. Please type your WhatsApp number with the country code.",
  ar: "الرقم ده مش مظبوط. اكتب رقم الواتساب بكود الدولة.",
};

export const BOOKING_ERROR: Texts = {
  en: "Something went wrong with the booking. The team has been told and will contact you.",
  ar: "حصلت مشكلة في الحجز. الفريق هيتواصل معاك.",
};

export const pick = (texts: Texts, locale: AgentLocale): string =>
  texts[locale];

/** "Confirmed" text; the time comes from the booking service, not the model. */
export function bookedReply(
  when: { day: string; time: string },
  locale: AgentLocale,
): string {
  return locale === "ar"
    ? `تم حجز استشارتك المجانية (30 دقيقة) يوم ${when.day} الساعة ${when.time} بتوقيت القاهرة. الفريق هيتواصل معاك بتفاصيل المكالمة.`
    : `Done! Your free 30-minute consultation is booked for ${when.day} at ${when.time} (Cairo time). The team will follow up with the call details.`;
}

export type OfferedDayText = { day: string; times: string[] };

/** The slot offer, formatted without the model so a time is never invented. */
export function offerReply(
  days: OfferedDayText[],
  locale: AgentLocale,
  options: { dateUnavailable?: boolean } = {},
): string {
  const lines = days.map(
    (entry) => `• ${entry.day}: ${entry.times.join(", ")}`,
  );
  const intro =
    locale === "ar"
      ? `${options.dateUnavailable ? "مفيش مواعيد في اليوم ده. " : ""}دي مواعيد فاضية للاستشارة المجانية (30 دقيقة، بتوقيت القاهرة):`
      : `${options.dateUnavailable ? "Nothing is open that day. " : ""}Here are some open times for the free 30-minute consultation (Cairo time):`;
  const outro =
    locale === "ar"
      ? "أنهي ميعاد يناسبك؟ ولو محتاج وقت تاني قولي والفريق هيأكد معاك."
      : "Which one suits you? If you need another time, tell me and the team will confirm.";
  return [intro, ...lines, outro].join("\n");
}

/** The close after a project interview when the model's own closing is missing or unsafe. */
export const BRIEF_CLOSING: Texts = {
  en: "Thank you, that's really helpful. The Gateling team will review it and get back to you. If you'd like to talk it through, we also offer a free 30-minute call.",
  ar: "شكراً ليك، الكلام ده مفيد جداً. فريق Gateling هيراجعه ويرد عليك. ولو حابب تتكلم معانا، عندنا مكالمة مجانية 30 دقيقة.",
};
