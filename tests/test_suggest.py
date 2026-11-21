import pytest

from agent import suggest
from agent.submit import SubmitStop
from conftest import FIXTURES

CASES = {
    "kereby": ("kereby/bolig.html", "https://kereby.dk/bolig/", "article.jorato-case-card", 17),
    "capitalbolig": ("capitalbolig/list.html", "https://capitalbolig.dk/ledige-lejemaal/", "li.fusion-animated", 18),
    "heimstaden": ("heimstaden/list.html", "https://www.heimstaden.dk/ledige-lejeboliger/", "a.rental-element", 287),
    "cityapartment": ("cityapartment/list.html", "https://cityapartment.dk/apartment-rentals-copenhagen/", "article.", 7),
}


@pytest.mark.parametrize("name", CASES)
def test_card_finder_ranks_the_real_cards_first(name):
    path, url, selector_start, count = CASES[name]
    top = suggest.find_card_candidates((FIXTURES / path).read_text(encoding="utf-8"), url)[0]
    assert top["selector"].startswith(selector_start) and top["count"] == count


def test_card_finder_prefers_id_attributes_as_alternative():
    path, url, _, _ = CASES["capitalbolig"]
    top = suggest.find_card_candidates((FIXTURES / path).read_text(encoding="utf-8"), url)[0]
    assert top["alternatives"][0] == "li[data-post-card-id]"


def test_to_adapter_fields():
    rows = [
        {"field": "id", "kind": "attr_on_item", "selector": "", "attr": "data-id", "regex": ""},
        {"field": "url", "kind": "attr_of_child", "selector": "a", "attr": "href", "regex": ""},
        {"field": "rent", "kind": "text_of_item", "selector": "", "attr": "", "regex": r"(\d[\d.]*)\s*kr"},
        {"field": "m2", "kind": "text_of_child", "selector": ".size", "attr": "", "regex": "("},
        {"field": "images", "kind": "attr_of_child", "selector": "img", "attr": "src", "regex": ""},
        {"field": "zip", "kind": "attr_of_child", "selector": "", "attr": "x", "regex": ""},
        {"field": "rooms", "kind": "none", "selector": "", "attr": "", "regex": ""},
    ]
    fields, problems = suggest.to_adapter_fields(rows)
    assert fields == {"id": {"attr": "data-id"}, "url": {"selector": "a", "attr": "href"},
                      "rent": {"text": True, "regex": r"(\d[\d.]*)\s*kr"}, "m2": {"selector": ".size", "text": True},
                      "images": {"selector": "img", "attr": "src", "all": True}}
    assert any("m2" in p for p in problems) and any("zip" in p for p in problems)


def test_id_falls_back_to_url():
    fields, _ = suggest.to_adapter_fields([{"field": "url", "kind": "attr_of_child", "selector": "a", "attr": "href", "regex": ""}])
    assert fields["id"] == fields["url"]


def test_quality():
    assert suggest.quality(None) == 0
    assert suggest.quality({"count": 10, "missing": {}}) == 1
    assert suggest.quality({"count": 10, "missing": {"url": 10, "rent": 10, "address": 10, "m2": 10, "rooms": 10, "zip": 10}}) == 0


class FakeLLM:
    def __init__(self, answers):
        self.answers, self.prompts = list(answers), []

    def complete_json(self, system, prompt, schema):
        self.prompts.append(prompt)
        return self.answers.pop(0), "fake"


GOOD = {"landlord": "Kereby", "item_selector": "article.jorato-case-card", "available_status": "available", "notes": "",
        "fields": [{"field": "id", "kind": "attr_on_item", "selector": "", "attr": "data-card-id", "regex": ""},
                   {"field": "url", "kind": "attr_of_child", "selector": "a.jorato-case-card__link", "attr": "href", "regex": ""},
                   {"field": "status", "kind": "attr_on_item", "selector": "", "attr": "data-state", "regex": ""}]}


def test_propose_discover_retries_with_feedback():
    path, url, _, _ = CASES["kereby"]
    bad = {**GOOD, "item_selector": "div.nope"}
    llm = FakeLLM([bad, GOOD])
    tests = iter([{"count": 0, "missing": {}, "errors": ["adapteren fandt ingen annoncer"], "listings": []},
                  {"count": 17, "open": 5, "missing": {}, "listings": []}])
    best = suggest.propose_discover(url, (FIXTURES / path).read_text(encoding="utf-8"), llm, lambda src: next(tests))
    assert best["source"]["discover"]["item_selector"] == "article.jorato-case-card"
    assert best["source"]["discover"]["open_when"] == {"status": "available"}
    assert best["source"]["name"] == "kereby" and best["quality"] == 1
    assert "previous adapter was tested" in llm.prompts[1] and "div.nope" in llm.prompts[1]


def test_propose_discover_stops_without_cards():
    with pytest.raises(SubmitStop, match="ingen gentagne annoncekort"):
        suggest.propose_discover("https://x.dk/", "<html><body><p>Ingen boliger</p></body></html>", FakeLLM([]), lambda s: None)


def test_propose_detail_checks_regexes_on_the_page():
    page = (FIXTURES / "heimstaden" / "listing.html").read_text(encoding="utf-8")
    answer = {"rent": r"Husleje \(pr\. md\.\) ([\d.,]+) kr", "utilities": [r"A/C [^()]+? \(pr\. md\.\) ([\d.,]+) kr", "(("],
              "available_from": r"Ledig fra (\d{2}-\d{2}-\d{4})", "deposit": r"Findes ikke (\d+)",
              "description_start": "Irisvej ligger i Regstrup.", "description_end": "Boligdata"}
    cfg, values, problems = suggest.propose_detail(page, FakeLLM([answer]))
    assert values["rent"] == 13350 and values["utilities"] == 650 and values["available_from"] == "2026-11-30"
    assert values["description"].startswith("De 22 boliger")
    assert "deposit" not in values  # regex found nothing; it is only kept for fields we check
    assert cfg["fields"]["utilities"]["sum_regex"] == [answer["utilities"][0]]  # the invalid "((" was dropped


def test_propose_submit_captcha_is_push_only():
    page = '<html><body><form method="post"><input name="a"><input name="b"></form><div class="g-recaptcha"></div></body></html>'
    sub, info = suggest.propose_submit({"source": "x", "id": "1", "url": "https://x.dk/1"}, page, {}, "Hej", FakeLLM([]))
    assert sub["mode"] == "manual" and "captcha" in sub["reason"] and info["kind"] == "captcha"
