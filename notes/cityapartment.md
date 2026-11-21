# City Apartment (cityapartment.dk)

Investigated 2026-11-20. Read only.

- **Platform:** WordPress (Elementor). **robots.txt:** only `/wp-admin/` disallowed.
- **List:** `https://cityapartment.dk/apartment-rentals-copenhagen/` (7 homes, some outside Copenhagen). Cards: `div.type-cityapartments`, id = the WordPress post id from the `post-NNNNN` class; address, postcode, available date, rent, m² and rooms are read from the card text.
- **Listing page:** rent "21450 DKK/md.", "Heating 1000 DKK/md.", "Water Included", available date, deposit, furnished, pets.
- **Application:** Elementor form with **reCAPTCHA**. The agent never works around a captcha, so this source is **push only** (`submit.mode: manual`). Even if it were set to send, the agent reads the page before every submission and stops when it finds a captcha.
