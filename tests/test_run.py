import json
from datetime import datetime, timezone
from types import SimpleNamespace

from agent import run
from agent.config import load_source
from agent.scoring import Score, ScoringError
from conftest import FIXTURES

APPLICANT = {"name": "Test Testesen", "email": "test@example.invalid", "phone": "00000000",
             "birth_date": "1990-01-31", "household": "family", "occupation": "employed",
             "move_in_from": "listing"}
PROFILE = {
    "search": {"zip_codes": ["2200"], "min_m2": 70, "min_rooms": 3, "max_rent": 26000,
               "wishes": "Herskabelig", "min_score": 70},
    "notify": {"on_filtered": False, "on_low_score": True},
    "limits": {"dry_run": True, "max_submissions_per_day": 5},
    "applicant": APPLICANT,
    "booking": {"time": "17:00", "day": "earliest",
                "confirmations": {"rki_not_present": True, "tenancy_takeover_by_date": "move_in_from"}},
}
TEMPLATE = "Hej {udlejer}, jeg vil gerne se {adresse}."


class FakeProvider:
    name = "fake"

    def __init__(self, score=None, error=None):
        self.result, self.error, self.seen = score, error, []

    def score(self, listing, wishes):
        self.seen.append((listing, wishes))
        if self.error:
            raise self.error
        return self.result


class FakeStore:
    def __init__(self, claim=(True, ""), taken=(), claims=None):
        self.events, self.claims, self.finished, self._claim = [], [], [], claim
        self._taken, self._claim_seq = set(taken), list(claims or [])

    def viewings(self):
        return set(self._taken)

    def event(self, listing, kind, **kw):
        self.events.append((kind, kw))

    def claim(self, listing, max_per_day, viewing_at=None):
        self.claims.append((listing["id"], max_per_day) if viewing_at is None else (listing["id"], max_per_day, viewing_at))
        return self._claim_seq.pop(0) if self._claim_seq else self._claim

    def finish(self, listing, ok, detail):
        self.finished.append((ok, detail))


def submit_get(url, **kwargs):
    if "screening-questions" in url:
        data = json.loads((FIXTURES / "kereby" / "screening_questions.json").read_text(encoding="utf-8"))
        return SimpleNamespace(json=lambda: data, text=json.dumps(data))
    return SimpleNamespace(text=(FIXTURES / "kereby" / "case.html").read_text(encoding="utf-8"))


def run_process(listing, provider, profile=PROFILE, template=TEMPLATE, example=False, store=None, live=False, post=None, **extra):
    pushes = []
    outcome = run.process(
        listing, profile, template, example, load_source(listing["source"]),
        provider_factory=lambda: provider,
        get=lambda url: (FIXTURES / "kereby" / "case.html").read_text(encoding="utf-8"),
        submit_get=submit_get,
        submit_post=post,
        store=store,
        live=live,
        push=lambda title, message, **kw: pushes.append({"title": title, "message": message, **kw}),
        now=lambda: datetime(2026, 11, 20, 10, 1, tzinfo=timezone.utc),
        **extra,
    )
    return outcome, pushes


def test_match_dry_run_pushes_prepared_request(kereby_listing):
    provider = FakeProvider(Score(85, "Klassisk ejendom.", ["stueetage"], "m"))
    store = FakeStore()
    outcome, pushes = run_process(kereby_listing, provider, store=store)

    assert outcome.result == "dry_run" and outcome.score == 85 and outcome.model == "m"
    assert [k for k, _ in store.events] == ["dry_run"] and store.claims == []
    # detail page was merged in before scoring
    scored_listing, wishes = provider.seen[0]
    assert wishes == "Herskabelig"
    assert scored_listing["description"].startswith("Lejligheden på Heimdalsgade")
    [p] = pushes
    assert p["title"] == "Match 85: 5 vær. på Nørrebro"
    assert p["click"] == kereby_listing["url"]
    assert "25.333 + 1.030 aconto = 26.363 kr./md · 95 m² · 5 vær." in p["message"]
    assert "Heimdalsgade 10B, st., 2200 København N" in p["message"]
    assert "⚠ stueetage" in p["message"]
    assert "Hej Kereby" not in p["message"]  # the application text is never in a push
    assert "Besked: din tekst (" in p["message"]
    assert "Fremvisning: mandag den 23. november 2026, kl. 17:00" in p["message"] or "kl. 17:00" in p["message"]
    assert "Dry-run: intet er sendt." in p["message"]
    assert "Testesen" not in p["message"] and "00000000" not in p["message"]
    assert set(outcome.timings) == {"detected", "started", "filtered", "scored", "prepared", "notified"}


def test_filtered_listing_never_calls_llm(cej_listing):
    provider = FakeProvider(Score(99, "x", [], "m"))
    outcome, pushes = run_process(cej_listing, provider)
    assert outcome.result == "filtered"
    assert outcome.reasons == ["værelser 2 er under 3"]
    assert provider.seen == [] and pushes == []


def test_filtered_push_when_enabled(cej_listing):
    profile = {**PROFILE, "notify": {"on_filtered": True}}
    _, pushes = run_process(cej_listing, FakeProvider(), profile=profile)
    assert pushes[0]["title"].startswith("Sprunget over:") and pushes[0]["priority"] == 1


def test_low_score(kereby_listing):
    outcome, pushes = run_process(kereby_listing, FakeProvider(Score(30, "Nybyggeri.", [], "m")))
    assert outcome.result == "low_score"
    assert pushes[0]["title"] == "Lav score 30: 5 vær. på Nørrebro"
    assert "Kladde" not in pushes[0]["message"]


def test_low_score_push_only_from_notify_min_score(kereby_listing):
    profile = {**PROFILE, "search": {**PROFILE["search"], "notify_min_score": 50}}
    _, quiet = run_process(kereby_listing, FakeProvider(Score(30, "Nybyggeri.", [], "m")), profile=profile)
    assert quiet == []
    _, maybe = run_process(kereby_listing, FakeProvider(Score(55, "Delvist.", [], "m")), profile=profile)
    assert maybe[0]["title"].startswith("Lav score 55")


def test_llm_sees_only_chosen_inputs_and_weighted_wishes(kereby_listing):
    provider = FakeProvider(Score(30, "x", [], "m"))
    profile = {**PROFILE, "search": {**PROFILE["search"], "llm_inputs": ["address", "size"],
                                     "wish_list": [{"text": "Stueetage", "weight": "avoid"}]}}
    run_process(kereby_listing, provider, profile=profile)
    seen, wishes = provider.seen[0]
    assert set(seen) <= {"address", "m2", "rooms"} and "description" not in seen
    assert wishes == "- [Undgå] Stueetage"


def test_message_rule_picks_template_and_is_logged(kereby_listing):
    store = FakeStore()
    profile = {**PROFILE, "message_rules": [{"template": "kort", "sources": ["kereby"]}]}
    templates = {"templates": [{"name": "standard", "text": TEMPLATE}, {"name": "kort", "text": "Kort til {udlejer}."}]}
    outcome, pushes = run_process(kereby_listing, FakeProvider(Score(90, "ok", [], "m")), profile=profile,
                                  template=templates, store=store)
    assert "Tekst: kort" in pushes[0]["message"]
    assert store.events[-1][1]["data"]["template"] == "kort"


def test_scoring_error_pushes_and_reports_error(kereby_listing):
    outcome, pushes = run_process(kereby_listing, FakeProvider(error=ScoringError("declined")))
    assert outcome.result == "error"
    assert pushes[0]["title"].startswith("Fejl:") and "declined" in pushes[0]["message"]


def test_too_long_message_stops_with_push(kereby_listing):
    long_template = "{adresse} " + "x" * 600
    outcome, pushes = run_process(kereby_listing, FakeProvider(Score(90, "ok", [], "m")), template=long_template)
    assert outcome.result == "stopped"
    assert pushes[0]["title"].startswith("Stoppet:") and "kereby tillader højst 500" in pushes[0]["message"]


def test_example_template_warning(kereby_listing):
    _, pushes = run_process(kereby_listing, FakeProvider(Score(90, "ok", [], "m")), example=True)
    assert "Eksempeltekst" in pushes[0]["message"]


def test_main_reads_listing_and_prints_log(kereby_listing, monkeypatch, capsys, tmp_path):
    import yaml

    profile_path = tmp_path / "profile.yaml"
    profile_path.write_text(yaml.safe_dump({**PROFILE, "search": {**PROFILE["search"], "min_rooms": 6}}))
    monkeypatch.setenv("BOLIG_PROFILE", str(profile_path))
    monkeypatch.delenv("PROFILE_YAML", raising=False)
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    assert run.main(["--listing", json.dumps(kereby_listing)]) == 0
    log = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert log["result"] == "filtered" and log["id"] == "28738"
    assert log["seconds_since_detection"] is not None


def test_template_typo_pushes_error(kereby_listing):
    outcome, pushes = run_process(kereby_listing, FakeProvider(Score(90, "ok", [], "m")), template="{adrese}")
    assert outcome.result == "error"
    assert pushes[0]["title"].startswith("Fejl i ansøgningstekst") and "adrese" in pushes[0]["message"]


def test_total_rent_checked_after_detail_before_llm(kereby_listing):
    # Kereby fixture: 25.333 + 1.030 aconto = 26.363
    profile = {**PROFILE, "search": {**PROFILE["search"], "max_rent": None, "max_total_rent": 26000}}
    provider = FakeProvider(Score(99, "x", [], "m"))
    outcome, pushes = run_process(kereby_listing, profile=profile, provider=provider)
    assert outcome.result == "filtered"
    assert outcome.reasons == ["samlet husleje 26363 (inkl. aconto) er over 26000"]
    assert provider.seen == [] and pushes == []


def test_live_submission_claims_sends_and_records(kereby_listing):
    store = FakeStore()
    sent = []

    def post(url, **kw):
        import httpx
        sent.append((url, kw["json"]))
        return httpx.Response(200, json={"ok": True, "customerId": "c1"}, request=httpx.Request("POST", url))

    outcome, pushes = run_process(kereby_listing, FakeProvider(Score(90, "ok", [], "m")), store=store, live=True, post=post)
    assert outcome.result == "submitted"
    assert store.claims == [("28738", 5, sent[0][1]["startsAt"])] and store.finished[0][0] is True
    assert sent[0][0] == "https://kereby.dk/wp-json/jorato-templates/v1/booking" and sent[0][1]["case_id"] == 28738
    assert pushes[0]["title"] == "Sendt: 5 vær. på Nørrebro"
    assert [k for k, _ in store.events] == ["submitted"]
    assert "submitted" in outcome.timings


def test_live_duplicate_is_skipped_without_sending(kereby_listing):
    store = FakeStore(claim=(False, "duplicate"))

    def post(url, **kw):
        raise AssertionError("must not send")

    outcome, pushes = run_process(kereby_listing, FakeProvider(Score(90, "ok", [], "m")), store=store, live=True, post=post)
    assert outcome.result == "skipped" and outcome.reasons == ["allerede søgt"]
    assert pushes[0]["title"].startswith("Ikke sendt")


def test_live_without_store_refuses(kereby_listing):
    outcome, _ = run_process(kereby_listing, FakeProvider(Score(90, "ok", [], "m")), store=None, live=True,
                             post=lambda *a, **k: (_ for _ in ()).throw(AssertionError("must not send")))
    assert outcome.result == "error" and "uden lager" in outcome.reasons[0]


def test_live_failure_is_recorded(kereby_listing):
    import httpx

    store = FakeStore()
    post = lambda url, **kw: httpx.Response(500, text="boom", request=httpx.Request("POST", url))
    outcome, pushes = run_process(kereby_listing, FakeProvider(Score(90, "ok", [], "m")), store=store, live=True, post=post)
    assert outcome.result == "submit_failed" and store.finished[0][0] is False
    assert pushes[0]["priority"] == 5


def test_is_live_needs_double_opt_in():
    base = {"limits": {"dry_run": False, "live_sources": ["kereby"]}}
    assert run.is_live(base, "kereby", None) is True
    assert run.is_live(base, "cej", None) is False
    assert run.is_live(base, "kereby", "true") is False
    assert run.is_live({"limits": {"dry_run": True, "live_sources": ["kereby"]}}, "kereby", None) is False
    assert run.is_live({"limits": {"live_sources": ["kereby"]}}, "kereby", None) is False


def test_events_logged_for_filtered_and_low_score(cej_listing, kereby_listing):
    store = FakeStore()
    run_process(cej_listing, FakeProvider(), store=store)
    run_process(kereby_listing, FakeProvider(Score(10, "nej", [], "m")), store=store)
    assert [k for k, _ in store.events] == ["filtered", "low_score"]


def test_manual_source_pushes_link_and_text():
    listing = {"source": "capitalbolig", "landlord": "Capital Bolig", "id": "thorshavnsgade-28-st-th-2300-koebenhavn-s",
               "url": "https://capitalbolig.dk/bolig/thorshavnsgade-28-st-th-2300-koebenhavn-s/",
               "title": "Thorshavnsgade 28, st.th., 2300 København S", "address": "Thorshavnsgade 28, st.th.",
               "zip": "2200", "city": "København S", "m2": 107, "rooms": 4, "rent": None, "open": True,
               "detected_at": "2026-11-20T10:00:00Z"}
    store = FakeStore()
    pushes = []
    outcome = run.process(
        listing, PROFILE, TEMPLATE, False, load_source("capitalbolig"),
        provider_factory=lambda: FakeProvider(Score(80, "fin", [], "m")),
        get=lambda url: (FIXTURES / "capitalbolig" / "listing.html").read_text(encoding="utf-8"),
        store=store, push=lambda t, m, **kw: pushes.append((t, m)),
        now=lambda: datetime(2026, 11, 20, 10, 1, tzinfo=timezone.utc),
    )
    assert outcome.result == "match"
    title, message = pushes[0]
    assert "Søg selv via linket" in message and "ingen ansøgningsformular" in message
    assert "jeg vil gerne se" not in message  # the application text is never in a push
    assert "20.700 + 1.250 aconto = 21.950 kr./md" in message
    assert store.events[0][0] == "match" and store.events[0][1]["data"]["manual"] is True


def test_resolve_prefers_dashboard_settings(monkeypatch, tmp_path):
    from agent import config

    remote = {"profile": {"search": {"min_m2": 1}}, "message": "Hej {udlejer}",
              "sources": [{"name": "kereby", "landlord": "Kereby (fra dashboard)", "discover": {}}]}
    profile, template, is_example, source = config.resolve(remote, "kereby")
    assert profile["search"] == {"min_m2": 1} and profile["limits"] == {}
    assert template == "Hej {udlejer}" and is_example is False
    assert source["landlord"] == "Kereby (fra dashboard)"
    # source missing from the dashboard -> repo file; no profile/message -> files
    monkeypatch.setenv("BOLIG_PROFILE", str(tmp_path / "p.yaml"))
    (tmp_path / "p.yaml").write_text("search: {min_m2: 9}\n")
    monkeypatch.delenv("PROFILE_YAML", raising=False)
    monkeypatch.delenv("MESSAGE_MD", raising=False)
    profile, _, _, source = config.resolve({"profile": None, "message": None, "sources": []}, "cej")
    assert profile["search"]["min_m2"] == 9 and source["name"] == "cej"


def test_events_carry_timing(kereby_listing):
    store = FakeStore()
    run_process(kereby_listing, FakeProvider(Score(85, "ok", [], "m")), store=store)
    kind, kw = store.events[0]
    assert kind == "dry_run" and kw["data"]["seconds"] == 60.0 and "timings" in kw["data"]


def test_kereby_skips_booked_viewing_times(kereby_listing):
    from datetime import date

    from agent.submit import jorato

    first = jorato.free_viewing_day(date.today(), "17:00", set())
    store = FakeStore(taken={jorato.starts_at_utc(first, "17:00")})
    _, pushes = run_process(kereby_listing, FakeProvider(Score(85, "ok", [], "m")), store=store)
    second = jorato.free_viewing_day(date.today(), "17:00", {jorato.starts_at_utc(first, "17:00")})
    assert second > first and jorato.booking_time_da(second, "17:00") in pushes[0]["message"]


def test_live_slot_race_takes_the_next_day(kereby_listing):
    import httpx

    store = FakeStore(claims=[(False, "slot_taken"), (True, "")])
    sent = []

    def post(url, **kw):
        sent.append(kw["json"])
        return httpx.Response(200, json={"ok": True}, request=httpx.Request("POST", url))

    outcome, _ = run_process(kereby_listing, FakeProvider(Score(90, "ok", [], "m")), store=store, live=True, post=post)
    assert outcome.result == "submitted"
    (_, _, first), (_, _, second) = store.claims
    assert second > first and sent[0]["startsAt"] == second
