import httpx

from agent.store import Store


def make(responses):
    calls = []

    def post(url, json=None, headers=None, timeout=None):
        calls.append((url, json, headers))
        status, body = responses.pop(0)
        return httpx.Response(status, json=body, request=httpx.Request("POST", url))

    return Store("https://w.example/", "tok", post=post), calls


def test_event_sends_only_listing_facts(kereby_listing):
    store, calls = make([(200, {"ok": True})])
    store.event({**kereby_listing, "description": "long", "applicant": "x"}, "dry_run", score=80, data={"a": 1})
    url, body, headers = calls[0]
    assert url == "https://w.example/api/event" and headers == {"Authorization": "Bearer tok", "X-Bolig-Mode": "live"}
    assert set(body["listing"]) <= {"source", "id", "url", "title", "address", "zip", "city", "rent",
                                    "total_rent", "m2", "rooms", "detected_at", "images", "available_from"}
    assert body["kind"] == "dry_run" and body["score"] == 80


def test_claim_results(kereby_listing):
    store, _ = make([(200, {"ok": True}), (200, {"ok": False, "reason": "duplicate"}), (500, {"error": "x"})])
    assert store.claim(kereby_listing, 5) == (True, "")
    assert store.claim(kereby_listing, 5) == (False, "duplicate")
    ok, reason = store.claim(kereby_listing, 5)
    assert ok is False and reason.startswith("claim fejlede")


def test_event_failure_does_not_raise(kereby_listing):
    store, _ = make([(503, {"error": "down"})])
    store.event(kereby_listing, "filtered")


def test_from_env(monkeypatch):
    monkeypatch.delenv("WORKER_URL", raising=False)
    assert Store.from_env() is None
    monkeypatch.setenv("WORKER_URL", "https://w")
    monkeypatch.setenv("AGENT_TOKEN", "t")
    assert Store.from_env().base_url == "https://w"


def test_config_fetch_and_fallback():
    calls = []

    def get(url, headers=None, timeout=None):
        calls.append((url, headers))
        return httpx.Response(200, json={"profile": {"search": {}}, "message": "Hej", "sources": []},
                              request=httpx.Request("GET", url))

    store = Store("https://w.example", "tok", get=get)
    assert store.config()["message"] == "Hej"
    assert calls[0] == ("https://w.example/api/config", {"Authorization": "Bearer tok", "X-Bolig-Mode": "live"})

    def down(url, **kw):
        raise httpx.ConnectError("down")

    assert Store("https://w.example", "tok", get=down).config() is None


def test_viewings_and_claim_with_slot(kereby_listing):
    gets = lambda url, **kw: httpx.Response(200, json={"viewings": ["2026-11-23T16:00:00.000Z"]}, request=httpx.Request("GET", url))
    store, calls = make([(200, {"ok": False, "reason": "slot_taken"})])
    store._get = gets
    assert store.viewings() == {"2026-11-23T16:00:00.000Z"}
    assert store.claim(kereby_listing, 5, "2026-11-23T16:00:00.000Z") == (False, "slot_taken")
    assert calls[0][1]["viewing_at"] == "2026-11-23T16:00:00.000Z"
