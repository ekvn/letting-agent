# bolig-agent

An automatic tool that watches landlords' and letting agents' sites for new rental listings and applies through the landlord's own form within minutes. It is **not** a listing aggregator.

Name: **Letting Agent** (Danish: **Lejebolig agent**). The repository is `letting-agent`; the Worker, the Python package and the D1 databases are still called `bolig-agent`.

Owner: Emil. A personal tool for now. If it works well, the repository is shared publicly on GitHub. Everything must therefore be written so that strangers can use it without Emil's data.

## Goals
- Detect new listings within ~1 minute.
- Apply within a few minutes, fully automatically, when the listing matches.
- The owner's focus: popular flats in Copenhagen and Frederiksberg, especially older period buildings and newer builds.
- The owner's sources (no login needed), saved in the owner's own D1 database; in the repository they are suggestions in `config/catalog/dk/`:
  - https://udlejning.cej.dk/find-bolig/overblik?p=sjælland
  - https://kereby.dk/bolig/
  - https://www.heimstaden.dk/ledige-lejeboliger/
  - https://capitalbolig.dk/ledige-lejemaal/ (notification only)
  - https://cityapartment.dk/apartment-rentals-copenhagen/ (notification only)
- Other users choose their own sites: suggestions per country, or any site added from its URL. Never remove the owner's sites from the owner's own setup.

## Fixed requirements
1. **Free to run.** The only paid dependency is an LLM API.
2. **Runs in the cloud**, without the owner's Mac being on.
3. **Fully automatic.** No human approval in the normal path, but with safety nets (see below).
4. **The user writes the application text.** The LLM must not write or change it. The text lives in `message.md` (and optional templates) with placeholders.
5. **Shareable.** No personal data in the repository or its git history. Personal data lives in GitHub secrets / Cloudflare secrets / the user's own D1. The repository only contains `*.example` files.
6. **No working around captchas or login protection.** If we meet one, the agent stops and sends a push with a link.

## Architecture (short)
See `architecture.md` for details.

1. **Detection**: a Cloudflare Worker with a cron every minute. Fetches the landlord pages, compares with KV (seen listing ids), finds new listings.
2. **Trigger**: the Worker starts GitHub Actions via `workflow_dispatch` with the new listing as input.
3. **Action** (GitHub Actions; public repository = free minutes):
   a. Hard filters (area, m², price, rooms). Plain code, no LLM.
   b. LLM assessment of the softer criteria (style, period building, location). Returns only a score + short reason as JSON.
   c. Submit the form with an adapter: direct HTTP POST, or an LLM proposal (dry run) for unknown forms.
4. **Notification**: push via ntfy when something is sent, skipped or failed.

The LLM is only called for listings that passed the hard filters. Keep it to a few calls a day.

## Safety nets (must be in place before auto-send is enabled)
- `DRY_RUN=true` is the default. The form is filled in but not sent.
- Dedup: never two applications to the same listing.
- At most N submissions per day (configurable).
- Every field except the free text comes from the profile. LLM output must never end up in a form field.
- Kill switch: disable the workflow, or set `ENABLED=false` in KV.
- Log per run: listing, time from detection to submission, result.

## Repository layout
```
bolig-agent/
  CLAUDE.md
  README.md                  setup and overview (English)
  architecture.md
  TASKS.md
  config/
    profile.example.yaml     criteria + name/e-mail/phone as placeholders
    message.example.md       free text with {adresse}, {udlejer}, {område}, {indflytning}
    sources/                 your own sources (empty in the repository)
    catalog/
      countries.yaml         countries with suggested sources
      dk/                    Danish adapters: URL, how listings are read, form fields
  worker/                    Cloudflare Worker (TypeScript): fetch, diff, trigger, API, dashboard
  agent/                     Python: filters, LLM score, templates, submitter
    filters.py
    scoring.py               LLM layer behind an interface, replaceable provider
    message.py               the user's templates and rules
    submit/                  HTTP flows per platform, generic form_post, LLM fallback
  .github/workflows/
    apply.yml                workflow_dispatch, one run per listing
  tests/
    fixtures/                saved HTML/JSON responses for offline tests
  notes/                     research notes per source and operations
```

## Conventions
- Language: code, comments and all documentation in English. The dashboard is written in Danish with an English translation (`worker/public/i18n.js`).
- Python 3.12 for the agent, TypeScript for the Worker.
- Adapters are declarative YAML, not code, so others can contribute without writing Python.
- The LLM provider can be switched (Claude / Gemini) through a thin interface and one environment variable.
- Tests run against saved fixtures, not live sites.
- When testing against live sites: read only and dry run, at most a few requests, with a polite User-Agent.
- Never commit `.env`, secrets or real profile data.

## Open questions (verify first, assume nothing)
Answered for the current sources in `notes/` (see `notes/phase0-findings.md`). For a new site, check the same things:
- How are listings exposed (hidden JSON endpoint, sitemap, RSS or only HTML)?
- How is the application sent: a plain POST endpoint, a JS form, token/CSRF, captcha?
- Do the sites allow automated enquiries? Check terms and robots.txt per source.

## Order of work
Follow `TASKS.md`.
