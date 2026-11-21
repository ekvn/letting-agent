"""Generic HTML form: post the listing page's own form to its action URL.

    submit:
      mode: http
      flow: form_post
      form_selector: "form#apply"          # CSS selector for the form on the listing page
      fields:                              # values only from the profile/listing/message
        name: "{applicant.name}"
        email: "{applicant.email}"
        consent: "1"
      ok_status: [200, 302]                # optional, default any 2xx
      expect_text: "Tak for din"           # optional regex the response must contain

Hidden inputs are kept as they are. If a mapped field is missing, or a required
field is not mapped, the run stops: the form has changed and needs a look.
"""

from __future__ import annotations

from typing import Any, Callable
from urllib.parse import urljoin

import httpx

from . import Prepared, SubmitStop, check_captcha
from .fields import render, values_for


def describe(form: Any) -> list[dict[str, Any]]:
    """Fields of a BeautifulSoup <form>, for checks and for the LLM fallback."""
    out = []
    for el in form.select("input[name], select[name], textarea[name]"):
        typ = (el.get("type") or el.name).lower()
        if typ in ("submit", "button", "image", "reset", "file"):
            continue
        label = ""
        if el.get("id"):
            lab = form.find("label", attrs={"for": el["id"]})
            label = lab.get_text(" ", strip=True) if lab else ""
        if not label and el.find_parent("label"):
            label = el.find_parent("label").get_text(" ", strip=True)
        out.append({
            "name": el["name"],
            "type": typ,
            "required": el.has_attr("required") or el.get("aria-required") == "true",
            "label": (label or el.get("placeholder") or el.get("aria-label") or "")[:120],
            "value": el.get("value", "") if typ in ("hidden", "checkbox", "radio") else "",
            "options": [o.get("value", o.get_text(strip=True)) for o in el.find_all("option")][:20]
            if el.name == "select" else [],
        })
    return out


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
    selector = str(cfg.get("form_selector") or "").strip()
    if not selector:
        raise SubmitStop("adapteren angiver ikke, hvilken formular der skal udfyldes (form_selector); "
                         "ret den under Hjemmesider eller vælg kun push")
    if not cfg.get("fields"):
        raise SubmitStop("adapteren har ingen felter at udfylde; ret den under Hjemmesider eller vælg kun push")
    from soupsieve import SelectorSyntaxError

    try:
        form = BeautifulSoup(page, "html.parser").select_one(selector)
    except SelectorSyntaxError as exc:
        raise SubmitStop(f"ugyldig CSS-selector for formularen ({selector!r}): {exc}") from exc
    if form is None:
        raise SubmitStop(f"formularen {selector} findes ikke på annoncesiden")
    if (form.get("method") or "get").lower() != "post":
        raise SubmitStop("formularen sendes ikke med POST")

    fields = describe(form)
    names = {f["name"] for f in fields}
    hidden = {f["name"]: f["value"] for f in fields if f["type"] == "hidden"}
    mapped = cfg.get("fields") or {}
    gone = sorted(n for n in mapped if n not in names)
    if gone:
        raise SubmitStop(f"formularen har ændret sig: mangler {', '.join(gone)}")
    unmapped = sorted(f["name"] for f in fields if f["required"] and f["name"] not in mapped and f["name"] not in hidden)
    if unmapped:
        raise SubmitStop(f"formularen har påkrævede felter uden værdi: {', '.join(unmapped)}")

    values = values_for(listing, profile, message)
    filled = {name: render(str(template), values) for name, template in mapped.items()}
    url = urljoin(listing["url"], form.get("action") or listing["url"])
    multipart = "multipart" in (form.get("enctype") or "").lower() or cfg.get("encoding") == "multipart"
    return Prepared(
        flow="form_post",
        method="POST",
        url=url,
        headers={"Referer": listing["url"]},
        form={**hidden, **filled},
        multipart=multipart,
        ok_status=cfg.get("ok_status"),
        expect_text=cfg.get("expect_text"),
        summary=[
            f"POST {url} ({'multipart' if multipart else 'urlencoded'})",
            "Felter: " + ", ".join(f"{k} ← {mapped[k]}" for k in mapped),
            f"Besked: din tekst ({len(message)} tegn)",
        ],
    )
