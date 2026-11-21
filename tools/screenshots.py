"""Screenshots of the dashboard for the README and releases, always in demo mode.

    DASHBOARD_URL=http://localhost:8799 DASHBOARD_PASSWORD=... python tools/screenshots.py

Run against a local `wrangler dev` with demo data (`python -m agent.demo --reset`).
The script switches to demo mode and refuses to take pictures otherwise, so only
synthetic example data ends up in docs/screenshots/. Needs `pip install -e '.[screenshots]'`
and `python -m playwright install chromium`.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

OUT = Path(__file__).resolve().parent.parent / "docs" / "screenshots"


def show_tab(page: Page, tab: str) -> None:
    page.click(f'nav [data-tab="{tab}"]')
    page.wait_for_timeout(500)
    page.evaluate("window.scrollTo(0, 0)")


def shoot(page: Page, name: str, *, full: bool = False, clip_to: str | None = None) -> None:
    path = OUT / f"{name}.png"
    if clip_to:
        # The sticky header would otherwise be painted into the middle of element shots.
        page.add_style_tag(content="header, .sticky-bar { position: static !important; }")
        page.locator(clip_to).first.screenshot(path=path)
    else:
        page.screenshot(path=path, full_page=full)
    print("wrote", path.relative_to(OUT.parent.parent))


def main() -> int:
    base = os.environ.get("DASHBOARD_URL", "http://localhost:8799").rstrip("/")
    password = os.environ.get("DASHBOARD_PASSWORD")
    if not password:
        print("set DASHBOARD_PASSWORD (the local test password)", file=sys.stderr)
        return 2
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for lang, scheme, size, suffix in [("en", "light", (1280, 860), ""), ("en", "dark", (1280, 860), "-dark"),
                                           ("da", "light", (1280, 860), "-da")]:
            ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, color_scheme=scheme,
                                      device_scale_factor=2, locale="en-GB" if lang == "en" else "da-DK")
            ctx.add_init_script(f"localStorage.setItem('bolig-lang','{lang}'); localStorage.setItem('bolig-mode','demo');")
            page = ctx.new_page()
            page.goto(f"{base}/login")
            page.fill('input[name="password"]', password)
            page.click('button[type="submit"]')
            page.wait_for_url(f"{base}/")
            page.wait_for_timeout(2500)
            if page.evaluate("document.body.dataset.mode") != "demo":
                print("not in demo mode; refusing to take screenshots", file=sys.stderr)
                return 1
            shoot(page, f"overview{suffix}")
            if suffix:
                ctx.close()
                continue
            show_tab(page, "listings")
            page.locator("#listings button").first.click()
            page.wait_for_timeout(800)
            shoot(page, "listings")
            show_tab(page, "criteria")
            page.locator("#scoring").scroll_into_view_if_needed()
            page.evaluate("document.querySelector('#scoring details').open = true")
            shoot(page, "llm-assessment", clip_to="#scoring")
            show_tab(page, "message")
            page.locator(".template-strip .tpl").nth(1).click()
            page.wait_for_timeout(300)
            shoot(page, "templates", clip_to="#tab-message .card")
            show_tab(page, "sources")
            page.evaluate("openCatalog()")
            page.wait_for_timeout(500)
            shoot(page, "websites", clip_to="#source-editor")
            ctx.close()
        # Phone, dark
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, color_scheme="dark", device_scale_factor=3,
                                  is_mobile=True, has_touch=True)
        ctx.add_init_script("localStorage.setItem('bolig-lang','en'); localStorage.setItem('bolig-mode','demo');")
        page = ctx.new_page()
        page.goto(f"{base}/login")
        page.fill('input[name="password"]', password)
        page.click('button[type="submit"]')
        page.wait_for_url(f"{base}/")
        page.wait_for_timeout(2500)
        if page.evaluate("document.body.dataset.mode") == "demo":
            shoot(page, "phone")
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
