"""Demo mode and test mode: Store header, DemoProvider, the test-mode sandbox guard and agent.demo."""

import json
from collections import Counter
from datetime import datetime, timezone

import httpx
import pytest

from agent import config, demo, run
from agent.scoring import DemoProvider, ScoringError, get_provider
from agent.store import Store

WORKER = "https://w.example"
PREFIX = f"{WORKER}/sandbox/"
END = datetime(2026, 11, 20, 12, 0, tzinfo=timezone.utc)
ALL_OUTCOMES = {"filtered", "low_score", "error", "stopped", "match", "dry_run", "skipped", "submitted",
                "submit_failed"}


# ---------------------------------------------------------------- Store


class Recorder:
    def __init__(self, body=None, status=200):
        self.calls, self.body, self.status = [], body if body is not None else {"ok": True}, status

    def __call__(self, method):
        def call(url, json=None, headers=None, timeout=None):
            self.calls.append((method, url, json, headers))
            return httpx.Response(self.status, json=self.body, request=httpx.Request(method, url))
        return call

    def store(self, mode="live"):
        return Store(WORKER, "tok", post=self("POST"), get=self("GET"), put=self("PUT"), mode=mode)


def test_store_sends_mode_header_from_env(monkeypatch, kereby_listing):
    monkeypatch.setenv("WORKER_URL", WORKER)
    monkeypatch.setenv("AGENT_TOKEN", "tok")
    monkeypatch.setenv("BOLIG_MODE", "test")
    rec = Recorder()
    store = Store.from_env()
    assert store.mode == "test"
    store._post, store._get = rec("POST"), rec("GET")
    store.event(kereby_listing, "filtered")
    store.claim(kereby_listing, 5)
    store.viewings()
    store.config()
    assert [c[3] for c in rec.calls] == [{"Authorization": "Bearer tok", "X-Bolig-Mode": "test"}] * 4


def test_store_mode_defaults_to_live_and_rejects_unknown(monkeypatch):
    monkeypatch.setenv("WORKER_URL", WORKER)
    monkeypatch.setenv("AGENT_TOKEN", "tok")
    monkeypatch.delenv("BOLIG_MODE", raising=False)
    assert Store.from_env().headers["X-Bolig-Mode"] == "live"
    monkeypatch.setenv("BOLIG_MODE", "prod")
    with pytest.raises(ValueError):
        Store.from_env()


def test_event_passes_at_only_when_given(kereby_listing):
    rec = Recorder()
    store = rec.store()
    store.event(kereby_listing, "dry_run")
    store.event(kereby_listing, "dry_run", at="2026-10-01T10:00:00.000Z")
    assert "at" not in rec.calls[0][2]
    assert rec.calls[1][2]["at"] == "2026-10-01T10:00:00.000Z"


def test_claim_and_finish_pass_at(kereby_listing):
    rec = Recorder()
    store = rec.store("demo")
    store.claim(kereby_listing, 5, at="2026-10-01T10:00:00.000Z")
    store.finish(kereby_listing, True, "200: ok", at="2026-10-01T10:00:03.000Z")
    assert rec.calls[0][2]["at"] == "2026-10-01T10:00:00.000Z"
    assert rec.calls[1][2] == {"source": "kereby", "id": "28738", "status": "sent", "detail": "200: ok",
                               "at": "2026-10-01T10:00:03.000Z"}


def test_new_endpoints_in_demo_mode():
    rec = Recorder()
    store = rec.store("demo")
    store.put_setting("profile", {"search": {}})
    store.listing_status("kereby", "1", "viewing", at="2026-10-02T08:00:00.000Z")
    store.demo_reset()
    store.demo_state("kereby", 3, 12)
    assert [(m, u.removeprefix(WORKER), b) for m, u, b, _ in rec.calls] == [
        ("PUT", "/api/settings/profile", {"value": {"search": {}}}),
        ("POST", "/api/listing-status", {"source": "kereby", "id": "1", "status": "viewing",
                                         "at": "2026-10-02T08:00:00.000Z"}),
        ("POST", "/api/demo/reset", {}),
        ("POST", "/api/demo/state", {"source": "kereby", "open": 3, "known": 12}),
    ]
    assert all(h["X-Bolig-Mode"] == "demo" for *_, h in rec.calls)


def test_new_endpoints_refused_in_live_mode():
    rec = Recorder()
    store = rec.store("live")
    for call in (lambda: store.put_setting("profile", {}), lambda: store.listing_status("k", "1", "offer"),
                 store.demo_reset, lambda: store.demo_state("k", 1, 1)):
        with pytest.raises(ValueError):
            call()
    assert rec.calls == []
    with pytest.raises(ValueError):
        rec.store("test").demo_reset()  # demo only
    with pytest.raises(ValueError):
        rec.store("demo").listing_status("k", "1", "maybe")


# ---------------------------------------------------------------- DemoProvider

WISHES = "Ældre herskabelig ejendom, højt til loft, god stand, gerne altan. Ikke stueetage."


def test_demo_provider_is_deterministic_and_rule_based():
    good = {"title": "4 vær.", "address": "Eksempelvej 12, 3. th.", "year_built": 1903, "rent": 14000, "m2": 100,
            "description": "Herskabelig lejlighed med højt til loft, stuk og altan."}
    plain = {"title": "3 vær.", "address": "Prøvegade 3, st.", "year_built": 2019, "rent": 17000, "m2": 70,
             "description": "Tidsbegrænset lejekontrakt."}
    p = DemoProvider()
    a, b = p.score(good, WISHES), p.score(good, WISHES)
    assert a == b and a.score >= 70 and a.model == "demo-regler"
    assert "herskabelig" in a.reason and a.red_flags == []
    low = p.score(plain, WISHES)
    assert low.score < 70
    assert set(low.red_flags) == {"Stueetage", "Tidsbegrænset lejekontrakt"}
    assert "nyere byggeri fra 2019" in low.reason and "høj husleje" in low.reason
    with pytest.raises(ScoringError):
        p.complete_json("s", "p", {})


def test_get_provider_demo(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "demo")
    monkeypatch.delenv("LLM_MODEL", raising=False)
    assert isinstance(get_provider(), DemoProvider)


# ---------------------------------------------------------------- test mode guard


@pytest.mark.parametrize("url,ok", [
    (f"{WORKER}/sandbox/run1/listing", True),
    (f"{WORKER}/sandbox/run1/apply", True),
    (f"{WORKER}/sandbox/", False),
    (f"{WORKER}/sandboxx/run1/listing", False),
    (f"{WORKER}/sandbox/../api/config", False),
    (f"{WORKER}/sandbox/run1/../../x", False),
    ("https://w.example.evil.com/sandbox/run1/listing", False),
    ("https://w.example@evil.com/sandbox/run1/listing", False),
    ("http://w.example/sandbox/run1/listing", False),
    ("https://kereby.dk/bolig/x/", False),
    ("", False),
])
def test_in_sandbox(url, ok):
    assert run.in_sandbox(url, PREFIX) is ok


def test_refusal_reasons():
    store = object()
    assert run.test_refusal({"url": f"{PREFIX}r/listing"}, PREFIX, store) is None
    assert "WORKER_URL" in run.test_refusal({"url": f"{PREFIX}r/listing"}, None, store)
    assert "AGENT_TOKEN" in run.test_refusal({"url": f"{PREFIX}r/listing"}, PREFIX, None)
    assert "ligger ikke under" in run.test_refusal({"url": "https://kereby.dk/bolig/x/"}, PREFIX, store)


class FakeWorker:
    """Store stand-in for main(): records events/claims, serves a test-mode config."""

    def __init__(self, remote=None):
        self.remote, self.events, self.claims, self.finished = remote, [], [], []

    def config(self):
        return self.remote

    def event(self, listing, kind, **kw):
        self.events.append((kind, kw))

    def viewings(self):
        return set()

    def claim(self, listing, max_per_day, viewing_at=None):
        self.claims.append(listing["id"])
        return True, ""

    def finish(self, listing, ok, detail):
        self.finished.append((ok, detail))


def _no_network(*a, **kw):
    raise AssertionError("no network call expected")


def _test_env(monkeypatch, mock="true"):
    monkeypatch.setenv("BOLIG_MODE", "test")
    monkeypatch.setenv("BOLIG_MOCK", mock)
    monkeypatch.setenv("WORKER_URL", WORKER)
    monkeypatch.setenv("AGENT_TOKEN", "tok")
    monkeypatch.delenv("DRY_RUN", raising=False)
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    monkeypatch.setattr(run, "http_get", _no_network)
    monkeypatch.setattr(run.submit, "http_get", _no_network)
    monkeypatch.setattr(run.httpx, "post", _no_network)
    monkeypatch.setattr(run.notify, "push", _no_network)


def test_main_refuses_listing_outside_sandbox(monkeypatch, kereby_listing, capsys):
    _test_env(monkeypatch)
    worker = FakeWorker()
    monkeypatch.setattr(run.Store, "from_env", classmethod(lambda cls: worker))
    assert run.main(["--listing", json.dumps(kereby_listing)]) == 1
    [(kind, kw)] = worker.events
    assert kind == "error" and "ligger ikke under https://w.example/sandbox/" in kw["reason"]
    assert worker.claims == []
    assert json.loads(capsys.readouterr().out)["result"] == "error"


def test_main_refuses_demo_mode(monkeypatch, kereby_listing):
    monkeypatch.setenv("BOLIG_MODE", "demo")
    with pytest.raises(SystemExit):
        run.main(["--listing", json.dumps(kereby_listing)])


SANDBOX_SOURCE = {
    "name": "sandbox",
    "landlord": "Sandbox Udlejning",
    "detail": {"type": "text_regex", "fields": {
        "description": {"regex": "Om boligen (.*?) Fakta"},
        "rent": {"regex": "Husleje ([\\d.,]+) kr", "number": True},
        "utilities": {"sum_regex": ["Aconto ([\\d.,]+) kr"]},
        "year_built": {"regex": "Opført (\\d{4})", "number": True},
    }},
    "submit": {"mode": "http", "flow": "form_post", "form_selector": "form#apply",
               "fields": {"name": "{applicant.name}", "email": "{applicant.email}", "phone": "{applicant.phone}",
                          "message": "{message}", "consent": "1"},
               "expect_text": "Tak for din henvendelse"},
}
SANDBOX_PAGE = """<html><body><main><h1>Testbolig</h1><p>Om boligen Herskabelig lejlighed med højt til loft
og altan. Fakta</p><p>Husleje 12.000 kr</p><p>Aconto 900 kr</p><p>Opført 1905</p>
<form id="apply" method="post" action="/sandbox/run1/apply">
<input name="name" required><input name="email" required><input name="phone"><textarea name="message" required></textarea>
<input type="checkbox" name="consent" value="1" required></form></main></body></html>"""
TEST_PROFILE = {"search": {"zip_codes": ["2100"], "min_m2": 50, "min_rooms": 2, "max_total_rent": 20000,
                           "wishes": WISHES, "min_score": 70},
                "limits": {"dry_run": True, "max_submissions_per_day": 5},
                "applicant": {"name": "Test Person", "email": "test@example.invalid", "phone": "00000000"}}
SANDBOX_LISTING = {"source": "sandbox", "landlord": "Sandbox Udlejning", "id": "run1",
                   "url": f"{PREFIX}run1/listing", "title": "Testbolig", "address": "Eksempelvej 1, 2.",
                   "zip": "2100", "city": "København Ø", "m2": 80, "rooms": 3, "rent": 12000, "open": True,
                   "detected_at": "2026-11-20T10:00:00.000Z"}


def _sandbox_network(monkeypatch, posts):
    def page(url, **kw):
        assert url == SANDBOX_LISTING["url"]
        return httpx.Response(200, text=SANDBOX_PAGE, request=httpx.Request("GET", url))

    def post(url, **kw):
        posts.append((url, kw.get("data")))
        return httpx.Response(200, text="Tak for din henvendelse", request=httpx.Request("POST", url))

    monkeypatch.setattr(run, "http_get", lambda url: page(url).text)
    monkeypatch.setattr(run.submit, "http_get", page)
    monkeypatch.setattr(run.httpx, "post", post)


def test_main_test_mode_mock_posts_to_sandbox_and_only_prints_push(monkeypatch, capsys):
    _test_env(monkeypatch, mock="true")
    posts = []
    _sandbox_network(monkeypatch, posts)
    worker = FakeWorker({"profile": TEST_PROFILE, "message": "Hej {udlejer}, {adresse}.", "sources": [SANDBOX_SOURCE]})
    monkeypatch.setattr(run.Store, "from_env", classmethod(lambda cls: worker))

    assert run.main(["--listing", json.dumps(SANDBOX_LISTING)]) == 0
    [(url, form)] = posts
    assert url == f"{PREFIX}run1/apply"
    assert form == {"name": "Test Person", "email": "test@example.invalid", "phone": "00000000",
                    "message": "Hej Sandbox Udlejning, Eksempelvej 1, 2..", "consent": "1"}
    assert worker.claims == ["run1"] and worker.finished[0][0] is True
    assert [k for k, _ in worker.events] == ["submitted"]
    assert worker.events[0][1]["data"]["flow"] == "form_post"
    out = capsys.readouterr().out
    assert "[TEST mock push, not sent] Sendt: Testbolig" in out
    log = json.loads(out.strip().splitlines()[-1])
    assert log["mode"] == "test" and log["live"] is True and log["model"] == "demo-regler"


def test_main_test_mode_real_prefixes_push(monkeypatch, capsys):
    _test_env(monkeypatch, mock="false")
    _sandbox_network(monkeypatch, [])
    pushes = []
    monkeypatch.setattr(run.notify, "push", lambda title, message, **kw: pushes.append(title))
    monkeypatch.setenv("LLM_PROVIDER", "demo")  # stands in for the real provider: no API call in tests
    worker = FakeWorker({"profile": TEST_PROFILE, "message": "Hej {udlejer}", "sources": [SANDBOX_SOURCE]})
    monkeypatch.setattr(run.Store, "from_env", classmethod(lambda cls: worker))
    assert run.main(["--listing", json.dumps(SANDBOX_LISTING)]) == 0
    assert pushes == ["[TEST] Sendt: Testbolig"]


def test_test_mode_never_uses_repo_or_secret_settings(monkeypatch, capsys):
    _test_env(monkeypatch)
    monkeypatch.setenv("PROFILE_YAML", "applicant: {name: Real Name}")
    monkeypatch.setattr(config, "load_source", _no_network)
    worker = FakeWorker({"profile": None, "message": None, "sources": []})
    monkeypatch.setattr(run.Store, "from_env", classmethod(lambda cls: worker))
    assert run.main(["--listing", json.dumps(SANDBOX_LISTING)]) == 1
    [(kind, kw)] = worker.events
    assert kind == "error" and "mangler profil, ansøgningstekst, kilde 'sandbox'" in kw["reason"]
    with pytest.raises(ValueError):
        config.resolve(None, "sandbox", strict=True)


def test_test_mode_requests_outside_sandbox_are_refused():
    pushes = []
    kw = run.test_mode_kwargs(PREFIX, mock=False, push=lambda t, m, **k: pushes.append(t))
    with pytest.raises(ValueError):
        kw["get"]("https://kereby.dk/bolig/x/")
    with pytest.raises(httpx.HTTPError):
        kw["submit_get"]("https://kereby.dk/bolig/x/")
    with pytest.raises(httpx.HTTPError):
        kw["submit_post"](f"{WORKER}/api/claim", data={})
    kw["push"]("Match 80: x", "body")
    assert pushes == ["[TEST] Match 80: x"]


def test_test_mode_form_action_off_sandbox_is_not_posted(monkeypatch):
    """A sandbox page whose form posts elsewhere: refused, logged as submit_failed, nothing sent."""
    posts = []
    page = SANDBOX_PAGE.replace('action="/sandbox/run1/apply"', 'action="https://kereby.dk/apply"')
    monkeypatch.setattr(run, "http_get", lambda url: page)
    monkeypatch.setattr(run.submit, "http_get",
                        lambda url, **kw: httpx.Response(200, text=page, request=httpx.Request("GET", url)))
    monkeypatch.setattr(run.httpx, "post", lambda url, **kw: posts.append(url))
    worker = FakeWorker()
    outcome = run.process(SANDBOX_LISTING, TEST_PROFILE, "Hej {udlejer}", False, SANDBOX_SOURCE,
                          store=worker, live=True, **run.test_mode_kwargs(PREFIX, mock=True))
    assert outcome.result == "submit_failed" and posts == []
    assert "ligger ikke under" in outcome.reasons[0]


# ---------------------------------------------------------------- demo generator


def test_demo_produces_every_outcome_through_process():
    store = demo.MemoryStore()
    report = demo.seed_demo(store, end=END)
    assert set(report.outcomes) == ALL_OUTCOMES
    assert 140 <= sum(report.outcomes.values()) <= 160
    assert store.resets == 1
    # every real source is used, and each mirrors its real submit mode
    sources = {s["name"]: s for s in demo.load_real_sources()}
    assert set(report.by_source) == set(sources)
    assert {s["name"] for s in store.settings["sources"]} == set(sources)
    for name, counts in report.by_source.items():
        manual = (sources[name].get("submit") or {}).get("mode") != "http"
        assert not manual or not {"submitted", "dry_run", "stopped"} & set(counts)
    assert "submitted" in report.by_source["kereby"] and "dry_run" in report.by_source["heimstaden"]
    assert "match" in report.by_source["capitalbolig"] or "match" in report.by_source["cityapartment"]


def test_demo_data_is_synthetic_backdated_and_complete():
    store = demo.MemoryStore()
    demo.seed_demo(store, end=END)
    profile = store.settings["profile"]
    assert profile["applicant"]["name"] == "Demo Person"
    assert profile["applicant"]["email"] == "demo@example.invalid"
    assert profile["limits"]["max_submissions_per_day"] == 5
    assert store.settings["message"] == demo.DEMO_MESSAGES
    start = END.timestamp() - 8 * 7 * 86400 - 86400
    for e in store.events:
        listing = e["listing"]
        assert listing["url"].startswith("https://demo.invalid/")
        at = datetime.fromisoformat(e["at"].replace("Z", "+00:00"))
        detected = datetime.fromisoformat(listing["detected_at"].replace("Z", "+00:00"))
        assert start < detected.timestamp() < at.timestamp() < END.timestamp()
        assert "Demo Person" not in json.dumps(e, ensure_ascii=False)  # events carry no applicant data
    assert Counter(status for status, _ in store.statuses.values()).keys() >= {"viewing", "offer", "rejected"}
    assert all(at < "2026-11-20T12" for _, at in store.statuses.values())
    assert set(store.state) == {s["name"] for s in demo.load_real_sources()}
    assert all(0 < v["open"] <= v["known"] for v in store.state.values())
    sent = [s for s in store.submissions.values() if s["status"] == "sent"]
    assert sent and all(s["claimed_at"] for s in sent)
    assert any(s["viewing_at"] for s in sent)  # Kereby books viewings, as the real flow does


def test_demo_is_deterministic():
    a, b = demo.MemoryStore(), demo.MemoryStore()
    demo.seed_demo(a, end=END)
    demo.seed_demo(b, end=END)
    assert a.events == b.events and a.statuses == b.statuses and a.state == b.state
    c = demo.MemoryStore()
    demo.seed_demo(c, end=END, seed=1)
    assert c.events != a.events


def test_demo_refuses_non_demo_store():
    with pytest.raises(ValueError):
        demo.seed_demo(Recorder().store("live"), end=END)


def test_demo_main_uses_demo_mode_store(monkeypatch, capsys):
    rec = Recorder()
    made = []

    def fake_store(url, token, mode="live"):
        made.append(mode)
        return Store(url, token, post=rec("POST"), get=rec("GET"), put=rec("PUT"), mode=mode)

    monkeypatch.setenv("WORKER_URL", WORKER)
    monkeypatch.setenv("AGENT_TOKEN", "tok")
    monkeypatch.setenv("BOLIG_MODE", "live")  # ignored: agent.demo always writes in demo mode
    monkeypatch.setattr(demo, "Store", fake_store)
    with pytest.raises(SystemExit):
        demo.main([])  # --reset is required with a Worker
    assert demo.main(["--reset", "--count", "30"]) == 0
    assert made == ["demo"]
    assert rec.calls[0][1] == f"{WORKER}/api/demo/reset"
    assert {h["X-Bolig-Mode"] for *_, h in rec.calls} == {"demo"}
    paths = Counter(u.removeprefix(WORKER) for _, u, _, _ in rec.calls)
    assert paths["/api/settings/profile"] == 1 and paths["/api/event"] >= 30
    assert all(not u.startswith("https://demo.invalid") for _, u, _, _ in rec.calls)
