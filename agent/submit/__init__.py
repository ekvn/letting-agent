"""Submitting applications through the landlord's own form.

Each platform has a flow (`prepare`) that reads the listing page, applies the
profile's rules and returns the exact request it would send. `send` performs it.
Dry-run stops after `prepare`: the request is shown, never sent.

All form values come from the profile and the user's own message text. LLM
output is never put into a request.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Callable

import httpx

from ..detail import USER_AGENT

CAPTCHA_MARKERS = re.compile(
    r"(g-recaptcha|recaptcha/api\.js|hcaptcha\.com|challenges\.cloudflare\.com/turnstile|cf-turnstile|friendlycaptcha)",
    re.IGNORECASE,
)


class SubmitStop(Exception):
    """The agent must not submit this listing automatically (captcha, unknown
    question, closed for applications, ...). The run stops and a push is sent."""


@dataclass
class Prepared:
    flow: str
    method: str
    url: str
    headers: dict[str, str] = field(default_factory=dict)
    form: dict[str, str] | None = None
    json: Any = None
    multipart: bool = False
    # Fields the JSON response must have for the submission to count as sent.
    expect: dict[str, Any] | None = None
    # Plain HTML forms: accepted status codes and a regex the response body must match.
    ok_status: list[int] | None = None
    expect_text: str | None = None
    # Booked viewing time (UTC ISO) for flows that book one; reserved in claim so viewings never clash.
    viewing_at: str | None = None
    # Human-readable lines for the push and the log. Never contains personal data.
    summary: list[str] = field(default_factory=list)


@dataclass
class SubmitResult:
    ok: bool
    status: int | None
    detail: str


def check_captcha(page: str, url: str) -> None:
    match = CAPTCHA_MARKERS.search(page)
    if match:
        raise SubmitStop(f"captcha fundet på siden ({match.group(1)}): {url}")


def prepare(
    listing: dict[str, Any],
    profile: dict[str, Any],
    message: str,
    source_cfg: dict[str, Any],
    get: Callable[..., httpx.Response],
    taken: frozenset[str] | set[str] = frozenset(),
) -> Prepared:
    """`taken`: viewing times already booked (UTC ISO), which booking flows must avoid."""
    from . import boligio, cf7, form, jorato

    flows = {"boligio_contact": boligio.prepare, "jorato_booking": jorato.prepare, "cf7_form": cf7.prepare,
             "form_post": form.prepare}
    submit_cfg = source_cfg.get("submit") or {}
    flow = submit_cfg.get("flow")
    if flow not in flows:
        raise SubmitStop(f"ingen afsendelses-flow for {listing['source']} ({flow!r})")
    limit = submit_cfg.get("max_message_length")
    if limit and len(message) > limit:
        raise SubmitStop(f"ansøgningsteksten er {len(message)} tegn; {listing['source']} tillader højst {limit}")
    if flow == "jorato_booking":
        return jorato.prepare(listing, profile, message, submit_cfg, get, taken=taken)
    return flows[flow](listing, profile, message, submit_cfg, get)


def http_get(url: str, **kwargs: Any) -> httpx.Response:
    headers = {"User-Agent": USER_AGENT, **kwargs.pop("headers", {})}
    resp = httpx.get(url, headers=headers, timeout=20, follow_redirects=True, **kwargs)
    resp.raise_for_status()
    return resp


def send(prepared: Prepared, post: Callable[..., httpx.Response] | None = None) -> SubmitResult:
    post = post or httpx.post
    headers = {"User-Agent": USER_AGENT, **prepared.headers}
    try:
        if prepared.multipart:
            files = [(k, (None, str(v))) for k, v in (prepared.form or {}).items()]
            resp = post(prepared.url, headers=headers, files=files, timeout=30)
        else:
            resp = post(prepared.url, headers=headers, data=prepared.form, json=prepared.json, timeout=30)
    except httpx.HTTPError as exc:
        return SubmitResult(False, None, f"{type(exc).__name__}: {exc}")
    body = resp.text[:500]
    if prepared.ok_status is not None or prepared.expect_text is not None:
        ok = resp.status_code in prepared.ok_status if prepared.ok_status else 200 <= resp.status_code < 300
        if ok and prepared.expect_text:
            ok = re.search(prepared.expect_text, resp.text) is not None
        return SubmitResult(ok, resp.status_code, body)
    if not 200 <= resp.status_code < 300:
        return SubmitResult(False, resp.status_code, body)
    try:
        data = resp.json()
    except ValueError:
        data = None
    if prepared.expect is not None:
        ok = isinstance(data, dict) and all(data.get(k) == v for k, v in prepared.expect.items())
        return SubmitResult(ok, resp.status_code, body)
    # boligio answers {"status": "success"|"failed"}, Jorato {"ok": true}.
    if isinstance(data, dict) and (data.get("status") == "failed" or data.get("ok") is False or data.get("errors")):
        return SubmitResult(False, resp.status_code, body)
    return SubmitResult(True, resp.status_code, body)
