# Native iOS-app: Letting Agent – start her

Alt om iOS-appen fra R&D-sessionen (30. nov. 2026). Læs i denne rækkefølge.

## Status

- Specifikation og implementeringsplan er godkendt af operatøren.
- Næste skridt: byg hele appen, enhed 1 og 3–8, så den kan installeres og vises i simulatoren. Testen (enhed 2) er sprunget over efter operatørens valg 2026-11-30 (D18, D-15).
- Intet i `docs/features/native-ios-rental-app/` eller `docs/research/` er committet endnu.
- Den nuværende løsning (Worker, agent, dashboard) skal køre urørt; alt nyt ligger i `ios/` og `.github/workflows/ios.yml`.
- 2026-12-01: operatøren valgte at bygge "følg en hvilken som helst side" nu ("det skal være muligt at tilføje selv"), før testen på 3–5 sider og advokatvurderingen i D17/OI-3. Den juridiske vurdering skal stadig ske før App Store (se `ios/Release/checklist.md`). Kataloget har fået Balder og Taurus (revision 2).

## Dokumenter

1. [artifacts/scope-boundary.md](artifacts/scope-boundary.md) – rammen med operatørens egne ord.
2. [feature-specification.md](feature-specification.md) – hvad appen gør (21 beslutninger, D1–D21, og åbne punkter OI-1–OI-6).
3. [feature-implementation-plan.md](feature-implementation-plan.md) – hvordan den bygges: arbejdsenheder, katalogets JSON-kontrakt, boligposten, tidsgrænser.
4. [artifacts/implementation-decision-log.md](artifacts/implementation-decision-log.md) – implementeringsbeslutninger D-1–D-21 med begrundelser.
5. [artifacts/decision-log.md](artifacts/decision-log.md) og [artifacts/team-findings.md](artifacts/team-findings.md) – specifikationens beslutninger og reviewfund.
6. [artifacts/implementation-iteration-history.md](artifacts/implementation-iteration-history.md) og [artifacts/.discovery-notes.md](artifacts/.discovery-notes.md) – reviewrunde, spørgsmål til operatøren og projektkontekst.

## Baggrundsresearch

- [../../research/2026-11-30-ios-app-compliance.md](../../research/2026-11-30-ios-app-compliance.md) – kan den nuværende løsning blive en iOS-app (Apple-regler, GDPR, databaseret).
- [../../research/2026-11-30-local-ios-app.md](../../research/2026-11-30-local-ios-app.md) – app der kun kører på telefonen: baggrundstid, AI på telefonen, genbrug af koden.
- [../../research/2026-11-30-market-gap.md](../../research/2026-11-30-market-gap.md) – konkurrenter (bl.a. BoligAlert, Rentbird, Stekkies, Hestia) og mulig niche.

## Operatørens valg, der ikke må laves om

- Kun leje i Danmark; ingen automatisk ansøgning, betalt sprogmodel, server eller konti.
- Katalog plus "følg en hvilken som helst side" (D2). D17 (først i næste udgave) er ændret af operatøren 2026-12-01: bygget nu, juridisk vurdering før udgivelse.
- Telefonens AI læser annoncer og vurderer bløde ønsker; ældre iPhones bruger ord (D3, D12).
- Pendling: ét sted, én transportform, med grænse (D4).
- Appen har sin egen kopi af kataloget (D16).
- Testen før byggeriet er sprunget over; appen bygges færdig (D18, D-15). Udviklerkonto og TestFlight som i D-16.
- Ingen udlejernavne i markedsføring og App Store-billeder.
