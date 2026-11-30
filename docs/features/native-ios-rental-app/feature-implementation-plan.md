# Feature Implementation Plan: Letting Agent som iOS-app til lejeboliger

Planen bygger en ny iPhone-app i en egen `ios/`-mappe i det eksisterende repository, uden at røre den nuværende løsning i skyen. Al logik ligger i et rent bibliotek, der kan testes på Mac'en mod de eksisterende fixtures, og appen omkring det er tynd. Planen starter med en testapp, der er begyndelsen på den rigtige motor. Testen afgør, om resten bygges: kun hvis telefonen tjekker hver udlejer mindst hver anden time i dagtimerne, fortsætter arbejdet.

## Outcome

Når planen er udført, findes en gratis iPhone-app i App Store, som følger de danske udlejere i appens eget katalog, giver én besked per ny bolig, der passer til brugerens krav og pendlertid, og viser score, prischeck og hvornår boligen blev fundet. Alt ligger på telefonen; intet sendes til udgiveren.

I repositoriet findes en ny `ios/`-mappe med appen, et bibliotek med al forretningslogik og et offentligt katalog, som appen henter. Den nuværende Worker, agenten, dashboardet og deres filer er uændrede.

## User Stories

- **US-1:** Som lejer vil jeg sætte appen op i fire trin, så jeg hurtigt følger de udlejere og krav, der betyder noget for mig.
- **US-2:** Som lejer vil jeg få én besked om en ny bolig, der passer til mine krav og min pendlertid, så jeg kan søge hos udlejeren.
- **US-3:** Som lejer vil jeg se pris, størrelse, pendlertid, prischeck, score og hvornår boligen blev fundet, så jeg kan vurdere den hurtigt.
- **US-4:** Som lejer vil jeg kunne se, hvornår appen sidst tjekkede hver udlejer, og hvorfor den måske ikke har kunnet, så jeg ved, hvad jeg kan stole på.
- **US-5:** Som lejer vil jeg følge mine ansøgninger på en tavle og sætte beskeder på pause, når jeg har fundet en bolig.
- **US-6:** Som udgiver vil jeg kunne rette en udlejer i kataloget uden en ny app-version, så appen bliver ved med at virke, når en side ændres.
- **US-7:** Som udgiver vil jeg vide, før jeg bygger det hele, om telefonen tjekker ofte nok til, at appen er værd at lave.

## Constraints and Boundaries

- **Driving constraint:** Appen må ikke have løbende udgifter eller kræve en server; den eneste faste udgift er Apples udviklerprogram.
- **Recorded boundary:** Operatørens forespørgsel i [artifacts/scope-boundary.md](artifacts/scope-boundary.md): leje i Danmark, ingen automatisk ansøgning, ingen betalt sprogmodel, ingen cloud med udgifter, og den nuværende løsning kører urørt.
- **Out of scope:** "Følg en hvilken som helst side" (næste udgave), andels- og ejerboliger, ændringer i den nuværende løsning, betaling og fejlrapportering til udgiveren.
- **Watch after ship:** Hvor ofte katalogudlejerne fejler eller afviser telefoner; den nuværende løsnings egne fejlbeskeder er udgiverens eneste signal.

## Implementation Approach

Appen består af to dele. Et rent bibliotek indeholder al forretningslogik: katalogets regler, læsning af lister og boligsider, sammenligning med kendte boliger, filtre, prischeck, score ud fra ord, beslutning om beskeder og høflig hentning (forespørgsler med grænser for tid, tempo og pauser; se "Tjekket og dets tidsgrænser"). Det bruger kun Foundation og én HTML-læser, SwiftSoup, og tester på Mac'en mod de eksisterende fixtures. Omkring det sidder en tynd app, der står for netværk, lagring, beskeder, baggrundstid, kort, rutetjeneste, telefonens AI og skærmene ([D-4](artifacts/implementation-decision-log.md#d-4-et-rent-bibliotek-og-en-tynd-app)).

Brugerens data ligger kun i telefonens egen database i appens programdata, uden synkronisering ([D-20](artifacts/implementation-decision-log.md#d-20-lagring)).

Logikken porteres fra den nuværende kode som adfærd, ikke som delte filer, så de forventede værdier i de nuværende tests også gælder for appen. Siderne læses med samme regler for tekst, tal og regulære udtryk som i skyen ([D-5](artifacts/implementation-decision-log.md#d-5-læsning-af-sider)).

- Reference for adfærden: `worker/src/adapters.ts`, `detail.ts`, `state.ts`, `backoff.ts`, `price.ts`, `notifyRules.ts` og `agent/filters.py`.

### Hvor koden ligger

Alt nyt ligger i en ny topmappe `ios/` og en ny workflow-fil; ingen eksisterende fil ændres ([D-2](artifacts/implementation-decision-log.md#d-2-koden-ligger-i-en-ny-ios-mappe)).

```
ios/
  LettingAgent.xcodeproj          app-target
  LettingAgent/                   App/, Features/{Boliger,Ansoegninger,Soegning,Indstillinger,Opsaetning}/,
                                  Services/{CheckRunner,CatalogueUpdater,Notifier,Commute,AIScorer,Store}
  Core/Package.swift              bibliotek LettingCore + LettingCoreTests; eneste afhængighed: SwiftSoup (fast version)
  Core/Tests/Fixtures/            fixtures, kun appen bruger
  catalogue/v1/catalogue.json     det offentlige katalog; kopieres også ind i appen ved build
  catalogue/README.md             vedligeholdelsesnoter (JSON har ingen kommentarer)
  Resources/dk-areas.json         kopi af worker/public/geo/dk-areas.json
  Signing.xcconfig.example        udviklerkonto-felter; den rigtige fil ignoreres af ios/.gitignore
  .gitignore                      ignorerer Signing.xcconfig og Xcodes byggefiler
.github/workflows/ios.yml         ny; kører `swift test` i ios/Core ved ændringer i ios/** eller tests/fixtures/**
```

### Katalogets kontrakt

Appen og udgiveren skal være enige om ét JSON-format. Filen vedligeholdes i hånden og laves ikke ud fra skyens YAML, så rettelser i skyen aldrig siver ind i appen ([D-3](artifacts/implementation-decision-log.md#d-3-katalogets-kontrakt)).

- **Adresse:** `https://raw.githubusercontent.com/ekvn/letting-agent/main/ios/catalogue/v1/catalogue.json`. `v1` er skemaets hovedversion; et brud får en ny `v2/`-sti ved siden af.
- **Grammatik:**
  ```
  { "schema": 1, "revision": <int, stiger ved hver udgivelse>, "published": "YYYY-MM-DD", "sources": [Source] }
  Source = { "id": slug (fast for altid), "landlord": str, "website": https,
             "area": {"da","en"}, "description": {"da","en"}, "min_interval_minutes"?: int,
             "list": List, "detail"?: Detail }
  List(html) = { "type":"html", "url", "item_selector": css, "fields": {Key: HtmlRule},
                 "skip_when"?: {Key: regex}, "open_when"?: {Key: str|null} }
  List(json) = { "type":"json", "url", "format": "json"|"remix-deferred", "items_path": dotpath,
                 "url_template"?: str, "fields": {Key: dotpath}, "open_when"?: {...} }
  HtmlRule   = { "selector"?: css, præcis én af "attr": navn | "text": true, "regex"?: icu, "all"?: true }
  Key        = id | url | title | address | zip | city | m2 | rooms | rent | available_from | status | status_detail | images
  Detail(text_regex)    = { "type":"text_regex", "container"?: css, "remove"?: [css], "fields": {DKey: TextRule} }
  TextRule   = { "regex": icu, "number"?: bool, "date"?: bool } | { "sum_regex": [icu], "zero_if"?: icu, "direct_if"?: icu }
  Detail(embedded_json) = { "type":"embedded_json", "marker": literal, "root": [key],
                            "fields": {DKey: dotpath | [dotpath] | {"sum": dotpath, "value": dotpath}} }
  DKey       = description | rent | utilities | available_from
  ```
- **Forstået:** appen tager en ny fil i brug, når den er gyldig JSON, `schema` er 1, `revision` er højere end den nuværende, hver kilde har `id`, en kendt `type` og `url`, og hvert regulært udtryk og hver selektor kan bruges. Ellers bruges den senest fungerende eller den medfølgende. Ukendte felter ignoreres.
- **Udeladt fra skyens YAML:** `enabled`, `cron`, `via`, `include_zip`, `submit`, `catalog`, `detail.url` og detaljefelter, specifikationen ikke viser.
- **Eksempel (Capital Bolig):**
  ```json
  { "schema": 1, "revision": 1, "published": "2026-12-01", "sources": [
    { "id": "capitalbolig", "landlord": "Capital Bolig", "website": "https://capitalbolig.dk",
      "area": {"da": "København", "en": "Copenhagen"},
      "description": {"da": "Du kontakter selv udlejningskonsulenten fra annoncen.",
                      "en": "You contact the letting agent yourself from the listing."},
      "list": { "type": "html", "url": "https://capitalbolig.dk/ledige-lejemaal/",
        "item_selector": "li[data-post-card-id]",
        "skip_when": {"id": "^udlejning-af-(p-pladser|parkering|garage|carport|depotrum|kælder|pulterrum)"},
        "fields": {
          "id":      {"selector": "a.fusion-column-anchor", "attr": "href", "regex": "/bolig/([^/]+)/"},
          "url":     {"selector": "a.fusion-column-anchor", "attr": "href"},
          "address": {"text": true, "regex": "^(.+?\\d{4} [^\\d]+?)\\s+\\d+(?:[.,]\\d+)?\\s*m2"},
          "m2":      {"text": true, "regex": "\\b(\\d+(?:[.,]\\d+)?)\\s*m2"},
          "rooms":   {"text": true, "regex": "\\b(\\d+)\\s*værelser"} } },
      "detail": { "type": "text_regex", "fields": {
          "rent":      {"regex": "Husleje ([\\d.,]+) kr", "number": true},
          "utilities": {"sum_regex": ["Aconto varme ([\\d.,]+|Inkl)", "Aconto vand ([\\d.,]+|Inkl)"]},
          "available_from": {"regex": "Overtagelsesdato (\\d{2}/\\d{2}/\\d{4})", "date": true} } } } ] }
  ```

### Boligposten, der gør beskeder sikre

Hver bolig har én post, som hentning, vurdering, beskeder og skærme deler. Beskedtilstanden sættes én gang, da boligen er ny. Bagefter kan kun "afventer" og "holdt tilbage i stille timer" blive til "sendt". Derfor kan ændrede indstillinger og nye AI-scorer aldrig give beskeder ([D-6](artifacts/implementation-decision-log.md#d-6-boligpost-og-beskeder-der-ikke-gentages-eller-tabes)).

- **Felter:** `key` = `"<sourceId>:<listingId>"` (primærnøgle); `firstSeenAt` (= "fundet"); `lastSeenAt`; `present`; `open`; `detailState` (`none|fetched|failed`) og `detailAttempts`; `notifyState` (`seeded|pending|held|posted|none|suppressed`); `ruleScore`; `aiScore`, `wishesHash`; `commuteMinutes`, `commuteKey` (sted + transportform); `starred`, `hidden`, `boardStatus`.
- **Rækkefølge per udlejer:** gem alle poster og udlejerens `lastCompletedAt` i én transaktion → send beskeden med identifikatoren `listing:<key>` → markér `posted`, når telefonen har bekræftet. Ved opstart og før hvert tjek gennemgås `pending`-poster mod telefonens leverede og ventende beskeder.

### Tjekket og dets tidsgrænser

Et tjek kører højst ét ad gangen; en åbning under et baggrundstjek slutter sig til det. Udlejere tjekkes samtidig, én forespørgsel ad gangen per vært, og den udlejer, der er gennemført længst tid siden, kommer først ([D-7](artifacts/implementation-decision-log.md#d-7-tidsbudget-for-et-tjek), [D-8](artifacts/implementation-decision-log.md#d-8-minimum-mellem-tjek-og-rækkefølge)).

- Tjek: 25 s, de sidste 5 s reserveret til at gemme, sende og afslutte.
- Per udlejer: 12 s i alt; liste 10 s; boligside 5 s; katalog 4 s.
- Minimum mellem to tjek af samme udlejer: 15 min, regnet fra forsøgets start, også ved træk-ned.
- Boligsider hentes kun for boliger, der passer på listens oplysninger, højst 5 per udlejer per tjek. Mislykkes en boligside, prøves den igen næste gang, og efter to forsøg vurderes boligen uden at blive afvist ([D-9](artifacts/implementation-decision-log.md#d-9-boligsider-hentes-efter-forhåndsfilter)).
- Mange nye på én gang: flere end 5 nye **og** mindst 50 % af listen → markeres som set uden besked eller boligsider; første tjek af en udlejer → `seeded` ([D-10](artifacts/implementation-decision-log.md#d-10-mange-nye-på-én-gang)).
- Vent og afvisning: 429, eller 503 med `Retry-After`, sætter udlejeren på pause (60 s–6 t, 15 min som standard). 401/403 på listen → "afviser", og udlejeren prøves igen ved en højere katalogrevision eller et tryk. 200 med nul boliger → "virker ikke lige nu", uden at kendte boliger markeres som væk ([D-11](artifacts/implementation-decision-log.md#d-11-vent-afvisning-og-tomme-sider)).
- Baggrundstid: næste forespørgsel indsendes som det første i hvert baggrundstjek (tidligst om 15 min); ved udløb afbrydes tjekket og afsluttes; på pause indsendes ingen ny ([D-14](artifacts/implementation-decision-log.md#d-14-baggrundstid-planlægges-altid-først)).
- Identifikation: `LettingAgent-iOS/<version> (+https://github.com/ekvn/letting-agent)` ([D-17](artifacts/implementation-decision-log.md#d-17-identifikation-over-for-udlejerne)).

### Score, AI og pendling

Beskeden bruger scoren ud fra ord, så den aldrig venter på AI'en. AI-scoren beregnes bagefter, hvis der er mindst 8 s tilbage eller ved næste åbning, gemmes én gang og beregnes kun igen, når ønskerne ændres ([D-13](artifacts/implementation-decision-log.md#d-13-ai-er-aldrig-på-vejen-til-beskeden)).

Pendlertid beregnes med telefonens rutetjeneste og gemmes med `commuteKey`; mangler adressen, bruges postnummeret og markeres omtrentlig ([D-21](artifacts/implementation-decision-log.md#d-21-pendlertid)).

### Stille timer

En bolig fundet i stille timer får `held`, og appen planlægger én lokal besked, `quiet-summary:<slutdato>`, til slutningen af de stille timer. Titel: "N nye boliger i de stille timer"; op til tre linjer med højeste score først ("adresse · pris kr · m² · pendlertid · score"), derefter "og N mere" og "fundet HH:MM–HH:MM". Pause og "Jeg har fundet en bolig" fjerner den planlagte besked ([D-12](artifacts/implementation-decision-log.md#d-12-samlebesked-efter-stille-timer)).

## Work Units and Sequencing

Enhed 1 og 2 er testen. Alt fra enhed 3 og frem bygges kun, hvis testen består.

| # | Work Unit | Story | Delivers | Justification | Depends On | Verification |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Motor til testappen | US-7 | Biblioteket med katalog (medfølgende), læsning af lister og boligsider, sammenligning, høflig hentning og tidsgrænser; tjek i baggrunden og ved åbning; boligpost og beskeder; eksporterbar log ([D-1](artifacts/implementation-decision-log.md#d-1-testappen-først-som-starten-på-motoren)) | Specifikationens OI-1 og D18 | — | Fixture-tests består; testappen kører på en iPhone og eksporterer en log |
| 2 | Testen kører (udgår) | — | Udgår efter operatørens valg 2026-11-30; prøverne for offentlig transport, dansk AI og gendannelse laves undervejs i enhed 6 og 7 ([D-15](artifacts/implementation-decision-log.md#d-15-testprotokol-og-beslutningsregel)) | Operatørens valg | — | — |
| 3 | Offentligt katalog | US-6 | `ios/catalogue/v1/catalogue.json` med de fem udlejere, hentning ved hvert tjek med validering og tilbagefald | Specifikationens D7, D16 | 1 | Tests for gyldig, ugyldig, ældre og manglende fil; rettet fil virker ved næste tjek; den udgivne fils svarhoved viser højst 15 min levetid |
| 4 | Filtre, prischeck, score og beskedregler | US-2, US-3 | Faste filtre, prischeck med grundlag, score ud fra ord med "ikke nævnt", regler for beskeder, stille timer og samlebesked | Specifikationens Primary Flow 7–10 | 1 | Porterede tests fra `price`, `notifyRules` og `filters` består |
| 5 | Skærme og opsætning | US-1, US-3, US-4 | Fire-trins opsætning med forklaring før tilladelse, Boliger med kort og ark, statuslinje med ældste tjek og årsager, tilgængelighed | Specifikationens D11, D5 | 4 | Gennemgang med VoiceOver og største tekst; alle tilstande i Edge Cases vises |
| 6 | AI og pendling | US-2, US-3 | AI-score efter beskeden med tilbagefald, pendlertid med grænse og postnummer-tilbagefald | Specifikationens D3, D4, D12 | 4 | AI aldrig før beskeden; tests for ugyldigt AI-svar; pendlergrænse stopper beskeder |
| 7 | Ansøgninger og pauser | US-5 | Tavle med tryk og træk, kalender, "Pause alle beskeder", "Jeg har fundet en bolig", tekst om hvor data ligger | Specifikationens Alternate Flows | 5 | Pause fjerner planlagt samlebesked; ingen beskeder ved genoptagelse om sete boliger |
| 8 | Klar til udgivelse | — | Udlejernes vilkår læst, privatlivspolitik og -mærkat, erhvervsstatus, App Store-tekst og skærmbilleder uden udlejernavne og uden løfter om hastighed, TestFlight ([D-19](artifacts/implementation-decision-log.md#d-19-klar-til-udgivelse)) | Specifikationens OI-3, OI-4, OI-5, D20 | 3–7 | Alle punkter afkrydset før indsendelse |

## Definition of Done

- [ ] Testen i enhed 2 er bestået efter beslutningsreglen ([D-15](artifacts/implementation-decision-log.md#d-15-testprotokol-og-beslutningsregel)), eller planen er stoppet og det er noteret.
- [ ] Alle porterede fixture-tests består i `swift test`, og den nuværende løsnings tests er uændrede og består.
- [ ] Ingen eksisterende fil uden for `ios/` og den nye workflow-fil er ændret ([D-2](artifacts/implementation-decision-log.md#d-2-koden-ligger-i-en-ny-ios-mappe)).
- [ ] En bolig giver højst én besked, også når et tjek afbrydes efter hvert trin i rækkefølgen ([D-6](artifacts/implementation-decision-log.md#d-6-boligpost-og-beskeder-der-ikke-gentages-eller-tabes)).
- [ ] En ugyldig eller ældre katalogfil ændrer intet; en rettet fil virker ved næste tjek ([D-3](artifacts/implementation-decision-log.md#d-3-katalogets-kontrakt)).
- [ ] Hver tilstand i specifikationens Edge Cases kan vises og læses af skærmlæseren.
- [ ] Udgivelsestjeklisten i enhed 8 er afkrydset.
- [ ] Intet i `## Deferred (YAGNI)` er bygget, medmindre dets udløser er indtruffet og noteret.

## Testing Strategy

- **Observable behaviors to test:** Læsning af de fem udlejeres fixtures med kendte værdier (fx Heimstaden første bolig `9-323-27`, husleje 8300, 23 m², 1 værelse; Capital Bolig boligside husleje 20700, aconto 1250); én besked per bolig; ingen beskeder ved ændrede indstillinger; samlebesked efter stille timer; prischeck først fra fem boliger; "ikke nævnt" i stedet for ✗.
- **Edge cases requiring coverage:** Afbrydelse efter hvert trin i beskedrækkefølgen; langsom udlejer, der rammer sin grænse; 429/503/401/403; side med nul boliger; ugyldig, ældre og manglende katalogfil; boligside, der fejler to gange; mange nye på én gang; ugyldigt AI-svar.
- **Test doubles posture and levels:** Biblioteket testes med fixtures og en indsat hentefunktion; tid gives som parameter. Appens tjenester testes i simulatoren med indsat hentning. Fixtures læses, hvor de ligger (`tests/fixtures/`); nye fixtures, kun appen bruger, ligger i `ios/Core/Tests/Fixtures/` ([D-18](artifacts/implementation-decision-log.md#d-18-fixtures-som-appens-tests)).

## On-Call Resilience Posture

- **Tidsgrænser:** 25 s per tjek med 5 s reserveret; 12 s per udlejer; liste 10 s, boligside 5 s, katalog 4 s ([D-7](artifacts/implementation-decision-log.md#d-7-tidsbudget-for-et-tjek)).
- **Idempotens:** Boligpost med beskedtilstand, der kun kan gå fra `pending`/`held` til `posted`, og afstemning mod telefonens beskeder ([D-6](artifacts/implementation-decision-log.md#d-6-boligpost-og-beskeder-der-ikke-gentages-eller-tabes)).
- **Modtryk:** `Retry-After` respekteres på alle forespørgsler, også boligsider; højst 5 boligsider per udlejer per tjek; minimum 15 min mellem tjek ([D-11](artifacts/implementation-decision-log.md#d-11-vent-afvisning-og-tomme-sider), [D-8](artifacts/implementation-decision-log.md#d-8-minimum-mellem-tjek-og-rækkefølge)).
- **Nedgradering:** Katalogtilbagefald, AI-tilbagefald til score ud fra ord, pendlertid ud fra postnummer.
- **Synlighed:** Ingen data sendes ud; synligheden er udlejernes tilstande i appen og testappens log.

## Risks and Assumptions

### Risks

| ID | Risk | Impact | Mitigation | Owner |
| --- | --- | --- | --- | --- |
| R1 | Telefonen tjekker for sjældent | Appen bygges ikke | Testen først (enhed 1–2) | Udgiver |
| R2 | Heimstadens side på ca. 1,37 MB er for tung eller blokerer telefoner | Udlejeren når ikke inden for 12 s eller afvises | Måles i testen; tidsgrænse og "afviser"-tilstand | Udgiver |
| R3 | En forkert katalogfil udgives direkte på `main` | Alle brugere får "virker ikke" for en udlejer | Validering, tilbagefald, og test før udgivelse; kun højere revision accepteres | Udgiver |
| R4 | Apple afviser appen efter regel 4.2 eller 5.2.2 | Udgivelse forsinkes | Native skærme; udlejernes vilkår læses før indsendelse | Udgiver |
| R5 | Kataloget bestemmer, hvilke adresser og mønstre alle telefoner bruger; en ændring, der ikke er udgiverens, eller et tungt mønster rammer alle installationer på én gang | Alle telefoner henter fra en forkert vært eller bruger tiden på ét mønster | Gennemgås af `han-core:adversarial-security-analyst` før enhed 3; tidsgrænsen per udlejer begrænser et tungt mønster | Udgiver |

### Assumptions

| ID | Assumption | What Changes If Wrong | Status |
| --- | --- | --- | --- |
| A1 | Et baggrundstjek får omkring 30 s | Tidsbudgettet i D-7 skal ændres | Runtime-only |
| A2 | Den offentlige filadresse gemmer filen i minutter, ikke timer | "Senest ved næste tjek" holder ikke | Verified — en anden offentlig fil på samme adresse svarer `cache-control: max-age=300`; den udgivne fil tjekkes i enhed 3 |
| A3 | SwiftSoup læser de brugte selektorer og den største side hurtigt nok på en iPhone | Anden læser eller færre udlejere i ét tjek | Runtime-only |
| A4 | En build fra Xcode med gratis Apple-ID udløber efter cirka 7 dage | Ved skift til gratis installation skal testen geninstalleres og noteres ([D-16](artifacts/implementation-decision-log.md#d-16-testen-kører-via-testflight)) | Open |
| A5 | Testtelefonen understøtter telefonens AI (iPhone 15 Pro eller nyere) | AI-delen af testen måles ikke | Open |
| A6 | Workflowet i GitHub Actions koster intet for et offentligt repository | Den nye workflow giver en løbende udgift i strid med rammen | Open |

## Deferred (YAGNI)

Her står arbejde, som ingen dokumentation støtter endnu. Det er ikke arbejde, som opgaven udelukker. Hver post har den udløser, der ville begrunde at tage den op igen.

### Tælling af fejl i træk og gentagne fejlbeskeder

- **Why deferred:** Specifikationen sender ingen beskeder om fejl hos katalogudlejere; en tilstand per udlejer er nok.
- **Reopen when:** "Følg en hvilken som helst side" udgives.
- **Source:** R1, on-call-engineer

### Kø til beskeder, der blev afvist

- **Why deferred:** Lokale beskeder har ingen server, der afviser dem; afstemningen i D-6 dækker det.
- **Reopen when:** Testens log eller brugere viser fejl ved afsendelse.
- **Source:** R1, on-call-engineer

### Tilbagefald per udlejer og revision per udlejer

- **Why deferred:** Ingen forkert katalogfil er udgivet endnu; validering af hele filen dækker.
- **Reopen when:** Den første forkerte katalogfil når brugere.
- **Source:** R1, on-call-engineer og software-architect

### Opdeling i flere biblioteker og protokoller for score, udtræk og lager

- **Why deferred:** Én implementering af hver; funktioner og konkrete typer er enklere.
- **Reopen when:** En tredje scoringsmetode, en anden lagring eller målte problemer med byggetid.
- **Source:** R1, software-architect

### Automatisk sammenligning med den nuværende kode

- **Why deferred:** Porterede tests med kendte værdier dækker; ingen uoverensstemmelse er set.
- **Reopen when:** En fejl viser, at appen og skyen læser en side forskelligt.
- **Source:** R1, software-architect

### Tidsstempler for besked og AI-score på boligposten

- **Why deferred:** Ingen skærm, regel eller log læser hvornår beskeden blev sendt eller AI-scoren beregnet (`notifiedAt`, `aiScoredAt`); beskedtilstanden og `wishesHash` bærer beslutningerne, og testens log skriver sine egne tider. Felter, ingen læser, er et kendt YAGNI-mønster.
- **Reopen when:** En skærm, en beskedregel eller testens rapport skal vise eller bruge et af tidspunkterne.
- **Source:** R1, software-architect (feltlayoutet); synthesis YAGNI-gennemgang

## Open Items

- **OI-2:** Hvilken iPhone kører testen, og understøtter den telefonens AI?
  - **Resolves when:** Udgiveren har valgt telefonen før enhed 2, og den er en iPhone 15 Pro eller nyere med telefonens AI slået til.
  - **Blocks implementation:** No — uden AI måles AI-delen på en anden telefon senere.

## Specialist Handoffs for Implementation

- **`han-core:test-engineer`** — før enhed 1, til testplan for afbrydelser og tidsgrænser; behøver denne plan og specifikationen.
- **`han-core:adversarial-security-analyst`** — før enhed 3, til at vurdere kataloget som fjernstyring af, hvad alle telefoner henter (R5); behøver katalogets kontrakt og [D-3](artifacts/implementation-decision-log.md#d-3-katalogets-kontrakt).
- **`han-core:user-experience-designer`** — før enhed 5, til at gennemgå skærmene mod specifikationens tilstande.

## Sources and Plan Records

- **Feature specification:** [feature-specification.md](feature-specification.md)
- **Specification companions:** [decision log](artifacts/decision-log.md), [team findings](artifacts/team-findings.md)
- **Specification decisions inherited / open items to respect:** D1–D21 / OI-1–OI-6
- **Recorded boundary and discovery:** [scope boundary](artifacts/scope-boundary.md), [discovery notes](artifacts/.discovery-notes.md)
- **Decision rationale and rejected alternatives:** [artifacts/implementation-decision-log.md](artifacts/implementation-decision-log.md)
- **Team composition and round-by-round history:** [artifacts/implementation-iteration-history.md](artifacts/implementation-iteration-history.md)

## Recommendation

Byg alle enheder (1 og 3–8) i rækkefølge uden testen; operatøren valgte 2026-11-30 at springe den over ([D-15](artifacts/implementation-decision-log.md#d-15-testprotokol-og-beslutningsregel)). Appen skal kunne installeres og vises i simulatoren; selve indsendelsen til App Store kræver operatørens konto, privatlivspolitik og erhvervsstatus.
