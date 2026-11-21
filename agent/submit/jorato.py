"""Jorato on WordPress (e.g. Kereby): "Book fremvisning". See notes/kereby.md."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Callable
from zoneinfo import ZoneInfo

import httpx

from ..detail import extract_embedded_json
from . import Prepared, SubmitStop, check_captcha

CPH = ZoneInfo("Europe/Copenhagen")
WEEKDAYS_DA = ["mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"]
MONTHS_DA = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august",
             "september", "oktober", "november", "december"]


MAX_WEEKDAYS_AHEAD = 15


def earliest_viewing_day(today: date, min_days_ahead: int = 2) -> date:
    """First weekday at least `min_days_ahead` days out (the booking calendar's rule)."""
    day = today + timedelta(days=min_days_ahead)
    while day.weekday() >= 5:
        day += timedelta(days=1)
    return day


def free_viewing_day(today: date, slot: str, taken: frozenset[str] | set[str]) -> date:
    """Earliest weekday whose slot is not already booked, so two viewings never clash."""
    day = earliest_viewing_day(today)
    for _ in range(MAX_WEEKDAYS_AHEAD):
        if starts_at_utc(day, slot) not in taken:
            return day
        day += timedelta(days=1)
        while day.weekday() >= 5:
            day += timedelta(days=1)
    raise SubmitStop(f"ingen ledig fremvisning kl. {slot} de næste {MAX_WEEKDAYS_AHEAD} hverdage")


def booking_time_da(day: date, slot: str) -> str:
    # Matches the site: toLocaleDateString('da-DK', {weekday, year, month: 'long', day}) + ', kl. ' + slot
    return f"{WEEKDAYS_DA[day.weekday()]} den {day.day}. {MONTHS_DA[day.month - 1]} {day.year}, kl. {slot}"


def starts_at_utc(day: date, slot: str) -> str:
    hour, minute = (int(x) for x in slot.split(":"))
    local = datetime.combine(day, time(hour, minute), tzinfo=CPH)
    return local.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def _parse_dmy(value: str) -> date | None:
    try:
        d, m, y = (int(x) for x in value.split("/"))
        return date(y, m, d)
    except (ValueError, AttributeError):
        return None


def answer_screening(questions: list[dict[str, Any]], profile: dict[str, Any]) -> list[dict[str, Any]]:
    """Confirms each screening question from the profile's rules, or stops.

    The form only accepts all-true answers, so these are confirmations made on
    the applicant's behalf: an unknown or unmet one stops the run.
    """
    rules = (profile.get("booking") or {}).get("confirmations") or {}
    move_in_from = (profile.get("applicant") or {}).get("move_in_from")
    answers = []
    for q in questions:
        question = q.get("question") if isinstance(q.get("question"), dict) else q
        qid = question.get("id") or q.get("id") or ""
        text = question.get("questionTemplateDanish") or question.get("questionTemplateEnglish") or qid
        parameter = str(q.get("parameter") or question.get("parameter") or "")
        text = text.replace("{Parameter}", parameter)
        rule = rules.get(qid)
        if rule is True:
            pass
        elif rule == "household_size":
            # e.g. max_occupants: confirm only if adults + kids fits the landlord's number
            a = profile.get("applicant") or {}
            try:
                size, limit = int(a.get("adults")) + int(a.get("kids", 0)), int(parameter)
            except (TypeError, ValueError):
                raise SubmitStop(f"kan ikke bekræfte \"{text}\": antal voksne/børn eller tallet mangler") from None
            if size > limit:
                raise SubmitStop(f"kan ikke bekræfte \"{text}\": husstanden er {size} personer")
        elif rule == "move_in_from":
            if move_in_from != "listing":
                asked = _parse_dmy(parameter)
                try:
                    earliest = date.fromisoformat(str(move_in_from))
                except ValueError:
                    raise SubmitStop(f"kan ikke bekræfte \"{text}\": applicant.move_in_from mangler") from None
                if asked is None or asked < earliest:
                    raise SubmitStop(f"kan ikke bekræfte \"{text}\" (tidligst {earliest.isoformat()})")
        else:
            raise SubmitStop(f"ukendt eller ikke godkendt spørgsmål: \"{text}\" ({qid})")
        answers.append({"questionId": qid, "answer": True, "text": text})
    return answers


def prepare(
    listing: dict[str, Any],
    profile: dict[str, Any],
    message: str,
    cfg: dict[str, Any],
    get: Callable[..., httpx.Response],
    today: date | None = None,
    taken: frozenset[str] | set[str] = frozenset(),
) -> Prepared:
    page = get(listing["url"]).text
    check_captcha(page, listing["url"])
    site = extract_embedded_json(page, cfg.get("config_marker", "joratoTemplatesCaseDetail = "))
    ctx = site.get("bookingContext") or {}
    if str(ctx.get("caseId")) != str(listing["id"]):
        raise SubmitStop("annoncesiden matcher ikke annoncen (caseId)")
    if not ctx.get("available", False):
        raise SubmitStop("annoncen er ikke længere ledig")
    booking_url, screening_url, nonce = site.get("bookingRestUrl"), site.get("bookingScreeningUrl"), site.get("restNonce")
    if not booking_url or not nonce:
        raise SubmitStop("booking-formularen mangler på siden (url eller nonce)")

    booking = profile.get("booking") or {}
    slot = str(booking.get("time", "17:00"))
    if slot not in (site.get("timeSlots") or []):
        raise SubmitStop(f"tidspunktet {slot} kan ikke vælges (mulige: {', '.join(site.get('timeSlots') or [])})")
    if booking.get("day", "earliest") != "earliest":
        raise SubmitStop(f"booking.day={booking.get('day')!r} er ikke understøttet endnu")
    day = free_viewing_day(today or datetime.now(CPH).date(), slot, taken)

    questions: list[dict[str, Any]] = []
    if screening_url:
        resp = get(screening_url, params={"case_id": ctx["caseId"]},
                   headers={"Accept": "application/json", "X-WP-Nonce": nonce})
        data = resp.json()
        questions = data.get("questions", data) if isinstance(data, dict) else data
        if not isinstance(questions, list):
            questions = []
    answers = answer_screening(questions, profile)

    a = profile.get("applicant") or {}
    missing = [k for k in ("name", "email", "phone") if not a.get(k)]
    if missing:
        raise SubmitStop(f"profilen mangler: {', '.join(missing)}")
    language = a.get("language", "danish")
    payload = {
        "case_id": ctx["caseId"],
        "name": a["name"],
        "email": a["email"],
        "phoneNumber": str(a["phone"]),
        "phoneExtension": str(a.get("phone_extension", "45")),
        "note": message,
        "communicationLanguage": "english" if language == "english" else "danish",
        "startsAt": starts_at_utc(day, slot),
        "booking_time": booking_time_da(day, slot),
        "message": message,
        "screeningAnswers": [{"questionId": x["questionId"], "answer": True} for x in answers],
        "website": "",  # honeypot: must stay empty
    }
    return Prepared(
        flow="jorato_booking",
        method="POST",
        url=booking_url,
        headers={"Content-Type": "application/json", "Accept": "application/json", "X-WP-Nonce": nonce},
        json=payload,
        viewing_at=payload["startsAt"],
        summary=[
            f"POST {booking_url}",
            f"Fremvisning: {payload['booking_time']}",
            "Navn, e-mail og telefon fra profilen",
            *(f"Bekræfter: {x['text']}" for x in answers),
            f"Besked: din tekst ({len(message)} tegn)",
        ],
    )
