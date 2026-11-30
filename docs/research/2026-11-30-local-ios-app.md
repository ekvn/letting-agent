# Research: Kan Letting Agent gentænkes som en app, der kører helt på telefonen?

Spørgsmålet er, om Letting Agent kan blive en iOS-app uden server, uden LLM-tjeneste (LLM er en sprogmodel, der i dag vurderer bløde ønsker) og uden automatisk ansøgning. Brugeren tilføjer udlejere, appen henter nye boliger, sender notifikationer og giver en score efter brugerens kriterier. Målet er at fjerne løbende udgifter, vedligehold og det meste af compliance, og måske udvide til andels- og ejerboliger med et opsætningsflow i starten. Evidenskrav: strengt.

Dette er research, ikke juridisk rådgivning. Selve designet af appen og opsætningsflowet hører til et senere trin (se sidst).

## Summary

Ja, det kan teknisk lade sig gøre, men appen mister det, der gør den værdifuld i dag: hastigheden. En iPhone-app uden server bestemmer ikke selv, hvornår den må tjekke for nye boliger. iOS gør det, når systemet vil, ofte med mange timers mellemrum og nogle gange slet ikke. I dag opdages en bolig på cirka et minut.

Notifikationer og filtre virker fint på telefonen, og det meste af den nuværende logik kan genbruges. Men scoren uden LLM findes i dag kun som en demo, så den skal bygges. Brugere kan heller ikke selv tilføje en udlejer uden tekniske regler, så du skal vedligeholde et katalog over udlejere.

Compliance bliver langt lettere: ingen konti, ingen persondata hos dig, ingen AI-samtykke og ingen ansøgninger på andres vegne. Der er stadig krav om privatlivspolitik, erhvervsstatus i EU og tilladelse fra hver side, du henter indhold fra. Andels- og ejerboliger annonceres mest via portaler og ejendomsmæglere, så udvidelsen er ikke realistisk under samme model.

Der er ingen klar vinder. Det afgøres af, om en notifikation timer senere stadig har værdi for lejere, og af hvor ofte iOS reelt opdaterer appen. Begge dele kan testes billigt.

- **Confidence:** Low
- **Web search:** used

## Research Results

### Notifikationer og filtre virker på telefonen

En opdatering i baggrunden kan sende en lokal notifikation med det samme (A8). Faste filtre (A35), prischeck (A37), regler for notifikationer og stille timer (A38), sammenligning af nye og kendte boliger (A34) og høflig tilbagetrækning ved for mange kald (A42) er ren logik, der kan oversættes til Swift (Apples programmeringssprog til iOS-apps). Grænsen på 64 ventende notifikationer (A8, A9) betyder kun noget, hvis appen udsætter beskeder, fx i stille timer.

### Scoren uden LLM skal bygges

Den eneste score uden LLM i koden er en demo-stub til testdata, ikke en rigtig scorer (A36). En app uden LLM skal derfor have en ny score ud fra vægtede kriterier, bygget oven på filtrene (A35). Det er netop LLM-vurderingen af bløde ønsker, der adskiller produktet i dag, så den fordel forsvinder delvist.

Apples egen sprogmodel på telefonen er gratis og kører uden internet (A12). Den kræver iPhone 15 Pro eller nyere (A14) og kan kun læse cirka 4.000 tokens ad gangen (A13). Tokens er de små tekststykker, modellen læser i. Den kunne erstatte LLM'en på de nyeste telefoner.

### At hente boliger: ofte timer, muligvis aldrig

iOS kører baggrundsopdateringer, når systemet vurderer det. Apple siger, at udvikleren har "så godt som ingen kontrol", og at apps, der sjældent åbnes, måske slet ikke får tid (A1). Man kan ikke planlægge et bestemt tidspunkt (A2), og Strømsparetilstand slår baggrundsopdatering fra (A5). Apple oplyser ikke, hvor ofte det sker. Udviklere beretter om flere timers forsinkelse og højst cirka én gang om dagen [anekdotisk, A3]. Hvis brugeren tvangslukker appen, stopper opdateringen også [ingen kilde fundet].

Hver gang brugeren åbner appen, kan den tjekke med det samme. Skal opdateringen ske hvert minut, kræver det en server, der sender push, altså en besked udefra, som vækker appen (A7). Det bryder ønsket om ingen cloud.

### Hvorfor hastighed stadig betyder noget

Du har selv fortalt, at mange udlejere trækker lod blandt ansøgerne (A43). Det taler for, at det er mindre vigtigt at komme hurtigt. Men Københavns Kommune tilbyder fremvisning til de første 10, der henvender sig (A44), og der afgør hastighed alt. Hvor stor en del af markedet der fungerer på hver måde, er ikke undersøgt.

### Udlejere kan ikke tilføjes uden et katalog

I dag beskrives hver udlejer med håndskrevne regler: CSS-selektorer (angiver, hvor på siden oplysningerne står), regulære udtryk (mønstre, der finder teksten) og specialregler per side (A33). En almindelig bruger kan ikke selv skrive dem. I dag løses det med en LLM, der foreslår reglerne, og den forsvinder (A41). Appen skal derfor have et katalog, som du vedligeholder. I dag rummer det fem danske udlejere (A33). En side som Heimstaden hentes i dag via GitHub, fordi den begrænser trafik fra Cloudflare, den cloudtjeneste værktøjet kører på i dag (A33). Om den opfører sig anderledes over for en telefon, er ikke testet.

### Compliance: meget falder væk, noget bliver

Det falder væk:
- brugerkonti og sletning af konto (A19)
- serversikkerhed og databehandleraftaler
- vilkår for AI-tjenester
- samtykke til at dele data med AI
- spørgsmålet om at søge på andres vegne (A41)

Det bliver:
- en privatlivspolitik (A19)
- erhvervsstatus i EU (A20, A21)
- tilladelse fra hver side, appen henter indhold fra (A19)
- undtagelser for sider uden https, den krypterede forbindelse; Apples regel hedder App Transport Security (A16)

Om du som udvikler slipper for at være dataansvarlig, når intet forlader telefonen, er uafklaret. De fundne kilder siger, at undtagelsen for privat brug fortolkes snævert (A24, A25), og at man kan være dataansvarlig uden at se data (A26) [ingen direkte kilde]. Det kan derfor ikke regnes som en sikker besparelse.

### Databaseretten: en dom mod hentning af data, og uklar status i appel

Sø- og Handelsretten fandt i 2025, at det var ulovligt at hente data fra en portal, og at et forbehold i HTML var nok (A22). Om Østre Landsret har ophævet forbuddet, er uklart. Én kilde siger, at forbuddet blev ophævet i maj 2026 (A31, gentaget af A32). En anden udgave af samme oversigt siger, at sagen verserer (A23). Der er ingen primærkilde. Om en brugers egen telefon, der henter sider til privat brug, er omfattet, er ikke undersøgt [ingen kilde].

### Andels- og ejerboliger

Koden understøtter ingen af dem (A40). De annonceres mest via portaler og ejendomsmæglere, ikke via egne sider. Portaler kan blokere (A28), og påstande om åbne data fra Boligsiden er markedsføring fra skraber-firmaer, ikke tilladelse (A29). Der er ikke fundet åbne feeds eller API'er [ingen kilde].

### Pris: 99 dollars om året og ingen serverudgift

Det koster 99 dollars om året for Apples udviklerprogram (A17). Der er ingen serverudgift. Synkronisering via iCloud's private database betales af brugerens egen iCloud-plads (A18).

## Options to Consider

### O1: Ren telefon-app med katalog

- **What it is:** Baggrundsopdatering og tjek hver gang appen åbnes, lokale notifikationer, faste filtre, en ny vægtet score og et katalog over udlejere, som du vedligeholder.
- **Trade-offs:** Ingen løbende udgift og let compliance. Men notifikationer kan komme mange timer for sent eller udeblive, og kataloget skal vedligeholdes, når udlejere ændrer deres sider.
- **Rests on:** (A1), (A2), (A5), (A8), (A33), (A34), (A35), (A37), (A38), (A17)
- **Evidence status:** corroborated for begrænsningerne; hyppigheden er anekdotisk (A3).

### O2: O1 plus Apples sprogmodel på telefonen

- **What it is:** Bløde ønsker vurderes af Apples sprogmodel, der kører på telefonen, på understøttede iPhones; ellers den vægtede score.
- **Trade-offs:** Bevarer noget af LLM-fordelen gratis. Virker kun på iPhone 15 Pro og nyere, har en kort tekstgrænse, og modellen ændrer sig med iOS-opdateringer.
- **Rests on:** (A12), (A13), (A14)
- **Evidence status:** corroborated.

### O3: Mac-app som den, der henter

- **What it is:** En Mac-app tjekker udlejerne ofte, og iPhone-appen viser resultatet via iCloud.
- **Trade-offs:** Hurtigere tjek, når Mac'en er tændt. Hvordan iPhonen får besked i baggrunden, er ikke undersøgt.
- **Rests on:** (A18)
- **Evidence status:** single-source (caveated).

### O4: Brugerens egen server, som i dag

- **What it is:** Det nuværende open source-værktøj, som brugeren selv installerer, med en enkel app som visning.
- **Trade-offs:** Bevarer hastighed på et minut og automatisk ansøgning, og du har ingen driftsudgift. Men det kræver stadig teknisk opsætning, som du ville undgå.
- **Rests on:** (A7), (A41)
- **Evidence status:** corroborated for push-kravet.

Ikke undersøgt, men nævnt af valideringen: indlæsning af e-mail-alarmer fra udlejere, RSS-feeds og widgets som hjælpere. Widgets opdateres efter et budget, der afhænger af, hvor ofte de ses (A10). Genveje kan højst gentages dagligt (A11).

## Recommendation

- **Recommendation:** Ingen klar vinder. Det afgøres af to ting, som begge kan testes billigt:
    1. **Hvor ofte iOS reelt opdaterer appen.** Byg en lille testapp, der henter én udlejerside i baggrunden, og mål det på din egen iPhone i en til to uger.
    2. **Om en notifikation timer senere har værdi.** Brug dine egne data til at se, hvor mange af dine invitationer der kom fra boliger, du søgte inden for en time, mod senere.

    Viser testen opdateringer inden for en time eller to, og at sene ansøgninger stadig giver invitationer, så er O1 med O2 som tilvalg den bedste vej. Andels- og ejerboliger bør vente, indtil der findes en lovlig kilde. Viser testen det modsatte, så behold O4 til dig selv og drop en offentlig telefon-app.
- **Evidence basis:**
    - Bekræftet: begrænsningerne for baggrundsopdatering (A1, A2, A4, A5), push kræver server (A7), Apples krav (A19, A20, A21), genbrug af logik (A34, A35, A37, A38, A42), Apples sprogmodel (A12, A13, A14), afgørelsen i første instans (A22).
    - Single-source eller anekdotisk: den faktiske hyppighed (A3), at kommunen vælger de første 10 (A44), brugerens oplevelse af lodtrækning (A43), status i Østre Landsret (A23 mod A31).
    - Uden kilde: om udvikleren er dataansvarlig, privat brug under databaseretten, feeds for andels- og ejerboliger, og om notifikationer timer senere har værdi.

## Validation

### V1: Scoren uden LLM

- **Strategy:** Challenge the Evidence
- **Investigation:** Om scoren uden LLM i koden er en rigtig scorer.
- **Result:** Refuted
- **Impact:** Den er en demo-stub. Rapporten siger nu, at scoren skal bygges, og at LLM-fordelen delvist forsvinder.

### V2: Søgning efter andel og eje

- **Strategy:** Challenge the Evidence
- **Investigation:** Søgning med ordgrænser efter andelsbolig, ejerbolig, ejerlejlighed og andelsforening.
- **Result:** Confirmed
- **Impact:** Ingen fund; konklusionen holder.

### V3: Brugere kan selv tilføje sider

- **Strategy:** Challenge the Options Framing
- **Investigation:** Hvordan udlejere beskrives i dag.
- **Result:** Refuted
- **Impact:** Kræver et vedligeholdt katalog. Det er tilføjet som en udgift i O1.

### V4: Opsætningsflowet kan genbruges

- **Strategy:** Challenge the Evidence
- **Investigation:** Hvilke trin i den nuværende opsætning der hører til ansøgning.
- **Result:** Partially Refuted
- **Impact:** Kun område og budget, størrelse og ønsker samt sider kan genbruges. "Om mig" og "tekst" hører til ansøgningen.

### V5: Forsinkelsens størrelse

- **Strategy:** Challenge the Evidence
- **Investigation:** Om "timer" er dokumenteret.
- **Result:** Partially Refuted
- **Impact:** Ingen officiel værdi findes. Rapporten siger nu "ofte mange timer, muligvis aldrig".

### V6: Værdien uden hastighed

- **Strategy:** Challenge the Recommendation
- **Investigation:** Om O1 stadig giver værdi.
- **Result:** Refuted
- **Impact:** Anbefalingen er ændret til "ingen klar vinder" med to tests, der kan afgøre det.

### V7: Manglende muligheder

- **Strategy:** Challenge the Options Framing
- **Investigation:** E-mail, RSS, Mac-app, brugerens egen server, widgets.
- **Result:** Partially Refuted
- **Impact:** O4 er tilføjet; resten er nævnt som ikke undersøgt.

### V8: Grænsen på 64 notifikationer

- **Strategy:** Challenge the Evidence
- **Investigation:** Om grænsen er relevant.
- **Result:** Confirmed
- **Impact:** Nævnes nu kun for udsatte beskeder.

### V9: Dataansvar

- **Strategy:** Challenge the Evidence
- **Investigation:** Om kilderne støtter, at udvikleren ikke er dataansvarlig.
- **Result:** Refuted
- **Impact:** Nu "uafklaret, ingen direkte kilde" og regnes ikke som en besparelse.

### V10: Østre Landsret

- **Strategy:** Challenge the Evidence-Gathering Integrity
- **Investigation:** Om kilderne er uafhængige.
- **Result:** Partially Refuted
- **Impact:** A23 og A31 er samme oversigt på to domæner, og A32 gentager A31. Status er uafklaret, men anbefalingen afhænger ikke af den.

### V11: Ubrugte kilder

- **Strategy:** Challenge the Evidence
- **Investigation:** Om alle kilder i registret støtter en påstand.
- **Result:** Partially Refuted
- **Impact:** SwiftSoup og Apples fortrydelsesret er fjernet fra registret; Genveje og widgets nævnes nu i teksten.

### V12: Kilder kun set i uddrag

- **Strategy:** Challenge the Evidence-Gathering Integrity
- **Investigation:** Hvor mange kilder der kun er læst i søgeuddrag.
- **Result:** Confirmed
- **Impact:** Markeret i registret. Strømsparetilstand, enhedskrav og grænsen på 64 hviler på uddrag.

### V13: Udvidelse til andel og eje

- **Strategy:** Challenge the Recommendation
- **Investigation:** Om der findes en lovlig kilde uden portaler.
- **Result:** Refuted
- **Impact:** Udvidelsen er udskudt.

### Adjustments Made

Anbefalingen er omskrevet fra "byg O1, O2 som tilvalg" til "ingen klar vinder" med to tests. Scoren er beskrevet som noget, der skal bygges. Kataloget er tilføjet som en vedligeholdelsesudgift. Dataansvar er nedgraderet til uafklaret. Andel og eje er udskudt, og O4 er tilføjet.

### Confidence Assessment

- **Confidence:** Low
- **Remaining Risks:** Den faktiske opdateringshyppighed er kun beskrevet anekdotisk. Værdien af sene notifikationer er ikke undersøgt. Flere Apple-kilder er kun læst i uddrag. Dataansvar og privat brug under databaseretten mangler kilder. Status i Østre Landsret mangler en primærkilde.

## Sources

| ID | Source | Link / location | Retrieved | Trust class | Summary (one line) | Evidence status |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | Apple DTS: hvor præcis er BGTaskScheduler | https://developer.apple.com/forums/thread/725675 | 2026-11-30 | web | Opdatering når systemet vil; "så godt som ingen kontrol"; sjældent brugte apps får måske ingen | corroborated by A2, A3 |
| A2 | Apple DTS: planlægning af baggrundsopgaver | https://developer.apple.com/forums/thread/770479 | 2026-11-30 | web | Kan ikke planlægges til et bestemt tidspunkt; tidligste start er kun en nedre grænse | corroborated by A1, A3 |
| A3 | Apples udviklerforum om hyppighed | https://developer.apple.com/forums/thread/724506 | 2026-11-30 | web | Udviklere beretter om timers forsinkelse eller ingen kørsel; højst cirka én gang om dagen | single source (anekdotisk, samstemmende) |
| A4 | Apple: baggrundsopgaver | https://developer.apple.com/documentation/uikit/using-background-tasks-to-update-your-app | 2026-11-30 | web | Korte opdateringsopgaver og lange behandlingsopgaver; eksempel med 15 minutters tidligste start | corroborated by A1, A2 |
| A5 | Apple: Strømsparetilstand | https://support.apple.com/101604 | 2026-11-30 | web | Strømsparetilstand slår baggrundsopdatering fra (kun set i uddrag) | single source (caveated) |
| A7 | Apple: baggrundsopdatering via push | https://developer.apple.com/tutorials/data/documentation/usernotifications/pushing-background-updates-to-your-app.md | 2026-11-30 | web | Stille push kræver en server, er ikke garanteret og begrænses | corroborated |
| A8 | Apple-ingeniør: grænse for lokale notifikationer | https://developer.apple.com/forums/thread/811171 | 2026-11-30 | web | 64 ventende lokale notifikationer per app | corroborated by A9 |
| A9 | Apples udviklerforum om notifikationer | https://developer.apple.com/forums/thread/765490 | 2026-11-30 | web | Grænsen på 64 er fællesskabskendt; gentagne tæller som én (kun uddrag) | corroborated by A8 |
| A10 | Apple WWDC21: widgets | https://developer.apple.com/wwdc21/10048 | 2026-11-30 | web | Widgets opdateres ca. 40–70 gange om dagen, hvis de ses ofte (kun uddrag) | single source (caveated) |
| A11 | Apple: Genveje-automatisering | https://support.apple.com/guide/shortcuts/apd932ff833f/ios | 2026-11-30 | web | Tidsudløste genveje gentages højst dagligt (kun uddrag) | single source (caveated) |
| A12 | Apple: Foundation Models | https://developer.apple.com/documentation/foundationmodels | 2026-11-30 | web | Apples sprogmodel på telefonen, gratis og offline; kræver Apple Intelligence | corroborated by A13 |
| A13 | Apple-ingeniør: sprogmodellens grænser | https://developer.apple.com/forums/thread/833642 | 2026-11-30 | web | 4.096 tokens; ingen fast modelversion; begrænset i baggrunden | corroborated |
| A14 | Apple: enheder med Apple Intelligence | https://support.apple.com/en-gb/guide/iphone/aside/iph275f4d617/26/ios/26 | 2026-11-30 | web | iPhone 15 Pro og nyere (kun uddrag) | corroborated |
| A16 | Apple: App Transport Security | https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity | 2026-11-30 | web | Sider uden https kræver undtagelser, som App Review spørger til (kun uddrag) | corroborated (OWASP) |
| A17 | Apple Developer Program | https://developer.apple.com/programs/whats-included/ | 2026-11-30 | web | 99 dollars om året for at distribuere | corroborated |
| A18 | Apples udviklerforum om CloudKit | https://developer.apple.com/forums/thread/715649 | 2026-11-30 | web | Privat iCloud-database tæller på brugerens iCloud, ikke udviklerens (kun uddrag) | corroborated |
| A19 | Apple App Review Guidelines | https://developer.apple.com/app-store/review/guidelines/ | 2026-11-30 | web | Privatlivspolitik kræves; sletning kun med konti; tilladelse fra tredjepart (5.2.2) | single source (primær, delvis læst) |
| A20 | Apple: DSA-erhvervsstatus | https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements | 2026-11-30 | web | Erhvervsstatus skal erklæres; hobbyudviklere er "unlikely" erhvervsdrivende | corroborated by A21 |
| A21 | Apple Developer News om erhvervsstatus | https://developer.apple.com/news/?id=einwn76m | 2026-11-30 | web | Apps uden erklæret status fjernet fra EU fra februar 2025 (kun uddrag) | corroborated by A20 |
| A22 | BDK Advokati: BoligPortal mod ReData | https://bdkadvokati.com/boligportal-v-redata-danish-court-finds-data-scraping-infringes-database-rights | 2026-11-30 | web | 2025: hentning fra portal krænkede databaseret og § 3; HTML-forbehold nok | corroborated by A23 (første instans) |
| A23 | Hogan Lovells-oversigt (ét domæne) | https://digital-client-solutions.hoganlovells.com/resources/ai-litigation-case-law-tracker/case/boligportal-a-s-v-redata-a-s | 2026-11-30 | web | Anke i Østre Landsret angivet som verserende | contradicted by A31 |
| A24 | EDPB-udtalelse om smartbriller | https://www.edpb.europa.eu/system/files/2026-11/20261013_edpb_012026_statement_smart-glasses_en.pdf | 2026-11-30 | web | Undtagelsen for privat brug fortolkes snævert (kun uddrag) | corroborated by A25 |
| A25 | Sammenfatning af EU-domstolens praksis | https://www.thomashelbing.com/en/wissen/dsgvo-hub/rechtsprechung/1.4.20-eugh-rynes | 2026-11-30 | web | Lindqvist og Ryneš: privat-undtagelsen er snæver | corroborated by A24 |
| A26 | EDPB-retningslinjer 07/2020 | https://www.edpb.europa.eu/system/files/2021-07/eppb_guidelines_202007_controllerprocessor_final_en.pdf | 2026-11-30 | web | Man kan være dataansvarlig uden at have adgang til data (kun uddrag) | single source (caveated) |
| A28 | Boligas vilkår | https://www.boliga.dk/vilkaar-og-betingelser | 2026-11-30 | web | Vilkårene tillader blokering og fjernelse; afsnit om automatisk adgang ikke læst | single source (caveated) |
| A29 | Apify: Boligsiden-skraber | https://apify.com/scrapeworks/boligsiden-real-estate-scraper/api | 2026-11-30 | web | Sælgere påstår, at Boligsiden har et åbent JSON-API; ikke en tilladelse | single source (markedsføring) |
| A31 | Hogan Lovells-oversigt (andet domæne) | https://digital-client-solutions.hlc.com/resources/ai-litigation-case-law-tracker/case/boligportal-a-s-v-redata-a-s/decision/74 | 2026-11-30 | web | Østre Landsret ophævede forbuddet 12. maj 2026; anke verserer | contradicted by A23 (samme kilde) |
| A32 | Substack-kommentar | https://p4sc4l.substack.com/p/denmark-this-ruling-is-important | 2026-11-30 | web | Gentager, at forbuddet blev ophævet | single source (gentager A31) |
| A33 | Udlejer-katalog | `config/catalog/dk/`, `worker/src/types.ts:7-30`, `config/catalog/dk/heimstaden.yaml:14` | n/a | codebase | Fem danske udlejere beskrevet med håndskrevne selektorer og regler; Heimstaden hentes via GitHub | codebase |
| A34 | Nye og kendte boliger | `worker/src/state.ts:21-54` | n/a | codebase | Finder nye og genåbnede boliger; ren logik | codebase |
| A35 | Faste filtre | `agent/filters.py` | n/a | codebase | Postnumre, områder, m², værelser, husleje inkl. aconto | codebase |
| A36 | Demo-score | `agent/scoring.py:323` | n/a | codebase | Regelbaseret score kun til demo- og testdata; den rigtige score bruger LLM | codebase |
| A37 | Prischeck | `worker/src/price.ts:1-88` | n/a | codebase | Husleje per m² mod områdets median | codebase |
| A38 | Notifikationsregler | `worker/src/notifyRules.ts` | n/a | codebase | Regler og stille timer; ren logik | codebase |
| A40 | Andel og eje | søgning med ordgrænser i hele repoet | n/a | codebase | Ingen understøttelse af andels- eller ejerboliger | codebase |
| A41 | Dele, der forsvinder | `agent/submit/`, `worker/src/sendnow.ts`, `agent/suggest.py`, `.github/workflows/` | n/a | codebase | Automatisk ansøgning, send med ét tryk, LLM-forslag til udlejere, GitHub Actions | codebase |
| A42 | Tilbagetrækning | `worker/src/backoff.ts:1-43` | n/a | codebase | Venter høfligt ved 429 og Retry-After | codebase |
| A43 | Din erfaring | provided: samtalen 2026-11-30 | n/a | provided | Udlejere vælger ofte ved lodtrækning, selv når man søger hurtigt | single source (caveated) |
| A44 | Københavns Kommune: boliger til leje | https://www.kk.dk/erhverv/ejendomme-og-udlejning/kommunens-lejemaal/boliger-til-leje | 2026-11-21 | web | De første 10 henvendelser tilbydes fremvisning, derefter lodtrækning | single source (caveated) |

### A1: Apple DTS om baggrundsopgaver — recommendation-bearing

- **Link / location:** https://developer.apple.com/forums/thread/725675
- **Retrieved:** 2026-11-30
- **Trust class:** web (outside the trust boundary)
- **Summary:** En Apple-ingeniør skriver, at baggrundsopdateringer kører, når systemet mener, appen har brug for det, og at udvikleren har "så godt som ingen kontrol". Det styres af enhedens tilstand og brugerens aktivitet, og en app, der sjældent åbnes, får sandsynligvis ingen tid. Lange behandlingsopgaver kører typisk om natten under opladning.
- **Evidence status:** corroborated by A2, A3

### A33: Udlejer-katalog — recommendation-bearing

- **Link / location:** `config/catalog/dk/`, `worker/src/types.ts:7-30`, `config/catalog/dk/heimstaden.yaml:14`
- **Retrieved:** n/a
- **Trust class:** codebase (trusted current-state anchor)
- **Summary:** Hver udlejer er beskrevet i en fil med selektorer, regulære udtryk og specialregler. Kataloget har fem danske udlejere, og Heimstaden hentes via GitHub, fordi siden begrænser Cloudflare.
- **Evidence status:** codebase

### A36: Demo-score — recommendation-bearing

- **Link / location:** `agent/scoring.py:323`
- **Retrieved:** n/a
- **Trust class:** codebase (trusted current-state anchor)
- **Summary:** Den regelbaserede score er beskrevet som deterministisk scoring til demodata og testkørsler. Den rigtige vurdering af bløde ønsker sker med en LLM.
- **Evidence status:** codebase
