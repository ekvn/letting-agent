# Heimstaden (www.heimstaden.dk)

Investigated 2026-11-20. Read only, no form submitted.

- **Platform:** WordPress (theme `heimstaden`), home data from Boligspot (images on `boligspot.b-cdn.net`).
- **robots.txt:** `Disallow: /api/`, `/forms/`, `/*clean=true`. Their own feed (`/api/feed/rentals/sitemap.xml`) is under `/api/` and is therefore **not** used.
- **List:** `https://www.heimstaden.dk/ledige-lejeboliger/` shows all ~290 homes in the country (1.35 MB, 190 KB gzip). Filtering happens in the browser, so the whole page has to be fetched. It is therefore fetched **every 5 minutes** (`discover.cron`), and the Worker keeps only postcodes 1000–2999 (`include_zip`), about 60 homes.
- **Cards:** `a.rental-element` with `.rental-no` (lease number, stable id), `.rental-title-zip`, rent in `.details strong`, available date, rooms and m² in the text.
- **Listing page:** rent, `A/C vand/varme (pr. md.)` (utilities), "Ledig fra" (available from), year built, pets. The landlord's contact box (`.sidebar-contact`) is removed before the text goes to the LLM.
- **Application:** Contact Form 7 form `#boligfremvisning` ("Få en fremvisning", get a viewing). No captcha, no login. Fields: `your-name`, `your-phone`, `your-email`, `adults`, `kids`, `takeover_date` (optional), `comments`, `terms` (consent to be contacted), plus hidden `rental` and `address`. Sent as multipart to `/wp-json/contact-form-7/v1/contact-forms/115/feedback`; success = `{"status": "mail_sent"}`.
- **Level:** HTTP (flow `cf7_form`, generic for Contact Form 7). If the form changes (a field disappears or a new required field appears), the agent stops with a push.
