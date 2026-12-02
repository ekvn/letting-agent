# Appens katalog

`v1/catalogue.json` er det offentlige katalog, som iPhone-appen henter ved hvert tjek fra

```
https://raw.githubusercontent.com/ekvn/letting-agent/main/ios/catalogue/v1/catalogue.json
```

Den samme fil kopieres ind i appen ved build og bruges, når den offentlige fil ikke kan hentes eller ikke kan forstås. Kontrakten står i `docs/features/native-ios-rental-app/feature-implementation-plan.md` ("Katalogets kontrakt") og D-3.

Filen er appens egen kopi (spec D16). Den laves ikke ud fra `config/catalog/`, så rettelser til skyens agent aldrig siver ind i appen.

## Sådan retter du en udlejer

1. Ret kilden i `v1/catalogue.json`.
2. Hæv `revision` med 1, og sæt `published` til dagens dato. Appen bruger kun en fil med en højere `revision`.
3. Kør testene, før du pusher til `main`:

   ```
   cd ios/Core && swift test
   ```

   Testene læser filen og tjekker, at alle mønstre og selektorer kan bruges, og at udlejernes fixtures stadig giver de kendte værdier.
4. Push til `main`. Telefonerne tager rettelsen i brug ved deres næste tjek. GitHub gemmer filen i omkring 5 minutter.

## Regler, appen håndhæver

En fil afvises helt (appen beholder den forrige), hvis

- den ikke er gyldig JSON, `schema` ikke er 1, eller `revision` ikke er højere end den nuværende,
- en kilde mangler `id`, `landlord`, `website`, `list.url` eller har en ukendt `type`,
- et regulært udtryk eller en selektor ikke kan bruges, eller er længere end 400 eller 200 tegn,
- en adresse ikke er `https`, eller `list.url` eller `url_template` ligger på et andet domæne end `website`,
- der er mere end 60 kilder.

Ukendte felter ignoreres, så en nyere app kan få flere felter uden at bryde ældre apps. Et brud på formatet får en ny sti, `v2/`, ved siden af `v1/`.

`id` må aldrig ændres for en kilde: det er nøglen til brugernes stjerner, skjul og tavle.

## Felter

Fra revision 2:

- `detail.fields.zip` og `detail.fields.m2`: postnummer og m² fra boligens egen side, til udlejere hvis liste ikke viser dem (Taurus). Ældre apps ignorerer felterne.
- `detail.source: "html"`: mønstrene læser sidens kildekode i stedet for den synlige tekst. Bruges når tallene kun står som data i et script (Balders aconto).
- `list.type: "auto"` med `link_key` (fx `"/lejeboliger/"`): appen finder selv annoncerne ud fra links og gætter oplysningerne ud fra teksten. Bruges til sider, brugeren selv tilføjer, og kan bruges i kataloget, hvis en udlejers side er for uregelmæssig til faste regler.

- `min_interval_minutes`: minimum mellem to tjek af udlejeren fra én telefon. Mindst 15. Heimstaden har 30, fordi siden er tung (ca. 1,4 MB).
- `list.skip_when`: boliger, der springes over, fx p-pladser.
- `list.open_when`: hvornår en annonce er åben for henvendelser.
- `detail`: hvordan boligens egen side læses (`description`, `rent`, `utilities`, `available_from`).

Navne på udlejere står kun i appen, aldrig i App Store-tekst eller -billeder.
