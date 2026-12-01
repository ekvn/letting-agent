from datetime import datetime, timezone

from agent import notify


def collect():
    sent = []
    return sent, lambda title, message, **kw: sent.append((title, kw))


def at(hour, minute=0):
    # Copenhagen is UTC+1 in winter: 21:30 UTC = 22:30 local.
    return lambda: datetime(2026, 11, 23, hour, minute, tzinfo=timezone.utc)


QUIET = {"enabled": True, "start": "22:00", "end": "07:00"}


def test_quiet_window_past_midnight():
    assert notify.is_quiet(QUIET, "dk", at(21, 30)())       # 22:30 local
    assert notify.is_quiet(QUIET, "dk", at(5, 59)())        # 06:59 local
    assert not notify.is_quiet(QUIET, "dk", at(6, 0)())     # 07:00 local
    assert not notify.is_quiet(QUIET, "dk", at(12)())
    assert not notify.is_quiet({**QUIET, "enabled": False}, "dk", at(23)())
    assert not notify.is_quiet({"enabled": True, "start": "08:00", "end": "08:00"}, "dk", at(7)())


def test_quiet_window_same_day_and_country():
    window = {"enabled": True, "start": "13:00", "end": "15:00"}
    assert notify.is_quiet(window, "fi", at(11)())          # Helsinki is UTC+2: 13:00
    assert not notify.is_quiet(window, "dk", at(11)())      # Copenhagen: 12:00


def test_quiet_hours_lower_the_priority_but_still_send():
    sent, push = collect()
    send = notify.with_preferences(push, {"quiet_hours": QUIET}, "dk", at(23))
    send("Match 80: X", "msg", priority=4)
    send("Afsendelse fejlede: X", "msg", priority=5)
    assert [kw["priority"] for _, kw in sent] == [2, 2]


def test_optional_kinds_can_be_turned_off():
    sent, push = collect()
    send = notify.with_preferences(push, {"on_submitted": False, "on_skipped": False}, "dk", at(12))
    send("Sendt: X", "msg", kind="submitted", priority=4)
    send("Ikke sendt: X", "msg", kind="skipped")
    send("Stoppet: X", "msg", priority=4)
    assert [t for t, _ in sent] == ["Stoppet: X"]
    assert "kind" not in sent[0][1]


def test_defaults_send_everything_unchanged():
    sent, push = collect()
    send = notify.with_preferences(push, {}, None, at(23))
    send("Sendt: X", "msg", kind="submitted", priority=4)
    assert sent == [("Sendt: X", {"priority": 4})]


def test_push_sends_the_ntfy_token(monkeypatch):
    import httpx

    from agent import notify

    sent = {}

    def fake_post(url, *, json, headers, timeout):
        sent.update(url=url, json=json, headers=headers)
        return httpx.Response(200, request=httpx.Request("POST", url))

    monkeypatch.setattr(notify.httpx, "post", fake_post)
    monkeypatch.setenv("NTFY_TOPIC", "t")
    monkeypatch.setenv("NTFY_TOKEN", "tk_abc")
    notify.push("Titel", "Besked")
    assert sent["headers"] == {"Authorization": "Bearer tk_abc"}
    monkeypatch.delenv("NTFY_TOKEN")
    notify.push("Titel", "Besked")
    assert sent["headers"] is None


def test_push_goes_through_the_worker_and_falls_back_to_ntfy(monkeypatch):
    import httpx

    from agent import notify

    calls = []

    def fake_post(url, *, json, headers, timeout):
        calls.append((url, json, headers))
        status = 503 if url.endswith("/api/push") and json["title"] == "down" else 200
        return httpx.Response(status, request=httpx.Request("POST", url))

    monkeypatch.setattr(notify.httpx, "post", fake_post)
    monkeypatch.setenv("WORKER_URL", "https://w.example/")
    monkeypatch.setenv("AGENT_TOKEN", "tok")
    monkeypatch.setenv("NTFY_TOPIC", "t")
    monkeypatch.delenv("BOLIG_MODE", raising=False)

    notify.push("Sendt", "ok", click="https://l/1", listing={"source": "cej", "id": "1"})
    assert len(calls) == 1
    url, body, headers = calls[0]
    assert url == "https://w.example/api/push"
    assert body == {"title": "Sendt", "message": "ok", "click": "https://l/1", "priority": 3, "listing": {"source": "cej", "id": "1"}}
    assert headers == {"Authorization": "Bearer tok", "X-Bolig-Mode": "live"}

    # The Worker is down: straight to ntfy, so the push is not lost ...
    calls.clear()
    notify.push("down", "x")
    assert [c[0] for c in calls] == ["https://w.example/api/push", "https://ntfy.sh"]
    # ... unless ntfy is switched off in the dashboard.
    calls.clear()
    notify.push("down", "x", ntfy=False)
    assert [c[0] for c in calls] == ["https://w.example/api/push"]


def test_every_push_names_the_listing_and_respects_ntfy_off():
    sent, push = collect()
    send = notify.with_preferences(push, {"ntfy": False}, "dk", at(12), {"source": "cej", "id": "7", "url": "u"})
    send("Sendt: Vej 1", "ok", click="u")
    assert sent == [("Sendt: Vej 1", {"click": "u", "listing": {"source": "cej", "id": "7"}, "ntfy": False})]
