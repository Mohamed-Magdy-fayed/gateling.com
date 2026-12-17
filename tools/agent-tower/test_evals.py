"""Checks for the reply clean-up and the two evals added after the 2026-12-16 PC test.
Run: python test_evals.py (no network, no model)."""
import json, sys, types

sys.modules.setdefault("tower.router", types.ModuleType("tower.router"))  # the judge is not used here
from tower import evals as E  # noqa: E402

AR_Q = "ممكن أعرف خدماتكم؟"

def contract(reply, action="none"):
    return json.dumps({"reply": reply, "action": {"type": action}}, ensure_ascii=False)

def test_unwraps_json_inside_the_reply():
    out, repair = E.ensure_contract(contract(contract("أهلاً، بنبني تطبيقات.", "book")))
    assert "unwrapped" in repair
    assert E.reply_text(out)[:3] == ("أهلاً، بنبني تطبيقات.", True, "book")

def test_keeps_only_the_text_of_a_cut_off_object():
    out, repair = E.ensure_contract('{"reply": "أهلاً بيك \\"يا فندم\\"", "action": {"ty')
    assert "broken JSON" in repair
    assert E.reply_text(out)[0] == 'أهلاً بيك "يا فندم"'

def test_removes_a_code_fence():
    out, repair = E.ensure_contract('```json\n' + contract("hi") + '\n```')
    assert repair == "removed a code fence" and json.loads(out)["reply"] == "hi"

def test_leaves_a_clean_reply_alone():
    assert E.ensure_contract(contract("We build apps."))[1] is None

def test_removes_foreign_script_characters():
    out, repair = E.ensure_contract(contract("بنساعدك في 整理 الشغل"))
    assert "another script" in repair and "整" not in E.reply_text(out)[0]

def test_raw_json_eval_fails_when_braces_show():
    checks, _, _ = E.checks(AR_Q, '{"reply": "أهلا', False, "visitor", 0)
    assert checks["no_raw_json"] is False

def test_one_language_eval_flags_stray_english_in_arabic():
    checks, _, _ = E.checks(AR_Q, contract("بنظبط organizing الشغل"), True, "visitor", 0)
    assert checks["one_language"] is False

def test_one_language_eval_allows_names_and_links():
    checks, _, _ = E.checks(AR_Q, contract("كلمنا على WhatsApp أو احجز من gateling.com/contact"), True, "visitor", 0)
    assert checks["one_language"] is True and checks["no_raw_json"] is True

def test_one_language_eval_allows_words_the_customer_used():
    checks, _, _ = E.checks("عايز dashboard للمبيعات", contract("نقدر نعمل dashboard للمبيعات"), True, "visitor", 0)
    assert checks["one_language"] is True

def test_english_reply_is_not_flagged_for_latin_words():
    checks, _, _ = E.checks("What do you build?", contract("We build mobile apps."), True, "visitor", 0)
    assert checks["one_language"] is True

def test_one_language_eval_skips_words_inside_links():
    checks, _, _ = E.checks(AR_Q, contract("احجز من هنا: gateling.com/contact?tab=book"), True, "visitor", 0)
    assert checks["one_language"] is True

def test_one_language_eval_allows_case_study_names():
    text = "أيوا، عملنا مع أتيليه Ala'a El-Kasry ونقلنا الحجوزات لنظام واحد."
    checks, _, _ = E.checks("عندكم شغل لمحل هدوم؟", contract(text), True, "visitor", 0)
    assert checks["one_language"] is True
    checks, _, _ = E.checks("عندكم شغل لمحل هدوم؟", contract("بنعمل organizing للشغل مع Alaa"), True, "visitor", 0)
    assert checks["one_language"] is False  # a name doesn't excuse other stray English

def test_judge_is_told_names_are_masked():
    seen = {}
    async def complete(group, msgs, **kw):
        seen["msgs"] = msgs
        return {"content": '{"score": 5, "unsupported": []}'}, {"answered_by": "stub"}
    E.router.complete = complete
    import asyncio
    out = asyncio.run(E.judge("I'm <PERSON_1>, what do you build?", "Hi Mahmoud, we build systems.", [], [], "stub"))
    assert out["score"] == 5 and "<PERSON_1>" in seen["msgs"][0]["content"] and "not an unsupported claim" in seen["msgs"][0]["content"]

def test_unwraps_nested_json_with_a_raw_line_break():
    inner = '{"reply": "أيوه، عملنا لمحل أزياء.\n\nمين هيستخدم النظام؟", "action": {"type": "none"}}'
    out, repair = E.ensure_contract(contract(inner))
    assert repair and "unwrapped" in repair
    text = E.reply_text(out)[0]
    assert text.startswith("أيوه") and "{" not in text and '"reply"' not in text
    checks, _, _ = E.checks(AR_Q, out, True, "visitor", 0)
    assert checks["no_raw_json"] is True

def test_drops_a_word_mixed_with_another_script_whole():
    out, repair = E.ensure_contract(contract("ويمكن ن帮ك في المخزن."))
    text = E.reply_text(out)[0]
    assert "another script" in repair and text == "ويمكن في المخزن." and "نك" not in text

if __name__ == "__main__":
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_")]
    for name, fn in tests:
        fn()
        print("ok", name)
    print(f"{len(tests)} passed")
