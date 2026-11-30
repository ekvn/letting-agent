# Research: Kan Letting Agent lanceres som native iOS-app, som den er i dag?

Spørgsmålet er, om den nuværende Letting Agent kan udgives i Apples App Store som native iOS-app: er det lovligt i Danmark og EU, og vil Apple godkende den? Evidenskrav: strengt (hver påstand har en kilde eller er markeret).

Rapporten antager en **offentlig lancering i App Store** til andre end dig. Til eget brug er svaret et andet (se O5 og O6).

Dette er research, ikke juridisk rådgivning.

## Summary

Nej, ikke som den er i dag. Appen er bygget til én person med én fælles adgangskode, og en offentlig app kræver brugerkonti, privatlivspolitik, sletning af konto og samtykke, som ikke findes endnu. Apple afviser desuden ofte apps, der blot pakker en hjemmeside ind, og en "Buy me a coffee"-knap i appen bliver sandsynligvis afvist.

Intet i Apples regler eller i de fundne kilder forbyder selve idéen: at holde øje med udlejeres sider og søge for brugeren. Men retstilstanden for at hente data fra andres hjemmesider er uafklaret i Danmark, og automatisk ansøgning på andres vegne har ingen fundne kilder for eller imod.

Til eget brug behøver du ingen iOS-app. Den installerbare web-app og ntfy-appen på iPhone dækker allerede det meste. Vil du lancere for andre, er den sikreste vej først en web-app med konti og kun notifikationer plus søg-med-ét-tryk, og først derefter en iOS-app med rigtige native skærme.

Konklusionen hviler mest på fakta fra koden og Apples egen regeltekst; flere juridiske punkter hviler på få eller sekundære kilder.

- **Confidence:** Medium
- **Web search:** used

## Research Results

### Appen er i dag et værktøj til én person

Hele løsningen er beskyttet af én fælles adgangskode, og der findes ingen brugerkonti eller tilmelding (A20). Ansøgerens navn, e-mail, telefon, fødselsdato og husstandsoplysninger gemmes i databasen (A22). Der er ingen privatlivspolitik, vilkår, eksport eller sletning af egne data; kun demo- og testdata kan slettes (A22).

En offentlig app skal derfor have brugerkonti. Det udløser Apples krav om, at man kan slette sin konto i appen (A1), og gør dig dataansvarlig efter GDPR for andre menneskers oplysninger (A18).

### Apples regler: ingen forbud, men fem forhindringer

Apples retningslinjer indeholder ingen regel imod at overvåge hjemmesider eller udfylde formularer for brugeren, i den del af teksten der blev læst (A1). Teksten blev hentet ufuldstændigt, så afsnit 5.6 og den sidste del er ikke læst [delvis kilde].

De fem forhindringer er:

1. **Web-indpakning (regel 4.2).** Appen skal være mere end "en ompakket hjemmeside" (A1). Apps bygget som en web-visning i en app-ramme bliver ofte afvist, og push alene er blevet kaldt utilstrækkeligt (A9, udviklerforum).
2. **Samtykke før data deles (5.1.2(i)).** Siden november 2025 skal appen tydeligt oplyse og få udtrykkeligt samtykke, før persondata deles med tredjepart, herunder AI (A1, A2, A3). Din LLM får kun boligdata og ønsker, ingen ansøgeroplysninger (A23). Reglen rammer derfor først og fremmest de ønsker, der sendes til AI'en, og muligvis ansøgningerne til udlejerne (A26). Om udlejere er omfattet, er en fortolkning [single-source].
3. **Andres indhold (5.2.2).** Viser eller henter appen indhold fra en anden tjeneste, skal det være tilladt efter dennes vilkår, og du skal kunne dokumentere det (A1). Det gælder hver udlejers hjemmeside.
4. **Betaling (3.1.1).** Digitale funktioner, der låses op mod betaling, skal sælges via Apples køb i appen, eller via et link ud, hvor det er tilladt (A1). Apple har annonceret EU-vilkår fra 1. oktober 2026 med 15–26 % provision på køb i appen og 10–15 % på links ud (A4) [single-source, Apples egen meddelelse]. "Buy me a coffee"-linket i dashboardet (A25) bliver sandsynligvis afvist uden for USA. Udviklere er blevet bedt om at bruge Apples køb i appen til drikkepenge, men udfaldene er uensartede (A10) [anekdotisk, ikke verificeret]. Linket er let at fjerne.
5. **Konto, privatliv og udbyder.** Du skal have en privatlivspolitik og sletning af konto (A1), privatlivsmærkat og privacy manifest (en fil der oplyser, hvilke data appens biblioteker bruger) for brugte biblioteker (A8), og push må ikke være nødvendig for at bruge appen eller indeholde følsomme data (A1). I dag sendes beskeder via ntfy, ikke via Apples push (A27).

Derudover koster Apples udviklerprogram 99 dollars om året (A7). For at distribuere i EU skal du erklære, om du er "erhvervsdrivende", og som erhvervsdrivende vises din adresse, telefon og e-mail offentligt på appens side (A6).

### Loven: ikke forbudt, men uafklaret

**Hentning af data fra hjemmesider er det største juridiske spørgsmål.** I oktober 2025 fandt Sø- og Handelsretten, at ReDatas scraping (automatisk hentning) af data fra BoligPortal krænkede databaseretten og markedsføringslovens § 3, og at et forbehold i en privatlivspolitik var nok (A11).

I maj 2026 ophævede Østre Landsret forbuddet, fordi forbeholdet ikke var maskinlæsbart efter EU's regel om tekst- og datamining. Sagen er angiveligt anket (A12, A13). Det var en midlertidig kendelse, ikke en endelig dom, og en ophævet midlertidig afgørelse er ikke en sejr for scraperen i selve sagen (A12, A14).

Kilderne er én advokatfirma-oversigt, én blog og en henvisning til kendelsens nummer; selve kendelsen er ikke læst [svag dokumentation].

Sagen handlede om en portal, ikke om enkelte udlejeres egne sider. Der er ikke fundet kilder om, hvorvidt en enkelt udlejers side er beskyttet [ingen kilde].

**Billeder.** Dashboardet viser udlejernes fotos ved at linke direkte til dem (A24). Ophavsretten til fotos er ikke undersøgt [ingen kilde].

**GDPR.** En privatlivspolitik opfylder oplysningspligten, men er ikke i sig selv et retsgrundlag, og en konsekvensanalyse (DPIA) bør overvejes, når to eller flere kriterier fra EU's vejledning er opfyldt (A18).

**AI-udbyderen.** Gemini-vilkårene kræver betalte tjenester, når en app tilbydes brugere i EØS, Schweiz og UK (A15) [single-source, arkiveret version fra september 2025]. Koden understøtter også Claude som udbyder (A23).

**Betaling.** Et abonnement skal tydeligt oplyse om automatisk fornyelse, undgå ordet "prøv" om en prøveperiode, der bliver betalt, og give 14 dages fortrydelsesret (A16). Moms skal registreres over 50.000 kr. om året (A17).

**Boliglovgivning.** Forbuddet mod at kræve betaling i almenlejeloven § 7 retter sig mod udlejere, ikke mod en søgetjeneste (A19) [single-source]. At søge på andres vegne (fuldmagt, at udgive sig for brugeren) har ingen fundne kilder [ingen kilde].

## Options to Consider

### O1: Web-app pakket ind som iOS-app

- **What it is:** Det nuværende dashboard i en app-ramme (fx Capacitor, et værktøj der pakker en web-app ind som app), med native push tilføjet.
- **Trade-offs:** Billigst og hurtigst, men den største risiko for afvisning efter regel 4.2.
- **Rests on:** (A1), (A9)
- **Evidence status:** corroborated som risiko; udfaldet er ikke sikkert.

### O2: Hybrid med native kerne

- **What it is:** Rigtige native skærme for feed, ansøgninger, indstillinger og push; kort og grafer kan stadig være web-visninger.
- **Trade-offs:** Mellemstor indsats; formentlig lavere risiko efter 4.2, men ingen kilde siger det direkte.
- **Rests on:** (A1), (A9)
- **Evidence status:** single-source (caveated); lavere risiko er en slutning, ikke dokumenteret.

### O3: Helt native app

- **What it is:** Genopbygget i SwiftUI, Apples eget værktøj til at bygge app-skærme.
- **Trade-offs:** Laveste risiko efter 4.2, men størst arbejde og vedligehold.
- **Rests on:** (A1), (A9)
- **Evidence status:** single-source (caveated).

### O4: Ingen iOS-app; behold den installerbare web-app

- **What it is:** Brugere lægger web-appen på hjemmeskærmen.
- **Trade-offs:** Ingen Apple-godkendelse, intet årligt gebyr, ingen provision, ingen offentlig adresse og ingen regler for drikkepenge (A1, A6, A7). Men web-appen har i dag ingen service worker (den del af en web-app, der kører i baggrunden og kan modtage push) og derfor heller ikke offline eller web-push (A21, A27); det skal bygges.
- **Rests on:** (A1), (A6), (A7), (A21), (A27)
- **Evidence status:** corroborated.

### O5: Kun til dig og få testere

- **What it is:** Ingen offentlig lancering; appen bruges af dig selv eller deles med enkelte via Apples testprogram eller privat distribution.
- **Trade-offs:** De fleste krav til en offentlig app falder bort. Valideringen nævnte Apples testprogram og ikke-listet distribution som muligheder, men de er ikke undersøgt her [ingen kilde].
- **Rests on:** (A20)
- **Evidence status:** single-source (caveated); distributionsformerne er ikke dokumenteret i denne rapport.

### O6: Kun notifikationer, via ntfy-appen

- **What it is:** Ingen egen app; beskeder kommer via ntfy-appen, som løsningen allerede bruger.
- **Trade-offs:** Nul arbejde og ingen Apple-krav, men ingen egen brugerflade på telefonen ud over beskederne.
- **Rests on:** (A27)
- **Evidence status:** single-source (caveated); at ntfy har en iOS-app er ikke dokumenteret her.

## Recommendation

- **Recommendation:** Lancér ikke den nuværende løsning som offentlig iOS-app. Til eget brug: behold web-appen og ntfy (O4 og O6). Vil du ud til andre: byg først brugerkonti, privatlivspolitik, sletning, samtykke og fjern kaffe-linket i web-appen, og lancér med notifikationer og søg-med-ét-tryk. Kommer der en iOS-app, så vælg O2, og vent med fuld automatisk ansøgning, til en advokat har set på fuldmagt og udlejernes vilkår.
- **Evidence basis:**
    - Fakta fra koden (stærkest): én fælles adgangskode, ingen konti, ingen privatlivspolitik eller sletning (A20, A22), kaffe-link (A25), ingen Apple-push (A27).
    - Apples regeltekst: 4.2, 5.1.1(v), 5.1.2(i) og 5.2.2 (A1, A2), og afvisninger af web-indpakninger (A9, anekdotisk men samstemmende), krav om erhvervsstatus (A6).
    - Single-source eller svagt: Gemini-vilkår (A15), EU-provision (A4), regler for drikkepenge (A10), BoligPortal-sagens udfald (A12, A13).
    - Uden kilde: fuldmagt ved automatisk ansøgning, ophavsret til fotos, databaseret for enkelte udlejeres sider, testdistribution (O5).

## Validation

### V1: Hvem er brugeren af iOS-appen?

- **Strategy:** Challenge the Options Framing
- **Investigation:** Om "ikke som den er i dag" afhænger af, at lanceringen er offentlig.
- **Result:** Confirmed
- **Impact:** Antagelsen om offentlig lancering er nu skrevet øverst, og O5 og O6 dækker eget brug.

### V2: Manglende muligheder

- **Strategy:** Challenge the Options Framing
- **Investigation:** Testprogram, privat distribution, alternative EU-markedspladser, en app kun til notifikationer, App Clips.
- **Result:** Partially Refuted
- **Impact:** O5 og O6 er tilføjet. Alternative markedspladser og App Clips er ikke undersøgt og løser ikke manglen på konti og privatlivspolitik.

### V3: Henvisninger til koden

- **Strategy:** Challenge the Evidence
- **Investigation:** Linjenumre og påstanden om børns data blev tjekket i koden.
- **Result:** Partially Refuted
- **Impact:** "Børns data" er ændret til "husstandsoplysninger", fordi profilen gemmer et ja/nej-flag for børn, ikke detaljer om dem.

### V4: Rækkevidden af 5.1.2(i)

- **Strategy:** Challenge the Evidence
- **Investigation:** Om reglen om AI-samtykke rammer appen, når LLM'en ikke får ansøgeroplysninger.
- **Result:** Partially Refuted
- **Impact:** Formuleringen er nedtonet: reglen rammer ønsker sendt til AI og muligvis ansøgninger til udlejere; det sidste er en fortolkning.

### V5: Gemini-vilkår

- **Strategy:** Challenge the Evidence
- **Investigation:** Kildens alder og styrke.
- **Result:** Confirmed
- **Impact:** Markeret som single-source og arkiveret; Claude nævnt som alternativ udbyder.

### V6: BoligPortal-sagen

- **Strategy:** Challenge the Evidence-Gathering Integrity
- **Investigation:** Kildernes autoritet og om ophævelsen er en sejr i selve sagen.
- **Result:** Partially Refuted
- **Impact:** Beskrevet som svagt dokumenteret og som en midlertidig afgørelse, ikke en dom.

### V7: Drikkepenge-reglen

- **Strategy:** Challenge the Recommendation
- **Investigation:** Om kaffe-linket er en reel stopklods.
- **Result:** Partially Refuted
- **Impact:** Nu "sandsynligvis, ikke verificeret" og beskrevet som let at fjerne.

### V8: EU-provisionen

- **Strategy:** Challenge the Evidence
- **Investigation:** Om tallene stammer fra EU eller fra Apple.
- **Result:** Confirmed
- **Impact:** Omtalt som Apples egne annoncerede vilkår.

### V9: Sporbarhed

- **Strategy:** Challenge the Evidence
- **Investigation:** Om hver henvisning støtter sin påstand.
- **Result:** Partially Refuted
- **Impact:** A1 er markeret som delvis læst; O2's lavere risiko er markeret som slutning; det er nævnt, at web-push kræver en service worker, som ikke findes.

### V10: Kildernes troværdighed

- **Strategy:** Challenge the Evidence-Gathering Integrity
- **Investigation:** Om svage kilder bærer konklusionen.
- **Result:** Confirmed
- **Impact:** Konklusionen "ikke som den er i dag" hviler på fakta fra koden og holder, også uden blog- og forumkilderne.

### Adjustments Made

Anbefalingen er omskrevet fra "behold web-appen nu, O2 senere" til en todelt anbefaling for eget brug og offentlig lancering, med O5 og O6 tilføjet. Flere påstande er nedtonet eller markeret som svagt dokumenteret.

### Confidence Assessment

- **Confidence:** Medium
- **Remaining Risks:** Apples retningslinjer er kun delvist læst. BoligPortal-kendelsen er ikke læst og kan ændres efter anke. Gemini-vilkårene er fra en arkiveret version. Fuldmagt, ophavsret til fotos og databaseret for enkelte udlejere har ingen kilder. Testdistribution og alternative markedspladser er ikke undersøgt.

## Sources

| ID | Source | Link / location | Retrieved | Trust class | Summary (one line) | Evidence status |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Apple App Review Guidelines | https://developer.apple.com/app-store/review/guidelines/ | 2026-11-30 | web | Regler 4.2, 4.5.4, 4.8, 5.1.1(i)/(v), 5.1.2(i), 5.2.1/5.2.2, 3.1.1; ingen regel om formular-automatisering fundet i den læste del | single source (primær, delvis læst) |
| A2 | Apple Developer News, opdaterede regler | https://developer.apple.com/news/?id=ey6d8onl | 2026-11-30 | web | 13. nov. 2025: 5.1.2(i) omfatter nu tredjeparts-AI | corroborated by A1, A3 |
| A3 | TechCrunch om AI-reglen | https://techcrunch.com/2025/11/13/apples-new-app-review-guidelines-clamp-down-on-apps-sharing-personal-data-with-third-party-ai | 2026-11-30 | web | Dækning af AI-samtykkereglen; rækkevidde over backend-kald er fortolkning | corroborated by A1, A2 (rækkevidde single source) |
| A4 | Apple Newsroom, EU-ændringer | https://apple.com/newsroom/2026/08/apple-announces-changes-for-apps-in-the-european-union | 2026-11-30 | web | EU-vilkår fra 1. okt. 2026: 15–26 % på køb i appen, 10–15 % på links ud | single source (caveated) |
| A5 | MacRumors om Epic-sagen | https://www.macrumors.com/2026/04/29/epic-games-wins-reversal-app-store-fee-battle/ | 2026-11-30 | web | Provision på links ud i USA er uafklaret efter april 2026 | single source (caveated) |
| A6 | App Store Connect: DSA-erhvervsstatus | https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-compliance-information | 2026-11-30 | web | EU kræver erklæret erhvervsstatus; adresse, telefon og e-mail vises offentligt | corroborated (MacRumors) |
| A7 | Apple Developer Program | https://developer.apple.com/programs/whats-included/ | 2026-11-30 | web | 99 dollars om året; enkeltpersoner kan tilmelde sig | single source (primær) |
| A8 | Apple: krav til tredjeparts-SDK'er | https://developer.apple.com/support/third-party-SDK-requirements/ | 2026-11-30 | web | Privacy manifest for SDK'er; udvikleren står inde for deres dataforbrug | single source (caveated) |
| A9 | Apples udviklerforum om 4.2 | https://developer.apple.com/forums/thread/812889 | 2026-11-30 | web | Web-indpakkede apps afvises ofte; push alene kaldt utilstrækkeligt | corroborated på tværs af tråde (anekdotisk) |
| A10 | Apples udviklerforum om drikkepenge | https://developer.apple.com/forums/thread/844046 | 2026-11-30 | web | Udviklere bedt om at erstatte tip-links med køb i appen; uensartede udfald | contradicted internally (anekdotisk) |
| A11 | BDK Advokati om BoligPortal mod ReData | https://bdkadvokati.com/boligportal-v-redata-danish-court-finds-data-scraping-infringes-database-rights | 2026-11-30 | web | Sø- og Handelsretten okt. 2025: scraping krænkede databaseret og § 3 | corroborated by A12, A13 |
| A12 | Hogan Lovells: Østre Landsret 12. maj 2026 | https://digital-client-solutions.hlc.com/resources/ai-litigation-case-law-tracker/case/boligportal-a-s-v-redata-a-s/decision/74 | 2026-11-30 | web | Forbud ophævet: forbehold i HTML ikke maskinlæsbart; anke angivet verserende | corroborated by A13 (svagt) |
| A13 | Substack-kommentar | https://p4sc4l.substack.com/p/denmark-this-ruling-is-important | 2026-11-30 | web | Samme udfald; databaseret "ikke tilstrækkeligt godtgjort" på foreløbigt stadie | corroborated by A12 (bemærkning single source) |
| A14 | Dansk Erhverv | https://www.danskerhverv.dk/branche/medier-kreative-erhverv/ny-hollandsk-afgorelse-om-ophavsret-og-tekst-og-datamining/ | 2026-11-30 | web | Kendelsen U.2026.3755Ø findes | single source (kun eksistens) |
| A15 | Gemini API-vilkår (arkiv) | https://ai.google.dev/gemini-api/terms-archive/terms_09_25_25 | 2026-11-30 | web | Apps til brugere i EØS, CH og UK skal bruge betalte tjenester; brugere 18+ | single source (caveated, arkiveret) |
| A16 | Forbrugerombudsmanden om abonnementer | https://forbrugerombudsmanden.dk/media/52295/orienteringsbrev-til-danske-medier.pdf | 2026-11-30 | web | Fornyelse oplyses tydeligt; undgå "prøv"; 14 dages fortrydelse | corroborated (Dansk Erhverv 2026) |
| A17 | Skat om momsregistrering | https://skat.dk/erhverv/moms/moms-saadan-goer-du/saadan-registrerer-du-din-virksomhed-for-moms | 2026-11-30 | web | Momsregistrering over 50.000 kr. om året | corroborated (PwC) |
| A18 | Datatilsynet om oplysningspligt og DPIA | https://www.Datatilsynet.dk/Media/638067810110376768/Oplysningspligt.pdf | 2026-11-30 | web | Privatlivspolitik opfylder oplysningspligt, men er ikke retsgrundlag; DPIA ved 2+ kriterier | corroborated på tværs af vejledninger |
| A19 | Almenlejeloven § 7 | https://danskelove.dk/almenlejeloven/7 | 2026-11-30 | web | Forbud mod betaling retter sig mod udlejere, ikke søgetjenester | single source (caveated) |
| A20 | Login | `worker/src/auth.ts:1-12` | n/a | codebase | Én fælles adgangskode; ingen brugerkonti | codebase |
| A21 | PWA | `worker/public/manifest.webmanifest`, `worker/public/index.html:9,13` | n/a | codebase | Installerbar web-app; ingen service worker, offline eller web-push | codebase |
| A22 | Ansøgerdata | `worker/src/api.ts:236-250,172-181`, `worker/src/settings.ts:263` | n/a | codebase | Navn, e-mail, telefon, fødselsdato og husstand i databasen; sletning kun for demo/test; ingen privatlivspolitik | codebase |
| A23 | Data til LLM | `agent/scoring.py:88-101,120-133` | n/a | codebase | LLM får boligdata og ønsker, ingen ansøgeroplysninger; Claude understøttes også | codebase |
| A24 | Fotos | `worker/public/app.js:816-819` | n/a | codebase | Udlejernes fotos vises via direkte links | codebase |
| A25 | Kaffe-link | `worker/public/index.html:130-131` | n/a | codebase | "Buy me a coffee"-link i dashboardet | codebase |
| A26 | Automatisk ansøgning | `agent/submit/`, `worker/src/api.ts:53-60`, `worker/src/sendnow.ts` | n/a | codebase | Udfylder udlejeres formularer med ansøgerdata; stopper ved captcha; dry-run, dagligt loft, dedup | codebase |
| A27 | Beskeder | `agent/notify.py`, `worker/src/notify.ts` | n/a | codebase | Beskeder via ntfy; intet Apple-push eller web-push | codebase |
| A28 | Kort | `worker/public/app.js:1187`, `worker/src/geo.ts:15` | n/a | codebase | OpenStreetMap-kort og -adressesøgning; biblioteker fra CDN | codebase |

### A1: Apple App Review Guidelines — recommendation-bearing

- **Link / location:** https://developer.apple.com/app-store/review/guidelines/
- **Retrieved:** 2026-11-30
- **Trust class:** web (outside the trust boundary)
- **Summary:** Apples egne regler. En app skal være mere end en ompakket hjemmeside (4.2), skal tilbyde sletning af konto (5.1.1(v)), skal have udtrykkeligt samtykke før persondata deles med tredjepart inklusive AI (5.1.2(i)), og skal have lov efter tredjeparters vilkår til at bruge deres indhold (5.2.2). Betalte digitale funktioner kræver køb i appen eller et tilladt link ud (3.1.1). Hentningen var ufuldstændig, så afsnit 5.6 er ikke læst.
- **Evidence status:** single source (primær, delvis læst)

### A20: Login — recommendation-bearing

- **Link / location:** `worker/src/auth.ts:1-12`
- **Retrieved:** n/a
- **Trust class:** codebase (trusted current-state anchor)
- **Summary:** Dashboardet er låst med én fælles adgangskode og en session-cookie. Der findes ingen brugerkonti, tilmelding eller adskillelse mellem brugere.
- **Evidence status:** codebase

### A22: Ansøgerdata — recommendation-bearing

- **Link / location:** `worker/src/api.ts:236-250,172-181`, `worker/src/settings.ts:263`
- **Retrieved:** n/a
- **Trust class:** codebase (trusted current-state anchor)
- **Summary:** Profilen med navn, e-mail, telefon, fødselsdato og husstand gemmes i databasen. Data kan kun slettes i demo- og testtilstand, og der findes ingen privatlivspolitik, vilkår, eksport eller sletning af egne data.
- **Evidence status:** codebase
