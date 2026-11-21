"""boligio (e.g. CEJ): the contact wizard ends in one form POST. See notes/cej.md."""

from __future__ import annotations

import json
from typing import Any, Callable

import httpx

from ..detail import extract_embedded_json
from . import Prepared, SubmitStop, check_captcha

HOUSEHOLDS = {"single", "family", "couple", "group"}
OCCUPATIONS = {"employed", "student", "unemployed", "retired"}
DETAILS = ("children", "pets", "shareable", "parking")


def _compact(value: Any) -> str:
    # Same shape as JSON.stringify in the browser.
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def prepare(
    listing: dict[str, Any],
    profile: dict[str, Any],
    message: str,
    cfg: dict[str, Any],
    get: Callable[..., httpx.Response],
) -> Prepared:
    page = get(listing["url"]).text
    check_captcha(page, listing["url"])

    # Re-check on the live page that the listing still accepts applications.
    ctx = extract_embedded_json(page, "window.__remixContext = ")
    residence = ctx.get("state", {}).get("loaderData", {}).get("routes/residences/residence") or {}
    if residence.get("id") != listing["id"]:
        raise SubmitStop("annoncesiden matcher ikke annoncen (id)")
    if residence.get("status") != "available" or residence.get("disableLeads") or residence.get("statusDescriptor"):
        raise SubmitStop("annoncen er ikke længere åben for henvendelser")

    a = profile.get("applicant") or {}
    missing = [k for k in ("name", "email", "phone", "birth_date") if not a.get(k)]
    if missing:
        raise SubmitStop(f"profilen mangler: {', '.join(missing)}")
    household, occupation = a.get("household"), a.get("occupation")
    if household not in HOUSEHOLDS or occupation not in OCCUPATIONS:
        raise SubmitStop("profilen skal have household og occupation med en af CEJ's værdier")

    form = {
        "metadata": _compact({"subject": "residence", "subjectId": listing["id"],
                              "subjectName": residence.get("name") or listing.get("title") or ""}),
        "message": _compact(message),
        "customerDetails": _compact({"name": a["name"], "email": a["email"], "phone": str(a["phone"])}),
        "birthDate": str(a["birth_date"]),
        "type": household,
        "occupation": occupation,
    }
    for key in DETAILS:
        if a.get(key):
            form[f"details.{key}"] = key

    chosen = [k for k in DETAILS if a.get(k)]
    return Prepared(
        flow="boligio_contact",
        method="POST",
        url=cfg["url"],
        headers={"Accept": "*/*", "Origin": "https://udlejning.cej.dk"},
        form=form,
        summary=[
            f"POST {cfg['url']}",
            "Navn, e-mail, telefon og fødselsdato fra profilen",
            f"Husstand: {household} · beskæftigelse: {occupation}"
            + (f" · {', '.join(chosen)}" if chosen else ""),
            f"Besked: din tekst ({len(message)} tegn)",
        ],
    )
