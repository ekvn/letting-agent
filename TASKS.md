# Tasks

## Phase 0: investigate (no production code)
- [x] Inspect CEJ's list and listing pages: is there a JSON endpoint, RSS or a sitemap? Noted in `notes/cej.md`.
- [x] Inspect Kereby the same way (`notes/kereby.md`).
- [x] Find out how the application form is sent per source: endpoint, fields, tokens, captcha.
- [x] Check robots.txt and terms per source, and write down the conclusion.
- [x] Save sample responses as fixtures in `tests/fixtures/` (without personal data).
- [x] Conclude which submission level (HTTP / Playwright) works per source → HTTP for both, see `notes/phase0-findings.md`.

## Phase 1: v0.1 detection + notification (dry run)
- [x] Set up the repository, `profile.example.yaml`, `message.example.md`, `.gitignore`.
- [x] Worker: fetch one source, normalise, diff against KV, seed on the first run.
- [x] Hard filters with tests.
- [x] LLM assessment behind a provider interface, structured JSON output, tests with fixtures.
- [x] Push with the listing link and score.
- [x] Add source no. 2.
- [x] Deploy the Worker + secrets and verify live: LLM call, push and time from detection to push (see `notes/operations.md`).
- [ ] Check the Worker's CPU time in the Cloudflare dashboard (free limit 10 ms).

## Phase 2: submission
- [x] Storage in Cloudflare D1 + an API in the Worker: `claim` (dedup, daily limit, kill switch) and a log of every decision (including skipped ones). The basis for the dashboard.
- [x] Adapter format and loader: a `submit` section in YAML; platform flows in code (`boligio_contact` for CEJ, `jorato_booking` for Kereby).
- [x] Verify CEJ's exact request with a Playwright intercept (the request is aborted, nothing sent).
- [x] Submission for CEJ and Kereby in dry run: the exact request is built and shown in the push, not sent.
- [x] Kereby: screening questions by rules in the profile; an unknown question = stop + push. Viewing at 17:00 on the first possible weekday.
- [x] Captcha/login detected → stop + push with a link.
- [x] Message templates with placeholders, several templates chosen by rules in the profile (`message_rules`: websites, postcodes, rooms). Edited under Text in the dashboard or as `config/messages/<name>.md`.
- [x] The dashboard in Danish and English (DA/EN in the header). Name: Lejebolig agent / Letting Agent.
- [x] Timing log: detected → filtered → scored → sent.
- [x] New sources: Heimstaden (automatic via Contact Form 7, polled every 5 min), Capital Bolig and City Apartment (notification only: no form / reCAPTCHA).
- [x] Kereby: rules for the screening questions `no_pet` (confirmed by the owner 2026-11-20) and `max_occupants` (adults + children ≤ the landlord's number).
- [x] First real submission: the owner gave the go-ahead for automatic submission to CEJ on 2026-11-20.

## Phase 3: automatic
- [x] Worker → `workflow_dispatch` → the whole chain. The Worker sends `dry_run=false`, so the profile (the dashboard) decides whether anything is sent for real; `FORCE_DRY_RUN=true` on the Worker locks everything to dry run.
- [x] Turn off `dry_run` for one source: **CEJ sends for real from 2026-11-20** (the owner's go-ahead). The owner turned on Kereby and Heimstaden the same day in the dashboard.
- [ ] Check the first real submission per source (CEJ, Kereby, Heimstaden): response format (D1 `submissions.detail`), and that the landlord received it.
- [x] Kereby: never two viewings at the same time. Booked times are stored in D1 (`submissions.viewing_at`); the agent picks the next free weekday at 17:00, and the claim atomically refuses a time that is already taken. Upcoming viewings are shown in the dashboard.
- [ ] Sources are saved in D1 from the dashboard; changes to `config/catalog/*/*.yaml` only take effect for an installation when the source is edited in the dashboard or added again.
- [x] LLM agent fallback for unknown forms (dry run only): `submit.mode: llm` or `python -m agent.submit.fallback_agent <url>`. The LLM only chooses the form and a source per field from a fixed list; the values come from the profile via the generic `form_post` flow. The proposal is shown in the push and under "Details" in the dashboard and is never sent.

## Phase 4: dashboard (optional)
Notification can be **ntfy only** (default) or **ntfy + dashboard**. The dashboard is part of the public repository, so others can turn it on with one setting.
- [x] A site served by the Worker on the free `*.workers.dev` address (no own domain needed), with data from D1.
- [x] Protected by a password (secret), so only the owner can see it.
- [x] Overview: applied listings (when, where, price, score), open listings right now, latest events.
- [x] Charts: applied vs. skipped / rejections per week, score distribution, time from detection to application, distribution per source.
- [x] Manual status per application (viewing, rejection, offer, declined), so the landlord's answer can be recorded. Rejections cannot be seen automatically.
- [x] The dashboard is on when `DASHBOARD_PASSWORD` is set on the Worker; without it everything runs as before with ntfy only (the dashboard routes answer 404).
- [x] Document both options in the README.
- [x] Live / Demo / Test: own D1 databases and KV prefix per mode, switch in the header. Demo with example data from the real agent (`demo.yml`) and a public, read-only `/demo`. Test with System check: Worker checks and the whole chain through `apply.yml` against the Worker's own sandbox, mock or real integrations. Verified in production 2026-11-20.
- [x] LLM assessment in the dashboard: soft wishes with a weight, choice of what the LLM sees, score limits for applying and for pushes.
- [x] Notifications tab (2026-11-23): rules for a "New listing" push from the Worker (websites, area, rent, rooms, m²), the agent's optional pushes in one place, and a test message.
- [x] Only complete submit setups can send: "Send for real" is only shown for them, and incomplete ones stop with a push (City Apartment, Capital Bolig and HomeConnector set back to push only on 2026-11-21).
- [x] Design clean-up: underline tabs, six key figures, source list, 2×2 charts, lighter tables, sticky action bar in the adapter editor.
- [x] Choosing sites: a new installation follows no sites; the dashboard suggests ready adapters per country (`config/catalog/<country>/`, Denmark so far) or adds any site from its URL. The owner's own sites are untouched (they live in the owner's D1).

### Configuration module (part of the dashboard)
Everything that used to live in `config/*.yaml`, `config/sources/*.yaml` and secrets (`PROFILE_YAML`, `MESSAGE_MD`) can be changed from the site.
- [x] Settings moved to D1 (table with versions): profile/criteria, application text(s), sources, kill switch, dry run/live per source. The files in the repository are only defaults/examples.
- [x] The Worker reads sources from D1 (stored as validated JSON, so no YAML is parsed every minute). Actions fetch the profile and text from the Worker's API (`GET /api/config`, needs `AGENT_TOKEN`) instead of secrets; secrets remain as a fallback.
- [x] Page **Criteria**: areas/postcodes, m², rooms, total rent, soft wishes, min. score, daily limit.
- [x] Page **Application text**: edit text(s) with placeholders, character counter per landlord (e.g. Kereby max. 500), preview with a real listing.
- [x] Page **Applicant**: name, contact details, date of birth, household, adults/children, move-in date, rules for screening questions (e.g. RKI, pets), viewing time.
- [x] Page **Websites**: turn sources on/off, live/dry run per source, and **add a site**: choose from suggestions, paste a URL, or fill in the adapter's fields. A "Test" button fetches the page once and shows the listings the adapter finds before saving.
- [x] The LLM proposes an adapter for an unknown site: "Add website" → paste the address → the `suggest` workflow finds the listing cards, the LLM proposes the fields, the proposal is tested against the page (and improved once), and the listing page and form are read. The proposal is shown in fields with a test result and only saved when approved. Live: City Apartment 98 %, Capital Bolig correct (rent from the listing page, push only).
- [x] Adapters are edited in fields on the site (basics, listings on the list page, the listing page, application); JSON is under "Advanced".
- [x] Validation before saving (invalid regex/selector, a cron without a trigger, missing fields), a change log with who/when and rollback.
- [x] Secure access: password + signed session cookie (30 days), rate-limited sign-in, an extra header on every change; the Actions API token can only read the configuration. (Cloudflare Access can be added on top later.)

## Phase 5: make it shareable
- [x] README in English, with step-by-step setup (`README.md`).
- [x] All documentation in English (architecture, notes, tasks); a generic architecture diagram without specific landlords.
- [x] Logo (`docs/logo.svg`), also as favicon and in the dashboard.
- [x] Review the git history for secrets and personal data (2026-11-20, 23 commits): none of the owner's details, no tokens/keys from the project. Found and removed from the current files: the landlords' own public Google Maps browser keys in fixtures. The commit author is `Emil <emil@Mac.localdomain>` (no e-mail).
- [x] Make the repository public (2026-11-21), as `letting-agent`, with release v1.0.0:
  - [x] History rewritten to one commit, so the Maps keys in older fixture versions are gone (a backup of the old history is kept outside the repository).
  - [x] Licence: MIT.
  - [x] KV/D1 ids in `worker/wrangler.jsonc` kept: they are not secret and only work with the owner's Cloudflare login; forks replace them (README step 6).
  - [x] Workflow logs checked (47 runs): no personal data, no tokens, no Worker address.
  - [x] Screenshots (demo data only) in the README and the release.
- [x] First foreign suggestions (2026-11-21): Sweden (Wallenstam), Finland (SATO), Germany (degewo), all push only; 14 sites checked, see `notes/countries.md`. Postcodes may have 4 or 5 digits.
- [x] Dashboard rebuilt from a UX review (2026-11-23): four sections with a bottom bar on a phone, listing cards and a listing sheet, an applications board, a setup guide, a status line with "last checked", accessibility (contrast, touch targets, focus, keyboard tabs) and an installable PWA.
- [x] Map of the open listings, and choosing areas on the map (OpenStreetMap, addresses cached in D1).
- [x] Star and hide listings (swipe on a phone); ✓/✗ per wish next to the LLM's reason.
- [x] Notifications: quiet hours, a choice of the agent's optional pushes, connect the phone and a test message.
- [x] Price check (2026-11-24): rent per m² against the area's median, on the cards, in the sheet, on the map and in the "New listing" push.
- [ ] Price check in the agent's own pushes (Match, Sent) and a price overview per area under Insights.
- [x] "Ready to apply?" (2026-11-24): one checklist for automatic applying (switches, Send for real, applicant, text and character limits, score and daily limit), shown in the status line.
- [ ] Approve with one tap in the dashboard: listings the agent would have applied to, in "Needs you" with a preview of what is sent.
- [ ] Why didn't the agent apply? A weekly funnel from new listings to sent, with the requirement that rules out the most.
- [x] Send with one tap from a push or the dashboard (signed, expiring link; every safety check still applies).
- [x] "What you missed", viewings in the calendar (.ics), response rate per website and text, "I have found a home".
- [ ] More sites per country: JSON adapters for JavaScript sites (Heimstaden SE/NO, Lumo, Vonovia/Deutsche Wohnen), POST search in `discover` (Vesteda), a Vonovia contact flow.
