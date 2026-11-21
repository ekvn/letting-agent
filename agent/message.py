"""Fills the user's own application text. The LLM never writes or edits it.

There can be several templates. The message setting is either one text (the
default) or {"templates": [{"name": ..., "text": ...}, ...]}, where the first is
the default. The profile's `message_rules` pick another template for some listings:

    message_rules:
      - {template: kort, sources: [kereby]}            # Kereby allows 500 characters
      - {template: familie, min_rooms: 4}
      - {template: city, zip_codes: ["1000-1499"]}

The first rule whose conditions all hold wins; no match (or a rule naming a
template that does not exist) uses the default.
"""

from __future__ import annotations

import re
from datetime import date
from typing import Any

from .filters import _zip_matches

MONTHS_DA = [
    "januar", "februar", "marts", "april", "maj", "juni",
    "juli", "august", "september", "oktober", "november", "december",
]
PLACEHOLDER = re.compile(r"\{([^{}\s]+)\}")


def format_date_da(value: str | None) -> str:
    if not value:
        return "efter aftale"
    try:
        d = date.fromisoformat(value[:10])
    except ValueError:
        return value
    return f"{d.day}. {MONTHS_DA[d.month - 1]} {d.year}"


def values_for(listing: dict[str, Any]) -> dict[str, str]:
    return {
        "adresse": listing.get("address") or listing.get("title") or "",
        "udlejer": listing.get("landlord") or listing.get("source") or "",
        "område": listing.get("city") or listing.get("zip") or "",
        "indflytning": format_date_da(listing.get("available_from")),
    }


def render(template: str, listing: dict[str, Any]) -> str:
    """Replaces {adresse}, {udlejer}, {område} and {indflytning}.

    An unknown placeholder raises, so a typo in the template is caught before
    anything is sent instead of reaching the landlord as "{adrese}".
    """
    values = values_for(listing)
    unknown = sorted({m for m in PLACEHOLDER.findall(template) if m not in values})
    if unknown:
        raise ValueError(f"unknown placeholder(s) in message template: {', '.join(unknown)}")
    return PLACEHOLDER.sub(lambda m: values[m.group(1)], template).strip()


DEFAULT_NAME = "standard"


def templates_from(value: Any) -> list[dict[str, str]]:
    """[{"name", "text"}, ...] from a message setting; the first is the default."""
    if isinstance(value, str):
        return [{"name": DEFAULT_NAME, "text": value}] if value.strip() else []
    if isinstance(value, dict):
        out = []
        for t in value.get("templates") or []:
            if isinstance(t, dict) and str(t.get("text") or "").strip():
                out.append({"name": str(t.get("name") or DEFAULT_NAME).strip(), "text": str(t["text"])})
        return out
    return []


def rule_matches(rule: dict[str, Any], listing: dict[str, Any]) -> bool:
    """All conditions in the rule must hold. A rule without conditions never matches."""
    checks = []
    if rule.get("sources"):
        checks.append(listing.get("source") in rule["sources"])
    if rule.get("zip_codes"):
        checks.append(_zip_matches(listing.get("zip"), [str(z) for z in rule["zip_codes"]]))
    rooms = listing.get("rooms")
    for key, ok in (("min_rooms", lambda r, v: r >= v), ("max_rooms", lambda r, v: r <= v)):
        if rule.get(key) is not None:
            checks.append(isinstance(rooms, (int, float)) and ok(rooms, rule[key]))
    return bool(checks) and all(checks)


def choose(value: Any, rules: list[dict[str, Any]] | None, listing: dict[str, Any]) -> tuple[str, str]:
    """(template name, template text) for this listing."""
    templates = templates_from(value)
    if not templates:
        raise ValueError("der er ingen ansøgningstekst")
    by_name = {t["name"]: t for t in templates}
    for rule in rules or []:
        if isinstance(rule, dict) and rule.get("template") in by_name and rule_matches(rule, listing):
            return rule["template"], by_name[rule["template"]]["text"]
    return templates[0]["name"], templates[0]["text"]


def default_text(value: Any) -> str:
    templates = templates_from(value)
    return templates[0]["text"] if templates else ""
