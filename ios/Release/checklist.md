# Tjekliste før indsendelse (enhed 8, D-19)

Alle punkter skal være afkrydset, før appen sendes til Apple. **Fet** = kræver udgiveren selv; resten er forberedt i repositoriet.

## Konto og juridisk

- [ ] **Meld dig ind i Apple Developer Program** (99 USD om året; den eneste faste udgift). Udfyld `ios/Signing.xcconfig` ud fra `Signing.xcconfig.example`.
- [ ] **Opret appen i App Store Connect** med bundle id `io.github.ekvn.lettingagent` (eller dit eget; ret det i `Signing.xcconfig`).
- [ ] **Afgør erhvervsstatus i EU (Digital Services Act)** i App Store Connect (spec OI-5). En gratis hobbyapp uden indtægt er efter Apples egen beskrivelse sandsynligvis ikke erhvervsdrivende; som erhvervsdrivende vises adresse og telefon på appens side.
- [ ] **Læs hver katalogudlejers vilkår for brug af hjemmesiden** (Apples regel 5.2.2) og notér resultatet for Balder, Capital Bolig, CEJ, City Apartment, Heimstaden, Kereby og Taurus. Fjern en udlejer fra kataloget, hvis vilkårene forbyder automatisk hentning. (Balder og Taurus tilladt i robots.txt 2026-12-01; vilkårene er ikke læst.)
- [ ] **"Tilføj egen side" (følg en hvilken som helst side) er bygget efter operatørens valg 2026-12-01, før advokatvurderingen i spec OI-3.** Få vurderingen, før appen sendes til Apple, eller skjul funktionen i den indsendte version.
- [ ] **Få en advokat til at se på** databaseretten for udlejernes lister og på privatlivspolitikken (spec OI-3, OI-4).

## Privatliv

- [x] Udkast til privatlivspolitik: `ios/Release/privacy-policy.md`.
- [ ] **Læg privatlivspolitikken på en offentlig adresse** (fx GitHub Pages) og indsæt adressen i App Store Connect.
- [ ] **Privatlivsmærkat i App Store Connect:** "Data Not Collected" (ingen data indsamles af udgiveren). Begrundelse: ingen server, ingen måling, ingen tredjeparts-SDK; forespørgsler til udlejere og Apples kort går direkte fra telefonen og er ikke indsamling hos udgiveren. Bekræftes af advokaten (OI-4).
- [x] Privacy manifest i appen: `ios/LettingAgent/PrivacyInfo.xcprivacy` (ingen sporing, ingen indsamlede data, ingen API'er med krav om begrundelse).
- [x] Teksten "Om appen og dine data" i Indstillinger siger, hvor data ligger (spec Edge Cases).
- [ ] **Test gendannelse fra sikkerhedskopi på en rigtig iPhone** (spec OI-6), og ret teksten i "Om appen", hvis data ikke overlever.

## Indhold i App Store

- [x] Tekster på dansk og engelsk: `ios/Release/app-store.md`.
- [ ] Gennemgå teksterne mod reglerne: ingen udlejernavne, ingen løfter om hastighed, ingen automatisk ansøgning.
- [x] Udkast til skærmbilleder med eksempeldata (Udlejer A/B, opdigtede adresser): `ios/Release/screenshots/`.
- [ ] Gennemgå hvert skærmbillede: ingen rigtige udlejernavne eller adresser.
- [x] Noter til Apples gennemgang: `ios/Release/review-notes.md`.
- [ ] **Indsæt kontaktoplysninger** i noterne og i App Store Connect.

## Appen

- [x] `swift test` i `ios/Core` består (porterede tests mod `tests/fixtures/`).
- [x] Appen bygger og kører i simulatoren; alle fem udlejere tjekket live.
- [x] Appikon 1024 × 1024 uden gennemsigtighed.
- [x] `ITSAppUsesNonExemptEncryption = NO` (kun HTTPS fra systemet).
- [ ] **Kør på en rigtig iPhone:** baggrundstjek, beskeder, stille timer og samlebesked, pendlertid med offentlig transport i Danmark og telefonens AI på dansk (spec OI-2).
- [ ] Gennemgå appen med VoiceOver og største tekststørrelse (enhed 5).
- [ ] **TestFlight-runde** med mindst én tester i en uge (D-16), før indsendelse.
- [ ] Hæv `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` i `ios/Config/Base.xcconfig` for hver build, der uploades.

## Arkivér og upload

```
cd ios
xcodebuild -project LettingAgent.xcodeproj -scheme LettingAgent -configuration Release \
  -destination 'generic/platform=iOS' -archivePath build/LettingAgent.xcarchive archive
```

Upload derefter arkivet fra Xcode › Organizer (Distribute App › App Store Connect).
