# Setup and operations

Detection, filters, scoring and pushes run in the cloud; real submissions only happen when you allow them (see "Real submissions" below). The step-by-step setup is in the README; this note adds operational details.

```
Cloudflare Worker (every minute) → workflow_dispatch → GitHub Actions: filters → LLM score → submit or push
```

## 1. ntfy
1. Install the ntfy app and subscribe to a long random topic, e.g. `bolig-` + 20 random characters. The topic name works like a password: anyone who knows it can read along.
2. The same topic is used as `NTFY_TOPIC` in both places below.
3. Recommended: a free ntfy.sh account and an access token (*Account → Access tokens*) as `NTFY_TOKEN` in both places. Without it ntfy.sh counts the daily quota (250 messages) per IP address, and Cloudflare's addresses are shared: on 2026-11-23 the Worker's pushes were refused with HTTP 429 "daily message quota reached" although this installation had sent only a few. A refused push is kept in KV (`push:error`, cleared by the next push that gets through; `push:lasterror` is kept for 7 days) and shown under *Needs you* and *Settings → Notifications*; *Send test message* says why it failed. A refused "New listing" push is queued (`push:retry`) and sent again every minute for up to 6 hours. Before 2026-11-24 it was marked as sent before ntfy had accepted it, so one refusal lost it for good.

## 2. GitHub (the agent)
Secrets are set from a local copy that is never committed:
```bash
cp config/profile.example.yaml config/profile.yaml   # fill in
cp config/message.example.md config/message.md       # write your own text
gh secret set PROFILE_YAML < config/profile.yaml
gh secret set MESSAGE_MD < config/message.md
gh secret set GEMINI_API_KEY
gh secret set NTFY_TOPIC
```
`GEMINI_API_KEY` is free at https://aistudio.google.com/apikey (no payment card). `LLM_MODEL` overrides the default model (`gemini-3.8-flash`).

Claude instead: `gh variable set LLM_PROVIDER --body claude` and `gh secret set ANTHROPIC_API_KEY` (needs API credit; default model `claude-opus-5-5`).

Test the workflow by hand with a saved listing:
```bash
gh workflow run apply.yml -f listing="$(cat tests/fixtures/listings/kereby_28738.json)"
```

## 3. Cloudflare (the Worker)
```bash
cd worker && npm ci
npx wrangler login
npx wrangler kv namespace create STATE     # paste the id into wrangler.jsonc
npx wrangler secret put GITHUB_REPO        # e.g. owner/letting-agent
npx wrangler secret put GITHUB_TOKEN       # fine-grained PAT: this repository only, Actions: read and write
npx wrangler secret put NTFY_TOPIC
npx wrangler deploy
```
The first run per source only fills KV (seed) and starts nothing. Follow the log with `npx wrangler tail`.

## Choosing sites
A new installation follows **no sites** until you choose them:
- Dashboard → *Hjemmesider / Websites* → "Vælg fra forslag / Choose from suggestions": pick your country and add the suggested sites with one click (`config/catalog/<country>/`). Added sites are fetched from the next minute; nothing is sent until you turn on "Send for alvor / Send for real" for the site and turn off dry run.
- Or add any site from its address ("Tilføj hjemmeside / Add website"): the `suggest` workflow builds and tests an adapter, which you approve.
- Without the dashboard: copy adapters into `config/sources/` (see `config/sources/README.md`) and deploy.

Sources saved in the dashboard live in D1. Changing a file in `config/catalog/` does not change a source you already added; edit it in the dashboard (or add it again).

## Safety nets in the Worker
- **Kill switch:** `npx wrangler kv key put --binding STATE --remote ENABLED false` (turn it back on with `true` or by deleting the key), the *Active* switch at the top of the dashboard, or disable the workflow on GitHub.
- **Many new at once** (over `MAX_TRIGGERS_PER_RUN`, default 5): nothing is passed on, they are marked as seen, and a push is sent. It usually means the page or its ids changed.
- **Failures:** 5 failed runs in a row on a source give a push (then one per hour). An empty list counts as a failure, so a changed page does not make every listing look new.
- **A failed dispatch** is retried the next minute.
- **Sites fetched via GitHub** (`discover.via: github`, today Heimstaden): `.github/workflows/poll.yml` is started by the Worker every 10 minutes (`kickRelays` in the 5-minute cron dispatches it with `GITHUB_TOKEN`, like `apply.yml`; GitHub's own schedule ran 0 times in the first two hours, so it is only an hourly backup), asks the Worker which pages to fetch (`GET /api/relay`, a site that asked for a pause is left out), fetches each list page with the same User-Agent and posts it to `POST /api/relay/<source>` with the site's status and `Retry-After`. The Worker handles it exactly like a page it fetched itself. If GitHub has not posted a page for 45 minutes, the 5-minute cron counts a failed check, so the usual failure push arrives if the workflow stops (GitHub turns scheduled workflows off after 60 days without activity in the repository). Run it by hand with `gh workflow run poll.yml`. The map does not read such a site's listing pages from Cloudflare; instead `GET /api/relay` also names up to three listing pages per site whose rent or aconto is missing, and the workflow posts them to `POST /api/relay/<source>/page` (stored in `page_facts`, like the Worker's own fill). On the map a listing whose aconto is unknown is "might match" (amber), never a match, unless its rent alone is already over the limit.

## Free-tier limits (check when deploying)
- Gemini API free tier: free for e.g. `gemini-3.8-flash`. Per-minute/per-day limits are at https://aistudio.google.com/rate-limit (per project). The agent only calls the LLM for listings that pass the hard filters, so it is a few calls a day. Hitting the limit gives an error push.
- The free tier is often busy (503 "high demand"). Every call therefore has a 60 s timeout and 3 attempts, and if `gemini-3.8-flash` fails, `gemini-3.5-flash-lite` is tried (change with `LLM_FALLBACK_MODEL`). The first live test on 2026-11-20 took 2 min 7 s from start to score, so expect minutes rather than seconds at times. In the EEA, Google's paid-tier data terms also apply to the free tier, so prompts are not used to improve their products (terms as of 2026-11-20).
- Workers free: 100,000 requests/day and **10 ms CPU per invocation**. Parsing is designed to be cheap (JSON.parse, HTMLRewriter, YAML converted at build time), but CPU use has **not been measured** yet. Check "CPU time" in the Cloudflare dashboard after deploying.
- KV free: 100,000 reads and 1,000 writes/day. The Worker reads about 7,000 times/day and only writes when something changes.
- GitHub Actions: 2,000 free minutes/month for a private repository; one run takes about 1 minute. Unlimited for a public repository. `poll.yml` runs about 144 times a day (about 20 s each, billed as 1 minute each), roughly 4,300 minutes a month, so in a private repository turn it off or fetch less often.

## Local
```bash
python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/python -m pytest
.venv/bin/python -m agent.run --listing "$(cat tests/fixtures/listings/kereby_28738.json)"   # calls the LLM
cd worker && npm ci && npm test
npx wrangler dev --test-scheduled   # and: curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"
```
Without `NTFY_TOPIC` pushes are printed to the terminal, and without `GITHUB_TOKEN` the Worker only logs what it would have started.

## Measured live (2026-11-20)
- Deployed around 13:52 UTC; first cron run at 14:00 (seed: 28 CEJ, 17 Kereby). New cron triggers can take up to 15 min.
- Worker detects a listing → workflow started: **5 s** (14:08:26 → 14:08:31).
- Detection → agent running in Actions: **21 s** (runner start-up).
- LLM score with the Gemini free tier: **about 2 min** when busy (the fallback model answered). The whole chain to the push: about 2.5 min.

## Dashboard (optional)
Turned on by setting a password on the Worker. Choose a long password; it also signs the login cookie, so a new password signs everyone out:
```bash
cd worker && npx wrangler secret put DASHBOARD_PASSWORD
```
Then open the Worker's address (`https://bolig-agent.<account>.workers.dev`) and sign in.

The dashboard has four sections: **Listings**, **Applications**, **Criteria** and **Settings**. On a phone they sit in a bar at the bottom, and the dashboard can be added to the home screen as an app (`manifest.webmanifest`).

- **Listings (home):** a status line (websites followed, last check from the D1 table `heartbeat`, whether the agent is ready to apply by itself: "Ready: applying automatically on 3 websites" or "2 things missing before applying automatically"; tap it for **"Ready to apply?"**, a checklist of everything automatic applying needs: the agent is active, dry run is off (and no `FORCE_DRY_RUN`), at least one website with "Send for real" (and why the others can only push), name, email and phone filled in, an application text without placeholders like `[skriv selv]` that fits each site's character limit, plus the score threshold and today's use of the daily limit; each item has a fix button. Applicant details or a text kept only in GitHub secrets cannot be seen there and show as "?". Computed in the browser from the settings and overview, `readiness()` in `public/app.js`), "Needs you" (listings to apply for yourself, viewings within two days, failing websites), and listing cards with price, size, score and result. A card opens a sheet with the facts, the LLM's reason, ✓/✗ per wish (`wishes` in the scored event), the landlord's answer and the history. Photos are shown when the listing had one (`listings.image`). Star or hide a listing with the buttons on the card, or swipe right/left on a phone (`listings.starred`, `listings.dismissed`; hiding can be undone). **List / Map**: the map shows the listings that are open on the followed websites right now (see "Map" below).
- **Applications:** a board (applied, viewing, offer, rejected/declined) with upcoming viewings (each can be saved to your calendar as an .ics file) and "I have found a home" (turns the agent off and lists open applications and viewings to cancel; nothing is withdrawn automatically). **Insights**: key figures, the response rate per website and per application text (from the answers you record), websites, charts and the latest events.
- **Send with one tap:** pushes for a listing the agent could send but did not (dry run, no "Send for real", or a low score) carry a *Send ansøgning* / *Søg alligevel* button; the listing sheet has *Send application now* (live only). The button POSTs to `/api/apply-now/<token>`: the agent signs the link (`agent/applylink.py`, HMAC with `AGENT_TOKEN`, one listing, 12 hours), the Worker checks it (`src/sendnow.ts`) and starts `apply.yml` with `send_now=true`, which sends that listing even in dry run or below the score threshold. `FORCE_DRY_RUN`, the kill switch, the daily limit, the duplicate check and the captcha/changed-form checks still apply, a second tap within 10 minutes starts nothing, and the example text is never sent. Anyone who can read your ntfy topic can press the button, which is one more reason to keep the topic secret.
- **Criteria:** "what you missed" (slightly looser criteria and how many more listings they would have matched in the last 4 weeks, with a *Try* button that fills in the form), a map where a tap chooses or removes an area (the postcode at that point; a Copenhagen neighbourhood as a whole), the hard requirements with neighbourhood buttons for Copenhagen, and an estimate of how many listings matched per week over the last four weeks.
- **Pauses (Retry-After):** a site that answers 429, or 503 with `Retry-After`, is paused for as long as it asks (clamped to 1 minute to 6 hours; a 429 without the header gives 15 minutes), stored as KV `backoff:<source>` with that TTL. While paused, neither the poll nor the background fill sends it anything, the failure count is reset and no failure push is sent; the dashboard shows "Paused until 14:05" for the site and under the map. Found 2026-11-23: Heimstaden's Wordfence answered Cloudflare with 503 "Exceeded the maximum number of requests per minute for crawlers" and `Retry-After: 3600`, while the same page loaded fine from a home connection.
- **Price check:** every listing the cron sees with a postcode and m² is kept once in D1 (`price_obs`, written when a list changes; a rent read later from the listing page is filled in), plus the listings the agent looked at. Rent per m² without aconto is compared with the median for the same postcode (at least 5 listings), else the postcodes around it (2100 → 21xx), else nothing is said: "under" at −10 % or more, "over" at +10 % or more, "typical" between. Shown on the listing cards, in the listing sheet and the map popup (`price_ref` in the overview; `public/app.js` priceCheck mirrors `worker/src/price.ts`) and as a line in the "New listing" push. Display only. Migration `0010_price_obs.sql` seeds it from the current snapshots.
- **Map:** the cron saves the open listings of each website in D1 (`active_snapshot`) when they change, so `GET /ui/api/active` reads only the database: opening the map sends no request to the landlords and uses little CPU. A separate cron (`*/2 * * * *`, its own CPU budget, skipped when the agent is switched off) fills in the rest in the background: each run reads one listing page for a missing price with the adapter's `detail` rules (`worker/src/detail.ts`, the price part of `agent/detail.py`; kept in `page_facts`, a failed read retried after a week) and places three addresses with OpenStreetMap's Nominatim (identifying User-Agent, one request a second, cached in `geocode`; the address, else the postcode's centre, marked as approximate). Within a few hours every open listing has a price and a place, and new listings follow as they come. This is display only and never starts an application. Demo and test place their made-up listings by postcode only.
- **Criteria → LLM assessment:** soft wishes as a list with a weight (must / important / nice / avoid) and clickable suggestions; which listing facts the LLM may see (description, address/floor, price per m², year built …, never your personal details); the score to apply from (`min_score`); a preview of exactly what the LLM gets. An old free-text wish is split into items the first time it is opened and is used by the agent until you save.
- **Settings → Notifications:** "Connect your phone" (the ntfy app, your topic shown on request in live mode, and "Send test message", which pushes to `NTFY_TOPIC` in live mode only), rules for a "New listing" push the moment the Worker finds a listing (websites, postcodes or area names, rent, rooms, m²; an empty rule = every new listing), stored as `notify.rules` in the profile, with a table of which recent listings would have matched and an estimate of pushes per week. The agent's optional pushes: sent (`on_submitted`), not sent (`on_skipped`), a failing website (`on_site_errors`), filtered listings and "low score" from `notify_min_score`. **Quiet hours** (`notify.quiet_hours`): pushes in the window still arrive, with priority 2 (no sound or vibration), in the time zone of the profile's country.
- **Settings → General:** language, Live / Demo / Test, the setup guide (area and budget, size and wishes, about you, your text, websites; it opens by itself on a new installation and saves after each step, starting in dry run), and sign out.
- **Application text:** several application texts, each in its own tab. The first is the default; the others have a rule (websites, postcodes, rooms) stored as `message_rules` in the profile. Character counter against the landlords' limits, preview, and a table of which text the latest listings would get.
- **Language:** DA/EN under Settings → General and on the login page (the default follows the browser).
- **Applicant:** *Basic details* (name, email, phone, date of birth, adults, children, move-in date) plus one tab per followed website, generated by `siteNeeds()` in `public/app.js`: the built-in flows' needs (`FLOW_NEEDS`, matching `agent/submit/boligio.py` and `jorato.py`) and any `{applicant.…}` / `{takeover_date}` in the adapter's `submit.fields`. An `{applicant.x}` that is not a basic detail becomes a text field on that website's tab (`profile.applicant.x`, which the agent already fills in). A value asked by several websites is stored once and shows "Also used by …". Websites without a form say so. Missing fields show on the tab and in "Ready to apply?".
- **Criteria / Applicant / Application text** are stored in D1 with a version number. The agent uses them from the next run (`PROFILE_YAML`/`MESSAGE_MD` are only a fallback).
- **Websites:** choose sites from the suggestions for your country, turn sites on/off, allow real submissions per site. **Add website:** paste the address of the page with available homes and press "Build automatically" (runs the `suggest` workflow on GitHub, about 1–2 min). The proposal opens in fields with a test result; adjust and press "Approve and save". "Fill in yourself" gives the same fields empty. "Test" fetches the page once and shows what the adapter finds.
- **Change log:** every version, with restore.
- Without `DASHBOARD_PASSWORD` the dashboard routes answer 404 and everything runs with ntfy only.

- **Live / Demo / Test** (Settings → General, remembered in the browser): each mode has its own D1 database (`bolig-agent`, `bolig-agent-demo`, `bolig-agent-test`) and its own KV prefix (`demo:`, `test:`). The Worker chooses from the `X-Bolig-Mode` header, so demo and test cannot read or change real data. Cron always runs live.
- **Demo:** example data made by the real agent (`agent/demo.py`, ~150 invented listings through `run.process` with fake landlord pages, rule-based score, no LLM, no push). Make new data with "Make new demo data" in the banner or `gh workflow run demo.yml`. "Add website" shows a fixed example proposal. **Public link:** `https://bolig-agent.<account>.workers.dev/demo` needs no login and can only show, not change.
- **Test (System check):** (1) Worker checks: D1, KV, each source's list page (read only), the GitHub token, the agent API; with "Real integrations" also a push with `[TEST]`. (2) The whole chain: the Worker puts a synthetic profile, text and a sandbox source in the test database and starts `apply.yml` with `mode=test`. The listing and the form live on the Worker itself (`/sandbox/<id>/…`, open for 2 hours per run); the agent refuses everything outside the sandbox. Mock = rule-based score and push only in the log; real = one Gemini call and a `[TEST]` push. Measured 2026-11-20: both runs "submitted", the form received by the sandbox, the live database unchanged.

Local: put `DASHBOARD_PASSWORD` and `AGENT_TOKEN` in `worker/.dev.vars` (git-ignored), run `npx wrangler d1 migrations apply <db> --local` for all three databases and `npx wrangler dev`. Demo data locally: `WORKER_URL=http://localhost:8799 AGENT_TOKEN=… BOLIG_MODE=demo python -m agent.demo --reset`.

## Real submissions
The Worker starts the workflow with `dry_run=false`, so the profile decides whether anything is sent. A real submission only happens when **all** of these hold:
1. Dashboard → Websites: "Dry run for all" is **off**.
2. The source has "Send for real" turned on (`limits.live_sources`).
3. The source has `submit.mode: http` with a complete setup (e.g. the form's CSS selector and at least one field). Manual and LLM sources never send, and an incomplete setup stops with a push. If the page has a captcha, the agent always stops.
4. Storage answers: the claim in D1 is approved (not applied before, daily limit not reached, kill switch not on).

Emergency brakes: the *Active* switch at the top of the dashboard, `ENABLED=false` in KV, `FORCE_DRY_RUN=true` as a variable on the Worker, or disable the `apply` workflow on GitHub.

## LLM proposals for unknown forms
```bash
python -m agent.submit.fallback_agent https://landlord.example/home/123
```
Prints a proposed `submit:` block (flow `form_post`) and the request it would make. Nothing is sent. Sources with `submit.mode: llm` get the proposal in the push and under "Details" in the dashboard.
