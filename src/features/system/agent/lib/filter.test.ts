import { describe, expect, test } from "vitest";

import { ABUSE_PHRASES, ABUSE_WORDS } from "./abuse-words";
import {
  foldText,
  type RecentMessage,
  REPEAT_WINDOW_MS,
  SESSION_WINDOW_MS,
  type ScreenResult,
  screenMessage,
} from "./filter";

const NOW = new Date("2026-12-10T12:00:00Z");
const minutesAgo = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60 * 1000);

const customer = (text: string, minutes = 1): RecentMessage => ({
  text,
  at: minutesAgo(minutes),
  fromCustomer: true,
});
const agent = (text: string, minutes = 1): RecentMessage => ({
  text,
  at: minutesAgo(minutes),
  fromCustomer: false,
});

const screen = (text: string, recent: RecentMessage[] = []): ScreenResult =>
  screenMessage(text, recent, NOW);

/** A thread where the agent has already answered once. */
const replied: RecentMessage[] = [
  customer("عايز موقع لمحلي", 20),
  agent("أهلا! محلك بيشتغل في إيه؟", 19),
];

describe("foldText", () => {
  test("removes diacritics, tatweel and unifies alef, ya and ta marbuta", () => {
    expect(foldText("السَّلامُ عَلَيْكُم")).toBe("السلام عليكم");
    expect(foldText("أهلاً")).toBe("اهلا");
    expect(foldText("إزّيّك")).toBe("ازيك");
    expect(foldText("مــرحــبا")).toBe("مرحبا");
    expect(foldText("شرموطة")).toBe("شرموطه");
    expect(foldText("متى")).toBe("متي");
  });

  test("maps Arabic-Indic digits and collapses whitespace", () => {
    expect(foldText("  ٠١١٢٣   ")).toBe("01123");
    expect(foldText("Hello\n\tWorld")).toBe("hello world");
  });

  test("every abuse entry is already in folded form", () => {
    for (const entry of [...ABUSE_WORDS, ...ABUSE_PHRASES]) {
      expect(foldText(entry), entry).toBe(entry);
    }
  });
});

describe("empty and symbol-only messages", () => {
  test.each(["", "   ", "\n\t", "​​"])("%j is dropped as empty", (t) => {
    expect(screen(t)).toEqual({ kind: "drop", reason: "empty" });
  });

  test.each(["?", ".", "...", "؟", "!!"])(
    "%j alone is dropped, not struck",
    (t) => {
      expect(screen(t)).toEqual({ kind: "drop", reason: "no_content" });
    },
  );

  test("a pile of punctuation is a strike", () => {
    expect(screen("!!!!!!!!")).toEqual({
      kind: "strike",
      reason: "gibberish_symbols",
    });
    expect(screen("@#$%^&*()")).toEqual({
      kind: "strike",
      reason: "gibberish_symbols",
    });
  });
});

describe("welcome: the first bare greeting or filler in a thread", () => {
  test.each([
    "hi",
    "Hi!",
    "hello",
    "Hey",
    "heyyyy",
    "hiiiii",
    "hello there",
    "hi gateling",
    "good morning",
    "Good evening!",
    "hello, how are you?",
    "salam",
    "assalamu alaikum",
    "Salaam alaykum",
    "السلام عليكم",
    "السلام عليكم ورحمة الله وبركاته",
    "سلام عليكم",
    "وعليكم السلام",
    "اهلا",
    "أهلاً وسهلاً",
    "اهلااا",
    "مرحبا",
    "مرحباً",
    "هاي",
    "صباح الخير",
    "مساء الخير",
    "ازيك",
    "ok",
    "OK",
    "okay",
    "thanks",
    "Thank you",
    "thank you so much",
    "thx",
    "شكرا",
    "شكراً جزيلاً",
    "تسلم",
    "تمام",
    "اوكي",
    "👍",
    "🙏🙏",
    "😂😂😂😂😂😂😂😂😂😂😂😂😂😂",
    "👋",
    "[sticker]",
    "<Media omitted>",
    "ههههههههه",
    "hahaha",
    "hhhh",
  ])("%j gets the welcome in a fresh thread", (text) => {
    expect(screen(text)).toEqual({ kind: "welcome" });
  });

  test("a thread whose last message is older than the session window is fresh again", () => {
    const stale = [
      customer("hi", SESSION_WINDOW_MS / 60000 + 5),
      agent("Welcome!", SESSION_WINDOW_MS / 60000 + 4),
    ];
    expect(screen("hi", stale)).toEqual({ kind: "welcome" });
  });
});

describe("greetings and filler after the thread has started", () => {
  test("a second hi before any reply is dropped", () => {
    expect(screen("hi", [customer("hi", 1)])).toEqual({
      kind: "drop",
      reason: "repeated_greeting",
    });
    expect(screen("السلام عليكم", [customer("hello", 2)])).toEqual({
      kind: "drop",
      reason: "repeated_greeting",
    });
  });

  test("a greeting after only dropped no-content messages still gets the welcome", () => {
    expect(screen("Hi", [customer(".", 20)])).toEqual({ kind: "welcome" });
    expect(screen("اهلا", [customer("?", 5), customer("...", 3)])).toEqual({
      kind: "welcome",
    });
  });

  test("a repeated greeting after the welcome is dropped", () => {
    const thread = [customer("hi", 5), agent("Welcome to Gateling!", 4)];
    expect(screen("hello", thread)).toEqual({
      kind: "drop",
      reason: "repeated_greeting",
    });
    expect(screen("اهلا", thread)).toEqual({
      kind: "drop",
      reason: "repeated_greeting",
    });
  });

  test("a greeting after a real question is dropped, the question is still pending", () => {
    expect(screen("hi", [customer("how much is a website?", 1)])).toEqual({
      kind: "drop",
      reason: "repeated_greeting",
    });
  });

  test("thanks and emoji after a reply are dropped", () => {
    expect(screen("thanks", replied)).toEqual({
      kind: "drop",
      reason: "filler",
    });
    expect(screen("شكرا", replied)).toEqual({ kind: "drop", reason: "filler" });
    expect(screen("👍", replied)).toEqual({ kind: "drop", reason: "filler" });
  });

  test("ok or tamam right after an agent message may be an answer, so it passes", () => {
    expect(screen("ok", replied)).toEqual({ kind: "pass" });
    expect(screen("تمام", replied)).toEqual({ kind: "pass" });
    expect(screen("اوكي", replied)).toEqual({ kind: "pass" });
  });

  test("ok with no agent reply yet is dropped", () => {
    expect(screen("ok", [customer("عايز موقع", 1)])).toEqual({
      kind: "drop",
      reason: "filler",
    });
  });
});

describe("a greeting with substance is a real message", () => {
  test.each([
    "hi, I need a website for my cafe",
    "hello how much is an online booking system",
    "السلام عليكم عايز اعمل موقع",
    "اهلا عايز اسأل على سعر تطبيق",
    "hi are you open on Friday",
    "thanks, one more question about pricing",
    "شكرا بس عايز اعرف التفاصيل",
    "how are you doing with my order",
  ])("%j passes", (text) => {
    expect(screen(text)).toEqual({ kind: "pass" });
    expect(screen(text, replied)).toEqual({ kind: "pass" });
  });
});

describe("repeats", () => {
  test("the same message again before a reply is dropped", () => {
    const thread = [customer("how much is a website for a cafe?", 3)];
    expect(screen("how much is a website for a cafe?", thread)).toEqual({
      kind: "drop",
      reason: "repeat",
    });
  });

  test("case, punctuation, spacing and stretched letters do not hide a repeat", () => {
    const thread = [customer("How much is the website???", 3)];
    expect(screen("how   much is the websiteee", thread)).toEqual({
      kind: "drop",
      reason: "repeat",
    });
  });

  test("Arabic repeats are caught across diacritics and alef forms", () => {
    const thread = [customer("أريد موقعاً إلكترونياً لمحلي", 3)];
    expect(screen("اريد موقعا الكترونيا لمحلي", thread)).toEqual({
      kind: "drop",
      reason: "repeat",
    });
    const same = [customer("عايز اعرف سعر الموقع", 3)];
    expect(screen("عايز أعرف سعر الموقع؟", same)).toEqual({
      kind: "drop",
      reason: "repeat",
    });
  });

  test("a long message repeated after a reply is still a repeat", () => {
    const text = "I want a booking system for my two branches please";
    const thread = [customer(text, 10), agent("Sure, tell me more.", 9)];
    expect(screen(text, thread)).toEqual({ kind: "drop", reason: "repeat" });
  });

  test("a short message repeated after a reply is an answer, not a repeat", () => {
    const thread = [
      customer("yes", 10),
      agent("Want a call tomorrow?", 9),
      customer("2", 8),
      agent("Which day works?", 7),
    ];
    expect(screen("2", thread)).toEqual({ kind: "pass" });
    expect(screen("yes", thread)).toEqual({ kind: "pass" });
  });

  test("the same question long after the repeat window passes", () => {
    const minutes = REPEAT_WINDOW_MS / 60000 + 5;
    const thread = [customer("how much is a website for a cafe?", minutes)];
    expect(screen("how much is a website for a cafe?", thread)).toEqual({
      kind: "pass",
    });
  });

  test("an agent message with the same text is not a customer repeat", () => {
    const thread = [agent("how much is a website for a cafe?", 3)];
    expect(screen("how much is a website for a cafe?", thread)).toEqual({
      kind: "pass",
    });
  });

  test("a different message is not a repeat", () => {
    expect(
      screen("do you build mobile apps?", [customer("how much?", 2)]),
    ).toEqual({ kind: "pass" });
  });
});

describe("gibberish", () => {
  test.each([
    ["asdf", "gibberish_keyboard"],
    ["asdfghjkl", "gibberish_keyboard"],
    ["qwerty", "gibberish_keyboard"],
    ["qwertyuiop", "gibberish_keyboard"],
    ["zxcvbnm", "gibberish_keyboard"],
    ["asdfjkl hello", "gibberish_keyboard"],
    ["ضصثقف", "gibberish_keyboard"],
    ["شسيبلاتنم", "gibberish_keyboard"],
  ])("keyboard mash %j is a strike", (text, reason) => {
    expect(screen(text)).toEqual({ kind: "strike", reason });
  });

  test.each([
    "bcdfghjk",
    "sdkjfhsd",
    "xzxzxzxz",
    "ghjkl;",
  ])("no vowels, no Arabic %j is a strike", (text) => {
    expect(screen(text).kind).toBe("strike");
  });

  test("a long consonant pile inside a longer message is a strike", () => {
    expect(screen("hello sdkjfhsdkjfh world")).toEqual({
      kind: "strike",
      reason: "gibberish_consonants",
    });
  });

  test.each([
    "aaaaaaaaaaaaaaaa",
    "!!!!!!!!!!!!!!!!",
    "price 0000000000000 ok",
    "لللللللللللللللل",
  ])("very long repeated characters %j is a strike", (text) => {
    expect(screen(text).kind).toBe("strike");
  });

  test("symbol soup mixed with letters is a strike", () => {
    expect(screen("a@#$%^&*(b")).toEqual({
      kind: "strike",
      reason: "gibberish_symbols",
    });
  });

  test("letter and digit soup is a strike", () => {
    expect(screen("a1b2c3d4e5f6")).toEqual({
      kind: "strike",
      reason: "gibberish_mixed",
    });
  });

  test("Cyrillic or Chinese text is not gibberish", () => {
    expect(screen("Привет, мне нужен сайт").kind).toBe("pass");
    expect(screen("我需要一个网站").kind).toBe("pass");
  });
});

describe("abuse", () => {
  test.each([
    "fuck you",
    "FUCK YOU!!!",
    "you are a fucking scammer",
    "this is bullshit",
    "what a bitch",
    "go to hell",
    "shut up",
    "kill yourself",
    "you idiot",
    "stfu",
    "f u c k",
    "f.u.c.k you",
    "fuuuuuck",
    "sh1t service",
    "5hit",
    "b!tch",
    "a$$hole",
    "d1ckhead",
    "motherfucker",
    "ya kalb",
    "ibn el kalb",
    "kosomak",
    "sharmouta",
    "ya 7mar",
    "5awal",
    "3ars",
    "كسمك",
    "كس امك",
    "يا ابن الكلب",
    "ابن المتناكة",
    "يا شرموطة",
    "شَرْمُوطَة",
    "يلعن ابوكم",
    "يا كلب",
    "يا حمار",
    "يا غبي",
    "انت خول",
    "عرص",
    "طيزك",
    "اخرس",
    "كــســمــك",
    "كسسسسمك",
    "إخرس يا حيوان",
  ])("%j is abuse", (text) => {
    expect(screen(text)).toEqual({ kind: "strike", reason: "abuse" });
  });

  test("abuse inside a longer sentence is still abuse", () => {
    expect(
      screen("I asked three times and nobody answers, you are all bastards"),
    ).toEqual({ kind: "strike", reason: "abuse" });
    expect(screen("الله يلعن ابوكم وابو الشغل ده")).toEqual({
      kind: "strike",
      reason: "abuse",
    });
  });

  test("abuse beats the greeting rule", () => {
    expect(screen("hi fuck you", [customer("hi", 1)])).toEqual({
      kind: "strike",
      reason: "abuse",
    });
  });

  test("repeated abuse is struck every time", () => {
    const thread = [customer("fuck you", 1)];
    expect(screen("fuck you", thread)).toEqual({
      kind: "strike",
      reason: "abuse",
    });
  });
});

describe("false-positive guards: real questions always pass", () => {
  test.each([
    // short English questions
    "how much?",
    "How much is it?",
    "price?",
    "prices",
    "pricing?",
    "cost?",
    "where are you?",
    "when are you open",
    "do you do apps?",
    "can I book a call",
    "free consultation?",
    "website?",
    "I need a website",
    "I need an app for my restaurant",
    "do you build mobile apps?",
    "what services do you offer",
    "who is the founder",
    "How long does a project take?",
    "tomorrow at 7pm",
    "Friday after 9pm",
    "next week",
    "yes",
    "no",
    "yes please",
    "sure",
    "the second one",
    "my name is Ahmed",
    "I run a cafe in Nasr City",
    "can we talk on the phone?",
    "I have a class with 200 students and need a school system",
    "I want an assistant for my team",
    "Please pass the details to the manager",
    "My email is ahmed@example.com",
    "see https://example.com/menu for my current site",
    "wtf nvr rcvd any reply",
    "pls call me",
    // short Arabic questions
    "عايز موقع",
    "عايز تطبيق",
    "كام السعر؟",
    "بكام؟",
    "سعر الموقع كام",
    "فين مكانكم",
    "انتو فين",
    "عندكم تطبيق موبايل؟",
    "عايز احجز استشارة",
    "ممكن اكلم حد؟",
    "عايز اتكلم معاك",
    "عايز اعمل نظام لمحل ملابس",
    "نظام حجوزات للكافيه",
    "ينفع نتكلم بكرة؟",
    "بكرة الساعة 7 مساءً",
    "نعم",
    "لا",
    "ايوه",
    "اه",
    "التاني",
    "اسمي أحمد",
    "كسب العملاء ازاي",
    "عندي زبون عايز يحجز",
    "كسر الشاشة بتاعتي",
    "اسم صاحب الشركة خولة",
    "عايز دورة عن الذكاء الاصطناعي",
    "هل ممكن تعملولي موقع زي ده؟",
    // numbers and contact details
    "01123862218",
    "+20 112 386 2218",
    "+201123862218",
    "٠١١٢٣٨٦٢٢١٨",
    "10:30 pm",
    "12/14",
    "2",
    "2026-12-14 19:30",
    "pls call 01123862218",
    // mixed script and punctuation
    "Hi!! I need help with my site (urgent)",
    "price????",
    "عايز موقع!!!",
    "How much?? Please reply",
    "Is it ok? thanks",
    "ok so how much is it",
    // names and loanwords that contain abuse substrings
    "Dick Brown is my accountant",
    "pass",
    "classic design please",
    "assistant manager",
    "Scunthorpe",
    "cockpit booking system",
  ])("%j passes", (text) => {
    expect(screen(text)).toEqual({ kind: "pass" });
  });

  test("the same questions still pass inside a replied thread", () => {
    for (const text of ["how much?", "عايز موقع", "بكام؟", "price?"]) {
      expect(screen(text, replied), text).toEqual({ kind: "pass" });
    }
  });
});
