import base64
import json

from agent import applylink
from agent.scoring import Score

from tests.test_run import FakeProvider, FakeStore, run_process

LINK = lambda listing: f"https://w.example/api/apply-now/{listing['source']}-{listing['id']}"  # noqa: E731


def test_sign_matches_the_worker_format():
    # The same vector is checked by worker/test/sendnow.test.ts.
    token = applylink.sign("test-secret", "cej", "42", 2000000000)
    assert token == "eyJzIjoiY2VqIiwiaSI6IjQyIiwiZSI6MjAwMDAwMDAwMH0.Pcs-HpJnvK4dRBTyc9LORFMV2kHF1f2rImRMnx5EGfg"
    payload = token.split(".")[0]
    assert json.loads(base64.urlsafe_b64decode(payload + "==")) == {"s": "cej", "i": "42", "e": 2000000000}


def test_maker_needs_the_worker():
    assert applylink.maker(None, "x") is None and applylink.maker("https://w", None) is None
    link = applylink.maker("https://w.example/", "s", now=1000)
    assert link({"source": "cej", "id": 7}).startswith("https://w.example/api/apply-now/")


def test_dry_run_push_gets_a_send_button(kereby_listing):
    _, pushes = run_process(kereby_listing, FakeProvider(Score(85, "ok", [], "m")), apply_link=LINK)
    action = pushes[-1]["actions"][0]
    assert action == {"action": "http", "label": "Send ansøgning", "url": LINK(kereby_listing), "method": "POST", "clear": True}
    assert "Tryk Send ansøgning" in pushes[-1]["message"]


def test_low_score_push_gets_apply_anyway(kereby_listing):
    _, pushes = run_process(kereby_listing, FakeProvider(Score(40, "nej", [], "m")), apply_link=LINK)
    assert pushes[-1]["title"].startswith("Lav score") and pushes[-1]["actions"][0]["label"] == "Søg alligevel"


def test_no_button_without_a_link_or_with_the_example_text(kereby_listing):
    _, pushes = run_process(kereby_listing, FakeProvider(Score(85, "ok", [], "m")))
    assert "actions" not in pushes[-1]
    _, pushes = run_process(kereby_listing, FakeProvider(Score(85, "ok", [], "m")), example=True, apply_link=LINK)
    assert "actions" not in pushes[-1]


def test_approved_listing_is_sent_even_below_the_threshold(kereby_listing):
    store = FakeStore()
    sent = []

    def post(url, **kw):
        sent.append(url)
        from types import SimpleNamespace
        return SimpleNamespace(status_code=200, text="ok", json=lambda: {}, is_success=True)

    outcome, pushes = run_process(kereby_listing, FakeProvider(Score(40, "nej", [], "m")), store=store, live=True, post=post, approved=True)
    assert outcome.result in ("submitted", "submit_failed")
    assert store.claims  # the duplicate check and the daily limit still apply


def test_approved_never_sends_the_example_text(kereby_listing):
    store = FakeStore()
    outcome, pushes = run_process(kereby_listing, FakeProvider(Score(90, "ok", [], "m")), example=True, store=store, live=True, approved=True)
    assert outcome.result == "stopped" and store.claims == []
    assert "eksempelteksten" in pushes[-1]["message"]
