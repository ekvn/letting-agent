from agent.scoring import DemoProvider, Score, clean_wishes

from tests.test_run import FakeStore, FakeProvider, run_process


def test_clean_wishes_keeps_only_well_formed_items():
    items = [{"wish": "Altan", "met": "yes", "note": "fransk altan"}, {"wish": "", "met": "yes"},
             {"wish": "Elevator", "met": "maybe"}, "x", {"wish": "Stueetage", "met": "NO", "note": None}]
    assert clean_wishes(items) == [{"wish": "Altan", "met": "yes", "note": "fransk altan"},
                                   {"wish": "Stueetage", "met": "no", "note": ""}]
    assert clean_wishes(None) == []


def test_score_from_json_accepts_answers_without_wishes():
    s = Score.from_json({"score": 80, "reason": "ok", "red_flags": []}, "m")
    assert s.wishes == []
    s = Score.from_json({"score": 80, "reason": "ok", "red_flags": [], "wishes": [{"wish": "Altan", "met": "yes", "note": "n"}]}, "m")
    assert s.wishes == [{"wish": "Altan", "met": "yes", "note": "n"}]


def test_demo_provider_gives_a_result_per_wish():
    listing = {"title": "Herskabelig lejlighed med altan", "address": "Vej 1, st. tv.", "year_built": 1902, "description": ""}
    wishes = "- [Vigtigt] Ældre herskabelig ejendom (før 1940)\n- [Gerne] Altan\n- [Gerne] Elevator\n- [Undgå] Stueetage"
    got = {w["wish"]: w["met"] for w in DemoProvider().score(listing, wishes).wishes}
    assert got == {"Ældre herskabelig ejendom (før 1940)": "yes", "Altan": "yes", "Elevator": "unknown", "Stueetage": "no"}


def test_wish_results_are_logged_for_the_dashboard(kereby_listing):
    store = FakeStore()
    result = Score(90, "ok", [], "m", wishes=[{"wish": "Altan", "met": "yes", "note": "altan mod syd"}])
    run_process(kereby_listing, FakeProvider(result), store=store)
    assert store.events[-1][1]["data"]["wishes"] == [{"wish": "Altan", "met": "yes", "note": "altan mod syd"}]
