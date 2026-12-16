// Which way a chat message reads. A reply in Arabic often carries English words
// (Gateling, WhatsApp, a price in EGP). Shown left-to-right on the English site,
// those words land in the wrong place, so each message gets its own direction:
// right-to-left when it has at least as many Arabic letters as Latin ones.
const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/g;
const LATIN = /[A-Za-zÀ-ɏ]/g;

export function textDirection(text: string): "rtl" | "ltr" {
  const arabic = text.match(ARABIC)?.length ?? 0;
  if (arabic === 0) return "ltr";
  const latin = text.match(LATIN)?.length ?? 0;
  return arabic >= latin ? "rtl" : "ltr";
}
