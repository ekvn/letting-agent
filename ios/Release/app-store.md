# App Store-tekster (udkast)

Regler for al tekst og alle billeder her (D-19, D20 og operatørens regel):

- **Ingen udlejernavne** i navn, undertitel, beskrivelse, nøgleord, skærmbilleder eller reklametekst.
- **Ingen løfter om hastighed:** ikke "først", "hurtigst", "med det samme", "i realtid", "hvert minut".
- **Ingen automatisk ansøgning:** appen giver besked; brugeren søger selv.

Tjek hver tekst mod reglerne før indsendelse. Felternes længde er Apples grænser.

## Dansk (primært sprog)

**Navn (højst 30):** Letting Agent – lejebolig
**Undertitel (højst 30):** Besked om nye lejeboliger

**Reklametekst (højst 170):**
Følg danske udlejeres ledige lejeboliger og få besked, når en ny bolig passer til dit budget, dine ønsker og din pendlertid. Gratis, uden konto.

**Beskrivelse:**

Letting Agent holder øje med udlejeres sider med ledige lejeboliger i Danmark og giver dig besked, når en ny bolig passer til dig.

SÅDAN VIRKER DET
• Vælg områder, budget og størrelse.
• Skriv dine ønsker – fx altan, elevator eller ikke stueetage.
• Angiv dit arbejde eller studie og hvordan du kommer frem.
• Vælg de udlejere, du vil følge.

Appen tjekker, når telefonen tillader det, og hver gang du åbner den.

HVER BOLIG VISES MED
• Husleje, aconto, størrelse og indflytning
• Pendlertid til dit sted
• En vurdering af, hvor godt den passer til dine ønsker, med ✓ og "ikke nævnt" per ønske
• Et prischeck mod de boliger i området, appen har set
• Hvornår boligen blev fundet

SPØRG AI
Skriv med dine egne ord – "2 vær. med altan under 15.000 på Nørrebro" – og få de boliger, der passer, med et kort svar fra telefonens egen AI. Gem spørgsmålet som din søgning med ét tryk.

VÆLG OMRÅDER PÅ KORTET
Tryk på kommuner eller postnumre, eller tegn dit område med en finger. Kortet viser altid, hvor du søger.

INDSIGT
Grafer over nye boliger, pris pr. m² i dine områder, husleje mod dit budget og hvor dine ansøgninger står.

DU SØGER SELV
Appen søger aldrig for dig. Tryk på boligen for at åbne annoncen hos udlejeren. Følg dine ansøgninger på en tavle – søgt, fremvisning, tilbud og afslag – og læg fremvisninger i kalenderen.

DINE DATA BLIVER PÅ TELEFONEN
Ingen konto, ingen reklamer og ingen måling. Telefonens indbyggede AI vurderer boligerne på telefonen. Stille timer samler beskeder til én besked om morgenen, og "Jeg har fundet en bolig" sætter alt på pause.

**Nøgleord (højst 100, kommasepareret, uden mellemrum):**
lejebolig,lejlighed,bolig,leje,udlejning,boligsøgning,københavn,aarhus,ledig,husleje,pendling

**Hvad er nyt (1.0):** Første udgave.

**Kategori:** Livsstil (sekundær: Hjælpeværktøjer)
**Aldersgrænse:** 4+
**Pris:** Gratis
**Tilgængelighed:** Danmark (første udgave)
**Support-URL:** [fx https://github.com/ekvn/letting-agent]
**Privatlivspolitik-URL:** [offentlig adresse for privacy-policy.md]

## English (sekundært sprog)

**Name:** Letting Agent – Rentals DK
**Subtitle:** Alerts for new rental homes
**Promotional text:** Follow Danish landlords' available rental homes and get a notification when a new one fits your budget, wishes and commute. Free, no account.

**Description:** Letting Agent watches landlords' pages of available rental homes in Denmark and notifies you when a new home fits you. Choose areas, budget and size; add wishes such as a balcony or a lift; set your work or study place and how you travel; pick the landlords to follow. Each home shows rent, utilities, size, move-in date, commute time, a rating against your wishes and a price check against the homes the app has seen in the area. You apply yourself on the landlord's site — the app never applies for you. Track your applications on a board and add viewings to your calendar. No account, no ads, no analytics; your data stays on your phone.

**Keywords:** rental,apartment,flat,housing,rent,copenhagen,denmark,lettings,commute

## Skærmbilleder

Tages i simulatoren med eksempeldata, så ingen rigtige udlejere eller adresser vises:

```
xcrun simctl launch --terminate-running-process <iPhone 18 Pro Max> io.github.ekvn.lettingagent -demo-listings
```

Eksempeldata bruger "Udlejer A" og "Udlejer B" og opdigtede adresser (Fiktivvej, Eksempelgade …). Kræves: 6,9" (1320 × 2868). Forslag til rækkefølge og overskrifter (uden løfter om hastighed):

1. Boliger – "Nye lejeboliger, der passer til dig"
2. Boligen – "AI-vurdering og prischeck"
3. Spørg AI – "Spørg med dine egne ord"
4. Indsigt – "Se markedet i dine områder"
5. Søgning – "Vælg områder på kortet"

Eksempeldata har ingen fotos (der må ikke bruges udlejernes billeder); kortene viser en neutral flade i stedet. Overvej egne, licensfri boligfotos til de endelige skærmbilleder.

Udkast ligger i `ios/Release/screenshots/`.
