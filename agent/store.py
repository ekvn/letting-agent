"""Client for the Worker's API (D1): dedup/daily-limit claims and the decision log.

Configured with WORKER_URL and AGENT_TOKEN. Logging is best effort; a claim
that cannot be made means no real submission.

BOLIG_MODE (live | demo | test, default live) is sent as X-Bolig-Mode on every
call. The Worker routes each mode to its own database, so demo and test runs
can never read or write the real data.
"""

from __future__ import annotations

import os
import sys
from typing import Any, Callable

import httpx

MODES = ("live", "demo", "test")
LANDLORD_STATUSES = ("applied_manually", "viewing", "offer", "rejected", "declined")
LISTING_KEYS = ("source", "id", "url", "title", "address", "zip", "city", "rent", "total_rent",
                "m2", "rooms", "detected_at", "images", "available_from")


class Store:
    def __init__(self, base_url: str, token: str, post: Callable[..., httpx.Response] | None = None,
                 get: Callable[..., httpx.Response] | None = None, put: Callable[..., httpx.Response] | None = None,
                 mode: str = "live") -> None:
        if mode not in MODES:
            raise ValueError(f"unknown mode {mode!r}, expected one of {', '.join(MODES)}")
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.mode = mode
        self._post = post or httpx.post
        self._get = get or httpx.get
        self._put = put or httpx.put

    @classmethod
    def from_env(cls) -> "Store | None":
        url, token = os.environ.get("WORKER_URL"), os.environ.get("AGENT_TOKEN")
        return cls(url, token, mode=mode_from_env()) if url and token else None

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}", "X-Bolig-Mode": self.mode}

    def _call(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        resp = self._post(f"{self.base_url}{path}", json=body, timeout=20, headers=self.headers)
        resp.raise_for_status()
        return resp.json()

    def _require_sandbox(self, what: str) -> None:
        # The Worker refuses these in live mode too; failing here gives a clearer error.
        if self.mode == "live":
            raise ValueError(f"{what} is only allowed in demo or test mode")

    def config(self) -> dict[str, Any] | None:
        """Settings saved in the dashboard: {profile, message, sources}. None if unreachable."""
        try:
            resp = self._get(f"{self.base_url}/api/config", timeout=20, headers=self.headers)
            resp.raise_for_status()
            data = resp.json()
        except (httpx.HTTPError, ValueError) as exc:
            print(f"[store] config not loaded, using secrets/repo files: {exc}", file=sys.stderr)
            return None
        return data if isinstance(data, dict) else None

    def event(self, listing: dict[str, Any], kind: str, *, score: int | None = None,
              reason: str | None = None, data: Any = None, at: str | None = None) -> None:
        """Logs one decision. Only listing facts and outcomes, never applicant data.
        `at` (ISO) backdates the event; the Worker uses its own clock when it is missing."""
        body = {"listing": {k: listing.get(k) for k in LISTING_KEYS}, "kind": kind,
                "score": score, "reason": reason, "data": data}
        if at:
            body["at"] = at
        try:
            self._call("/api/event", body)
        except (httpx.HTTPError, ValueError) as exc:
            print(f"[store] event {kind} not logged: {exc}", file=sys.stderr)

    def viewings(self) -> set[str]:
        """Upcoming booked viewing times (UTC ISO). Empty if unreachable (claim still guards clashes)."""
        try:
            resp = self._get(f"{self.base_url}/api/viewings", timeout=20, headers=self.headers)
            resp.raise_for_status()
            return set(resp.json().get("viewings") or [])
        except (httpx.HTTPError, ValueError, AttributeError) as exc:
            print(f"[store] viewings not loaded: {exc}", file=sys.stderr)
            return set()

    def claim(self, listing: dict[str, Any], max_per_day: int, viewing_at: str | None = None,
              at: str | None = None) -> tuple[bool, str]:
        body = {"source": listing["source"], "id": listing["id"], "max_per_day": max_per_day, "viewing_at": viewing_at}
        if at:
            body["at"] = at
        try:
            result = self._call("/api/claim", body)
        except (httpx.HTTPError, ValueError) as exc:
            return False, f"claim fejlede: {exc}"
        return bool(result.get("ok")), str(result.get("reason") or "")

    def test_source(self, source: dict[str, Any]) -> dict[str, Any] | None:
        """Runs an adapter with the Worker's real extractor against the live page."""
        try:
            return self._call("/api/test-source", {"source": source})
        except (httpx.HTTPError, ValueError) as exc:
            print(f"[store] test-source failed: {exc}", file=sys.stderr)
            return None

    def suggestion(self, job_id: str, status: str, result: Any = None, error: str | None = None) -> None:
        try:
            self._call("/api/suggestion", {"id": job_id, "status": status, "result": result, "error": error})
        except (httpx.HTTPError, ValueError) as exc:
            print(f"[store] suggestion {job_id} not saved: {exc}", file=sys.stderr)

    def finish(self, listing: dict[str, Any], ok: bool, detail: str, at: str | None = None) -> None:
        body = {"source": listing["source"], "id": listing["id"], "status": "sent" if ok else "failed",
                "detail": detail[:500]}
        if at:
            body["at"] = at
        try:
            self._call("/api/submission", body)
        except (httpx.HTTPError, ValueError) as exc:
            print(f"[store] submission result not saved: {exc}", file=sys.stderr)

    # ---- demo and test mode only (the Worker answers 403 in live mode) ----

    def put_setting(self, key: str, value: Any) -> None:
        """Replaces a dashboard setting (profile | message | sources) in this mode's database."""
        self._require_sandbox("put_setting")
        if key not in ("profile", "message", "sources"):
            raise ValueError(f"unknown setting {key!r}")
        resp = self._put(f"{self.base_url}/api/settings/{key}", json={"value": value}, timeout=20,
                         headers=self.headers)
        resp.raise_for_status()

    def listing_status(self, source: str, listing_id: str, status: str, at: str | None = None) -> None:
        """Sets the landlord's answer for a listing (viewing, offer, rejected, ...)."""
        self._require_sandbox("listing_status")
        if status not in LANDLORD_STATUSES:
            raise ValueError(f"unknown landlord status {status!r}")
        body: dict[str, Any] = {"source": source, "id": listing_id, "status": status}
        if at:
            body["at"] = at
        self._call("/api/listing-status", body)

    def demo_reset(self) -> None:
        """Clears the demo database's tables."""
        if self.mode != "demo":
            raise ValueError("demo_reset is only allowed in demo mode")
        self._call("/api/demo/reset", {})

    def demo_state(self, source: str, open_count: int, known: int) -> None:
        """Writes demo:state:<source> in KV, so "Ledige annoncer nu" has numbers."""
        if self.mode != "demo":
            raise ValueError("demo_state is only allowed in demo mode")
        self._call("/api/demo/state", {"source": source, "open": open_count, "known": known})


def mode_from_env() -> str:
    mode = (os.environ.get("BOLIG_MODE") or "live").strip().lower()
    if mode not in MODES:
        raise ValueError(f"unknown BOLIG_MODE {mode!r}, expected one of {', '.join(MODES)}")
    return mode
