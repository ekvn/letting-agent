# Scope Boundary: Native iOS rental app

## Work Item

No work item exists. The operator's request typed in the conversation on 2026-11-30 is the only boundary this run has. It builds on three research reports written the same day in `docs/research/` (iOS app compliance, on-device app, market gap).

## Stated Scope

Operator's words: "Planlæg, hvordan jeg kan genbruge design og features fra min nuværende løsningen til en native IOS app. Den skal fokusere på leje. Lav en liste over alle min løsningsnuværende features, og vurder dem - skal de med i den nye eller ej? Indtænk hvordan apples AI kan bruges i appen. Indtænk også pendler feature. Hvordan kan jeg hente data fra udlejere? Kan man gøre det sådan, at en bruger selv kan tilføje en udljer, de vil følge?"

Earlier in the same conversation the operator framed the app as: "features som automatisk søgning, LLM osv. fjernes", "fjerne nogle af de ting, der ville være fordyrende for appen, både ift. til drift og vedligehold for mig, og samtidig fjerne dele af compliance", "skal den kunne køre helt lokalt på ens device, så der ikke skal være cloud løsning, eller andre udgifter, der ville påfalde mig løbende. Jeg ved godt at Apple Developer koster, så det fint", "kan være et værktøj til nye lejere", "Det kunne være et flow i starten, hvor man lave de indstillinger."

## Stated Exclusions

From the operator's framing: automatic applying, the paid LLM service, cloud or server infrastructure with running costs. Andel and ejer housing: the operator said "Den skal fokusere på leje".

## Operator-Stated Scope

"Løsningen jeg har i dag, skal køre urørt."

## Direction of Travel

The current solution (Cloudflare Worker, GitHub Actions agent, web dashboard) is not deprecated, replaced or migrated away from. It keeps running unchanged alongside the new iOS app.

## Visual Material Received

None received

## Record Provenance

Established by `plan-a-feature` on 2026-11-30.
