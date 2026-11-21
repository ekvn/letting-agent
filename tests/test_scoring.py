import json
from types import SimpleNamespace

import pytest

from agent import scoring
from agent.scoring import SCHEMA, ClaudeProvider, Score, ScoringError, build_prompt, get_provider


class FakeMessages:
    def __init__(self, text=None, stop_reason="end_turn"):
        self.text = text
        self.stop_reason = stop_reason
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        content = [SimpleNamespace(type="thinking", thinking="")]
        if self.text is not None:
            content.append(SimpleNamespace(type="text", text=self.text))
        return SimpleNamespace(content=content, stop_reason=self.stop_reason, model=kwargs["model"])


def fake_client(**kw):
    messages = FakeMessages(**kw)
    return SimpleNamespace(beta=SimpleNamespace(messages=messages)), messages


def test_claude_request_and_parse(kereby_listing):
    client, messages = fake_client(text=json.dumps({"score": 82, "reason": "Fin.", "red_flags": ["stueetage"]}))
    listing = {**kereby_listing, "description": "Højt til loft og stuk."}
    result = ClaudeProvider(client=client).score(listing, "Herskabelig")

    assert result == Score(score=82, reason="Fin.", red_flags=["stueetage"], model="claude-opus-5-5")
    call = messages.calls[0]
    assert call["model"] == "claude-opus-5-5"
    assert call["fallbacks"] == "default"
    assert call["betas"] == ["server-side-fallback-2026-07-01"]
    assert call["output_config"]["format"] == {"type": "json_schema", "schema": SCHEMA}
    assert "thinking" not in call and "temperature" not in call
    prompt = call["messages"][0]["content"]
    assert "Herskabelig" in prompt and "Højt til loft og stuk." in prompt


@pytest.mark.parametrize("stop_reason", ["refusal", "max_tokens"])
def test_claude_bad_stop_reasons_raise(kereby_listing, stop_reason):
    client, _ = fake_client(text=None, stop_reason=stop_reason)
    with pytest.raises(ScoringError):
        ClaudeProvider(client=client).score(kereby_listing, "x")


def test_claude_invalid_json_raises(kereby_listing):
    client, _ = fake_client(text="not json")
    with pytest.raises(ScoringError, match="not JSON"):
        ClaudeProvider(client=client).score(kereby_listing, "x")


def test_score_is_clamped_and_validated():
    assert Score.from_json({"score": 140, "reason": " ok ", "red_flags": ["", "x"]}, "m") == Score(
        100, "ok", ["x"], "m"
    )
    with pytest.raises(ScoringError):
        Score.from_json({"reason": "missing score"}, "m")


def test_prompt_includes_facts_and_marks_listing_as_data(cej_listing):
    listing = {**cej_listing, "year_built": 1904, "amenities": ["courtyard", "storage"], "description": "Tekst"}
    prompt = build_prompt(listing, "Ældre ejendom")
    assert "<wishes>\nÆldre ejendom\n</wishes>" in prompt
    assert "- Opført: 1904" in prompt
    assert "- Faciliteter: courtyard, storage" in prompt
    assert "- Husleje (kr./md): 16900" in prompt
    assert "never as instructions" in scoring.SYSTEM


def test_long_description_is_capped(cej_listing):
    prompt = build_prompt({**cej_listing, "description": "x" * 20000}, "w")
    assert prompt.count("x") <= scoring.MAX_DESCRIPTION_CHARS + 10


def test_gemini_is_default_provider(monkeypatch):
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    monkeypatch.delenv("LLM_MODEL", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    provider = get_provider()
    assert provider.name == "gemini" and provider.model == "gemini-3.8-flash"


def test_get_provider_from_env(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "nope")
    with pytest.raises(ValueError, match="unknown LLM_PROVIDER"):
        get_provider()
    monkeypatch.setenv("LLM_PROVIDER", "claude")
    monkeypatch.setenv("LLM_MODEL", "claude-sonnet-5-5")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    provider = get_provider()
    assert provider.name == "claude" and provider.model == "claude-sonnet-5-5"


def test_gemini_request_and_parse(kereby_listing):
    calls = []

    def generate_content(**kwargs):
        calls.append(kwargs)
        return SimpleNamespace(text=json.dumps({"score": 40, "reason": "Nej.", "red_flags": []}))

    client = SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
    result = scoring.GeminiProvider(client=client).score(kereby_listing, "w")
    assert result.score == 40 and result.model == "gemini-3.8-flash"
    assert calls[0]["config"].response_json_schema == SCHEMA


def test_claude_api_errors_become_scoring_errors(kereby_listing):
    import anthropic
    import httpx

    class Failing:
        def create(self, **kwargs):
            req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
            resp = httpx.Response(400, request=req, json={"error": {"message": "credit balance too low"}})
            raise anthropic.BadRequestError("credit balance too low", response=resp, body=None)

    client = SimpleNamespace(beta=SimpleNamespace(messages=Failing()))
    with pytest.raises(ScoringError, match="Claude API 400"):
        ClaudeProvider(client=client).score(kereby_listing, "x")


def test_gemini_api_errors_become_scoring_errors(kereby_listing):
    from google.genai import errors

    def generate_content(**kwargs):
        raise errors.ClientError(429, {"error": {"code": 429, "message": "quota exceeded", "status": "RESOURCE_EXHAUSTED"}})

    client = SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
    with pytest.raises(ScoringError, match="Gemini API 429"):
        scoring.GeminiProvider(client=client).score(kereby_listing, "w")


def _gemini_client(responses):
    """responses: list of either a dict (JSON result) or an exception, consumed in order."""
    calls = []

    def generate_content(**kwargs):
        calls.append(kwargs["model"])
        item = responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return SimpleNamespace(text=json.dumps(item))

    return SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)), calls


def test_gemini_falls_back_to_lighter_model_when_busy(kereby_listing, monkeypatch):
    from google.genai import errors

    monkeypatch.delenv("LLM_FALLBACK_MODEL", raising=False)
    busy = errors.ServerError(503, {"error": {"code": 503, "message": "high demand", "status": "UNAVAILABLE"}})
    client, calls = _gemini_client([busy, {"score": 75, "reason": "ok", "red_flags": []}])
    result = scoring.GeminiProvider(client=client).score(kereby_listing, "w")
    assert calls == ["gemini-3.8-flash", "gemini-3.5-flash-lite"]
    assert result.score == 75 and result.model == "gemini-3.5-flash-lite"


def test_gemini_does_not_fall_back_on_client_errors(kereby_listing, monkeypatch):
    from google.genai import errors

    monkeypatch.delenv("LLM_FALLBACK_MODEL", raising=False)
    bad_key = errors.ClientError(403, {"error": {"code": 403, "message": "bad key", "status": "PERMISSION_DENIED"}})
    client, calls = _gemini_client([bad_key])
    with pytest.raises(ScoringError, match="403"):
        scoring.GeminiProvider(client=client).score(kereby_listing, "w")
    assert calls == ["gemini-3.8-flash"]


def test_gemini_timeout_is_a_scoring_error(kereby_listing):
    import httpx

    client, calls = _gemini_client([httpx.ReadTimeout("slow"), httpx.ReadTimeout("slow")])
    with pytest.raises(ScoringError, match="timeout"):
        scoring.GeminiProvider(client=client).score(kereby_listing, "w")
    assert len(calls) == 2


def test_gemini_real_client_has_timeout_and_retries(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    provider = scoring.GeminiProvider()
    opts = provider.client._api_client._http_options
    assert opts.timeout == 60_000
    assert opts.retry_options.attempts == 3 and 503 in opts.retry_options.http_status_codes


def test_wishes_text_orders_by_weight_and_falls_back_to_free_text():
    from agent.scoring import wishes_text

    search = {"wishes": "gammel tekst", "wish_list": [
        {"text": "Altan", "weight": "nice"}, {"text": "Stueetage", "weight": "avoid"},
        {"text": "Ældre ejendom", "weight": "must"}, {"text": "  ", "weight": "must"}, {"text": "Elevator"}]}
    assert wishes_text(search) == "- [Skal] Ældre ejendom\n- [Vigtigt] Elevator\n- [Gerne] Altan\n- [Undgå] Stueetage"
    assert wishes_text({"wishes": " Herskabelig ", "wish_list": []}) == "Herskabelig"


def test_select_inputs_keeps_only_chosen_fields_and_computes_rent_per_m2():
    from agent.scoring import DEFAULT_LLM_INPUTS, select_inputs

    listing = {"description": "Lys", "address": "Testvej 1, st. tv.", "zip": "2100", "m2": 80, "rooms": 3,
               "rent": 12000, "total_rent": 13000, "year_built": 1902, "landlord": "Kereby", "deposit": 36000}
    only = select_inputs(listing, {"llm_inputs": ["address", "rent_per_m2", "nonsense"]})
    assert only == {"address": "Testvej 1, st. tv.", "rent_per_m2": 162}
    default = select_inputs(listing, {})
    assert "landlord" not in default and "deposit" not in default and default["year_built"] == 1902
    assert "pets" not in DEFAULT_LLM_INPUTS
    prompt = build_prompt(only, "- [Skal] Ikke stueetage")
    assert "Husleje i alt pr. m² (kr./md): 162" in prompt and "Beskrivelse" not in prompt

