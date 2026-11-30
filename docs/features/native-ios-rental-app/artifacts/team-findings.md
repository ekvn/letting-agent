# Team Findings: Letting Agent som iOS-app til lejeboliger

Behavioral outcomes live in [../feature-specification.md](../feature-specification.md); decisions the findings affected live in [decision-log.md](decision-log.md). No technical-notes file was created.

Reviewers: `han-core:junior-developer` (JD), `han-core:user-experience-designer` (UX), `han-core:on-call-engineer` (OCE). Findings raised by several reviewers are merged and carry every reviewer's identifier.

## Major findings

### F1: "Følg en hvilken som helst side" har ingen regel for, hvad en annonce er
- **Raised by:** JD-001, UX-004
- **Finding:** Specifikationen sagde ikke, hvordan appen genkender nye annoncer på en ukendt side, særligt uden AI, og hvad der sker ved delvist læste oplysninger.
- **Resolved by:** user input (spørgsmål 2) and evidence. Funktionen flyttes til næste udgave efter en test på rigtige sider; flowet beskriver nu forhåndsvisning af læste felter, at en læst oplysning i strid med et krav undertrykker beskeden, og et valg om kun tjekkede boliger.
- **Affected decisions:** D2, D17
- **Affected tech-notes:** —
- **Changed in spec:** Outcome, Alternate Flows

### F2: Juridisk afklaring afgør D2, og Outcome lovede filtrering for alle boliger
- **Raised by:** JD-002, JD-008
- **Finding:** OI-3 var markeret som ikke-blokerende, selvom den afgør, om "følg en hvilken som helst side" må udgives; Outcome lovede, at alle beskeder passer til kravene.
- **Resolved by:** user input (spørgsmål 2). OI-3 blokerer nu kun den funktion; Outcome siger "de oplysninger, appen kan læse".
- **Affected decisions:** D2, D17, D19
- **Affected tech-notes:** —
- **Changed in spec:** Outcome, Open Items

### F3: Et afbrudt baggrundstjek er usynligt og kan give falske fejl og dobbelte beskeder
- **Raised by:** OCE-001, JD-003, UX-006
- **Finding:** Én samlet "sidst tjekket" skjulte udlejere, der aldrig blev nået; årsager til manglende tjek blev ikke forklaret.
- **Resolved by:** evidence (den nuværende løsnings tjek i rækkefølge uden tidsbudget; Apple-kilder om baggrundstid). Statuslinjen viser ældste tjek, uopnåede udlejere er "ikke tjekket", ældste kommer først, og en advarsel nævner årsagen, hvor den kan ses.
- **Affected decisions:** D5, D19
- **Affected tech-notes:** —
- **Changed in spec:** Primary Flow, Edge Cases, User Interactions

### F4: Kataloget var formentlig de samme filer som den nuværende løsning
- **Raised by:** JD-004, OCE (Q9)
- **Finding:** Delte filer ville bryde "kører urørt" og give appen indstillinger, der kun passer til skyen.
- **Resolved by:** user input (spørgsmål 1). Appen får sin egen kopi.
- **Affected decisions:** D7, D16
- **Affected tech-notes:** —
- **Changed in spec:** Outcome, Coordinations

### F5: En forkert katalogfil rammer alle brugere på én gang
- **Raised by:** OCE-004, OCE-008, OCE Y1, UX-013
- **Finding:** Kun en mislykket hentning var dækket; en ulæselig eller forkert fil, mange samtidige fejlbeskeder og fjernede udlejere var ikke.
- **Resolved by:** evidence (tidligere katalogrettelse, commit 39e3cbc; fejlbeskeder i dag går til operatøren). En ulæselig fil behandles som en manglende, katalogfejl vises kun i listen, fjernede udlejere står som "ikke længere understøttet", og udgiveren bruger den nuværende løsnings fejlbeskeder som tegn.
- **Affected decisions:** D7, D21
- **Affected tech-notes:** —
- **Changed in spec:** Alternate Flows, Edge Cases, Coordinations

### F6: Hvornår en bolig giver besked var uklart
- **Raised by:** OCE-002, OCE-003, UX-002, UX-003, UX-011, JD-010
- **Finding:** Gentagne tjek, nye udlejere, stille timer, boliger der kommer tilbage, og ændrede indstillinger kunne give dobbelte, tabte eller skjulte boliger.
- **Resolved by:** evidence (den nuværende løsnings adskillelse af "set" og "meldt", 30-dages regel, tabte beskeder i commit 3af3f1d). Én besked per bolig, eksisterende boliger vises uden besked, samme bolig inden for 30 dage, samlebesked efter stille timer, ingen beskeder ved ændrede indstillinger.
- **Affected decisions:** D19
- **Affected tech-notes:** —
- **Changed in spec:** Primary Flow, Alternate Flows, Edge Cases

### F7: Tidsgrænser, gentagne tjek og blokerende udlejere
- **Raised by:** OCE-006, OCE-007, OCE Y2, JD-005
- **Finding:** En langsom udlejer kunne bruge hele baggrundstiden; gentagne åbninger gav gentagne hentninger; "én hentning per udlejer" passede ikke med, at fire af fem katalogudlejere læser hver boligs egen side.
- **Resolved by:** evidence (Heimstadens side er ca. 1,3 MB og har tidligere blokeret skyen; katalogfilerne læser boligsider). Tidsgrænse per udlejer, minimum mellem tjek, én hentning af listen plus én per ny bolig, egen tilstand for afvisning.
- **Affected decisions:** D13
- **Affected tech-notes:** —
- **Changed in spec:** Primary Flow, Edge Cases, Coordinations, Deferred

### F8: AI, der er langsom, slået fra eller ændret, og ✓/✗ uden "ikke nævnt"
- **Raised by:** OCE-005, UX-005
- **Finding:** Beskeder kunne vente på AI'en, scorer kunne skifte efter iOS-opdateringer, og ord, der mangler i annoncen, blev vist som ✗.
- **Resolved by:** evidence (dashboardet viser i dag "?" for "annoncen siger det ikke"; research om AI-begrænsninger). Beskeder venter aldrig, scorer ændres ikke efter opdateringer, tre tilstande, og arket siger, hvordan der er vurderet.
- **Affected decisions:** D3, D12
- **Affected tech-notes:** —
- **Changed in spec:** Primary Flow, Alternate Flows, Edge Cases
- **Unverified:** Om telefonens AI understøtter dansk er ikke undersøgt; tilføjet til OI-2.

### F9: Prischecket lover mere, end data kan bære
- **Raised by:** JD-006, UX-008
- **Finding:** Med kun telefonens egne boliger vil prischecket ofte mangle i ugevis, og grundlaget var skjult.
- **Resolved by:** evidence (i dag kræves mindst fem boliger per postnummer). Prischecket loves ikke for hver bolig, "område" er postnummer, og grundlaget vises i ord.
- **Affected decisions:** D10
- **Affected tech-notes:** —
- **Changed in spec:** Outcome, User Interactions

### F11: Ingen grænse for testen og ingen alder på beskeder
- **Raised by:** JD-012, UX-001, JD-003
- **Finding:** OI-1 kunne vise, at appen mister sin værdi, uden en beslutningsregel; beskeder sagde ikke, hvor gamle boligerne var.
- **Resolved by:** user input (spørgsmål 3) and evidence (dashboardet har fået en "fundet"-tid). Grænse på mindst hver anden time; testen måler også fem udlejere, AI og boligernes alder; beskeder viser, hvornår boligen blev fundet.
- **Affected decisions:** D18, D5
- **Affected tech-notes:** —
- **Changed in spec:** Outcome, Primary Flow, User Interactions, Open Items

### F13: Promo-billedernes løfter om hastighed
- **Raised by:** UX-007
- **Finding:** Promo-billederne lover hastighed og automatisk ansøgning, som appen ikke kan holde.
- **Resolved by:** evidence (D5). Udseendet genbruges, løfterne ikke.
- **Affected decisions:** D8, D20
- **Affected tech-notes:** —
- **Changed in spec:** Outcome (funktionstabel)

### F14: Opsætning, tilladelse, manuelle tjek, pause og tilgængelighed
- **Raised by:** UX-009, UX-010, UX-012, UX-014, UX-015, UX-019
- **Finding:** Forklaring før telefonens forespørgsel, træk-ned-tjek, synlig pause, alternativer til strygning og træk, fortryd for skjul, boliger der er væk, område ved navn, redigering senere og en ærlig tekst om, hvor data ligger, manglede.
- **Resolved by:** evidence (WCAG 2.2; dashboardets eksisterende fortryd og knap til skjul). Alle tilføjet som synlige forpligtelser.
- **Affected decisions:** D11
- **Affected tech-notes:** —
- **Changed in spec:** Primary Flow, Alternate Flows, Edge Cases, User Interactions, Open Items
- **Unverified:** Hvilke årsager til manglende baggrundstid telefonen viser appen, om offentlig transport findes i Danmark, og om data overlever en gendannelse (OI-2, OI-6).

### F16: "Intet forlader telefonen" var ikke sandt
- **Raised by:** JD-007
- **Finding:** Rutetjenesten får adresser og brugerens sted, og udlejere ser telefonens forespørgsler.
- **Resolved by:** evidence (specifikationens egen Coordinations-tabel). Teksten siger nu "intet sendes til udgiveren", og D3 siger, at AI'ens vurdering bliver på telefonen; OI-4 er omformuleret.
- **Affected decisions:** D3
- **Affected tech-notes:** —
- **Changed in spec:** Header, Coordinations, Open Items

### F17: Erhvervsstatus i EU manglede
- **Raised by:** JD-009
- **Finding:** Apple kræver, at udgiveren erklærer, om de er erhvervsdrivende, og erhvervsdrivende får adresse og telefon vist.
- **Resolved by:** evidence (`docs/research/2026-11-30-local-ios-app.md`). Tilføjet som OI-5.
- **Affected decisions:** —
- **Affected tech-notes:** —
- **Changed in spec:** Open Items
- **Unverified:** Reviewer læste ikke kildens detaljer; kilden siger, at en hobbyudvikler sandsynligvis ikke er erhvervsdrivende.

## Minor findings

- **F10:** Svarprocent per side har samme mangel på evidens som graferne (JD-011, UX-016). Flyttet til Deferred. Affected: D8.
- **F12:** "Det gik du glip af" var bevaret uden adfærd (UX-017). Flyttet til Deferred. Affected: D8.
- **F15:** Kalenderrækken stod som "Med", og antallet af beslutninger var forkert (JD-013). Kalenderrækken står nu som "Tilpasset", og antallet er rettet. Affected: D8.
- **F18:** To rækker i Coordinations beskrev lagring frem for adfærd (UX-018). Omformuleret.

## Escalation register

| # | Spørgsmål | Svar | Hvor det landede |
| --- | --- | --- | --- |
| 1 | Skal appens katalog være de samme filer som den nuværende løsning? | A: en separat kopi | D16, D7, Outcome-tabellen |
| 2 | Skal "følg en hvilken som helst side" med i første udgave? | A: kun kataloget først | D17, D2, Alternate Flows, OI-3 |
| 3 | Hvornår er appen hurtig nok til at blive bygget? | A: mindst hver anden time i dagtimerne | D18, OI-1 |

## Coverage notes

- No visual material was supplied, so no reviewer received designs; the UX reviewer used the dashboard screenshots for the existing look.
- No reviewer could inspect Apple's statements on Danish support for the on-device AI, iOS behavior after force-quit or backup restore, or public-transport travel times in Denmark. These are open items, not blockers.
