"""Push notifications via ntfy (https://ntfy.sh). Set NTFY_TOPIC; NTFY_SERVER and NTFY_TOKEN are optional.

NTFY_TOKEN is an access token from a (free) ntfy account. Without it ntfy.sh counts its daily
message quota per IP address, and GitHub's and Cloudflare's addresses are shared with many others.
"""

from __future__ import annotations

import os
from collections.abc import Callable
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx


def push(
    title: str,
    message: str,
    *,
    click: str | None = None,
    tags: list[str] | None = None,
    priority: int = 3,
    actions: list[dict[str, Any]] | None = None,
) -> None:
    topic = os.environ.get("NTFY_TOPIC")
    payload: dict[str, Any] = {"topic": topic, "title": title, "message": message, "priority": priority}
    if click:
        payload["click"] = click
    if tags:
        payload["tags"] = tags
    if actions:
        payload["actions"] = actions  # e.g. the "Send ansøgning" button (agent/applylink.py)
    if not topic:
        print(f"[push skipped, no NTFY_TOPIC]\n{title}\n{message}\n")
        return
    # JSON publishing keeps Danish characters intact (header-based publishing does not).
    token = os.environ.get("NTFY_TOKEN")
    headers = {"Authorization": f"Bearer {token}"} if token else None
    resp = httpx.post(os.environ.get("NTFY_SERVER", "https://ntfy.sh"), json=payload, headers=headers, timeout=15)
    resp.raise_for_status()


# Local time zone per profile country. Must match worker/src/notifyRules.ts (TIMEZONES).
TIMEZONES = {"dk": "Europe/Copenhagen", "se": "Europe/Stockholm", "no": "Europe/Oslo",
             "fi": "Europe/Helsinki", "de": "Europe/Berlin"}

# Push kinds the user can turn off under Settings → Notifications. Everything else is always
# sent, because it either needs the user (apply yourself, stopped) or reports a failure.
OPTIONAL = {"submitted": "on_submitted", "skipped": "on_skipped"}


def _minutes(hhmm: Any) -> int | None:
    parts = str(hhmm or "").split(":")
    if len(parts) != 2 or not all(p.isdigit() for p in parts):
        return None
    return int(parts[0]) * 60 + int(parts[1])


def is_quiet(quiet: dict[str, Any] | None, country: str | None, now: datetime) -> bool:
    """True inside the quiet window, which may run past midnight (e.g. 22:00–07:00)."""
    if not quiet or not quiet.get("enabled"):
        return False
    start, end = _minutes(quiet.get("start")), _minutes(quiet.get("end"))
    if start is None or end is None or start == end:
        return False
    local = now.astimezone(ZoneInfo(TIMEZONES.get(country or "", TIMEZONES["dk"])))
    t = local.hour * 60 + local.minute
    return start <= t < end if start < end else t >= start or t < end


def with_preferences(push: Callable[..., None], notify_cfg: dict[str, Any], country: str | None,
                     now: Callable[[], datetime]) -> Callable[..., None]:
    """Applies the user's notification settings to every push from one run.

    A push may carry kind="submitted"/"skipped"; those can be turned off. In quiet hours a
    push is still sent, but with priority 2 (no sound or vibration)."""

    def send(title: str, message: str, *, kind: str | None = None, **kw: Any) -> None:
        key = OPTIONAL.get(kind or "")
        if key and notify_cfg.get(key) is False:
            return
        if is_quiet(notify_cfg.get("quiet_hours"), country, now()):
            kw["priority"] = min(int(kw.get("priority", 3)), 2)
        push(title, message, **kw)

    return send
