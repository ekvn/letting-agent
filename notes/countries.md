# Suggested sites outside Denmark

Investigated 2026-11-21. Read only: one robots.txt request and one or two page requests per site, a polite User-Agent, nothing submitted. Large landlords only: portals that resell other people's listings (Finn, Blocket, Hemnet, Oikotie, ImmoScout24, Immowelt, Funda, Pararius) are left out, both because their terms generally forbid automated use and because this tool applies to landlords, it does not aggregate.

What decides whether a site can be a suggestion:
1. **robots.txt** allows the pages the agent reads.
2. **Terms**: no ban on automated reading (checked where a terms page exists).
3. **Listings readable without JavaScript** (HTML or a GET JSON endpoint), because the Worker reads them with one plain request.
4. **Applying**: automatic only through a form without login, bank ID or captcha. Anything else is **push only**: the agent tells you within minutes and you apply yourself.

## Result

| Country | Site | robots.txt | Listings | Applying | In the catalog |
|---|---|---|---|---|---|
| Sweden | Wallenstam (wallenstam.se) | allowed | HTML | login to *Mina sidor* (housing queue) | yes, push only |
| Sweden | Heimstaden (heimstaden.com/se) | allowed | loaded by JavaScript | login to *Mina sidor* | no (needs a JSON adapter) |
| Sweden | Rikshem, Stena Fastigheter | no robots.txt / allowed | queue-based | login to *Mina sidor* | no |
| Sweden | Akelius | — | — | sold its Swedish homes to Heimstaden in 2021 | no |
| Norway | Heimstaden (heimstaden.com/no) | allowed | loaded by JavaScript; most homes are advertised on Finn | contact form / MyHome | no |
| Finland | SATO (sato.fi) | allowed (`/fi/asuntohakemus/` closed to Googlebot only) | HTML | application requires strong e-identification (bank ID) | yes, push only |
| Finland | Lumo (lumo.fi) | allowed | loaded by JavaScript | contact request with strong e-identification | no (needs a JSON adapter) |
| Finland | Avara (avara.fi) | allowed | loaded by JavaScript | e-identification (a paper/PDF route exists) | no |
| Germany | degewo (degewo.de, Berlin, municipal) | allowed | HTML | inquiry form with Friendly Captcha | yes, push only |
| Germany | inberlinwohnen.de (the Berlin municipal companies' official finder) | allowed | the results load by JavaScript | links to each company's own site | no (the adapter builder found no listings in the HTML) |
| Germany | Vonovia (vonovia.de), Deutsche Wohnen | allowed | loaded by JavaScript (`/api/real-estate/list` needs a search token) | contact form sent by JavaScript; asks for income | no (a future flow; not verified) |
| Germany | HOWOGE (howoge.de, Berlin) | the JSON list (`tx_howrealestate_json_list`) is disallowed | JavaScript | — | no |
| Netherlands | Vesteda (vesteda.com) | allowed | POST search (`/api/units/search`) | subscribing requires a Vesteda account | no |

None of the sites showed bot protection (no Cloudflare challenge) on the pages read. The Lumo terms allow personal, non-commercial use; Deutsche Wohnen's and inberlinwohnen's terms have no clause on automated reading.

## What would add more
- **A JSON adapter for JavaScript sites** (Heimstaden SE/NO, Lumo, Vonovia/Deutsche Wohnen): find the request the page makes and read it with `discover.type: json`, if it is a plain GET without a token.
- **POST search in `discover`** (Vesteda and similar).
- **A Vonovia contact flow**: the form posts to `/api/real-estate/<id>/contact-form` with name, phone, e-mail, income type, net income and a message. It needs the exact request captured (as for CEJ) and two new profile fields before it can be automatic.

## Adapters
Proposed with `python -m agent.suggest --url …` (the same pipeline as "Add website" in the dashboard, run in test mode with the synthetic profile), then corrected by hand (the proposals cut off å/ä/ö in regexes and picked page-specific description texts) and tested once against the live pages on 2026-11-21:

| Adapter | Listings found | Fields |
|---|---|---|
| `se/wallenstam` | 6 cards, 2 open rentals (new-build projects for sale are marked not open) | address, city, rent, m², rooms, move-in date; description from the listing page |
| `fi/sato` | 30 (polled every 5 minutes: a 2 MB page) | address, city, rent, m², rooms; rent, water fee and description from the listing page |
| `de/degewo` | 10 | address, district, warm rent, m², rooms; net rent, running costs, available from, year built, energy label, facilities, terms from the listing page |

All three are push only. Postcodes in these countries have 5 digits; the profile now accepts 4- and 5-digit codes and ranges, but these sites do not show postcodes on their lists, so filter by city or district names (`areas`).
