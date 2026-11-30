# Decision Log: Letting Agent som iOS-app til lejeboliger

Behavioral statements live in [../feature-specification.md](../feature-specification.md). This file records the history, rationale, evidence and rejected alternatives for each decision. Decisions are classified once, after the review round: trivial decisions (settled by the operator's framing with no alternative worth discussing) are one-liners under Trivial decisions; the rest are full. D# numbers are unchanged, and trivial entries carry an explicit anchor, so spec links still resolve.

## Trivial decisions

- <a id="d9-tekstskabeloner-udskydes"></a>D9: Tekstskabeloner udskydes — appen gemmer ikke brugerens ansøgningstekst i første omgang, da ingen har bedt om det uden automatisk ansøgning (considered at gemme og kopiere tekst; rejected because der er ingen evidens for behovet). — Referenced in spec: Deferred.
- <a id="d14-den-nuværende-løsning-kører-uændret"></a>D14: Den nuværende løsning kører uændret — den kører ved siden af appen og deler ingen data med den, som operatøren bad om ("Løsningen jeg har i dag, skal køre urørt."). — Referenced in spec: Outcome, Coordinations.

## Full decisions

### D1: Hvem appen er til og hvordan den udgives

- **Question:** Hvem bruger appen, og hvordan når den dem?
- **Decision:** En gratis iPhone-app i App Store for lejere i Danmark, uden betaling, abonnement eller reklamer.
- **Rationale:** Operatøren vil have "et værktøj til nye lejere", accepterer Apples udviklergebyr og vil undgå løbende udgifter. Markedsundersøgelsen viste, at prøvefælder og abonnementer er den mest gennemgående klage, så gratis er også et argument i sig selv.
- **Evidence:** User input (samtalen 2026-11-30); `docs/research/2026-11-30-market-gap.md` (klager over abonnementer); `docs/research/2026-11-30-local-ios-app.md` (99 dollars om året, ingen serverudgift).
- **Rejected alternatives:**
  - Betalt app eller abonnement — rejected because ingen evidens for betalingsvillighed, og det udløser forbrugerregler og moms.
  - Kun til operatøren selv — rejected because operatøren vil have den ud til nye lejere.
- **Linked technical notes:** —
- **Driven by findings:** —
- **Dependent decisions:** D6, D15
- **Referenced in spec:** Outcome

### D2: Hvor boligerne kommer fra

- **Question:** Hvordan får appen boliger, og kan brugeren selv tilføje en udlejer?
- **Decision:** Et katalog over udlejere, som udgiveren vedligeholder, plus "følg en hvilken som helst side": brugeren indsætter adressen på en side med ledige boliger, og appen giver besked om nye annoncer. Pris, m² og værelser læses fra annoncen, hvor det er muligt. Første udgave har kun kataloget ([D17](#d17-første-udgave-har-kun-kataloget)). Når en side tilføjes, viser appen de genkendte annoncer og de læste oplysninger; en læst oplysning i strid med et fast krav undertrykker beskeden, ulæste oplysninger siges i beskeden, og brugeren kan vælge kun at få besked om tjekkede boliger.
- **Rationale:** Svarer ja til operatørens spørgsmål om, at brugeren selv kan tilføje en udlejer, virker på ukendte sider og giver mindst vedligehold. Kataloget giver den præcise oplevelse for kendte udlejere.
- **Evidence:** User input (spørgsmål 1, valgte B). Kataloget findes i dag med fem danske udlejere beskrevet med håndskrevne regler (`config/catalog/dk/`); validering af rapporten om en app på telefonen viste, at brugere ikke selv kan skrive disse regler.
- **Rejected alternatives:**
  - Kun katalog — rejected because brugeren kan ikke tilføje egne udlejere.
  - Brugeren peger selv reglerne ud på siden — rejected because sværest at bygge og bruge.
- **Linked technical notes:** —
- **Driven by findings:** F1, F2
- **Dependent decisions:** D3, D7, D17
- **Referenced in spec:** Outcome (funktionstabel), Alternate Flows

### D3: Hvad telefonens AI gør

- **Question:** Hvilken rolle får telefonens indbyggede AI?
- **Decision:** Den vurderer bløde ønsker med score, kort begrundelse og ✓ / ✗ / "ikke nævnt" per ønske, og den læser pris, m², værelser og aconto fra annoncer på sider, brugeren selv har tilføjet (næste udgave, [D17](#d17-første-udgave-har-kun-kataloget)). Beskeden venter aldrig på AI'en: kan den ikke nå det, bruges den faste score, og AI-scoren opdaterer boligen senere uden ny besked. Eksisterende scorer ændres ikke, når telefonen opdateres. Kun boligens tekst og brugerens ønsker gives til AI'en, og dens vurdering bliver på telefonen.
- **Rationale:** Vurderingen af bløde ønsker skiller løsningen fra konkurrenterne og kan bevares gratis på telefonen.
- **Evidence:** User input (spørgsmål 2, valgte B). Dagens vurdering med ✓/✗ per ønske findes i dashboardet; `docs/research/2026-11-30-local-ios-app.md` (AI'en er gratis og offline, kræver iPhone 15 Pro eller nyere, læser cirka 4.000 tokens ad gangen og kan ændre sig med iOS-opdateringer); `docs/research/2026-11-30-market-gap.md` (ingen af fire konkurrenter vurderer efter ønsker).
- **Rejected alternatives:**
  - Kun læse annoncer — rejected because den fjerner det, der skiller produktet ud.
  - Ingen AI — rejected because sider, brugeren tilføjer, ville kun give "ny annonce".
- **Linked technical notes:** —
- **Driven by findings:** F8, F16
- **Dependent decisions:** D12
- **Referenced in spec:** Outcome (funktionstabel), Primary Flow, Edge Cases, Coordinations

### D4: Pendlerfunktionen

- **Question:** Hvordan skal pendlertid virke?
- **Decision:** Ét fast sted og én transportform. Hver bolig viser rejsetiden, og brugeren kan sætte en grænse; boliger over grænsen giver ingen besked.
- **Rationale:** Ét sted dækker de fleste, og grænsen gør pendlertid til et rigtigt filter. To steder har ingen evidens endnu.
- **Evidence:** User input (spørgsmål 3, valgte A). Konkurrenten Stekkies har filter for rejsetid (`docs/research/2026-11-30-market-gap.md`).
- **Rejected alternatives:**
  - To steder — rejected because ingen har bedt om det (udskudt).
  - Kun visning — rejected because pendlertid så ikke kan styre beskeder.
- **Linked technical notes:** —
- **Driven by findings:** —
- **Dependent decisions:** —
- **Referenced in spec:** Primary Flow, Deferred

### D5: Hvor ofte appen tjekker

- **Question:** Hvornår tjekker appen udlejerne?
- **Decision:** Når telefonens system giver appen tid i baggrunden, og altid når appen åbnes. Appen lover aldrig et fast interval. Statuslinjen viser tidspunktet for den udlejer, der er tjekket længst tid siden; udlejere, et afbrudt tjek ikke nåede, står som "ikke tjekket" og kommer først næste gang. Over en fast grænse bliver statuslinjen en advarsel, der nævner årsagen, hvor telefonen viser den. Beskeder siger, hvornår boligen blev fundet, og om den kan have ligget der længe.
- **Rationale:** En app uden server kan ikke bestemme, hvornår den kører i baggrunden; ærlighed om det er bedre end et brudt løfte.
- **Evidence:** `docs/research/2026-11-30-local-ios-app.md` (Apple: "så godt som ingen kontrol"; udviklere beretter om timers forsinkelse; strømsparetilstand slår baggrundsopdatering fra).
- **Rejected alternatives:**
  - Server med push for minuthurtige beskeder — rejected because rammen udelukker cloud med løbende udgifter.
- **Linked technical notes:** —
- **Driven by findings:** F3, F11
- **Dependent decisions:** D18, D20
- **Referenced in spec:** Outcome (funktionstabel), Primary Flow, Edge Cases, User Interactions, Coordinations

### D6: Alt kører på telefonen

- **Question:** Hvor ligger brugerens data, og er der konti?
- **Decision:** Alle krav, ønsker, boliger og ansøgninger gemmes kun på telefonen. Der er ingen konti og ingen synkronisering. Sletter brugeren appen, forsvinder data.
- **Rationale:** Fjerner udgifter, konti, sletningskrav og det meste af compliance.
- **Evidence:** User input ("skal den kunne køre helt lokalt på ens device"); `docs/research/2026-11-30-ios-app-compliance.md` (konti udløser krav om sletning og dataansvar).
- **Rejected alternatives:**
  - Synkronisering via brugerens egen iCloud — rejected because ingen har bedt om flere enheder.
- **Linked technical notes:** —
- **Driven by findings:** —
- **Dependent decisions:** —
- **Referenced in spec:** Outcome, Outcome (funktionstabel)

### D7: Appens eget katalog kan rettes uden ny app-version

- **Question:** Hvordan holdes kataloget over udlejere opdateret?
- **Decision:** Appen henter den nyeste udgave af sit eget katalog fra en offentlig fil, som udgiveren vedligeholder. Kan filen ikke hentes eller forstås, bruges den senest fungerende eller den medfølgende. En rettet fil virker senest ved næste tjek. En fulgt udlejer, der fjernes fra kataloget, står som "ikke længere understøttet", og brugerens markeringer bevares.
- **Rationale:** Udlejere ændrer deres sider, og en ny app-version tager dage at få godkendt. En offentlig fil koster intet.
- **Evidence:** Kataloget ligger i dag som filer i det offentlige repository (`config/catalog/dk/`); Heimstadens side er tidligere ændret og har krævet ny hentning (`config/catalog/dk/heimstaden.yaml`).
- **Rejected alternatives:**
  - Kun kataloget, der følger med appen — rejected because hver rettelse kræver en ny app-version og en ny gennemgang hos Apple.
- **Linked technical notes:** —
- **Driven by findings:** F4, F5
- **Dependent decisions:** D16, D21
- **Referenced in spec:** Outcome (funktionstabel), Edge Cases, Coordinations

### D8: Hvilke nuværende funktioner der kommer med

- **Question:** Hvilke af de nuværende funktioner skal med i appen?
- **Decision:** Som tabellen i specifikationen: finde- og vurderingsfunktioner med eller tilpasset; alt om ansøgning, drift og konti ikke med; tekstskabeloner, grafer, svarprocent, "Det gik du glip af" og demotilstand udskudt.
- **Rationale:** Rammen udelukker automatisk ansøgning, sky og LLM-tjeneste; resten vurderes efter, om der er evidens for, at det skal bruges nu.
- **Evidence:** Operatørens rammer i `artifacts/scope-boundary.md`; funktionslisten fra kodegennemgangen (README, `worker/public/app.js`, `worker/src/`, `agent/`).
- **Rejected alternatives:**
  - Tage alle visningsfunktioner med — rejected because grafer og demotilstand har ingen evidens for behov.
- **Linked technical notes:** —
- **Driven by findings:** F10, F12, F13, F15
- **Dependent decisions:** D9
- **Referenced in spec:** Outcome (funktionstabel), Deferred

### D10: Prischeck på telefonen

- **Question:** Hvordan virker prischecket uden en fælles database?
- **Decision:** Husleje per m² sammenlignes med medianen af de boliger, telefonen selv har set i samme postnummer. Grundlaget vises i ord (antal boliger og postnummer). Under fem boliger vises "for få boliger til et prischeck", og prischecket loves ikke for hver bolig.
- **Rationale:** Bevarer funktionen uden server; ærlig om svage data.
- **Evidence:** Dagens prischeck kræver mindst fem boliger i området (`worker/src/price.ts`).
- **Rejected alternatives:**
  - En fælles prisdatabase — rejected because kræver server.
- **Linked technical notes:** —
- **Driven by findings:** F9
- **Dependent decisions:** —
- **Referenced in spec:** Outcome, Outcome (funktionstabel), User Interactions

### D11: Opsætningsflowet

- **Question:** Hvordan ser opsætningen ud?
- **Decision:** Fire trin: område og budget, størrelse og ønsker, pendling, udlejere. Hvert trin har tilbage, ønsker og pendling kan springes over, og alt kan ændres senere. Derefter tilladelse til beskeder: appen forklarer først med egne ord, hvorfor og hvornår den tjekker, og telefonens forespørgsel vises kun, når brugeren trykker "Tillad".
- **Rationale:** Dagens guide har fem trin, hvoraf "om mig" og "tekst" kun bruges til ansøgning. Pendling er nyt.
- **Evidence:** Operatøren: "Det kunne være et flow i starten, hvor man lave de indstillinger"; dagens guide i dashboardet (`worker/public/app.js`).
- **Rejected alternatives:**
  - Dagens fem trin — rejected because to trin hører til ansøgning.
- **Linked technical notes:** —
- **Driven by findings:** F14
- **Dependent decisions:** —
- **Referenced in spec:** Outcome (funktionstabel), Primary Flow

### D12: Vurdering uden AI

- **Question:** Hvad sker der, når telefonens AI ikke kan bruges (ældre iPhone, slået fra eller ved at blive hentet)?
- **Decision:** Scoren bygges af de faste kriterier og af, om ønskernes ord står i annonceteksten. Et ønske, hvis ord ikke står der, vises som "ikke nævnt", ikke ✗, og arket siger, at vurderingen er lavet ud fra ord.
- **Rationale:** Alle brugere får en vurdering, og den er forklarlig.
- **Evidence:** Dagens demovurdering søger efter ord som "altan" og "herskabelig" (`agent/scoring.py`); AI kræver iPhone 15 Pro eller nyere (`docs/research/2026-11-30-local-ios-app.md`).
- **Rejected alternatives:**
  - Ingen score på ældre telefoner — rejected because en stor del af brugerne ville miste vurderingen.
- **Linked technical notes:** —
- **Driven by findings:** F8
- **Dependent decisions:** —
- **Referenced in spec:** Primary Flow, Alternate Flows

### D13: Høflig hentning

- **Question:** Hvordan opfører appen sig over for udlejernes sider?
- **Decision:** Én hentning af listen per udlejer per tjek plus én per ny bolig, et fast minimum mellem to tjek af samme udlejer fra samme telefon, en tidsgrænse per udlejer, en tydelig identifikation, ingen nye hentninger, når en side beder appen vente, og en egen tilstand, når en side afviser appen.
- **Rationale:** Samme principper som dagens løsning og en forudsætning for at blive tålt af udlejerne.
- **Evidence:** Dagens tilbagetrækning ved anmodning om at vente (`worker/src/backoff.ts`) og høflige identifikation (`worker/src/useragent.ts`).
- **Rejected alternatives:**
  - Hente så ofte som muligt — rejected because det belaster udlejerne og risikerer blokering.
- **Linked technical notes:** —
- **Driven by findings:** F7
- **Dependent decisions:** —
- **Referenced in spec:** Primary Flow, Edge Cases, Coordinations, Deferred

### D15: Ingen donationslink i appen

- **Question:** Skal "Buy me a coffee" med i appen?
- **Decision:** Nej. Donationer nævnes kun uden for appen, fx på projektets side.
- **Rationale:** Apple beder udviklere erstatte links til drikkepenge med køb i appen; et link risikerer afvisning.
- **Evidence:** `docs/research/2026-11-30-ios-app-compliance.md` (regel 3.1.1 og udviklerforum, anekdotisk).
- **Rejected alternatives:**
  - Drikkepenge via køb i appen — rejected because ingen evidens for behovet, og det kræver betalingsopsætning.
- **Linked technical notes:** —
- **Driven by findings:** —
- **Dependent decisions:** —
- **Referenced in spec:** Outcome (funktionstabel)

### D16: Appen har sin egen kopi af kataloget

- **Question:** Skal appens katalog være de samme filer, som den nuværende løsning kører på?
- **Decision:** Nej. Appen har sin egen katalogfil, så rettelser til appen aldrig ændrer den kørende løsning.
- **Rationale:** Operatøren vil have den nuværende løsning til at køre urørt; prisen er ét sted mere at rette, når en udlejer ændrer sin side.
- **Evidence:** User input (spørgsmål 1 efter review, valgte A); katalogfilerne indeholder indstillinger, der kun passer til løsningen i skyen (`config/catalog/dk/heimstaden.yaml`: postnummerbegrænsning og hentning via GitHub).
- **Rejected alternatives:**
  - Samme filer — rejected because en rettelse til appen ville ændre den kørende løsning, og appen ville arve operatørens egne indstillinger.
- **Linked technical notes:** —
- **Driven by findings:** F4
- **Dependent decisions:** —
- **Referenced in spec:** Outcome (funktionstabel)

### D17: Første udgave har kun kataloget

- **Question:** Skal "følg en hvilken som helst side" med i første udgave?
- **Decision:** Nej. Første udgave følger kun katalogudlejere. "Følg en hvilken som helst side" frigives i næste udgave, når en test på 3–5 rigtige udlejersider viser, at nye annoncer kan genkendes, og en advokat har vurderet Apples regel om tredjepartsindhold og databaseretten.
- **Rationale:** Får appen ud med det, der er afprøvet, og undgår at bygge en funktion, der måske ikke må udgives. Funktionen er fortsat beskrevet i planen.
- **Evidence:** User input (spørgsmål 2 efter review, valgte A); F1 og F2.
- **Rejected alternatives:**
  - Begge i første udgave — rejected because udgivelsen så må vente på både test og advokat.
- **Linked technical notes:** —
- **Driven by findings:** F1, F2
- **Dependent decisions:** —
- **Referenced in spec:** Outcome, Alternate Flows, Open Items

### D18: Grænse for at bygge appen

- **Ændret 2026-11-30:** Operatøren har valgt at springe testen over og bygge hele appen: "Jeg vil gerne have, at testen springes over, og at alt bygges færdigt, altså katalog, filtre, score, skærme, AI, pendling, ansøgningstavle og udgivelse." Grænsen er ikke længere en betingelse for at bygge; hyppigheden ses i stedet i appens statuslinje efter installation.
- **Question:** Hvornår er appen hurtig nok til at blive bygget?
- **Decision:** Testappen skal i gennemsnit tjekke hver fulgt udlejer mindst hver anden time i dagtimerne, med appen åbnet cirka én gang om dagen. Holder den ikke, bygges appen ikke, og den nuværende løsning beholdes til operatørens eget brug.
- **Rationale:** En bolig, der først meldes efter et halvt døgn, er ofte væk; samtidig trækker mange udlejere lod, så minutter er ikke nødvendige.
- **Evidence:** User input (spørgsmål 3 efter review, valgte A); Københavns Kommune tilbyder fremvisning til de første 10 henvendelser, og operatøren oplever lodtrækning (`docs/research/2026-11-30-local-ios-app.md`).
- **Rejected alternatives:**
  - Byg uanset resultatet — rejected because appen kan miste det meste af sin værdi.
  - Mindst hver halve time — rejected because grænsen næppe kan holdes uden en server.
- **Linked technical notes:** —
- **Driven by findings:** F11
- **Dependent decisions:** —
- **Referenced in spec:** Outcome, Open Items

### D19: Hvornår en bolig giver besked

- **Question:** Hvornår giver en bolig besked, og hvornår ikke?
- **Decision:** Én bolig giver højst én besked, så længe appen kender den, også når et tjek afbrydes. Boliger, der findes ved opsætningen eller når en udlejer følges, vises i listen uden besked. En bolig, der forsvinder og kommer tilbage inden for 30 dage, er den samme bolig og beholder sine markeringer. Ændrede indstillinger giver aldrig beskeder om allerede sete boliger. Boliger fundet i stille timer samles i én besked, når de stille timer slutter, eller ved første tjek derefter.
- **Rationale:** Undgår dobbelte og tabte beskeder og viser nye brugere de boliger, der allerede kan søges.
- **Evidence:** Den nuværende løsning holder "set" og "meldt" adskilt (`worker/src/state.ts`, `worker/src/index.ts`), behandler en bolig, der er væk under 30 dage, som den samme, og har tidligere tabt beskeder (commit 3af3f1d); dashboardet viser åbne boliger.
- **Rejected alternatives:**
  - Tabe beskeder i stille timer — rejected because brugeren går glip af boliger.
  - Melde eksisterende boliger ved opsætningen — rejected because det giver en strøm af beskeder om gamle boliger.
- **Linked technical notes:** —
- **Driven by findings:** F2, F3, F6
- **Dependent decisions:** —
- **Referenced in spec:** Outcome (funktionstabel), Primary Flow, Alternate Flows, Edge Cases

### D20: Ingen løfter om hastighed

- **Question:** Må appen og dens markedsføring love hurtige beskeder eller automatisk ansøgning?
- **Decision:** Nej. Appen genbruger udseendet fra dashboardet og promo-billederne, men ingen tekst i appen eller i App Store lover hastighed eller automatisk ansøgning.
- **Rationale:** Appen kan ikke love et interval (D5) og søger ikke for brugeren.
- **Evidence:** Promo-banneret lover "Apply for rentals within minutes. Automatically." (`docs/screenshots/banner.jpg`); D5.
- **Rejected alternatives:** —
- **Linked technical notes:** —
- **Driven by findings:** F13
- **Dependent decisions:** —
- **Referenced in spec:** Outcome (funktionstabel)

### D21: Fejl hos udlejere

- **Question:** Hvordan får brugeren besked, når en udlejer fejler?
- **Decision:** For katalogudlejere kun som markering i listen ("virker ikke lige nu – vi retter det via kataloget; du skal ikke gøre noget"), uden beskeder, også når flere fejler på én gang. For sider, brugeren selv har tilføjet (næste udgave), en besked med forslag om at tjekke adressen eller fjerne siden. Udgiveren opdager ændrede katalogudlejere via den nuværende løsnings egne fejlbeskeder; det tegn dækker ikke udlejere, der kun afviser telefoner, eller fejl, der kun findes i appens katalog.
- **Rationale:** Brugeren kan ikke rette en katalogudlejer, og en fejl i kataloget rammer alle brugere samtidig.
- **Evidence:** I dag går fejlbeskeden til operatøren, der kan rette kilden (`worker/src/index.ts`).
- **Rejected alternatives:**
  - Én besked per fejlende udlejer — rejected because en fejl i kataloget ville give op til fem beskeder til hver bruger.
- **Linked technical notes:** —
- **Driven by findings:** F5
- **Dependent decisions:** —
- **Referenced in spec:** Outcome (funktionstabel), Alternate Flows, Edge Cases, Coordinations
