"""Contact Form 7 (WordPress), e.g. Heimstaden's "Få en fremvisning".

The form on the listing page is read live: its hidden fields (form id, unit tag,
rental number, address) are kept as they are, and only the fields mapped in the
source YAML are filled, from the profile and the user's message. If the form has
changed (a mapped field is gone, or a new required field appeared), the run stops.
"""

from __future__ import annotations

from typing import Any, Callable
from urllib.parse import urljoin

import httpx

from . import Prepared, SubmitStop, check_captcha
from .fields import render, values_for

def prepare(
    listing: dict[str, Any],
    profile: dict[str, Any],
    message: str,
    cfg: dict[str, Any],
    get: Callable[..., httpx.Response],
) -> Prepared:
    from bs4 import BeautifulSoup

    page = get(listing["url"]).text
    check_captcha(page, listing["url"])
    if not str(cfg.get("form_id") or "").strip():
        raise SubmitStop("adapteren angiver ikke formularens id (form_id); ret den under Hjemmesider eller vælg kun push")
    form = BeautifulSoup(page, "html.parser").find("form", id=str(cfg["form_id"]).strip())
    if form is None:
        raise SubmitStop(f"formularen #{cfg['form_id']} findes ikke på annoncesiden")

    hidden = {el["name"]: el.get("value", "") for el in form.select("input[type=hidden][name]")}
    form_id = hidden.get("_wpcf7")
    if not form_id or not hidden.get("_wpcf7_unit_tag"):
        raise SubmitStop("formularen mangler Contact Form 7-felterne")

    names = {el["name"] for el in form.select("[name]")}
    mapped = cfg.get("fields") or {}
    gone = sorted(n for n in mapped if n not in names)
    if gone:
        raise SubmitStop(f"formularen har ændret sig: mangler {', '.join(gone)}")
    required = {el["name"] for el in form.select("[name][aria-required=true]")}
    unmapped = sorted(required - set(mapped) - set(hidden))
    if unmapped:
        raise SubmitStop(f"formularen har nye påkrævede felter: {', '.join(unmapped)}")

    values = values_for(listing, profile, message)
    filled = {name: render(str(template), values) for name, template in mapped.items()}

    url = urljoin(listing["url"], f"/wp-json/contact-form-7/v1/contact-forms/{form_id}/feedback")
    takeover = filled.get("takeover_date")
    return Prepared(
        flow="cf7_form",
        method="POST",
        url=url,
        headers={"Accept": "application/json", "Referer": listing["url"]},
        form={**hidden, **filled},
        multipart=True,
        expect={"status": cfg.get("success_status", "mail_sent")},
        summary=[
            f"POST {url}",
            f"Lejemål: {hidden.get('rental') or listing['id']} ({hidden.get('address') or listing.get('address')})",
            "Navn, telefon og e-mail fra profilen; antal voksne og børn fra profilen",
            f"Ønsket overtagelse: {takeover}" if takeover else "Ønsket overtagelse: ikke angivet",
            f"Besked: din tekst ({len(message)} tegn)",
        ],
    )

