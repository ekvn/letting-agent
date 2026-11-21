# Phase 0: findings

Details in [cej.md](cej.md) and [kereby.md](kereby.md).

| | CEJ | Kereby |
|---|---|---|
| Platform | boligio (Remix) | Jorato + WordPress |
| robots.txt | `Allow: /` | only `/files/*` disallowed |
| Terms page | none | none |
| Listing source | hidden JSON: `?_data=routes/search/layout` | HTML cards with `data-*` attributes |
| Stable id | 32-hex `id` | WP post ID (`data-card-id`) |
| Everything on one page? | yes (28 / pageSize 32) | yes (17 / limit 24) |
| Submission | Remix form POST `/kontakt` | JSON POST `/wp-json/jorato-templates/v1/booking` ("Book fremvisning") |
| Tokens | none found | WP REST nonce from the listing page + honeypot `website` (must be empty) |
| Captcha | no | no |
| **Level** | **HTTP** | **HTTP** |

## What it means for the architecture
- **Playwright is not needed** for either source in normal operation. It was only used in phase 2 to capture the exact payload (the request is intercepted and aborted, nothing is sent).
- **Sending directly from the Worker is possible** (both are plain HTTP calls) and could save the 20–90 s of Actions start-up. Possible variant: the Worker applies the hard filters and sends, and Actions only scores and handles fallbacks. Worth considering later.
- Both sources are SaaS platforms (boligio, Jorato). Adapters are written per platform with source-specific configuration, so more landlords on the same platform can be added without code.
- The diff works on `(id, status)`, not only the id, because homes move between available, reserved and closed for enquiries.

## Profile fields
- CEJ: date of birth, household type (`single|family|couple|group`), occupation (`employed|student|unemployed|retired`), flags for children, pets, shared home and parking.
- Kereby (booking): phone, language, consent to the privacy policy as an explicit choice, preferred viewing times (weekdays 10–17, at the earliest in 2 days) and rules per screening question (`rki_not_present`, `tenancy_takeover_by_date`, …). An unknown question means stop and push.
- The Kereby text must be at most 500 characters.

## Decisions
- 2026-11-20: Kereby applications go through **"Book fremvisning"** (book a viewing), not the contact form.
- 2026-11-20: The Kereby viewing time is always **17:00 on the first possible day** (first weekday ≥ today + 2). Configurable in the profile (`booking.time: "17:00"`, `booking.day: earliest`).
- 2026-11-20: Date of birth, household type and occupation may be sent to CEJ automatically. The values live in secrets/the profile, never in the repository.
- 2026-11-20: Move-in date: always the date the landlord gives in the listing (`applicant.move_in_from: listing`).
- 2026-11-20: CEJ sends real applications (`limits.dry_run: false`, `live_sources: [cej]`). The same day the owner also turned on Kereby and Heimstaden in the dashboard.

## Still not verified
- ~~CEJ: exact field names and `?_data=`~~ Verified 2026-11-20 with a Playwright intercept (see `notes/cej.md`).
- Pagination on CEJ and Kereby (not needed at current volumes).
- CEJ's response format for a real submission: seen at the first submission (stored in D1 `submissions.detail`).
