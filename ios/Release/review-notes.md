# Noter til Apples gennemgang (udkast)

Indsættes i App Store Connect › App Review Information › Notes. På engelsk, da Apples reviewere læser engelsk.

---

Letting Agent is a free app for people looking for a rental home in Denmark. It notifies the user when a new listing appears on the public "available homes" page of a landlord the user follows, and the listing matches the user's requirements.

**How to try it**
1. Open the app and go through the four setup steps (area and budget, size and wishes, commute, landlords). Every step except the landlords can be skipped.
2. Tap "Tillad" (Allow) to receive notifications, or "Ikke nu" (Not now).
3. The app checks the followed landlords immediately. Listings already on the landlords' pages appear under "Var der allerede, da du startede" (Already there when you started); they do not trigger notifications. New listings found in later checks trigger one local notification each.
4. Tap a listing to see details, the price check and the rating; "Åbn annoncen hos udlejeren" opens the landlord's own listing in Safari.

No account or login is needed.

**What the app does and does not do**
- It reads only the landlords' public pages of available homes, at most once every 15 minutes per landlord per device, and identifies itself with the user agent `LettingAgent-iOS/<version> (+https://github.com/ekvn/letting-agent)`. It honours `Retry-After` and stops checking a landlord that refuses automated requests.
- It never applies, sends messages or fills in forms on the user's behalf. The user applies on the landlord's site.
- All data stays on the device. There is no server, no analytics and no third-party SDK. Notifications are local (no push server).
- The rating uses Apple's on-device Foundation Models where available, and a word-based rating otherwise.
- Background App Refresh is used only to check the followed landlords; the app never promises a checking frequency.
- The app's native screens show listings in its own list, map and detail views; landlords' content is limited to the facts of each listing (address, rent, size, move-in date, photos) with a link to the landlord's own page.

**Contact**
[Name, e-mail, phone for App Review]
