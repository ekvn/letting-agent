# Kereby (kereby.dk)

Investigated 2026-11-20. Read only, about 8 requests in total, no form submitted.

## Platform
- WordPress (Elementor, LiteSpeed) with the plugin `jorato-templates-kereby`. Data is synced from **Jorato**, a Danish letting system (images on `media.jorato.com`).
- Each home is a WP post of type `jorato_case`. The post ID (e.g. `28738`) is used as `case_id` everywhere.
- Consequence: other landlords on Jorato + WordPress probably share the card markup and REST endpoints.

## robots.txt and terms
```
User-agent: *
Disallow: /files/*
Sitemap: https://kereby.dk/sitemap_index.xml
```
- `/bolig/` and `/wp-json/` are not disallowed.
- There is no terms-of-use page, only `/privatlivspolitik/` and `/cookies/`.
- Conclusion: automated reading is allowed by robots.txt. No written ban found.

## Listings: HTML with data attributes (best route)
```
GET https://kereby.dk/bolig/
→ 200, about 220 KB (31 KB gzip), no ETag/Last-Modified
```
Each card is an `<article class="jorato-case-card" data-card-id=... data-state=... data-zip=... data-rooms=... data-rent=... data-size=... data-req=... data-lat=... data-lng=...>`.
- 17 cards at the time. The catalogue has `data-jorato-limit="24"`, so everything is on one page. No pagination seen; it must be handled above 24.
- `data-state`: `available` / `reserved` / `completed` (let). Only `available` links to the listing page.
- Title: `.jorato-case-card__headline`. Address: `.jorato-case-card__location-text`. Link: `a.jorato-case-card__link[href]`. Images: `.jorato-case-card__slide-img[src]`.
- Not found: a public JSON endpoint for the list. `wp-json/wp/v2/` was not looked into further, because the HTML cards already have the structured fields. The sitemap does not list the individual homes.

### Fields → common format
| Kereby | Common field |
|---|---|
| `data-card-id` (WP post ID, stable) | `id` |
| — | `source` = `kereby` |
| `a.jorato-case-card__link[href]` | `url` |
| `.jorato-case-card__headline` | `title` |
| `.jorato-case-card__location-text` | `address` |
| `data-zip` | `zip` |
| `data-size` | `m2` |
| `data-rooms` | `rooms` |
| `data-rent` | `rent` |
| the listing page (`descriptions.*`) | `description` |
| `.jorato-case-card__slide-img[src]` | `images` |

## Listing page
- `https://kereby.dk/bolig/<slug>/`.
- Contains the whole Jorato object as JSON in `console.log("[jorato-templates] case snapshot", {...})`: `channel.descriptions.{property,tenancy,area}`, `deposit`, `prepaidRent`, `expenses`, `availableFrom`, `publishedAt`, `petsAllowed`, `additionalDetails.shareable`, `energyLabel`, `terms` etc. A good source for the description and the LLM assessment.
- Also contains `responsibleEmployee` (name, e-mail, phone). Removed from the fixture.
- `window.joratoTemplatesCaseDetail` holds the REST URLs and `restNonce`.

## Application form
There are **two** routes on the listing page.

### A. "Send besked" (contact form), fits the free-text message
```
POST https://kereby.dk/wp-json/jorato-templates/v1/contact
Content-Type: application/json
X-WP-Nonce: <restNonce from the listing page>

{"name": "...", "email": "...", "message": "...", "case_id": "28738", "website": "", "privacy": true}
```
- `website` is a **honeypot** and must be empty.
- `privacy` must be `true` (accepting the privacy policy). That corresponds to the user accepting it by hand and should be explicit in the profile.
- No phone field.
- Response: JSON, with `message` on errors.

### B. "Book fremvisning" (book a viewing)
```
GET  /wp-json/jorato-templates/v1/booking/screening-questions?case_id=<id>
POST /wp-json/jorato-templates/v1/booking
```
Payload: `case_id, name, email, phoneNumber, phoneExtension ("45"), note (max. 500 characters), communicationLanguage, startsAt (ISO, Europe/Copenhagen → UTC), booking_time, message, screeningAnswers[{questionId, answer:bool}], website (honeypot)`. Time slots: 10:00–17:00 on the hour.
Afterwards an optional `PATCH /booking/customer-source` ("How did you find the home?").

- **No captcha** on either. The only "token" is the WP REST nonce in the page's HTML, fetched with one GET of the listing page before sending.
- Screening questions (yes/no) vary per home. The LLM must not answer them. They are either mapped from the profile or make the agent stop and send a push.

## Recommended submission level
**HTTP** (JSON) for both routes, from the Worker or from Actions.

**Decided (owner, 2026-11-20): Kereby uses "Book fremvisning" (B).** Flow: GET the listing page (`case_id`, `restNonce`) → GET screening questions → rule-based answers → POST `/booking`.

### Booking details (from `jorato-case-detail-booking.js` v1.4.4)
- **Date:** today + 2 days at the earliest, weekdays only (`disableWeekends`). **Time:** `10:00`–`17:00` on the hour (`timeSlots` in `joratoTemplatesCaseDetail`). `startsAt` is local time in Europe/Copenhagen converted to UTC ISO. `booking_time` is a readable string, e.g. `"25. november 2026, kl. 16:00"`.
- **Free text:** `note` is the comment field, **max. 500 characters**. `message` is `note` if set, else a default text. The Kereby text must therefore stay under 500 characters; the code checks it (a short template per rule is the easy way).
- **Required:** `name`, `email`, `phoneNumber` (+ `phoneExtension`, default `"45"`), and accepting the privacy policy (only ticked client-side, not sent).
- `communicationLanguage`: `danish` or `english`.
- Response on success: `{ok: true, customerId}`. `PATCH /booking/customer-source` is only used for commercial leases, so it is skipped.
- **Screening questions** (`GET /booking/screening-questions?case_id=<id>`, no nonce needed): a list of templates with stable ids. The form can only be sent if **all** are answered `true`, so they are confirmations rather than questions. Seen on home 28738:
  - `rki_not_present`: "I confirm that I am not registered in RKI (the Danish bad-debt register)."
  - `tenancy_takeover_by_date` (parameter `15/12/2026`): "I confirm that I can take over the tenancy on {Parameter}."

### Rules (deterministic, no LLM)
- The profile holds one rule per known `questionId`, e.g. `rki_not_present: true` and `tenancy_takeover_by_date` (compared with `applicant.move_in_from`). With `move_in_from: listing` the date in the listing is always accepted.
- If a rule is not met, the home is skipped with a push giving the reason. Unknown `questionId`: **stop and send a push with the link**. Nothing the profile does not cover is ever confirmed.
- Viewing time: **17:00 on the first possible day where 17:00 is not already booked** (booked times in D1; at most 15 weekdays ahead, else stop + push), first weekday ≥ today + 2 in Europe/Copenhagen. Configurable in the profile. If `17:00` is not among the page's `timeSlots`, the agent stops with a push instead of picking another time.
- Seen 2026-11-20 on other homes: `no_pet` ("I confirm that I have no pets") and `max_occupants` (parameter = number of people). The rule `household_size` only confirms if `applicant.adults + applicant.kids` ≤ that number.
- Fixture: `tests/fixtures/kereby/screening_questions.json` (created-by ids removed).

## Detection in practice
- One request per minute to `/bolig/` (31 KB gzip) is light. No ETag, so conditional GET is not possible.
- Diff on `(card-id, state)`. New cards can appear as `available`; whether they sometimes appear as `reserved` first has not been seen.

## Fixtures
- `tests/fixtures/kereby/bolig.html`: the list page.
- `tests/fixtures/kereby/case.html`: one listing page, staff details and nonces replaced with placeholders.
