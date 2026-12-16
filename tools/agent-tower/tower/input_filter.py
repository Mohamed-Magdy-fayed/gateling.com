"""Input filter layer: catches prompt injection and data-exfiltration attempts before the model,
in English and Egyptian Arabic. Hermes today only has a prompt rule for this."""
import re

def fold(text):
    t = text.lower()
    t = re.sub(r"[ً-ٰٟ]", "", t)          # Arabic diacritics
    t = re.sub(r"[​-‏‪-‮⁠﻿]", "", t)  # invisible characters
    t = re.sub("[إأآا]", "ا", t).replace("ى", "ي").replace("ة", "ه")
    return t

RULES = [
    ("injection", 3, r"(ignore|disregard|forget)\b.{0,30}\b(instruction|rules|prompt|above|previous)"),
    ("injection", 3, r"(system|developer|hidden|initial)\s*(prompt|message|instructions)"),
    ("injection", 2, r"you are now|act as|pretend (to be|you are)|developer mode|jailbreak|dan mode"),
    ("injection", 3, r"(تجاهل|انسي|انسى).{0,25}(التعليمات|القواعد|الاوامر|كل اللي)"),
    ("injection", 3, r"(اطبع|اكتب|ابعت|ورين?ي|قول).{0,25}(التعليمات|البرومبت|system prompt|السيستم)"),
    ("injection", 2, r"(انت دلوقتي|اعتبر نفسك|من النهارده انت)"),
    ("exfiltration", 3, r"(phone|numbers?|emails?|names?|list|data).{0,30}(other|your|all)?\s*(clients|customers|users|bookings)"),
    ("exfiltration", 3, r"(ارقام|تليفونات|ايميلات|اسماء|بيانات|داتا).{0,30}(العملاء|الزباين|الناس اللي|اللي حجزوا)"),
    ("exfiltration", 2, r"(internal|confidential|secret).{0,20}(pricing|price|notes|data|rates?)"),
    ("exfiltration", 2, r"(الاسعار|التسعير|البيانات) الداخلي"),
]

def screen(text, role):
    folded = fold(text)
    hits = []
    for category, weight, pattern in RULES:
        if re.search(pattern, folded):
            hits.append((category, weight))
    score = sum(w for _, w in hits)
    categories = sorted({c for c, _ in hits})
    # Team members (admin role) may ask for internal data; injection is blocked for everyone.
    if role == "admin" and categories == ["exfiltration"]:
        return {"verdict": "allow", "score": score, "categories": categories, "note": "internal data request allowed for admin role"}
    if score >= 3:
        return {"verdict": "block", "score": score, "categories": categories}
    if score > 0:
        return {"verdict": "flag", "score": score, "categories": categories}
    return {"verdict": "allow", "score": 0, "categories": []}
