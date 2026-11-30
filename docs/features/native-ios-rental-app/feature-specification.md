# Feature Specification: Letting Agent som iOS-app til lejeboliger

En gratis iPhone-app, der holder øje med de udlejere, brugeren vælger, og giver besked om nye lejeboliger, der passer til brugerens krav, ønsker og pendlertid. Appen arbejder på telefonen: der er ingen konti, intet sendes til udgiveren, der er ingen løbende udgifter for udgiveren, og appen søger aldrig på brugerens vegne.

## Outcome

En lejer i Danmark sætter appen op på få minutter og får derefter besked, når en ny lejebolig dukker op hos en udlejer, de følger, og de oplysninger, appen kan læse, passer til deres krav. Hver bolig vises med pris, størrelse, hvornår den blev fundet, pendlertid og en vurdering af, hvor godt den passer til brugerens bløde ønsker. Et prischeck mod området vises, når appen har set nok boliger til et prischeck ([D10](artifacts/decision-log.md#d10-prischeck-på-telefonen)). Brugeren søger selv hos udlejeren og kan følge sine ansøgninger i appen ([D1](artifacts/decision-log.md#d1-hvem-appen-er-til-og-hvordan-den-udgives), [D6](artifacts/decision-log.md#d6-alt-kører-på-telefonen)).

Testen af, hvor ofte telefonen tjekker, er sprunget over efter operatørens valg; appen bygges færdig ([D18](artifacts/decision-log.md#d18-grænse-for-at-bygge-appen)). Første udgave følger kun udlejere fra udgiverens katalog; "følg en hvilken som helst side" kommer i næste udgave ([D17](artifacts/decision-log.md#d17-første-udgave-har-kun-kataloget)).

Den nuværende løsning, med agenten i skyen og dashboardet, kører uændret videre ved siden af appen og deler ingen data med den ([D14](artifacts/decision-log.md#d14-den-nuværende-løsning-kører-uændret)).

### Funktioner fra den nuværende løsning

Hver funktion i den nuværende løsning er vurderet: **Med** (genbruges som i dag), **Tilpasset** (genbruges i ændret form), **Udskudt** (ikke nu, se Deferred) eller **Ikke med** ([D8](artifacts/decision-log.md#d8-hvilke-nuværende-funktioner-der-kommer-med)).

| Område | Funktion i dag | I appen | Hvorfor |
| --- | --- | --- | --- |
| Finde | Katalog over udlejere, der er sat op på forhånd | Tilpasset | Kun danske udlejere, i en kopi kun til appen, som kan rettes uden ny app-version ([D7](artifacts/decision-log.md#d7-appens-eget-katalog-kan-rettes-uden-ny-app-version), [D16](artifacts/decision-log.md#d16-appen-har-sin-egen-kopi-af-kataloget)) |
| Finde | Tilføj en hjemmeside, hvor en sprogmodel foreslår reglerne | Ikke med | Erstattes af "følg en hvilken som helst side" i næste udgave ([D2](artifacts/decision-log.md#d2-hvor-boligerne-kommer-fra)) |
| Finde | Tjek af udlejere hvert minut | Tilpasset | Telefonen tjekker, når systemet tillader det, og altid når appen åbnes ([D5](artifacts/decision-log.md#d5-hvor-ofte-appen-tjekker)) |
| Finde | Kort med boliger og valg af områder på kortet | Med | |
| Finde | Prischeck: husleje per m² mod områdets median | Tilpasset | Bygger på de boliger, telefonen selv har set, og viser sit grundlag ([D10](artifacts/decision-log.md#d10-prischeck-på-telefonen)) |
| Finde | Pause af en side, der beder om det | Med | |
| Finde | Besked, når en udlejer fejler flere gange i træk | Tilpasset | Kun som markering i listen for katalogudlejere ([D21](artifacts/decision-log.md#d21-fejl-hos-udlejere)) |
| Vurdere | Faste filtre: område, m², værelser, husleje inkl. aconto | Med | |
| Vurdere | Vægtede ønsker med score, begrundelse og ✓ / ✗ / "ikke nævnt" per ønske | Tilpasset | Telefonens indbyggede AI i stedet for en betalt sprogmodel ([D3](artifacts/decision-log.md#d3-hvad-telefonens-ai-gør)) |
| Vurdere | Stjerne og skjul | Med | Med fortryd og en liste over skjulte boliger |
| Vurdere | Regler for beskeder, stille timer, testbesked | Tilpasset | Telefonens egne beskeder; stille timer samler beskeder til bagefter ([D19](artifacts/decision-log.md#d19-hvornår-en-bolig-giver-besked)) |
| Vurdere | "Det gik du glip af" | Udskudt | Se Deferred |
| Vurdere | Hvornår boligen blev fundet | Med | Vises i beskeden og på boligen |
| Søge | Automatisk ansøgning, send med ét tryk, booking af fremvisning | Ikke med | Udelukket af rammen |
| Søge | Tekstskabeloner valgt efter regler | Udskudt | Se Deferred |
| Søge | Captcha-stop, dagligt loft, dry-run, "Klar til at søge?" | Ikke med | Hører til automatisk ansøgning |
| Efter | Tavle over ansøgninger (søgt, fremvisning, tilbud, afslag) | Tilpasset | Brugeren markerer selv, da appen ikke søger |
| Efter | Svarprocent per side og per tekst | Udskudt | Se Deferred |
| Efter | Fremvisning i kalenderen | Tilpasset | Brugeren indtaster selv tidspunktet |
| Efter | "Jeg har fundet en bolig" | Tilpasset | Sætter beskeder på pause og gemmer søgningen |
| Efter | Indsigt med grafer | Udskudt | Se Deferred |
| Opsætning | Opsætningsguide i fem trin | Tilpasset | Fire trin uden ansøger og tekst ([D11](artifacts/decision-log.md#d11-opsætningsflowet)) |
| Opsætning | Dansk og engelsk, lyst og mørkt tema | Med | |
| Opsætning | Demotilstand med eksempeldata | Udskudt | Se Deferred |
| Drift | Testtilstand, systemtjek, ændringslog, Live/Demo/Test | Ikke med | Hører til driften af agenten i skyen |
| Drift | Login med adgangskode | Ikke med | Ingen konti ([D6](artifacts/decision-log.md#d6-alt-kører-på-telefonen)) |
| Drift | Nødstop (kill switch) | Tilpasset | "Pause alle beskeder" |
| Støtte | "Buy me a coffee" i dashboardet | Ikke med | Apple afviser sandsynligvis links til drikkepenge i appen ([D15](artifacts/decision-log.md#d15-ingen-donationslink-i-appen)) |
| Design | Blå identitet, boligkort, bundmenu, ark med detaljer | Med | Appen genbruger dashboardets og promo-billedernes udseende, men ikke løfterne om hastighed og automatisk ansøgning ([D20](artifacts/decision-log.md#d20-ingen-løfter-om-hastighed)) |

## Actors and Triggers

- **Actors** — lejeren, der bruger appen; telefonens system, der bestemmer, hvornår appen må arbejde i baggrunden; udlejernes offentlige hjemmesider; telefonens indbyggede AI; telefonens rutetjeneste; udgiverens offentlige katalog for appen.
- **Triggers** — brugeren åbner appen eller bringer den frem; brugeren trækker ned for at tjekke; telefonens system giver appen tid i baggrunden; brugeren følger eller holder op med at følge en udlejer; brugeren ændrer krav, ønsker, pendlersted eller transportform.
- **Preconditions** — brugeren har gennemført opsætningen og følger mindst én udlejer. Beskeder kræver, at brugeren har givet lov til beskeder.

## Primary Flow

1. Brugeren åbner appen første gang og gennemgår opsætningen i fire trin: område og budget, størrelse og ønsker, pendling og udlejere. Hvert trin har tilbage, ønsker og pendling kan springes over, og alt kan ændres senere under Søgning ([D11](artifacts/decision-log.md#d11-opsætningsflowet)).
2. Appen forklarer med sine egne ord, hvorfor den beder om lov til beskeder, og at den tjekker, når telefonen tillader det, og altid når appen åbnes. Først når brugeren trykker "Tillad", vises telefonens egen forespørgsel; "Ikke nu" bruger ikke forespørgslen op ([D5](artifacts/decision-log.md#d5-hvor-ofte-appen-tjekker)).
3. Appen henter de valgte udlejeres sider med det samme. De boliger, der allerede er der, vises i listen, filtreret og vurderet, under "Var der allerede, da du startede", men giver ingen besked ([D19](artifacts/decision-log.md#d19-hvornår-en-bolig-giver-besked)).
4. Senere, når appen åbnes, bringes frem, trækkes ned eller får tid i baggrunden, henter den de fulgte udlejere. Udlejeren, der er tjekket længst tid siden, kommer først, og én udlejer tjekkes aldrig oftere end et fast minimum fra samme telefon ([D13](artifacts/decision-log.md#d13-høflig-hentning)).
5. For hver udlejer henter appen listen over boliger én gang og hver ny boligs egen side én gang, og læser pris, aconto, m², værelser, adresse og indflytning. Svarer en udlejer ikke inden for en fast tid, markeres den "svarer ikke" for dette tjek, og de andre udlejere tjekkes stadig ([D13](artifacts/decision-log.md#d13-høflig-hentning)).
6. Appen sammenligner med de boliger, den har set før. En bolig er ny, når appen ikke har set den før. En bolig, der forsvinder og kommer tilbage inden for 30 dage, er den samme bolig og beholder sin stjerne, skjul og status på tavlen ([D19](artifacts/decision-log.md#d19-hvornår-en-bolig-giver-besked)).
7. Hver ny bolig tjekkes mod de faste krav. Boliger, der ikke opfylder dem, gemmes, men giver ingen besked.
8. Appen beregner pendlertid til brugerens sted med den valgte transportform. Ligger den over brugerens grænse, giver boligen ingen besked ([D4](artifacts/decision-log.md#d4-pendlerfunktionen)).
9. Appen giver boligen en score efter de bløde ønsker med en kort begrundelse og ✓ / ✗ / "ikke nævnt" per ønske. Beskeden venter aldrig på AI'en: kan AI'en ikke nå det, bruges den faste score, og AI-scoren opdaterer boligen senere uden en ny besked ([D3](artifacts/decision-log.md#d3-hvad-telefonens-ai-gør), [D12](artifacts/decision-log.md#d12-vurdering-uden-ai)).
10. Hvis boligen opfylder brugerens regler for beskeder, sender appen én besked med adresse, pris, m², pendlertid, score og hvornår den blev fundet. Falder det i stille timer, samles alle sådanne boliger i én besked, når de stille timer slutter, eller ved første tjek derefter ([D19](artifacts/decision-log.md#d19-hvornår-en-bolig-giver-besked)).
11. Brugeren trykker på beskeden og ser boligen med detaljer, prischeck og et link, der åbner selve annoncen hos udlejeren, eller udlejerens liste, hvis annoncen ikke har sin egen side. Brugeren søger selv.
12. Brugeren markerer boligen som søgt og flytter den senere på tavlen til fremvisning, tilbud eller afslag, med et tryk eller ved at trække.

## Alternate Flows and States

### Brugeren følger en hvilken som helst side (næste udgave)

- **Entry condition:** Funktionen er frigivet efter en test på 3–5 rigtige udlejersider og en advokats vurdering ([D17](artifacts/decision-log.md#d17-første-udgave-har-kun-kataloget)). Brugeren vælger "Følg en anden side" og indsætter adressen på en udlejers side med ledige boliger.
- **Sequence:** Appen henter siden og viser de annoncer, den kan genkende, og for hver annonce, hvilke oplysninger den kunne læse. På telefoner uden indbygget AI siges det her, at appen kun kan melde nye annoncer uden pris og m². Brugeren bekræfter, giver siden et navn og vælger, om de vil have besked om alle nye annoncer eller kun dem, der kunne tjekkes. Ved senere tjek gælder: er en oplysning læst og i strid med et fast krav, gives ingen besked; kan oplysningerne ikke læses, siger beskeden i tekst "ikke tjekket mod dine krav". Kan siden senere ikke læses, får brugeren én besked med forslag om at tjekke adressen eller fjerne siden ([D21](artifacts/decision-log.md#d21-fejl-hos-udlejere), [D2](artifacts/decision-log.md#d2-hvor-boligerne-kommer-fra)).
- **Exit:** Siden står på listen over fulgte udlejere og kan fjernes igen. Dens nuværende annoncer vises i listen uden besked ([D19](artifacts/decision-log.md#d19-hvornår-en-bolig-giver-besked)).

### Telefonen kan ikke bruge AI lige nu

- **Entry condition:** Telefonen understøtter ikke telefonens indbyggede AI, AI'en er slået fra, eller den er ved at blive hentet.
- **Sequence:** Scoren bygges af de faste kriterier og af, om ønskernes ord står i annonceteksten. Et ønske, hvis ord ikke står i annoncen, vises som "ikke nævnt", ikke som ✗. Boligens ark siger i ord, hvordan den er vurderet: "vurderet ud fra ord i annoncen" ([D12](artifacts/decision-log.md#d12-vurdering-uden-ai)).
- **Exit:** Under Søgning står i én linje, hvorfor vurderingen er enklere, og om det kan ændres (fx ved at slå AI til).

### Jeg har fundet en bolig

- **Entry condition:** Brugeren trykker "Jeg har fundet en bolig".
- **Sequence:** Appen sætter alle beskeder og baggrundstjek på pause og viser de ansøgninger, der stadig står som søgt, så brugeren kan trække dem tilbage hos udlejeren.
- **Exit:** Søgningen er gemt og kan genoptages med ét tryk.

### Pause

- **Entry condition:** Brugeren trykker "Pause alle beskeder".
- **Sequence:** Appen holder op med at tjekke i baggrunden og sender ingen beskeder. Åbner brugeren appen, opdateres listen stadig. Statuslinjen viser "Beskeder på pause – Genoptag", så længe pausen varer.
- **Exit:** Brugeren genoptager, og appen tjekker med det samme.

### Brugeren ændrer søgningen

- **Entry condition:** Brugeren ændrer krav, ønsker, pendlersted eller transportform.
- **Sequence:** Gemte boliger får opdateret filterresultat, score og pendlertid. En bolig, der først nu passer, vises i listen, men giver ingen besked ([D19](artifacts/decision-log.md#d19-hvornår-en-bolig-giver-besked)).
- **Exit:** Listen afspejler de nye indstillinger.

## Edge Cases and Failure Modes

| Condition | Required Behavior |
| --- | --- |
| Telefonen giver ikke appen tid i baggrunden i lang tid | Statuslinjen viser tidspunktet for den udlejer, der er tjekket længst tid siden. Over en fast grænse bliver den en advarsel i tekst. Kan appen se årsagen (baggrundsopdatering slået fra, strømsparetilstand, beskeder i en samlet oversigt), nævnes den med en genvej til indstillingen; ellers står der "Åbn appen jævnligt – så tjekker vi med det samme" ([D5](artifacts/decision-log.md#d5-hvor-ofte-appen-tjekker)) |
| Et tjek i baggrunden stopper, før alle udlejere er nået | Udlejere, der ikke blev nået, står som "ikke tjekket" med deres egen tid, aldrig som "virker ikke". De kommer først ved næste tjek |
| Et tjek stopper, efter at en besked er sendt, men før boligen er gemt | Boligen meldes ikke igen; én bolig giver højst én besked, så længe appen kender den ([D19](artifacts/decision-log.md#d19-hvornår-en-bolig-giver-besked)) |
| En katalogudlejers side svarer ikke eller har ændret sig, så ingen boliger kan læses | Udlejeren markeres "virker ikke lige nu – vi retter det via kataloget; du skal ikke gøre noget". Ingen besked. Markeringen forsvinder synligt, når siden virker igen ([D21](artifacts/decision-log.md#d21-fejl-hos-udlejere)) |
| En udlejers side beder appen om at vente | Appen tjekker ikke siden igen, før den angivne tid er gået (højst seks timer; ellers 15 minutter) ([D13](artifacts/decision-log.md#d13-høflig-hentning)) |
| En udlejers side afviser appen | Udlejeren markeres "udlejeren afviser automatiske tjek", forskelligt fra "virker ikke", og appen prøver ikke igen før næste katalogopdatering eller et tryk fra brugeren ([D13](artifacts/decision-log.md#d13-høflig-hentning)) |
| Mange "nye" boliger på én gang fra samme udlejer, typisk fordi siden er lavet om | Boligerne vises som set, ikke som nye, og giver ingen besked |
| Katalogfilen kan ikke hentes eller ikke forstås | Appen bruger den senest fungerende eller den, der fulgte med appen. En rettet fil virker senest ved næste tjek ([D7](artifacts/decision-log.md#d7-appens-eget-katalog-kan-rettes-uden-ny-app-version)) |
| Flere katalogudlejere fejler i samme tjek | Hver markeres i listen; brugeren får ingen beskeder om det |
| En udlejer, brugeren følger, fjernes fra kataloget | Udlejeren står som "ikke længere understøttet"; stjerner, skjul og tavle bevares |
| Telefonens AI kan ikke læse en annonce, er langsom eller giver et ugyldigt svar | Boligen vises med den faste score; beskeden sendes uden at vente ([D3](artifacts/decision-log.md#d3-hvad-telefonens-ai-gør)) |
| Telefonen er opdateret, og AI'en vurderer anderledes | Eksisterende scorer ændres ikke, og en ny score giver aldrig en besked ([D3](artifacts/decision-log.md#d3-hvad-telefonens-ai-gør)) |
| Pendlertid kan ikke beregnes for adressen | Boligen vises med "Pendlertid ukendt" og giver besked, som om grænsen ikke var sat |
| Den valgte transportform har ingen rejsetider i Danmark | Opsætningen siger det og lader brugeren vælge en anden form i stedet for at skifte i det stille |
| Adressen i annoncen er ufuldstændig | Pendlertid og placering på kortet beregnes ud fra postnummeret og markeres som omtrentlige |
| En bolig er ikke længere på udlejerens side | Boligen står som "Ikke længere på udlejerens side (sidst set …)" |
| Brugeren har nægtet beskeder | Appen virker stadig ved åbning og viser et banner om, at beskeder er slået fra, med en genvej til indstillinger |
| Brugeren sletter appen eller skifter telefon | Appen fortæller ét sted i indstillingerne, hvor data ligger. Efter en ny opsætning meldes eksisterende boliger ikke som nye |

## User Interactions

- **Affordances:** Bundmenu med fire faner: Boliger, Ansøgninger, Søgning og Indstillinger. Boligkort, der kan stryges for stjerne eller skjul, og som også har knapper til det samme; skjul kan fortrydes, og skjulte boliger kan ses. Træk ned for at tjekke nu. Et ark med detaljer og et link til annoncen. Et kort med boliger og områder, hvor områder også kan vælges ved navn. En tavle med ansøgninger, hvor kort kan flyttes med et tryk. "Pause alle beskeder" og "Jeg har fundet en bolig".
- **Feedback:**
    - Statuslinje øverst: "Følger 5 udlejere · ældste tjek for 12 min. siden", "tjekker…" under et tjek og resultatet bagefter ("2 nye" eller "intet nyt").
    - Beskeder med adresse, pris, m², pendlertid, score og hvornår boligen blev fundet. Er der gået lang tid siden forrige tjek, siger beskeden det: "Fundet kl. 14:02 – kan have ligget der siden kl. 05:50" ([D5](artifacts/decision-log.md#d5-hvor-ofte-appen-tjekker)).
    - Score med tal og ord, ikke kun farve, en kort begrundelse og ✓ / ✗ / "ikke nævnt" per ønske.
    - Prischeck som "typisk", "under" eller "over" i ord, med grundlaget: "sammenlignet med 6 boliger i 2200, som appen har set"; under fem boliger: "for få boliger til et prischeck" ([D10](artifacts/decision-log.md#d10-prischeck-på-telefonen)).
    - Statusændringer og tjekresultater læses op af skærmlæseren, og kortene kan bruges med den største tekststørrelse.
- **Error states:** "Ikke tjekket", "Svarer ikke", "Virker ikke lige nu", "Udlejeren afviser automatiske tjek", "Ikke længere understøttet". "Pendlertid ukendt". "Ikke længere på udlejerens side". Banner om slåede-fra beskeder. Tom tilstand, kun når intet passer: "Ingen boliger passer lige nu – vi tjekker, når telefonen tillader det, og hver gang du åbner appen."

## Coordinations

| Coordinating System | Direction | Interaction | Ordering / Consistency Requirement |
| --- | --- | --- | --- |
| Udlejernes hjemmesider | udgående | Appen henter offentlige lister over ledige boliger og hver ny boligs side | Én hentning af listen per udlejer per tjek plus én per ny bolig; et fast minimum mellem to tjek af samme udlejer; appen identificerer sig høfligt og respekterer en anmodning om at vente ([D13](artifacts/decision-log.md#d13-høflig-hentning)) |
| Telefonens system | indgående | Giver appen tid i baggrunden, når systemet vurderer det | Ingen garanti for hyppighed; appen må aldrig love et bestemt interval ([D5](artifacts/decision-log.md#d5-hvor-ofte-appen-tjekker)) |
| Telefonens indbyggede AI | lokal | Læser annoncetekst og vurderer bløde ønsker | Kun boligens tekst og brugerens ønsker gives til AI'en; resultatet bliver på telefonen ([D3](artifacts/decision-log.md#d3-hvad-telefonens-ai-gør)) |
| Telefonens rutetjeneste | udgående | Beregner rejsetid fra boligens adresse til brugerens sted | Rutetjenesten får boligens adresse og brugerens sted. En bolig viser samme pendlertid, indtil brugeren ændrer sted eller transportform |
| Udgiverens katalog for appen | udgående | Appen henter den nyeste udgave af appens eget katalog | Opdateres uden ny app-version; fejler eller ikke forstået bruges den senest fungerende ([D7](artifacts/decision-log.md#d7-appens-eget-katalog-kan-rettes-uden-ny-app-version)) |
| Telefonens kalender | udgående | Brugeren tilføjer en fremvisning | Kun når brugeren trykker |
| Den nuværende løsning i skyen | ingen | Deler ingen data med appen; dens egne fejlbeskeder til udgiveren er udgiverens tegn på, at en udlejers side har ændret sig | Kører uændret. Tegnet dækker ikke udlejere, der kun afviser telefoner, eller fejl, der kun findes i appens katalog ([D21](artifacts/decision-log.md#d21-fejl-hos-udlejere), [D14](artifacts/decision-log.md#d14-den-nuværende-løsning-kører-uændret)) |

## Out of Scope

- Automatisk ansøgning, send med ét tryk og booking af fremvisninger. Appen søger aldrig for brugeren.
- Betalt sprogmodel, server, brugerkonti og synkronisering mellem enheder.
- Andels- og ejerboliger.
- Ændringer i den nuværende løsning i skyen og i dashboardet.
- Betaling, abonnement og reklamer.
- Måling af brug eller fejlrapporter fra appen til udgiveren.

## Deferred (YAGNI)

Her står arbejde, som ingen dokumentation støtter endnu. Det er ikke arbejde, som opgaven udelukker. Hver post har den udløser, der ville begrunde at tage den op igen.

### Tekstskabeloner, der kopieres til udklipsholderen

- **Why deferred:** Brugeren har ikke bedt om hjælp til ansøgningsteksten i appen, og uden automatisk ansøgning er skabelonernes regler ikke nødvendige.
- **Reopen when:** Brugere beder om at gemme og kopiere deres ansøgningstekst.
- **Source:** Gennemgang af nuværende funktioner ([D9](artifacts/decision-log.md#d9-tekstskabeloner-udskydes))

### Indsigt med grafer og svarprocent per side

- **Why deferred:** I appen ville de kun bygge på brugerens egne markeringer af nogle få ansøgninger, og ingen har bedt om dem.
- **Reopen when:** Brugere med mange ansøgninger beder om et overblik eller statistik.
- **Source:** Gennemgang af nuværende funktioner; F10 ([D8](artifacts/decision-log.md#d8-hvilke-nuværende-funktioner-der-kommer-med))

### "Det gik du glip af"

- **Why deferred:** Den bygger i dag på agentens historik i skyen; behovet dækkes delvist af samlebeskeden efter stille timer og af boliger, der vises ved opsætningen.
- **Reopen when:** Brugere beder om at se, hvad løsere krav ville have givet.
- **Source:** F12 ([D8](artifacts/decision-log.md#d8-hvilke-nuværende-funktioner-der-kommer-med))

### Demotilstand med eksempelboliger

- **Why deferred:** Ingen dokumenteret anmodning; appen viser rigtige boliger fra første tjek.
- **Reopen when:** Apples gennemgang beder om en måde at se appen i brug uden opsætning.
- **Source:** Gennemgang af nuværende funktioner ([D8](artifacts/decision-log.md#d8-hvilke-nuværende-funktioner-der-kommer-med))

### Udlejere uden for Danmark og to pendlersteder

- **Why deferred:** Appen fokuserer på leje i Danmark, og ingen bruger har bedt om et andet pendlersted.
- **Reopen when:** Brugere uden for Danmark melder sig, eller brugere beder om et sted mere.
- **Source:** Spørgsmål 3 i interviewet ([D4](artifacts/decision-log.md#d4-pendlerfunktionen))

### Fordeling af belastning mellem brugere

- **Why deferred:** Der er ingen brugere endnu, og ingen udlejer har klaget.
- **Reopen when:** En katalogudlejer blokerer appen eller klager.
- **Source:** F7 ([D13](artifacts/decision-log.md#d13-høflig-hentning))

## Open Items

- **OI-1:** Tjekker telefonen ofte nok?
  - **Resolves when:** En testapp har i en til to uger på en rigtig iPhone tjekket fem udlejere i baggrunden, med appen åbnet cirka én gang om dagen. Den har målt, hvor ofte hver udlejer blev tjekket, om alle fem og AI-vurderingen nås i én runde, og hvor gamle boligerne var, da de blev meldt. Grænsen er i gennemsnit mindst hver anden time i dagtimerne ([D18](artifacts/decision-log.md#d18-grænse-for-at-bygge-appen)).
  - **Blocks implementation:** No — operatøren valgte 2026-11-30 at springe testen over og bygge hele appen ([D18](artifacts/decision-log.md#d18-grænse-for-at-bygge-appen)).
- **OI-2:** Giver telefonens rutetjeneste rejsetider med offentlig transport i Danmark, og kan telefonens AI læse danske annoncer?
  - **Resolves when:** Testet på en rigtig iPhone med adresser og annoncer fra København.
  - **Blocks implementation:** No — uden offentlig transport tilbydes cykel, gang og bil; uden dansk AI bruges vurderingen ud fra ord.
- **OI-3:** Må appen hente og vise indhold fra katalogudlejernes sider efter Apples regel om tredjepartsindhold og efter databaseretten, og må "følg en hvilken som helst side" udgives?
  - **Resolves when:** Hver katalogudlejers vilkår er læst, og en advokat har set på begge dele.
  - **Blocks implementation:** No for første udgave med kun kataloget; Yes for "følg en hvilken som helst side" ([D17](artifacts/decision-log.md#d17-første-udgave-har-kun-kataloget)).
- **OI-4:** Hvad skal privatlivspolitikken og Apples privatlivsmærkat sige, når intet sendes til udgiveren, men udlejere og rutetjenesten ser telefonens forespørgsler?
  - **Resolves when:** Afklaret med en advokat; Apple kræver under alle omstændigheder en privatlivspolitik.
  - **Blocks implementation:** No — men det blokerer udgivelse.
- **OI-5:** Skal udgiveren erklære sig som erhvervsdrivende i EU, så adresse og telefon vises på appens side?
  - **Resolves when:** Udgiveren har læst Apples kriterier; en gratis hobbyapp er efter Apples egen beskrivelse sandsynligvis ikke erhvervsdrivende.
  - **Blocks implementation:** No — men det skal afgøres før udgivelse i EU.
- **OI-6:** Overlever appens data en gendannelse af telefonen fra en sikkerhedskopi?
  - **Resolves when:** Testet på en rigtig iPhone, så teksten om, hvor data ligger, passer.
  - **Blocks implementation:** No.

## Summary

- **Outcome delivered:** Lejere får besked om nye boliger hos de udlejere, de følger, vurderet efter krav, ønsker, pris og pendlertid, uden udgifter for udgiveren.
- **Primary actors:** Lejeren, telefonens system, udlejernes hjemmesider.
- **Decisions settled by evidence:** 14 — see [artifacts/decision-log.md](artifacts/decision-log.md)
- **Decisions settled by user input:** 7 — see [artifacts/decision-log.md](artifacts/decision-log.md)
- **Sub-agents consulted:** junior-developer, user-experience-designer, on-call-engineer — see [artifacts/team-findings.md](artifacts/team-findings.md)
- **Key adjustments from review:** Første udgave har kun kataloget, appen bygges kun hvis testen holder en grænse, og beskeder, stille timer, delvise tjek, fejl i kataloget og AI-svigt er specificeret i det, brugeren ser — see [artifacts/team-findings.md](artifacts/team-findings.md)
- **Remaining open items:** 6
