"""Fills CEJ's (boligio) contact wizard with fake data and prints the request it would send.

Every non-GET request is aborted, so nothing is ever submitted. Use it to re-check
the form after the site changes:

    python tools/capture_cej_form.py https://udlejning.cej.dk/boliger/<id>
"""
import json, sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1]
captured = []

def guard(route, request):
    if request.method != "GET":
        captured.append({"method": request.method, "url": request.url,
                         "headers": {k: v for k, v in request.headers.items() if k.lower() in ("content-type", "accept", "x-remix-request")},
                         "body": request.post_data})
        route.abort()
    else:
        route.continue_()

with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={"width": 1280, "height": 1000}, user_agent="bolig-agent/0.1 (form capture, no submission)")
    page.route("**/*", guard)
    page.goto(URL, wait_until="networkidle")
    # Remove the cookie banner instead of answering it.
    page.evaluate("""() => { for (const f of document.querySelectorAll('form[action="/?index"]')) { let n = f; while (n.parentElement && n.parentElement !== document.body) n = n.parentElement; n.remove(); } }""")
    form = page.locator("form.mt-4.space-y-4").first
    form.locator("input[name=name]").fill("Test Testesen")
    form.locator("input[name=email]").fill("test@example.invalid")
    form.locator("input[name=phone]").fill("00000000")
    page.get_by_role("button", name="Næste").first.click()
    page.wait_for_timeout(800)
    ta = page.locator("textarea").first
    ta.fill("TEST - ikke en rigtig ansøgning")
    page.get_by_role("button", name="Næste").first.click()
    page.wait_for_timeout(800)
    step3 = page.locator('form[action="/kontakt"]')
    print("step3 fields:", json.dumps(step3.evaluate("""f => [...f.elements].map(e => ({tag: e.tagName, type: e.type, name: e.name, value: e.type === 'hidden' ? e.value : e.value, req: e.required}))"""), ensure_ascii=False, indent=1))
    step3.locator("input[name=birthDate]").fill("1990-01-31")
    radios = step3.locator("input[type=radio]")
    print("radio count", radios.count())
    # pick 'couple' and 'employed' if present, plus the 'children' checkbox
    for sel in ['input[name=type][value=family]', 'input[name=occupation][value=employed]', 'input[name="details.children"]']:
        loc = step3.locator(sel)
        if loc.count():
            loc.first.check(force=True)
    page.get_by_role("button", name="Send").first.click()
    page.wait_for_timeout(2000)
    b.close()

print("CAPTURED:", json.dumps(captured, ensure_ascii=False, indent=1))
