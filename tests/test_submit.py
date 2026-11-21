import json
from datetime import date
from types import SimpleNamespace
from urllib.parse import urlencode

import httpx
import pytest

from agent import submit
from agent.config import load_source
from agent.submit import SubmitStop, jorato
from conftest import FIXTURES

APPLICANT = {
    "name": "Test Testesen", "email": "test@example.invalid", "phone": "00000000",
    "birth_date": "1990-01-31", "household": "family", "occupation": "employed",
    "children": True, "pets": False, "shareable": False, "parking": False,
    "move_in_from": "listing", "language": "danish",
}
PROFILE = {
    "applicant": APPLICANT,
    "booking": {"time": "17:00", "day": "earliest",
                "confirmations": {"rki_not_present": True, "tenancy_takeover_by_date": "move_in_from"}},
}
MESSAGE = "TEST - ikke en rigtig ansøgning"


def fixture_get(pages):
    calls = []

    def get(url, **kwargs):
        calls.append((url, kwargs))
        for key, value in pages.items():
            if key in url:
                if isinstance(value, (dict, list)):
                    return SimpleNamespace(text=json.dumps(value), json=lambda v=value: v)
                return SimpleNamespace(text=value, json=lambda: json.loads(value))
        raise AssertionError(f"unexpected GET {url}")

    return get, calls


def kereby_pages(questions=None):
    q = json.loads((FIXTURES / "kereby" / "screening_questions.json").read_text(encoding="utf-8"))
    return {
        "screening-questions": q if questions is None else {"questions": questions},
        "kereby.dk/bolig/": (FIXTURES / "kereby" / "case.html").read_text(encoding="utf-8"),
    }


def test_boligio_form_matches_captured_request(cej_listing):
    get, _ = fixture_get({"udlejning.cej.dk/boliger/": (FIXTURES / "cej" / "residence.html").read_text(encoding="utf-8")})
    prepared = submit.prepare(cej_listing, PROFILE, MESSAGE, load_source("cej"), get=get)
    assert prepared.url == "https://udlejning.cej.dk/kontakt?_data=routes%2Fcontact"
    # Captured with tools/capture_cej_form.py (fake data, nothing sent), see notes/cej.md
    captured = (
        "metadata=%7B%22subject%22%3A%22residence%22%2C%22subjectId%22%3A%22d7931a7bccfe42db8c176bdec0ba9190%22%2C"
        "%22subjectName%22%3A%22Stor+2-v%C3%A6relses+lejlighed+p%C3%A5+sk%C3%B8nne+Rantzausgade%22%7D"
        "&message=%22TEST+-+ikke+en+rigtig+ans%C3%B8gning%22"
        "&customerDetails=%7B%22name%22%3A%22Test+Testesen%22%2C%22email%22%3A%22test%40example.invalid%22%2C%22phone%22%3A%2200000000%22%7D"
        "&birthDate=1990-01-31&type=family&occupation=employed&details.children=children"
    )
    assert urlencode(prepared.form) == captured
    assert not any("Testesen" in line or "00000000" in line for line in prepared.summary)


def test_boligio_stops_when_leads_are_closed(cej_listing):
    page = (FIXTURES / "cej" / "residence.html").read_text(encoding="utf-8").replace(
        '"disableLeads":false', '"disableLeads":true', 1)
    get, _ = fixture_get({"udlejning.cej.dk/boliger/": page})
    with pytest.raises(SubmitStop, match="ikke længere åben"):
        submit.prepare(cej_listing, PROFILE, MESSAGE, load_source("cej"), get=get)


def test_jorato_booking_payload(kereby_listing):
    get, calls = fixture_get(kereby_pages())
    prepared = jorato.prepare(kereby_listing, PROFILE, MESSAGE, load_source("kereby")["submit"], get, today=date(2026, 11, 20))
    assert prepared.url == "https://kereby.dk/wp-json/jorato-templates/v1/booking"
    assert prepared.headers["X-WP-Nonce"] == "REDACTED"
    p = prepared.json
    assert p["case_id"] == 28738
    assert p["startsAt"] == "2026-11-23T16:00:00.000Z"  # Fri 20 Nov + 2 days = Sunday -> Monday 17:00 CET
    assert p["booking_time"] == "mandag den 23. november 2026, kl. 17:00"
    assert p["note"] == p["message"] == MESSAGE
    assert p["website"] == "" and p["phoneExtension"] == "45" and p["communicationLanguage"] == "danish"
    assert p["screeningAnswers"] == [{"questionId": "rki_not_present", "answer": True},
                                     {"questionId": "tenancy_takeover_by_date", "answer": True}]
    assert calls[1][1]["params"] == {"case_id": 28738}
    assert "Bekræfter: Jeg bekræfter, at jeg kan overtage lejemålet den 15/12/2026." in prepared.summary


def test_screening_rules():
    q_date = {"questionId": "tenancy_takeover_by_date", "parameter": "15/12/2026",
              "question": {"id": "tenancy_takeover_by_date", "questionTemplateDanish": "Overtag {Parameter}"}}
    q_unknown = {"question": {"id": "minimum_income", "questionTemplateDanish": "Indkomst over {Parameter}"},
                 "parameter": "500000"}
    with_date = {**PROFILE, "applicant": {**APPLICANT, "move_in_from": "2026-12-01"}}
    assert jorato.answer_screening([q_date], with_date)[0]["answer"] is True
    late = {**PROFILE, "applicant": {**APPLICANT, "move_in_from": "2027-01-01"}}
    with pytest.raises(SubmitStop, match="tidligst 2027-01-01"):
        jorato.answer_screening([q_date], late)
    with pytest.raises(SubmitStop, match="Indkomst over 500000"):
        jorato.answer_screening([q_unknown], PROFILE)
    assert jorato.answer_screening([], PROFILE) == []


def test_household_size_rule():
    q = {"questionId": "max_occupants", "parameter": "3",
         "question": {"id": "max_occupants", "questionTemplateDanish": "Højst {Parameter} personer"}}
    profile = {"applicant": {"adults": 2, "kids": 1}, "booking": {"confirmations": {"max_occupants": "household_size"}}}
    assert jorato.answer_screening([q], profile)[0]["text"] == "Højst 3 personer"
    bigger = {**profile, "applicant": {"adults": 2, "kids": 2}}
    with pytest.raises(SubmitStop, match="4 personer"):
        jorato.answer_screening([q], bigger)
    with pytest.raises(SubmitStop, match="mangler"):
        jorato.answer_screening([q], {**profile, "applicant": {}})


def test_jorato_stops_on_unknown_question(kereby_listing):
    get, _ = fixture_get(kereby_pages([{"question": {"id": "pets_none", "questionTemplateDanish": "Ingen dyr"}}]))
    with pytest.raises(SubmitStop, match="Ingen dyr"):
        jorato.prepare(kereby_listing, PROFILE, MESSAGE, load_source("kereby")["submit"], get, today=date(2026, 11, 20))


def test_jorato_stops_when_slot_missing(kereby_listing):
    profile = {**PROFILE, "booking": {**PROFILE["booking"], "time": "19:00"}}
    get, _ = fixture_get(kereby_pages())
    with pytest.raises(SubmitStop, match="19:00"):
        jorato.prepare(kereby_listing, profile, MESSAGE, load_source("kereby")["submit"], get, today=date(2026, 11, 20))


def test_captcha_stops(kereby_listing):
    pages = kereby_pages()
    pages["kereby.dk/bolig/"] += '<script src="https://www.google.com/recaptcha/api.js"></script>'
    get, _ = fixture_get(pages)
    with pytest.raises(SubmitStop, match="captcha"):
        submit.prepare(kereby_listing, PROFILE, MESSAGE, load_source("kereby"), get=get)


def test_message_length_stops(kereby_listing):
    get, _ = fixture_get(kereby_pages())
    with pytest.raises(SubmitStop, match="501 tegn"):
        submit.prepare(kereby_listing, PROFILE, "x" * 501, load_source("kereby"), get=get)


def test_earliest_viewing_day():
    assert jorato.earliest_viewing_day(date(2026, 11, 18)) == date(2026, 11, 20)  # Wed -> Fri
    assert jorato.earliest_viewing_day(date(2026, 11, 19)) == date(2026, 11, 23)  # Thu -> Sat -> Mon
    assert jorato.starts_at_utc(date(2026, 7, 1), "17:00") == "2026-07-01T15:00:00.000Z"  # summer time


@pytest.mark.parametrize("status,body,ok", [
    (200, {"ok": True, "customerId": "c"}, True),
    (200, {"status": "success"}, True),
    (200, {"status": "failed", "errors": {"x": 1}}, False),
    (200, {"ok": False}, False),
    (500, {"message": "boom"}, False),
])
def test_send_interprets_response(status, body, ok):
    def post(url, **kw):
        return httpx.Response(status, json=body, request=httpx.Request("POST", url))

    prepared = submit.Prepared(flow="f", method="POST", url="https://example.invalid/x", json={"a": 1})
    result = submit.send(prepared, post=post)
    assert result.ok is ok and result.status == status


HEIM_LISTING = {"source": "heimstaden", "id": "9-447-11", "url": "https://www.heimstaden.dk/lejebolig/irisvej-21-4420-regstrup/",
                "address": "Irisvej 21", "available_from": "2026-11-30"}
HEIM_PROFILE = {"applicant": {**APPLICANT, "adults": 2, "kids": 1}}


def heim_get():
    return fixture_get({"heimstaden.dk/lejebolig/": (FIXTURES / "heimstaden" / "listing.html").read_text(encoding="utf-8")})[0]


def test_cf7_form(cej_listing):
    prepared = submit.prepare(HEIM_LISTING, HEIM_PROFILE, MESSAGE, load_source("heimstaden"), get=heim_get())
    assert prepared.url == "https://www.heimstaden.dk/wp-json/contact-form-7/v1/contact-forms/115/feedback"
    assert prepared.multipart and prepared.expect == {"status": "mail_sent"}
    f = prepared.form
    assert f["_wpcf7"] == "115" and f["_wpcf7_unit_tag"] == "wpcf7-f115-o1"
    assert f["rental"] == "9-447-11" and f["address"] == "Irisvej 21, 4420 Regstrup"  # hidden, kept as-is
    assert f["your-name"] == "Test Testesen" and f["your-email"] == "test@example.invalid"
    assert f["adults"] == "2" and f["kids"] == "1" and f["terms"] == "1"
    assert f["takeover_date"] == "2026-11-30"  # move_in_from: listing
    assert f["comments"] == MESSAGE
    assert not any("Testesen" in s for s in prepared.summary)


def test_cf7_takeover_date_rules():
    from agent.submit.fields import takeover_date as _takeover_date

    assert _takeover_date({"available_from": "2026-11-30"}, {"move_in_from": "listing"}) == "2026-11-30"
    assert _takeover_date({"available_from": "Ledig nu"}, {"move_in_from": "listing"}) == ""
    assert _takeover_date({"available_from": "2026-11-30"}, {"move_in_from": "2027-01-01"}) == "2027-01-01"
    assert _takeover_date({"available_from": "2027-02-01"}, {"move_in_from": "2027-01-01"}) == "2027-02-01"


def test_cf7_stops_when_profile_lacks_value():
    profile = {"applicant": {**APPLICANT}}  # no adults/kids
    with pytest.raises(SubmitStop, match="applicant.adults"):
        submit.prepare(HEIM_LISTING, profile, MESSAGE, load_source("heimstaden"), get=heim_get())


def test_cf7_stops_when_form_changed():
    page = (FIXTURES / "heimstaden" / "listing.html").read_text(encoding="utf-8").replace('name="kids"', 'name="children"')
    get, _ = fixture_get({"heimstaden.dk/lejebolig/": page})
    with pytest.raises(SubmitStop, match="mangler kids"):
        submit.prepare(HEIM_LISTING, HEIM_PROFILE, MESSAGE, load_source("heimstaden"), get=get)


@pytest.mark.parametrize("body,ok", [({"status": "mail_sent"}, True), ({"status": "validation_failed"}, False),
                                     ({"status": "spam"}, False)])
def test_send_multipart_with_expected_status(body, ok):
    seen = {}

    def post(url, **kw):
        seen.update(kw)
        return httpx.Response(200, json=body, request=httpx.Request("POST", url))

    prepared = submit.Prepared(flow="cf7_form", method="POST", url="https://x.invalid/f", form={"a": "1"},
                               multipart=True, expect={"status": "mail_sent"})
    assert submit.send(prepared, post=post).ok is ok
    assert seen["files"] == [("a", (None, "1"))] and "data" not in seen


FORM_PAGE = """<html><body>
<form id="search" method="get" action="/s"><input name="q"></form>
<form id="apply" method="post" action="/ansog" enctype="multipart/form-data">
  <input type="hidden" name="listing" value="L-7">
  <label for="n">Navn</label><input id="n" name="navn" required>
  <label>E-mail <input name="mail" type="email" required></label>
  <textarea name="besked" required></textarea>
  <input type="checkbox" name="samtykke" value="ja" required>
  <select name="kilde"><option value="web">Web</option></select>
  <button type="submit">Send</button>
</form></body></html>"""
FORM_LISTING = {"source": "x", "id": "L-7", "url": "https://udlejer.example/bolig/7", "available_from": "2027-01-01"}
FORM_CFG = {"flow": "form_post", "form_selector": "form#apply",
            "fields": {"navn": "{applicant.name}", "mail": "{applicant.email}", "besked": "{message}", "samtykke": "ja"},
            "expect_text": "Tak"}


def form_get(page=FORM_PAGE):
    return lambda url, **kw: SimpleNamespace(text=page)


def test_form_post_prepare():
    from agent.submit import form

    p = form.prepare(FORM_LISTING, PROFILE, MESSAGE, FORM_CFG, form_get())
    assert p.url == "https://udlejer.example/ansog" and p.multipart
    assert p.form == {"listing": "L-7", "navn": "Test Testesen", "mail": "test@example.invalid", "besked": MESSAGE, "samtykke": "ja"}
    assert p.expect_text == "Tak"


def test_form_post_stops_on_unmapped_required_and_get_forms():
    from agent.submit import form

    cfg = {**FORM_CFG, "fields": {k: v for k, v in FORM_CFG["fields"].items() if k != "samtykke"}}
    with pytest.raises(SubmitStop, match="samtykke"):
        form.prepare(FORM_LISTING, PROFILE, MESSAGE, cfg, form_get())
    with pytest.raises(SubmitStop, match="POST"):
        form.prepare(FORM_LISTING, PROFILE, MESSAGE, {**FORM_CFG, "form_selector": "form#search"}, form_get())


@pytest.mark.parametrize("cfg,match", [
    ({"form_selector": "", "fields": {"navn": "x"}}, "form_selector"),
    ({"form_selector": "form#apply", "fields": {}}, "ingen felter"),
    ({"form_selector": "form[", "fields": {"navn": "x"}}, "ugyldig CSS-selector"),
])
def test_form_post_stops_on_incomplete_adapter(cfg, match):
    from agent.submit import form

    with pytest.raises(SubmitStop, match=match):
        form.prepare(FORM_LISTING, PROFILE, MESSAGE, {"flow": "form_post", **cfg}, form_get())


def test_form_post_stops_on_captcha_before_anything_else():
    from agent.submit import form

    page = FORM_PAGE.replace("</form>", '<div class="g-recaptcha" data-sitekey="x"></div></form>')
    with pytest.raises(SubmitStop, match="captcha"):
        form.prepare(FORM_LISTING, PROFILE, MESSAGE, {"flow": "form_post", "form_selector": "", "fields": {}}, form_get(page))


@pytest.mark.parametrize("status,text,ok", [(200, "Tak for din henvendelse", True), (200, "Fejl", False), (500, "Tak", False)])
def test_send_expect_text(status, text, ok):
    post = lambda url, **kw: httpx.Response(status, text=text, request=httpx.Request("POST", url))
    p = submit.Prepared(flow="form_post", method="POST", url="https://x.invalid/a", form={"a": "1"}, expect_text="Tak")
    assert submit.send(p, post=post).ok is ok


def test_free_viewing_day_skips_taken_and_weekends():
    from datetime import date

    fri = date(2026, 11, 18)  # Wed + 2 days = Fri
    assert jorato.free_viewing_day(fri, "17:00", set()) == date(2026, 11, 20)
    taken = {jorato.starts_at_utc(date(2026, 11, 20), "17:00")}
    assert jorato.free_viewing_day(fri, "17:00", taken) == date(2026, 11, 23)  # skips the weekend
    every = {jorato.starts_at_utc(date(2026, 11, 20) + __import__("datetime").timedelta(days=i), "17:00") for i in range(40)}
    with pytest.raises(SubmitStop, match="ingen ledig fremvisning"):
        jorato.free_viewing_day(fri, "17:00", every)


def test_jorato_prepare_avoids_taken_slot(kereby_listing):
    from datetime import date

    get, _ = fixture_get(kereby_pages())
    taken = {jorato.starts_at_utc(date(2026, 11, 23), "17:00")}
    p = jorato.prepare(kereby_listing, PROFILE, MESSAGE, load_source("kereby")["submit"], get, today=date(2026, 11, 20), taken=taken)
    assert p.viewing_at == "2026-11-24T16:00:00.000Z" and p.json["booking_time"].startswith("tirsdag den 24. november")
