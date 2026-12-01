"""Entry point for one listing: hard filters -> LLM score -> prepare the application
-> (dry-run: push the prepared request | live: claim, submit, push the result).

    python -m agent.run --listing '{"source": "kereby", ...}'
    LISTING_JSON='...' python -m agent.run

Real submissions need all three: limits.dry_run: false in the profile, the source
listed in limits.live_sources, and DRY_RUN not set to "true". Anything else is a
dry run, where the exact request is built and shown but not sent.

Test mode (BOLIG_MODE=test) runs the whole chain against the Worker's own sandbox
landlord: the listing must be under $WORKER_URL/sandbox/, every request the agent
makes is checked against that prefix, settings come only from the test database,
and the form is really posted (to the sandbox). BOLIG_MOCK=true scores with the
rule-based DemoProvider and only prints pushes; otherwise the real LLM is called
and pushes are sent with "[TEST] " in the title.
"""

from __future__ import annotations

import argparse
import json
import os
import posixpath
import sys
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable
from urllib.parse import urlsplit

import httpx

from . import applylink, config, filters, message, notify, submit
from .detail import fetch_detail, http_get
from .scoring import DemoProvider, Provider, ScoringError, get_provider, select_inputs, wishes_text
from .store import Store, mode_from_env

# Pushes go through ntfy, which caches messages for 12 hours and is readable by anyone
# with the topic. They therefore never contain the application text or applicant data:
# only listing facts, score, reason and a summary of what is (or would be) sent.
PushFn = Callable[..., None]
FAILED_RESULTS = {"error", "submit_failed"}


@dataclass
class Outcome:
    # filtered | low_score | error | stopped | match | dry_run | skipped | submitted | submit_failed
    result: str
    reasons: list[str] = field(default_factory=list)
    score: int | None = None
    model: str | None = None
    timings: dict[str, str] = field(default_factory=dict)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _kr(value: float) -> str:
    return f"{value:,.0f}".replace(",", ".")


def _facts(listing: dict[str, Any]) -> str:
    rent, total = listing.get("rent"), filters.total_rent(listing)
    if rent and total is not None and total != rent:
        price = f"{_kr(rent)} + {_kr(listing['utilities'])} aconto = {_kr(total)} kr./md"
    else:
        price = f"{_kr(rent)} kr./md" if rent else None
    parts = [
        price,
        f"{listing['m2']:g} m²" if listing.get("m2") else None,
        f"{listing['rooms']:g} vær." if listing.get("rooms") else None,
    ]
    where = ", ".join(x for x in (listing.get("address"), " ".join(
        y for y in (listing.get("zip"), listing.get("city")) if y)) if x)
    return f"{where}\n{' · '.join(p for p in parts if p)}"


def is_live(profile: dict[str, Any], source: str, env_dry_run: str | None) -> bool:
    limits = profile.get("limits") or {}
    if str(env_dry_run or "").strip().lower() == "true":
        return False
    return limits.get("dry_run") is False and source in (limits.get("live_sources") or [])


def process(
    listing: dict[str, Any],
    profile: dict[str, Any],
    template: str | dict[str, Any],
    template_is_example: bool,
    source_cfg: dict[str, Any],
    *,
    provider_factory: Callable[[], Provider] = get_provider,
    get: Callable[[str], str] = http_get,
    submit_get: Callable[..., httpx.Response] = submit.http_get,
    submit_post: Callable[..., httpx.Response] | None = None,
    store: Store | None = None,
    live: bool = False,
    push: PushFn = notify.push,
    now: Callable[[], datetime] = _now,
    apply_link: Callable[[dict[str, Any]], str] | None = None,
    approved: bool = False,
) -> Outcome:
    """apply_link: makes the URL for a push's "Send ansøgning" button (None = no button).
    approved: the user tapped that button, so this listing is sent even below the score
    threshold and in dry run (`live` is then True); every other check still applies."""
    search = profile.get("search", {})
    notify_cfg = profile.get("notify", {})
    push = notify.with_preferences(push, notify_cfg, profile.get("country"), now, listing)
    timings = {"detected": listing.get("detected_at", ""), "started": now().isoformat()}
    title = listing.get("title") or listing.get("address") or listing["id"]
    landlord = listing.get("landlord") or listing["source"]
    url = listing["url"]

    chosen: dict[str, str] = {}  # which message template was used, once known
    scored: dict[str, Any] = {}  # per-wish results once the listing is scored, for the dashboard

    def log(kind: str, **kw: Any) -> None:
        if store:
            data = dict(kw.pop("data", None) or {})
            if chosen:
                data["template"] = chosen["name"]
            if scored.get("wishes"):
                data["wishes"] = scored["wishes"]
            data["timings"] = dict(timings)
            seconds = _seconds_since(listing.get("detected_at", ""), now().isoformat())
            if seconds is not None:
                data["seconds"] = seconds  # detection -> this decision, for the dashboard
            store.event(listing, kind, data=data, **kw)

    def filtered(reasons: list[str]) -> Outcome:
        timings["filtered"] = now().isoformat()
        log("filtered", reason="; ".join(reasons))
        if notify_cfg.get("on_filtered", False):
            push(f"Sprunget over: {title}", f"{_facts(listing)}\n\n" + "\n".join(f"- {r}" for r in reasons),
                 click=url, tags=["no_entry_sign"], priority=1)
        return Outcome("filtered", reasons=reasons, timings=timings)

    def error(exc: Exception | str, score: int | None = None) -> Outcome:
        text = f"{type(exc).__name__}: {exc}" if isinstance(exc, Exception) else exc
        log("error", score=score, reason=text[:500])
        push(f"Fejl: {title}", f"{landlord}: {text}", click=url, tags=["warning"], priority=4)
        return Outcome("error", reasons=[text], score=score, timings=timings)

    reasons = filters.check(listing, search, final=False)
    if reasons:
        return filtered(reasons)
    timings["filtered"] = now().isoformat()

    try:
        detail = fetch_detail(listing, source_cfg, get=get)
        listing = {**listing, **{k: v for k, v in detail.items() if v is not None}}
        listing["total_rent"] = filters.total_rent(listing)
        reasons = filters.check(listing, search) + filters.check_total(listing, search)
        if reasons:
            return filtered(reasons)
        provider = provider_factory()
        # Only the inputs chosen in the profile reach the LLM; the full listing stays here.
        result = provider.score(select_inputs(listing, search), wishes_text(search))
        scored["wishes"] = result.wishes
    except (ScoringError, ValueError, OSError) as exc:
        return error(exc)
    timings["scored"] = now().isoformat()
    score_kw = {"score": result.score, "model": result.model}

    min_score = int(search.get("min_score", 70))
    flags = "".join(f"\n⚠ {f}" for f in result.red_flags)
    submit_cfg = source_cfg.get("submit") or {}
    # The one-tap button only where the agent could send: an http source, the user's own text.
    can_send = submit_cfg.get("mode") == "http" and apply_link is not None and not template_is_example

    def button(label: str) -> dict[str, Any]:
        return {"actions": [applylink.action(apply_link(listing), label)]} if can_send and apply_link else {}

    if result.score < min_score and not approved:
        log("low_score", score=result.score, reason=result.reason)
        if notify_cfg.get("on_low_score", True) and result.score >= int(search.get("notify_min_score") or 0):
            push(f"Lav score {result.score}: {title}", f"{_facts(listing)}\n\n{result.reason}{flags}",
                 click=url, tags=["thumbsdown"], priority=2, **button("Søg alligevel"))
        return Outcome("low_score", reasons=[result.reason], timings=timings, **score_kw)

    try:
        chosen["name"], text = message.choose(template, profile.get("message_rules"), listing)
        draft = message.render(text, listing)
    except ValueError as exc:
        log("error", score=result.score, reason=str(exc))
        push(f"Fejl i ansøgningstekst: {title}", f"Match {result.score}, men: {exc}", click=url,
             tags=["warning"], priority=4)
        return Outcome("error", reasons=[str(exc)], timings=timings, **score_kw)
    header = f"{landlord} · {_facts(listing)}\n\n{result.reason}{flags}"
    if len(message.templates_from(template)) > 1:
        header += f"\nTekst: {chosen['name']}"
    example_note = "\n⚠ Eksempeltekst: sæt MESSAGE_MD med din egen tekst." if template_is_example else ""
    if approved and template_is_example:
        log("stopped", score=result.score, reason="eksempeltekst: sendes aldrig")
        push(f"Stoppet: {title}", f"{header}\n\nDer er ikke sendt noget: din ansøgningstekst er stadig eksempelteksten.",
             click=url, tags=["stop_sign"], priority=4)
        return Outcome("stopped", reasons=["eksempeltekst"], timings=timings, **score_kw)
    if submit_cfg.get("mode") == "llm":
        # Unknown form: the LLM proposes a field mapping. Always dry-run, whatever `live` says.
        from .submit import fallback_agent

        try:
            proposal = fallback_agent.propose(listing, profile, draft, provider, submit_get)
        except submit.SubmitStop as exc:
            log("stopped", score=result.score, reason=str(exc))
            push(f"Stoppet: {title}", f"{header}\n\nAgenten sender ikke selv: {exc}\nSøg manuelt via linket.",
                 click=url, tags=["stop_sign"], priority=4)
            return Outcome("stopped", reasons=[str(exc)], timings=timings, **score_kw)
        except (ScoringError, httpx.HTTPError, ValueError) as exc:
            return error(exc, score=result.score)
        timings["prepared"] = now().isoformat()
        log("dry_run", score=result.score, reason=result.reason,
            data={"flow": "llm_fallback", "proposal": proposal.as_dict()})
        problems = "".join(f"\n⚠ {x}" for x in proposal.problems)
        lines = "\n".join(proposal.prepared.summary if proposal.prepared else [])
        push(f"Match {result.score}: {title}",
             f"{header}\n\nUkendt formular. LLM-forslag ({proposal.confidence}/100, sendes ikke): {proposal.purpose}"
             f"{problems}\n{lines}\n\n--- Forslag til adapteren ---\n{fallback_agent.proposal_yaml(proposal)}\n"
             f"Søg selv via linket. Forslaget kan lægges ind under Hjemmesider i dashboardet.",
             click=url, tags=["house", "robot"], priority=4)
        timings["notified"] = now().isoformat()
        return Outcome("dry_run", reasons=[result.reason], timings=timings, **score_kw)
    if not submit_cfg or submit_cfg.get("mode") == "manual":
        why = submit_cfg.get("reason") or f"Ingen afsendelse sat op for {landlord}."
        log("match", score=result.score, reason=result.reason, data={"manual": True})
        push(f"Match {result.score}: {title}",
             f"{header}\n\nSøg selv via linket med din ansøgningstekst ({len(draft)} tegn). {why}{example_note}",
             click=url, tags=["house"], priority=4)
        timings["notified"] = now().isoformat()
        return Outcome("match", reasons=[result.reason], timings=timings, **score_kw)

    taken: set[str] = store.viewings() if store else set()
    try:
        prepared = submit.prepare(listing, profile, draft, source_cfg, get=submit_get, taken=taken)
    except submit.SubmitStop as exc:
        log("stopped", score=result.score, reason=str(exc))
        push(f"Stoppet: {title}", f"{header}\n\nAgenten sender ikke selv: {exc}\nSøg manuelt via linket.",
             click=url, tags=["stop_sign"], priority=4)
        timings["notified"] = now().isoformat()
        return Outcome("stopped", reasons=[str(exc)], timings=timings, **score_kw)
    except Exception as exc:  # noqa: BLE001  a broken adapter must still end in a push, never a silent crash
        return error(exc, score=result.score)
    timings["prepared"] = now().isoformat()
    plan = "\n".join(prepared.summary)

    if not live:
        log("dry_run", score=result.score, reason=result.reason,
            data={"flow": prepared.flow, "summary": prepared.summary})
        push(f"Match {result.score}: {title}",
             f"{header}\n\n--- Ville sende ---\n{plan}\n\nDry-run: intet er sendt."
             f"{' Tryk Send ansøgning for at sende den nu.' if can_send else ''}{example_note}",
             click=url, tags=["house"], priority=4, **button("Send ansøgning"))
        timings["notified"] = now().isoformat()
        return Outcome("dry_run", reasons=[result.reason], timings=timings, **score_kw)

    if store is None:
        return error("kan ikke sende for alvor uden lager (WORKER_URL og AGENT_TOKEN)", score=result.score)
    max_per_day = int((profile.get("limits") or {}).get("max_submissions_per_day", 5))
    ok, why = store.claim(listing, max_per_day, prepared.viewing_at)
    for _ in range(3):
        if ok or why != "slot_taken":
            break
        # Another run booked this time a moment ago: take the next free day and try again.
        taken.add(prepared.viewing_at)
        try:
            prepared = submit.prepare(listing, profile, draft, source_cfg, get=submit_get, taken=taken)
        except submit.SubmitStop as exc:
            log("stopped", score=result.score, reason=str(exc))
            push(f"Stoppet: {title}", f"{header}\n\nAgenten sender ikke selv: {exc}", click=url, tags=["stop_sign"], priority=4)
            return Outcome("stopped", reasons=[str(exc)], timings=timings, **score_kw)
        plan = "\n".join(prepared.summary)
        ok, why = store.claim(listing, max_per_day, prepared.viewing_at)
    if not ok:
        text = {"duplicate": "allerede søgt", "daily_limit": f"dagsgrænsen på {max_per_day} er nået",
                "disabled": "kill switch er slået til (ENABLED=false)",
                "slot_taken": "ingen ledig fremvisningstid"}.get(why, why)
        log("skipped", score=result.score, reason=text)
        push(f"Ikke sendt: {title}", f"{header}\n\nIkke sendt: {text}.", click=url, tags=["pause_button"], priority=3,
             kind="skipped")
        return Outcome("skipped", reasons=[text], timings=timings, **score_kw)

    sent = submit.send(prepared, post=submit_post)
    timings["submitted"] = now().isoformat()
    store.finish(listing, sent.ok, f"{sent.status}: {sent.detail}")
    if sent.ok:
        log("submitted", score=result.score, reason=result.reason, data={"flow": prepared.flow, "status": sent.status})
        push(f"Sendt: {title}", f"{header}\n\n--- Sendt ---\n{plan}", click=url, tags=["white_check_mark"], priority=4,
             kind="submitted")
        timings["notified"] = now().isoformat()
        return Outcome("submitted", reasons=[result.reason], timings=timings, **score_kw)
    log("submit_failed", score=result.score, reason=f"{sent.status}: {sent.detail}"[:500])
    push(f"Afsendelse fejlede: {title}", f"{header}\n\nSvar {sent.status}: {sent.detail[:300]}\nSøg manuelt via linket.",
         click=url, tags=["warning"], priority=5)
    return Outcome("submit_failed", reasons=[f"{sent.status}: {sent.detail}"], timings=timings, **score_kw)


def sandbox_prefix(worker_url: str | None) -> str | None:
    return f"{worker_url.rstrip('/')}/sandbox/" if worker_url and worker_url.strip() else None


def in_sandbox(url: str, prefix: str | None) -> bool:
    """True if `url` is on the Worker's own host and under /sandbox/ (after resolving "..")."""
    if not prefix or not isinstance(url, str):
        return False
    u, p = urlsplit(url), urlsplit(prefix)
    if (u.scheme, u.netloc) != (p.scheme, p.netloc) or not u.path:
        return False
    path = posixpath.normpath(u.path) + ("/" if u.path.endswith("/") else "")
    return path.startswith(p.path) and len(path) > len(p.path)


def test_refusal(listing: dict[str, Any], prefix: str | None, store: Store | None) -> str | None:
    """Why a test-mode run must not go ahead, or None."""
    if not prefix:
        return "testtilstand kræver WORKER_URL"
    if store is None:
        return "testtilstand kræver WORKER_URL og AGENT_TOKEN"
    if not in_sandbox(listing.get("url", ""), prefix):
        return f"testtilstand: annoncen ligger ikke under {prefix} ({listing.get('url')!r}); intet er hentet eller sendt"
    return None


class OutsideSandbox(httpx.RequestError):
    """A test-mode request to anywhere but the Worker's sandbox. An httpx error, so the
    submit flows treat it like a failed request: logged, nothing sent."""


def test_mode_kwargs(prefix: str, mock: bool, push: PushFn | None = None) -> dict[str, Any]:
    """process() arguments for test mode: every request is refused unless it goes to the sandbox."""

    def refuse(url: str) -> str:
        return f"testtilstand: {url} ligger ikke under {prefix}"

    def get(url: str) -> str:
        if not in_sandbox(url, prefix):
            raise ValueError(refuse(url))
        return http_get(url)

    def submit_get(url: str, **kw: Any) -> httpx.Response:
        if not in_sandbox(url, prefix):
            raise OutsideSandbox(refuse(url))
        return submit.http_get(url, **kw)

    def submit_post(url: str, **kw: Any) -> httpx.Response:
        if not in_sandbox(url, prefix):
            raise OutsideSandbox(refuse(url))
        return httpx.post(url, **kw)

    if mock:
        def test_push(title: str, message: str, **kw: Any) -> None:
            print(f"[TEST mock push, not sent] {title}\n{message}\n")
        provider_factory: Callable[[], Provider] = DemoProvider
    else:
        def test_push(title: str, message: str, **kw: Any) -> None:
            (push or notify.push)(f"[TEST] {title}", message, **kw)
        provider_factory = get_provider
    return {"provider_factory": provider_factory, "get": get, "submit_get": submit_get,
            "submit_post": submit_post, "push": test_push}


def _seconds_since(start: str, end: str) -> float | None:
    try:
        a = datetime.fromisoformat(start.replace("Z", "+00:00"))
        b = datetime.fromisoformat(end)
    except ValueError:
        return None
    return round((b - a).total_seconds(), 1)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--listing", help="listing JSON from the Worker (default: $LISTING_JSON)")
    args = parser.parse_args(argv)
    raw = args.listing or os.environ.get("LISTING_JSON")
    if not raw:
        parser.error("no listing given")
    listing = json.loads(raw)

    mode = mode_from_env()
    if mode == "demo":
        # Demo data is made by agent.demo with faked landlord pages; a real run in demo
        # mode would use the demo profile against real landlord sites.
        parser.error("BOLIG_MODE=demo is not for agent.run; use python -m agent.demo")
    store = Store.from_env()
    kwargs: dict[str, Any] = {}
    if mode == "test":
        prefix = sandbox_prefix(os.environ.get("WORKER_URL"))
        refusal = test_refusal(listing, prefix, store)
        if not refusal:
            try:
                profile, template, is_example, source_cfg = config.resolve(store.config(), listing["source"], strict=True)
            except ValueError as exc:
                refusal = str(exc)
        if refusal:
            if store:
                store.event(listing, "error", reason=refusal[:500])
            print(json.dumps({"source": listing.get("source"), "id": listing.get("id"), "mode": mode,
                              "result": "error", "reasons": [refusal]}, ensure_ascii=False))
            return 1
        mock = str(os.environ.get("BOLIG_MOCK") or "").strip().lower() == "true"
        kwargs = test_mode_kwargs(prefix, mock)
        live = True  # only ever posts to the sandbox: every request is checked against the prefix
    else:
        profile, template, is_example, source_cfg = config.resolve(store.config() if store else None, listing["source"])
        live = is_live(profile, listing["source"], os.environ.get("DRY_RUN"))
        kwargs["apply_link"] = applylink.maker(os.environ.get("WORKER_URL"), os.environ.get("AGENT_TOKEN"))
        # The user tapped "Send ansøgning": send this one listing, unless the Worker forces dry runs.
        if str(os.environ.get("SEND_NOW") or "").strip().lower() == "true":
            kwargs["approved"] = True
            live = str(os.environ.get("DRY_RUN") or "").strip().lower() != "true"
    outcome = process(listing, profile, template, is_example, source_cfg, store=store, live=live, **kwargs)

    t = outcome.timings
    end = t.get("submitted") or t.get("notified") or t.get("prepared") or t.get("scored") or t["filtered"]
    log = {
        "source": listing["source"],
        "id": listing["id"],
        "url": listing["url"],
        "result": outcome.result,
        "mode": mode,
        "live": live,
        "score": outcome.score,
        "model": outcome.model,
        "reasons": outcome.reasons,
        "timings": t,
        "seconds_since_detection": _seconds_since(listing.get("detected_at", ""), end),
    }
    print(json.dumps(log, ensure_ascii=False))
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as fh:
            fh.write(f"### {outcome.result}: {listing.get('title') or listing['id']}\n\n"
                     f"```json\n{json.dumps(log, ensure_ascii=False, indent=2)}\n```\n")
    return 1 if outcome.result in FAILED_RESULTS else 0


if __name__ == "__main__":
    sys.exit(main())
