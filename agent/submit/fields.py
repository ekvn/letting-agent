"""Values for form fields. Only from the profile, the listing and the user's message:
templates like "{applicant.name}" are filled here, never by an LLM."""

from __future__ import annotations

import re
from typing import Any

from . import SubmitStop

PLACEHOLDER = re.compile(r"\{([a-z_]+(?:\.[a-z_]+)?)\}")

# What a form field may be filled with (also the only choices the LLM fallback gets).
SOURCES = [
    "applicant.name", "applicant.email", "applicant.phone", "applicant.birth_date",
    "applicant.adults", "applicant.kids", "message", "takeover_date", "listing.id", "listing.address",
]


def takeover_date(listing: dict[str, Any], applicant: dict[str, Any]) -> str:
    """The listing's own date when move_in_from is "listing"; else the later of the two."""
    listed = str(listing.get("available_from") or "")
    listed = listed if re.fullmatch(r"\d{4}-\d{2}-\d{2}", listed) else ""
    wanted = applicant.get("move_in_from")
    if wanted in (None, "", "listing"):
        return listed
    wanted = str(wanted)
    return max(wanted, listed) if listed else wanted


def values_for(listing: dict[str, Any], profile: dict[str, Any], message: str) -> dict[str, Any]:
    applicant = profile.get("applicant") or {}
    values: dict[str, Any] = {f"applicant.{k}": v for k, v in applicant.items()}
    values.update({f"listing.{k}": v for k, v in listing.items() if not isinstance(v, (list, dict))})
    values["message"] = message
    # Optional on most forms: a single space passes render() and is stripped to "".
    values["takeover_date"] = takeover_date(listing, applicant) or " "
    return values


def render(template: str, values: dict[str, Any]) -> str:
    def repl(m: re.Match[str]) -> str:
        key = m.group(1)
        if key not in values:
            raise SubmitStop(f"ukendt pladsholder {{{key}}} i adapteren")
        if values[key] in (None, ""):
            raise SubmitStop(f"profilen mangler {key}")
        return str(values[key])

    return PLACEHOLDER.sub(repl, template).strip()
