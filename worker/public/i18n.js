"use strict";
// Dashboard language: Danish (the source text) or English. The UI is written in Danish;
// tr() looks a string up here and returns the English text when English is chosen.
// Anything not listed stays Danish. Landlords' text, listing data and the user's own
// application text are never translated (elements with translate="no" are skipped).

const I18N_LANGS = ["da", "en"];
const LANG = (() => {
  try {
    const saved = localStorage.getItem("bolig-lang");
    if (I18N_LANGS.includes(saved)) return saved;
  } catch { /* per-viewer convenience only */ }
  return /^da\b/i.test(navigator.language || "") ? "da" : "en";
})();
const LOCALE = LANG === "da" ? "da-DK" : "en-GB";
document.documentElement.lang = LANG;

function setLang(lang) {
  try { localStorage.setItem("bolig-lang", lang); } catch { /* ignore */ }
  location.reload();
}

const EN = {
  // name
  "Lejebolig agent": "Letting Agent",
  "Lejebolig agent – log ind": "Letting Agent – sign in",
  // login
  "Adgangskode": "Password", "Log ind": "Sign in", "Log ind for at se dashboardet.": "Sign in to see the dashboard.",
  "Forkert adgangskode.": "Wrong password.", "For mange forsøg. Prøv igen om 15 minutter.": "Too many attempts. Try again in 15 minutes.",
  "DASHBOARD_PASSWORD er ikke sat på Workeren.": "DASHBOARD_PASSWORD is not set on the Worker.", "Skriv adgangskoden.": "Enter the password.",
  // header, tabs, modes
  "Tilstand": "Mode", "Live": "Live", "Demo": "Demo", "Test": "Test", "Sprog": "Language",
  "Dine rigtige data": "Your real data", "Eksempeldata, intet sendes": "Example data, nothing is sent", "Sandkasse til systemtjek": "Sandbox for system check",
  "Slår hele agenten til og fra: tjek af hjemmesider, ansøgninger og push": "Turns the whole agent on and off: checking websites, applications and pushes",
  "Støt projektet": "Support the project", "Aktiv": "Active", "Slået fra": "Off", "Log ud": "Sign out",
  "Oversigt": "Overview", "Boliger": "Listings", "Kriterier": "Criteria", "Ansøger": "Applicant", "Tekst": "Text",
  "Hjemmesider": "Websites", "Ændringslog": "Change log", "Systemtjek": "System check",
  "Demo · eksempeldata. ": "Demo · example data. ", "Offentlig demo · eksempeldata. ": "Public demo · example data. ",
  "Testtilstand · sandkasse. ": "Test mode · sandbox. ",
  "Intet her er rigtigt, og intet sendes. Ændringer gemmes kun i demodatabasen.": "Nothing here is real, and nothing is sent. Changes are saved in the demo database only.",
  "Alt her er opdigtet og lavet af den rigtige agent med falske udlejersider. Intet kan ændres, og intet sendes.": "Everything here is made up and was produced by the real agent with fake landlord pages. Nothing can be changed, and nothing is sent.",
  "Ingen rigtige data: testdatabasen, en syntetisk profil og Workerens egen testformular.": "No real data: the test database, a synthetic profile and the Worker's own test form.",
  "Lav nye demodata": "Make new demo data", "Offentligt demolink": "Public demo link", "Åbn Systemtjek": "Open system check",
  "Lav nye demodata? Demodatabasen tømmes og fyldes igen af den rigtige agent med opdigtede boliger (tager 1–3 minutter i GitHub Actions). Dine rigtige data røres ikke.": "Make new demo data? The demo database is emptied and refilled by the real agent with made-up listings (takes 1–3 minutes in GitHub Actions). Your real data is not touched.",
  "Demodata laves nu. Siden opdateres om lidt.": "Demo data is being made. The page updates shortly.", "Kunne ikke starte": "Could not start",
  "Slå Lejebolig agent fra? Agenten holder op med at tjekke hjemmesiderne, og der sendes hverken ansøgninger eller push.": "Turn off Letting Agent? It stops checking the websites, and no applications or pushes are sent.",
  "Lejebolig agent er slået til": "Letting Agent is on", "Lejebolig agent er slået fra": "Letting Agent is off",
  // overview
  "Søgt": "Applied", "Ville søge": "Would apply", "Søg selv": "Apply yourself", "Fremvisninger": "Viewings", "Afslag": "Rejections",
  "Ledige nu": "Open now", "prøvekørsel": "dry run", "kun push": "push only", "på aktive hjemmesider": "on active websites",
  "Kommende fremvisninger": "Upcoming viewings", "Ingen bookede fremvisninger.": "No booked viewings.",
  "booket": "booked", "sendes": "pending", "sender": "sends", "slået fra": "off",
  "Pr. uge": "Per week", "Score-fordeling": "Score distribution", "Tid fra opdagelse til ansøgning/push": "Time from detection to application/push",
  "Pr. hjemmeside": "Per website", "Seneste hændelser": "Latest events", "Ingen målinger endnu.": "No measurements yet.",
  "Sprunget over": "Skipped", "Fejl": "Error", "Afslag fra udlejer": "Rejected by landlord", "Kørsler": "Runs",
  "Tid": "Time", "Hjemmeside": "Website", "Bolig": "Listing", "Hændelse": "Event",
  // outcomes and landlord answers
  "Ville søge (prøvekørsel)": "Would apply (dry run)", "Opfylder ikke krav": "Fails requirements", "Lav score": "Low score",
  "Stoppet": "Stopped", "Ikke sendt": "Not sent", "Afsendelse fejlede": "Sending failed",
  "Søgt manuelt": "Applied manually", "Fremvisning": "Viewing", "Tilbud": "Offer", "Takket nej": "Declined",
  // listings
  "Vis": "Show", "Alle": "All", "Søgt, ville søge og søg selv": "Applied, would apply and apply yourself",
  "Opdaget": "Detected", "Område": "Area", "Pris i alt": "Total rent", "Vær.": "Rooms", "Score": "Score", "Resultat": "Result",
  "Udlejers svar": "Landlord's answer", "Detaljer": "Details", "Ingen boliger her endnu.": "No listings here yet.", "Status gemt": "Status saved",
  // criteria
  "Faste krav": "Fixed requirements", "Tjekkes først. Opfylder en bolig dem ikke, springes den over, og LLM'en bliver ikke spurgt.": "Checked first. A listing that doesn't meet them is skipped, and the LLM is not asked.",
  "Postnumre (komma, fx 1000-1499, 2100)": "Postcodes (comma, e.g. 1000-1499, 2100)", "Områdenavne (komma)": "Area names (comma)",
  "Min. m²": "Min. m²", "Maks. m²": "Max. m²", "Min. værelser": "Min. rooms", "Maks. værelser": "Max. rooms",
  "Maks. husleje i alt inkl. aconto (kr./md.)": "Max. total rent incl. utilities (DKK/month)", "Maks. husleje uden aconto (kr./md., valgfri)": "Max. rent excl. utilities (DKK/month, optional)",
  "Maks. ansøgninger pr. døgn": "Max. applications per day",
  "Gem kriterier": "Save criteria",
  // LLM scoring
  "LLM-vurdering": "LLM assessment", "1. Bløde ønsker": "1. Soft wishes", "2. Det må LLM'en se": "2. What the LLM may see", "3. Hvornår agenten søger": "3. When the agent applies",
  "Skal": "Must", "Vigtigt": "Important", "Gerne": "Nice to have", "Undgå": "Avoid", "Vægt": "Weight", "Ønske": "Wish",
  "opfyldes den klart ikke, højst 30 point": "if clearly not met, at most 30 points", "trækker meget": "counts a lot", "et lille plus": "a small plus",
  "har boligen det, trækker det meget ned": "if the listing has it, the score drops a lot",
  "Det, du gerne vil have, men som ikke kan tjekkes som et tal. LLM'en (en sprogmodel, fx Gemini) giver hver bolig en score fra 0 til 100 ud fra dem. Vægt: ": "What you want but can't check as a number. The LLM (a language model such as Gemini) gives each listing a score from 0 to 100 based on these. Weight: ",
  "Ingen ønsker endnu. Uden ønsker har LLM'en intet at vurdere ud fra, så tilføj mindst ét.": "No wishes yet. Without wishes the LLM has nothing to judge against, so add at least one.",
  "Tilføj ønske": "Add wish", "Forslag (klik for at tilføje):": "Suggestions (click to add):", "fx Altan mod syd": "e.g. South-facing balcony",
  "Din fritekst er delt op i punkter med en gættet vægt. Tjek dem, og gem.": "Your free text was split into items with a guessed weight. Check them, then save.",
  "Ældre herskabelig ejendom (før 1940)": "Older period building (before 1940)", "Højt til loft": "High ceilings", "Stuk, paneler og gamle trægulve": "Stucco, panelling and old wooden floors",
  "Nyere byggeri (efter 2000)": "Newer building (after 2000)", "God stand eller nyistandsat": "Good condition or newly renovated", "Altan eller terrasse": "Balcony or terrace",
  "Elevator": "Lift", "Lys lejlighed": "Bright flat", "Stille gade eller mod gården": "Quiet street or facing the courtyard", "Opvaskemaskine": "Dishwasher",
  "Vaskemaskine i lejligheden": "Washing machine in the flat", "Tæt på metro eller S-tog": "Close to metro or S-train", "Tæt på park eller grønt område": "Close to a park or green area",
  "Stueetage": "Ground floor", "Tidsbegrænset lejekontrakt": "Fixed-term lease", "Trafikeret gade": "Busy street", "Kælderlejlighed": "Basement flat",
  "Kun fakta om boligen. Dit navn, din kontaktinfo og din ansøgningstekst sendes aldrig til LLM'en. Færre felter giver mindre at tage fejl af. Beskrivelsen er den vigtigste.": "Only facts about the listing. Your name, contact details and application text are never sent to the LLM. Fewer fields leave less to get wrong. The description matters most.",
  "Annoncens beskrivelse": "Listing description", "den vigtigste kilde til stil, stand og beliggenhed": "the main source on style, condition and location",
  "Titel": "Title", "Adresse og etage": "Address and floor", "fx “st. tv.” afslører stueetage": "e.g. “st. tv.” reveals a ground floor",
  "Postnummer og by": "Postcode and city", "m² og værelser": "m² and rooms", "Husleje og aconto": "Rent and utilities", "Pris pr. m²": "Price per m²",
  "beregnet; hjælper med at vurdere, om prisen er rimelig": "computed; helps judge whether the price is fair", "Ledig fra": "Available from",
  "Byggeår og energimærke": "Year built and energy label", "godt til “ældre ejendom” og “nyere byggeri”": "good for “older building” and “newer building”",
  "Faciliteter": "Facilities", "altan, elevator, vaskemaskine … når udlejer oplyser dem": "balcony, lift, washing machine … when the landlord lists them",
  "Vilkår": "Terms", "fx tidsbegrænset kontrakt": "e.g. fixed-term lease", "Depositum": "Deposit", "Husdyr tilladt": "Pets allowed",
  "kun relevant, hvis du har dyr": "only relevant if you have pets", "Udlejer": "Landlord", "Anbefalet": "Recommended",
  "Søg automatisk fra score": "Apply automatically from score", "Push fra score": "Push from score",
  "springes over": "skipped", "push: søg selv": "push: apply yourself", "søges automatisk": "applied automatically",
  "Sådan ser LLM'en en bolig (forhåndsvisning)": "How the LLM sees a listing (preview)",
  "Med den nyeste bolig i oversigten. Beskrivelsen hentes fra annoncesiden, når agenten kører.": "Using the newest listing in the overview. The description is fetched from the listing page when the agent runs.",
  "Gem LLM-vurdering": "Save LLM assessment",
  // applicant
  "Navn": "Name", "E-mail": "Email", "Telefon": "Phone", "Fødselsdato": "Date of birth", "Voksne i husstanden": "Adults in the household",
  "Børn i husstanden": "Children in the household", "Husstand (CEJ)": "Household (CEJ)", "Enkeltperson": "Single", "Par": "Couple", "Familie": "Family", "Gruppe": "Group",
  "Beskæftigelse (CEJ)": "Occupation (CEJ)", "I arbejde": "Employed", "Studerende": "Student", "Ledig": "Unemployed", "Pensioneret": "Retired",
  "Hjemmeboende børn": "Children living at home", "Kæledyr": "Pets", "Søger delebolig": "Looking for a shared home", "Søger parkering": "Looking for parking",
  "Overtagelsesdato: brug altid datoen i annoncen": "Move-in date: always use the date in the listing", "…ellers tidligst denne dato": "…otherwise this date at the earliest",
  "Fremvisningstidspunkt (Kereby)": "Viewing time (Kereby)",
  "Bekræftelser agenten må give på dine vegne (Kereby). Et spørgsmål, der ikke er slået til her, stopper agenten med en push.": "Confirmations the agent may give on your behalf (Kereby). A question not enabled here stops the agent with a push.",
  "Jeg er ikke registreret i RKI": "I am not registered in RKI (bad-debt register)", "Kan overtage på datoen udlejer angiver": "Can move in on the landlord's date",
  "Jeg har ingen kæledyr": "I have no pets", "Højst det antal personer, udlejer angiver (tjekkes mod voksne + børn)": "At most the number of people the landlord allows (checked against adults + children)",
  "Gem ansøger": "Save applicant",
  // message templates
  "Ansøgningstekst": "Application text", "Pladsholdere: ": "Placeholders: ", " LLM'en ændrer aldrig teksten.": " The LLM never changes the text.",
  "Forhåndsvisning": "Preview", "Med boligen": "With the listing", "tegn": "characters", "for lang til": "too long for",
  "Du kan have flere tekster, fx en kort til udlejere med tegngrænse eller en til større lejligheder. Agenten vælger skabelon ud fra reglerne, og LLM'en skriver aldrig teksten.": "You can have several texts, e.g. a short one for landlords with a character limit or one for larger flats. The agent picks a template by the rules, and the LLM never writes the text.",
  "+ Ny skabelon": "+ New template", " · standard": " · default", "(uden navn)": "(no name)", "Navn på skabelonen": "Template name",
  "Standardteksten bruges, når ingen anden skabelons regel passer.": "The default text is used when no other template's rule matches.",
  "Bruges når": "Used when", "Alle udfyldte betingelser skal passe. Skabelonerne prøves i rækkefølge fra venstre; ellers bruges standard.": "All filled-in conditions must match. Templates are tried from left to right; otherwise the default is used.",
  "Postnumre (komma)": "Postcodes (comma)", "fx 2100, 1000-1499": "e.g. 2100, 1000-1499", "Fjern skabelon": "Remove template", "Fjern skabelonen?": "Remove the template?",
  "Hvilken tekst får de seneste boliger?": "Which text do the latest listings get?", "Gem tekster": "Save texts",
  // sources
  "Hjemmeside": "Website", "Afsendelse": "Sending", "Ledige": "Open", "Hentes": "Fetched", "Rediger": "Edit", "Send for alvor": "Send for real",
  "hvert minut": "every minute", "hvert 5. min": "every 5 min", "hvert 5. minut (tunge sider)": "every 5 minutes (heavy pages)",
  "Prøvekørsel for alle (intet sendes)": "Dry run for all (nothing is sent)", "Tilføj hjemmeside": "Add website", "LLM-forslag": "LLM proposal",
  "Agenten læser annoncesiden før hver afsendelse og stopper med en push, hvis der er captcha, eller formularen har ændret sig.": "The agent reads the listing page before every submission and stops with a push if there is a captcha or the form has changed.",
  "sender ikke selv (kun push)": "does not send by itself (push only)", "mangler formularens CSS-selector": "the form's CSS selector is missing",
  "mangler felter at udfylde": "no fields to fill in", "mangler formularens id (form_id)": "the form's id (form_id) is missing",
  "Slå prøvekørsel fra? Hjemmesider med “Send for alvor” kan så sende rigtige ansøgninger.": "Turn off dry run? Websites with “Send for real” can then send real applications.",
  "Almindelig HTML-formular": "Plain HTML form", "Contact Form 7 (WordPress)": "Contact Form 7 (WordPress)", "boligio (som CEJ)": "boligio (like CEJ)",
  "Jorato-fremvisning (som Kereby)": "Jorato viewing (like Kereby)",
  // add a site / editor
  "Indsæt adressen på udlejerens side med ledige boliger. Agenten henter siden én gang, finder annoncerne, bygger adapteren og tester den. Du godkender den bagefter. Du kan også indsætte en adapter (JSON) eller udfylde felterne selv.": "Paste the address of the landlord's page with available listings. The agent fetches the page once, finds the listings, builds the adapter and tests it. You approve it afterwards. You can also paste an adapter (JSON) or fill in the fields yourself.",
  "Adresse på udlejerens side": "Address of the landlord's page", "Byg automatisk": "Build automatically", "Udfyld selv": "Fill in yourself", "Luk": "Close",
  "Indsæt en adresse, fx https://udlejer.dk/ledige-boliger": "Paste an address, e.g. https://landlord.dk/available-homes",
  "Starter en kørsel i GitHub Actions…": "Starting a run in GitHub Actions…", "Henter siden og finder annoncekortene…": "Fetching the page and finding the listing cards…",
  "LLM'en foreslår felterne, og forslaget testes mod siden…": "The LLM proposes the fields, and the proposal is tested against the page…",
  "Læser en annonceside og formularen…": "Reading a listing page and the form…", "Udfyld selv i stedet": "Fill in yourself instead",
  "Det tog for lang tid. Se kørslen 'suggest' på GitHub.": "That took too long. See the 'suggest' run on GitHub.",
  "Ny hjemmeside": "New website", "Tjek felterne og testresultatet nedenfor, og gem kun hvis annoncerne ser rigtige ud.": "Check the fields and the test result below, and save only if the listings look right.",
  "Fra en annonceside: ": "From a listing page: ",
  "1. Grundoplysninger": "1. Basics", "2. Annoncer på listen": "2. Listings on the list page", "3. Annoncesiden": "3. The listing page", "4. Ansøgning": "4. Application",
  "Id (små bogstaver, uden mellemrum)": "Id (lowercase, no spaces)", "Side med ledige boliger": "Page with available listings", "Kun postnumre": "Only postcodes",
  "fx 1000-2999 (tom = alle)": "e.g. 1000-2999 (empty = all)", "Siden er": "The page is", "HTML-kort": "HTML cards", "JSON": "JSON",
  "Et kort pr. bolig (CSS-selector)": "One card per listing (CSS selector)", "Ledig når status er": "Open when status is", "fx available (tom = alle er ledige)": "e.g. available (empty = all are open)",
  "JSON: sti til listen": "JSON: path to the list", "JSON: format": "JSON: format", "JSON: link-skabelon": "JSON: link template", "Remix (deferred)": "Remix (deferred)",
  "Felt": "Field", "Læses fra": "Read from", "Selector": "Selector", "Attribut": "Attribute", "JSON-sti": "JSON path", "Regex (1 gruppe)": "Regex (1 group)",
  "– bruges ikke": "– not used", "attribut på kortet": "attribute on the card", "kortets tekst": "the card's text", "attribut på element i kortet": "attribute on an element in the card",
  "tekst i element i kortet": "text of an element in the card", "JSON-sti ": "JSON path ",
  "Id (stabil)": "Id (stable)", "Link til boligen": "Link to the listing", "Adresse": "Address", "Postnr.": "Postcode", "By": "City", "Husleje": "Rent", "Værelser": "Rooms",
  "Status": "Status", "Status-detalje": "Status detail", "Billeder": "Images",
  "Læses som": "Read as", "Sidens tekst + regex": "Page text + regex", "JSON i siden (avanceret)": "JSON in the page (advanced)", "Kun inden for (selector)": "Only within (selector)",
  "fx main (tom = hele siden)": "e.g. main (empty = whole page)", "Fjern før læsning": "Remove before reading", "fx .contact-person (fjernes, før LLM'en ser siden)": "e.g. .contact-person (removed before the LLM sees the page)",
  "Beskrivelse": "Description", "Aconto (én regex pr. linje, lægges sammen)": "Utilities (one regex per line, added up)", "Ledig fra (dato)": "Available from (date)", "– læses ikke": "– not read",
  "Når en bolig matcher": "When a listing matches", "Kun push (du søger selv)": "Push only (you apply)", "Udfyld og send formularen": "Fill in and send the form",
  "LLM foreslår felter (kun prøvekørsel)": "LLM proposes fields (dry run only)", "Formulartype": "Form type", "Formularen (CSS-selector)": "The form (CSS selector)",
  "Maks. tegn i teksten": "Max. characters in the text", "tom = ingen grænse": "empty = no limit", "Begrundelse (kun push)": "Reason (push only)",
  "Vises i pushen, fx: formularen har captcha": "Shown in the push, e.g.: the form has a captcha", "Formularfelt": "Form field", "Udfyldes med": "Filled with",
  "Fast værdi": "Fixed value", "Tilføj felt": "Add field", "Din ansøgningstekst": "Your application text", "Antal voksne": "Number of adults", "Antal børn": "Number of children",
  "Overtagelsesdato": "Move-in date", "Annoncens id": "Listing id", "Annoncens adresse": "Listing address",
  "“Udfyld og send formularen” kræver formularens CSS-selector og mindst ét felt. Rigtig afsendelse kræver derudover “Send for alvor” i tabellen ovenfor. Har siden captcha (fx reCAPTCHA), stopper agenten altid før afsendelse og sender en push i stedet; vælg så “Kun push”.": "“Fill in and send the form” needs the form's CSS selector and at least one field. Real sending also needs “Send for real” in the table above. If the page has a captcha (e.g. reCAPTCHA), the agent always stops before sending and pushes instead; then choose “Push only”.",
  "Avanceret: adapteren som JSON": "Advanced: the adapter as JSON", "Adapter (JSON)": "Adapter (JSON)", "Brug JSON": "Use JSON",
  "Godkend og gem": "Approve and save", "Gem": "Save", "Fjern": "Remove", "Henter siden én gang…": "Fetching the page once…", "Alle felter fundet.": "All fields found.",
  "Søg selv via linket.": "Apply yourself via the link.", "CSS-selector": "CSS selector",
  // suggested sites
  "Vælg fra forslag": "Choose from suggestions", "Forslag til hjemmesider": "Suggested websites", "Land": "Country", "Andet land": "Other country",
  "Vælg de hjemmesider, du vil følge": "Choose the websites you want to follow",
  "Der er ingen hjemmesider endnu. Vælg dit land og tilføj forslag med ét klik, eller tilføj en hvilken som helst side fra dens adresse.": "There are no websites yet. Choose your country and add suggestions with one click, or add any site from its address.",
  "Der er ingen forslag for dette land endnu. Tilføj en side fra dens adresse med “Tilføj hjemmeside”: agenten bygger adapteren og tester den. Forslag til et nyt land kan bidrages i repoet (config/catalog/).": "There are no suggestions for this country yet. Add a site from its address with “Add website”: the agent builds the adapter and tests it. Suggestions for a new country can be contributed to the repository (config/catalog/).",
  "kan søge automatisk": "can apply automatically", "tilføjet": "added", "Tilføj": "Add",
  "Tilføjet. Den tjekkes fra næste minut, men der sendes ingen ansøgninger, før du slår “Send for alvor” til.": "Added. It is checked from the next minute, but no applications are sent until you turn on “Send for real”.",
  // history
  "Profil": "Profile", "Ingen ændringer endnu.": "No changes yet.", "aktiv": "active", "Gendan": "Restore",
  // saving
  "Ikke gemt – se fejlene": "Not saved – see the errors", "Profilen": "The profile", "Teksten": "The text",
  // system check
  "Integrationer": "Integrations", "Mock": "Mock", "Rigtige integrationer": "Real integrations",
  "Mock: regelbaseret score i stedet for LLM, og push skrives kun i GitHub-loggen. Koster intet.": "Mock: rule-based score instead of the LLM, and pushes are only written to the GitHub log. Costs nothing.",
  "Rigtige integrationer: ét rigtigt Gemini-kald på testannoncen og en rigtig push med [TEST] i titlen. Stadig kun syntetiske data og Workerens egen testformular.": "Real integrations: one real Gemini call on the test listing and a real push with [TEST] in the title. Still only synthetic data and the Worker's own test form.",
  "Tjekker hver integration for sig og kører derefter hele kæden fra annonce til afsendt formular gennem GitHub Actions, mod Workerens egen sandkasse. Ingen udlejer kontaktes, og dine rigtige data røres ikke.": "Checks each integration on its own, then runs the whole chain from listing to submitted form through GitHub Actions against the Worker's own sandbox. No landlord is contacted, and your real data is not touched.",
  "1. Worker-tjek": "1. Worker checks", "Database, KV, hjemmesiderne (kun læsning), GitHub og agent-API. Med rigtige integrationer også en push.": "Database, KV, the websites (read only), GitHub and the agent API. With real integrations also a push.",
  "Kør Worker-tjek": "Run Worker checks", "Kører Worker-tjek…": "Running Worker checks…", "Worker-tjek": "Worker checks",
  "2. Hele kæden": "2. The whole chain", "Starter apply-workflowet med en testannonce. Det tager typisk 1–2 minutter, mest opstart af GitHub-runneren.": "Starts the apply workflow with a test listing. It usually takes 1–2 minutes, mostly starting the GitHub runner.",
  "Start testkørsel": "Start test run", "Seneste testkørsler": "Latest test runs", "Ingen endnu.": "None yet.", "fejl": "error", "startet": "started",
  "Startet fra Workeren": "Started from the Worker", "GitHub Actions": "GitHub Actions", "venter på runneren": "waiting for the runner", "ikke startet": "not started",
  " Åbn kørslen": " Open the run", "Agenten startede": "Agent started", "Ansøgning forberedt": "Application prepared",
  "Formular sendt": "Form sent", "Push": "Push", "Claim (dedup + døgnloft)": "Claim (dedup + daily limit)", "Sandkassen modtog formularen": "The sandbox received the form",
  "kun skrevet i GitHub-loggen (mock)": "only written to the GitHub log (mock)", "sendt med [TEST] i titlen; tjek telefonen": "sent with [TEST] in the title; check your phone",
  " · regelbaseret (mock)": " · rule-based (mock)", " · LLM (Gemini)": " · LLM (Gemini)",
  "vælg mindst én ting, LLM'en må se": "choose at least one thing the LLM may see",
  // notifications tab
  "Notifikationer": "Notifications", "Nye boliger": "New listings", "Agentens beslutninger": "The agent's decisions",
  "Få en push i ntfy-appen, når en ny bolig dukker op, der passer til mindst én regel. Det kommer typisk inden for et minut, uanset om agenten søger boligen. Udfylder du intet i en regel, får du push for alle nye boliger.":
    "Get a push in the ntfy app when a new listing appears that matches at least one rule. It usually arrives within a minute, whether or not the agent applies. A rule with nothing filled in gives a push for every new listing.",
  "Ingen regler endnu, så du får ingen push for nye boliger. Tilføj en regel nedenfor.": "No rules yet, so you get no push for new listings. Add a rule below.",
  "Tilføj:": "Add:", "Alle nye boliger": "All new listings", "Kun Frederiksberg": "Frederiksberg only", "Tom regel": "Empty rule",
  "Navn, fx Frederiksberg under 15.000": "Name, e.g. Frederiksberg under 15,000", "Navn på reglen": "Rule name", "Fjern regel": "Remove rule", "Fjern reglen?": "Remove the rule?",
  "Alle hjemmesider, du følger": "All websites you follow", "· slået fra": "· turned off",
  "Postnumre (komma, fx 1800-2000, 2100)": "Postcodes (comma, e.g. 1800-2000, 2100)", "Områdenavne (komma, fx Frederiksberg)": "Area names (comma, e.g. Frederiksberg)",
  "Husleje (kr./md.)": "Rent (DKK/month)", "fra": "from", "til": "to", "Fra": "From", "Til": "To",
  "Hvilke af de seneste boliger ville have givet push?": "Which of the latest listings would have given a push?",
  "ingen push": "no push", "uden navn": "unnamed", "Højst 20 regler": "At most 20 rules",
  "Husleje er prisen på hjemmesidens liste uden aconto. Mangler en værdi (fx husleje), tæller den som opfyldt. Slår du Aktiv fra øverst, stopper disse push også. Dukker mange nye boliger op på én gang, sendes kun en advarsel.": "Rent is the price on the website's list, without utilities. A missing value (e.g. rent) counts as met. Turning off Active at the top stops these pushes too. If many new listings appear at once, only a warning is sent.",
  "Gem regler": "Save rules", "Send testbesked": "Send test message", "Testbeskeden kan kun sendes i Live-tilstand.": "The test message can only be sent in Live mode.",
  "Testbesked sendt. Tjek ntfy-appen.": "Test message sent. Check the ntfy app.", "Testbeskeden blev ikke sendt": "The test message was not sent",
  "testbeskeden kan kun sendes i Live-tilstand": "the test message can only be sent in Live mode", "NTFY_TOPIC er ikke sat som secret på Workeren": "NTFY_TOPIC is not set as a secret on the Worker",
  "Når agenten har vurderet en bolig, kan den også sende en push.": "When the agent has assessed a listing, it can also send a push.",
  "Push for boliger, der ikke opfylder de faste krav": "Push for listings that don't meet the fixed requirements",
  "Sendes altid": "Always sent",
  "En push, når du skal søge selv, når agenten har søgt eller ville have søgt (prøvekørsel), når en ansøgning ikke blev sendt, og når agenten stoppede (fx ved en captcha) eller fejlede. De kan ikke slås fra, så du altid ved, hvad agenten har gjort.": "A push when you need to apply yourself, when the agent has applied or would have applied (dry run), when an application was not sent, and when the agent stopped (e.g. at a captcha) or failed. They cannot be turned off, so you always know what the agent has done.",
  "Push ved lav score slås til og fra under": "The low-score push is turned on and off under", "Push ved lav score, fra score": "Push on low score, from score",
};

// Strings with numbers or names in them.
const EN_PATTERNS = [
  [/^fx (.+)$/, "e.g. $1"],
  [/^(\d+) ledige$/, "$1 open"],
  [/^(\d+) fejl i træk$/, "$1 failures in a row"],
  [/^uge (\d+)$/, "week $1"],
  [/^(\d+) automatisk · (\d+) manuelt$/, "$1 automatic · $2 manual"],
  [/^Tilbud (\d+) · Takket nej (\d+) · Sprunget over (\d+) · Fejl (\d+)$/, "Offers $1 · Declined $2 · Skipped $3 · Errors $4"],
  [/^Median (\d+) sek\. over (\d+) kørsler\.$/, "Median $1 s over $2 runs."],
  [/^(\d+) sek\. efter opdagelse$/, "$1 s after detection"],
  [/^(\d+) sek\. fra opdagelse$/, "$1 s from detection"],
  [/^(\d+) sek\. efter start(.*)$/, (m, a, b) => `${a} s after start${tr(b)}`],
  [/^Gemt \(version (\d+)\)$/, "Saved (version $1)"],
  [/^Gendannet som v(\d+)$/, "Restored as v$1"],
  [/^Rediger (.+)$/, "Edit $1"],
  [/^Fjern (.+)\?$/, "Remove $1?"],
  [/^Fjern (.+)$/, "Remove $1"],
  [/^Fandt (\d+) boliger \((\d+) ledige\)\.$/, "Found $1 listings ($2 open)."],
  [/^Forslag bygget automatisk \(kvalitet (\d+) %\)\. $/, "Proposal built automatically (quality $1 %). "],
  [/^Tillad rigtige ansøgninger til (.+)\? \(Prøvekørsel skal også være slået fra nedenfor\.\)$/, "Allow real applications to $1? (Dry run must also be off below.)"],
  [/^Gå tilbage til (.+) v(\d+)\?$/, (m, what, v) => `Go back to ${tr(what)} v${v}?`],
  [/^Kunne ikke bygge adapteren: (.*)$/s, "Could not build the adapter: $1"],
  [/^Kunne ikke hente data: (.*)$/s, "Could not load data: $1"],
  [/^Ugyldig JSON: (.*)$/s, "Invalid JSON: $1"],
  [/^ufuldstændig: (.+)$/, (m, why) => `incomplete: ${tr(why)}`],
  [/^(\d+) maks\. (\d+)$/, "$1 max. $2"],
  [/^(\d+)–(\d+): springes over uden push\. $/, "$1–$2: skipped without a push. "],
  [/^(\d+)–(\d+): push “Lav score”, du kan søge selv\. $/, "$1–$2: “Low score” push, you can apply yourself. "],
  [/^(\d+)–100: søges automatisk \(kun på hjemmesider med “Send for alvor”, og når prøvekørsel er slået fra; ellers får du en push med udkastet\)\.$/, "$1–100: applied automatically (only on websites with “Send for real”, and when dry run is off; otherwise you get a push with the draft)."],
  [/^(.+) er ikke gemt i dashboardet endnu\. Indtil du gemmer her, bruger agenten hjemmesiderne fra repoet \(config\/sources\)\.$/, (m, w) => `${tr(w)} is not saved in the dashboard yet. Until you save here, the agent uses the websites from the repository (config/sources).`],
  [/^(.+) er ikke gemt i dashboardet endnu\. Indtil du gemmer her, bruger agenten GitHub-secrets \(PROFILE_YAML\/MESSAGE_MD\)\.$/, (m, w) => `${tr(w)} is not saved in the dashboard yet. Until you save here, the agent uses the GitHub secrets (PROFILE_YAML/MESSAGE_MD).`],
  [/^(.+) findes ikke i (demo|test)databasen endnu\. (.*)$/, (m, w, db, rest) => `${tr(w)} is not in the ${db} database yet. ${rest.startsWith("Lav") ? "Make new demo data from the banner at the top." : "It is added on the first test run in System check."}`],
  [/^(.+) \(kun (demo|test)\)$/, (m, a, b) => `${tr(a)} (${b} only)`],
  [/^status (\w+)$/, "status $1"],
  [/^(.+) · (mock|rigtige integrationer)$/, (m, a, b) => `${a} · ${b === "mock" ? "mock" : "real integrations"}`],
  [/^(.+) \((\d+) sek\.\)$/, (m, a, n) => `${tr(a)} (${n} s)`],
  [/^(\d+) af de seneste (\d+) boliger passer til mindst én aktiv regel\.$/, "$1 of the latest $2 listings match at least one active rule."],
  [/^Boliger med score fra (\d+) søges automatisk, så lav score betyder under \d+\. Grænsen ændres under Kriterier → LLM-vurdering\.$/, "Listings scoring $1 or more are applied for automatically, so a low score means below $1. Change the threshold under Criteria → LLM assessment."],
  [/^LLM-forslag \((\d+)\/100\): (.*)$/s, "LLM proposal ($1/100): $2"],
  [/^notifikationsregel (\d+): (.*)$/, (m, n, rest) => `notification rule ${n}: ${rest}`],
];

function tr(s) {
  if (LANG === "da" || typeof s !== "string" || !s.trim()) return s;
  if (Object.prototype.hasOwnProperty.call(EN, s)) return EN[s];
  const lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0], core = s.trim();
  if (Object.prototype.hasOwnProperty.call(EN, core)) return lead + EN[core] + tail;
  for (const [re, out] of EN_PATTERNS) if (re.test(s)) return s.replace(re, out);
  for (const [re, out] of EN_PATTERNS) if (re.test(core)) return lead + core.replace(re, out) + tail;
  return s;
}

/** Translates the static text and labels of a page once (the dashboard and login HTML). */
function translateDom(root) {
  if (LANG === "da") return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest("script, style, textarea, [translate='no']") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) n.nodeValue = tr(n.nodeValue);
  for (const elx of root.querySelectorAll("[title], [aria-label], [placeholder]")) {
    for (const a of ["title", "aria-label", "placeholder"]) if (elx.hasAttribute(a)) elx.setAttribute(a, tr(elx.getAttribute(a)));
  }
  document.title = tr(document.title);
}

// Native dialogs show translated text too.
const nativeConfirm = window.confirm.bind(window);
window.confirm = (msg) => nativeConfirm(tr(msg));

/** The DA/EN switch in a page header. */
function langSwitch() {
  const box = document.createElement("div");
  box.className = "modes small lang";
  box.setAttribute("role", "radiogroup");
  box.setAttribute("aria-label", LANG === "da" ? "Sprog" : "Language");
  for (const l of I18N_LANGS) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(l === LANG));
    b.setAttribute("translate", "no");
    b.textContent = l.toUpperCase();
    b.addEventListener("click", () => l !== LANG && setLang(l));
    box.append(b);
  }
  return box;
}
