import { ABUSE_PHRASES, ABUSE_WORDS } from "./abuse-words";

/**
 * Message screen for the customer agent. Pure: no I/O, no clock reads (the
 * caller passes `now`), so every rule is unit-tested. It runs before any
 * model call, and anything but `pass` costs zero model requests.
 *
 * Order matters: empty, abuse, gibberish, bare greeting/filler, repeat, pass.
 * The bias is toward `pass`: a short real question in Arabic or English
 * ("how much?", "عايز موقع") must always reach the model, and a wrong `pass`
 * costs one free request while a wrong `strike` mutes a customer.
 */

export type RecentMessage = {
  text: string;
  at: Date;
  /** True for the customer's own messages, false for the agent or an admin. */
  fromCustomer: boolean;
};

export type DropReason =
  | "empty"
  | "no_content"
  | "repeat"
  | "repeated_greeting"
  | "filler";

export type StrikeReason =
  | "abuse"
  | "gibberish_symbols"
  | "gibberish_no_vowels"
  | "gibberish_consonants"
  | "gibberish_keyboard"
  | "gibberish_repeated_chars"
  | "gibberish_mixed";

export type ScreenResult =
  | { kind: "welcome" }
  | { kind: "drop"; reason: DropReason }
  | { kind: "strike"; reason: StrikeReason }
  | { kind: "pass" };

/** An identical customer message inside this window is a repeat. */
export const REPEAT_WINDOW_MS = 30 * 60 * 1000;
/**
 * Messages older than this no longer count as "this conversation" for the
 * welcome and the greeting rules, so a customer who comes back the next day
 * and says hi gets the welcome again.
 */
export const SESSION_WINDOW_MS = 12 * 60 * 60 * 1000;
/** A short repeat after an agent reply ("yes", "1") is an answer, not spam. */
const REPEAT_MIN_CHARS_AFTER_REPLY = 12;

const DIACRITICS = /[ً-ٰٟۖ-ۭ]/g;
const INVISIBLES = /[​-‏‪-‮⁠﻿]/g;
const ARABIC_INDIC_DIGITS = /[٠-٩۰-۹]/g;

/**
 * The comparison form of a message: lower case, compatibility-normalised,
 * Arabic diacritics and tatweel removed, alef variants as ا, ى as ي, ة as ه,
 * Arabic-Indic digits as ASCII, whitespace collapsed.
 */
export function foldText(input: string): string {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .replace(INVISIBLES, "")
    .replace(DIACRITICS, "")
    .replace(/ـ/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ک/g, "ك")
    .replace(/ی/g, "ي")
    .replace(ARABIC_INDIC_DIGITS, (digit) =>
      String(digit.charCodeAt(0) & 0xf),
    )
    .replace(/\s+/g, " ")
    .trim();
}

/** Every run of the same character becomes one ("helloooo" -> "helo"). */
function squash(text: string): string {
  return text.replace(/(.)\1+/gu, "$1");
}

/** Runs of three or more become one; double letters ("ass") survive. */
function squashLong(text: string): string {
  return text.replace(/(.)\1{2,}/gu, "$1");
}

const WORD_CHARS = /[\p{L}\p{N}]+/gu;
const LETTER = /\p{L}/u;
const DIGIT = /\p{N}/u;
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;
const ARABIC_LETTER = /\p{Script=Arabic}/u;
const LATIN_LETTER = /\p{Script=Latin}/u;

function words(text: string): string[] {
  return text.match(WORD_CHARS) ?? [];
}

// ---------------------------------------------------------------------------
// Abuse
// ---------------------------------------------------------------------------

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "!": "i",
  "+": "t",
};

const ABUSE_WORD_SET = new Set(ABUSE_WORDS);
const ABUSE_PHRASE_LIST = ABUSE_PHRASES.map((phrase) => ` ${phrase} `);

/** Splits on whitespace but keeps the characters leetspeak is written with. */
function rawTokens(folded: string): string[] {
  return folded.split(/\s+/).filter(Boolean);
}

function leetToken(token: string): string | null {
  const trimmed = token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  if (!LETTER.test(trimmed)) return null;
  const mapped = trimmed
    .replace(/[0134@$!+57]/g, (char) => LEET[char] ?? char)
    .replace(/[*._-]/g, "");
  return mapped;
}

/** "f u c k" -> "fuck": runs of three or more single Latin letters are joined. */
function joinSpacedLetters(tokens: string[]): string[] {
  const joined: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length >= 3) joined.push(run.join(""));
    run = [];
  };
  for (const token of tokens) {
    if (/^[a-z]$/.test(token)) run.push(token);
    else flush();
  }
  flush();
  return joined;
}

function hasAbuse(folded: string): boolean {
  const plain = words(folded);
  const tokens = rawTokens(folded);
  const leet = tokens
    .map(leetToken)
    .filter((token): token is string => token !== null);

  const variants: string[][] = [
    plain,
    plain.map(squashLong),
    leet,
    leet.map(squashLong),
    joinSpacedLetters(tokens.map((t) => t.replace(/[^\p{L}]/gu, ""))),
  ];

  for (const variant of variants) {
    if (variant.some((token) => ABUSE_WORD_SET.has(token))) return true;
    const padded = ` ${variant.join(" ")} `;
    if (ABUSE_PHRASE_LIST.some((phrase) => padded.includes(phrase))) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Gibberish
// ---------------------------------------------------------------------------

const LATIN_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const ARABIC_ROWS = ["ضصثقفغعهخحجد", "شسيبلاتنمكط", "ئءؤرلاىةوزظ"];

/** Four-key runs that are never part of a word; five-key runs are taken from the rows. */
const FOUR_KEY_RUNS = [
  "asdf",
  "sdfg",
  "dfgh",
  "fghj",
  "ghjk",
  "hjkl",
  "zxcv",
  "xcvb",
  "cvbn",
  "vbnm",
  "qwer",
  "tyui",
  "yuio",
  "uiop",
];

function runsOfLength(rows: string[], length: number, reverse: boolean) {
  const runs: string[] = [];
  for (const row of rows) {
    const keys = reverse ? [...row].reverse().join("") : row;
    for (let i = 0; i + length <= keys.length; i += 1) {
      runs.push(keys.slice(i, i + length));
    }
  }
  return runs;
}

const KEYBOARD_RUNS: string[] = [
  ...FOUR_KEY_RUNS,
  ...runsOfLength(LATIN_ROWS, 5, false),
  ...runsOfLength(LATIN_ROWS, 5, true),
  ...runsOfLength(ARABIC_ROWS, 5, false),
  ...runsOfLength(ARABIC_ROWS, 5, true),
];

function hasKeyboardRun(text: string): boolean {
  // Arabic rows are checked on the lightly folded text, before ى/ة/ؤ/ئ are
  // rewritten, so the raw key letters still match.
  return words(text).some(
    (token) =>
      token.length <= 24 && KEYBOARD_RUNS.some((run) => token.includes(run)),
  );
}

const VOWELS = new Set(["a", "e", "i", "o", "u", "y"]);

function hasLongConsonantRun(folded: string): boolean {
  return folded.split(/\s+/).some((token) => {
    if (/[@./:\d]/.test(token)) return false;
    const latin = token.replace(/[^a-z]/g, "");
    const lettersOnly = token.replace(/[^\p{L}]/gu, "");
    if (latin.length < 7 || latin.length !== lettersOnly.length) {
      return false;
    }
    let run = 0;
    for (const char of latin) {
      run = VOWELS.has(char) ? 0 : run + 1;
      if (run >= 7) return true;
    }
    return false;
  });
}

/** Phone numbers, times, dates and plain numbers: digits and their separators. */
const NUMERIC_ONLY = /^[\d\s+\-().:/,]+$/;

type Composition = {
  letters: number;
  digits: number;
  emoji: number;
  symbols: number;
  /** Symbol count with each run of the same punctuation counted once. */
  distinctSymbols: number;
};

function compose(text: string): Composition {
  const out: Composition = {
    letters: 0,
    digits: 0,
    emoji: 0,
    symbols: 0,
    distinctSymbols: 0,
  };
  let previousSymbol = "";
  for (const char of text) {
    if (/[\s\p{M}\p{Cf}\p{Cc}]/u.test(char)) continue;
    if (LETTER.test(char)) out.letters += 1;
    else if (DIGIT.test(char)) out.digits += 1;
    else if (EMOJI.test(char)) out.emoji += 1;
    else {
      out.symbols += 1;
      if (char !== previousSymbol) out.distinctSymbols += 1;
      previousSymbol = char;
      continue;
    }
    previousSymbol = "";
  }
  return out;
}

function mixedAlnumToken(text: string): boolean {
  return text.split(/\s+/).some((token) => {
    if (token.length < 10 || /[@./:]/.test(token)) return false;
    let switches = 0;
    let previous: "l" | "d" | null = null;
    for (const char of token) {
      const kind = LETTER.test(char) ? "l" : DIGIT.test(char) ? "d" : null;
      if (!kind) continue;
      if (previous && previous !== kind) switches += 1;
      previous = kind;
    }
    return switches >= 5;
  });
}

/** 12+ of the same letter or digit in a row; "hhhhh" and "هههههه" are laughter. */
function hasLongRepeatedChars(text: string): boolean {
  const match = /([\p{L}\p{N}])\1{11,}/u.exec(text);
  if (!match) return false;
  return match[1] !== "h" && match[1] !== "ه";
}

function gibberishReason(
  raw: string,
  folded: string,
  composition: Composition,
): StrikeReason | null {
  const { letters, symbols, distinctSymbols, digits } = composition;
  const total = letters + digits + composition.emoji + symbols;

  if (letters + digits + composition.emoji === 0) {
    // Only punctuation: a few ("?", "...") is impatience, a pile is noise.
    return symbols > 5 ? "gibberish_symbols" : null;
  }

  // A bare number, phone number, date or time is an answer, not noise.
  if (NUMERIC_ONLY.test(folded)) return null;

  if (total >= 6 && distinctSymbols / total > 0.5) return "gibberish_symbols";
  if (hasLongRepeatedChars(folded)) return "gibberish_repeated_chars";
  const lightlyFolded = raw.normalize("NFKC").toLowerCase().replace(DIACRITICS, "");
  if (hasKeyboardRun(lightlyFolded)) {
    return "gibberish_keyboard";
  }
  if (mixedAlnumToken(folded)) return "gibberish_mixed";

  // No vowel anywhere and no Arabic: "bcdfg", "sdkjh fgh". Short chat
  // abbreviations ("wtf nvr rcvd", "pls") stay under both limits.
  const hasArabic = ARABIC_LETTER.test(folded);
  const latinLetters = [...folded].filter((char) => LATIN_LETTER.test(char));
  const otherLetters = letters - latinLetters.length;
  if (
    !hasArabic &&
    otherLetters === 0 &&
    latinLetters.length >= 5 &&
    !latinLetters.some((char) => VOWELS.has(char))
  ) {
    const longestToken = Math.max(
      0,
      ...words(folded)
        .filter((token) => /^[a-z]+$/.test(token))
        .map((token) => squash(token).length),
    );
    if (longestToken >= 5 || squash(latinLetters.join("")).length >= 10) {
      return "gibberish_no_vowels";
    }
  }
  if (hasLongConsonantRun(folded)) return "gibberish_consonants";
  return null;
}

// ---------------------------------------------------------------------------
// Greetings and filler
// ---------------------------------------------------------------------------

type FillerClass = "greeting" | "thanks" | "ack" | "emoji";

const GREETING_CORE = [
  // English
  "hi",
  "hello",
  "hey",
  "hola",
  "yo",
  "hiya",
  "howdy",
  "sup",
  "morning",
  "evening",
  "afternoon",
  // Salam, Latin letters
  "salam",
  "salaam",
  "assalam",
  "assalamu",
  "assalamualaikum",
  "salamualaikum",
  "asalam",
  "slm",
  "alaikum",
  "alaykum",
  "alykom",
  "alaykom",
  "alaikom",
  "alikom",
  "alikum",
  "alekum",
  "aleikum",
  "walaikum",
  "walaykum",
  // Arabic script
  "السلام",
  "سلام",
  "عليكم",
  "وعليكم",
  "اهلا",
  "وسهلا",
  "مرحبا",
  "مرحبتين",
  "هلا",
  "هاي",
  "هلو",
  "صباح",
  "مساء",
  "الخير",
  "النور",
  "ازيك",
  "ازيكم",
  "اخبارك",
  "اخباركم",
  "حالك",
  "عامل",
];

const THANKS_CORE = [
  "thanks",
  "thank",
  "thx",
  "ty",
  "tysm",
  "tnx",
  "thanx",
  "bye",
  "goodbye",
  "شكرا",
  "تسلم",
  "تسلمي",
  "يسلمو",
  "مشكور",
  "مشكوره",
  "جزاك",
];

const ACK_CORE = [
  "ok",
  "okay",
  "okey",
  "k",
  "kk",
  "alright",
  "great",
  "cool",
  "nice",
  "fine",
  "tamam",
  "اوكي",
  "اوك",
  "تمام",
  "ماشي",
  "طيب",
  "حاضر",
];

/** Words that may surround a greeting without changing what it is. */
const HELPERS = [
  "wa",
  "rahmat",
  "rahmatu",
  "rahmatullah",
  "allah",
  "ullah",
  "barakat",
  "barakatuh",
  "barakatu",
  "wabarakatuh",
  "good",
  "day",
  "there",
  "all",
  "team",
  "guys",
  "sir",
  "madam",
  "mam",
  "everyone",
  "gateling",
  "solutions",
  "how",
  "are",
  "r",
  "you",
  "u",
  "so",
  "much",
  "very",
  "a",
  "lot",
  "many",
  "thanks",
  "ورحمه",
  "الله",
  "وبركاته",
  "بيك",
  "بيكم",
  "بكم",
  "يا",
  "جاتلينج",
  "فريق",
  "باشا",
  "ايه",
  "كيف",
  "الحال",
  "الاخبار",
  "لك",
  "ليك",
  "جزيلا",
  "جدا",
  "كتير",
  "ايدك",
  "خيرا",
  "العافيه",
  "يعطيك",
];

const toSet = (list: string[]) => new Set(list.map(squash));
const GREETING_SET = toSet(GREETING_CORE);
const THANKS_SET = toSet(THANKS_CORE);
const ACK_SET = toSet(ACK_CORE);
const HELPER_SET = toSet(HELPERS);

const STICKER_PLACEHOLDER =
  /^[[<(]?\s*(sticker|image|photo|picture|audio|video|voice message|gif|media|ملصق|صوره|فيديو|رساله صوتيه)( omitted| attached)?\s*[\])>]?$/u;

const LAUGHTER = /^(?:[هh]{3,}|(?:ha){2,}h?|(?:he){2,}h?|lol|lmao)$/u;

function fillerClass(folded: string): FillerClass | null {
  if (STICKER_PLACEHOLDER.test(folded)) return "emoji";

  const letters = words(folded);
  if (letters.length === 0) {
    return EMOJI.test(folded) ? "emoji" : null;
  }
  if (letters.length > 7) return null;

  // Laughter on its own: "ههههه", "hhhh", "hahaha", "lol".
  if (letters.length === 1 && LAUGHTER.test(letters[0])) return "emoji";

  const tokens = letters.map(squash);
  let greeting = false;
  let thanks = false;
  let ack = false;
  for (const token of tokens) {
    if (GREETING_SET.has(token)) greeting = true;
    else if (THANKS_SET.has(token)) thanks = true;
    else if (ACK_SET.has(token)) ack = true;
    else if (!HELPER_SET.has(token)) return null;
  }
  if (!greeting && !thanks && !ack) return null;
  if (greeting) return "greeting";
  if (thanks) return "thanks";
  return "ack";
}

// ---------------------------------------------------------------------------
// Repeats
// ---------------------------------------------------------------------------

function repeatKey(folded: string): string {
  return squash(folded.replace(/[^\p{L}\p{N}]+/gu, " ").trim());
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Decides what to do with one inbound customer message.
 *
 * `recent` is the thread's messages BEFORE this one (customer and agent, any
 * order); the message being screened must not be in it, or it would repeat
 * itself. Only messages from the last 12 hours count as "this conversation".
 */
export function screenMessage(
  text: string,
  recent: RecentMessage[],
  now: Date,
): ScreenResult {
  const folded = foldText(text);
  if (folded.replace(/[\s\p{Cc}\p{Cf}]/gu, "") === "") {
    return { kind: "drop", reason: "empty" };
  }

  if (hasAbuse(folded)) return { kind: "strike", reason: "abuse" };

  const composition = compose(folded);
  const gibberish = gibberishReason(text, folded, composition);
  if (gibberish) return { kind: "strike", reason: gibberish };

  if (composition.letters + composition.digits + composition.emoji === 0) {
    return { kind: "drop", reason: "no_content" };
  }

  const sessionStart = now.getTime() - SESSION_WINDOW_MS;
  const thread = recent
    .filter((message) => message.at.getTime() >= sessionStart)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const hasAgentReply = thread.some((message) => !message.fromCustomer);
  // A thread "has started" only once we replied or the customer said something
  // with content; a dropped "." or "?" before a greeting must not eat the welcome.
  const started =
    hasAgentReply ||
    thread.some((message) => {
      const c = compose(foldText(message.text));
      return c.letters + c.digits + c.emoji > 0;
    });

  const filler = fillerClass(folded);
  if (filler) {
    if (!started) return { kind: "welcome" };
    if (filler === "ack" && hasAgentReply) return { kind: "pass" };
    return {
      kind: "drop",
      reason: filler === "greeting" ? "repeated_greeting" : "filler",
    };
  }

  const key = repeatKey(folded);
  if (key) {
    const windowStart = now.getTime() - REPEAT_WINDOW_MS;
    for (let i = thread.length - 1; i >= 0; i -= 1) {
      const earlier = thread[i];
      if (!earlier.fromCustomer || earlier.at.getTime() < windowStart) continue;
      if (repeatKey(foldText(earlier.text)) !== key) continue;
      const answeredSince = thread
        .slice(i + 1)
        .some((message) => !message.fromCustomer);
      if (!answeredSince || key.length >= REPEAT_MIN_CHARS_AFTER_REPLY) {
        return { kind: "drop", reason: "repeat" };
      }
    }
  }

  return { kind: "pass" };
}
