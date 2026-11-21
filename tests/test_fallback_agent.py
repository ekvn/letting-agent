from types import SimpleNamespace

import pytest

from agent.submit import SubmitStop, fallback_agent
from test_submit import FORM_LISTING, FORM_PAGE, MESSAGE, PROFILE


class FakeLLM:
    def __init__(self, answer):
        self.answer, self.calls = answer, []

    def complete_json(self, system, prompt, schema):
        self.calls.append((system, prompt, schema))
        return self.answer, "fake-model"


def get(page=FORM_PAGE):
    return lambda url, **kw: SimpleNamespace(text=page)


ANSWER = {
    "form_index": 0, "purpose": "Ansøgning om lejlighed", "confidence": 80, "notes": "",
    "fields": [
        {"name": "navn", "source": "applicant.name"}, {"name": "mail", "source": "applicant.email"},
        {"name": "besked", "source": "message"}, {"name": "samtykke", "source": "@own_value"},
        {"name": "kilde", "source": "@skip"}, {"name": "hacker", "source": "applicant.phone"},
        {"name": "listing", "source": "message"},
    ],
}


def test_proposal_maps_fields_without_llm_values():
    llm = FakeLLM(ANSWER)
    p = fallback_agent.propose(FORM_LISTING, PROFILE, MESSAGE, llm, get())
    assert p.submit == {"mode": "http", "flow": "form_post", "form_selector": "form#apply",
                        "fields": {"navn": "{applicant.name}", "mail": "{applicant.email}",
                                   "besked": "{message}", "samtykke": "ja"}}
    assert any("hacker" in x for x in p.problems)          # unknown field dropped
    assert p.prepared.form["listing"] == "L-7"              # hidden field kept, not overwritten
    assert p.prepared.form["navn"] == "Test Testesen"       # value from the profile
    # only the form candidates (POST, >= 2 visible fields) are described; hidden values are not sent to the LLM
    system, prompt, schema = llm.calls[0]
    assert "form#apply" in prompt and "form#search" not in prompt and '"L-7"' not in prompt
    assert schema["properties"]["fields"]["items"]["properties"]["source"]["enum"][-2:] == ["@skip", "@own_value"]


def test_unmapped_required_field_is_reported():
    answer = {**ANSWER, "fields": [f for f in ANSWER["fields"] if f["name"] != "samtykke"]}
    p = fallback_agent.propose(FORM_LISTING, PROFILE, MESSAGE, FakeLLM(answer), get())
    assert p.prepared is None and any("samtykke" in x for x in p.problems)


def test_stops_without_form_on_captcha_and_when_llm_finds_none():
    with pytest.raises(SubmitStop, match="ingen formular"):
        fallback_agent.propose(FORM_LISTING, PROFILE, MESSAGE, FakeLLM(ANSWER), get("<html><body>x</body></html>"))
    with pytest.raises(SubmitStop, match="captcha"):
        fallback_agent.propose(FORM_LISTING, PROFILE, MESSAGE, FakeLLM(ANSWER),
                               get(FORM_PAGE + '<div class="g-recaptcha"></div>'))
    with pytest.raises(SubmitStop, match="ingen ansøgningsformular"):
        fallback_agent.propose(FORM_LISTING, PROFILE, MESSAGE, FakeLLM({**ANSWER, "form_index": -1}), get())


def test_pipeline_llm_mode_is_always_dry_run():
    from datetime import datetime, timezone

    from agent import run
    from agent.scoring import Score
    from test_run import FakeStore

    class Provider(FakeLLM):
        name = "fake"

        def score(self, listing, wishes):
            return Score(90, "fin", [], "m")

    listing = {**FORM_LISTING, "source": "nyudlejer", "landlord": "Ny udlejer", "title": "3 vær.", "zip": "2100",
               "city": "København Ø", "m2": 80, "rooms": 3, "rent": 14000, "open": True, "detected_at": "2026-11-20T10:00:00Z"}
    source_cfg = {"name": "nyudlejer", "submit": {"mode": "llm"}}
    store, pushes = FakeStore(), []
    outcome = run.process(
        listing, {"search": {}, "applicant": PROFILE["applicant"], "limits": {"dry_run": False, "live_sources": ["nyudlejer"]}},
        "Hej {udlejer}", False, source_cfg, provider_factory=lambda: Provider(ANSWER), get=lambda url: "<html></html>",
        submit_get=get(), submit_post=lambda *a, **k: pytest.fail("must never send"), store=store, live=True,
        push=lambda t, m, **kw: pushes.append(m), now=lambda: datetime(2026, 11, 20, 10, 1, tzinfo=timezone.utc))
    assert outcome.result == "dry_run" and store.claims == []
    assert "LLM-forslag (80/100, sendes ikke)" in pushes[0] and "form_selector: form#apply" in pushes[0]
    assert "Test Testesen" not in pushes[0] and "Hej Ny udlejer" not in pushes[0]
    assert store.events[0][1]["data"]["proposal"]["submit"]["flow"] == "form_post"
