# CEJ Udlejning (udlejning.cej.dk)

Investigated 2026-11-20. Read only, about 10 requests in total, no form submitted.

## Platform
- A Remix app on Fly.io, built on **boligio** (bolig.io), a SaaS platform for landlords (`/boligio/build/...`, images on `boligio-media-production.s3...`).
- `companyId` = `12c6f3cc159841b9a1e46696b9935d92` (in the `root` loader data).
- Consequence: other landlords on boligio probably share the structure, so one adapter can be reused with another base URL.

## robots.txt and terms
```
User-agent: *
Allow: /
Sitemap: https://udlejning.cej.dk/sitemap.xml
```
- There is no terms-of-use page (neither in the sitemap nor in links), only `/privatlivspolitik` and `/ofte-stillede-sporgsmal`.
- Conclusion: automated reading is allowed by robots.txt. No written ban on automated enquiries was found. Keep the volume low and apply only to listings that really match.

## Listings: hidden JSON endpoint (best route)
Remix exposes loader data as JSON:

```
GET https://udlejning.cej.dk/find-bolig/overblik?p=sj%C3%A6lland&_data=routes%2Fsearch%2Flayout
→ 200, content-type: text/remix-deferred
```
The response is two lines: first `{"searchResponse":"__deferred_promise:searchResponse","pageSize":32}`, then a line `data:{"searchResponse":{...}}`. Parse the line that starts with `data:`.

- `searchResponse.items[]` holds every home on Zealand (28 at the time, `pageSize` 32, so everything is on one page for now). Pagination has not been investigated; it must be handled if `size > pageSize`.
- No ETag/Last-Modified. About 120 KB uncompressed.
- Fallback: the same data is in the HTML page in `__remixContext.r("routes/search/layout", "searchResponse", {...})`.
- The sitemap (`/sitemap.xml`) has ~2,080 `/boliger/<id>` URLs, including let homes. Useless for finding new listings.

### Fields per item → common format
| CEJ field | Common field |
|---|---|
| `id` (32 hex, stable) | `id` |
| — | `source` = `cej` |
| `https://udlejning.cej.dk/boliger/{id}` | `url` |
| `name` | `title` |
| `location.address`, `location.zipCode`, `location.city` | `address` |
| `location.zipCode` / `location.city` | `zip` / `city` |
| `floorSize` | `m2` |
| `numberOfRooms` | `rooms` |
| `price.amount` (`priceType: monthly`) | `rent` |
| not in the list, only on the listing page | `description` |
| `photos[]` | `images` |

Also useful: `status` (`available` / `reserved`), `statusDescriptor` (`null` or `leadsDisabled` = "closed for enquiries"), `availableFrom`, `floorLevel`, `project.id` (building), `geo`.

**Filtering before applying:** only `status == "available"` and `statusDescriptor != "leadsDisabled"`. A home can change from `leadsDisabled` to open, so the diff looks at (id, status, statusDescriptor), not only the id.

## Listing page
- `https://udlejning.cej.dk/boliger/{id}` (route `routes/residences/residence`). Description, utilities (aconto), move-in price and energy label are in the HTML. Probably also available via `?_data=routes%2Fresidences%2Fresidence` (not tested).
- The page contains the letting agent's name, e-mail and phone (`usersResponse`). These were removed from the fixture.

## Application form
A three-step client-side wizard. Only the last step makes a network request.

1. **Contact**: `name`, `email`, `phone` (all required). No request; kept in state.
2. **"Send a message to the landlord"**: free text (`message`). No request. The user's own text goes here.
3. **"Complete your enquiry"**: Remix `<Form method="post" action="/kontakt">` with:
   - `metadata` (hidden, JSON): `{"subject":"residence","subjectId":"<id>","subjectName":"<name>"}`
   - `message` (hidden, JSON string with the free text)
   - `customerDetails` (hidden, JSON): `{"name","email","phone"}`
   - `birthDate` (date, required)
   - Radio `type`: `single` / `family` / `couple` / `group`
   - Radio `occupation`: `employed` / `student` / `unemployed` / `retired`
   - Checkbox `details`: `children`, `pets`, `shareable`, `parking`
   - Response: `{status: "success" | "failed", errors}` via a Remix fetcher.

- **No captcha** (no reCAPTCHA/hCaptcha/Turnstile scripts). **No CSRF token** in the form.
- The cookie banner (`/?index`, `marketingAccepted`) does not affect the contact form. It was not clicked.
- **Verified 2026-11-20 with a Playwright intercept** (`tools/capture_cej_form.py`; every non-GET request aborted, nothing sent):
  ```
  POST https://udlejning.cej.dk/kontakt?_data=routes%2Fcontact
  Content-Type: application/x-www-form-urlencoded;charset=UTF-8

  metadata={"subject":"residence","subjectId":"<id>","subjectName":"<title>"}
  message="<free text as a JSON string>"
  customerDetails={"name":"…","email":"…","phone":"…"}
  birthDate=YYYY-MM-DD
  type=single|family|couple|group            (checkbox styling, one value)
  occupation=employed|student|unemployed|retired
  details.children=children                  (only when ticked; also details.pets/.shareable/.parking)
  ```
  No CSRF token, no cookies needed, no captcha. The response format of a real submission has not been seen yet.

## Recommended submission level
**HTTP POST** (`application/x-www-form-urlencoded` to `/kontakt`). No tokens or captcha. Playwright was only needed once, to capture the exact payload.

Profile fields CEJ requires: date of birth, household type (single/family/couple/group), occupation, plus optional flags (children, pets, shared home, parking). They live in the profile / secrets. The owner approved sending them automatically (2026-11-20).

## Detection in practice
- One request per minute to the `_data` endpoint (about 120 KB) is light. No cache headers, so conditional GET is not possible.
- Both the Worker (TypeScript `fetch`) and Python can parse the response. No JS rendering needed.

## Fixtures
- `tests/fixtures/cej/search_data.remix-deferred.txt`: raw `_data` response (the list).
- `tests/fixtures/cej/overview.html`: the list page (SSR).
- `tests/fixtures/cej/residence.html`: one listing page, agent details replaced with placeholders.
