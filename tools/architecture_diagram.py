"""Generates docs/architecture-light.svg and docs/architecture-dark.svg.

    python tools/architecture_diagram.py

Hand-laid SVG (no dependencies). Edit the content below and re-run; both themes
are built from the same layout. README.md shows the right one for GitHub's theme.
"""

from __future__ import annotations

from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path(__file__).resolve().parent.parent / "docs"
W, H = 1640, 1130

THEMES = {
    "light": {
        "bg": "#ffffff", "text": "#0f172a", "muted": "#475569", "faint": "#94a3b8",
        "card": "#ffffff", "card_border": "#e2e8f0", "shadow": "#0f172a", "shadow_op": "0.07",
        "line": "#64748b", "pill_bg": "#ffffff",
        "lanes": {
            "src": ("#f1f5f9", "#cbd5e1", "#475569"),
            "cf": ("#fff7ed", "#fed7aa", "#ea6c0a"),
            "gh": ("#eef2ff", "#c7d2fe", "#4f46e5"),
            "you": ("#ecfdf5", "#a7f3d0", "#059669"),
        },
        "ok": ("#dcfce7", "#15803d"), "warn": ("#fef3c7", "#b45309"), "info": ("#e0e7ff", "#4338ca"),
        "stop": ("#fee2e2", "#b91c1c"),
    },
    "dark": {
        "bg": "#0d1117", "text": "#e6edf3", "muted": "#9da7b3", "faint": "#6e7681",
        "card": "#161b22", "card_border": "#30363d", "shadow": "#000000", "shadow_op": "0.35",
        "line": "#8b949e", "pill_bg": "#0d1117",
        "lanes": {
            "src": ("#151a21", "#30363d", "#9da7b3"),
            "cf": ("#1f1610", "#5c3a1e", "#f6a35b"),
            "gh": ("#14162b", "#33376b", "#8c8cff"),
            "you": ("#0f1f1a", "#1f5141", "#3fd29a"),
        },
        "ok": ("#12301f", "#4ade80"), "warn": ("#33260b", "#fbbf24"), "info": ("#1e2350", "#a5b4fc"),
        "stop": ("#3a1414", "#f87171"),
    },
}


class SVG:
    def __init__(self, t: dict) -> None:
        self.t = t
        self.parts: list[str] = []
        self.marker_colors: set[str] = set()

    def add(self, s: str) -> None:
        self.parts.append(s)

    def text(self, x, y, s, size=12, weight=400, color=None, anchor="start", cls="", opacity=None):
        color = color or self.t["text"]
        op = f' opacity="{opacity}"' if opacity else ""
        c = f' class="{cls}"' if cls else ""
        if cls == "mono":
            c += ' xml:space="preserve"'
        self.add(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" fill="{color}" '
                 f'text-anchor="{anchor}"{c}{op}>{escape(s)}</text>')

    def rect(self, x, y, w, h, fill, stroke=None, r=12, shadow=False, dash=None, sw=1):
        st = f' stroke="{stroke}" stroke-width="{sw}"' if stroke else ""
        d = f' stroke-dasharray="{dash}"' if dash else ""
        f = ' filter="url(#shadow)"' if shadow else ""
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"{st}{d}{f}/>')

    def pill(self, x, y, label, colors, size=11, anchor="start"):
        bg, fg = colors
        w = int(len(label) * size * 0.58) + 18
        x0 = x - w if anchor == "end" else (x - w / 2 if anchor == "middle" else x)
        self.add(f'<rect x="{x0}" y="{y - size - 4}" width="{w}" height="{size + 10}" rx="{(size + 10) / 2}" fill="{bg}"/>')
        self.text(x0 + w / 2, y + 1, label, size=size, weight=600, color=fg, anchor="middle")
        return w

    def card(self, x, y, w, h, title, lines, accent, icon=None, mono=False, badge=None):
        self.rect(x, y, w, h, self.t["card"], self.t["card_border"], r=12, shadow=True)
        self.add(f'<rect x="{x}" y="{y + 12}" width="3" height="{h - 24}" rx="1.5" fill="{accent}"/>')
        tx = x + 18
        if icon:
            self.add(f'<g transform="translate({x + 16},{y + 14})">{icon(accent)}</g>')
            tx = x + 46
        self.text(tx, y + 29, title, size=14, weight=700)
        if badge:
            self.pill(x + w - 14, y + 28, badge[0], badge[1], size=10, anchor="end")
        for i, line in enumerate(lines):
            self.text(x + 18, y + 54 + i * 19, line, size=12 if not mono else 11.5, color=self.t["muted"],
                      cls="mono" if mono else "")

    def arrow(self, d, color=None, dash=None, width=1.6, both=False, marker="arrow"):
        color = color or self.t["line"]
        self.marker_colors.add(color)
        mid = f"{marker}-{color.lstrip('#')}"  # one marker per colour: context-stroke is not supported everywhere
        ds = f' stroke-dasharray="{dash}"' if dash else ""
        ms = f' marker-start="url(#{mid})"' if both else ""
        self.add(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{width}"{ds}{ms} '
                 f'marker-end="url(#{mid})" stroke-linecap="round" stroke-linejoin="round"/>')

    def label(self, x, y, s, color=None):
        color = color or self.t["muted"]
        w = int(len(s) * 6.3) + 16
        self.add(f'<rect x="{x - w / 2}" y="{y - 12}" width="{w}" height="20" rx="10" fill="{self.t["pill_bg"]}" '
                 f'stroke="{self.t["card_border"]}"/>')
        self.text(x, y + 2, s, size=11, weight=600, color=color, anchor="middle")


# ---------------------------------------------------------------- icons (24x24, stroke = accent)
def ic(path):
    return lambda c: (f'<g fill="none" stroke="{c}" stroke-width="1.8" stroke-linecap="round" '
                      f'stroke-linejoin="round">{path}</g>')


CLOCK = ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')
CLOUD = ic('<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.5 3.5 0 0 0 7 18z"/>')
DB = ic('<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>')
KEY = ic('<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2"/>')
CHART = ic('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>')
SPARK = ic('<path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>')
FORM = ic('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>')
BELL = ic('<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>')
USER = ic('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>')
HOUSE = ic('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>')


def build(theme: str) -> str:
    t = THEMES[theme]
    s = SVG(t)
    lanes = t["lanes"]

    # ---------------------------------------------------------------- header
    s.add(f'<rect width="{W}" height="{H}" fill="{t["bg"]}"/>')
    s.add(f'<g transform="translate(40,26) scale(0.42)">{LOGO}</g>')
    s.text(104, 58, "Letting Agent · architecture", size=26, weight=800)
    s.text(104, 84, "From a new listing on a landlord's site to an application through their own form, in about 1–3 minutes.",
           size=14, color=t["muted"])

    # ---------------------------------------------------------------- lanes
    LT, LB = 110, 930
    lane_defs = [
        ("src", 30, 260, "Sites you follow", "chosen by you · polled, read-only"),
        ("cf", 310, 470, "Cloudflare", "Worker · KV · D1 — free tier"),
        ("gh", 800, 480, "GitHub Actions", "apply.yml — one run per new listing"),
        ("you", 1300, 310, "Outside services & you", "LLM, landlords, phone, browser"),
    ]
    for key, x, w, title, sub in lane_defs:
        tint, border, accent = lanes[key]
        s.rect(x, LT, w, LB - LT, tint, border, r=20)
        s.add(f'<rect x="{x + 20}" y="{LT + 18}" width="28" height="4" rx="2" fill="{accent}"/>')
        s.text(x + 20, LT + 44, title, size=17, weight=800, color=accent)
        s.text(x + 20, LT + 63, sub, size=12, color=t["muted"])

    # ---------------------------------------------------------------- lane A: sources
    src_accent = lanes["src"][2]
    # Generic kinds of sites, not specific landlords: you choose your own sites.
    sources = [
        ("JSON endpoint", ["listings behind the page", "polled every minute"], ("auto apply", t["ok"])),
        ("HTML listing cards", ["read with CSS selectors", "heavy pages every 5 min"], ("auto apply", t["ok"])),
        ("Booking system", ["e.g. Jorato", "books a free viewing slot"], ("auto apply", t["ok"])),
        ("No form on the site", ["e-mail or phone only", "you apply from the push"], ("push only", t["warn"])),
        ("Captcha on the form", ["never worked around", "you apply from the push"], ("push only", t["warn"])),
    ]
    sy = 190
    src_centers = []
    for name, lines, badge in sources:
        s.card(50, sy, 220, 108, name, lines, src_accent, icon=HOUSE, badge=None)
        s.pill(68, sy + 96, badge[0], badge[1], size=10)
        src_centers.append(sy + 54)
        sy += 120
    s.rect(50, sy + 2, 220, 64, "none", lanes["src"][1], r=12, dash="4 4")
    s.text(64, sy + 26, "Suggestions per country, or any", size=11.5, weight=600, color=t["muted"])
    s.text(64, sy + 46, "site added from its URL", size=11.5, color=t["muted"])

    # ---------------------------------------------------------------- lane B: Cloudflare
    cf_accent = lanes["cf"][2]
    s.card(330, 190, 430, 64, "Cron triggers", [], cf_accent, icon=CLOCK)
    s.text(500, 219, "* * * * *", size=12, color=t["muted"], cls="mono")
    s.text(578, 219, "every minute", size=12, color=t["muted"])
    s.text(500, 239, "*/5 * * * *", size=12, color=t["muted"], cls="mono")
    s.text(592, 239, "heavy pages", size=12, color=t["muted"])

    s.card(330, 274, 430, 206, "Worker · poll & detect", [
        "1  Fetch each source — polite User-Agent, 1 request",
        "2  Extract with its adapter (JSON path / HTMLRewriter)",
        "3  Normalize: id, address, zip, m², rooms, rent, date",
        "4  Diff against the IDs it has seen (KV)",
        "5  First run only records · burst guard · fail alerts",
        "→  workflow_dispatch for every new open listing",
    ], cf_accent, icon=CLOUD)

    s.card(330, 500, 205, 118, "KV", ["seen IDs per source", "kill switch ENABLED", "failure counters"],
           cf_accent, icon=KEY)
    s.card(555, 500, 205, 118, "D1 · SQLite", ["listings · events", "submissions · viewings", "settings + history"],
           cf_accent, icon=DB)

    s.card(330, 638, 430, 124, "API · /api/*  (AGENT_TOKEN)", [
        "GET   /api/config     criteria, applicant, text, sites",
        "POST  /api/claim      dedup · daily limit · viewing slot",
        "POST  /api/event      every decision, with timing",
        "GET   /api/viewings   booked viewing times",
    ], cf_accent, icon=KEY, mono=True)

    s.card(330, 782, 430, 128, "Dashboard · password login", [
        "Overview, charts, upcoming viewings, events",
        "Listings + landlord replies (viewing, offer, rejected)",
        "Edit criteria, applicant, text and sites — versioned",
        "Test an adapter against the live page before saving",
    ], cf_accent, icon=CHART)

    # ---------------------------------------------------------------- lane C: GitHub Actions
    gh_accent = lanes["gh"][2]
    steps = [
        ("Load settings", "GET /api/config → criteria, applicant, text, sites"),
        ("Hard filters — no LLM", "area · m² · rooms · rent; most listings stop here"),
        ("Read the listing page", "description, aconto, year built; staff contacts removed"),
        ("LLM score 0–100", "against your wishes; returns only a score + reason"),
        ("Prepare the application", "your text (template by rule) · profile values only"),
        ("Claim in D1 — atomic", "no duplicate · daily limit · kill switch · free slot"),
        ("Submit over HTTP", "or dry-run: the request is built and shown, not sent"),
        ("Log & notify", "event with timing → D1 · push → your phone"),
    ]
    step_y = []
    for i, (title, sub) in enumerate(steps):
        y = 190 + i * 88
        step_y.append(y + 37)
        s.rect(820, y, 440, 74, t["card"], t["card_border"], r=12, shadow=True)
        s.add(f'<circle cx="{850}" cy="{y + 37}" r="15" fill="{gh_accent}"/>')
        s.text(850, y + 42, str(i + 1), size=14, weight=800, color="#ffffff", anchor="middle")
        s.text(878, y + 32, title, size=14, weight=700)
        s.text(878, y + 53, sub, size=12, color=t["muted"])
        if i < len(steps) - 1:
            s.add(f'<path d="M850 {y + 54} V{y + 86}" stroke="{gh_accent}" stroke-width="2" opacity="0.5"/>')
    s.pill(1040, 914, "captcha · changed form · unknown question → stop + push", t["stop"], size=11, anchor="middle")

    # ---------------------------------------------------------------- lane D: outside
    you_accent = lanes["you"][2]
    s.card(1320, 190, 270, 112, "LLM API", ["Gemini free tier · Claude optional", "scores + unknown-form proposals",
                                            "never writes a form value"], you_accent, icon=SPARK)
    s.card(1320, 330, 270, 130, "Landlord forms", ["contact form · viewing booking", "· Contact Form 7 · plain HTML",
                                                   "read live before each send", "captcha → stop + push"],
           you_accent, icon=FORM)
    s.card(1320, 488, 270, 112, "ntfy push", ["match · sent · skipped · error", "no personal data in pushes",
                                              "→ your phone"], you_accent, icon=BELL)
    s.card(1320, 628, 270, 112, "Your browser", ["dashboard on workers.dev", "results, replies, settings",
                                                 "kill switch"], you_accent, icon=USER)

    # ---------------------------------------------------------------- arrows
    col = t["line"]
    # sources -> worker
    for i, cy in enumerate(src_centers):
        ty = 330 + i * 30
        s.arrow(f"M270 {cy} C 298 {cy}, 300 {ty}, 328 {ty}", color=col, width=1.4)
    s.label(290, 162, "HTTP GET", color=t["muted"])
    # cron -> worker
    s.arrow("M545 254 V272", color=cf_accent, width=2)
    # worker <-> KV, API <-> D1
    s.arrow("M432 480 V498", color=cf_accent, width=2, both=True)
    s.arrow("M657 618 V636", color=cf_accent, width=2, both=True)
    # dashboard -> D1 (right side)
    s.arrow("M760 846 H772 V560 H762", color=cf_accent, width=1.6, dash="5 4", both=True)
    # worker -> step 1 (workflow_dispatch)
    s.arrow(f"M760 300 C 790 300, 790 {step_y[0]}, 818 {step_y[0]}", color=gh_accent, width=2.4)
    s.label(678, 168, "workflow_dispatch · ~5 s  →", color=gh_accent)
    # steps <-> API bus
    bus_x = 790
    for i in (0, 5, 7):
        s.add(f'<path d="M{bus_x} {step_y[i]} H818" stroke="{gh_accent}" stroke-width="1.6" stroke-dasharray="5 4"/>')
        s.add(f'<circle cx="{bus_x}" cy="{step_y[i]}" r="3.5" fill="{gh_accent}"/>')
    s.add(f'<path d="M{bus_x} {step_y[0] + 30} V{step_y[7]}" stroke="{gh_accent}" stroke-width="1.6" stroke-dasharray="5 4"/>')
    s.arrow(f"M{bus_x} 700 H762", color=gh_accent, width=1.6, dash="5 4")
    s.add(f'<circle cx="{bus_x}" cy="700" r="3.5" fill="{gh_accent}"/>')
    # step 4 -> LLM, step 7 -> forms, step 8 -> ntfy
    s.arrow(f"M1260 {step_y[3]} C 1290 {step_y[3]}, 1290 246, 1318 246", color=you_accent, width=2, both=True)
    s.arrow(f"M1260 {step_y[6]} C 1290 {step_y[6]}, 1290 395, 1318 395", color=you_accent, width=2.4)
    s.arrow(f"M1260 {step_y[7]} C 1292 {step_y[7]}, 1292 544, 1318 544", color=you_accent, width=2)
    # browser <-> dashboard, routed under the lanes
    s.arrow("M1455 740 V958 H545 V912", color=you_accent, width=1.8, dash="6 4", both=True)
    s.label(1000, 958, "HTTPS · password · signed session cookie", color=you_accent)

    # ---------------------------------------------------------------- footer: safety + timing
    fy = 1010
    s.text(40, fy, "Safety nets", size=14, weight=800)
    chips = [("Dry-run by default", t["info"]), ("No duplicates (atomic in D1)", t["info"]),
             ("Daily limit", t["info"]), ("Kill switch", t["info"]), ("Captcha / login → stop", t["stop"]),
             ("LLM never fills a form field", t["ok"]), ("Your text, never the LLM's", t["ok"]),
             ("Personal data only in secrets / D1", t["ok"])]
    cx = 150
    for label, colors in chips:
        cx += s.pill(cx, fy, label, colors, size=11) + 10

    ty = 1075
    s.text(40, ty + 4, "Timing", size=14, weight=800)
    marks = [("new listing", ""), ("detected", "≤ 1 min"), ("dispatched", "~5 s"), ("runner up", "~20 s"),
             ("scored", "10 s – 2 min"), ("submitted", "< 1 s")]
    x0, x1 = 150, 1590
    s.add(f'<path d="M{x0} {ty} H{x1}" stroke="{t["card_border"]}" stroke-width="3" stroke-linecap="round"/>')
    step = (x1 - x0) / (len(marks) - 1)
    for i, (name, dur) in enumerate(marks):
        x = x0 + i * step
        s.add(f'<circle cx="{x}" cy="{ty}" r="6" fill="{gh_accent if i else t["faint"]}"/>')
        s.text(x, ty - 14, name, size=12, weight=600, anchor="middle" if 0 < i < len(marks) - 1 else ("start" if i == 0 else "end"))
        if dur:
            s.text(x - step / 2, ty + 22, dur, size=11.5, color=t["muted"], anchor="middle")

    defs = f"""<defs>
  <filter id="shadow" x="-10%" y="-10%" width="120%" height="140%">
    <feDropShadow dx="0" dy="1.5" stdDeviation="2.2" flood-color="{t['shadow']}" flood-opacity="{t['shadow_op']}"/>
  </filter>
""" + "".join(
        f'<marker id="arrow-{c.lstrip("#")}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" '
        f'orient="auto-start-reverse"><path d="M0 1 L9 5 L0 9 z" fill="{c}"/></marker>'
        for c in sorted(s.marker_colors)) + "</defs>"
    style = """<style>
  text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
</style>"""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" '
            f'aria-labelledby="title desc"><title id="title">Letting Agent architecture</title>'
            f'<desc id="desc">The landlord websites you follow are polled by a Cloudflare Worker, which starts a GitHub Actions run per '
            f'new listing: hard filters, LLM score, prepare, claim in D1, submit, notify.</desc>'
            f'{style}{defs}' + "\n".join(s.parts) + "</svg>\n")


LOGO = (Path(__file__).resolve().parent.parent / "docs" / "logo.svg").read_text(encoding="utf-8")
LOGO = LOGO[LOGO.index(">", LOGO.index("<svg")) + 1: LOGO.rindex("</svg>")].replace('id="bg"', 'id="logo-bg"').replace(
    "url(#bg)", "url(#logo-bg)").replace('<title id="t">bolig-agent</title>', "")

if __name__ == "__main__":
    for name in THEMES:
        path = OUT / f"architecture-{name}.svg"
        path.write_text(build(name), encoding="utf-8")
        print(f"wrote {path.relative_to(OUT.parent)}")
