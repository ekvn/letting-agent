"""Push notifications via ntfy (https://ntfy.sh). Set NTFY_TOPIC; NTFY_SERVER is optional."""

from __future__ import annotations

import os
from typing import Any

import httpx


def push(
    title: str,
    message: str,
    *,
    click: str | None = None,
    tags: list[str] | None = None,
    priority: int = 3,
) -> None:
    topic = os.environ.get("NTFY_TOPIC")
    payload: dict[str, Any] = {"topic": topic, "title": title, "message": message, "priority": priority}
    if click:
        payload["click"] = click
    if tags:
        payload["tags"] = tags
    if not topic:
        print(f"[push skipped, no NTFY_TOPIC]\n{title}\n{message}\n")
        return
    # JSON publishing keeps Danish characters intact (header-based publishing does not).
    resp = httpx.post(os.environ.get("NTFY_SERVER", "https://ntfy.sh"), json=payload, timeout=15)
    resp.raise_for_status()
