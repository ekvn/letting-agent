"""Deterministic hard filters. No LLM involved: a failing rule stops the run."""

from __future__ import annotations

import re
from typing import Any


def _zip_matches(zip_code: str | None, patterns: list[str]) -> bool:
    # Swedish postcodes are often written "123 45".
    code = "".join(str(zip_code or "").split())
    if not code.isdigit():
        return False
    z = int(code)
    for pattern in patterns:
        p = str(pattern).strip()
        if "-" in p:
            lo, hi = (int(x) for x in p.split("-", 1))
            if lo <= z <= hi:
                return True
        elif p.isdigit() and int(p) == z:
            return True
    return False


def _area_matches(listing: dict[str, Any], areas: list[str]) -> bool:
    # Whole words only, so "København N" does not match "København NV".
    haystack = " ".join(str(listing.get(k) or "") for k in ("city", "address")).casefold()
    return any(
        re.search(rf"(?<!\w){re.escape(str(a).strip().casefold())}(?!\w)", haystack)
        for a in areas
        if str(a).strip()
    )


def _num(listing: dict[str, Any], key: str) -> float | None:
    value = listing.get(key)
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def check(listing: dict[str, Any], search: dict[str, Any], final: bool = True) -> list[str]:
    """Returns the reasons the listing fails the hard filters (empty list = pass).

    With final=True, a rule whose value is missing counts as failed: the agent
    never applies to something it could not check. The first pass, before the
    listing page is read, uses final=False so a value that only the listing page
    has (e.g. rent on Capital Bolig) is not rejected too early.
    """
    reasons: list[str] = []

    if not listing.get("open", False):
        reasons.append("annoncen er ikke åben for henvendelser")

    zip_codes = search.get("zip_codes") or []
    areas = search.get("areas") or []
    if (zip_codes or areas) and not (
        _zip_matches(listing.get("zip"), zip_codes) or _area_matches(listing, areas)
    ):
        where = " ".join(x for x in (listing.get("zip"), listing.get("city")) if x) or "ukendt"
        reasons.append(f"område ({where}) er ikke på listen")

    bounds = [
        ("m2", "min_m2", "max_m2", "m²"),
        ("rooms", "min_rooms", "max_rooms", "værelser"),
        ("rent", "min_rent", "max_rent", "husleje"),
    ]
    for key, min_key, max_key, label in bounds:
        lo, hi = search.get(min_key), search.get(max_key)
        if lo is None and hi is None:
            continue
        value = _num(listing, key)
        if value is None:
            if final:
                reasons.append(f"{label} mangler i annoncen")
            continue
        if lo is not None and value < lo:
            reasons.append(f"{label} {value:g} er under {lo:g}")
        if hi is not None and value > hi:
            reasons.append(f"{label} {value:g} er over {hi:g}")

    # Rent alone above the total limit can be rejected before the detail page is fetched.
    max_total = search.get("max_total_rent")
    rent = _num(listing, "rent")
    if max_total is not None and rent is not None and rent > max_total:
        reasons.append(f"husleje {rent:g} er over {max_total:g} (inkl. aconto)")

    return reasons


def total_rent(listing: dict[str, Any]) -> float | None:
    rent, utilities = _num(listing, "rent"), _num(listing, "utilities")
    return None if rent is None or utilities is None else rent + utilities


def check_total(listing: dict[str, Any], search: dict[str, Any]) -> list[str]:
    """Second pass after the detail page is merged in: rent + aconto (utilities).

    Missing aconto fails, like any other value the agent could not check.
    """
    max_total = search.get("max_total_rent")
    if max_total is None:
        return []
    total = total_rent(listing)
    if total is None and listing.get("utilities_direct"):
        return ["varme og vand betales direkte til forsyningen, så den samlede husleje kendes ikke"]
    if total is None:
        return ["aconto mangler, så den samlede husleje kan ikke tjekkes"]
    if total > max_total:
        return [f"samlet husleje {total:g} (inkl. aconto) er over {max_total:g}"]
    return []
