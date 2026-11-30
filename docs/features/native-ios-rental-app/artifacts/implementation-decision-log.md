# Implementation Decision Log: Letting Agent som iOS-app til lejeboliger

Every committed implementation decision, with rationale, evidence and rejected alternatives. The plan lives in [../feature-implementation-plan.md](../feature-implementation-plan.md); rounds live in [implementation-iteration-history.md](implementation-iteration-history.md).

Classification: full decisions have rejected alternatives, evidence beyond the user's framing or the specification, dependent decisions, or dissent. Trivial decisions were settled directly by the user or the specification. The D-N counter is shared; every trivial decision keeps its own heading so the plan's inline links resolve.

## Trivial decisions

### D-16: Testen kører via TestFlight

- D-16: Testen kører via TestFlight — udgiveren melder sig ind i Apples udviklerprogram og kører testen via TestFlight; skifter udgiveren til gratis installation fra Xcode, bygges appen ens, og geninstallationer noteres i testens log (user input: "Start med A, men måske ændre jeg det til B. Men den skal jo bygges på samme måde."). — **Referenced in plan:** Work Units and Sequencing, Risks and Assumptions (Assumptions A4).

### D-19: Klar til udgivelse

- D-19: Klar til udgivelse — før indsendelse er hver katalogudlejers vilkår læst (Apples regel 5.2.2), privatlivspolitik på en offentlig adresse og privatlivsmærkat lavet, erhvervsstatus afgjort, App Store-tekst og skærmbilleder uden udlejernavne og uden løfter om hastighed eller automatisk ansøgning, noter til Apples gennemgang skrevet og en TestFlight-runde kørt (spec OI-3–OI-5, D20; operatørens regel om ingen udlejernavne i markedsføring; JD-005, JD-011). — **Referenced in plan:** Work Units and Sequencing.

### D-20: Lagring

- D-20: Lagring — brugerens data ligger kun i telefonens egen database i appens programdata, uden synkronisering (spec D6; spec OI-6 tester gendannelse). — **Referenced in plan:** Implementation Approach.

### D-21: Pendlertid

- D-21: Pendlertid — telefonens rutetjeneste med det valgte transportmiddel, resultat gemt med `commuteKey`, postnummer som tilbagefald markeret omtrentlig, offentlig transport kun hvis testen viser, at den findes i Danmark (spec D4, OI-2). — **Referenced in plan:** Implementation Approach (Score, AI og pendling).

## Full decisions

### D-1: Testappen først som starten på motoren

- **Question:** Er testappen en engangsprototype, eller begyndelsen på den rigtige app?
- **Decision:** Første arbejde er motoren (katalog medfølgende, læsning, sammenligning, høflig hentning, baggrundstjek, boligpost, log). Den bruges til testen og genbruges i appen; kun logskærmen er til engangsbrug.
- **Rationale:** Specifikationen kræver testen, før appen bygges, og testen skal måle det rigtige arbejde (fem udlejere og AI i én runde).
- **Evidence:** Spec OI-1, D18; JD-003 (testen er det meste af motoren); A3 og OCE enige om rækkefølgen (R1 claim ledger).
- **Rejected alternatives:**
  - En stub-testapp, der kun måler baggrundstid — rejected because den måler ikke læsning, de fem udlejere og AI i samme runde, som spec OI-1 kræver.
- **Specialist owner:** software-architect
- **Revisit criterion:** Testen i enhed 2 består ikke (planen stopper), eller testen viser, at motorens struktur ikke kan genbruges i appen.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** D-15, D-16
- **Referenced in plan:** Work Units and Sequencing

### D-2: Koden ligger i en ny ios-mappe

- **Question:** Hvor i repositoriet ligger appen, så den nuværende løsning kører urørt?
- **Decision:** Ny topmappe `ios/` og ny workflow `.github/workflows/ios.yml`; ingen eksisterende fil ændres; signeringsdata i en ignoreret fil (`ios/.gitignore`).
- **Rationale:** Fixtures kan læses, hvor de ligger, og kataloget får en gratis offentlig adresse; en fil under `config/catalog/` ville komme med i Workerens build.
- **Evidence:** `worker/scripts/gen-sources.mjs` læser `config/catalog/` ind i Workerens genererede modul (verificeret ved synthesis); `.github/workflows/test.yml` deployer intet; scope-boundary "Løsningen jeg har i dag, skal køre urørt"; projektreglen om ingen personlige data i repositoriet (citeret i discovery notes).
- **Rejected alternatives:**
  - Separat repository — rejected because fixtures skulle kopieres og kataloget hostes separat.
  - Swift i roden — rejected because det slører grænsen til den nuværende løsning.
  - Katalogfil under `config/catalog/` — rejected because `gen-sources.mjs` ville tage den med i Workerens build.
- **Specialist owner:** software-architect
- **Revisit criterion:** Workerens build eller den nuværende `test.yml` begynder at læse noget under `ios/`, eller den nye workflow viser sig at koste penge (Assumption A6).
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** D-3, D-18
- **Referenced in plan:** Implementation Approach (Hvor koden ligger), Definition of Done

### D-3: Katalogets kontrakt

- **Question:** Hvilket format har appens offentlige katalog, og hvornår accepteres en ny udgave?
- **Decision:** Én håndvedligeholdt JSON-fil med grammatikken og Capital Bolig-eksemplet i planens afsnit "Katalogets kontrakt": `schema` 1 og `v1` i stien, `revision` der stiger, alt-eller-intet validering (gyldig JSON, kendt `schema`, højere `revision`, hver kilde med `id`, kendt `type`, `url`, kompilerbare mønstre og selektorer) og tilbagefald til senest fungerende eller medfølgende; ukendte felter ignoreres; ingen generator fra YAML.
- **Rationale:** Samme regler som skyen bruger og har testet, uden skyens egne felter; en generator ville føre skyens rettelser ind i appen.
- **Evidence:** Spec D7, D16; de fem YAML-filer bruger hver gren af grammatikken (html 4, json 1, text_regex 3, embedded_json 2 — verificeret ved synthesis mod `config/catalog/dk/*.yaml`); A2 (software-architect), JD-001.
- **Rejected alternatives:**
  - YAML i appen — rejected because Foundation ikke læser YAML, og det ville kræve en afhængighed mere.
  - Version uden sti — rejected because gamle apps ville sidde fast ved et brud.
  - Generere JSON fra skyens YAML — rejected because spec D16 kræver en kopi kun til appen, så skyens rettelser ikke siver ind.
- **Specialist owner:** software-architect
- **Revisit criterion:** En katalogudlejer kræver en regel, grammatikken ikke kan udtrykke, eller sikkerhedsgennemgangen før enhed 3 (R5) kræver ændringer i, hvad der accepteres.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** D-5, D-11
- **Referenced in plan:** Implementation Approach (Katalogets kontrakt), Definition of Done, Specialist Handoffs for Implementation

### D-4: Et rent bibliotek og en tynd app

- **Question:** Hvordan deles koden, så logikken kan testes uden en iPhone?
- **Decision:** `LettingCore` med Foundation og SwiftSoup; appens tjenester er konkrete typer; afhængigheder gives som funktioner, ikke protokoller.
- **Rationale:** Logikken kan testes på Mac'en mod fixtures, og testappen måler det rigtige arbejde.
- **Evidence:** Projektets regel om tests mod gemte fixtures (citeret i discovery notes); A3 fra software-architect.
- **Rejected alternatives:**
  - Al kode i app-target — rejected because tests ville kræve simulatoren.
  - Protokoller for score, udtræk og lager — rejected because der kun er én implementering af hver (se Deferred (YAGNI)).
- **Specialist owner:** software-architect
- **Revisit criterion:** En anden implementering af score, udtræk eller lager bliver nødvendig, eller byggetiden måles som et problem.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** D-5, D-18
- **Referenced in plan:** Implementation Approach

### D-5: Læsning af sider

- **Question:** Hvordan læser appen HTML og JSON med samme resultat som skyen?
- **Decision:** SwiftSoup til selektorer, en porteret tekstregel (mellemrum ved hver elementgrænse, spring script/style/nav osv. over), regulære udtryk kompileret ved validering (liste uden forskel på store og små bogstaver, boligside med), porteret indlejret-JSON og remix-deferred, ét dansk talformat.
- **Rationale:** Samme semantik som skyen, så eksisterende forventede værdier gælder.
- **Evidence:** `worker/src/adapters.ts`, `worker/src/detail.ts`; Heimstadens liste er 1.371.694 bytes (målt af software-architect); A4, JD-009.
- **Rejected alternatives:**
  - Kun regulære udtryk — rejected because `container`/`remove` kræver en DOM.
  - Webvisning — rejected because den ikke virker i baggrunden.
- **Specialist owner:** software-architect
- **Revisit criterion:** Testen viser, at SwiftSoup ikke læser Heimstadens side inden for udlejerens 12 s (Assumption A3).
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** D-18
- **Referenced in plan:** Implementation Approach

### D-6: Boligpost og beskeder, der ikke gentages eller tabes

- **Question:** I hvilken rækkefølge gemmes og sendes, så en afbrydelse hverken giver to beskeder eller ingen?
- **Decision:** Én post per bolig med feltlayoutet i planen; beskedtilstanden sættes én gang, og kun `pending` og `held` kan blive til `posted`; gem → send med identifikator `listing:<key>` → markér sendt; afstemning af `pending` mod telefonens leverede og ventende beskeder ved opstart og før hvert tjek.
- **Rationale:** Skyens rækkefølge (send, så markér) gav dobbelte beskeder ved afbrydelse, og den omvendte tabte beskeder.
- **Evidence:** `worker/src/index.ts`; commit 3af3f1d ("Retry 'Ny bolig' pushes that ntfy refused instead of losing them"); spec D19; OCE-001.
- **Rejected alternatives:**
  - Gem som sendt med `notifiedAt` før afsendelse (A3) — rejected because en afbrydelse mellem gem og send taber beskeden.
  - Send og markér bagefter (skyens rækkefølge) — rejected because en afbrydelse giver en dobbelt besked.
- **Specialist owner:** on-call-engineer
- **Revisit criterion:** Testens log viser en dobbelt eller tabt besked.
- **Dissent (if any):** software-architect foreslog A3 (gem med `notifiedAt`, så send); afgjort på evidensen i commit 3af3f1d under disagree-and-commit. Feltet `notifiedAt` fra A3's forslag er ikke med i layoutet (se Deferred (YAGNI)).
- **Driven by rounds:** R1
- **Dependent decisions:** D-10, D-12, D-13
- **Referenced in plan:** Implementation Approach (Boligposten, der gør beskeder sikre), Definition of Done, On-Call Resilience Posture

### D-7: Tidsbudget for et tjek

- **Question:** Hvor lang tid må et tjek, en udlejer og en forespørgsel tage?
- **Decision:** 25 s per tjek (5 s reserveret), 12 s per udlejer, liste 10 s, boligside 5 s, katalog 4 s, alle som samlet tid; udlejere samtidig, én forespørgsel per vært.
- **Rationale:** Fem udlejere efter hinanden ville sprænge et vindue på cirka 30 s; en forespørgsels tidsgrænse stopper ikke en langsom overførsel.
- **Evidence:** OCE-002, JD-008; Heimstaden 1,37 MB (målt). Vinduets længde på cirka 30 s er en antagelse (Assumption A1, Runtime-only), ikke en målt værdi.
- **Rejected alternatives:**
  - Udlejere efter hinanden — rejected because én langsom side bruger hele vinduet.
  - Kun tidsgrænse per forespørgsel — rejected because den ikke stopper en langsom overførsel.
- **Specialist owner:** on-call-engineer
- **Revisit criterion:** Testens log viser, at baggrundsvinduet er kortere end 30 s, eller at udlejere jævnligt rammer 12 s.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** D-13, D-14
- **Referenced in plan:** Implementation Approach (Tjekket og dets tidsgrænser), On-Call Resilience Posture

### D-8: Minimum mellem tjek og rækkefølge

- **Question:** Hvor ofte må samme telefon tjekke samme udlejer, og i hvilken rækkefølge?
- **Decision:** 15 min fra forsøgets start, også ved træk-ned; udlejeren gennemført længst tid siden først; ét tjek ad gangen.
- **Rationale:** Svarer til skyens standardpause og Apples eksempel på tidligste start, og er en ottendedel af testens grænse på 120 min.
- **Evidence:** `worker/src/backoff.ts` (15 min standardpause ved 429); research A4 (Apples eksempel med 15 min tidligste start); spec D13; OCE-004, JD-008, A3.
- **Rejected alternatives:**
  - Regnet fra sidste succes — rejected because en fejlende udlejer så hentes ved hver åbning.
- **Specialist owner:** on-call-engineer
- **Revisit criterion:** En katalogudlejer klager eller blokerer, eller testen viser, at 15 min forhindrer at nå grænsen i D-15.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** D-14
- **Referenced in plan:** Implementation Approach (Tjekket og dets tidsgrænser), On-Call Resilience Posture

### D-9: Boligsider hentes efter forhåndsfilter

- **Question:** Hvilke boligsider hentes, og hvad sker der, når en fejler?
- **Decision:** Kun boliger, der passer på listens oplysninger, får hentet boligsiden; højst 5 per udlejer per tjek; mislykket side prøves igen, og efter to forsøg vurderes boligen uden at manglende oplysninger afviser den.
- **Rationale:** Heimstadens liste dækker hele Danmark; en timeout må ikke blive en endelig afvisning.
- **Evidence:** `agent/filters.py` (`final`-parameteren); OCE-003, A3; JD-013 (alle fem udlejere har en detaljedel, målt).
- **Rejected alternatives:**
  - Hente alle boligsider — rejected because det bryder høfligheden i spec D13.
  - Afvise en bolig, når boligsiden fejler — rejected because en timeout så bliver en endelig afvisning.
- **Specialist owner:** on-call-engineer
- **Revisit criterion:** Testens log viser, at grænsen på 5 skjuler relevante boliger.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** —
- **Referenced in plan:** Implementation Approach (Tjekket og dets tidsgrænser)

### D-10: Mange nye på én gang

- **Question:** Hvornår regnes mange nye boliger som en ændret side i stedet for rigtige nye boliger?
- **Decision:** Flere end 5 nye og mindst 50 % af listen → set uden besked og uden boligsider; første tjek → `seeded`.
- **Rationale:** Skyens grænse på 5 var lavet til tjek hvert minut; telefonen tjekker sjældnere.
- **Evidence:** `worker/src/index.ts` (`MAX_TRIGGERS_PER_RUN` 5, verificeret); OCE-005; spec Edge Cases.
- **Rejected alternatives:**
  - Grænse på 5 alene — rejected because rigtige boliger efter en lang pause ville blive skjult.
- **Specialist owner:** on-call-engineer
- **Revisit criterion:** Testens log viser, at grænsen greb ind ved rigtige nye boliger eller lod en ændret side igennem.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** —
- **Referenced in plan:** Implementation Approach (Tjekket og dets tidsgrænser)

### D-11: Vent, afvisning og tomme sider

- **Question:** Hvordan skelner appen mellem "vent", "afviser" og "virker ikke"?
- **Decision:** 429, eller 503 med `Retry-After`, → pause (60 s–6 t, 15 min standard) på alle forespørgsler; 401/403 på listen → "afviser" indtil højere katalogrevision eller et tryk; 200 med nul boliger → "virker ikke lige nu" uden at markere kendte boliger som væk.
- **Rationale:** Specifikationen nævner "afviser" uden kriterium; skyens regler er afprøvede.
- **Evidence:** `worker/src/backoff.ts` (60 s minimum, 6 t maksimum, 15 min standard; verificeret); commit 11a6d9a (Heimstadens firewall); commit 2f560e2 (boliger, der forsvinder og kommer igen); OCE-006, OCE-007.
- **Rejected alternatives:**
  - Behandle afvisning som fejl — rejected because brugeren så ikke kan se forskel, som spec Edge Cases kræver.
- **Specialist owner:** on-call-engineer
- **Revisit criterion:** En udlejer afviser telefoner med en anden statuskode end 401/403.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** —
- **Referenced in plan:** Implementation Approach (Tjekket og dets tidsgrænser), On-Call Resilience Posture

### D-12: Samlebesked efter stille timer

- **Question:** Hvordan når samlebeskeden frem, når appen ikke får baggrundstid på et bestemt tidspunkt?
- **Decision:** Én planlagt lokal besked `quiet-summary:<slutdato>` ved slutningen af de stille timer med indholdet i planen; fjernes ved pause og "Jeg har fundet en bolig".
- **Rationale:** Appen kan ikke regne med baggrundstid på et bestemt tidspunkt.
- **Evidence:** Spec D19; research A2 (intet bestemt tidspunkt kan planlægges); OCE-008; skyen sænker kun prioriteten.
- **Rejected alternatives:**
  - Sende ved første tjek efter stille timer — rejected because det kan være timer senere.
- **Specialist owner:** on-call-engineer
- **Revisit criterion:** Testen eller brugere viser, at den planlagte besked ikke vises, eller at grænsen på 64 ventende beskeder rammes.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** —
- **Referenced in plan:** Implementation Approach (Stille timer)

### D-13: AI er aldrig på vejen til beskeden

- **Question:** Hvornår kører telefonens AI i forhold til beskeden?
- **Decision:** Beskeden bruger scoren ud fra ord; AI kører bagefter med mindst 8 s tilbage eller ved næste åbning; gemmes én gang med `wishesHash` og beregnes kun igen, når ønskerne ændres.
- **Rationale:** Spec D3 forbyder, at beskeden venter på AI'en, og AI'en er begrænset i baggrunden.
- **Evidence:** Spec D3; research A13 (AI begrænset); OCE-009, A3.
- **Rejected alternatives:**
  - AI før beskeden med en tidsgrænse — rejected because beskeden så venter på AI'en i strid med spec D3 og bruger af det korte vindue.
- **Specialist owner:** on-call-engineer
- **Revisit criterion:** Testens log viser, at 8 s er for lidt eller for meget til en AI-vurdering.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** —
- **Referenced in plan:** Implementation Approach (Score, AI og pendling)

### D-14: Baggrundstid planlægges altid først

- **Question:** Hvornår beder appen om næste baggrundstjek?
- **Decision:** Næste baggrundsforespørgsel indsendes som det første (tidligst om 15 min); ved udløb afbrydes og afsluttes; på pause ingen ny forespørgsel.
- **Rationale:** Ellers stopper baggrundstjek, til appen åbnes igen.
- **Evidence:** Research A2, A4; OCE-010.
- **Rejected alternatives:**
  - Planlægge til sidst — rejected because et udløb springer det over.
- **Specialist owner:** on-call-engineer
- **Revisit criterion:** Testens log viser huller i baggrundstjek, der ikke forklares af strømspare eller baggrundsstatus.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** —
- **Referenced in plan:** Implementation Approach (Tjekket og dets tidsgrænser)

### D-15: Testprotokol og beslutningsregel

- **Ændret 2026-11-30:** Operatøren har valgt at springe testen over og bygge hele appen: "Jeg vil gerne have, at testen springes over, og at alt bygges færdigt, altså katalog, filtre, score, skærme, AI, pendling, ansøgningstavle og udgivelse." Grænsen er ikke længere en betingelse for at bygge; hyppigheden ses i stedet i appens statuslinje efter installation.
- **Question:** Hvordan afgør testen præcist, om appen skal bygges?
- **Decision:** I 10–14 dage, mellem kl. 7 og 22, skal det gennemsnitlige mellemrum mellem gennemførte tjek af hver af de fem udlejere være højst 120 min; alle tjek tæller; loggen viser også tallet for baggrundstjek alene. Loggen skriver per tjek (udløser, start, slut, udløbet eller gennemført, strømspare, baggrundsstatus, netværk), per udlejer (udfald, bytes, ms, nye, om grænsen for mange nye greb ind), per AI-vurdering (ms, gennemført, tid tilbage) og per besked (tid siden forrige gennemførte tjek). Eksporteres via deling; intet sendes ud.
- **Rationale:** Testen afgør, om appen bygges, og skal kunne læses ens af alle.
- **Evidence:** Spec D18, OI-1; JD-002; user input ("A").
- **Rejected alternatives:**
  - Kun baggrundstjek tæller — rejected because testen forudsætter én åbning om dagen.
  - Samlet gennemsnit for alle udlejere — rejected because én udlejer kan gemme sig.
- **Specialist owner:** udgiver (operatør)
- **Revisit criterion:** Testen giver et resultat tæt på grænsen (fx 110–130 min), så udgiveren skal beslutte, om testen forlænges.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** —
- **Referenced in plan:** Work Units and Sequencing, Definition of Done

### D-17: Identifikation over for udlejerne

- **Question:** Hvordan identificerer appen sig over for udlejernes sider?
- **Decision:** `LettingAgent-iOS/<version> (+https://github.com/ekvn/letting-agent)`.
- **Rationale:** Den nuværende tekst beskriver et personligt værktøj; en offentlig app skal kunne findes.
- **Evidence:** `worker/src/useragent.ts` (`bolig-agent/0.1 (low-volume personal rental watcher)`, verificeret); spec D13; JD-007.
- **Rejected alternatives:**
  - Genbruge skyens tekst — rejected because den beskriver et personligt værktøj, ikke en offentlig app.
- **Specialist owner:** udgiver (operatør)
- **Revisit criterion:** En udlejer beder om en anden identifikation eller kontaktvej.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** —
- **Referenced in plan:** Implementation Approach (Tjekket og dets tidsgrænser)

### D-18: Fixtures som appens tests

- **Question:** Hvilke testdata bruger appens tests?
- **Decision:** Testene læser `tests/fixtures/`, hvor de ligger, og porterer de eksisterende forventede værdier; Heimstadens antal testes som "mindst 61 og indeholder dem", da skyen begrænser til København; nye fixtures kun i `ios/Core/Tests/Fixtures/`.
- **Rationale:** Ét sæt fixtures for tre implementeringer; de nuværende tests må ikke ændres.
- **Evidence:** `worker/test/adapters.test.ts`, `worker/test/sources.test.ts` (Heimstaden `9-323-27`, verificeret), `tests/test_detail.py` (Capital Bolig 20700/1250, verificeret); `tests/fixtures/README.md`; A5, JD-009.
- **Rejected alternatives:**
  - Kopiere fixtures ind i `ios/` — rejected because de ville glide fra hinanden.
- **Specialist owner:** software-architect
- **Revisit criterion:** En ændring i `tests/fixtures/` for skyens skyld bryder appens tests uden at appens adfærd er forkert.
- **Dissent (if any):** —
- **Driven by rounds:** R1
- **Dependent decisions:** —
- **Referenced in plan:** Testing Strategy
