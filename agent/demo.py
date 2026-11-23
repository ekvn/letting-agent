"""Synthetic demo data, made by running the real flow on invented listings.

    BOLIG_MODE=demo python -m agent.demo --reset      # WORKER_URL + AGENT_TOKEN: fills the demo database
    python -m agent.demo                               # no Worker: in-memory preview, prints the counts

With a Worker, everything goes to the demo database only (the Store is always
created in demo mode here, whatever BOLIG_MODE says): the demo tables are
cleared, a synthetic profile ("Demo Person"), a demo message and the real
source adapters (config/catalog/dk/*.yaml) are saved as the demo settings, and
~150 invented listings ("Eksempelvej 12") spread over the last 8 weeks are each
run through `agent.run.process` unchanged. Only the edges are replaced:

- the landlord's pages are generated HTML read by a demo adapter per source
  (text_regex detail; form_post or manual submit, mirroring the real source),
- scoring is the rule-based DemoProvider (no LLM call),
- the form POST is faked (a few fail on purpose), pushes are off,
- the clock is backdated per listing, so timings and graphs look real.

Afterwards some landlord answers (viewing, offer, rejected, ...) and each
source's "open now" numbers are set. The same seed and end time give the same data.
"""

from __future__ import annotations

import argparse
import copy
import os
import random
import sys
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Callable
from zoneinfo import ZoneInfo

import httpx

from . import config, run
from .scoring import DemoProvider, Score, ScoringError
from .store import Store

SEED = 20261120
COUNT = 150
WEEKS = 8
CPH = ZoneInfo("Europe/Copenhagen")
DEMO_HOST = "https://demo.invalid"  # .invalid never resolves: demo links can never reach a real site

DEMO_PROFILE: dict[str, Any] = {
    "search": {
        "zip_codes": ["1000-1499", "1800-2000", "2100", "2200", "2300"],
        "areas": ["Frederiksberg", "Østerbro"],
        "min_m2": 65,
        "max_total_rent": 17500,
        "min_rooms": 2,
        "wishes": "Ældre herskabelig ejendom, højt til loft, god stand, gerne altan. Ikke stueetage.",
        "wish_list": [
            {"text": "Ældre herskabelig ejendom (før 1940)", "weight": "important"},
            {"text": "Højt til loft", "weight": "important"},
            {"text": "God stand", "weight": "important"},
            {"text": "Altan", "weight": "nice"},
            {"text": "Stueetage", "weight": "avoid"},
        ],
        "min_score": 70,
        "notify_min_score": 50,
    },
    "limits": {"dry_run": False, "live_sources": ["cej", "kereby"], "max_submissions_per_day": 5},
    "notify": {
        "on_filtered": False,
        "on_low_score": True,
        "rules": [
            {"name": "Alle nye boliger", "enabled": False},
            {"name": "Frederiksberg under 15.000", "enabled": True, "zip_codes": ["1800-2000"], "areas": ["Frederiksberg"], "max_rent": 15000},
        ],
    },
    "applicant": {
        "name": "Demo Person",
        "email": "demo@example.invalid",
        "phone": "00000000",
        "birth_date": "1990-01-01",
        "adults": 1,
        "kids": 0,
        "household": "single",
        "occupation": "employed",
        "children": False,
        "pets": False,
        "move_in_from": "listing",
        "language": "danish",
    },
    "booking": {"time": "17:00", "day": "earliest", "confirmations": {"rki_not_present": True}},
    "message_rules": [{"template": "kort", "sources": ["kereby"]}],
}

DEMO_MESSAGE = """Hej {udlejer}

Jeg er meget interesseret i lejligheden på {adresse} i {område} og vil gerne komme til fremvisning. Jeg kan overtage lejemålet fra {indflytning}.

Dette er en eksempeltekst til demoen. Her skriver du selv lidt om dig og din husstand.

Venlig hilsen
Demo Person"""
DEMO_SHORT = """Hej {udlejer}

Jeg vil gerne se {adresse} og kan overtage fra {indflytning}. Kort eksempeltekst til udlejere med tegngrænse.

Venlig hilsen
Demo Person"""
# Two templates and a rule, so the demo shows how a template is chosen per listing.
DEMO_MESSAGES = {"templates": [{"name": "standard", "text": DEMO_MESSAGE}, {"name": "kort", "text": DEMO_SHORT}]}

STREETS = ["Eksempelvej", "Prøvegade", "Demoallé", "Modelvej", "Fiktivgade", "Eksempelboulevard",
           "Skitsevej", "Udkastgade", "Prototypevej", "Attrapgade"]
FLOORS = ["st.", "st. tv.", "1. tv.", "1. th.", "2. tv.", "2. th.", "3.", "3. th.", "4. tv.", "5."]
IN_AREA = [("1360", "København K"), ("1452", "København K"), ("1820", "Frederiksberg C"),
           ("1950", "Frederiksberg C"), ("2000", "Frederiksberg"), ("2100", "København Ø"),
           ("2100", "København Ø"), ("2200", "København N"), ("2300", "København S")]
OUT_OF_AREA = [("2400", "København NV"), ("2450", "København SV"), ("2500", "Valby"),
               ("2650", "Hvidovre"), ("2720", "Vanløse"), ("2860", "Søborg")]
GOOD_TEXT = [
    "Herskabelig lejlighed i klassisk ejendom med højt til loft, stuk og rosetter.",
    "Smuk og lys herskabelig bolig med plankegulve, høje paneler og højt til loft.",
    "Klassisk lejlighed i velholdt ejendom med sildebensparket og original stuk. Nyistandsat køkken.",
]
GOOD_EXTRA = ["Altan mod gården.", "Fransk altan mod gaden.", "Stor altan med eftermiddagssol.",
              "Elevator i opgangen.", "", ""]
PLAIN_TEXT = [
    "Lys og velindrettet lejlighed i nyere byggeri med køkken-alrum og elevator.",
    "Moderne lejlighed med åben planløsning, gulvvarme og eget vaskeskab.",
    "Funktionel lejlighed i ejendom fra efterkrigstiden. Badeværelse fra 1990'erne.",
    "Praktisk lejlighed på trafikeret gade tæt på metro.",
    "Tidsbegrænset lejekontrakt på 2 år. Lejligheden vender mod gården.",
]

DEMO_DETAIL: dict[str, Any] = {
    "type": "text_regex",
    "container": "main",
    "fields": {
        "description": {"regex": "Om boligen (.*?) Fakta"},
        "rent": {"regex": "Husleje ([\\d.,]+) kr", "number": True},
        "utilities": {"sum_regex": ["Aconto varme ([\\d.,]+) kr", "Aconto vand ([\\d.,]+) kr"]},
        "deposit": {"regex": "Depositum ([\\d.,]+) kr", "number": True},
        "available_from": {"regex": "Ledig fra (\\d{2}-\\d{2}-\\d{4})", "date": True},
        "year_built": {"regex": "Opført (\\d{4})", "number": True},
        "energy_label": {"regex": "Energimærke ([A-G]\\d*)"},
    },
}
DEMO_FORM_SUBMIT: dict[str, Any] = {
    "mode": "http",
    "flow": "form_post",
    "form_selector": "form#apply",
    "fields": {"name": "{applicant.name}", "email": "{applicant.email}", "phone": "{applicant.phone}",
               "message": "{message}", "consent": "1"},
    "expect_text": "Tak for din henvendelse",
}


def load_real_sources() -> list[dict[str, Any]]:
    """The Danish catalog adapters (config/catalog/dk/), without their catalog metadata."""
    return [{k: v for k, v in s.items() if k != "catalog"} for s in config.load_catalog("dk")]


def demo_adapter(source: dict[str, Any]) -> dict[str, Any]:
    """Reads the generated demo pages, but submits the way the real source does:
    an automatic form for sources with a form flow, push-only for manual ones."""
    real = source.get("submit") or {}
    if real.get("mode") == "http":
        submit_cfg: dict[str, Any] = dict(DEMO_FORM_SUBMIT)
    else:
        submit_cfg = {"mode": "manual", "reason": real.get("reason") or "Ingen ansøgningsformular."}
    return {"name": source["name"], "landlord": source.get("landlord") or source["name"],
            "detail": DEMO_DETAIL, "submit": submit_cfg}


def _kr(value: float) -> str:
    return f"{value:,.0f}".replace(",", ".")


def _iso(at: datetime) -> str:
    return at.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


@dataclass
class DemoListing:
    listing: dict[str, Any]
    page: str
    llm_error: bool = False
    submit_fails: bool = False
    rerun_of: str | None = None


@dataclass
class Report:
    outcomes: Counter = field(default_factory=Counter)
    by_source: dict[str, Counter] = field(default_factory=dict)
    statuses: Counter = field(default_factory=Counter)
    results: list[tuple[dict[str, Any], run.Outcome]] = field(default_factory=list)


class Clock:
    """Backdated time for one listing: starts after a realistic Actions start-up and
    moves on a little at every call, so each step gets its own timestamp."""

    def __init__(self, start: datetime, rng: random.Random) -> None:
        self.current, self.rng = start, rng

    def now(self) -> datetime:
        value = self.current
        self.current += timedelta(seconds=self.rng.uniform(0.4, 3.5))
        return value

    def peek(self) -> str:
        return _iso(self.current)


class DemoStore:
    """Passes every call on to the real (demo-mode) Store with the backdated time as `at`,
    and books a viewing time for sources whose real flow books one (Kereby/Jorato)."""

    def __init__(self, store: Any) -> None:
        self.store = store
        self.clock: Clock | None = None
        self.viewing_at: str | None = None

    def _at(self) -> str | None:
        return self.clock.peek() if self.clock else None

    def event(self, listing: dict[str, Any], kind: str, **kw: Any) -> None:
        self.store.event(listing, kind, at=self._at(), **kw)

    def viewings(self) -> set[str]:
        return self.store.viewings()

    def claim(self, listing: dict[str, Any], max_per_day: int, viewing_at: str | None = None) -> tuple[bool, str]:
        return self.store.claim(listing, max_per_day, viewing_at or self.viewing_at, at=self._at())

    def finish(self, listing: dict[str, Any], ok: bool, detail: str) -> None:
        self.store.finish(listing, ok, detail, at=self._at())


class MemoryStore:
    """In-memory stand-in for the Worker in demo mode: previews without a Worker, and tests."""

    mode = "demo"

    def __init__(self) -> None:
        self.events: list[dict[str, Any]] = []
        self.settings: dict[str, Any] = {}
        self.submissions: dict[tuple[str, str], dict[str, Any]] = {}
        self.statuses: dict[tuple[str, str], tuple[str, str | None]] = {}
        self.state: dict[str, dict[str, int]] = {}
        self.resets = 0

    def event(self, listing: dict[str, Any], kind: str, *, score: int | None = None, reason: str | None = None,
              data: Any = None, at: str | None = None) -> None:
        self.events.append({"listing": dict(listing), "kind": kind, "score": score, "reason": reason,
                            "data": data, "at": at})

    def viewings(self) -> set[str]:
        return {s["viewing_at"] for s in self.submissions.values() if s.get("viewing_at")}

    def claim(self, listing: dict[str, Any], max_per_day: int, viewing_at: str | None = None,
              at: str | None = None) -> tuple[bool, str]:
        key = (listing["source"], listing["id"])
        if key in self.submissions:
            return False, "duplicate"
        if viewing_at and viewing_at in self.viewings():
            return False, "slot_taken"
        self.submissions[key] = {"status": "claimed", "viewing_at": viewing_at, "claimed_at": at}
        return True, ""

    def finish(self, listing: dict[str, Any], ok: bool, detail: str, at: str | None = None) -> None:
        self.submissions[(listing["source"], listing["id"])].update(status="sent" if ok else "failed", finished_at=at)

    def put_setting(self, key: str, value: Any) -> None:
        self.settings[key] = copy.deepcopy(value)

    def listing_status(self, source: str, listing_id: str, status: str, at: str | None = None) -> None:
        self.statuses[(source, listing_id)] = (status, at)

    def demo_reset(self) -> None:
        self.events.clear()
        self.settings.clear()
        self.submissions.clear()
        self.statuses.clear()
        self.state.clear()
        self.resets += 1

    def demo_state(self, source: str, open_count: int, known: int) -> None:
        self.state[source] = {"open": open_count, "known": known}


class _FailingProvider(DemoProvider):
    def score(self, listing: dict[str, Any], wishes: str) -> Score:
        raise ScoringError("gemini-3.8-flash: Gemini API 503: model overloaded; "
                           "gemini-3.5-flash-lite: Gemini API 503: model overloaded")


def _page(listing: dict[str, Any], facts: dict[str, Any], captcha: bool) -> str:
    captcha_html = '<div class="g-recaptcha" data-sitekey="demo"></div>' if captcha else ""
    return f"""<!doctype html><html lang="da"><head><title>{listing['title']}</title></head><body>
<header>Demo · eksempeldata</header>
<main>
  <h1>{listing['title']}</h1>
  <p>{listing['address']}, {listing['zip']} {listing['city']}</p>
  <h2>Om boligen</h2>
  <p>{facts['description']}</p>
  <h2>Fakta</h2>
  <ul>
    <li>Husleje {_kr(facts['rent'])} kr</li>
    <li>Aconto varme {_kr(facts['heat'])} kr</li>
    <li>Aconto vand {_kr(facts['water'])} kr</li>
    <li>Depositum {_kr(facts['rent'] * 3)} kr</li>
    <li>Ledig fra {facts['available_from'].strftime('%d-%m-%Y')}</li>
    <li>Opført {facts['year']}</li>
    <li>Energimærke {facts['energy']}</li>
  </ul>
  <form id="apply" method="post" action="apply">
    <input type="hidden" name="listing" value="{listing['id']}">
    <label for="f-name">Navn</label><input id="f-name" name="name" required>
    <label for="f-email">E-mail</label><input id="f-email" type="email" name="email" required>
    <label for="f-phone">Telefon</label><input id="f-phone" name="phone">
    <label for="f-msg">Besked</label><textarea id="f-msg" name="message" required></textarea>
    <label><input type="checkbox" name="consent" value="1" required> Jeg accepterer vilkårene</label>
    {captcha_html}
    <button type="submit">Send</button>
  </form>
</main>
<footer>Ikke en rigtig annonce.</footer>
</body></html>"""


def make_listings(sources: list[dict[str, Any]], *, seed: int = SEED, count: int = COUNT, weeks: int = WEEKS,
                  end: datetime) -> list[DemoListing]:
    """Invented listings, oldest first. A mix that exercises every outcome: outside the
    area, too small, too expensive (before and after aconto), weak and strong matches,
    and a few captchas, LLM errors, failed submissions and re-listed homes."""
    rng = random.Random(seed)
    names = [s["name"] for s in sources]
    weights = {"cej": 3, "kereby": 3, "heimstaden": 3, "capitalbolig": 1.5, "cityapartment": 1.5}
    landlord = {s["name"]: s.get("landlord") or s["name"] for s in sources}
    by_form = {s["name"]: (s.get("submit") or {}).get("mode") == "http" for s in sources}
    live = set(DEMO_PROFILE["limits"]["live_sources"])
    start = end - timedelta(weeks=weeks)

    raw: list[tuple[datetime, dict[str, Any], dict[str, Any]]] = []
    for i in range(count):
        source = rng.choices(names, weights=[weights.get(n, 2) for n in names])[0]
        day = start + timedelta(days=rng.uniform(0, (end - start).days - 0.5))
        local = datetime.combine(day.astimezone(CPH).date(), time(rng.randint(7, 18), rng.randint(0, 59)), CPH)
        detected = min(local.astimezone(timezone.utc) + timedelta(seconds=rng.randint(0, 59)),
                       end - timedelta(minutes=10))

        kind = rng.random()
        rooms = rng.choice([2, 2, 3, 3, 3, 4, 4, 5])
        m2 = rng.randint(32 + 18 * rooms, 48 + 20 * rooms)
        zip_code, city = rng.choice(IN_AREA)
        good = rng.random() < 0.6
        per_m2 = rng.uniform(115, 165)
        heat, water = rng.choice([650, 800, 950, 1100]), rng.choice([0, 150, 250, 300])
        if kind < 0.22:
            zip_code, city = rng.choice(OUT_OF_AREA)
        elif kind < 0.30:
            rooms, m2 = rng.choice([1, 2]), rng.randint(38, 62)
        elif kind < 0.36:
            m2 = max(m2, 105)
            per_m2 = 19000 / m2 + rng.uniform(0, 40)  # rent alone over the limit: filtered from the list
        elif kind < 0.44:
            per_m2 = (17500 - rng.uniform(150, 600)) / m2  # rent fits, rent + aconto does not
            heat, water = 1100, 300
        rent = round(m2 * per_m2 / 50) * 50
        year = rng.choice([1885, 1898, 1903, 1908, 1912, 1924, 1932]) if good else rng.choice([1958, 1966, 1974, 2012, 2018, 2021])
        text = rng.choice(GOOD_TEXT) + " " + rng.choice(GOOD_EXTRA) if good else rng.choice(PLAIN_TEXT)
        floor = rng.choice(FLOORS)
        listing_id = f"demo-{i + 1:04d}"
        listing = {
            "source": source,
            "landlord": landlord[source],
            "id": listing_id,
            "url": f"{DEMO_HOST}/{source}/{listing_id}",
            "title": f"{rooms} vær. lejlighed, {city}",
            "address": f"{rng.choice(STREETS)} {rng.randint(1, 140)}, {floor}",
            "zip": zip_code,
            "city": city,
            "m2": m2,
            "rooms": rooms,
            "rent": rent,
            "open": True,
            "detected_at": _iso(detected),
        }
        facts = {"description": text.strip(), "rent": rent, "heat": heat, "water": water, "year": year,
                 "energy": rng.choice("BCCDDE"), "available_from": (detected + timedelta(days=rng.randint(20, 75))).date()}
        raw.append((detected, listing, facts))

    raw.sort(key=lambda r: r[0])
    out: list[DemoListing] = []
    n_pass = n_form_good = n_live = 0
    for detected, listing, facts in raw:
        good_candidate = "herskabelig" in facts["description"].lower() or "klassisk" in facts["description"].lower()
        in_area = listing["zip"] in {z for z, _ in IN_AREA}
        fits = in_area and listing["m2"] >= 65 and listing["rooms"] >= 2 and \
            listing["rent"] + facts["heat"] + facts["water"] <= 17500
        llm_error = captcha = submit_fails = False
        if fits:
            n_pass += 1
            llm_error = n_pass % 23 == 7
            if good_candidate and by_form[listing["source"]] and not llm_error:
                n_form_good += 1
                captcha = n_form_good % 11 == 4
                if listing["source"] in live and not captcha:
                    n_live += 1
                    submit_fails = n_live % 9 == 5
        out.append(DemoListing(listing, _page(listing, facts, captcha), llm_error=llm_error, submit_fails=submit_fails))

    # The newest two homes are strong matches on a booking source, so "Kommende
    # fremvisninger" shows upcoming viewings whenever the demo is (re)made.
    booking_source = next((n for n in ("kereby", "cej") if n in names and by_form[n]), None)
    if booking_source:
        for k, hours in enumerate((30, 4)):
            detected = end - timedelta(hours=hours)
            m2, rooms = 84 + 6 * k, 3
            listing = {
                "source": booking_source, "landlord": landlord[booking_source], "id": f"demo-new-{k + 1}",
                "url": f"{DEMO_HOST}/{booking_source}/demo-new-{k + 1}", "title": f"{rooms} vær. lejlighed, København Ø",
                "address": f"{STREETS[k]} {12 + k * 7}, {FLOORS[4 + k]}", "zip": "2100", "city": "København Ø",
                "m2": m2, "rooms": rooms, "rent": 13200 + 400 * k, "open": True, "detected_at": _iso(detected),
            }
            facts = {"description": f"{GOOD_TEXT[k]} {GOOD_EXTRA[k]}", "rent": listing["rent"], "heat": 800, "water": 250,
                     "year": 1903, "energy": "C", "available_from": (detected + timedelta(days=45)).date()}
            out.append(DemoListing(listing, _page(listing, facts, False)))

    # A home whose submission failed is often listed again: the rerun is refused as a duplicate.
    for item in [d for d in out if d.submit_fails][:2]:
        later = datetime.fromisoformat(item.listing["detected_at"].replace("Z", "+00:00")) + timedelta(days=rng.randint(2, 5))
        if later < end - timedelta(minutes=10):
            out.append(DemoListing({**item.listing, "detected_at": _iso(later)}, item.page, rerun_of=item.listing["id"]))
    out.sort(key=lambda d: d.listing["detected_at"])
    return out


def _viewing_time(detected: datetime, taken: set[str], rng: random.Random) -> str:
    day = detected.astimezone(CPH).date() + timedelta(days=rng.randint(3, 9))
    while True:
        if day.weekday() < 5:
            value = _iso(datetime.combine(day, time(17, 0), CPH))
            if value not in taken:
                taken.add(value)
                return value
        day += timedelta(days=1)


def seed_demo(store: Any, *, seed: int = SEED, count: int = COUNT, weeks: int = WEEKS,
              end: datetime | None = None, sources: list[dict[str, Any]] | None = None,
              log: Callable[[str], None] = lambda s: None) -> Report:
    """Clears the demo database and fills it through the real flow. `store` must be in demo mode."""
    if getattr(store, "mode", None) != "demo":
        raise ValueError("demo data may only be written in demo mode")
    end = (end or datetime.now(timezone.utc)).astimezone(timezone.utc)
    sources = sources if sources is not None else load_real_sources()
    adapters = {s["name"]: demo_adapter(s) for s in sources}
    booking = {s["name"] for s in sources if (s.get("submit") or {}).get("flow") == "jorato_booking"}

    store.demo_reset()
    store.put_setting("profile", DEMO_PROFILE)
    store.put_setting("message", DEMO_MESSAGES)
    store.put_setting("sources", sources)
    log(f"settings saved: profile, message, {len(sources)} sources")

    # The Worker counts the daily limit by its own clock, not the backdated one, so a
    # realistic limit would stop the demo after five. The saved profile keeps 5.
    profile = copy.deepcopy(DEMO_PROFILE)
    profile["limits"]["max_submissions_per_day"] = 10_000
    rng = random.Random(seed + 1)
    taken: set[str] = set()
    demo_store = DemoStore(store)
    report = Report()

    for index, item in enumerate(make_listings(sources, seed=seed, count=count, weeks=weeks, end=end)):
        listing = item.listing
        detected = datetime.fromisoformat(listing["detected_at"].replace("Z", "+00:00"))
        clock = Clock(detected + timedelta(seconds=rng.uniform(25, 70)), random.Random(seed * 1000 + index))
        demo_store.clock = clock
        demo_store.viewing_at = _viewing_time(detected, taken, rng) if listing["source"] in booking else None
        page = item.page

        def submit_get(url: str, **kw: Any) -> httpx.Response:
            return httpx.Response(200, text=page, request=httpx.Request("GET", url))

        def submit_post(url: str, *, fails: bool = item.submit_fails, **kw: Any) -> httpx.Response:
            if fails:
                return httpx.Response(500, text="Der opstod en fejl. Prøv igen senere.",
                                      request=httpx.Request("POST", url))
            return httpx.Response(200, text="<p>Tak for din henvendelse. Vi vender tilbage.</p>",
                                  request=httpx.Request("POST", url))

        outcome = run.process(
            listing, profile, DEMO_MESSAGES, False, adapters[listing["source"]],
            provider_factory=_FailingProvider if item.llm_error else DemoProvider,
            get=lambda url, page=page: page,
            submit_get=submit_get,
            submit_post=submit_post,
            store=demo_store,
            live=run.is_live(profile, listing["source"], None),
            push=lambda *a, **kw: None,
            now=clock.now,
        )
        report.outcomes[outcome.result] += 1
        report.by_source.setdefault(listing["source"], Counter())[outcome.result] += 1
        report.results.append((listing, outcome))

    _landlord_answers(store, report, end, rng)
    _open_now(store, report, end, sources)
    log(f"{len(report.results)} listings: {dict(report.outcomes)}; landlord answers: {dict(report.statuses)}")
    return report


def _landlord_answers(store: Any, report: Report, end: datetime, rng: random.Random) -> None:
    """Some landlords answer: viewings, offers and rejections a few days after applying."""
    # Fixed rotations rather than dice, so even a small demo has every kind of answer.
    answers = {
        "submitted": ["rejected", "viewing", "offer", None, "rejected", "viewing", None, "rejected", "viewing", None],
        "manual": ["applied_manually", None, "viewing", "applied_manually", None, "declined", None],
    }
    seen: Counter = Counter()
    latest: dict[tuple[str, str], tuple[dict[str, Any], run.Outcome]] = {}
    for listing, outcome in report.results:
        latest[(listing["source"], listing["id"])] = (listing, outcome)
    for listing, outcome in latest.values():
        sent_at = outcome.timings.get("submitted") or outcome.timings.get("notified")
        # match / dry_run: the user applied by hand after the push
        group = "submitted" if outcome.result == "submitted" else \
            "manual" if outcome.result in ("match", "dry_run") else None
        if not sent_at or not group:
            continue
        status = answers[group][seen[group] % len(answers[group])]
        seen[group] += 1
        if not status:
            continue
        at = datetime.fromisoformat(sent_at) + timedelta(days=rng.uniform(0.3, 6), hours=rng.uniform(0, 8))
        if at >= end:
            continue
        store.listing_status(listing["source"], listing["id"], status, at=_iso(at))
        report.statuses[status] += 1


def _open_now(store: Any, report: Report, end: datetime, sources: list[dict[str, Any]]) -> None:
    """"Ledige annoncer nu": listings from the last two weeks are still open."""
    recent = end - timedelta(days=14)
    seen: dict[str, set[str]] = {s["name"]: set() for s in sources}
    open_ids: dict[str, set[str]] = {s["name"]: set() for s in sources}
    for listing, _ in report.results:
        seen[listing["source"]].add(listing["id"])
        if datetime.fromisoformat(listing["detected_at"].replace("Z", "+00:00")) >= recent:
            open_ids[listing["source"]].add(listing["id"])
    for name in seen:
        store.demo_state(name, len(open_ids[name]), len(seen[name]))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--reset", action="store_true", help="clear the demo database and fill it again")
    parser.add_argument("--seed", type=int, default=SEED)
    parser.add_argument("--count", type=int, default=COUNT)
    parser.add_argument("--weeks", type=int, default=WEEKS)
    args = parser.parse_args(argv)

    url, token = os.environ.get("WORKER_URL"), os.environ.get("AGENT_TOKEN")
    if url and token:
        if not args.reset:
            parser.error("with a Worker, pass --reset: the demo database is cleared and filled again")
        store: Any = Store(url, token, mode="demo")  # always demo, whatever BOLIG_MODE says
    else:
        print("[demo] no WORKER_URL/AGENT_TOKEN: in-memory preview, nothing is saved", file=sys.stderr)
        store = MemoryStore()
    report = seed_demo(store, seed=args.seed, count=args.count, weeks=args.weeks,
                       log=lambda s: print(f"[demo] {s}", file=sys.stderr))
    for source, counts in sorted(report.by_source.items()):
        print(f"{source:15} {dict(counts)}")
    print(f"{'i alt':15} {dict(report.outcomes)}")
    print(f"{'udlejersvar':15} {dict(report.statuses)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
