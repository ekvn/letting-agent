<p align="center"><img src="docs/logo.svg" alt="" width="96" height="96"></p>
<p align="center"><a href="https://buymeacoffee.com/lejeboligagent"><img src="docs/buy-me-a-coffee.png" alt="Buy me a coffee" height="44"></a></p>
<h1 align="center">Letting Agent</h1>
<p align="center">Watches landlords' websites for new rental listings and applies through the landlord's own form within minutes. Free to run.<br><sub>Danish name: <b>Lejebolig agent</b>.</sub></p>

---

Popular apartments in Copenhagen are often gone within hours. Letting Agent checks a handful of landlords every minute, filters new listings against your criteria, lets an LLM judge the softer wishes ("older building, high ceilings"), and then applies with **your own text** through the landlord's own form, or sends you a push notification when it can't, often with a button that sends the application with one tap. A dashboard that works on your phone shows every listing on cards and on a map, your applications on a board, and lets you change everything without touching a file.

It is **not** a listing aggregator. It applies only to listings that match your criteria, at most a few per day, and it never works around captchas or logins.

## Screenshots

<p align="center"><img src="docs/screenshots/banner.jpg" alt="Letting Agent: the dashboard on a computer and a phone" width="900"></p>

<p align="center">
  <img src="docs/screenshots/web-01-overview.jpg" alt="Listings: status line, what needs you, and listing cards with price, score and result" width="410">
  <img src="docs/screenshots/web-02-listing-detail.jpg" alt="A listing: the price with rent and utilities apart, the LLM's score against your threshold, and a tick or cross per wish" width="410">
  <img src="docs/screenshots/web-03-map.jpg" alt="A map of the listings open on your websites, with your chosen areas drawn with their real borders; tap it to choose areas" width="410">
  <img src="docs/screenshots/web-04-applications.jpg" alt="Applications: upcoming viewings and a board from applied to viewing, offer and rejection" width="410">
  <img src="docs/screenshots/web-05-scoring.jpg" alt="LLM assessment: weighted wishes and what the LLM may see" width="410">
  <img src="docs/screenshots/web-06-catalog.jpg" alt="Choose your own websites from suggestions per country" width="410">
</p>

<p align="center">
  <img src="docs/screenshots/mobile-01-overview.jpg" alt="On a phone: listings and a push notification" width="160">
  <img src="docs/screenshots/mobile-02-listing-detail.jpg" alt="On a phone: why a listing matches, wish by wish" width="160">
  <img src="docs/screenshots/mobile-03-map.jpg" alt="On a phone: the open listings and your areas on a map" width="160">
  <img src="docs/screenshots/mobile-04-notify.jpg" alt="On a phone: notification rules for new listings" width="160">
  <img src="docs/screenshots/mobile-05-templates.jpg" alt="On a phone: your own application texts" width="160">
</p>

<p align="center"><sub>All screenshots show the built-in demo mode with invented example data; landlords are shown as "Landlord A, B, C …".</sub></p>

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.svg">
  <img alt="Architecture: landlord websites are polled by a Cloudflare Worker, which starts one GitHub Actions run per new listing: hard filters, LLM score, prepare, claim in D1, submit, notify." src="docs/architecture-light.svg">
</picture>

1. **Detection** (`worker/`): a Cloudflare Worker polls each site you follow on a cron trigger, extracts listings with a declarative adapter (YAML/JSON), and compares them with the IDs it has already seen (KV). The first run for a source only records what is there.
2. **Trigger**: each new open listing starts the `apply` workflow in GitHub Actions.
3. **Hard filters** (`agent/filters.py`): area, size, rooms, total rent incl. utilities. No LLM involved; a failing rule ends the run.
4. **LLM score** (`agent/scoring.py`): the listing is scored 0–100 against your soft wishes, each with a weight (must / important / nice / avoid). You choose which listing facts the LLM sees (description, address and floor, rent per m², year built, …), never your personal details. The LLM only returns a score, a short reason, red flags and, per wish, whether the listing meets it (shown as ✓/✗ in the dashboard); its output never goes into a form field. At or above your send score it applies; between your push score and the send score you get a push and apply yourself.
5. **Submit** (`agent/submit/`): the landlord's form is read live and filled from your profile and your message text (one of your templates, picked by rules such as website, postcode or rooms). Before sending, the agent *claims* the listing in D1, which atomically enforces no duplicates, a daily limit, the kill switch, and (for viewings) no double-booked times.
6. **Notify**: a push for every match, submission, skip with reason, error or captcha, sent by the Worker straight to every device where you turned on push in the dashboard (web push, also on an iPhone with the dashboard on its home screen) and, if you want, to the ntfy app. Tapping a push opens that listing in the dashboard. Pushes contain listing facts, score and a summary of the request, never your application text or personal details; web push is encrypted for your device, so the push service only carries ciphertext (ntfy keeps messages for 12 hours).

**Send with one tap.** When the agent could send but did not (dry run, the website not set to "Send for real", or a score below the threshold), the ntfy push gets a *Send ansøgning* button, and the listing in the dashboard a *Send application now* button (an iPhone shows no buttons on web push: tapping the push opens the listing with that button). One tap approves that one listing: the agent sends your own text, with every other check still in place (`FORCE_DRY_RUN`, the kill switch, the daily limit, no duplicates, captcha and changed-form checks). The button calls the Worker with a signed link that names the listing and expires after 12 hours.

**Notification rules.** Under *Settings → Notifications* in the dashboard you can also get a "New listing" push the moment the Worker finds a listing, whether or not the agent applies. Each rule can limit by websites, postcodes or area names (e.g. `1800-2000` or "Frederiksberg"), rent, rooms and m², and a listing gives one push if it matches at least one active rule. An empty rule means every new listing. The same tab holds the pushes for filtered and low-score listings and a *Send test message* button.

## Choosing the sites you follow

A new installation follows **no sites** until you choose them. In the dashboard (*Websites*):

- **Choose from suggestions**: pick your country and add ready, tested adapters with one click. They live in `config/catalog/<country>/`. Denmark has the most; Sweden (Wallenstam), Finland (SATO) and Germany (degewo, Berlin) have one push-only site each so far (see `notes/countries.md` for what was checked and why most foreign sites are push only):

  | Suggested site (Denmark) | Listings | Applying |
  |---|---|---|
  | CEJ (boligio) | hidden JSON endpoint | automatic: contact form (`boligio_contact`) |
  | Kereby (Jorato) | HTML cards | automatic: books a viewing (`jorato_booking`) |
  | Heimstaden | HTML cards (every 5 min) | automatic: Contact Form 7 (`cf7_form`) |
  | Capital Bolig | HTML cards | push only: no form on the site |
  | City Apartment | HTML cards | push only: the form has reCAPTCHA |

- **Add any site from its address**: paste the page that lists homes. A GitHub Actions run finds the listing cards, lets the LLM propose how each field is read, tests the proposal against the live page (and retries once with the results), reads one listing page for rent and utilities, and maps the application form (or falls back to push only on a captcha or no form). The proposal opens in a field-based editor with the test results; it is only used once you save it.
- **Write an adapter by hand**, in the same fields or as YAML (see *Adding a site* below).

Without the dashboard, copy adapters into `config/sources/` (see `config/sources/README.md`).

An added site is fetched from the next minute, but nothing is sent until you turn on "Send for real" for that site and turn off dry run. Suggestions for more sites and countries are welcome: add `config/catalog/<code>/` with adapters you have checked (robots.txt, terms, no captcha or login) and list the country in `config/catalog/countries.yaml`.

## Safety nets

- **Dry-run by default.** A real submission needs all of: `limits.dry_run: false`, the source in `limits.live_sources`, and the workflow started with `dry_run=false` (the Worker does that; manual runs default to `true`). `FORCE_DRY_RUN=true` on the Worker keeps every automatic run dry.
- **Dedup** and a **daily limit** enforced atomically in D1, so two concurrent runs can never both apply.
- **Kill switch**: the *Active* switch at the top of the dashboard, or `ENABLED=false` in KV.
- **Burst guard**: if a source suddenly shows many "new" listings (usually a changed page), nothing is sent and you get a push.
- **Stops instead of guessing**: captcha, a changed form, an unknown screening question or missing profile data stop the run with a push and a link. The listing page is read and checked for a captcha right before every submission.
- **Only complete setups can send**: "Send for real" is offered only for sources whose submit setup is complete (e.g. a form selector and at least one field), and the dashboard refuses to save an incomplete one. A broken adapter ends in a push, never a silent crash.
- **Your text, never the LLM's**: the message comes from your templates with a few placeholders; the LLM never writes, edits or picks it.
- **One tap is one listing**: the *Send ansøgning* button is the only way past dry run or the score threshold, and only for the one listing it names. Its link is signed with `AGENT_TOKEN` and expires after 12 hours, a second tap within 10 minutes does nothing, `FORCE_DRY_RUN` and the kill switch still win, and the example text is never sent. Anyone who can read your ntfy topic can press it, so keep the topic secret.
- **Demo and test cannot touch real data**: each mode has its own database (see the dashboard section).
- **Polite fetching**: one request per source per poll, a descriptive User-Agent, heavy pages polled every 5 minutes. When a site answers 429, or 503 with `Retry-After` (for example a WordPress firewall rate limit), the agent pauses that site for as long as it asks (1 minute to 6 hours) and sends it nothing until then; a pause is not counted as a failure. A site that limits Cloudflare's shared addresses (Heimstaden) is fetched by GitHub Actions instead (`.github/workflows/poll.yml`, every 10 minutes) and posted to the Worker. Opening the map sends no request to the landlords: it reads what the cron already saved. Missing prices and places are filled in by a background run every two minutes: one listing page and three addresses (OpenStreetMap's Nominatim, at most one a second), each looked up once and cached in D1. Each source's robots.txt was checked when its adapter was written (see `notes/`); check it again when you add a site.

## Cost

Everything runs on free tiers. The only possible paid part is the LLM, and Gemini's free tier is the default.

| Service | Used for | Free tier notes |
|---|---|---|
| Cloudflare Workers + KV + D1 | detection, state, dashboard | 10 ms CPU per run; KV 1,000 writes/day; D1 5 GB |
| GitHub Actions | filters, scoring, submitting | unlimited for public repos, 2,000 min/month for private |
| Gemini API | scoring | free tier; Claude is supported via `LLM_PROVIDER=claude` |
| Web push (Apple, Google, Mozilla) | push notifications to the installed dashboard | free |
| ntfy.sh | push notifications (optional) | free, no account needed |
| OpenStreetMap | the dashboard's map (tiles) and placing addresses (Nominatim) | free within their usage policies; light use only |
| DAGI (Danish boundaries) | postcode and municipality borders on the map, bundled in `worker/public/geo/` | free data from the Danish Agency for Data Supply and Infrastructure |

## Setup

You need a GitHub account, a Cloudflare account, Node 20+ and Python 3.12+.

### 1. Get the code

Fork or clone this repository into your own (private is fine).

```bash
git clone https://github.com/<you>/letting-agent && cd letting-agent
python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
(cd worker && npm ci)
```

### 2. Push notifications

**Straight to your phone (web push, recommended).** The dashboard sends pushes itself, with no extra app or account. It needs a key pair for the Worker, made once in step 6 (`node scripts/vapid-keys.mjs --set`). Then open the dashboard on the device, on an iPhone from the home screen (Safari → Share → *Add to Home Screen*, iOS 16.4 or later), go to *Settings → Notifications* and tap *Turn on push for this device*. Do it on every device you want pushes on.

**ntfy (optional, as a backup or instead).** Install the ntfy app and subscribe to a long random topic, e.g. `bolig-` followed by 20 random characters. Anyone who knows the topic can read it, so treat it like a password.

Recommended: create a free account on ntfy.sh and an access token (*Account → Access tokens*), and set it as `NTFY_TOKEN` in both places below. Without a token, ntfy.sh counts its daily message quota per IP address, and Cloudflare and GitHub send from addresses shared with many others, so the quota can be used up by someone else and your pushes stop for the rest of the day. The dashboard shows it under *Needs you* when ntfy refuses a push.

### 3. LLM key

Create a free Gemini API key at <https://aistudio.google.com/apikey>.

### 4. Your profile and message

```bash
cp config/profile.example.yaml config/profile.yaml   # criteria, applicant details, rules
cp config/message.example.md  config/message.md       # your application text
```

Both files are git-ignored. Placeholders in the message: `{adresse}`, `{udlejer}`, `{område}`, `{indflytning}`. Kereby allows 500 characters, so you may want a second, shorter text: put it in `config/messages/kort.md` and add a rule to the profile (`message_rules: [{template: kort, sources: [kereby]}]`). The same can be done later under *Text* in the dashboard.

### 5. GitHub secrets

```bash
gh secret set GEMINI_API_KEY
gh secret set NTFY_TOPIC
gh secret set NTFY_TOKEN                      # optional, recommended: an ntfy access token
gh secret set PROFILE_YAML < config/profile.yaml
gh secret set MESSAGE_MD < config/message.md
```

### 6. Cloudflare

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create STATE        # paste the id into wrangler.jsonc
npx wrangler d1 create bolig-agent            # paste the id into wrangler.jsonc
npx wrangler d1 create bolig-agent-demo       # demo mode (optional): paste as DEMO_DB
npx wrangler d1 create bolig-agent-test       # test mode (optional): paste as TEST_DB
for db in bolig-agent bolig-agent-demo bolig-agent-test; do npx wrangler d1 migrations apply $db --remote; done
npx wrangler secret put GITHUB_REPO           # you/letting-agent
npx wrangler secret put GITHUB_TOKEN          # fine-grained token: this repo only, Actions read & write
node scripts/vapid-keys.mjs --set            # web push: makes the key pair and stores it as two secrets (once)
npx wrangler secret put NTFY_TOPIC            # optional: only if you also want ntfy
npx wrangler secret put NTFY_TOKEN            # optional, recommended with ntfy: the same ntfy access token
npx wrangler secret put AGENT_TOKEN           # a long random string, shared with Actions
npx wrangler deploy
cd ..
gh secret set AGENT_TOKEN                     # the same random string
gh secret set WORKER_URL                      # https://bolig-agent.<your-subdomain>.workers.dev
```

New cron triggers can take up to 15 minutes to start. The first run per source only records the current listings.

### 7. Dashboard (optional)

```bash
cd worker && npx wrangler secret put DASHBOARD_PASSWORD
```

Then open your Worker's URL. Without a password the dashboard routes return 404 and everything runs with push notifications only.

The dashboard has four sections, in a sidebar on a computer and a bottom bar on a phone, and can be installed from the browser's "Add to Home Screen". Installed that way, pull down at the top of the page to refresh (a bubble shows it fetching, then a tick), and it refreshes by itself when you come back to it after a while, reloading itself when a new version has been deployed. It has a light and a dark look: the sun/moon button switches, and *Settings → General* can also follow the system. **Listings** shows a status line (websites followed, last check, and whether the agent is ready to apply by itself, with a *Ready to apply?* checklist of everything it needs and a fix button for each), what needs you (listings to apply for yourself, viewings, failing websites) and listing cards you can star or hide (swipe on a phone), each showing how long ago it was found and a green "New" until you have seen it on that device, or a map of the listings open on your websites right now, with your chosen areas drawn with their real postcode borders; each listing has a **price check** (rent per m² against the median of the listings the agent has seen in the same postcode: "12% below typical", also in the "New listing" push); a card opens a sheet with the photo, the price with rent and utilities apart, the size, rooms and move-in date, a "Show on map" link, the LLM's score on a bar against the score from which the agent applies, its reason with ✓/✗ per wish, the landlord's answer as one-tap buttons, and the history. **Applications** is a board from applied to viewing, offer and rejection, with viewings you can add to your calendar, an "I have found a home" button that turns the agent off and lists what to cancel, and *Insights*: "From application to home" (applied, answered, viewing, offer), new listings per week by result, the LLM's scores against your threshold, the median time to apply, results per website, and the response rate per website and per application text. **Criteria** holds a map where you tap to choose areas (a Copenhagen neighbourhood or a postcode area, merged into one shape with a clear border to its neighbours), the hard requirements (with neighbourhood buttons, a weekly estimate and "what you missed": slightly looser criteria and how many more listings they would have matched) and the *LLM assessment*: soft wishes with a weight (must / important / nice / avoid), which listing facts the LLM sees (never your personal details) and the score from which it applies. **Settings** has *Applicant*: basic details you enter once (name, contact, date of birth, household size, move-in date) and a tab per website showing which of them its form uses and the fields only that website asks for (e.g. household and occupation for one, viewing time and the screening questions the agent may confirm for another), generated from the website's adapter, *Application text* (several texts, chosen by rules such as website, postcode or rooms), *Websites*, *Notifications* (turn on push for this device and see the devices that get pushes, ntfy as an optional backup that can be switched off, a test message, rules for "New listing" pushes, which of the agent's pushes you want and quiet hours), the change log and *General* (language, Live/Demo/Test, the setup guide). A new installation opens a five-step setup guide that ends in dry run. The dashboard is in Danish or English; settings are stored in D1 with versions and rollback, and the agent uses them from the next run.

The header has a **Live / Demo / Test** switch. Each mode has its own D1 database and KV prefix, chosen by the Worker from the `X-Bolig-Mode` header, so demo and test cannot read or change real data:

- **Demo** shows synthetic example data made by the real agent: `gh workflow run demo.yml` (or "Make new demo data" in the banner) runs about 150 invented listings through `agent.run.process` with fake landlord pages, rule-based scoring, no LLM and no push. `/demo` is a public, read-only copy that needs no login.
- **Test** adds a *System check* tab: Worker checks (D1, KV, each source read-only, GitHub, the agent API, optionally a `[TEST]` push) and an end-to-end run through `apply.yml` against the Worker's own sandbox pages (`/sandbox/<run>/…`), with **mock** (rule-based score, push only logged) or **real integrations** (one LLM call and a `[TEST]` push). The agent refuses any URL outside the sandbox and uses only the test database's synthetic profile.

### 8. Test, then go live

```bash
gh workflow run apply.yml -f listing="$(cat tests/fixtures/listings/kereby_28738.json)"
```

Watch a few real dry-run matches arrive. When the prepared requests look right, turn off "Dry run for all" and enable "Send for real" for one source in the dashboard.

## Adding a site

Each source is one YAML file (or a JSON entry saved from the dashboard); see `config/catalog/dk/` for real examples:

```yaml
name: example
landlord: Example Udlejning
discover:                       # read by the Worker
  type: html                    # html | json
  url: https://example.dk/ledige-boliger/
  item_selector: article.listing
  fields:
    id: {attr: data-id}
    url: {selector: a, attr: href}
    address: {selector: .address, text: true}
    rent: {text: true, regex: "([\\d.]+) kr"}
detail:                         # read by the agent from the listing page
  type: text_regex
  fields:
    description: {regex: "Beskrivelse (.*?) Kontakt"}
    utilities: {sum_regex: ["Aconto \\w+ ([\\d.,]+)"]}
submit:
  mode: http                    # http | manual | llm
  flow: form_post               # boligio_contact | jorato_booking | cf7_form | form_post
  form_selector: form#apply
  fields:
    name: "{applicant.name}"
    email: "{applicant.email}"
    message: "{message}"
```

The same proposal from the command line (read-only, nothing is sent):

```bash
python -m agent.suggest --url https://example.dk/ledige-boliger
```

To get only a field mapping for an unknown form (the LLM only chooses from a fixed list of sources and never writes values):

```bash
python -m agent.submit.fallback_agent https://example.dk/bolig/123
```

## Development

```bash
.venv/bin/python -m pytest              # agent
(cd worker && npm test)                 # Worker, in the Workers runtime
(cd worker && npx wrangler dev)         # local Worker; put DASHBOARD_PASSWORD/AGENT_TOKEN in worker/.dev.vars
python tools/capture_cej_form.py <url>  # print a form's request with Playwright, every POST blocked
```

Tests run against saved pages in `tests/fixtures/`, never against live sites. Fixtures have staff names, e-mails, phone numbers, nonces and third-party API keys removed.

```
config/            profile and message examples; sources/ (yours, empty) and catalog/ (suggestions per country)
worker/            Cloudflare Worker: polling, API, modes, test sandbox, dashboard (public/, DA/EN in i18n.js)
agent/             Python: filters, scoring, message templates, detail pages, submit flows, LLM fallback,
                   adapter suggestions (suggest.py), demo data (demo.py)
.github/workflows/ apply (per listing), suggest (add a site), demo (demo data) and test (CI)
tests/             pytest suite and fixtures
tools/             architecture diagram, CEJ form capture
docs/              logo and architecture diagrams
notes/             research notes per source, and operations
```

## Support

Letting Agent is free. If it helped you find a home, you can buy the author a coffee: <https://buymeacoffee.com/lejeboligagent>

<a href="https://buymeacoffee.com/lejeboligagent"><img src="docs/buy-me-a-coffee-qr.png" alt="QR code for buymeacoffee.com/lejeboligagent" width="160" height="160"></a>

## Contributing

Suggestions for more sites and countries are the most useful contribution: add an adapter under `config/catalog/<country>/` (see `notes/countries.md` for what to check first), run the tests, and open a pull request. Security problems: please report them privately, see [SECURITY.md](SECURITY.md).

## Responsible use

Use this for your own housing search. Read each landlord's terms, keep the daily limit low, and apply only to homes you would actually take. Your details are sent to landlords exactly as written in your profile, and viewings booked by the agent are real appointments.

Personal data lives in GitHub secrets, Cloudflare secrets and your own D1 database, never in the repository.
