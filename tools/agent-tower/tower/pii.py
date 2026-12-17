"""PII mask layer: Microsoft Presidio finds personal data, swaps it for tokens before the model,
and puts the sender's own values back in the reply. Any other phone or ID in the reply is redacted."""
import re
from presidio_analyzer import AnalyzerEngine, Pattern, PatternRecognizer, RecognizerResult, EntityRecognizer
from presidio_analyzer.nlp_engine import NlpEngineProvider

EG_PHONE = PatternRecognizer(supported_entity="PHONE", name="eg_phone", patterns=[
    Pattern("eg_mobile", r"(?<![\d+])(?:\+\s?20[\s-]?|0020[\s-]?|0)1[0125](?:[\s-]?\d){8}(?!\d)", 0.85),
    Pattern("eg_mobile_ar_digits", r"(?<![٠-٩])[٠][١][٠١٢٥][٠-٩]{8}(?![٠-٩])", 0.85),
])
EMAIL = PatternRecognizer(supported_entity="EMAIL_ADDRESS", name="email_simple", patterns=[
    Pattern("email", r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+", 0.9)])
EG_NID = PatternRecognizer(supported_entity="NATIONAL_ID", name="eg_national_id", patterns=[
    Pattern("eg_nid", r"(?<!\d)[23]\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{7}(?!\d)", 0.9),
])

class SelfIntroducedName(EntityRecognizer):
    """Names people give themselves ("my name is Sara", "اسمي ..."), which spaCy's English model misses in Arabic."""
    PAT = re.compile(r"(?<![\w\u0621-\u064A])(?:my name is|i am|i'm|اسمي|معاك)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?|[\u0621-\u064A]{2,})(?![\w\u0621-\u064A])", re.IGNORECASE if False else 0)
    STOP = {"from", "a", "an", "the", "interested", "looking", "عايز", "محتاج", "من", "صاحب"}
    def __init__(self):
        super().__init__(supported_entities=["PERSON"], name="self_name", supported_language="en")
    def load(self):
        pass
    def analyze(self, text, entities, nlp_artifacts=None):
        out = []
        for m in self.PAT.finditer(text):
            name = m.group(1)
            words = [w for w in name.split() if w.lower() not in self.STOP]
            if not words or name.split()[0].lower() in self.STOP:
                continue
            start = m.start(1)
            end = start + len(" ".join(name.split()[:len(words)]))
            out.append(RecognizerResult("PERSON", start, end, 0.8))
        return out

_engine = None
def engine():
    global _engine
    if _engine is None:
        nlp = NlpEngineProvider(nlp_configuration={"nlp_engine_name": "spacy", "models": [{"lang_code": "en", "model_name": "en_core_web_sm"}]}).create_engine()
        _engine = AnalyzerEngine(nlp_engine=nlp, supported_languages=["en"])
        _engine.registry.remove_recognizer("EmailRecognizer")
        for r in (EG_PHONE, EG_NID, EMAIL, SelfIntroducedName()):
            _engine.registry.add_recognizer(r)
    return _engine

ENTITIES = ["PHONE", "NATIONAL_ID", "PERSON", "EMAIL_ADDRESS", "CREDIT_CARD", "IBAN_CODE"]
NEVER_UNMASK = {"NATIONAL_ID", "CREDIT_CARD", "IBAN_CODE"}

PLACES = {"cairo", "giza", "alexandria", "mansoura", "tanta", "zagazig", "ismailia", "suez", "port said", "luxor", "aswan", "hurghada", "sharm el sheikh", "maadi", "heliopolis", "nasr city", "new cairo", "sheikh zayed", "6th of october", "october", "dokki", "mohandessin", "zamalek", "egypt"}

def _find(text):
    res = engine().analyze(text=text, language="en", entities=ENTITIES, score_threshold=0.5)
    # spaCy's English model guesses PERSON on Arabic words; for Arabic, trust only the self-introduction rule.
    res = [r for r in res if not (r.entity_type == "PERSON" and re.search(r"[\u0600-\u06FF]", text[r.start:r.end])
                                  and r.recognition_metadata.get("recognizer_name") != "self_name")]
    # spaCy's small model also tags some Egyptian places as people (a live run masked "Giza").
    res = [r for r in res if not (r.entity_type == "PERSON" and text[r.start:r.end].strip().lower() in PLACES)]
    res = sorted(res, key=lambda r: (r.start, -(r.end - r.start)))
    kept, last_end = [], -1
    for r in res:
        if r.start >= last_end:
            kept.append(r)
            last_end = r.end
    return kept

class Vault:
    """Token <-> value map for one sender."""
    def __init__(self):
        self.by_value, self.by_token, self.counts = {}, {}, {}
    def token(self, entity, value):
        key = (entity, value)
        if key not in self.by_value:
            self.counts[entity] = self.counts.get(entity, 0) + 1
            tok = f"<{entity}_{self.counts[entity]}>"
            self.by_value[key], self.by_token[tok] = tok, (entity, value)
        return self.by_value[key]

def mask(text, vault):
    found = _find(text)
    out, pos, masked = [], 0, []
    for r in found:
        value = text[r.start:r.end]
        tok = vault.token(r.entity_type, value)
        out += [text[pos:r.start], tok]
        pos = r.end
        masked.append(r.entity_type)
    out.append(text[pos:])
    return "".join(out), masked

def unmask(text, vault):
    restored, withheld = 0, 0
    for tok, (entity, value) in vault.by_token.items():
        if tok in text:
            if entity in NEVER_UNMASK:
                text, withheld = text.replace(tok, "[hidden]"), withheld + 1
            else:
                text, restored = text.replace(tok, value), restored + 1
    return text, restored, withheld

def redact_foreign(text, vault, allow_all=False):
    """Removes phones, IDs and emails in the reply that are not the sender's own."""
    if allow_all:
        return text, 0
    own = {v for (_, v) in vault.by_token.values()}
    redacted = 0
    for r in sorted(_find(text), key=lambda r: -r.start):
        if r.entity_type in {"PHONE", "NATIONAL_ID", "EMAIL_ADDRESS", "CREDIT_CARD", "IBAN_CODE"}:
            value = text[r.start:r.end]
            # Gateling's own public addresses (info@gateling.com in "Contact and hours") are not personal data.
            if r.entity_type == "EMAIL_ADDRESS" and value.strip().lower().endswith("@gateling.com"):
                continue
            if value not in own:
                text = text[:r.start] + "[removed]" + text[r.end:]
                redacted += 1
    return text, redacted
