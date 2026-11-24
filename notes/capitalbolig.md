# Capital Bolig (capitalbolig.dk)

Investigated 2026-11-20. Read only.

- **Platform:** WordPress (Avada). **robots.txt:** nothing disallowed.
- **List:** `https://capitalbolig.dk/ledige-lejemaal/` (18 cards, 187 KB). Cards: `li[data-post-card-id]` (the id attribute is the same on every card, so id = the slug from the link). The card has address, m² and rooms, **not the rent**. Garages and parking spaces are on the list too (slugs `udlejning-af-p-pladser-…`, `udlejning-af-garager-…`). Since 2026-11-24 they are left out when the list is read (`discover.skip_when`, regex on the id, case-insensitive), so they appear neither on the map nor in the feed; before that they failed the filters for lack of m².
- **Listing page:** "Husleje 20.700 kr. pr. md." (rent), "Aconto varme 1250 kr./md." (heating), "Aconto vand Inkl." (water included = 0), move-in date, deposit, pets.
- **Application:** no form. Contact goes by e-mail or phone to the letting agent. **Push only** (`submit.mode: manual`): a push with the link, and you apply yourself with your own text. The agent does not send e-mails on your behalf.
