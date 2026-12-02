# Letting Agent til iPhone

En gratis iPhone-app, der følger danske udlejeres sider med ledige lejeboliger og giver besked, når en ny bolig passer til brugerens krav, ønsker og pendlertid. Alt kører på telefonen: ingen server, ingen konto, intet sendes til udgiveren, og appen søger aldrig på brugerens vegne.

Specifikation, plan og beslutninger: [`docs/features/native-ios-rental-app/`](../docs/features/native-ios-rental-app/README.md).

Den nuværende løsning (Worker, agent, dashboard) er urørt; alt for appen ligger her og i `.github/workflows/ios.yml`.

## Opbygning

```
ios/
  Core/                    LettingCore: al forretningslogik (Foundation + SwiftSoup), testet med `swift test`
    Sources/LettingCore/   Catalogue, Reading (lister og boligsider), Search (filtre), Scoring (prischeck,
                           score ud fra ord, AI-svar), Engine (tjekket), Notifications, Lifecycle, Fetching
    Tests/LettingCoreTests porterede tests mod ../../tests/fixtures/ og motorens tests med en falsk udlejer
  LettingAgent/            den tynde SwiftUI-app
    App/                   indgang, AppModel (kører tjekket), eksempeldata til skærmbilleder
    Design/                farver, skrift (Avenir Next), AI-kuglen, skydere, bundmenu
    Services/              lagring, beskeder, pendling (MapKit), AI (Foundation Models), Letting AI, postnumre og kommuner
    Features/              Boliger, Indsigt, AI, Ansoegninger, Soegning (med kortvælger), Indstillinger, Opsaetning
  catalogue/v1/            det offentlige katalog; kopieres også ind i appen (se catalogue/README.md)
  Resources/dk-areas.json  kopi af worker/public/geo/dk-areas.json (postnumre og omrids)
  Config/                  Info.plist og Base.xcconfig
  Release/                 privatlivspolitik, App Store-tekst, noter til Apple, tjekliste, skærmbilleder
```

## Kør testene

```
cd ios/Core && swift test
```

## Kør appen i simulatoren

Åbn `ios/LettingAgent.xcodeproj` i Xcode 27 og kør skemaet **LettingAgent** på en iPhone-simulator. Eller fra terminalen:

```
cd ios
xcodebuild -project LettingAgent.xcodeproj -scheme LettingAgent \
  -destination 'platform=iOS Simulator,name=iPhone 18 Pro' -derivedDataPath build/DerivedData build
xcrun simctl install booted "build/DerivedData/Build/Products/Debug-iphonesimulator/Letting Agent.app"
xcrun simctl launch booted io.github.ekvn.lettingagent
```

Med `-demo-listings` som startargument viser appen opdigtede boliger ("Udlejer A/B") til skærmbilleder, uden at tjekke eller gemme noget. `-demo-onboarding` viser opsætningen på samme måde.

## Design

- Følger den grønne finans-dashboard-reference: lysegrå side (#F3F4F6), hvide kort med tynd kant og grå fod, og én dybgrøn (#168A4A) til alt valgt eller vigtigt. Det gælder fane, chips, knapper, grafens fremhævede søjle og dens infofelt.
- Det grønne oversigtskort (som referencens "My balance") står øverst på forsiden. Hvide oversigtskort med fod-link står på Indsigt.
- Liquid Glass på det, der svæver over indholdet: bundmenuen, runde knapper, kortets knapper og felter, handlingsbjælken på boligen og indtastningen i AI.
- San Francisco i hele appen, skaleret med tekststørrelse.
- AI-kuglen i grønne toner sidder midt i bundmenuen. Den drejer kun, mens AI eller et tjek arbejder.
- Letting AI vælger altid selv boligerne ud fra spørgsmålet (`LettingCore.Ask`), så svarene kan efterprøves på alle telefoner. Telefonens egen AI skriver kun svaret omkring dem.

Simulatoren kan ikke vise baggrundstjek af sig selv. Kør et i Xcodes debugger med:

```
e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"io.github.ekvn.lettingagent.refresh"]
```

## Rigtig iPhone og TestFlight

Kopiér `Signing.xcconfig.example` til `Signing.xcconfig` (ignoreres af git) og udfyld dit team. Resten står i [`Release/checklist.md`](Release/checklist.md).

## Kendte begrænsninger i første udgave

- Kun udlejere fra kataloget; "følg en hvilken som helst side" kommer senere (D17).
- Brugerfladen er på dansk. Engelsk er forberedt i App Store-teksten, men appens egne tekster er ikke oversat endnu.
- Placeringer på kortet er omtrentlige (postnummer).
- Om offentlig transport giver rejsetider i Danmark, og om telefonens AI læser danske annoncer godt, kan kun afgøres på en rigtig iPhone (OI-2). Appen siger det selv, hvis en transportform ikke giver tider.
